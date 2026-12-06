/**
 * Baixa a fonte OFL do yFinnance (Plus Jakarta Sans, latin + latin-ext) e gera `fontes.css`
 * local. Rodado UMA VEZ, em desenvolvimento: o app em runtime nao fala com
 * ninguem (CSP `font-src 'self'`).
 *
 * A Plus Jakarta Sans chega como fonte variavel: um arquivo por subset cobre os pesos de
 * 400 a 800. Por isso o CSS gerado declara a faixa de peso, e nao um arquivo
 * por peso.
 *
 * Uso: node infra/baixar-fontes.mjs src/web/fontes
 */
import fs from 'node:fs';
import path from 'node:path';

const DEST = process.argv[2];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const URL_CSS = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&display=swap';

const APELIDO = { 'Plus Jakarta Sans': 'plus-jakarta-sans' };
const SUBSETS = new Set(['latin', 'latin-ext']);

const css = await fetch(URL_CSS, { headers: { 'User-Agent': UA } }).then((r) => r.text());
const blocos = [...css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*(@font-face\s*\{[^}]+\})/g)];
if (blocos.length === 0) throw new Error('nao consegui separar os @font-face');

const saida = [];
let baixados = 0;
for (const [, subset, bloco] of blocos) {
  if (!SUBSETS.has(subset)) continue;
  const familia = /font-family:\s*'([^']+)'/.exec(bloco)?.[1];
  const peso = /font-weight:\s*([\d ]+);/.exec(bloco)?.[1];
  const url = /url\((https:[^)]+)\)/.exec(bloco)?.[1];
  const faixa = /unicode-range:\s*([^;]+);/.exec(bloco)?.[1];
  if (!familia || !peso || !url) continue;
  const nome = `${APELIDO[familia]}-variavel-${subset}.woff2`;
  const buf = Buffer.from(await fetch(url, { headers: { 'User-Agent': UA } }).then((r) => r.arrayBuffer()));
  fs.writeFileSync(path.join(DEST, nome), buf);
  baixados += 1;
  console.log(`${nome}  ${(buf.length / 1024).toFixed(1)} kB`);
  saida.push(
    `@font-face {\n  font-family: '${familia}';\n  font-style: normal;\n  font-weight: ${peso.trim()};\n  font-display: swap;\n  src: url('/fontes/${nome}') format('woff2');\n  unicode-range: ${faixa.trim()};\n}`,
  );
}

const cabecalho = `/* ==========================================================================
   fontes.css — GERADO. Nao edite a mao.

   A voz da identidade yFinnance (Plus Jakarta Sans, variavel de 400 a 800),
   hospedada AQUI. O download aconteceu uma vez, em desenvolvimento
   (\`infra/baixar-fontes.mjs\`); o app em runtime nao fala com origem
   nenhuma: a CSP declara \`font-src 'self'\` e a restricao 2.1 do projeto
   continua valendo ao pe da letra.

   OFL 1.1. Ver LICENCAS.md.

   Subsets: latin + latin-ext. O latin-ext nao e opcional: ele carrega os
   glifos de portugues e espanhol que o latin nao tem, e uma fonte sem eles
   cairia para a pilha do sistema no meio de uma palavra acentuada.
   ========================================================================== */\n`;

fs.writeFileSync(path.join(DEST, '..', 'fontes.css'), `${cabecalho}\n${saida.join('\n\n')}\n`);
console.log(`\n${baixados} arquivos, ${saida.length} @font-face`);
