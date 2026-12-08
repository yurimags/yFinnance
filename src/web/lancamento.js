/**
 * lancamento.js — a folha do +, para criar e editar um lançamento.
 *
 * O estado (chave por abertura, reenvio sem duplicar, sugestão) mora em
 * `lancamento-estado.js`; aqui só se monta o formulário e se mostra o que ele
 * diz. Botão e Enter passam pelo mesmo `botaoAcao`, que é a trava de envio
 * único do lado da tela.
 */
import { nomeCategoria, t as tr } from './idioma.js';
import { el, aviso } from './componentes.js';
import * as F from './formato.js';
import { folha, botaoAcao } from './pecas.js';
import { criarLancamento } from './lancamento-estado.js';
import { api, estado, atualizar } from './app.js';
import { formularioParcelarLancamento, detalheDoParcelamento } from './telas.js';

const PAUSA_DA_SUGESTAO = 250;
const metodos = () => [
  ['', tr('Não informado', 'Not specified')], ['pix', 'Pix'], ['debito', tr('Débito', 'Debit')],
  ['credito', tr('Crédito', 'Credit')], ['boleto', 'Boleto'], ['ted', 'TED'],
  ['dinheiro', tr('Dinheiro', 'Cash')], ['transferencia_interna', tr('Transferência entre contas', 'Transfer between accounts')],
];
const TIPOS_DO_SENTIDO = { saida: ['despesa', 'investimento'], entrada: ['receita', 'investimento'] };

const nomeDaCategoria = (id) => nomeCategoria(id, estado.categorias.find((c) => c.categoria_id === Number(id))?.nome ?? null);

function opcoesDeCategoria(sentido, atual) {
  const tipos = TIPOS_DO_SENTIDO[sentido];
  const opcoes = [el('option', { value: '', texto: tr('Sem categoria', 'Uncategorized') })];
  for (const raiz of estado.arvore ?? []) {
    if (!tipos.includes(raiz.tipo)) continue;
    const filhas = (raiz.filhas ?? []).filter((f) => !f.arquivada || f.categoria_id === atual);
    if (raiz.arquivada && raiz.categoria_id !== atual && !filhas.length) continue;
    opcoes.push(el('option', { value: String(raiz.categoria_id), texto: nomeCategoria(raiz.categoria_id, raiz.nome) }));
    for (const f of filhas) opcoes.push(el('option', { value: String(f.categoria_id), texto: `${nomeCategoria(raiz.categoria_id, raiz.nome)} › ${nomeCategoria(f.categoria_id, f.nome)}` }));
  }
  return opcoes;
}

function campo(rotulo, controle, { dica = null, classe = '' } = {}) {
  const id = `lanc-${controle.name}`;
  controle.id = id;
  return el('div', { class: `lancamento__campo ${classe}`.trim() }, [
    el('label', { for: id, texto: rotulo }), controle, dica ? el('p', { class: 'texto-suave lancamento__dica', texto: dica }) : null,
  ]);
}

function semConta() {
  const d = folha(tr('Novo lançamento', 'New transaction'), el('div', { class: 'lancamento' }, [
    el('p', { texto: tr('Para lançar, crie antes a conta ou o cartão de onde o dinheiro sai ou entra.', 'Add the account or card first so you can record where the money came from or went.') }),
    el('a', { class: 'acao acao--larga', href: '#/contas', texto: tr('Ir para Contas', 'Go to Accounts'), onclick: (e) => { e.currentTarget.closest('dialog')?.close(); } }),
  ]));
  d.classList.add('folha-lancamento--novo');
  return d;
}

