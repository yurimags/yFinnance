/**
 * formato.js — apresentação pt-BR. Espelha `src/core/money.mjs` e
 * `src/core/datas.mjs`, e é a ÚNICA fonte de formatação do frontend.
 *
 * Regra 6.8 no navegador também: nenhuma função aqui usa `new Date(iso)` para
 * lógica de data. "2026-01-15" seria lido como UTC e voltaria um dia.
 */

export function brl(centavos, { sinal = 'auto', vazio = '—' } = {}) {
  if (centavos === null || centavos === undefined || Number.isNaN(centavos)) return vazio;
  const n = Number(centavos);
  const prefixo = n < 0 ? '−' : sinal === 'sempre' && n > 0 ? '+' : '';
  return `${prefixo}R$ ${milhar(Math.abs(n))}`;
}

/**
 * Valor abreviado, para eixo de gráfico: "R$ 8,2 mil", "R$ 1,4 mi".
 *
 * Existe só para o eixo Y. Num rótulo de eixo o que importa é a ORDEM DE
 * GRANDEZA — o valor exato está na dica do cursor, e escrever "R$ 8.240,00"
 * cinco vezes empilhadas rouba a largura do desenho sem dizer mais nada.
 *
 * Nunca use isto numa linha de dinheiro: arredondar valor que alguém vai
 * conferir contra o extrato é exatamente o que a regra 1 proíbe.
 */
export function brlCurto(centavos) {
  if (centavos === null || centavos === undefined || Number.isNaN(centavos)) return '—';
  const n = Number(centavos);
  const reais = Math.abs(n) / 100;
  const sinal = n < 0 ? '−' : '';
  const uma = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  if (reais >= 1e6) return `${sinal}R$ ${uma(reais / 1e6)} mi`;
  if (reais >= 1000) return `${sinal}R$ ${uma(reais / 1000)} mil`;
  return `${sinal}R$ ${Math.round(reais)}`;
}

export function numero(centavos, { vazio = '—' } = {}) {
  if (centavos === null || centavos === undefined) return vazio;
  const n = Number(centavos);
  return (n < 0 ? '−' : '') + milhar(Math.abs(n));
}

function milhar(absCentavos) {
  const reais = Math.trunc(absCentavos / 100);
  const cent = absCentavos % 100;
  let saida = '';
  const d = String(reais);
  for (let i = 0; i < d.length; i++) {
    if (i > 0 && (d.length - i) % 3 === 0) saida += '.';
    saida += d[i];
  }
  return `${saida},${String(cent).padStart(2, '0')}`;
}

