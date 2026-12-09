import { el, modal } from './componentes.js';
import { paginaMais } from './mais.js';
import { botaoAcao, cartao, selo } from './pecas.js';
import { brl, data, instante, numero } from './formato.js';
import { t } from './idioma.js';

const API = '/api/open-finance';
const ESCOPO = new Map([['contas', 'Contas'], ['transacoes', 'Transações']]);
const CONSENTIMENTO = new Map([
  ['pendente', ['Aguardando autorização', 'neutro']],
  ['ativo', ['Consentimento ativo', 'bom']],
  ['revogacao_pendente', ['Revogação pendente', 'alerta']],
  ['revogado', ['Consentimento revogado', 'neutro']],
  ['expirado', ['Consentimento expirado', 'alerta']],
]);
const SINCRONIZACAO = new Map([
  ['nunca', 'Ainda não sincronizada'],
  ['em_andamento', 'Em andamento'],
  ['concluida', 'Concluída'],
  ['falhou', 'Falhou. Você pode tentar de novo.'],
]);

function par(rotulo, valor) {
  return el('div', {}, [el('dt', { texto: rotulo }), el('dd', { texto: valor })]);
}

function dadosAutorizados(conexao) {
  return conexao.escopo.map((dado) => ESCOPO.get(dado) ?? dado).join(', ');
}

function linhaExtrato(tx) {
  const valor = tx.moeda === 'BRL' ? brl(tx.valor_centavos, { sinal: 'sempre' }) : tx.moeda + ' ' + numero(tx.valor_centavos);
  return el('li', { class: 'open-finance__linha' }, [
    el('span', {}, [
      el('strong', { texto: tx.descricao }),
      el('span', { class: 'texto-suave', texto: tx.conta }),
      el('time', { class: 'texto-suave', datetime: tx.data, texto: data(tx.data) }),
    ]),
    el('span', { class: 'num open-finance__valor', texto: valor }),
  ]);
}

function secaoExtrato(consultar) {
  const conteudo = el('div', { class: 'open-finance__extrato-conteudo' });
  const status = el('p', { role: 'status', class: 'open-finance__estado' });
  const erro = el('p', { role: 'alert', class: 'campo__erro open-finance__estado' });
  const extrato = el('details', { class: 'open-finance__extrato' }, [
    el('summary', { texto: 'Ver extrato importado' }), status, erro, conteudo,
  ]);
  let carregado = false;
  let carregando = false;
  async function carregar() {
    if (carregado || carregando) return;
    carregando = true;
    erro.textContent = '';
    status.textContent = 'Carregando extrato…';
    try {
      const { transacoes } = await consultar();
      status.textContent = transacoes.length ? '' : 'Este extrato está vazio. Sincronize a conexão para buscar transações.';
      conteudo.replaceChildren(...(transacoes.length
        ? [el('ul', { class: 'open-finance__movimentos', 'aria-label': 'Transações importadas' }, transacoes.map(linhaExtrato))]
        : []));
      carregado = true;
    } catch {
      status.textContent = '';
      erro.textContent = 'Não foi possível carregar o extrato. Consulte o estado da conexão e tente novamente.';
      if (!conteudo.firstChild) conteudo.append(botaoAcao('Tentar carregar extrato', carregar, { secundario: true }));
    } finally {
      carregando = false;
    }
  }
  extrato.addEventListener('toggle', () => { if (extrato.open && extrato.isConnected) void carregar(); });
  return extrato;
}

