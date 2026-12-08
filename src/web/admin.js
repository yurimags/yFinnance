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
import {
  mensagemDesativar, mensagemErroAdmin, motivoUsoIndisponivel, podeDesativar,
  rotuloAcaoAuditoria, rotuloAssociacaoRisco, rotuloEstado, rotuloPlano, textoSessoesEncerradas,
} from './admin-dados.js';
import { criarEnvioIdempotente } from './envio-idempotente.js';
import { renderAtendimento } from './atendimento.js';
import { montarUso } from './admin-uso.js';
import { decimal, inteiro } from './formato.js';
import { definirIdioma, idiomaAtual, seletorIdioma, t } from './idioma.js';

const conteudo = document.getElementById('conteudo');
const topoAcoes = document.getElementById('topo-acoes');

/** O token de sessão do operador. Só existe nesta aba, só enquanto ela viver. */
let sessao = null;
let eu = null;
let catalogo = { planos: [], estados: [], acoes_de_licenca: [] };
// Uma resposta atrasada não pode substituir a navegação mais recente.
let navegacaoAtual = 0;
let reabrirTela = () => abrirLista();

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
      ? t('o servidor não respondeu em {segundos}s; tente de novo', 'The server did not respond within {segundos} seconds. Try again.',
        { segundos: inteiro(Math.round(TETO_DE_ESPERA_MS / 1000)) })
      : t('não consegui falar com o servidor; verifique a conexão', 'Could not reach the server. Check your connection.'));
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
      desenharEntrada(t('a sessão expirou; entre de novo', 'Your session has expired. Sign in again.'));
    }
    const e = new Error(mensagemErroAdmin(dados?.erro, r.status));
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
  return d.toLocaleString(idiomaAtual());
}

function dia(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(idiomaAtual());
}

const limite = (valor, ilimitado = t('sem limite', 'Unlimited')) => valor == null ? ilimitado : inteiro(valor);

/** Bytes em unidade legível. O operador quer a ordem de grandeza, não o número. */
function tamanho(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const unidades = ['B', 'kB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < unidades.length - 1) { n /= 1024; i += 1; }
  const casas = i === 0 ? 0 : 1;
  return `${decimal(n, { minimumFractionDigits: casas, maximumFractionDigits: casas })} ${unidades[i]}`;
}

/**
 * A etiqueta de situação. Ela responde à pergunta que o operador realmente faz —
 * *"esta pessoa consegue usar o produto agora?"* — e não "qual é o estado da
 * assinatura no Stripe". Os dois divergem de propósito: uma suspensão ou uma
 * licença revogada fecham a porta sem tocar no estado da cobrança.
 */
function situacao(a) {
  if (a.suspenso) return pill(t('SUSPENSO', 'SUSPENDED'), 'neg');
  if (!a.tem_acesso) return pill(rotuloEstado(a.estado).toLocaleUpperCase(idiomaAtual()), a.estado === 'pendente' ? 'aten' : 'neg');
  return pill(t('ATIVO', 'ACTIVE'), 'pos');
}

// ---------------------------------------------------------------------------
// Casca
// ---------------------------------------------------------------------------

function desenhar(no) {
  conteudo.replaceChildren(no);
  conteudo.focus?.();
}

function desenharTopo() {
  document.title = t('yFinnance · Administração', 'yFinnance · Administration');
  document.querySelector('.pular').textContent = t('Pular para o conteúdo', 'Skip to content');
  document.querySelector('.marca').setAttribute('aria-label',
    t('yFinnance, administração da plataforma', 'yFinnance platform administration'));
  document.querySelector('.marca__sub').textContent = t('Administração da plataforma', 'Platform administration');
  conteudo.setAttribute('aria-label', t('Painel de administração', 'Admin console'));
  const idioma = seletorIdioma(async (valor) => {
    definirIdioma(valor);
    if (!eu) {
      const email = conteudo.querySelector('input[name="email"]')?.value ?? '';
      desenharEntrada(null, email);
    } else {
      desenharTopo();
      try {
        await reabrirTela();
      } catch (e) {
        aviso(e.message, 'erro');
      }
    }
    topoAcoes.querySelector('select')?.focus();
  });
  idioma.id = 'admin-idioma';
  idioma.classList.add('admin-idioma');
  topoAcoes.replaceChildren(idioma);
  if (!eu) return;
  topoAcoes.append(
    el('span', { class: 'hud-rotulo', texto: eu.email }),
    botao(t('Assinantes', 'Subscribers'), () => abrirLista(), { classe: 'botao--fantasma' }),
    botao(t('Uso', 'Usage'), () => abrirUso(), { classe: 'botao--fantasma' }),
    botao(t('Operadores', 'Operators'), () => abrirOperadores(), { classe: 'botao--fantasma' }),
    botao(t('Direitos dos titulares', 'Data subject rights'), () => abrirDireitos(), { classe: 'botao--fantasma' }),
    botao(t('Riscos de cobrança', 'Billing risks'), () => abrirRiscosCobranca(), { classe: 'botao--fantasma' }),
    botao(t('Atendimento', 'Support'), () => abrirAtendimento(), { classe: 'botao--fantasma' }),
    botao(t('Trilha', 'Audit log'), () => abrirTrilha(), { classe: 'botao--fantasma' }),
    botao(t('Sair', 'Sign out'), async () => {
      await pedir('/api/admin/logout', { metodo: 'POST', corpo: {} });
      sessao = null;
      eu = null;
      desenharTopo();
      desenharEntrada(t('sessão encerrada', 'Signed out.'));
    }, { classe: 'botao--fantasma' }),
  );
}

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

function desenharEntrada(mensagem = null, emailDigitado = '') {
  navegacaoAtual += 1;
  desenharTopo();

  const email = texto('email', emailDigitado, { autocomplete: 'username', inputmode: 'email' });
  // `type=password` é do navegador, não nosso: ele é o que impede o campo de
  // aparecer num compartilhamento de tela e o que ativa o gerenciador de senhas.
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: 'current-password' });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const enviar = el('button', { type: 'submit', class: 'botao botao--forte', texto: t('Entrar', 'Sign in') });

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
    const idioma = document.getElementById('admin-idioma');
    idioma.disabled = true;
    erro.textContent = '';
    enviar.disabled = true;
    enviar.textContent = t('Entrando…', 'Signing in…');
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
      enviar.textContent = t('Carregando…', 'Loading…');
      await abrirLista();
      aviso(t('Bem-vindo ao painel.', 'Welcome to the admin console.'));
    } catch (e) {
      // A mensagem vem do servidor e é deliberadamente ambígua ("e-mail ou
      // senha incorretos"): distinguir as duas metades diria a quem sonda quais
      // e-mails são de operador. O painel não a melhora.
      erro.textContent = e.message;
      senha.select?.();
    } finally {
      emVoo = false;
      enviar.disabled = idioma.disabled = false;
      enviar.textContent = t('Entrar', 'Sign in');
    }
  };

  // O mesmo desenho da entrada do app (marca, título na voz da identidade e cartão),
  // com o mesmo formulário e o mesmo fluxo de antes.
  const formulario = el('form', {
    class: 'entrar__cartao',
    onsubmit: (ev) => { ev.preventDefault(); entrar(); },
  }, [
    mensagem ? el('p', { class: 'campo__dica', texto: mensagem }) : null,
    campo(t('E-mail', 'Email'), email),
    campo(t('Senha', 'Password'), senha),
    erro,
    el('div', { class: 'entrar__acao' }, [enviar]),
  ]);

  desenhar(el('div', { class: 'entrar' }, [
    el('div', { class: 'entrar__conteudo' }, [
      el('div', { class: 'entrar__marca' }, [marcaY({ tamanho: 56 }), el('span', { texto: 'yFinnance' })]),
      el('h1', { class: 'entrar__titulo', texto: t('Administração', 'Administration') }),
      el('p', { class: 'entrar__sub', texto: t('Acesso restrito a operadores da plataforma.', 'Access is restricted to platform operators.') }),
      formulario,
    ]),
  ]));
  email.focus();
}

