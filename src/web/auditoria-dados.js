import { idiomaAtual, t } from './idioma.js';
import { inteiro } from './formato.js';

const ENTIDADES = {
  assinatura: 'Recurring charge',
  categoria: 'Category',
  configuracao: 'Setting',
  conta: 'Account',
  exportacao: 'Export',
  fatura: 'Card statement',
  lote_importacao: 'Import batch',
  orcamento: 'Budget',
  parcelamento: 'Installment plan',
  reconciliacao: 'Reconciliation',
  sessao: 'Session',
  transacao: 'Transaction',
  usuario: 'User',
};

const ACOES = {
  atualizar: 'Updated',
  conciliar: 'Reconciled',
  criar: 'Created',
  desfazer: 'Undone',
  excluir: 'Deleted',
  exportar: 'Exported',
  importar: 'Imported',
};

const CAMPOS = {
  arquivada: 'Archived',
  ativa: 'Active',
  banco: 'Bank',
  categoria_id: 'Category',
  chave: 'Setting name',
  consolidar: 'Include in totals',
  conta_id: 'Account',
  contraparte: 'Payee or payer',
  cor: 'Color',
  data: 'Date',
  data_caixa: 'Cash date',
  data_fim: 'End date',
  data_inicio: 'Start date',
  data_primeira_parcela: 'First installment date',
  data_saldo_inicial: 'Opening balance date',
  descricao: 'Description',
  dia_cobranca: 'Billing day',
  dia_fechamento: 'Closing day',
  dia_vencimento: 'Due day',
  essencial: 'Essential',
  estorno_de_id: 'Refunded transaction',
  fatura_id: 'Card statement',
  icone: 'Icon',
  instituicao: 'Institution',
  limite_total_centavos: 'Credit limit',
  mes: 'Month',
  metodo: 'Payment method',
  moeda: 'Currency',
  nome: 'Name',
  numero_parcelas: 'Number of installments',
  observacao: 'Note',
  origem: 'Source',
  parcela_numero: 'Installment number',
  parcela_total: 'Installment count',
  periodicidade: 'Frequency',
  reconciliada: 'Reconciled',
  rollover: 'Carry forward',
  saldo_inicial_centavos: 'Opening balance',
  sentido: 'Direction',
  senha: 'Password',
  tipo: 'Type',
  valor: 'Value',
  valor_centavos: 'Amount',
  valor_total_centavos: 'Total amount',
};

function rotulo(mapa, chave) {
  if (idiomaAtual() !== 'en-US') return chave;
  return Object.hasOwn(mapa, chave) ? mapa[chave] : chave;
}

export function entidadeDaAuditoria(entidade) {
  return rotulo(ENTIDADES, entidade);
}

export function acaoDaAuditoria(acao) {
  return rotulo(ACOES, acao);
}

const CONTEXTOS = {
  'usuario:criar': { 'cadastro do dono': 'Account owner registration' },
  'usuario:atualizar': { 'troca de senha': 'Password changed' },
  'sessao:excluir': { 'reuso de refresh token: família revogada': 'Refresh token reuse detected. Related sessions were revoked.' },
  'transacao:criar': { 'lançamento manual': 'Manual transaction', assistente: 'Assistant', 'assistente (automático)': 'Assistant (automatic)' },
  'transacao:atualizar': { 'acao em lote': 'Bulk update' },
  'orcamento:criar': { 'cópia de mês': 'Copied from another month' },
  'assinatura:criar': { 'assinatura projeta cobrança futura; não cria lançamento': 'Recurring charge forecast created.' },
  'assinatura:atualizar': { 'cobrança observada vinculada à assinatura': 'Recorded payment linked to the recurring charge.' },
  'fatura:atualizar': { 'registro de pagamento de fatura (regra 6.3)': 'Card statement payment recorded',
    'pagamento de fatura desfeito': 'Card statement payment undone' },
  'parcelamento:criar': { 'cada parcela é despesa do seu mês de competência (regra 6.5)': 'Each installment is an expense in its accrual month.' },
  'parcelamento:atualizar': { 'edição propaga só para parcelas futuras não conciliadas (regra 6.5)': 'Updated only future installments that have yet to be reconciled.' },
};

