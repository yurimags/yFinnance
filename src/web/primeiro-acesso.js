import { t } from './idioma.js';
import { el, icone, marcaY } from './componentes.js';
import { hojeISO, paraCampo, paraCentavos } from './formato.js';
import { cartao } from './pecas.js';

const temContaAtiva = (contas) => contas.some((c) => !c.arquivada);

export function etapaInicial({ guardada, contas, transacoes }) {
  if (guardada === 'concluido') return null;
  if (guardada === 'whatsapp') return 'whatsapp';
  if (guardada === 'conta' || guardada === 'gasto') {
    if (transacoes > 0) return 'whatsapp';
    if (guardada === 'gasto' || temContaAtiva(contas)) return 'gasto';
    return 'conta';
  }
  return contas.length === 0 && transacoes === 0 ? 'conta' : null;
}

export function dadosPrimeiraConta(nome, saldo, hoje) {
  if (!nome.trim()) throw Object.assign(new Error(t('Informe o nome da conta.', 'Enter an account name.')), { campo: 'nome' });
  let centavos;
  try { centavos = paraCentavos(saldo); }
  catch (e) {
    throw Object.assign(new Error(t('Confira o saldo: {erro}.', 'Check the balance. {erro}', { erro: e.message })), { campo: 'saldo_inicial_centavos' });
  }
  return { nome: nome.trim(), tipo: 'conta_corrente', saldo_inicial_centavos: centavos, data_saldo_inicial: hoje, moeda: 'BRL' };
}

const botao = (texto, onclick, secundario = false) => el('button', {
  type: 'button', class: secundario ? 'acao acao--secundaria' : 'acao', texto, onclick,
});

function tela(passo, titulo, descricao, corpo) {
  const h1 = el('h1', { tabindex: -1, texto: titulo });
  return el('div', { class: 'primeiro-acesso' }, [
    el('div', { class: 'primeiro-acesso__conteudo' }, [
      el('div', { class: 'primeiro-acesso__faixa' }, [
        el('header', { class: 'primeiro-acesso__topo' }, [
          el('div', { class: 'primeiro-acesso__marca' }, [marcaY({ tamanho: 42 }), 'yFinnance']),
          el('p', { class: 'primeiro-acesso__passo', texto: t('Passo {passo} de 3', 'Step {passo} of 3', { passo }) }),
        ]),
        el('div', { class: 'primeiro-acesso__trilho', 'aria-hidden': 'true' }, [1, 2, 3].map((n) =>
          el('span', { class: n <= passo ? 'primeiro-acesso__etapa primeiro-acesso__etapa--feita' : 'primeiro-acesso__etapa' }))),
        h1,
        el('p', { class: 'primeiro-acesso__descricao', texto: descricao }),
      ]),
      cartao(corpo, { classe: 'primeiro-acesso__cartao' }),
    ]),
  ]);
}

function formularioConta(salvar, pular) {
  const nome = el('input', { class: 'entrada', name: 'nome', required: true, placeholder: t('Ex.: Minha conta do dia a dia', 'e.g. Everyday checking') });
  const saldo = el('input', { class: 'entrada', name: 'saldo_inicial_centavos', inputmode: 'decimal', required: true, value: paraCampo(0) });
  const erro = el('p', { class: 'campo__erro', role: 'alert', id: 'primeiro-acesso-erro' });
  const enviar = el('button', { type: 'submit', class: 'acao', texto: t('Criar conta', 'Create account') });
  const ignorar = botao(t('Pular', 'Skip'), pular, true);
  const controles = [nome, saldo, enviar, ignorar];
  const rotulo = (texto, entrada) => el('label', { class: 'campo' }, [
    el('span', { class: 'campo__rotulo', texto }), entrada,
  ]);
  const form = el('form', { class: 'primeiro-acesso__form', onsubmit: async (e) => {
    e.preventDefault();
    if (enviar.disabled) return;
    erro.textContent = '';
    for (const campo of [nome, saldo]) {
      campo.removeAttribute('aria-invalid');
      campo.removeAttribute('aria-describedby');
    }
    for (const controle of controles) controle.disabled = true;
    form.setAttribute('aria-busy', 'true');
    let foco;
    try {
      await salvar(dadosPrimeiraConta(nome.value, saldo.value, hojeISO()));
    } catch (falha) {
      erro.textContent = falha.message;
      foco = { nome, saldo_inicial_centavos: saldo }[falha.campo] ?? enviar;
      if (foco !== enviar) {
        foco.setAttribute('aria-invalid', 'true');
        foco.setAttribute('aria-describedby', erro.id);
      }
    } finally {
      for (const controle of controles) controle.disabled = false;
      form.removeAttribute('aria-busy');
      foco?.focus();
    }
  } }, [
    rotulo(t('Nome da conta', 'Account name'), nome),
    rotulo(t('Saldo atual em reais', 'Current balance in BRL'), saldo),
    erro,
    el('div', { class: 'primeiro-acesso__acoes' }, [enviar, ignorar]),
  ]);
  return form;
}