// ---------------------------------------------------------------------------
// Operadores
// ---------------------------------------------------------------------------

async function abrirAtendimento() {
  reabrirTela = abrirAtendimento;
  const navegacao = ++navegacaoAtual;
  const tela = await renderAtendimento(pedir, { operador: true });
  if (navegacao === navegacaoAtual && eu) desenhar(tela);
}

async function abrirDireitos() {
  reabrirTela = abrirDireitos;
  const navegacao = ++navegacaoAtual;
  try {
    const r = await pedir('/api/admin/direitos');
    if (navegacao !== navegacaoAtual || !eu) return;
    const resolver = async (pedido, decisao) => {
      const tipo = pedido.tipo === 'exportar' ? t('baixar uma cópia dos dados', 'download a copy of the data') : t('excluir a conta', 'delete the account');
      const autorizar = decisao === 'autorizar';
      const mensagem = autorizar
          ? t('Você permitirá à sessão que abriu o protocolo {protocolo} {tipo}. A suspensão e o bloqueio financeiro continuam ativos. Confira a legitimidade do pedido antes de autorizar.',
            'You will allow the session that submitted request {protocolo} to {tipo}. The suspension and financial access block stay in place. Verify the request before authorizing it.',
            { protocolo: pedido.protocolo, tipo })
          : t('O protocolo {protocolo} será marcado como não autorizado. O titular verá o resultado em Meus dados.',
            'Request {protocolo} will be declined. The account holder will see the outcome in My data.', { protocolo: pedido.protocolo });
      try {
          if (!await confirmar(autorizar ? t('Autorizar este pedido?', 'Authorize this request?') : t('Recusar este pedido?', 'Decline this request?'), mensagem,
            { rotuloConfirmar: autorizar ? t('Autorizar', 'Authorize') : t('Recusar', 'Decline') })) return;
          await pedir(`/api/admin/direitos/${encodeURIComponent(pedido.protocolo)}/resolver`, { metodo: 'POST', corpo: { decisao } });
          await abrirDireitos();
      } catch (e) { aviso(e.message, 'erro'); }
    };
    desenhar(secao(t('Direitos dos titulares', 'Data subject rights'), [
      el('p', { texto: t('Pedidos de contas sob revisão de segurança. A identidade indicada é a do usuário autenticado que abriu o protocolo. A autorização vale somente para a sessão solicitante e não reabre o uso financeiro.', 'Requests from accounts under security review. The listed user is the signed-in user who submitted the request. Authorization applies only to the requesting session and keeps financial access blocked.') }),
      r.solicitacoes.length ? tabela([
        { chave: 'protocolo', titulo: t('Protocolo', 'Request ID') },
        { chave: 'tenant', titulo: t('Conta', 'Account') },
        { titulo: t('Usuário', 'User'), render: p => `#${p.usuario_id}` },
        { titulo: t('Pedido', 'Request'), render: p => p.tipo === 'exportar' ? t('Cópia dos dados', 'Data export') : t('Exclusão da conta', 'Account deletion') },
        { titulo: t('Criado', 'Created'), render: p => quando(p.criada_em) },
        { titulo: t('Situação', 'Status'), render: p => ({ aberta: t('Aguardando análise', 'Awaiting review'), autorizada: t('Autorizada', 'Authorized'), recusada: t('Não autorizada', 'Declined'), concluida: t('Cópia disponibilizada', 'Export available') }[p.estado] ?? p.estado) },
        { titulo: t('Ações', 'Actions'), render: p => p.estado === 'aberta' ? el('div', { class: 'acoes' }, [
          botao(t('Autorizar', 'Authorize'), () => resolver(p, 'autorizar')),
          botao(t('Recusar', 'Decline'), () => resolver(p, 'recusar'), { classe: 'botao--fantasma' }),
        ]) : '—' },
      ], r.solicitacoes) : el('p', { texto: t('Não há solicitações registradas.', 'No requests have been recorded.') }),
    ]));
  } catch (e) { if (navegacao === navegacaoAtual && eu) aviso(e.message, 'erro'); }
}

