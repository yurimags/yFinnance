/**
 * Baixa as tres fontes OFL do yTech (latin + latin-ext) e gera `fontes.css`
 * local. Rodado UMA VEZ, em desenvolvimento: o app em runtime nao fala com
 * ninguem (CSP `font-src 'self'`).
 */
import fs from 'node:fs';
import path from 'node:path';

const DEST = process.argv[2];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const URL_CSS = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&family=Space+Grotesk:wght@400;500;700&family=JetBrains+Mono:wght@400;500&display=swap';

const APELIDO = { 'Chakra Petch': 'chakra-petch', 'Space Grotesk': 'space-grotesk', 'JetBrains Mono': 'jetbrains-mono' };
const SUBSETS = new Set(['latin', 'latin-ext']);

const css = await fetch(URL_CSS, { headers: { 'User-Agent': UA } }).then((r) => r.text());

// Cada bloco vem precedido de um comentario com o nome do subset.
const blocos = [...css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*(@font-face\s*\{[^}]+\})/g)];
if (blocos.length === 0) throw new Error('nao consegui separar os @font-face');

const saida = [];
let baixados = 0;

for (const [, subset, bloco] of blocos) {
  if (!SUBSETS.has(subset)) continue;
  const familia = /font-family:\s*'([^']+)'/.exec(bloco)?.[1];
  const peso = /font-weight:\s*(\d+)/.exec(bloco)?.[1];
  const url = /url\((https:[^)]+)\)/.exec(bloco)?.[1];
  const faixa = /unicode-range:\s*([^;]+);/.exec(bloco)?.[1];
  if (!familia || !peso || !url) continue;

  const nome = `${APELIDO[familia]}-${peso}-${subset}.woff2`;
  const buf = Buffer.from(await fetch(url, { headers: { 'User-Agent': UA } }).then((r) => r.arrayBuffer()));
  fs.writeFileSync(path.join(DEST, nome), buf);
  baixados += 1;
  console.log(`${nome}  ${(buf.length / 1024).toFixed(1)} kB`);

  saida.push(
    `@font-face {\n  font-family: '${familia}';\n  font-style: normal;\n  font-weight: ${peso};\n  font-display: swap;\n  src: url('/fontes/${nome}') format('woff2');\n  unicode-range: ${faixa.trim()};\n}`,
  );
}

const cabecalho = `/* ==========================================================================
   fontes.css — GERADO. Nao edite a mao.

   As tres vozes da identidade yTech, hospedadas AQUI. O download aconteceu uma
   vez, em desenvolvimento (\`infra/baixar-fontes.mjs\`); o app em runtime nao
   fala com origem nenhuma — a CSP declara \`font-src 'self'\` e a restricao 2.1
   do projeto continua valendo ao pe da letra.

   Todas OFL 1.1. Ver LICENCAS.md.

   Subsets: latin + latin-ext. O latin-ext nao e opcional: ele carrega os
   glifos de portugues e espanhol que o latin nao tem, e uma fonte sem eles
   cairia para a pilha do sistema no meio de uma palavra acentuada.
   ========================================================================== */\n`;

fs.writeFileSync(path.join(DEST, '..', 'fontes.css'), `${cabecalho}\n${saida.join('\n\n')}\n`);
console.log(`\n${baixados} arquivos, ${saida.length} @font-face`);
