import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = nome => process.argv.find(a => a.startsWith('--' + nome + '='))?.split('=').slice(1).join('=');
assert.ok(arg('playwright'), 'Informe o módulo Playwright já instalado');
const { chromium } = await import(pathToFileURL(path.resolve(arg('playwright'))).href);
const b = await chromium.launch({headless:true,...(arg('chromium')?{executablePath:arg('chromium')}:{})});
let liberar;
try {
  const c = await b.newContext({ignoreHTTPSErrors:true});
  const p = await c.newPage();
  let pronta; const respostaPronta = new Promise(r=>{pronta=r;});
  const liberacao = new Promise(r=>{liberar=r;});
  await p.route(/\/api\/admin\/assinantes(?:\?|$)/,async rota=>{
    const real = await rota.fetch(); assert.equal(real.status(),200);
    pronta(); await liberacao; await rota.fulfill({response:real});
  });
  await p.goto('https://localhost:3187/admin');
  await p.getByLabel('E-mail',{exact:true}).fill('operador@qa.invalid');
  await p.getByLabel('Senha',{exact:true}).fill('Sintetica-QA-2026!teste');
  await p.getByRole('button',{name:'Entrar',exact:true}).click(); await respostaPronta;
  await p.getByRole('button',{name:'Operadores',exact:true}).click();
  await p.getByRole('button',{name:'Novo operador',exact:true}).waitFor();
  liberar(); await p.waitForLoadState('networkidle');
  assert.equal(await p.getByRole('heading',{name:'Operadores',exact:true}).count(),1,'lista inicial atrasada substituiu a tela escolhida');
  await p.getByRole('button',{name:'Novo operador',exact:true}).click();
  await p.getByRole('dialog',{name:'Novo operador',exact:true}).waitFor();
  console.log(JSON.stringify({ok:true,caso:'lista inicial atrasada não substitui Operadores',dados:'sintéticos',interceptacao:'somente atraso de resposta GET real200'}));
} finally {liberar?.();await b.close();}