function cartaoConexao(api, termo, inicial) {
  let conexao = inicial;
  let operando = false;
  let leituraBloqueada = false;
  const caminho = API + '/conexoes/' + encodeURIComponent(inicial.id);
  const corpo = el('div', { class: 'open-finance__corpo' });
  const status = el('p', { role: 'status', class: 'open-finance__estado' });
  const erro = el('p', { role: 'alert', class: 'campo__erro open-finance__estado' });
  const no = el('li', { class: 'open-finance__conexao' }, [corpo, status, erro]);

  async function consultarConexao() {
    const { conexoes } = await api(API);
    const atual = conexoes.find((c) => c.id === inicial.id);
    if (!atual) throw new Error('Conexão indisponível.');
    return atual;
  }

  async function operar(acao, espera, mensagem, corpoApi = null) {
    if (operando) return;
    operando = true;
    const consulta = acao === 'atualizar';
    const botoes = [...corpo.querySelectorAll('button')];
    const devolverFoco = corpo.contains(document.activeElement) || document.activeElement === document.body;
    botoes.forEach((b) => { b.disabled = true; });
    erro.textContent = '';
    status.textContent = espera;
    if (acao === 'revogar') {
      leituraBloqueada = true;
      corpo.querySelector('details')?.remove();
    }
    try {
      const r = consulta
        ? { conexao: await consultarConexao() }
        : await api(caminho + '/' + acao, { metodo: 'POST', corpo: corpoApi });
      conexao = r.conexao;
      leituraBloqueada = false;
      status.textContent = mensagem(r);
      desenhar();
    } catch (falha) {
      status.textContent = '';
      erro.textContent = consulta
        ? 'Não foi possível atualizar o estado da conexão. Tente novamente.'
        : 'Não foi possível concluir a operação. Confira o estado da conexão antes de tentar novamente.';
      // A operação pode ter alterado o estado antes de devolver erro ou perder a resposta.
      if (!consulta) {
        try {
          conexao = await consultarConexao();
          leituraBloqueada = false;
          desenhar();
          if (acao === 'sincronizar' && falha.status === 409 && conexao.sincronizacao_status === 'em_andamento') {
            erro.textContent = 'Já existe uma sincronização em andamento. Aguarde para tentar novamente.';
          }
        } catch {
          if (leituraBloqueada) erro.textContent = 'Não foi possível confirmar a revogação. Recarregue a página para verificar o consentimento.';
        }
      }
    } finally {
      operando = false;
      botoes.forEach((b) => { b.disabled = false; });
      if (devolverFoco && no.isConnected && document.activeElement === document.body) {
        corpo.querySelector('h3').focus();
      }
    }
  }

  function confirmarRevogacao() {
    const confirmar = botaoAcao('Revogar consentimento', () => {
      dialogo.fechar();
      return revogar();
    });
    const cancelar = botaoAcao('Cancelar', () => dialogo.fechar(), { secundario: true });
    const dialogo = modal('Revogar consentimento', [
      el('p', { texto: 'A revogação de ' + conexao.instituicao_nome + ' interrompe as sincronizações e apaga o extrato importado desta conexão.' }),
    ], { acoes: [cancelar, confirmar] });
  }

  function revogar() {
    const pendente = conexao.consentimento_status === 'pendente';
    return operar('revogar', 'Encerrando autorização…', () => pendente ? 'Solicitação cancelada.' : 'Consentimento revogado.');
  }

  function desenhar() {
    const situacao = conexao.consentimento_status;
    const [consentimento, tom] = CONSENTIMENTO.get(situacao) ?? ['Estado indisponível', 'neutro'];
    const ativo = situacao === 'ativo';
    const pendente = situacao === 'pendente';
    const statusSync = SINCRONIZACAO.get(conexao.sincronizacao_status) ?? 'Estado indisponível';
    const atualizar = () => botaoAcao('Atualizar status', () =>
      operar('atualizar', 'Consultando estado da conexão…', () => 'Estado da conexão atualizado.'), { secundario: true });
    const sincronizar = () => operar('sincronizar', 'Sincronizando extrato…', ({ importadas }) =>
      importadas === 0 ? 'Sincronização concluída. Nenhuma transação nova.' :
        importadas === 1 ? 'Sincronização concluída. Uma transação importada.' :
          'Sincronização concluída. ' + importadas + ' transações importadas.');
    corpo.replaceChildren(
      el('div', { class: 'open-finance__cabecalho' }, [
        el('h3', { tabindex: '-1', texto: conexao.instituicao_nome }),
        selo(consentimento, { tom }),
      ]),
      el('dl', { class: 'open-finance__dados' }, [
        par('Solicitado em', instante(conexao.solicitado_em)),
        conexao.consentido_em ? par('Autorizado em', instante(conexao.consentido_em)) : null,
        conexao.expira_em ? par('Válido até', instante(conexao.expira_em)) : null,
        conexao.revogado_em ? par('Revogado em', instante(conexao.revogado_em)) : null,
        par('Sincronização', statusSync),
        conexao.ultima_sincronizacao_em ? par('Última sincronização', instante(conexao.ultima_sincronizacao_em)) : null,
        ativo ? par('Dados autorizados', dadosAutorizados(conexao)) : null,
        ativo ? par('Finalidade', conexao.finalidade) : null,
      ]),
      pendente ? el('section', { class: 'open-finance__termo', 'aria-label': 'Dados da autorização' }, [
        el('h4', { texto: 'Revise a autorização' }),
        el('dl', { class: 'open-finance__dados' }, [
          par('Instituição', conexao.instituicao_nome),
          par('Finalidade', conexao.finalidade),
          par('Dados compartilhados', dadosAutorizados(conexao)),
          par('Validade após autorizar', termo.validade_dias + ' dias'),
        ]),
        el('div', { class: 'open-finance__acoes' }, [
          botaoAcao('Autorizar compartilhamento', () =>
            operar('consentir', 'Registrando autorização…', () => 'Consentimento autorizado.', {
              aceite: true, termo_versao: conexao.termo_versao,
            })),
          botaoAcao('Cancelar solicitação', revogar, { secundario: true }),
        ]),
      ]) : null,
      ativo || situacao === 'expirado' ? el('div', { class: 'open-finance__acoes' }, [
        ativo ? botaoAcao('Sincronizar extrato', sincronizar) : null,
        ativo && conexao.sincronizacao_status === 'em_andamento' ? atualizar() : null,
        el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Revogar consentimento', onclick: confirmarRevogacao }),
      ]) : null,
      situacao === 'revogacao_pendente' ? el('div', { class: 'open-finance__revogacao' }, [
        el('p', { class: 'texto-suave', texto: 'A leitura foi interrompida. Conclua a revogação para confirmar o encerramento.' }),
        el('div', { class: 'open-finance__acoes' }, [
          botaoAcao('Concluir revogação', revogar), atualizar(),
        ]),
      ]) : null,
      ativo && !leituraBloqueada ? secaoExtrato(() => api(caminho + '/transacoes')) : null,
    );
  }
  desenhar();
  return no;
}

