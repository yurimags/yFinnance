import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = nome => process.argv.find(a => a.startsWith('--' + nome + '='))?.split('=').slice(1).join('=');
assert.ok(arg('playwright'), 'Informe o módulo Playwright instalado');
const { chromium } = await import(pathToFileURL(path.resolve(arg('playwright'))).href);
const b = await chromium.launch({ headless: true, ...(arg('chromium') ? { executablePath: arg('chromium') } : {}) });
const origem = 'https://localhost:3187';
const dir = 'docs/evidencias/lancamento-2026-12-07/navegador-ocorrencias';
fs.mkdirSync(dir, { recursive: true });
const resultado = { instante: new Date().toISOString(), origem, dados: 'sintéticos', interceptacoes: 0, verificacoes: [], capturas: [] };
const verificar = (nome, condicao) => { assert.ok(condicao, nome); resultado.verificacoes.push(nome); };
const api = (p, caminho, opcoes = {}) => p.evaluate(async ([c, o]) => (await import('/app.js')).api(c, o), [caminho, opcoes]);
let ultimaPagina;
let contaDoEnsaio;
try {
  for (const largura of [1280, 375]) for (const tema of ['claro', 'escuro']) {
    const c = await b.newContext({ ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: largura, height: 900 } });
    await c.addInitScript(t => localStorage.setItem('financas.tema', t), tema);
    const p = await c.newPage();
    ultimaPagina = p;
    await p.goto(origem + '/?conta=teste-qa-alfa');
    await p.getByLabel('E-mail', { exact: true }).fill('alfa@qa.invalid');
    await p.getByLabel('Senha', { exact: true }).fill('Sintetica-QA-2026!teste');
    await p.getByRole('button', { name: 'Entrar', exact: true }).click();
    await p.waitForLoadState('networkidle');
    const nome = `iguais-${largura}-${tema}-${Date.now()}`;
    contaDoEnsaio = contaDoEnsaio
      ? await api(p, '/api/contas/' + contaDoEnsaio.conta_id, { metodo: 'PUT', corpo: { arquivada: 0 } })
      : await api(p, '/api/contas', { metodo: 'POST', corpo: { nome, tipo: 'conta_corrente' } });
    const conta = contaDoEnsaio;
    await p.goto(origem + '/?conta=teste-qa-alfa#/transacoes/importar');
    await p.getByLabel('Arquivos do banco', { exact: true }).waitFor();
    const arquivo = nome + '.csv';
    const buffer = Buffer.from(`Data;Descrição;Valor\n2026-12-02;${nome};-15,00\n2026-12-02;${nome};-15,00\n`);
    await p.getByLabel('Arquivos do banco', { exact: true }).setInputFiles({ name: arquivo, mimeType: 'text/csv', buffer });
    await p.getByRole('button', { name: 'Enviar arquivos', exact: true }).click();
    const abrirPrevia = async () => {
      await p.getByRole('row').filter({ has: p.getByText(arquivo, { exact: true }) }).getByRole('button', { name: 'Importar', exact: true }).click();
      await p.getByLabel(/^Conta ou cartão de destino/).selectOption(String(conta.conta_id));
      await p.getByLabel(/^Formato/).selectOption('csv_conta');
      await p.getByRole('button', { name: 'Pré-visualizar', exact: true }).click();
      await p.locator('.previa__linha').nth(1).waitFor();
    };
    await abrirPrevia();
    const segunda = () => p.locator('.previa__linha').nth(1).locator('input[type=checkbox]');
    verificar(`${largura}/${tema}: duas ocorrências visíveis`, await p.locator('.previa__linha').count() === 2);
    verificar(`${largura}/${tema}: igualdade bloqueada antes de revisar`, await segunda().isDisabled());
    await p.locator('[name=duplicidade_1]').selectOption('distinta');
    await segunda().waitFor({ state: 'attached' });
    await segunda().check();
    verificar(`${largura}/${tema}: compra distinta habilitada`, await segunda().isEnabled());
    verificar(`${largura}/${tema}: sem overflow`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const captura = `${dir}/${largura}-${tema}.png`; await p.screenshot({ path: captura, fullPage: true }); resultado.capturas.push(captura);
    const [confirmacao] = await Promise.all([
      p.waitForResponse(r => r.url().endsWith('/importar/confirmar') && r.request().method() === 'POST'),
      p.getByRole('button', { name: 'Importar marcadas', exact: true }).click(),
    ]);
    assert.equal(confirmacao.status(), 201); const lote = await confirmacao.json();
    verificar(`${largura}/${tema}: gravou duas compras reais`, lote.gravadas === 2);
    await p.getByRole('dialog').waitFor({ state: 'hidden' });
    await p.waitForLoadState('networkidle');
    await abrirPrevia();
    verificar(`${largura}/${tema}: replay mostra duas já existentes`, await p.locator('.previa__linha--duplicada').count() === 2);
    verificar(`${largura}/${tema}: replay não permite remarcar`, await p.locator('.previa__linha input:enabled').count() === 0);
    await p.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    const reversao = await api(p, '/api/importar/lotes/' + lote.lote_id, { metodo: 'DELETE' });
    verificar(`${largura}/${tema}: reversão remove duas ocorrências`, reversao.removidas === 2);
    // O lote desfeito é histórico: a conta deve ser arquivada, não apagada.
    const arquivada = await api(p, '/api/contas/' + conta.conta_id, { metodo: 'PUT', corpo: { ...conta, arquivada: 1 } });
    verificar(`${largura}/${tema}: conta com histórico arquivada`, arquivada.arquivada === 1);
    await c.close();
  }
  resultado.ok = true;
} catch (e) {
  resultado.ok = false; resultado.falha = e.message; process.exitCode = 1;
  if (ultimaPagina && !ultimaPagina.isClosed()) {
    fs.writeFileSync(`${dir}/falha-tela.txt`, await ultimaPagina.locator('body').innerText());
    await ultimaPagina.screenshot({path:`${dir}/falha.png`,fullPage:true});
  }
}
finally {
  await b.close();
  fs.writeFileSync(`${dir}/resultado.json`, JSON.stringify(resultado, null, 2) + '\n');
  console.log(JSON.stringify(resultado));
}