/** "2026-01-15" → "15/01/2026", por fatiamento de string. */
export function data(iso, { vazio = '—' } = {}) {
  if (typeof iso !== 'string' || iso.length < 10) return vazio;
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** "2026-01-15" → "15/01" */
export function dataCurta(iso) {
  if (typeof iso !== 'string' || iso.length < 10) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2026-01" → "janeiro de 2026" */
export function mesExtenso(mesRef) {
  if (typeof mesRef !== 'string' || mesRef.length < 7) return '—';
  return `${MESES[Number(mesRef.slice(5, 7)) - 1]} de ${mesRef.slice(0, 4)}`;
}

/** "2026-01" → "jan/26" */
export function mesCurto(mesRef) {
  if (typeof mesRef !== 'string' || mesRef.length < 7) return '—';
  return `${MESES[Number(mesRef.slice(5, 7)) - 1].slice(0, 3)}/${mesRef.slice(2, 4)}`;
}

export function instante(iso, { vazio = '—' } = {}) {
  if (!iso) return vazio;
  const d = new Date(iso); // aqui é instante completo com fuso: seguro
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function bytes(n) {
  if (typeof n !== 'number') return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / 1048576).toFixed(2).replace('.', ',')} MB`;
}

export function percentual(parte, total, casas = 0) {
  if (!total) return '—';
  return `${((parte / total) * 100).toFixed(casas).replace('.', ',')}%`;
}

/**
 * Texto pt-BR → centavos. Espelha `paraCentavos` do backend, incluindo a
 * recusa do ambíguo — o formulário mostra o erro antes de enviar.
 */
export function paraCentavos(texto) {
  let s = String(texto ?? '').replace(/[   ]/g, ' ').trim();
  if (!s) throw new Error('valor vazio');
  s = s.replace(/^R\$/i, '').trim();

  let negativo = false;
  if (s.startsWith('(') && s.endsWith(')')) { negativo = true; s = s.slice(1, -1).trim().replace(/^R\$/i, '').trim(); }
  if (s.startsWith('-')) { negativo = true; s = s.slice(1).trim(); } else if (s.startsWith('+')) s = s.slice(1).trim();
  s = s.replace(/^R\$/i, '').trim();
  if (s.startsWith('-')) { negativo = true; s = s.slice(1).trim(); }
  s = s.replace(/\s/g, '');

  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) throw new Error('valor inválido');

  const temV = s.includes(',');
  const temP = s.includes('.');
  let inteiro = s;
  let decimal = '';

  if (temV && temP) {
    const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    inteiro = s.slice(0, i);
    decimal = s.slice(i + 1);
  } else if (temV) {
    const partes = s.split(',');
    if (partes.length === 2) {
      if (partes[1].length === 3) throw new Error('"1,500" é ambíguo: informe com 2 casas decimais');
      [inteiro, decimal] = partes;
    }
  } else if (temP) {
    const partes = s.split('.');
    if (partes.length === 2 && partes[1].length !== 3) [inteiro, decimal] = partes;
  }

  if (decimal.length > 2) throw new Error('dinheiro em BRL tem no máximo 2 casas decimais');
  const digitos = inteiro.replace(/[.,]/g, '');
  if (!/^[0-9]+$/.test(digitos)) throw new Error('valor inválido');

  const centavos = Number(digitos + decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos)) throw new Error('valor grande demais');
  return negativo ? -centavos : centavos;
}

/** Centavos → "1234,56", para preencher campo de edição. */
export function paraCampo(centavos) {
  if (centavos === null || centavos === undefined) return '';
  return numero(centavos).replace('−', '-');
}

export function classeValor(centavos) {
  if (centavos === null || centavos === undefined) return '';
  return centavos < 0 ? 'v-neg' : centavos > 0 ? 'v-pos' : '';
}

export function hojeISO() {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  return f.format(new Date());
}

export function mesAtual() {
  return hojeISO().slice(0, 7);
}

export function somarMesesNoMes(mesRef, n) {
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  const total = ano * 12 + (mes - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Divide `total` em `n` partes inteiras cuja soma é EXATAMENTE `total`.
 *
 * Espelha `ratear` de `src/core/money.mjs`, incluindo o residual na ÚLTIMA
 * parcela (ADR-0004). Existe para a prévia do formulário mostrar os MESMOS
 * centavos que o servidor vai gravar — uma prévia que arredonda por conta
 * própria é justamente o número errado exibido em silêncio que o app recusa.
 *
 * `tests/cartao.test.mjs` compara as duas implementações. Se divergirem, o
 * teste quebra; a autoridade continua sendo o servidor.
 */
export function ratear(total, n) {
  if (!Number.isSafeInteger(total)) throw new Error('total precisa ser centavos inteiros');
  if (!Number.isInteger(n) || n < 1) throw new Error('número de partes precisa ser inteiro >= 1');

  const base = Math.trunc(total / n);
  const partes = new Array(n).fill(base);
  const sobra = total - base * n;
  const passo = Math.sign(sobra);
  for (let i = 0; i < Math.abs(sobra); i++) partes[n - 1 - i] += passo;

  const soma = partes.reduce((a, b) => a + b, 0);
  if (soma !== total) throw new Error(`rateio não fechou: ${soma} != ${total}`);
  return partes;
}
