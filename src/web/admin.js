/**
 * admin.js — o painel de administração da plataforma.
 *
 * ⛔ ELE NÃO COMPARTILHA NADA COM `app.js`, e a separação é a mesma que existe
 * do lado do servidor: identidades diferentes, bancos diferentes, credenciais
 * diferentes. Não há import cruzado entre os dois arquivos, e não pode haver —
 * `app.js` carrega token de titular, roteador de telas e a casca do assinante,
 * e nada disso faz sentido aqui.
 *
 * O que ele REUSA é a gramática visual: `componentes.js` inteiro, `estilo.css`
 * inteiro. Inventar uma segunda stack para o painel daria duas linguagens de
 * interface para manter, e a segunda divergiria na primeira mudança de token.
 *
 * ## A sessão vive em MEMÓRIA, e some ao recarregar
 *
 * Nem `localStorage`, nem `sessionStorage`, nem cookie. Os dois primeiros são
 * legíveis por qualquer script da página — um XSS levaria embora a credencial
 * que abre a base inteira de clientes. O cookie resolveria a persistência e
 * traria CSRF junto, porque cookie viaja sozinho.
 *
 * O custo é ter de entrar de novo a cada recarga. Para um console que se usa
 * algumas vezes por dia, isso é preço; para o app do titular seria defeito, e é
 * por isso que lá a escolha é outra (refresh em cookie `HttpOnly`, ver `app.js`).
 */
import {
  el, secao, tabela, botao, campo, texto, selecao, aviso, modal, fecharModal,
  confirmar, marcaY, pill, linha, pauta, kpi, kpis, caixa,
} from './componentes.js';
import { podeDesativar, mensagemDesativar, textoSessoesEncerradas } from './admin-dados.js';
import { criarEnvioIdempotente } from './envio-idempotente.js';
import { renderAtendimento } from './atendimento.js';

const conteudo = document.getElementById('conteudo');
const topoAcoes = document.getElementById('topo-acoes');

/** O token de sessão do operador. Só existe nesta aba, só enquanto ela viver. */
let sessao = null;
let eu = null;
let catalogo = { planos: [], estados: [], acoes_de_licenca: [] };
// Uma resposta atrasada não pode substituir a navegação mais recente.
let navegacaoAtual = 0;

// ---------------------------------------------------------------------------
// Cliente HTTP
// ---------------------------------------------------------------------------

/** Teto de espera de qualquer requisição do painel. Ver `pedir()`. */
const TETO_DE_ESPERA_MS = 45_000;

/**
 * ⚠️ CAMINHO RELATIVO, sempre. Nenhuma URL absoluta neste arquivo — é a mesma
 * regra que `tests/local.test.mjs` crava para `app.js` ("o app só fala com a
 * própria origem"), e ela vale aqui pelo mesmo motivo: a CSP declara
 * `connect-src 'self'`, e uma origem escrita à mão seria a primeira coisa a
 * divergir do ambiente em que o painel roda.
 */
async function pedir(caminho, { metodo = 'GET', corpo = null, query = null } = {}) {
  let url = caminho;
  if (query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      sp.append(k, String(v));
    }
    const s = sp.toString();
    if (s) url += `?${s}`;
  }

  const opcoes = {
    method: metodo,
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    /**
     * ⛔ TETO DE ESPERA. Sem ele, `fetch` espera o que o navegador quiser — e a
     * função da Vercel só desiste aos 300 s. Uma rota pendurada deixava o painel
     * parado num `await` que nunca voltava, sem nada na tela dizendo isso: o
     * operador via a mesma tela de antes do clique e concluía que o botão estava
     * morto. Um erro que não aparece é o defeito que este arquivo já pagou caro.
     *
     * O valor não é apertado de propósito. A partida a frio desta função, medida
     * em produção em 28/08/2026, levou 12,7 s (o Postgres do plano gratuito em
     * `sa-east-1` acorda junto); a quente, 3,2 s. 45 s dá folga larga sobre o
     * pior caso conhecido e ainda assim garante que a espera TERMINA.
     */
    signal: AbortSignal.timeout(TETO_DE_ESPERA_MS),
  };
  if (sessao) opcoes.headers.Authorization = `Bearer ${sessao}`;
  if (corpo !== null) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }

  let r;
  try {
    r = await fetch(url, opcoes);
  } catch (falha) {
    /**
     * ⚠️ A MENSAGEM DO NAVEGADOR NÃO SERVE PARA A TELA. `fetch` rejeita com
     * "Failed to fetch" / "signal timed out" — em inglês, e sem dizer o que
     * fazer. Ela ia direto para o `.campo__erro` e para o `aviso()`, que é onde
     * o operador procura o motivo. Traduzir aqui, e não em cada chamador, é o
     * que garante que TODA falha de rede do painel vira texto legível.
     */
    const e = new Error(falha?.name === 'TimeoutError'
      ? `o servidor não respondeu em ${Math.round(TETO_DE_ESPERA_MS / 1000)}s; tente de novo`
      : 'não consegui falar com o servidor; verifique a conexão');
    e.status = 0;
    e.causa = falha;
    throw e;
  }

  const bruto = await r.text();
  let dados = null;
  try { dados = bruto ? JSON.parse(bruto) : null; } catch { dados = { erro: bruto }; }

  if (!r.ok) {
    /**
     * 401 significa "a sessão morreu" — e a resposta certa é voltar para a tela
     * de entrada, não mostrar um aviso vermelho sobre uma tela que já não pode
     * carregar nada. Sem isto, o operador veria a lista antiga na tela com um
     * erro por cima, e toda ação seguinte falharia pelo mesmo motivo invisível.
     *
     * ⛔ SÓ COM SESSÃO NA MÃO. Sem esta guarda, o 401 de "e-mail ou senha
     * incorretos" — que é o 401 do PRÓPRIO login — caía aqui e redesenhava a
     * tela de entrada: o e-mail digitado sumia, a dica mentia "a sessão
     * expirou" (não havia sessão nenhuma), e o `catch` de `entrar()` escrevia a
     * mensagem de verdade num `.campo__erro` JÁ DESACOPLADO do documento.
     *
     * O sintoma era o pior possível: senha errada não dizia nada. A tela ficava
     * idêntica, sem erro visível, e o painel parecia inerte em vez de ter
     * recusado a credencial. Com uma senha de 24 caracteres aleatórios, um
     * errinho de digitação bastava para produzir isso.
     *
     * `sessao === null` responde a pergunta certa: sem credencial guardada, um
     * 401 não pode ser "a sua expirou" — é "a que você acabou de mandar não vale".
     */
    if (r.status === 401 && sessao !== null) {
      sessao = null;
      eu = null;
      desenharEntrada('a sessão expirou; entre de novo');
    }
    const e = new Error(dados?.erro ?? `erro ${r.status}`);
    e.status = r.status;
    e.campo = dados?.campo ?? null;
    e.dados = dados;
    throw e;
  }
  return dados;
}

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