// Contextos reservados por entidade e ação. Campos informados pelo titular
// são retornados antes daqui, sem inferir o idioma pelo conteúdo.
function contextoDaAuditoria({ entidade, acao, antes, depois, contexto }) {
  if (!contexto || idiomaAtual() !== 'en-US') return contexto;
  if (entidade === 'lote_importacao') {
    if (acao === 'importar' && contexto.startsWith('importação de ')) {
      return 'Imported ' + (depois?.arquivo ?? contexto.slice('importação de '.length));
    }
    if (acao === 'desfazer' && contexto.startsWith('desfazer importação de ')) {
      return 'Undid import of ' + (antes?.arquivo ?? contexto.slice('desfazer importação de '.length));
    }
  }
  if (entidade === 'reconciliacao' && acao === 'conciliar') {
    if (contexto === 'saldo confere') return 'The balance matches.';
    if (contexto === 'saldo diverge — aguardando resolução') return 'The balance differs and is awaiting resolution.';
    if (contexto === 'resolução por "ignorar"') return 'Resolved by skipping the difference.';
    if (contexto === 'resolução por "ajustar"') return 'Resolved by adjusting the balance.';
    if (contexto === 'resolução por "conciliar"') return 'Resolved by reconciling the balance.';
  }
  const fixos = CONTEXTOS[entidade + ':' + acao];
  if (fixos && Object.hasOwn(fixos, contexto)) return fixos[contexto];
  if (entidade === 'assinatura' && acao === 'excluir') {
    const match = /^(\d+) cobrança\(s\) observada\(s\) foram preservadas, só o vínculo caiu$/.exec(contexto);
    if (match) return 'Unlinked recorded payments: ' + inteiro(match[1]) + '. The payments are still in the transaction history.';
  }
  if (entidade === 'parcelamento' && acao === 'criar') {
    const match = /^parcelamento criado a partir do lançamento (\d+) \(regra 6\.5\)$/.exec(contexto);
    if (match) return 'Installment plan created from transaction #' + match[1] + '.';
  }
  if (entidade === 'transacao') {
    const substituida = acao === 'excluir' && /^substituído pelas (\d+) parcelas do parcelamento (\d+)$/.exec(contexto);
    if (substituida) return 'Replaced by ' + inteiro(substituida[1]) + ' installments from plan #' + substituida[2] + '.';
    const provisionada = acao === 'criar' && /^provisionamento automático da recorrência (\d+)$/.exec(contexto);
    if (provisionada) return 'Automatically recorded from recurring charge #' + provisionada[1] + '.';
  }
  return contexto;
}

export function detalheDaAuditoria(registro) {
  const { acao, antes, depois } = registro;
  if (acao === 'atualizar' && antes) {
    const campos = Object.keys(antes).slice(0, 4);
    return campos.map((campo) => rotulo(CAMPOS, campo)).join(', ') || '—';
  }
  return depois?.descricao || depois?.nome || antes?.descricao || antes?.nome || contextoDaAuditoria(registro) || '—';
}

const INVARIANTES = {
  valor_acima_do_teto: 'A transaction exceeds the maximum safe amount.',
  parcelamento_soma: 'The installments must add up to the plan total.',
  parcelamento_contagem: 'The plan must contain its stated number of installments.',
  pagamento_desbalanceado: 'Both sides of a card payment must add up to zero.',
  pagamento_com_categoria_errada: 'Card payments must use the system transfer category.',
  pagamento_sem_par: 'A card payment is missing its matching transaction.',
  transferencia_nao_reciproca: 'Both sides of a transfer must link to each other.',
  fatura_de_outra_conta: 'A transaction is assigned to a statement for a different card.',
  fatura_data_caixa: 'The cash date of a card purchase must match its statement due date.',
  fatura_pagamento_incoerente: 'A paid statement must have a matching payment transaction, and vice versa.',
  reconciliacao_delta: 'The reconciliation difference must equal the reported balance minus the calculated balance.',
  assinatura_conta_errada: 'A recurring payment is registered to a different account.',
  assinatura_cobranca_como_entrada: 'A recurring payment is recorded as an inflow rather than an outflow.',
  orcamento_em_categoria_nao_despesa: 'Budgets apply to expense categories.',
  dinheiro_fracionario: 'Amounts must be stored as whole cents.',
  parcela_fora_da_faixa: 'An installment number is outside the range of its plan.',
  fatura_mes_de_competencia: 'The purchase must appear on the statement determined by its closing day.',
};

export function descricaoDeInvariante(problema) {
  if (idiomaAtual() !== 'en-US') return problema.descricao ?? problema.detalhe;
  return Object.hasOwn(INVARIANTES, problema.nome) ? INVARIANTES[problema.nome] : 'A financial integrity check failed.';
}

export function descricaoDeProblemaDoBanco(problema) {
  if (problema.tipo === 'conectividade') return t('conectividade: {detalhe}', 'Could not check the database connection.', { detalhe: problema.detalhe });
  if (problema.tipo === 'migracao_pendente') {
    return t('migracao_pendente: {nome}', 'Pending migration: {nome}', { nome: problema.detalhe });
  }
  return t(problema.tipo + ': ' + problema.detalhe, 'A database integrity check failed.');
}