async function criarPrimeiraConta(api, dados) {
  try {
    const conta = await api('/api/contas', { metodo: 'POST', corpo: dados });
    if (!conta?.conta_id) throw new Error(t('Não deu para confirmar a criação da conta.', 'Could not confirm that the account was created.'));
    return conta;
  } catch (e) {
    // A lista permite recuperar uma gravação cuja resposta se perdeu.
    if (e.status && e.status < 500 && e.status !== 409) throw e;
    const lista = await api('/api/contas').catch(() => null);
    const conta = lista?.contas?.find((c) => !c.arquivada
      && Object.entries(dados).every(([campo, valor]) => c[campo] === valor));
    if (conta) return conta;
    if (lista && e.status === 409) throw e;
    throw new Error(t('Não deu para confirmar a criação. Confira o nome e tente novamente.', 'Could not confirm account creation. Check the name and try again.'));
  }
}

export function iniciarPrimeiroAcesso({ area, estado, api, tenant, abrirLancamento, aoConcluir, abrirDiretoNoPainel = false }) {
  const chave = `financas.primeiroAcesso.${tenant ? 'tenant.' + tenant : 'local'}`;
  if (abrirDiretoNoPainel) {
    guardar('concluido');
    return false;
  }
  let guardada;
  try { guardada = localStorage.getItem(chave); } catch { /* o fluxo ainda funciona em memória */ }
  const etapa = etapaInicial({ guardada, contas: estado.contas, transacoes: estado.info?.banco?.linhas?.transacoes });
  if (!etapa) return false;

  document.body.classList.add('sem-casca', 'primeiro-acesso-ativo');
  document.title = t('Primeiro acesso · yFinnance', 'Getting started · yFinnance');
  mostrar(etapa);
  return true;

  function guardar(passo) {
    try { localStorage.setItem(chave, passo); } catch { /* armazenamento indisponível */ }
  }

  function apresentar(no) {
    area.replaceChildren(no);
    no.querySelector('h1').focus();
  }

  function mostrar(passo) {
    guardar(passo);
    if (passo === 'conta') {
      apresentar(tela(1, t('Onde está o seu dinheiro?', 'Where do you keep your money?'),
        t('Cadastre uma conta e diga quanto você tem nela hoje.', 'Add an account and enter its current balance.'), formularioConta(async (dados) => {
          const conta = await criarPrimeiraConta(api, dados);
          estado.contas = [...estado.contas.filter((c) => c.conta_id !== conta.conta_id), conta];
          mostrar('gasto');
        }, () => mostrar('gasto'))));
      return;
    }
    if (passo === 'gasto') {
      if (temContaAtiva(estado.contas)) {
        area.replaceChildren();
        abrirLancamento(null, { aoAvancar: () => mostrar('whatsapp') });
        return;
      }
      apresentar(tela(2, t('Lance um gasto de hoje', 'Log an expense from today'), t('Você precisa de uma conta para registrar um gasto.', 'Add an account before logging an expense.'), [
        el('div', { class: 'primeiro-acesso__acoes' }, [
          botao(t('Criar conta', 'Create account'), () => mostrar('conta')),
          botao(t('Pular', 'Skip'), () => mostrar('whatsapp'), true),
        ]),
      ]));
      return;
    }

    const terminar = () => {
      guardar('concluido');
      continuar.disabled = true;
      pular.disabled = true;
      void aoConcluir();
    };
    const continuar = botao(t('Ir para o Início', 'Go to Home'), terminar);
    const pular = botao(t('Pular', 'Skip'), terminar, true);
    apresentar(tela(3, t('Sua conta está pronta', 'Your account is ready'), t('Organize seu dinheiro no seu ritmo.', 'Manage your money at your own pace.'), [
      el('div', { class: 'primeiro-acesso__convite' }, [
        icone('reconciliacao', { tamanho: 36 }),
        el('p', { texto: t('No Início você acompanha suas contas, seus gastos e os próximos passos.', 'On Home you can see your accounts, spending, and what to do next.') }),
      ]),
      el('div', { class: 'primeiro-acesso__acoes' }, [continuar, pular]),
    ]));
  }
}