/** Data e hora locais a partir de um ISO. `—` para ausente, nunca `Invalid Date`. */
function quando(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR');
}

function dia(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
}

/** Bytes em unidade legível. O operador quer a ordem de grandeza, não o número. */
function tamanho(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const unidades = ['B', 'kB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < unidades.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${unidades[i]}`;
}

/**
 * A etiqueta de situação. Ela responde à pergunta que o operador realmente faz —
 * *"esta pessoa consegue usar o produto agora?"* — e não "qual é o estado da
 * assinatura no Stripe". Os dois divergem de propósito: uma suspensão ou uma
 * licença revogada fecham a porta sem tocar no estado da cobrança.
 */
function situacao(a) {
  if (a.suspenso) return pill('SUSPENSO', 'neg');
  if (!a.tem_acesso) return pill(String(a.estado).toUpperCase(), a.estado === 'pendente' ? 'aten' : 'neg');
  return pill('ATIVO', 'pos');
}

// ---------------------------------------------------------------------------
// Casca
// ---------------------------------------------------------------------------

function desenhar(no) {
  conteudo.replaceChildren(no);
  conteudo.focus?.();
}

function desenharTopo() {
  topoAcoes.replaceChildren();
  if (!eu) return;
  topoAcoes.append(
    el('span', { class: 'hud-rotulo', texto: eu.email }),
    botao('Assinantes', () => abrirLista(), { classe: 'botao--fantasma' }),
    botao('Uso', () => abrirUso(), { classe: 'botao--fantasma' }),
    botao('Operadores', () => abrirOperadores(), { classe: 'botao--fantasma' }),
    botao('Direitos dos titulares', () => abrirDireitos(), { classe: 'botao--fantasma' }),
    botao('Riscos de cobrança', () => abrirRiscosCobranca(), { classe: 'botao--fantasma' }),
    botao('Atendimento', () => abrirAtendimento(), { classe: 'botao--fantasma' }),
    botao('Trilha', () => abrirTrilha(), { classe: 'botao--fantasma' }),
    botao('Sair', async () => {
      await pedir('/api/admin/logout', { metodo: 'POST', corpo: {} });
      sessao = null;
      eu = null;
      desenharTopo();
      desenharEntrada('sessão encerrada');
    }, { classe: 'botao--fantasma' }),
  );
}

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

function desenharEntrada(mensagem = null) {
  navegacaoAtual += 1;
  desenharTopo();

  const email = texto('email', '', { autocomplete: 'username', inputmode: 'email' });
  // `type=password` é do navegador, não nosso: ele é o que impede o campo de
  // aparecer num compartilhamento de tela e o que ativa o gerenciador de senhas.
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: 'current-password' });
  const erro = el('p', { class: 'campo__erro' });
  const enviar = el('button', { type: 'submit', class: 'botao botao--forte', texto: 'Entrar' });

  /**
   * ⛔ A ESPERA PRECISA APARECER. Este login demora: 12,7 s na partida a frio da
   * função e 3,2 s a quente, medidos em produção em 28/08/2026 — o Postgres do
   * plano gratuito em `sa-east-1` acorda junto com a função.
   *
   * Antes disto, `entrar()` limpava o erro, entrava no `await` e não tocava em
   * mais nada: por até treze segundos a tela ficava PIXEL A PIXEL igual à de
   * antes do clique. Quem clicava concluía que o botão estava morto — e clicava
   * de novo, disparando um segundo login por cima do primeiro.
   *
   * O botão é o lugar certo para dizer isso porque é onde o olho já está.
   */
  let emVoo = false;

  const entrar = async () => {
    if (emVoo) return;
    emVoo = true;
    erro.textContent = '';
    enviar.disabled = true;
    enviar.textContent = 'Entrando…';
    try {
      const r = await pedir('/api/admin/login', {
        metodo: 'POST',
        corpo: { email: email.value.trim(), senha: senha.value },
      });
      sessao = r.token;
      eu = r.admin;
      senha.value = '';
      desenharTopo();
      // A lista também demora, e o botão continua sendo o único sinal na tela
      // até ela chegar. Só devolvo "Entrar" no `finally`, depois de tudo.
      enviar.textContent = 'Carregando…';
      await abrirLista();
      aviso('Bem-vindo ao painel.');
    } catch (e) {
      // A mensagem vem do servidor e é deliberadamente ambígua ("e-mail ou
      // senha incorretos"): distinguir as duas metades diria a quem sonda quais
      // e-mails são de operador. O painel não a melhora.
      erro.textContent = e.message;
      senha.select?.();
    } finally {
      emVoo = false;
      enviar.disabled = false;
      enviar.textContent = 'Entrar';
    }
  };

  // O mesmo desenho da entrada do app (marca, título na voz da identidade e cartão),
  // com o mesmo formulário e o mesmo fluxo de antes.
  const formulario = el('form', {
    class: 'entrar__cartao',
    onsubmit: (ev) => { ev.preventDefault(); entrar(); },
  }, [
    mensagem ? el('p', { class: 'campo__dica', texto: mensagem }) : null,
    campo('E-mail', email),
    campo('Senha', senha),
    erro,
    el('div', { class: 'entrar__acao' }, [enviar]),
  ]);

  desenhar(el('div', { class: 'entrar' }, [
    el('div', { class: 'entrar__conteudo' }, [
      el('div', { class: 'entrar__marca' }, [marcaY({ tamanho: 56 }), el('span', { texto: 'yFinnance' })]),
      el('h1', { class: 'entrar__titulo', texto: 'Administração' }),
      el('p', { class: 'entrar__sub', texto: 'Acesso restrito a operadores da plataforma.' }),
      formulario,
    ]),
  ]));
  email.focus();
}

// ---------------------------------------------------------------------------
// Operadores
// ---------------------------------------------------------------------------

async function abrirAtendimento() {
  const navegacao = ++navegacaoAtual;
  const tela = await renderAtendimento(pedir, { operador: true });
  if (navegacao === navegacaoAtual && eu) desenhar(tela);
}

