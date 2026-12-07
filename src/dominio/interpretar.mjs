/**
 * interpretar.mjs — de "Uber 23" para um lançamento.
 *
 * Módulo PURO: sem banco, sem rede, sem `new Date()`. A data de referência
 * entra por parâmetro (`hoje`), como em `datas.mjs`. É isso que permite testar
 * "ontem" sem esperar a meia-noite chegar.
 *
 * O que ele NÃO faz, de propósito:
 *
 *   · não escolhe categoria — quem faz isso é `categorizar.mjs`, que precisa do
 *     banco (histórico e plano de contas);
 *   · não escolhe conta — quem faz isso é `entrada.mjs`, pelo mesmo motivo;
 *   · não inventa valor. Mensagem sem número reconhecível volta com
 *     `valorCentavos: null` e vira pendência, nunca um lançamento de R$ 0,00.
 *
 * A confiança devolvida é do PARSER, e mede uma coisa só: quanto do resultado
 * foi LIDO da mensagem e quanto foi assumido por padrão. Ela não diz que a
 * leitura está certa — diz o quanto ela é chute.
 */
import { somarDias, ehDataISO, montar, partes } from '../core/datas.mjs';

/**
 * Tira acento por decomposição.
 *
 * A faixa vai ESCAPADA (`̀-ͯ`) e não como os caracteres combinantes
 * literais: escritos literalmente, eles são invisíveis no editor, sobrevivem a
 * um "copiar e colar" e morrem em qualquer passo que normalize o arquivo — e o
 * sintoma seria "açúcar" deixar de casar com "acucar", sem erro nenhum.
 */
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Normaliza para casar termo: minúsculo, sem acento, sem pontuação, sem
 * número. "UBER   *TRIP 4471" e "Uber* Trip" viram os dois "uber trip".
 *
 * Sem isto, a memória de categorização aprenderia um termo diferente por
 * corrida de Uber — que é o mesmo que não aprender nada.
 */
