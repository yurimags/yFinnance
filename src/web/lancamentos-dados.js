/**
 * Funções puras da área Lançamentos: filtro, consulta, rótulos, agrupamento
 * por dia, origem do item e marcação da prévia de importação. Sem DOM e sem
 * rede; datas civis com aritmética UTC, o relógio vem de quem chama.
 */
import { idiomaAtual, nomeCategoria, t as tr } from './idioma.js';
import { filtroDeAtalho } from './resumo-dados.js';

export const FILTRO_PADRAO = Object.freeze({
  conta_id: '', categoria_id: '', de: '', ate: '', busca: '', sentido: '', conciliado: '',
  sem_categoria: false, origem: '', ordenar_por: 'data', ordem: 'desc',
});

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MES_REF = /^(\d{4})-(0[1-9]|1[0-2])$/;

const ingles = (opcoes) => new Intl.DateTimeFormat('en-US', { ...opcoes, timeZone: 'UTC' });
const dataIngles = ingles({ month: 'short', day: 'numeric' });
const dataComAnoIngles = ingles({ month: 'short', day: 'numeric', year: 'numeric' });
const diaDaSemanaIngles = ingles({ weekday: 'short' });

const utc = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const somarDias = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const ultimoDiaDoMes = (ano, mes) => iso(new Date(Date.UTC(ano, mes, 0)));

function decodificar(texto) {
  try { return decodeURIComponent(texto); } catch { return texto; }
}

/**
 * O filtro que a rota pede. Os atalhos do Resumo começam do padrão (mantendo
 * só a ordenação escolhida); os formatos antigos ajustam o filtro atual. Args
 * vazios ou desconhecidos devolvem o próprio `atual`.
 */
export function filtroDosArgs(args, atual = FILTRO_PADRAO) {
  const lista = args ?? [];
  if (lista.length === 0) return atual;
  const atalho = filtroDeAtalho(lista);
  if (atalho) return { ...FILTRO_PADRAO, ...atalho, ordenar_por: atual.ordenar_por, ordem: atual.ordem };

  const [tipo, valor] = lista;
  if (tipo === 'conta' && valor) return { ...atual, conta_id: valor };
  if (tipo === 'sem-categoria') return { ...atual, sem_categoria: true, conta_id: '' };
  if (tipo === 'busca' && valor) return { ...atual, busca: decodificar(valor) };
  if (tipo === 'categoria' && valor) return { ...atual, categoria_id: valor, sem_categoria: false };
  const mes = tipo === 'mes' ? MES_REF.exec(valor ?? '') : null;
  if (mes) return { ...atual, de: `${valor}-01`, ate: ultimoDiaDoMes(Number(mes[1]), Number(mes[2])) };
  return atual;
}

/** A query de `GET /api/transacoes` para o filtro, a página e o regime. */
export function consultaDoFiltro(filtro, { regime, limite, deslocamento }) {
  // Em caixa a lista agrupa pela data de caixa; ordenar pela de competência
  // espalharia o mesmo dia pela lista e repetiria o cabeçalho.
  const ordenar_por = regime === 'caixa' && filtro.ordenar_por === 'data' ? 'data_caixa' : filtro.ordenar_por;
  return { ...filtro, ordenar_por, sem_categoria: filtro.sem_categoria ? '1' : '', regime, limite, deslocamento };
}

const ROTULO_ORIGEM = {
  get manual() { return tr('feito à mão', 'entered manually'); }, get ofx() { return tr('arquivo OFX', 'OFX file'); }, get csv_conta() { return tr('extrato CSV', 'CSV bank statement'); }, get csv_fatura() { return tr('fatura CSV', 'CSV card statement'); },
  get pdf_fatura() { return tr('fatura PDF', 'PDF card statement'); }, get recorrencia() { return tr('recorrente', 'recurring'); },
};

function dataCurta(s, comAno) {
  const d = utc(s);
  if (idiomaAtual() === 'en-US') return (comAno ? dataComAnoIngles : dataIngles).format(d);
  const base = `${d.getUTCDate()} de ${MESES_CURTOS[d.getUTCMonth()]}`;
  return comAno ? `${base} de ${d.getUTCFullYear()}` : base;
}