async function abrirDireitos() {
  const navegacao = ++navegacaoAtual;
  try {
    const r = await pedir('/api/admin/direitos');
    if (navegacao !== navegacaoAtual || !eu) return;
    const resolver = async (pedido, decisao) => {
      const tipo = pedido.tipo === 'exportar' ? 'baixar uma cópia dos dados' : 'excluir a conta';
      const autorizar = decisao === 'autorizar';
      const mensagem = autorizar
          ? `Você permitirá à sessão que abriu o protocolo ${pedido.protocolo} ${tipo}. A suspensão e o bloqueio financeiro continuam ativos. Confira a legitimidade do pedido antes de autorizar.`
          : `O protocolo ${pedido.protocolo} será marcado como não autorizado. O titular verá o resultado em Meus dados.`;
      try {
          if (!await confirmar(autorizar ? 'Autorizar este pedido?' : 'Recusar este pedido?', mensagem,
            { rotuloConfirmar: autorizar ? 'Autorizar' : 'Recusar' })) return;
          await pedir(`/api/admin/direitos/${encodeURIComponent(pedido.protocolo)}/resolver`, { metodo: 'POST', corpo: { decisao } });
          await abrirDireitos();
      } catch (e) { aviso(e.message, 'erro'); }
    };
    desenhar(secao('Direitos dos titulares', [
      el('p', { texto: 'Pedidos de contas sob revisão de segurança. A identidade indicada é a do usuário autenticado que abriu o protocolo. A autorização vale somente para a sessão solicitante e não reabre o uso financeiro.' }),
      r.solicitacoes.length ? tabela([
        { chave: 'protocolo', titulo: 'Protocolo' },
        { chave: 'tenant', titulo: 'Conta' },
        { titulo: 'Usuário', render: p => `#${p.usuario_id}` },
        { titulo: 'Pedido', render: p => p.tipo === 'exportar' ? 'Cópia dos dados' : 'Exclusão da conta' },
        { titulo: 'Criado', render: p => quando(p.criada_em) },
        { titulo: 'Situação', render: p => ({ aberta: 'Aguardando análise', autorizada: 'Autorizada', recusada: 'Não autorizada', concluida: 'Cópia disponibilizada' }[p.estado] ?? p.estado) },
        { titulo: 'Ações', render: p => p.estado === 'aberta' ? el('div', { class: 'acoes' }, [
          botao('Autorizar', () => resolver(p, 'autorizar')),
          botao('Recusar', () => resolver(p, 'recusar'), { classe: 'botao--fantasma' }),
        ]) : '—' },
      ], r.solicitacoes) : el('p', { texto: 'Não há solicitações registradas.' }),
    ]));
  } catch (e) { if (navegacao === navegacaoAtual && eu) aviso(e.message, 'erro'); }
}

async function abrirRiscosCobranca({estado='pendente',antes=null}={}) {
  const navegacao=++navegacaoAtual;
  try {
    const r=await pedir('/api/admin/cobranca/riscos',{query:{estado,antes,limite:50}});
    if(navegacao!==navegacaoAtual||!eu)return;
    const revisar=risco=>{
      const nota=el('textarea',{name:'nota',class:'entrada',rows:3,minlength:10,maxlength:500,required:''});
      const conferido=caixa('conferido_no_stripe',false,'Conferi este evento no Dashboard ou Workbench da conta Stripe configurada.');
      const checkbox=conferido.querySelector('input');checkbox.required=true;
      const confirmarRevisao=botao('Registrar revisão',async()=>{
        if(!nota.reportValidity()||!checkbox.reportValidity())return;
        confirmarRevisao.disabled=true;
        try {
          await pedir(`/api/admin/cobranca/riscos/${encodeURIComponent(risco.risco_id)}/resolver`,{metodo:'POST',corpo:{nota:nota.value.trim(),conferido_no_stripe:checkbox.checked}});
          fecharModal();await abrirRiscosCobranca({estado});aviso('Revisão registrada. Nenhuma ação financeira foi executada.');
        }catch(e){aviso(e.message,'erro');}finally{confirmarRevisao.disabled=false;}
      });
      modal('Revisar risco de cobrança',[
        el('p',{texto:`Evento: ${risco.event_id}. Confira os detalhes no Dashboard da conta Stripe configurada. Registrar a revisão não reembolsa, cancela assinatura ou altera o acesso do titular.`}),
        campo('Nota da revisão',nota,{dica:'De 10 a 500 caracteres. Registre a análise e ação realizada; evite dados pessoais, cartões, senhas ou cópias de documentos.'}),
        conferido,
      ],{acoes:[botao('Voltar',fecharModal,{classe:'botao--fantasma'}),confirmarRevisao]});
    };
    desenhar(secao('Riscos de cobrança',[
      el('p',{texto:'Estornos, disputas e avisos de possível fraude exigem análise do operador. Esta fila não toma decisões financeiras nem muda acesso automaticamente. Itens sem vínculo também precisam de conferência no Stripe.'}),
      el('div',{class:'acoes'},[
        botao('Pendentes',()=>abrirRiscosCobranca()),
        botao('Revisados',()=>abrirRiscosCobranca({estado:'revisada'}),{classe:'botao--fantasma'}),
        botao('Todos',()=>abrirRiscosCobranca({estado:'todas'}),{classe:'botao--fantasma'}),
      ]),
      r.riscos.length?tabela([
        {chave:'event_id',titulo:'Evento'},
        {titulo:'Tipo',render:p=>({'charge.refunded':'Reembolso total ou parcial','charge.dispute.created':'Disputa','radar.early_fraud_warning.created':'Aviso de fraude'}[p.tipo]??p.tipo)},
        {titulo:'Conta',render:p=>p.tenant??'Sem vínculo local'},
        {chave:'associacao',titulo:'Associação'},
        {titulo:'Recebido',render:p=>quando(p.recebido_em)},
        {titulo:'Situação',render:p=>p.estado==='revisada'?'Revisada':'Pendente'},
        {titulo:'Revisão',render:p=>p.estado==='pendente'?botao('Revisar',()=>revisar(p)):el('span',{texto:p.nota})},
      ],r.riscos):el('p',{texto:'Nenhum risco nesta seleção.'}),
      ...(r.proxima_pagina?[botao('Próxima página',()=>abrirRiscosCobranca({estado,antes:r.proxima_pagina}),{classe:'botao--fantasma'})]:[]),
    ]));
  }catch(e){if(navegacao===navegacaoAtual&&eu)aviso(e.message,'erro');}
}