export function normalizar(texto) {
  return semAcento(String(texto ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MESES_KEY = 'jan fev mar abr mai jun jul ago set out nov dez'.split(' ');

/** Palavras que viram sentido de entrada. Tudo o mais é saída. */
const ENTRADA = [
  'recebi', 'recebido', 'receb', 'salario', 'salário', 'entrou', 'ganhei',
  'reembolso', 'estorno', 'rendimento', 'dividendo', 'venda', 'freela', 'pagamento recebido',
];

const METODOS = [
  [/\bpix\b/, 'pix'],
  [/\b(cr[eé]dito|cart[aã]o de cr[eé]dito|no cart[aã]o|parcelad[oa])\b/, 'credito'],
  [/\b(d[eé]bito|no d[eé]bito)\b/, 'debito'],
  [/\b(dinheiro|em esp[eé]cie|cash)\b/, 'dinheiro'],
  [/\bboleto\b/, 'boleto'],
  [/\b(ted|doc|transfer[eê]ncia)\b/, 'ted'],
];

/**
 * Acha o valor em reais no texto.
 *
 * A ordem das tentativas é o que importa aqui, e ela existe porque as formas
 * são AMBÍGUAS entre si: em "3x 45,90" há dois números, e só um é dinheiro; em
 * "05/08 mercado 30" a data tem dois números que não são dinheiro nenhum.
 *
 * Por isso as marcações de parcela e data são REMOVIDAS do texto antes de
 * procurar o valor — em vez de tentar desempatar depois, que é onde este tipo
 * de parser costuma acertar no teste e errar no uso.
 */
function acharValor(texto) {
  const limpo = texto
    .replace(/\b\d{1,2}\s*x\b/gi, ' ')                       // 3x
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ')       // 05/08 e 05/08/2026
    .replace(/\b\d{1,2}h(\d{2})?\b/gi, ' ');                 // 14h30

  // "R$ 1.234,56", "1.234,56", "23,90", "23.90", "23 reais", "23"
  const padroes = [
    // ⛔ O grupo de milhar é `+`, e não `*` (AUD-002). Com `*` a primeira
    // alternativa casava "123" em "R$ 1234,56" e parava ali: R$ 123,00 gravado
    // com confiança cheia. Com `+` ela só vale quando HÁ milhar, e o resto cai
    // na segunda alternativa, que lê o número inteiro.
    /r\$\s*([1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,])/i,
    /(?<![\d.,])([1-9]\d{0,2}(?:\.\d{3})+,\d{1,2})(?![\d.,])/,
    /(?<![\d.,])(\d+,\d{1,2})(?![\d.,])/,
    // Milhar com ponto e SEM centavos: "1.250", "25.000", "1.250.000". Sem este
    // padrão a frase caía no último recurso e "aluguel 1.250" virava R$ 1,00.
    // Os lookarounds impedem casar um pedaço de um número maior. Vem DEPOIS do
    // padrão com vírgula: em "pizza 40,00 tel 11.999.888" o dinheiro é o 40,00.
    MILHAR_SEM_CENTAVOS,
    /(?<![\d.,])(\d+(?:\.\d{1,2})?)(?![\d.,])\s*(?:reais|real|pila|conto)\b/i,
    /(?<![\d.,])(\d+\.\d{1,2})(?![\d.,])/,
    /(?<![\d.,])\b(\d+)\b(?![.,]\d)/,
  ];

  let ambiguo = false;
  for (const p of padroes) {
    const m = limpo.match(p);
    if (!m) continue;
    if (p === MILHAR_SEM_CENTAVOS) {
      // ⛔ Só vale quando é o ÚNICO número da frase (revisão final da AUD-002).
      // Em "pix 200 gasolina km 45.300" há dois candidatos, e o pontuado é a
      // quilometragem: escolhê-lo gravava R$ 45.300,00. Com outro número na
      // frase este padrão sai do caminho, a leitura segue como sempre foi, e a
      // frase é marcada ambígua para NÃO ser lançada sozinha.
      const resto = `${limpo.slice(0, m.index)} ${limpo.slice(m.index + m[0].length)}`;
      if (/\d/.test(resto)) { ambiguo = true; continue; }
    }
    const bruto = m[1];
    // Ponto como separador de milhar só quando há vírgula decimal junto; senão
    // "23.90" é vinte e três e noventa, não vinte e três mil e noventa.
    // ⚠️ E ponto seguido de EXATAMENTE três dígitos é milhar mesmo sem vírgula:
    // "1.250" é mil duzentos e cinquenta, e "145.90" continua cento e quarenta
    // e cinco e noventa.
    const soMilhar = /^\d{1,3}(?:\.\d{3})+$/.test(bruto);
    const normal = bruto.includes(',') || soMilhar
      ? bruto.replace(/\./g, '').replace(',', '.')
      : bruto;
    const n = Number(normal);
    if (!Number.isFinite(n) || n <= 0) continue;
    const centavos = Math.round(n * 100);
    if (!Number.isSafeInteger(centavos)) continue;
    return { centavos, trecho: m[0], ambiguo };
  }
  return null;
}

/**
 * Milhar com ponto e sem centavos: "1.250", "25.000", "1.250.000".
 *
 * Os lookarounds fecham o que NÃO é dinheiro, e cada um veio de um caso real da
 * revisão final da AUD-002:
 *
 *   · `(?<![\d.,])` e `(?!\d)(?![.,]\d)`: não é pedaço de um número maior, e os
 *     grupos têm exatamente três dígitos ("1.0000" não é mil);
 *   · `(?![-/]\d)`: CEP, agência com dígito, documento ("01.310-100");
 *   · `(?![A-Za-z])`: medida colada no número ("2.500kg").
 */
const MILHAR_SEM_CENTAVOS = /(?<![\d.,])([1-9]\d{0,2}(?:\.\d{3})+)(?!\d)(?![.,]\d)(?![-/]\d)(?![A-Za-z])/;

/** A confiança máxima de uma frase com dois números candidatos a valor. */
const TETO_DA_LEITURA_AMBIGUA = 70;

/** Resolve data relativa e absoluta. Devolve ISO ou `null`. */
function acharData(texto, hoje) {
  const t = texto.toLowerCase();

  if (/\banteontem\b/.test(t)) return { iso: somarDias(hoje, -2), trecho: 'anteontem' };
  if (/\bontem\b/.test(t)) return { iso: somarDias(hoje, -1), trecho: 'ontem' };
  if (/\bhoje\b/.test(t)) return { iso: hoje, trecho: 'hoje' };
  // Sem `\b` no fim, de propósito: em regex JS fora do modo Unicode, `ã` não é
  // caractere de palavra, então `\b` depois dele NÃO é fronteira e
  // `/amanh[aã]\b/` nunca casa com "amanhã". O mesmo vale para qualquer padrão
  // que termine em letra acentuada.
  if (/\bamanh[aã]/.test(t)) return { iso: somarDias(hoje, 1), trecho: t.includes('amanhã') ? 'amanhã' : 'amanha' };

  // 05/08 ou 05/08/2026
  const barra = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (barra) {
    const [, d, m, a] = barra;
    const ano = a ? (a.length === 2 ? 2000 + Number(a) : Number(a)) : Number(partes(hoje).ano);
    try {
      return { iso: montar(ano, Number(m), Number(d)), trecho: barra[0] };
    } catch { /* 31/02 e afins: cai para o padrão de hoje */ }
  }

  // "dia 5" / "dia 5 de agosto"
  const dia = t.match(/\bdia\s+(\d{1,2})(?:\s+de\s+([a-zç]+))?/);
  if (dia) {
    const p = partes(hoje);
    let mes = Number(p.mes);
    if (dia[2]) {
      const i = MESES_KEY.indexOf(semAcento(dia[2]).slice(0, 3));
      if (i >= 0) mes = i + 1;
    }
    try {
      return { iso: montar(Number(p.ano), mes, Number(dia[1])), trecho: dia[0] };
    } catch { /* dia inexistente no mês */ }
  }

  return null;
}

function acharParcelas(texto) {
  const m = texto.match(/\b(?:em\s+)?(\d{1,2})\s*(?:x|vezes|parcelas)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 2 || n > 60) return null;
  return { parcelas: n, trecho: m[0] };
}

/**
 * Interpreta a mensagem.
 *
 * `hoje` é ISO e obrigatório — sem ele o resultado dependeria do relógio da
 * máquina no instante da chamada, e um teste de "ontem" passaria ou falharia
 * conforme a hora em que rodasse.
 */
export function interpretar(mensagem, { hoje }) {
  if (!ehDataISO(hoje)) throw new Error('interpretar exige `hoje` em ISO (AAAA-MM-DD)');

  const texto = String(mensagem ?? '').trim();
  const baixo = texto.toLowerCase();

  const valor = acharValor(texto);
  const data = acharData(texto, hoje);
  const parc = acharParcelas(texto);

  const metodo = METODOS.find(([re]) => re.test(baixo))?.[1] ?? null;
  const ehEntrada = ENTRADA.some((p) => baixo.includes(p));

  // A descrição é o que SOBRA depois de tirar o que já virou campo. Sem isto,
  // a descrição de "gastei 45 no mercado ontem" seria a frase inteira, e o
  // agrupamento por contraparte deixaria de agrupar nada.
  let descricao = texto;
  for (const trecho of [valor?.trecho, data?.trecho, parc?.trecho]) {
    if (trecho) descricao = descricao.replace(trecho, ' ');
  }
  descricao = descricao
    .replace(/\b(gastei|paguei|comprei|recebi|ganhei|entrou|saiu|foi|de|no|na|em|com|do|da|por|reais|real|r\$)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!descricao) descricao = texto.replace(/\s+/g, ' ').trim() || 'Lançamento pelo assistente';
  // Primeira letra maiúscula, resto como veio: o extrato é gritado em
  // maiúsculas e a mensagem é digitada correndo — normalizar as duas pontas
  // deixaria "MERCADO" e "mercado" como contrapartes diferentes na tela.
  descricao = descricao.charAt(0).toUpperCase() + descricao.slice(1);

  // Confiança: o valor vale mais que tudo, porque sem ele não há lançamento.
  let confianca = 0;
  if (valor) confianca += 55;
  if (data) confianca += 15;
  if (metodo) confianca += 10;
  if (parc) confianca += 5;
  if (descricao.length >= 3 && valor && descricao !== texto) confianca += 15;
  // Dois números candidatos a valor: a leitura pode estar certa, mas não é
  // certeza. Fica abaixo do piso do lançamento automático (80, em
  // `entrada.mjs`) e vira pendência, com o valor à vista para conferir.
  if (valor?.ambiguo) confianca = Math.min(confianca, TETO_DA_LEITURA_AMBIGUA);

  return {
    valorCentavos: valor ? (ehEntrada ? valor.centavos : -valor.centavos) : null,
    sentido: ehEntrada ? 'entrada' : 'saida',
    descricao,
    // Sem data na mensagem, o padrão é HOJE — é o caso esmagador ("acabei de
    // gastar"), e ele é declarado no campo `dataAssumida` para a tela poder
    // dizer que aquilo foi assumido, não lido.
    data: data?.iso ?? hoje,
    dataAssumida: !data,
    metodo,
    parcelas: parc?.parcelas ?? 1,
    termo: normalizar(descricao),
    confianca: Math.min(100, confianca),
  };
}