async function abrirRiscosCobranca({estado='pendente',antes=null}={}) {
  reabrirTela = () => abrirRiscosCobranca({ estado, antes });
  const navegacao=++navegacaoAtual;
  try {
    const r=await pedir('/api/admin/cobranca/riscos',{query:{estado,antes,limite:50}});
    if(navegacao!==navegacaoAtual||!eu)return;
    const revisar=risco=>{
      const nota=el('textarea',{name:'nota',class:'entrada',rows:3,minlength:10,maxlength:500,required:''});
      const conferido=caixa('conferido_no_stripe',false,t('Conferi este evento no Dashboard ou Workbench da conta Stripe configurada.', 'I checked this event in the Dashboard or Workbench for the configured Stripe account.'));
      const checkbox=conferido.querySelector('input');checkbox.required=true;
      const confirmarRevisao=botao(t('Registrar revisão', 'Record review'),async()=>{
        if(!nota.reportValidity()||!checkbox.reportValidity())return;
        confirmarRevisao.disabled=true;
        try {
          await pedir(`/api/admin/cobranca/riscos/${encodeURIComponent(risco.risco_id)}/resolver`,{metodo:'POST',corpo:{nota:nota.value.trim(),conferido_no_stripe:checkbox.checked}});
          fecharModal();await abrirRiscosCobranca({estado});aviso(t('Revisão registrada. Nenhuma ação financeira foi executada.', 'Review recorded. No financial action was taken.'));
        }catch(e){aviso(e.message,'erro');}finally{confirmarRevisao.disabled=false;}
      });
      modal(t('Revisar risco de cobrança', 'Review billing risk'),[
        el('p',{texto:t('Evento: {evento}. Confira os detalhes no Dashboard da conta Stripe configurada. Registrar a revisão não reembolsa, cancela assinatura ou altera o acesso do titular.',
          'Event: {evento}. Check the details in the configured Stripe account’s Dashboard. Recording this review leaves refunds, subscriptions, and account access unchanged.', { evento: risco.event_id })}),
        campo(t('Nota da revisão', 'Review note'),nota,{dica:t('De 10 a 500 caracteres. Registre a análise e ação realizada; evite dados pessoais, cartões, senhas ou cópias de documentos.', 'Use 10 to 500 characters. Record your findings and any action taken. Exclude personal data, card details, passwords, and copies of documents.')}),
        conferido,
      ],{acoes:[botao(t('Voltar', 'Back'),fecharModal,{classe:'botao--fantasma'}),confirmarRevisao]});
    };
    desenhar(secao(t('Riscos de cobrança', 'Billing risks'),[
      el('p',{texto:t('Estornos, disputas e avisos de possível fraude exigem análise do operador. Esta fila não toma decisões financeiras nem muda acesso automaticamente. Itens sem vínculo também precisam de conferência no Stripe.', 'An operator must review refunds, disputes, and potential fraud alerts. This queue leaves financial decisions and access changes to operators. Check unmatched items in Stripe as well.')}),
      el('div',{class:'acoes'},[
        botao(t('Pendentes', 'Pending'),()=>abrirRiscosCobranca()),
        botao(t('Revisados', 'Reviewed'),()=>abrirRiscosCobranca({estado:'revisada'}),{classe:'botao--fantasma'}),
        botao(t('Todos', 'All'),()=>abrirRiscosCobranca({estado:'todas'}),{classe:'botao--fantasma'}),
      ]),
      r.riscos.length?tabela([
        {chave:'event_id',titulo:t('Evento', 'Event')},
        {titulo:t('Tipo', 'Type'),render:p=>({'charge.refunded':t('Reembolso total ou parcial', 'Full or partial refund'),'charge.dispute.created':t('Disputa', 'Dispute'),'radar.early_fraud_warning.created':t('Aviso de fraude', 'Fraud alert')}[p.tipo]??p.tipo)},
        {titulo:t('Conta', 'Account'),render:p=>p.tenant??t('Sem vínculo local', 'No linked local account')},
        {titulo:t('Associação', 'Association'),render:p=>rotuloAssociacaoRisco(p.associacao)},
        {titulo:t('Recebido', 'Received'),render:p=>quando(p.recebido_em)},
        {titulo:t('Situação', 'Status'),render:p=>p.estado==='revisada'?t('Revisada', 'Reviewed'):t('Pendente', 'Pending')},
        {titulo:t('Revisão', 'Review'),render:p=>p.estado==='pendente'?botao(t('Revisar', 'Review'),()=>revisar(p)):el('span',{texto:p.nota})},
      ],r.riscos):el('p',{texto:t('Nenhum risco nesta seleção.', 'No risks match this selection.')}),
      ...(r.proxima_pagina?[botao(t('Próxima página', 'Next page'),()=>abrirRiscosCobranca({estado,antes:r.proxima_pagina}),{classe:'botao--fantasma'})]:[]),
    ]));
  }catch(e){if(navegacao===navegacaoAtual&&eu)aviso(e.message,'erro');}
}