async function abrirUso() {
  const navegacao = ++navegacaoAtual;
  const emUso = () => navegacao === navegacaoAtual && eu;
  const cabecalho = el('h1', { class: 'tela__titulo', texto: 'Uso da plataforma' });
  desenhar(el('div', {}, [cabecalho, el('p', { role: 'status', texto: 'Carregando dados de uso…' })]));

  let resumo, contas;
  try {
    [resumo, contas] = await Promise.all([pedir('/api/admin/uso'), pedir('/api/admin/uso/contas')]);
  } catch (e) {
    if (emUso()) desenhar(el('div', {}, [
      cabecalho,
      el('p', { role: 'alert', texto: e.message }),
      botao('Tentar de novo', abrirUso),
    ]));
    return;
  }
  if (!emUso()) return;

  const conta = { titulo: 'Conta', render: (a) => botao(a.tenant, () => abrirFicha(a.tenant), {
    classe: 'botao--mini uso-conta',
  }) };
  const colunas = [
    conta,
    { titulo: 'Lançamentos no livro', num: true, render: (a) => a.lancamentos ?? 'Indisponível' },
    { titulo: 'Último login observado', render: (a) => {
      if (a.ultimo_login_em) return quando(a.ultimo_login_em);
      if (a.ultimo_acesso_legado_em) return 'Acesso legado: ' + quando(a.ultimo_acesso_legado_em);
      return 'Sem registro';
    } },
    { titulo: 'Telegram', render: (a) => a.telegram_vinculado === null
      ? 'Indisponível' : a.telegram_vinculado ? 'Vinculado' : 'Sem vínculo' },
  ];
  const pagina = el('div', { tabindex: '-1', 'aria-label': 'Página de contas' });
  const estado = el('p', { class: 'hud-rotulo', role: 'status' });
  let cursores = [null];

  const mostrarContas = (r) => {
    const trocar = async (destino) => {
      anterior.disabled = proxima.disabled = true;
      estado.textContent = 'Carregando contas…';
      try {
        const resultado = await pedir('/api/admin/uso/contas', { query: { depois: destino.at(-1) } });
        if (!emUso()) return;
        cursores = destino;
        mostrarContas(resultado);
        pagina.focus();
        estado.textContent = 'Página ' + cursores.length;
      } catch (e) {
        if (emUso()) estado.textContent = e.message;
      } finally {
        anterior.disabled = cursores.length <= 1;
        proxima.disabled = !r.proximo_cursor;
      }
    };
    const anterior = botao('Anterior', () => trocar(cursores.slice(0, -1)), {
      classe: 'botao--fantasma', desabilitado: cursores.length <= 1,
    });
    const proxima = botao('Próxima', () => trocar([...cursores, r.proximo_cursor]), {
      classe: 'botao--fantasma', desabilitado: !r.proximo_cursor,
    });
    pagina.replaceChildren(
      tabela(colunas, r.itens, { vazio: 'Nenhuma conta nesta página.' }),
      el('div', { class: 'acoes-linha' }, [anterior, proxima]),
    );
  };
  mostrarContas(contas);
  estado.textContent = 'Página 1';

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      cabecalho,
      el('p', { class: 'tela__subtitulo', texto: `O ranking conta novas sessões de titular observadas nos últimos ${resumo.dias} dias.` }),
      el('p', { texto: 'O histórico começa com a ativação do painel. Renovações de sessão ficam fora da contagem. O acesso legado pode representar uma confirmação de senha.' }),
    ]),
    el('div', { class: 'uso-resumo' }, [
      secao('Contas mais ativas', tabela([
        conta, { titulo: 'Logins', chave: 'logins', num: true },
      ], resumo.ranking, { vazio: 'Nenhum login observado no período.' })),
      secao('Logins recentes', tabela([
        conta, { titulo: 'Data e hora', render: (a) => quando(a.ocorrido_em) },
      ], resumo.recentes, { vazio: 'Nenhum login observado no período.' })),
    ]),
    secao('Uso por conta', el('div', {}, [estado, pagina])),
  ]));
}

async function abrirOperadores() {
  const navegacao = ++navegacaoAtual;
  const r = await pedir('/api/admin/admins');
  if (navegacao !== navegacaoAtual || !eu) return;

  /**
   * ⚠️ `titulo`, não `rotulo`: é o nome que `tabela()` lê para o cabeçalho e
   * para o rótulo de cada célula no celular. Com `rotulo`, as tabelas do painel
   * saíam sem cabeçalho nenhum.
   */
  const colunas = [
    { chave: 'email', titulo: 'E-mail' },
    { titulo: 'Nome', render: (o) => o.nome || '—' },
    { titulo: 'Situação', render: (o) => (o.ativo ? pill('ATIVO', 'pos') : pill('DESATIVADO', 'neg')) },
    { titulo: 'Último acesso', render: (o) => quando(o.ultimo_acesso_em) },
    { titulo: 'Desde', render: (o) => dia(o.criado_em) },
    { titulo: 'Ação', render: (o) => acaoDoOperador(o, r.admins) },
  ];

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: 'Operadores' }),
      el('p', {
        class: 'tela__subtitulo',
        texto: 'Quem tem a chave deste painel. Cada operador enxerga a base inteira de clientes.',
      }),
    ]),
    el('div', { class: 'acoes-linha' }, [
      botao('Novo operador', () => abrirNovoOperador(), { classe: 'botao--forte' }),
    ]),
    secao(`${r.admins.length} operador(es)`, tabela(colunas, r.admins, { vazio: 'Nenhum operador.' })),
  ]));
}

/**
 * A célula de ação de um operador (N-7 da auditoria).
 *
 * O botão só aparece quando o servidor aceitaria o pedido: a própria linha diz
 * "Você" e o último operador ativo não oferece a ação. O servidor recusa os
 * dois casos de qualquer forma; aqui só se evita prometer o que ele nega.
 */
function acaoDoOperador(o, todos) {
  const decisao = podeDesativar(o, eu, todos);
  if (decisao.pode) {
    /**
     * ⚠️ Um `<button>` simples, e não `botao()`: `botao()` desabilita o botão
     * enquanto o clique roda, e o navegador tira o foco de um botão
     * desabilitado antes de `modal()` guardar a origem. Abrir a confirmação é
     * síncrono, então não há espera a proteger; com isto, Esc e Cancelar
     * devolvem o foco à linha. O nome acessível diz de quem é o botão.
     */
    return el('button', {
      type: 'button',
      class: 'botao botao--perigo botao--mini',
      texto: 'Desativar',
      'aria-label': `Desativar ${o.email}`,
      onclick: () => desativarOperador(o),
    });
  }
  if (decisao.motivo === 'voce') return el('span', { class: 'operador-voce', texto: 'Você' });
  if (decisao.motivo === 'ultimo') return el('span', { class: 'operador-voce', texto: 'Último ativo' });
  return '—';
}

