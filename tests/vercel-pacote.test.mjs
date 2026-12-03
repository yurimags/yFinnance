import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// O pdf.js carrega o canvas com `require` dinâmico, que o rastreador da Vercel
// não segue. Sem os dois pacotes no glob, o PDF escaneado chega ao Telegram e
// vira uma prévia vazia, sem erro no log (medido em 03/12/2026).
test('A função leva o canvas que o pdf.js usa para rasterizar PDF escaneado', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const glob = config.functions['api/proxy.mjs'].includeFiles;
  const pacotes = /^node_modules\/\{(.+)\}\/\*\*$/.exec(glob)?.[1].split(',') ?? [];
  for (const pacote of ['pdfjs-dist/legacy/build', '@napi-rs/canvas', '@napi-rs/canvas-linux-x64-gnu']) {
    assert.ok(pacotes.includes(pacote), pacote + ' fora do pacote da função');
  }
});