function abrirUso() {
  reabrirTela = abrirUso;
  const navegacao = ++navegacaoAtual;
  const painel = montarUso({ pedir, abrirConta: abrirFicha, ativo: () => navegacao === navegacaoAtual && eu });
  desenhar(painel.elemento);
  return painel.iniciar();
}

async function abrirOperadores() {
  reabrirTela = abrirOperadores;
  const navegacao = ++navegacaoAtual;
  const r = await pedir('/api/admin/admins');
  if (navegacao !== navegacaoAtual || !eu) return;

  /**
   * ⚠️ `titulo`, não `rotulo`: é o nome que `tabela()` lê para o cabeçalho e
   * para o rótulo de cada célula no celular. Com `rotulo`, as tabelas do painel
   * saíam sem cabeçalho nenhum.
   */
  const colunas = [
    { chave: 'email', titulo: t('E-mail', 'Email') },
    { titulo: t('Nome', 'Name'), render: (o) => o.nome || '—' },
    { titulo: t('Situação', 'Status'), render: (o) => (o.ativo ? pill(t('ATIVO', 'ACTIVE'), 'pos') : pill(t('DESATIVADO', 'DEACTIVATED'), 'neg')) },
    { titulo: t('Último acesso', 'Last access'), render: (o) => quando(o.ultimo_acesso_em) },
    { titulo: t('Desde', 'Since'), render: (o) => dia(o.criado_em) },
    { titulo: t('Ação', 'Action'), render: (o) => acaoDoOperador(o, r.admins) },
  ];

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: t('Operadores', 'Operators') }),
      el('p', {
        class: 'tela__subtitulo',
        texto: t('Quem tem a chave deste painel. Cada operador enxerga a base inteira de clientes.', 'Operators with access to this console. Each operator can view all customer accounts.'),
      }),
    ]),
    el('div', { class: 'acoes-linha' }, [
      botao(t('Novo operador', 'New operator'), () => abrirNovoOperador(), { classe: 'botao--forte' }),
    ]),
    secao(r.admins.length === 1
      ? t('1 operador', '1 operator') : t('{total} operadores', '{total} operators', { total: inteiro(r.admins.length) }), tabela(colunas, r.admins, { vazio: t('Nenhum operador.', 'No operators.') })),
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
      texto: t('Desativar', 'Deactivate'),
      'aria-label': t('Desativar {email}', 'Deactivate {email}', { email: o.email }),
      onclick: () => desativarOperador(o),
    });
  }
  if (decisao.motivo === 'voce') return el('span', { class: 'operador-voce', texto: t('Você', 'You') });
  if (decisao.motivo === 'ultimo') return el('span', { class: 'operador-voce', texto: t('Último ativo', 'Last active operator') });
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
  const cancelar = botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' });
  let janela = null;
  const travar = (travado) => {
    cancelar.disabled = travado;
    janela.bloquearFechamento(travado);
  };

  const confirmarAcao = botao(t('Desativar operador', 'Deactivate operator'), async () => {
    erro.textContent = '';
    confirmarAcao.textContent = t('Desativando…', 'Deactivating…');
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
    aviso(t('Operador desativado.', 'Operator deactivated.') + ' ' + textoSessoesEncerradas(r.sessoes_revogadas));
  }, { classe: 'botao--perigo' });

  janela = modal(t('Desativar operador', 'Deactivate operator'), el('div', {}, [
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
  const erro = el('p', { class: 'campo__erro', role: 'alert' });

  modal(t('Novo operador', 'New operator'), el('div', {}, [
    campo(t('E-mail', 'Email'), email),
    campo(t('Nome', 'Name'), nome, { dica: t('Opcional. Aparece na trilha de auditoria.', 'Optional. Appears in the audit log.') }),
    erro,
    el('p', {
      class: 'campo__dica',
      texto: t('A senha é sorteada pelo servidor e mostrada UMA vez na próxima tela. Se a conexão cair, tente de novo neste formulário para recuperar a mesma criação.',
        'The server generates the password and displays it once on the next screen. If the connection drops, retry from this form to recover the same creation request.'),
    }),
  ]), {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(t('Criar', 'Create'), async () => {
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

  modal(t('Operador criado', 'Operator created'), el('div', {}, [
    el('p', { class: 'modal__texto', texto: t('{email} já pode entrar no painel.', '{email} can now sign in to the admin console.', { email: operador.email }) }),
    campo(t('Senha inicial', 'Initial password'), campoSenha),
    el('p', {
      class: 'campo__dica',
      texto: t('Copie agora. Esta tela não tem uma consulta posterior de senha. Se a resposta de criação se perder, repita no mesmo formulário para recuperar o mesmo pedido.',
        'Copy the password now. This is the only screen that displays it. If the response is lost, retry from the same form to recover the original request.'),
    }),
  ]), {
    acoes: [
      botao(t('Copiar', 'Copy'), async () => {
        campoSenha.select();
        // `clipboard` pode não existir (contexto não seguro) ou ser negado. O
        // `select()` acima já deixou tudo marcado, então o Ctrl+C continua
        // valendo — e o aviso diz qual dos dois aconteceu em vez de fingir.
        try {
          await navigator.clipboard.writeText(senha);
          aviso(t('Senha copiada.', 'Password copied.'));
        } catch {
          aviso(t('Não consegui copiar; a senha está selecionada, use Ctrl+C.', 'Could not copy the password. It is selected so you can press Ctrl+C.'), 'erro');
        }
      }, {}),
      botao(t('Fechar', 'Close'), async () => {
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
  reabrirTela = abrirLista;
  const navegacao = ++navegacaoAtual;
  if (catalogo.planos.length === 0) await carregarCatalogo();

  const r = await pedir('/api/admin/assinantes', { query: filtros });
  if (navegacao !== navegacaoAtual || !eu) return;

  const busca = texto('busca', filtros.busca, { placeholder: t('e-mail ou identificador…', 'Email or ID…') });
  const estado = selecao('estado', [
    { valor: '', rotulo: t('Todos os estados', 'All statuses') },
    ...catalogo.estados.map((e) => ({ valor: e, rotulo: rotuloEstado(e) })),
  ], filtros.estado);
  const plano = selecao('plano', [
    { valor: '', rotulo: t('Todos os planos', 'All plans') },
    ...catalogo.planos.map((p) => ({ valor: p.nome, rotulo: rotuloPlano(p.nome, p.rotulo) })),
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
    campo(t('Buscar', 'Search'), busca),
    campo(t('Estado', 'Status'), estado),
    campo(t('Plano', 'Plan'), plano),
    el('div', { class: 'filtro__acoes' }, [
      el('button', { type: 'submit', class: 'botao botao--forte', texto: t('Filtrar', 'Filter') }),
      botao(t('Limpar', 'Clear'), () => aplicar({ busca: '', estado: '', plano: '' }), { classe: 'botao--fantasma' }),
    ]),
  ]);
  estado.addEventListener('change', () => aplicar({ estado: estado.value }));
  plano.addEventListener('change', () => aplicar({ plano: plano.value }));

  const colunas = [
    { chave: 'email', titulo: t('E-mail', 'Email') },
    { titulo: t('Identificador', 'ID'), render: (a) => el('code', { texto: a.tenant }) },
    { titulo: t('Situação', 'Status'), render: situacao },
    { titulo: t('Plano', 'Plan'), render: (a) => rotuloPlano(a.plano, a.plano_rotulo) },
    { titulo: t('Licença até', 'License until'), render: (a) => dia(a.cortesia_ate ?? a.licenca_fim) },
    { titulo: t('Desde', 'Since'), render: (a) => dia(a.criado_em) },
    { titulo: '', render: (a) => botao(t('Abrir', 'Open'), () => abrirFicha(a.tenant), { classe: 'botao--mini' }) },
  ];

  const paginacao = el('div', { class: 'acoes-linha' }, [
    el('span', { class: 'hud-rotulo', texto: t('{total} assinante(s) · página {pagina} de {paginas}', r.total === 1
      ? '{total} subscriber · page {pagina} of {paginas}' : '{total} subscribers · page {pagina} of {paginas}',
    { total: inteiro(r.total), pagina: inteiro(r.pagina), paginas: inteiro(r.paginas) }) }),
    botao(t('Anterior', 'Previous'), () => aplicar({ pagina: r.pagina - 1 }), {
      classe: 'botao--fantasma', desabilitado: r.pagina <= 1,
    }),
    botao(t('Próxima', 'Next'), () => aplicar({ pagina: r.pagina + 1 }), {
      classe: 'botao--fantasma', desabilitado: r.pagina >= r.paginas,
    }),
  ]);

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: t('Assinantes', 'Subscribers') }),
      el('p', { class: 'tela__subtitulo', texto: t('Plano, licença e acesso de cada conta da plataforma.', 'Plan, license, and access for each platform account.') }),
    ]),
    secao(t('Filtros', 'Filters'), barra),
    secao(t('Contas', 'Accounts'), el('div', {}, [
      tabela(colunas, r.itens, { vazio: t('Nenhum assinante casa com este filtro.', 'No subscribers match the filters.') }),
      paginacao,
    ])),
  ]));
}

// ---------------------------------------------------------------------------
// Ficha de um assinante
// ---------------------------------------------------------------------------

async function abrirFicha(tenant) {
  reabrirTela = () => abrirFicha(tenant);
  const navegacao = ++navegacaoAtual;
  const r = await pedir(`/api/admin/assinantes/${encodeURIComponent(tenant)}`);
  if (navegacao !== navegacaoAtual || !eu) return;
  const a = r.assinante;
  const uso = r.uso;

  const identidade = pauta([
    linha(t('E-mail', 'Email'), a.email),
    linha(t('Identificador', 'ID'), a.tenant),
    linha(t('Estado da assinatura', 'Subscription status'), rotuloEstado(a.estado)),
    linha(t('Acesso agora', 'Current access'), a.tem_acesso ? t('liberado', 'Granted') : t('bloqueado', 'Blocked')),
    linha(t('Cobrança no Stripe', 'Stripe billing'), a.tem_cobranca ? t('vinculada', 'Linked') : t('sem cliente', 'No customer')),
    linha(t('Criado em', 'Created at'), quando(a.criado_em)),
    linha(t('Atualizado em', 'Updated at'), quando(a.atualizado_em)),
  ]);

  const licenca = pauta([
    linha(t('Plano', 'Plan'), rotuloPlano(a.plano, a.plano_rotulo)),
    linha(t('Limite de contas', 'Account limit'), limite(a.limites?.contas)),
    linha(t('Limite de lançamentos', 'Entry limit'), limite(a.limites?.transacoes)),
    linha(t('Cortesia até', 'Complimentary access until'), quando(a.cortesia_ate)),
    linha(t('Vigência desde', 'Effective since'), quando(a.licenca_inicio)),
    linha(t('Vigência até', 'Effective until'), quando(a.licenca_fim) === '—' ? t('sem prazo', 'No expiration') : quando(a.licenca_fim)),
    linha(t('Graça até', 'Grace period until'), quando(a.graca_ate)),
    linha(t('Retenção até', 'Retention until'), quando(a.retencao_ate)),
    linha(t('Suspenso em', 'Suspended at'), quando(a.suspenso_em)),
    linha(t('Motivo da suspensão', 'Reason for suspension'), a.suspensao_motivo ?? '—'),
  ]);

  const cartoes = uso.disponivel
    ? kpis([
      kpi({ rotulo: t('Contas', 'Accounts'), texto: inteiro(uso.contas), icone: 'contas', tom: 'info' }),
      kpi({ rotulo: t('Lançamentos', 'Entries'), texto: inteiro(uso.transacoes), icone: 'transacoes', tom: 'info' }),
      kpi({ rotulo: t('Banco', 'Database'), texto: tamanho(uso.bytes), icone: 'importar', tom: 'info' }),
      kpi({ rotulo: t('Último acesso', 'Last access'), texto: dia(uso.ultimo_acesso_em), icone: 'alvo', tom: 'info' }),
    ])
    // Sem banco, o painel DIZ isso em vez de mostrar quatro zeros — zero é
    // indistinguível de "entrou e não usou", e a diferença muda o atendimento.
    : el('p', { class: 'estado-vazio__texto', texto: t('Uso indisponível: {motivo}', 'Usage unavailable: {motivo}', { motivo: motivoUsoIndisponivel(uso.motivo) }) });

  const acoes = el('div', { class: 'acoes-linha' }, [
    botao(t('Trocar plano', 'Change plan'), () => abrirTrocaDePlano(a), { classe: 'botao--forte' }),
    botao(t('Licença', 'License'), () => abrirLicenca(a), {}),
    botao(t('Estado', 'Status'), () => abrirEstado(a), {}),
    a.suspenso
      ? botao(t('Reativar', 'Reactivate'), () => agir(a, 'reativar', t('Reativar assinante', 'Reactivate subscriber'), t('O acesso volta imediatamente.', 'Access is restored immediately.')), {})
      : botao(t('Suspender', 'Suspend'), () => agir(a, 'suspender', t('Suspender assinante', 'Suspend subscriber'), t('O acesso é cortado imediatamente, sem tocar na cobrança.', 'Access is blocked immediately. Billing continues as configured.')), { classe: 'botao--perigo' }),
    botao(t('Excluir', 'Delete'), () => abrirExclusao(a), { classe: 'botao--perigo' }),
    botao(t('Voltar', 'Back'), () => abrirLista(), { classe: 'botao--fantasma' }),
  ]);

  const trilha = tabela([
    { titulo: t('Quando', 'When'), render: (x) => quando(x.timestamp) },
    { titulo: t('Ação', 'Action'), render: (x) => rotuloAcaoAuditoria(x.acao) },
    { chave: 'admin_email', titulo: t('Operador', 'Operator') },
    { titulo: t('Mudança', 'Change'), render: (x) => resumirMudanca(x) },
    { chave: 'contexto', titulo: t('Motivo', 'Reason') },
  ], r.trilha, { vazio: t('Nenhuma ação de administração nesta conta.', 'No administrative actions for this account.') });

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: a.email }),
      el('p', { class: 'tela__subtitulo' }, [situacao(a)]),
    ]),
    acoes,
    cartoes,
    el('div', { class: 'grade grade--2' }, [
      secao(t('Identidade', 'Identity'), identidade),
      secao(t('Plano e licença', 'Plan and license'), licenca),
    ]),
    secao(t('Trilha desta conta', 'Account audit log'), trilha),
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
  if (!x.depois) return t('conta removida', 'Account removed');
  if (!x.antes) return t('conta criada', 'Account created');

  const rotulos = {
    plano: t('Plano', 'Plan'),
    licenca_fim: t('Fim da licença', 'License end'),
    cortesia_ate: t('Cortesia até', 'Complimentary access until'),
    suspenso: t('Suspensão', 'Suspension'),
    estado: t('Estado', 'Status'),
  };
  const mudou = [];
  for (const [chave, rotulo] of Object.entries(rotulos)) {
    if (JSON.stringify(x.antes[chave]) !== JSON.stringify(x.depois[chave])) {
      mudou.push(`${rotulo}: ${formatarValor(x.antes[chave], chave)} → ${formatarValor(x.depois[chave], chave)}`);
    }
  }
  return mudou.length ? mudou.join(' · ') : '—';
}