/**
 * ⛔ Desativar pede confirmação, e a confirmação NOMEIA o operador.
 *
 * O efeito é imediato e sem volta pela tela: o login fecha e as sessões abertas
 * caem (`POST /api/admin/admins/:id/desativar`). O foco abre em Cancelar, Esc
 * fecha sem chamar a rota, e uma recusa do servidor (409 de último ativo, por
 * exemplo, quando a lista mudou em outra aba) fica escrita DENTRO do modal,
 * ao lado do botão que a causou, em vez de sumir num aviso flutuante.
 *
 * ⛔ COM O PEDIDO EM VOO, A CONFIRMAÇÃO NÃO FECHA. A partida a frio leva 12,7 s;
 * um Cancelar ativo nesse intervalo prometeria desfazer o que o servidor já
 * está fazendo, e a resposta cairia num modal fora do documento (o 409 sumiria
 * calado) ou fecharia outro modal aberto depois, como a senha de um operador
 * recém-criado. Por isso Cancelar, ✕, Esc e o fundo ficam travados até a
 * resposta, e o botão diz "Desativando…".
 */
function desativarOperador(o) {
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const cancelar = botao('Cancelar', fecharModal, { classe: 'botao--fantasma' });
  let janela = null;
  const travar = (travado) => {
    cancelar.disabled = travado;
    janela.bloquearFechamento(travado);
  };

  const confirmarAcao = botao('Desativar operador', async () => {
    erro.textContent = '';
    confirmarAcao.textContent = 'Desativando…';
    travar(true);
    let r;
    try {
      r = await pedir(`/api/admin/admins/${encodeURIComponent(o.admin_id)}/desativar`, {
        metodo: 'POST', corpo: {},
      });
    } catch (e) {
      travar(false);
      if (e.status === 401) {
        // `pedir()` já redesenhou a entrada; o modal não tem mais o que confirmar.
        fecharModal();
        return;
      }
      erro.textContent = e.message;
      // `botao()` só reabilita depois deste retorno; o foco volta na sequência.
      setTimeout(() => confirmarAcao.focus(), 0);
      return;
    }
    travar(false);
    fecharModal();
    // A desativação já aconteceu. Se a lista não recarregar, o aviso diz isso
    // ao lado da confirmação de sucesso, em vez de cair no modal já fechado.
    try {
      await abrirOperadores();
    } catch (e) {
      aviso(e.message, 'erro');
    }
    aviso(`Operador desativado. ${textoSessoesEncerradas(r.sessoes_revogadas)}`);
  }, { classe: 'botao--perigo' });

  janela = modal('Desativar operador', el('div', {}, [
    el('p', { class: 'modal__texto', texto: mensagemDesativar(o) }),
    erro,
  ]), {
    acoes: [cancelar, confirmarAcao],
  });
}

/**
 * ⛔ A SENHA APARECE UMA VEZ, E O MODAL DIZ ISSO ANTES DE FECHAR.
 *
 * O servidor sorteia a senha uma vez por pedido e repete a resposta cifrada
 * quando esta mesma abertura reenvia a chave após falha. Um modal que fechasse sozinho
 * depois de criar — que é o que as outras ações daqui fazem — perderia a
 * credencial no clique, e o único conserto seria apagar o operador e criar
 * outro.
 *
 * Por isso o fluxo tem DOIS passos: o formulário, e depois uma tela de entrega
 * que só sai com um "Fechar" deliberado. É a diferença entre uma senha entregue
 * e uma senha exibida.
 */
function abrirNovoOperador() {
  const enviar = criarEnvioIdempotente(pedir, '/api/admin/admins');
  const email = texto('email', '', { autocomplete: 'off', inputmode: 'email' });
  const nome = texto('nome', '');
  const erro = el('p', { class: 'campo__erro' });

  modal('Novo operador', el('div', {}, [
    campo('E-mail', email),
    campo('Nome', nome, { dica: 'Opcional. Aparece na trilha de auditoria.' }),
    erro,
    el('p', {
      class: 'campo__dica',
      texto: 'A senha é sorteada pelo servidor e mostrada UMA vez na próxima tela.'
        + ' Se a conexão cair, tente de novo neste formulário para recuperar a mesma criação.',
    }),
  ]), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Criar', async () => {
        erro.textContent = '';
        try {
          const r = await enviar(() => ({ email: email.value.trim(), nome: nome.value.trim() }));
          fecharModal();
          mostrarSenhaUmaVez(r.admin, r.senha_inicial);
        } catch (e) {
          // Fica no modal, e não some num `aviso` flutuante: o operador precisa
          // corrigir o e-mail que ele já digitou, e a mensagem tem de estar ao
          // lado do campo que a causou.
          erro.textContent = e.message;
        }
      }, { classe: 'botao--forte' }),
    ],
  });
}

function mostrarSenhaUmaVez(operador, senha) {
  // ⚠️ `readonly` e não `disabled`: os dois impedem a edição, mas texto de campo
  // desabilitado não é selecionável em todo navegador — e selecionar para copiar
  // é a única coisa que esta tela existe para permitir.
  const campoSenha = el('input', { type: 'text', class: 'entrada', value: senha, readonly: 'readonly' });

  modal('Operador criado', el('div', {}, [
    el('p', { class: 'modal__texto', texto: `${operador.email} já pode entrar no painel.` }),
    campo('Senha inicial', campoSenha),
    el('p', {
      class: 'campo__dica',
      texto: 'Copie agora. Esta tela não tem uma consulta posterior de senha.'
        + ' Se a resposta de criação se perder, repita no mesmo formulário para recuperar o mesmo pedido.',
    }),
  ]), {
    acoes: [
      botao('Copiar', async () => {
        campoSenha.select();
        // `clipboard` pode não existir (contexto não seguro) ou ser negado. O
        // `select()` acima já deixou tudo marcado, então o Ctrl+C continua
        // valendo — e o aviso diz qual dos dois aconteceu em vez de fingir.
        try {
          await navigator.clipboard.writeText(senha);
          aviso('Senha copiada.');
        } catch {
          aviso('Não consegui copiar; a senha está selecionada, use Ctrl+C.', 'erro');
        }
      }, {}),
      botao('Fechar', async () => {
        fecharModal();
        await abrirOperadores();
      }, { classe: 'botao--forte' }),
    ],
  });
  campoSenha.select();
}

