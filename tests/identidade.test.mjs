import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../src/web/base.css', import.meta.url), 'utf8');
function tokensDe(css, seletor) {
  const inicio = css.indexOf(`${seletor} {`);
  assert.ok(inicio >= 0, `seletor ausente: ${seletor}`);
  return Object.fromEntries([...css.slice(inicio, css.indexOf('}', inicio)).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
function resolver(tema, nome) {
  const tokens = { ...tokensDe(css, ':root'), ...(tema === 'escuro' ? tokensDe(css, ":root[data-tema='escuro']") : {}) };
  let v = tokens[nome];
  for (let i = 0; /^var\(/.test(v) && i < 20; i++) v = tokens[v.slice(4, -1)];
  assert.match(v, /^#[0-9a-f]{6}$/i);
  return v;
}
function contraste(a, b) {
  const lum = (h) => h.slice(1).match(/../g).map((x) => parseInt(x,16)/255).map((x) => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4).reduce((s,x,i) => s+x*[.2126,.7152,.0722][i],0);
  const [x,y] = [lum(a),lum(b)].sort((x,y) => y-x);
  return (x+.05)/(y+.05);
}
test('TOKENS: as cores aprovadas da identidade Azul meia-noite', () => {
  const t = tokensDe(css, ':root');
  const nomes = ['nanquim','grafite','cinza','nevoa','gelo','linha','branco','meia-noite','verde','coral'];
  assert.deepEqual(Object.fromEntries(nomes.map((n) => [n,t[`--${n}`]])), {
    nanquim:'#0f1424', grafite:'#3a4152', cinza:'#5a6172', nevoa:'#f3f4f8', gelo:'#eceef4',
    linha:'#e6e8ef', branco:'#ffffff', 'meia-noite':'#0c2279', verde:'#0a7a48', coral:'#c43d1a',
  });
});
test('TEMAS: o escuro do sistema repete o escuro escolhido', () => {
  const escolhido = tokensDe(css, ":root[data-tema='escuro']");
  const sistema = tokensDe(css, "  :root[data-tema='sistema']");
  assert.deepEqual(sistema, escolhido);
});
test('CONTRASTE: pares de texto passam AA em ambos os temas', () => {
  const pares = [['texto','fundo'],['texto','superficie'],['texto','superficie-2'],['texto-medio','superficie'],['texto-suave','fundo'],['texto-suave','superficie'],['texto-suave','superficie-2'],
    ['sobre-acao','acao'],['acao','superficie'],['sobre-acao-suave','acao-suave'],['sobre-destaque-bom','destaque-bom'],['entrada','superficie'],
    ['alerta','superficie'],['sobre-alerta-suave','alerta-suave'],['sobre-principal','principal-fundo'],['principal-suave','principal-fundo'],
    ['sobre-marca','marca-fundo'],['marca-suave','marca-fundo'],['sobre-lateral','lateral-fundo'],['lateral-suave','lateral-fundo']];
  for (const tema of ['claro','escuro']) for (const [a,b] of pares) {
    const r = contraste(resolver(tema,`--${a}`),resolver(tema,`--${b}`));
    assert.ok(r >= 4.5, `${tema}: ${a}/${b}: ${r.toFixed(2)}`);
  }
});
test('BASE: cores só nos tokens, sem degradê', () => {
  const corpo = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  assert.equal((corpo.match(/#[0-9a-f]{3,8}\b/gi) ?? []).length,0);
  assert.ok(!/gradient\(/.test(css));
});

test('PEÇAS e CASCA: cores vêm dos tokens, sem degradê', () => {
  for (const nome of ['pecas.css', 'casca.css']) {
    const arquivo = new URL(`../src/web/${nome}`, import.meta.url);
    if (!fs.existsSync(arquivo)) { assert.equal(nome, 'casca.css'); continue; }
    const s = fs.readFileSync(arquivo, 'utf8');
    assert.ok(!/#[0-9a-f]{3,8}\b|(?:rgb|hsl)a?\(|gradient\(/i.test(s), nome);
  }
});