function rotuloDoIntervalo(de, ate) {
  if (de && !ate) return tr('desde {data}', 'from {data}', { data: dataCurta(de, false) });
  if (!de && ate) return tr('até {data}', 'through {data}', { data: dataCurta(ate, false) });
  const a = utc(de), b = utc(ate);
  const mesmoAno = a.getUTCFullYear() === b.getUTCFullYear();
  if (idiomaAtual() === 'en-US') {
    return a <= b ? (mesmoAno ? dataIngles : dataComAnoIngles).formatRange(a, b)
      : `${dataCurta(de, !mesmoAno)} – ${dataCurta(ate, !mesmoAno)}`;
  }
  if (de === ate) return `${a.getUTCDate()} de ${MESES[a.getUTCMonth()]}`;
  if (mesmoAno && a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()} a ${b.getUTCDate()} de ${MESES[a.getUTCMonth()]}`;
  return `${dataCurta(de, !mesmoAno)} a ${dataCurta(ate, !mesmoAno)}`;
}

const nomeDe = (lista, campo, id) => lista?.find((x) => String(x[campo]) === String(id))?.nome ?? `#${id}`;

/** Pílulas removíveis dos filtros ligados. A busca tem o próprio campo e não vira pílula. */
export function filtrosAtivos(filtro, { contas = [], categorias = [] } = {}) {
  const r = [];
  if (filtro.conta_id) r.push({ chave: 'conta_id', rotulo: tr('Conta: {nome}', 'Account: {nome}', { nome: nomeDe(contas, 'conta_id', filtro.conta_id) }) });
  if (filtro.categoria_id) {
    const nome = nomeCategoria(filtro.categoria_id, nomeDe(categorias, 'categoria_id', filtro.categoria_id));
    r.push({ chave: 'categoria_id', rotulo: tr('Categoria: {nome}', 'Category: {nome}', { nome }) });
  }
  if (filtro.de || filtro.ate) r.push({ chave: 'periodo', rotulo: rotuloDoIntervalo(filtro.de, filtro.ate) });
  if (filtro.sentido === 'saida') r.push({ chave: 'sentido', rotulo: tr('Só saídas', 'Outflows only') });
  if (filtro.sentido === 'entrada') r.push({ chave: 'sentido', rotulo: tr('Só entradas', 'Inflows only') });
  if (filtro.origem) r.push({ chave: 'origem', rotulo: tr('Origem: {origem}', 'Source: {origem}', { origem: ROTULO_ORIGEM[filtro.origem] ?? filtro.origem }) });
  if (filtro.conciliado === '1') r.push({ chave: 'conciliado', rotulo: tr('Conferidos', 'Reconciled') });
  if (filtro.conciliado === '0') r.push({ chave: 'conciliado', rotulo: tr('Não conferidos', 'Unreconciled') });
  if (filtro.sem_categoria) r.push({ chave: 'sem_categoria', rotulo: tr('Sem categoria', 'Uncategorized') });
  return r;
}

/** "hoje", "ontem" ou "seg, 9 de nov"; o ano só aparece quando não é o de hoje. */
export function rotuloDoDia(dataISO, hojeISO) {
  if (dataISO === hojeISO) return tr('hoje', 'today');
  if (dataISO === somarDias(hojeISO, -1)) return tr('ontem', 'yesterday');
  const d = utc(dataISO);
  const dia = idiomaAtual() === 'en-US' ? diaDaSemanaIngles.format(d) : SEMANA[d.getUTCDay()];
  return `${dia}, ${dataCurta(dataISO, d.getUTCFullYear() !== utc(hojeISO).getUTCFullYear())}`;
}

/** A data que conta para o regime: em caixa, a de caixa quando existe. */
export const dataDoItem = (t, regime) => (regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data);

/**
 * Grupos de itens consecutivos do mesmo dia, na ordem recebida. Quem pagina
 * concatena as páginas e reagrupa: o dia da fronteira vira um grupo só.
 * Ordenada por outra coisa que não a data, a lista é um grupo sem cabeçalho.
 */
export function agruparPorDia(linhas, { regime, hojeISO, porData = true }) {
  if (!linhas?.length) return [];
  if (!porData) return [{ data: null, rotulo: null, itens: linhas }];
  const grupos = [];
  for (const t of linhas) {
    const data = dataDoItem(t, regime);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.data === data) ultimo.itens.push(t);
    else grupos.push({ data, rotulo: rotuloDoDia(data, hojeISO), itens: [t] });
  }
  return grupos;
}

const IMPORTADAS = new Set(['ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura']);

/** De onde veio o lançamento, para o detalhe do item. O canal do assistente vence a origem. */
export function origemDoItem(t, conta) {
  if (t.canal_entrada === 'whatsapp') return tr('pelo WhatsApp', 'via WhatsApp');
  if (t.canal_entrada === 'instagram') return tr('pelo Instagram', 'via Instagram');
  if (t.canal_entrada === 'telegram') return tr('pelo Telegram', 'via Telegram');
  if (IMPORTADAS.has(t.origem)) return tr('importado', 'imported');
  if (t.origem === 'recorrencia') return tr('recorrente', 'recurring');
  if (t.origem === 'manual' && conta?.tipo === 'cartao_credito') return tr('no cartão', 'on a card');
  return '';
}

/**
 * Na prévia de importação, a cópia repetida DENTRO do arquivo não é lançamento
 * que já existia (AUD-008). Ela é duplicada cujo hash já apareceu antes na
 * própria lista. Não depende do texto de `motivo`.
 */
export function marcarRepetidas(itens) {
  // Situação da primeira ocorrência de cada hash. Se ela já existia no banco,
  // todas as cópias também existem e nenhuma entra: não são "repetidas no
  // arquivo", são "já existe".
  const primeira = new Map();
  return (itens ?? []).map((item) => {
    const h = item.hash_dedupe;
    const repetidaNoArquivo = item.situacao === 'duplicada' && Boolean(h) && primeira.has(h) && primeira.get(h) !== 'duplicada';
    if (h && !primeira.has(h)) primeira.set(h, item.situacao);
    return { ...item, repetidaNoArquivo };
  });
}

/** A seleção da prévia nunca antecipa a decisão sobre compras iguais. */
export function podeMarcarImportacao(item) {
  return item.situacao !== 'duplicada' && !item.duplicidade?.pendente;
}