// ---------------------------------------------------------------------------
// Lista de assinantes
// ---------------------------------------------------------------------------

const filtros = { busca: '', estado: '', plano: '', pagina: 1, tamanho: 25 };

/**
 * A lista, e o catálogo antes dela.
 *
 * O catálogo (planos e estados) vem do SERVIDOR e não tem cópia aqui: uma lista
 * escrita no painel divergiria de `PLANOS` na primeira mudança, e o operador
 * veria no seletor um plano que a API recusa. Ele é buscado na primeira
 * listagem — nunca na partida, porque antes da entrada a rota responde 401 e o
 * painel pareceria tentar algo que não pode dar certo.
 */
async function abrirLista() {
  const navegacao = ++navegacaoAtual;
  if (catalogo.planos.length === 0) await carregarCatalogo();

  const r = await pedir('/api/admin/assinantes', { query: filtros });
  if (navegacao !== navegacaoAtual || !eu) return;

  const busca = texto('busca', filtros.busca, { placeholder: 'e-mail ou identificador…' });
  const estado = selecao('estado', [
    { valor: '', rotulo: 'Todos os estados' },
    ...catalogo.estados.map((e) => ({ valor: e, rotulo: e })),
  ], filtros.estado);
  const plano = selecao('plano', [
    { valor: '', rotulo: 'Todos os planos' },
    ...catalogo.planos.map((p) => ({ valor: p.nome, rotulo: p.rotulo })),
  ], filtros.plano);

  /**
   * ⛔ O `catch` É OBRIGATÓRIO AQUI. `aplicar` é chamada de três lugares que
   * NÃO esperam por ela — o `onsubmit` do formulário e os dois `change` dos
   * seletores. Sem este `catch`, a rejeição virava `unhandledRejection`: filtrar
   * com o servidor fora deixava a lista velha na tela, sem uma palavra dizendo
   * que o filtro não pegou, e o operador lia a lista errada achando que era a
   * filtrada. É o mesmo defeito do login mudo, com outra fachada.
   *
   * `botao('Limpar', …)` já é coberto — `botao()` avisa sozinho —, mas passa por
   * aqui também, e um aviso repetido é melhor do que um caminho sem aviso.
   */
  const aplicar = async (mudanca) => {
    Object.assign(filtros, mudanca);
    // Toda mudança de filtro volta para a página 1: manter a página faria uma
    // busca de 3 resultados abrir vazia na página 4 e parecer "não achou nada".
    if (!('pagina' in mudanca)) filtros.pagina = 1;
    try {
      await abrirLista();
    } catch (e) {
      aviso(e.message, 'erro');
    }
  };

  const barra = el('form', {
    class: 'filtro',
    onsubmit: (ev) => { ev.preventDefault(); aplicar({ busca: busca.value.trim() }); },
  }, [
    campo('Buscar', busca),
    campo('Estado', estado),
    campo('Plano', plano),
    el('div', { class: 'filtro__acoes' }, [
      el('button', { type: 'submit', class: 'botao botao--forte', texto: 'Filtrar' }),
      botao('Limpar', () => aplicar({ busca: '', estado: '', plano: '' }), { classe: 'botao--fantasma' }),
    ]),
  ]);
  estado.addEventListener('change', () => aplicar({ estado: estado.value }));
  plano.addEventListener('change', () => aplicar({ plano: plano.value }));

  const colunas = [
    { chave: 'email', titulo: 'E-mail' },
    { titulo: 'Identificador', render: (a) => el('code', { texto: a.tenant }) },
    { titulo: 'Situação', render: situacao },
    { titulo: 'Plano', render: (a) => a.plano_rotulo },
    { titulo: 'Licença até', render: (a) => dia(a.cortesia_ate ?? a.licenca_fim) },
    { titulo: 'Desde', render: (a) => dia(a.criado_em) },
    { titulo: '', render: (a) => botao('Abrir', () => abrirFicha(a.tenant), { classe: 'botao--mini' }) },
  ];

  const paginacao = el('div', { class: 'acoes-linha' }, [
    el('span', { class: 'hud-rotulo', texto: `${r.total} assinante(s) · página ${r.pagina} de ${r.paginas}` }),
    botao('Anterior', () => aplicar({ pagina: r.pagina - 1 }), {
      classe: 'botao--fantasma', desabilitado: r.pagina <= 1,
    }),
    botao('Próxima', () => aplicar({ pagina: r.pagina + 1 }), {
      classe: 'botao--fantasma', desabilitado: r.pagina >= r.paginas,
    }),
  ]);

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: 'Assinantes' }),
      el('p', { class: 'tela__subtitulo', texto: 'Plano, licença e acesso de cada conta da plataforma.' }),
    ]),
    secao('Filtros', barra),
    secao('Contas', el('div', {}, [
      tabela(colunas, r.itens, { vazio: 'Nenhum assinante casa com este filtro.' }),
      paginacao,
    ])),
  ]));
}

// ---------------------------------------------------------------------------
// Ficha de um assinante
// ---------------------------------------------------------------------------