const formatarValor = (v, chave) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? t('sim', 'Yes') : t('não', 'No');
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return dia(v);
  if (chave === 'estado') return rotuloEstado(v);
  if (chave === 'plano') return rotuloPlano(v);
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
  const motivo = texto('motivo', '', { placeholder: t('por que esta ação?', 'Why are you taking this action?') });
  const corpoModal = el('div', {}, [
    el('p', { class: 'modal__texto', texto: explicacao + '\n\n' + t('Conta: {email}', 'Account: {email}', { email: a.email }) }),
    campo(t('Motivo', 'Reason'), motivo, { dica: t('Vai para a trilha de auditoria, junto com o seu e-mail.', 'The audit log will record this along with your email.') }),
  ]);

  modal(titulo, corpoModal, {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(titulo, async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/${acao}`, {
            metodo: 'POST', corpo: { motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso(t('{acao}: feito.', '{acao}: done.', { acao: titulo }));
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
    rotulo: t('{plano}: {contas} contas, {lancamentos} lançamentos', '{plano}: {contas} accounts, {lancamentos} entries', {
      plano: rotuloPlano(p.nome, p.rotulo), contas: limite(p.limites.contas, '∞'), lancamentos: limite(p.limites.transacoes, '∞'),
    }),
  })), a.plano);
  const motivo = texto('motivo', '');

  modal(t('Trocar plano', 'Change plan'), el('div', {}, [
    el('p', { class: 'modal__texto', texto: t('Conta: {email}', 'Account: {email}', { email: a.email }) }),
    campo(t('Plano', 'Plan'), escolha),
    campo(t('Motivo', 'Reason'), motivo),
    /**
     * ⛔ O aviso do Stripe fica NA TELA, e não só na documentação.
     *
     * A troca de plano aqui não mexe na assinatura do Stripe — é uma
     * divergência real, declarada em `docs/admin.md` e no corpo da resposta da
     * rota. Quem opera o painel não lê nenhum dos dois; ele lê este parágrafo.
     */
    el('p', { class: 'campo__dica', texto: t('A assinatura no Stripe NÃO é alterada por aqui. Ajuste o preço no Dashboard também.', 'This action leaves the Stripe subscription unchanged. Adjust the price in the Stripe Dashboard too.') }),
  ]), {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(t('Trocar', 'Change'), async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/plano`, {
            metodo: 'PUT', corpo: { plano: escolha.value, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso(t('Plano trocado. O limite novo vale na próxima requisição do cliente.', 'Plan changed. The new limit applies on the customer’s next request.'));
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
  const escolha = selecao('estado', catalogo.estados.map((e) => ({ valor: e, rotulo: rotuloEstado(e) })), a.estado);
  const motivo = texto('motivo', '');

  modal(t('Estado da assinatura', 'Subscription status'), el('div', {}, [
    el('p', { class: 'modal__texto', texto: t('Conta: {email}', 'Account: {email}', { email: a.email }) }),
    el('p', { class: 'modal__texto', texto: t('Hoje: {estado}', 'Current status: {estado}', { estado: rotuloEstado(a.estado) }) }),
    campo(t('Novo estado', 'New status'), escolha),
    campo(t('Motivo', 'Reason'), motivo),
    el('p', {
      class: 'campo__dica',
      texto: t('Normalmente quem escreve o estado é o webhook do Stripe. Esta mudança vale imediatamente, mas o próximo evento real da cobrança sobrescreve o que você puser aqui.',
        'The Stripe webhook usually sets the subscription status. This change takes effect immediately. The next Stripe billing event can overwrite it.'),
    }),
  ]), {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(t('Definir', 'Set'), async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/estado`, {
            metodo: 'PUT', corpo: { estado: escolha.value, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso(t('Estado definido.', 'Status set.'));
        } catch (e) {
          aviso(e.message, 'erro');
        }
      }, { classe: 'botao--forte' }),
    ],
  });
}

function abrirLicenca(a) {
  const acao = selecao('acao', [
    { valor: 'conceder', rotulo: t('Conceder acesso de cortesia', 'Grant complimentary access') },
    { valor: 'estender', rotulo: t('Estender o prazo atual', 'Extend the current term') },
    { valor: 'renovar', rotulo: t('Renovar: reconta a partir de hoje', 'Renew starting today') },
    { valor: 'revogar', rotulo: t('Revogar a licença', 'Revoke the license') },
  ], a.cortesia_ate || a.licenca_fim ? 'estender' : 'conceder');
  const dias = texto('dias', '30', { inputmode: 'numeric' });
  const motivo = texto('motivo', '');
  const campoDias = campo(t('Dias', 'Days'), dias, { dica: t('Ignorado ao revogar.', 'Ignored when revoking.') });

  acao.addEventListener('change', () => {
    campoDias.classList.toggle('oculto', acao.value === 'revogar');
  });

  modal(t('Licença', 'License'), el('div', {}, [
    el('p', { class: 'modal__texto', texto: t('Conta: {email}', 'Account: {email}', { email: a.email }) }),
    campo(t('Ação', 'Action'), acao),
    campoDias,
    campo(t('Motivo', 'Reason'), motivo),
    el('p', { class: 'campo__dica', texto: t('A cortesia libera o app até a data escolhida. Se houver cortesia, estender, renovar e revogar afetam esse prazo. A cobrança continua regida pelo Stripe.', 'Complimentary access unlocks the app through the chosen date. Extending, renewing, and revoking adjust that term. Stripe continues to manage billing.') }),
  ]), {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(t('Aplicar', 'Apply'), async () => {
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}/licenca`, {
            metodo: 'PUT',
            corpo: { acao: acao.value, dias: Number(dias.value), motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirFicha(a.tenant);
          aviso(t('Licença atualizada.', 'License updated.'));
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
  const fraseLocal = t(FRASE_OPERADOR, 'DELETE THIS SUBSCRIBER ACCOUNT');
  const frase = texto('confirmacao', '', { spellcheck: 'false', autocomplete: 'off' });
  const motivo = texto('motivo', '');

  modal(t('Excluir assinante', 'Delete subscriber'), el('div', {}, [
    el('p', { class: 'modal__texto', texto: t('Isto apaga o banco e o registro de {email}. Não há volta.', 'This permanently deletes the database and record for {email}.', { email: a.email }) }),
    el('p', { class: 'campo__dica', texto: t('A retenção de 90 dias é respeitada: contas canceladas há pouco tempo são recusadas pelo servidor.', 'A 90-day retention period applies. The server rejects deletion for recently canceled accounts.') }),
    campo(t('Digite: {frase}', 'Type: {frase}', { frase: fraseLocal }), frase),
    campo(t('Motivo', 'Reason'), motivo),
  ]), {
    acoes: [
      botao(t('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(t('Apagar', 'Delete'), async () => {
        if (frase.value !== fraseLocal) {
          aviso(t('Digite a frase de confirmação exatamente como aparece.', 'Enter the confirmation phrase exactly as shown.'), 'erro');
          frase.focus();
          return;
        }
        // A segunda confirmação é do NAVEGADOR do operador, não do servidor: ela
        // existe para o caso em que a frase foi colada de um chamado.
        if (!await confirmar(t('Tem certeza?', 'Are you sure?'), t('Apagar definitivamente {email}?', 'Permanently delete {email}?', { email: a.email }), { rotuloConfirmar: t('Apagar', 'Delete'), perigo: true })) return;
        try {
          await pedir(`/api/admin/assinantes/${encodeURIComponent(a.tenant)}`, {
            metodo: 'DELETE',
            corpo: { confirmacao: FRASE_OPERADOR, tenant: a.tenant, motivo: motivo.value.trim() },
          });
          fecharModal();
          await abrirLista();
          aviso(t('Assinante excluído.', 'Subscriber deleted.'));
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
  reabrirTela = abrirTrilha;
  const navegacao = ++navegacaoAtual;
  const r = await pedir('/api/admin/auditoria', { query: { limite: 200 } });
  if (navegacao !== navegacaoAtual || !eu) return;

  const colunas = [
    { titulo: t('Quando', 'When'), render: (x) => quando(x.timestamp) },
    { chave: 'admin_email', titulo: t('Operador', 'Operator') },
    { titulo: t('Ação', 'Action'), render: (x) => rotuloAcaoAuditoria(x.acao) },
    {
      titulo: t('Assinante', 'Subscriber'),
      render: (x) => (x.alvo_tenant
        ? botao(x.alvo_tenant.slice(0, 12), () => abrirFicha(x.alvo_tenant), { classe: 'botao--mini' })
        : '—'),
    },
    { titulo: t('Mudança', 'Change'), render: resumirMudanca },
    { chave: 'contexto', titulo: t('Motivo', 'Reason') },
  ];

  desenhar(el('div', {}, [
    el('div', { class: 'tela__cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: t('Trilha de auditoria', 'Audit log') }),
      el('p', {
        class: 'tela__subtitulo',
        texto: t('Toda ação de administração, com quem fez, sobre quem, quando e o antes → depois.', 'Administrative actions with the operator, affected account, time, and before-and-after values.'),
      }),
    ]),
    secao(t('Últimas 200 ações', 'Latest 200 actions'), tabela(colunas, r.registros, { vazio: t('Nenhuma ação registrada ainda.', 'No actions have been recorded yet.') })),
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
    aviso(t('não consegui ler a lista de planos do servidor', 'Could not load the plan list from the server.'), 'erro');
  }
}

iniciar();