export function abrirLancamento(transacao = null, { aoAvancar = null, mostrarParcelas = false } = {}) {
  const aberta = document.querySelector('dialog.folha-lancamento[open]');
  if (aberta) { (aberta.querySelector('[name="valor"]') ?? aberta.querySelector('a'))?.focus(); return aberta; }
  // Uma folha já fechada cujo evento de fechar ainda não chegou sai antes da nova.
  for (const velha of document.querySelectorAll('dialog.folha-lancamento:not([open])')) velha.remove();

  if (transacao?.pagamento_de_fatura_id) {
    const faturas = el('a', { class: 'acao', href: '#/faturas', texto: 'Abrir faturas',
      onclick: () => d.close() });
    const d = folha('Pagamento de fatura', el('div', { class: 'lancamento' }, [
      el('p', { texto: 'Para desfazer este pagamento, abra Faturas e localize a fatura do cartão.' }),
      faturas,
    ]));
    d.classList.add('folha-lancamento');
    faturas.focus();
    return d;
  }

  const l = criarLancamento({
    api, uuid: () => crypto.randomUUID(), hojeISO: F.hojeISO(), contas: estado.contas, transacao,
    tipoDaCategoria: (id) => estado.categorias.find((c) => c.categoria_id === Number(id))?.tipo ?? null,
  });
  if (l.semConta) return semConta();
  const t = transacao;
  let pausa = null;

  const entrada = (nome, valor, extra = {}) => el('input', { name: nome, value: valor ?? '', autocomplete: 'off', class: 'entrada', ...extra });
  const valor = entrada('valor', l.dados.valor, { inputmode: 'decimal', placeholder: F.paraCampo(0), class: 'entrada lancamento__valor-campo', 'aria-describedby': 'lanc-erro' });
  const descricao = entrada('descricao', l.dados.descricao, { placeholder: tr('Ex.: mercado do bairro', 'E.g. neighborhood grocery store'), enterkeyhint: 'done' });
  const pilula = el('button', { type: 'button', class: 'lancamento__categoria', 'aria-expanded': 'false' });
  const seletorCategoria = el('select', { name: 'categoria_id', class: 'entrada' });
  const caixaCategoria = el('div', { class: 'lancamento__escolha', hidden: true }, [campo(tr('Categoria', 'Category'), seletorCategoria)]);
  const conta = el('select', { name: 'conta_id', class: 'entrada' }, estado.contas
    .filter((c) => !c.arquivada || c.conta_id === l.dados.conta_id)
    .map((c) => el('option', { value: String(c.conta_id), texto: c.nome, selected: c.conta_id === l.dados.conta_id })));
  const sentido = el('select', { name: 'sentido', class: 'entrada' }, [
    el('option', { value: 'saida', texto: tr('Saída (gasto)', 'Outflow (expense)'), selected: l.dados.sentido === 'saida' }),
    el('option', { value: 'entrada', texto: tr('Entrada (dinheiro que chegou)', 'Inflow (money received)'), selected: l.dados.sentido === 'entrada' }),
  ]);
  const data = entrada('data', l.dados.data, { type: 'date' });
  const dataCaixa = entrada('data_caixa', l.dados.data_caixa, { type: 'date' });
  const metodo = el('select', { name: 'metodo', class: 'entrada' }, metodos().map(([v, r]) => el('option', { value: v, texto: r, selected: v === (l.dados.metodo ?? '') })));
  const parcelas = entrada('parcelas', l.dados.parcelas, { inputmode: 'numeric' });
  const contraparte = entrada('contraparte', l.dados.contraparte, { placeholder: tr('Quem recebeu ou pagou', 'Who paid or received the money') });
  const tags = entrada('tags', l.dados.tags.join(', '), { placeholder: tr('Separadas por vírgula', 'Separate with commas') });
  const observacao = el('textarea', { name: 'observacao', class: 'entrada', rows: 3, texto: l.dados.observacao });
  const conciliado = el('input', { type: 'checkbox', name: 'conciliado', checked: l.dados.conciliado });
  const erro = el('p', { id: 'lanc-erro', class: 'lancamento__erro', role: 'alert' });
  const controles = [valor, descricao, pilula, seletorCategoria, conta, sentido, data, dataCaixa, metodo, parcelas, contraparte, tags, observacao, conciliado];

  const desenharCategoria = () => {
    seletorCategoria.replaceChildren(...opcoesDeCategoria(l.dados.sentido, l.dados.categoria_id));
    seletorCategoria.value = l.dados.categoria_id == null ? '' : String(l.dados.categoria_id);
    const s = l.estado();
    const nome = l.dados.categoria_id == null ? null : (s.sugestao ? nomeCategoria(s.sugestao.categoria_id, s.sugestao.nome) : nomeDaCategoria(l.dados.categoria_id));
    pilula.replaceChildren(
      el('span', { class: 'lancamento__categoria-rotulo', texto: s.sugestao && !s.categoriaManual ? tr('Categoria sugerida', 'Suggested category') : tr('Categoria', 'Category') }),
      el('strong', { texto: nome ?? (s.categoriaManual ? tr('Sem categoria', 'Uncategorized') : tr('Escolher categoria', 'Choose a category')) }),
    );
  };
  const pedirSugestao = () => {
    clearTimeout(pausa);
    pausa = setTimeout(() => { l.sugerir(l.dados.descricao, l.dados.sentido).then(desenharCategoria); }, PAUSA_DA_SUGESTAO);
  };

  /** Liga um controle ao estado; mudança recusada (campo protegido ou envio incerto) volta ao valor do estado. */
  const ligar = (controle, nome, ler = (c) => c.value, depois = null) => {
    controle.addEventListener(controle.tagName === 'SELECT' || controle.type === 'checkbox' ? 'change' : 'input', () => {
      if (!l.definir(nome, ler(controle))) {
        if (controle.type === 'checkbox') controle.checked = Boolean(l.dados[nome]);
        else controle.value = nome === 'tags' ? l.dados.tags.join(', ') : String(l.dados[nome] ?? '');
        return;
      }
      depois?.();
    });
  };
  ligar(valor, 'valor');
  ligar(descricao, 'descricao', undefined, pedirSugestao);
  ligar(conta, 'conta_id', (c) => Number(c.value), desenharMoeda);
  ligar(sentido, 'sentido', undefined, () => { desenharRotuloDoValor(); desenharCategoria(); pedirSugestao(); });
  ligar(data, 'data');
  ligar(dataCaixa, 'data_caixa');
  ligar(metodo, 'metodo');
  ligar(parcelas, 'parcelas');
  ligar(contraparte, 'contraparte');
  ligar(tags, 'tags', (c) => c.value.split(',').map((x) => x.trim()).filter(Boolean));
  ligar(observacao, 'observacao');
  ligar(conciliado, 'conciliado', (c) => c.checked);
  seletorCategoria.addEventListener('change', () => { l.escolherCategoria(seletorCategoria.value); desenharCategoria(); });
  pilula.addEventListener('click', () => {
    const abrir = caixaCategoria.hidden;
    caixaCategoria.hidden = !abrir;
    pilula.setAttribute('aria-expanded', String(abrir));
    if (abrir) seletorCategoria.focus();
  });

  const travar = () => { for (const c of controles) c.disabled = true; };
  const protegidosNaTela = () => l.protegidos.map((nome) => ({ valor, sentido, data, conta_id: conta, parcelas }[nome])).filter(Boolean);
  const destravar = () => { const fixos = protegidosNaTela(); for (const c of controles) c.disabled = fixos.includes(c); };
  const mostrarErro = (r) => {
    erro.textContent = r.erro ?? '';
    const alvo = { valor, descricao, data, conta_id: conta, parcelas, categoria_id: seletorCategoria }[r.campo];
    for (const c of controles) c.removeAttribute('aria-invalid');
    if (alvo && !alvo.disabled) {
      alvo.setAttribute('aria-invalid', 'true');
      if (alvo.closest('details')) alvo.closest('details').open = true;
      alvo.focus();
    }
  };

  const rotuloDoValor = el('label', { for: 'lanc-valor', class: 'lancamento__valor-rotulo' });
  const desenharRotuloDoValor = () => { rotuloDoValor.textContent = l.dados.sentido === 'entrada' ? tr('Quanto entrou?', 'How much came in?') : tr('Quanto foi?', 'How much was it?'); };
  desenharRotuloDoValor();

  const rotulo = l.edicao ? tr('Salvar', 'Save') : tr('Lançar', 'Add');
  const enviar = botaoAcao(rotulo, async () => {
    const pular = aoAvancar ? d.querySelector('.folha-modal__topo button') : null;
    if (pular) pular.disabled = true;
    const r = await l.enviar();
    const aberta = d.isConnected && d.open;
    if (r.ok) {
      if (aberta) d.close();
      aviso(r.tipo === 'edicao' ? tr('Lançamento atualizado.', 'Transaction updated.')
        : r.tipo === 'parcelamento' ? tr('Parcelamento criado: {quantidade} parcelas, uma por mês.', 'Installment plan created with {quantidade} installments, one per month.', { quantidade: r.resposta.parcelas?.length ?? l.dados.parcelas })
          : tr('Lançamento registrado.', 'Transaction added.'));
      if (!aoAvancar) await atualizar();
      return;
    }
    if (pular) pular.disabled = false;
    if (!r.erro) return;
    // Folha fechada durante o envio: o erro ainda precisa chegar à pessoa.
    if (!aberta) { aviso(r.erro, 'erro'); return; }
    const s = l.estado();
    if (s.pendente) { travar(); enviar.textContent = tr('Tentar de novo', 'Try again'); }
    else { destravar(); enviar.textContent = s.incerto ? tr('Já conferi, lançar de novo', 'I\'ve checked. Add again') : rotulo; }
    mostrarErro(r);
    if (aoAvancar && s.pendente) requestAnimationFrame(() => { if (d.open) enviar.focus(); });
  }, { largo: true });

  const mais = el('details', { class: 'lancamento__mais', open: mostrarParcelas }, [
    el('summary', { texto: tr('Mais opções', 'More options') }),
    el('div', { class: 'lancamento__grade' }, [
      campo(tr('Data', 'Date'), data, { dica: tr('Quando o gasto aconteceu. Compra no cartão usa a data da compra.', 'When the expense happened. For card purchases, use the purchase date.') }),
      campo(tr('Conta', 'Account'), conta),
      campo(tr('Entrada ou saída', 'Inflow or outflow'), sentido),
      campo(tr('Como pagou', 'Payment method'), metodo),
      l.edicao ? null : campo(tr('Parcelas', 'Installments'), parcelas, { dica: tr('A partir de 2, o valor acima é o total e cada parcela cai no seu mês.', 'For 2 or more installments, enter the total above. One installment is recorded each month.') }),
      campo(tr('Data de caixa', 'Cash date'), dataCaixa, { dica: tr('Quando o dinheiro sai da conta. Vazio é igual à data.', 'When money moves in or out of the account. Leave blank to use the transaction date.') }),
      campo(tr('Contraparte', 'Payee or payer'), contraparte),
      campo('Tags', tags),
      campo(tr('Observação', 'Note'), observacao, { classe: 'lancamento__campo--largo' }),
      el('label', { class: 'lancamento__marcar' }, [conciliado, tr(' Conferido com o extrato', ' Reconciled with the statement')]),
    ]),
  ]);

  const notaParcela = t?.parcelamento_id ? el('p', { class: 'texto-suave', texto:
    tr('Parcela {numero}/{total}. Valor, data, conta e parcelas mudam no parcelamento, para a soma continuar igual ao total da compra.', 'Installment {numero}/{total}. To keep the total equal to the purchase amount, change the amount, date, account, or installments from the installment plan.', { numero: t.parcela_numero, total: t.parcela_total }) }) : null;

  const rodape = el('div', { class: 'lancamento__acoes' });
  const acoesDeEdicao = () => {
    if (!l.edicao) return [enviar];
    const excluir = el('button', { type: 'button', class: 'acao acao--secundaria', texto: tr('Excluir', 'Delete'), onclick: () => {
      rodape.replaceChildren(el('div', { class: 'lancamento__confirmar', role: 'group', 'aria-label': tr('Confirmar exclusão', 'Confirm deletion') }, [
        el('p', { texto: tr('Excluir "{descricao}" de {valor} em {data}? Isso não pode ser desfeito.', 'Delete "{descricao}" for {valor} on {data}? This action is permanent.', { descricao: t.descricao, valor: F.moeda(t.valor_centavos, moedaDaConta()), data: F.data(t.data) }) }),
        el('button', { type: 'button', class: 'acao acao--secundaria', texto: tr('Cancelar', 'Cancel'), onclick: () => { rodape.replaceChildren(...acoesDeEdicao()); excluir.focus(); } }),
        botaoAcao(tr('Excluir de vez', 'Delete permanently'), async () => {
          await api(`/api/transacoes/${t.transacao_id}`, { metodo: 'DELETE' });
          d.close(); aviso(tr('Lançamento excluído.', 'Transaction deleted.')); await atualizar();
        }),
      ]));
      rodape.querySelector('.lancamento__confirmar button')?.focus();
    } });
    return [
      enviar,
      el('div', { class: 'lancamento__secundarias' }, [
        t.parcelamento_id
          ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: tr('Ver parcelamento', 'View installment plan'), onclick: () => { d.close(); detalheDoParcelamento(t.parcelamento_id); } })
          : el('button', { type: 'button', class: 'acao acao--secundaria', texto: tr('Parcelar', 'Split into installments'), onclick: () => { d.close(); formularioParcelarLancamento(t); } }),
        t.parcelamento_id ? null : excluir,
      ]),
    ];
  };
  rodape.replaceChildren(...acoesDeEdicao());

  const moeda = el('span', { class: 'lancamento__moeda', 'aria-hidden': 'true' });
  function moedaDaConta() {
    return estado.contas.find((c) => Number(c.conta_id) === Number(l.dados.conta_id))?.moeda ?? 'BRL';
  }
  function desenharMoeda() { moeda.textContent = F.simboloMoeda(moedaDaConta()); }
  desenharMoeda();

  const corpo = el('div', { class: 'lancamento' }, [
    aoAvancar ? el('p', { id: 'primeiro-acesso-etapa', class: 'primeiro-acesso__passo', texto: tr('Passo 2 de 3', 'Step 2 of 3') }) : null,
    el('div', { class: 'lancamento__valor' }, [
      rotuloDoValor,
      el('div', { class: 'lancamento__valor-linha' }, [moeda, valor]),
    ]),
    campo(tr('Descrição', 'Description'), descricao),
    pilula, caixaCategoria,
    notaParcela,
    mais,
    erro,
    rodape,
  ]);
  valor.id = 'lanc-valor';
  destravar();
  desenharCategoria();

  // Enter num campo de uma linha aciona o próprio botão, herdando a trava de
  // envio único. Na observação (textarea) o Enter continua sendo nova linha.
  corpo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox' || e.isComposing) return;
    e.preventDefault();
    if (!enviar.disabled) enviar.click();
  });

  const aoNavegar = () => d.close();
  const titulo = aoAvancar ? tr('Lance um gasto de hoje', 'Add an expense from today') : l.edicao ? tr('Editar lançamento', 'Edit transaction') : tr('Novo lançamento', 'New transaction');
  const d = folha(titulo, corpo, {
    rotuloFechar: aoAvancar ? tr('Pular', 'Skip') : tr('Fechar', 'Close'),
    aoFechar: () => {
      l.fechar();
      clearTimeout(pausa);
      window.removeEventListener('hashchange', aoNavegar);
      aoAvancar?.();
    },
  });
  d.classList.add('folha-lancamento');
  if (!aoAvancar && !l.edicao) d.classList.add('folha-lancamento--novo');
  if (aoAvancar) {
    d.setAttribute('aria-describedby', 'primeiro-acesso-etapa');
    d.addEventListener('cancel', (e) => { if (l.estado().enviando) e.preventDefault(); });
  }
  else window.addEventListener('hashchange', aoNavegar);
  valor.focus();
  if (l.edicao && l.protegidos.includes('valor')) descricao.focus();
  return d;
}