async function abrirFicha(tenant) {
  const navegacao = ++navegacaoAtual;
  const r = await pedir(`/api/admin/assinantes/${encodeURIComponent(tenant)}`);
  if (navegacao !== navegacaoAtual || !eu) return;
  const a = r.assinante;
  const uso = r.uso;

  const identidade = pauta([
    linha('E-mail', a.email),
    linha('Identificador', a.tenant),
    linha('Estado da assinatura', a.estado),
    linha('Acesso agora', a.tem_acesso ? 'liberado' : 'bloqueado'),
    linha('Cobrança no Stripe', a.tem_cobranca ? 'vinculada' : 'sem cliente'),
    linha('Criado em', quando(a.criado_em)),
    linha('Atualizado em', quando(a.atualizado_em)),
  ]);

  const licenca = pauta([
    linha('Plano', a.plano_rotulo),
    linha('Limite de contas', a.limites?.contas ?? 'sem limite'),
    linha('Limite de lançamentos', a.limites?.transacoes ?? 'sem limite'),
    linha('Cortesia até', quando(a.cortesia_ate)),
    linha('Vigência desde', quando(a.licenca_inicio)),
    linha('Vigência até', quando(a.licenca_fim) === '—' ? 'sem prazo' : quando(a.licenca_fim)),
    linha('Graça até', quando(a.graca_ate)),
    linha('Retenção até', quando(a.retencao_ate)),
    linha('Suspenso em', quando(a.suspenso_em)),
    linha('Motivo da suspensão', a.suspensao_motivo ?? '—'),
  ]);

  const cartoes = uso.disponivel
    ? kpis([
      kpi({ rotulo: 'Contas', texto: String(uso.contas), icone: 'contas', tom: 'info' }),
      kpi({ rotulo: 'Lançamentos', texto: String(uso.transacoes), icone: 'transacoes', tom: 'info' }),
      kpi({ rotulo: 'Banco', texto: tamanho(uso.bytes), icone: 'importar', tom: 'info' }),
      kpi({ rotulo: 'Último acesso', texto: dia(uso.ultimo_acesso_em), icone: 'alvo', tom: 'info' }),
    ])
    // Sem banco, o painel DIZ isso em vez de mostrar quatro zeros — zero é
    // indistinguível de "entrou e não usou", e a diferença muda o atendimento.
    : el('p', { class: 'estado-vazio__texto', texto: `Uso indisponível: ${uso.motivo}` });

  const acoes = el('div', { class: 'acoes-linha' }, [
    botao('Trocar plano', () => abrirTrocaDePlano(a), { classe: 'botao--forte' }),
    botao('Licença', () => abrirLicenca(a), {}),
    botao('Estado', () => abrirEstado(a), {}),
    a.suspenso
      ? botao('Reativar', () => agir(a, 'reativar', 'Reativar assinante', 'O acesso volta imediatamente.'), {})
      : botao('Suspender', () => agir(a, 'suspender', 'Suspender assinante', 'O acesso é cortado imediatamente, sem tocar na cobrança.'), { classe: 'botao--perigo' }),
    botao('Excluir', () => abrirExclusao(a), { classe: 'botao--perigo' }),
    botao('Voltar', () => abrirLista(), { classe: 'botao--fantasma' }),
  ]);

  const trilha = tabela([
    { titulo: 'Quando', render: (x) => quando(x.timestamp) },
    { chave: 'acao', titulo: 'Ação' },
    { chave: 'admin_email', titulo: 'Operador' },
    { titulo: 'Mudança', render: (x) => resumirMudanca(x) },
    { chave: 'contexto', titulo: 'Motivo' },
  ], r.trilha, { vazio: 'Nenhuma ação de administração nesta conta.' });

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: a.email }),
      el('p', { class: 'tela__subtitulo' }, [situacao(a)]),
    ]),
    acoes,
    cartoes,
    el('div', { class: 'grade grade--2' }, [
      secao('Identidade', identidade),
      secao('Plano e licença', licenca),
    ]),
    secao('Trilha desta conta', trilha),
  ]));
}

/**
 * O de→para em uma linha.
 *
 * A trilha guarda a ficha INTEIRA dos dois lados, e mostrá-la crua encheria a
 * tela de campos que não mudaram. O resumo compara os dois e nomeia só o que
 * diferiu — que é a pergunta que alguém faz ao abrir a trilha.
 */
function resumirMudanca(x) {
  if (!x.antes && !x.depois) return '—';
  if (!x.depois) return 'conta removida';
  if (!x.antes) return 'conta criada';

  const mudou = [];
  for (const chave of ['plano', 'licenca_fim', 'cortesia_ate', 'suspenso', 'estado']) {
    if (JSON.stringify(x.antes[chave]) !== JSON.stringify(x.depois[chave])) {
      mudou.push(`${chave}: ${formatarValor(x.antes[chave])} → ${formatarValor(x.depois[chave])}`);
    }
  }
  return mudou.length ? mudou.join(' · ') : '—';
}

const formatarValor = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return dia(v);
  return String(v);
};

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------

/**
 * ⚠️ TODA ação passa por confirmação, e a confirmação NOMEIA o alvo.
 *
 * Um "Confirmar?" genérico é o que faz alguém suspender o cliente errado com a
 * lista aberta em outra aba. O e-mail no texto é a única coisa que a pessoa
 * confere antes de clicar.
 */
async function agir(a, acao, titulo, explicacao) {
  const motivo = texto('motivo', '', { placeholder: 'por que esta ação?' });
  const corpoModal = el('div', {}, [
    el('p', { class: 'modal__texto', texto: `${explicacao}\n\nConta: ${a.email}` }),
    campo('Motivo', motivo, { dica: 'Vai para a trilha de auditoria, junto com o seu e-mail.' }),
  ]);

  modal(titulo, corpoModal, {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao(titulo, async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/${acao}`, {
            metodo: 'POST', corpo: { motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso(`${titulo}: feito.`);
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: acao === 'suspender' ? 'botao--perigo' : 'botao--forte' }),
    ],
  });
}

function abrirTrocaDePlano(a) {
  const escolha = selecao('plano', catalogo.planos.map((p) => ({
    valor: p.nome,
    rotulo: `${p.rotulo}: ${p.limites.contas ?? '∞'} contas, ${p.limites.transacoes ?? '∞'} lançamentos`,
  })), a.plano);
  const motivo = texto('motivo', '');

  modal('Trocar plano', el('div', {}, [
    el('p', { class: 'modal__texto', texto: `Conta: ${a.email}` }),
    campo('Plano', escolha),
    campo('Motivo', motivo),
    /**
     * ⛔ O aviso do Stripe fica NA TELA, e não só na documentação.
     *
     * A troca de plano aqui não mexe na assinatura do Stripe — é uma
     * divergência real, declarada em `docs/admin.md` e no corpo da resposta da
     * rota. Quem opera o painel não lê nenhum dos dois; ele lê este parágrafo.
     */
    el('p', { class: 'campo__dica', texto: 'A assinatura no Stripe NÃO é alterada por aqui. Ajuste o preço no Dashboard também.' }),
  ]), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Trocar', async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/plano`, {
            metodo: 'PUT', corpo: { plano: escolha.value, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso('Plano trocado. O limite novo vale na próxima requisição do cliente.');
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: 'botao--forte' }),
    ],
  });
}

/**
 * O estado da assinatura, à mão.
 *
 * ⚠️ O AVISO DO STRIPE FICA NA TELA, pelo mesmo motivo do de `abrirTrocaDePlano`:
 * esta é a única ação do painel que escreve uma coluna reservada ao webhook, e
 * quem opera não lê `docs/admin.md` nem o comentário da rota — lê este
 * parágrafo. Ele diz a verdade inteira: vale agora, e cai no próximo evento
 * real da cobrança.
 */