function listaDeConexoes(api, resposta, status) {
  const vazio = el('p', { class: 'texto-suave', texto: 'Você ainda não conectou uma instituição.' });
  const lista = el('ul', { class: 'open-finance__lista', 'aria-label': 'Suas conexões' },
    resposta.conexoes.map((conexao) => cartaoConexao(api, resposta, conexao)));
  vazio.hidden = lista.childElementCount > 0;
  const erro = el('p', { role: 'alert', class: 'campo__erro open-finance__estado' });
  const banco = el('select', { class: 'entrada', id: 'open-finance-instituicao', required: true }, [
    el('option', { value: '', texto: 'Selecione um banco fictício' }),
    ...resposta.instituicoes.map(({ id, nome }) => el('option', { value: id, texto: nome })),
  ]);
  const botao = el('button', { type: 'submit', class: 'acao', texto: 'Revisar autorização' });
  let preparando = false;
  const formulario = el('form', { class: 'open-finance__formulario', onsubmit: async (e) => {
    e.preventDefault();
    if (preparando || !banco.value) return;
    preparando = true;
    botao.disabled = banco.disabled = true;
    erro.textContent = '';
    status.textContent = 'Preparando autorização…';
    try {
      const { conexao } = await api(API + '/conexoes', { metodo: 'POST', corpo: { instituicao_id: banco.value } });
      const item = cartaoConexao(api, resposta, conexao);
      lista.prepend(item);
      vazio.hidden = true;
      banco.value = '';
      status.textContent = 'Autorização pronta para revisão.';
      if (item.isConnected && document.activeElement === document.body) item.querySelector('h3').focus();
    } catch {
      status.textContent = '';
      erro.textContent = 'Não foi possível preparar a autorização. Atualize a página antes de tentar novamente.';
    } finally {
      preparando = false;
      botao.disabled = banco.disabled = false;
    }
  } }, [
    el('div', { class: 'campo' }, [el('label', { for: banco.id, class: 'campo__rotulo', texto: 'Instituição' }), banco]),
    botao,
  ]);
  return [
    cartao([formulario, erro], { titulo: 'Adicionar conexão' }),
    cartao([vazio, lista], { titulo: 'Suas conexões' }),
  ];
}

export function renderOpenFinance(api, { disponivel = true } = {}) {
  if (!disponivel) {
    return paginaMais('Open Finance', cartao([
      el('p', { role: 'status', texto: t('A conexão com bancos ainda não está disponível. Você pode importar o extrato do seu banco por arquivo.', 'Bank connections are not yet available. You can import a statement from your bank as a file.') }),
      el('a', { class: 'mais-link', href: '#/importar', texto: t('Importar extrato', 'Import a statement') }),
    ], { titulo: t('Conexão indisponível', 'Connection unavailable') }));
  }
  const conteudo = el('div', { class: 'open-finance__paineis' });
  const status = el('p', { role: 'status', class: 'open-finance__estado', texto: 'Carregando conexões…' });
  const erro = el('p', { role: 'alert', class: 'campo__erro open-finance__estado' });
  async function carregar() {
    status.textContent = 'Carregando conexões…';
    erro.textContent = '';
    try {
      conteudo.replaceChildren(...listaDeConexoes(api, await api(API), status));
      status.textContent = '';
    } catch {
      status.textContent = '';
      erro.textContent = 'Não foi possível consultar suas conexões.';
      if (!conteudo.firstChild) conteudo.append(botaoAcao('Tentar novamente', carregar, { secundario: true }));
    }
  }
  void carregar();
  return paginaMais('Open Finance', [
    el('div', { class: 'open-finance' }, [status, erro, conteudo]),
  ], 'Ambiente de teste. Conecte bancos fictícios para consultar contas e transações em modo somente leitura.');
}