function abrirEstado(a) {
  const escolha = selecao('estado', catalogo.estados.map((e) => ({ valor: e, rotulo: e })), a.estado);
  const motivo = texto('motivo', '');

  modal('Estado da assinatura', el('div', {}, [
    el('p', { class: 'modal__texto', texto: `Conta: ${a.email}` }),
    el('p', { class: 'modal__texto', texto: `Hoje: ${a.estado}` }),
    campo('Novo estado', escolha),
    campo('Motivo', motivo),
    el('p', {
      class: 'campo__dica',
      texto: 'Normalmente quem escreve o estado é o webhook do Stripe. Esta mudança vale imediatamente,'
        + ' mas o próximo evento real da cobrança sobrescreve o que você puser aqui.',
    }),
  ]), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Definir', async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/estado`, {
            metodo: 'PUT', corpo: { estado: escolha.value, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso('Estado definido.');
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: 'botao--forte' }),
    ],
  });
}

function abrirLicenca(a) {
  const acao = selecao('acao', [
    { valor: 'conceder', rotulo: 'Conceder acesso de cortesia' },
    { valor: 'estender', rotulo: 'Estender o prazo atual' },
    { valor: 'renovar', rotulo: 'Renovar: reconta a partir de hoje' },
    { valor: 'revogar', rotulo: 'Revogar a licença' },
  ], a.cortesia_ate || a.licenca_fim ? 'estender' : 'conceder');
  const dias = texto('dias', '30', { inputmode: 'numeric' });
  const motivo = texto('motivo', '');
  const campoDias = campo('Dias', dias, { dica: 'Ignorado ao revogar.' });

  acao.addEventListener('change', () => {
    campoDias.classList.toggle('oculto', acao.value === 'revogar');
  });

  modal('Licença', el('div', {}, [
    el('p', { class: 'modal__texto', texto: `Conta: ${a.email}` }),
    campo('Ação', acao),
    campoDias,
    campo('Motivo', motivo),
    el('p', { class: 'campo__dica', texto: 'A cortesia libera o app até a data escolhida. Se houver cortesia, estender, renovar e revogar afetam esse prazo. A cobrança continua regida pelo Stripe.' }),
  ]), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Aplicar', async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/licenca`, {
            metodo: 'PUT',
            corpo: { acao: acao.value, dias: Number(dias.value), motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso('Licença atualizada.');
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: acao.value === 'revogar' ? 'botao--perigo' : 'botao--forte' }),
    ],
  });
}

/**
 * ⛔ A EXCLUSÃO exige a frase digitada À MÃO, e o campo nasce vazio.
 *
 * Pré-preencher a frase transformaria a barreira em mais um clique — e a frase
 * é a única prova de intenção que separa "abri a ficha errada" de "quero apagar
 * esta conta". É a mesma frase do operador que a ferramenta de linha de comando
 * exige, e ela é DIFERENTE da que o titular digita (ver `core/exclusao.mjs`).
 */
const FRASE_OPERADOR = 'APAGAR A CONTA DESTE ASSINANTE';

function abrirExclusao(a) {
  const frase = texto('confirmacao', '');
  const motivo = texto('motivo', '');

  modal('Excluir assinante', el('div', {}, [
    el('p', { class: 'modal__texto', texto: `Isto apaga o banco e o registro de ${a.email}. Não há volta.` }),
    el('p', { class: 'campo__dica', texto: 'A retenção de 90 dias é respeitada: contas canceladas há pouco tempo são recusadas pelo servidor.' }),
    campo(`Digite: ${FRASE_OPERADOR}`, frase),
    campo('Motivo', motivo),
  ]), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Apagar', async () => {
        // A segunda confirmação é do NAVEGADOR do operador, não do servidor: ela
        // existe para o caso em que a frase foi colada de um chamado.
        if (!await confirmar('Tem certeza?', `Apagar definitivamente ${a.email}?`, { rotuloConfirmar: 'Apagar', perigo: true })) return;
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}`, {
            metodo: 'DELETE',
            corpo: { confirmacao: frase.value, tenant: a.tenant, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirLista();
          aviso('Assinante excluído.');
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: 'botao--perigo' }),
    ],
  });
}

// ---------------------------------------------------------------------------
// Trilha geral
// ---------------------------------------------------------------------------

async function abrirTrilha() {
  const navegacao = ++navegacaoAtual;
  const r = await pedir('/api/admin/auditoria', { query: { limite: 200 } });
  if (navegacao !== navegacaoAtual || !eu) return;

  const colunas = [
    { titulo: 'Quando', render: (x) => quando(x.timestamp) },
    { chave: 'admin_email', titulo: 'Operador' },
    { chave: 'acao', titulo: 'Ação' },
    {
      titulo: 'Assinante',
      render: (x) => (x.alvo_tenant
        ? botao(x.alvo_tenant.slice(0, 12), () => abrirFicha(x.alvo_tenant), { classe: 'botao--mini' })
        : '—'),
    },
    { titulo: 'Mudança', render: resumirMudanca },
    { chave: 'contexto', titulo: 'Motivo' },
  ];

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: 'Trilha de auditoria' }),
      el('p', {
        class: 'tela__subtitulo',
        texto: 'Toda ação de administração, com quem fez, sobre quem, quando e o antes → depois.',
      }),
    ]),
    secao('Últimas 200 ações', tabela(colunas, r.registros, { vazio: 'Nenhuma ação registrada ainda.' })),
  ]));
}

// ---------------------------------------------------------------------------
// Partida
// ---------------------------------------------------------------------------

async function iniciar() {
  const simbolo = document.getElementById('marca-simbolo');
  if (simbolo) simbolo.replaceChildren(marcaY({ tamanho: 30 }));

  /**
   * ⚠️ Não há "restaurar sessão" na partida, e não é omissão: a sessão vive em
   * memória e a página acabou de carregar, então não existe nada a restaurar.
   * Um `GET /api/admin/eu` especulativo aqui responderia 401 sempre, e o painel
   * pareceria estar tentando algo que não pode dar certo.
   */
  desenharEntrada();
}

async function carregarCatalogo() {
  try {
    catalogo = await pedir('/api/admin/planos');
  } catch {
    // Sem catálogo o painel ainda lista e mostra fichas; o que falha é o seletor
    // de plano ficar vazio, e o aviso diz isso em vez de deixar a tela parecer
    // normal com um seletor mudo.
    aviso('não consegui ler a lista de planos do servidor', 'erro');
  }
}

iniciar();
