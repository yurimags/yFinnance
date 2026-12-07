import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const argumento = nome => process.argv.find(a => a.startsWith('--' + nome + '='))?.split('=').slice(1).join('=');
assert.ok(argumento('playwright'), 'Informe o módulo Playwright já instalado');
const { chromium } = await import(pathToFileURL(path.resolve(argumento('playwright'))).href);
const navegador = await chromium.launch({ headless: true, ...(argumento('chromium') ? { executablePath: argumento('chromium') } : {}) });
const dir = 'docs/evidencias/lancamento-2026-12-07/navegador-atualizacao-modal';
fs.mkdirSync(dir, { recursive: true });
const resultado = { instante: new Date().toISOString(), origem: 'https://localhost:3187', dados: 'sintéticos, somente leitura', verificacoes: [] };
const verificar = (nome, condicao) => { assert.ok(condicao, nome); resultado.verificacoes.push(nome); };
const contexto = await navegador.newContext({ ignoreHTTPSErrors: true });
const pagina = await contexto.newPage();
try {
  await pagina.goto(resultado.origem + '/?conta=teste-qa-alfa');
  await pagina.getByLabel('E-mail', { exact: true }).fill('alfa@qa.invalid');
  await pagina.getByLabel('Senha', { exact: true }).fill('Sintetica-QA-2026!teste');
  await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
  await pagina.waitForLoadState('networkidle');
  // Aguarda uma leitura REAL da base e retém apenas a entrega ao app. Não
  // substitui resposta/valores nem usa sleep para criar a janela da corrida.
  await pagina.evaluate(async () => {
    const app = await import('/app.js');
    const componentes = await import('/componentes.js');
    const fetchOriginal = window.fetch;
    let liberar, chegou;
    const retida = new Promise(resolve => { liberar = resolve; });
    const portao = new Promise(resolve => { chegou = resolve; });
    let reteve = false;
    window.fetch = async (...args) => {
      const resposta = await fetchOriginal(...args);
      const url = new URL(typeof args[0] === 'string' ? args[0] : args[0].url, location.href);
      if (!reteve && url.pathname === '/api/t/teste-qa-alfa/estado') {
        reteve = true;
        chegou();
        await retida;
      }
      return resposta;
    };
    const atualizacao = app.atualizar();
    // O handler imediato evita rejeição solta; a conclusão é aguardada abaixo.
    atualizacao.catch(() => {});
    window.__corridaModal = { liberar, atualizacao, fetchOriginal };
    await portao;
    const campo = componentes.el('input', { name: 'campo_corrida_modal', value: 'Texto sintético preservado' });
    componentes.modal('Formulário aberto durante atualização', campo);
    campo.focus();
  });
  verificar('modal real abriu com foco no campo', await pagina.locator('[name=campo_corrida_modal]').evaluate(el => document.activeElement === el));
  await pagina.evaluate(async () => {
    const teste = window.__corridaModal;
    teste.liberar();
    try { await teste.atualizacao; }
    finally { window.fetch = teste.fetchOriginal; }
  });
  verificar('atualização concluída preserva o novo modal', await pagina.getByRole('dialog', { name: 'Formulário aberto durante atualização', exact: true }).count() === 1);
  verificar('texto do formulário foi preservado', await pagina.locator('[name=campo_corrida_modal]').inputValue() === 'Texto sintético preservado');
  verificar('atualização não rouba foco do formulário', await pagina.locator('[name=campo_corrida_modal]').evaluate(el => document.activeElement === el));
  await pagina.evaluate(async () => (await import('/app.js')).navegar('mais'));
  verificar('navegação explícita fecha o modal', await pagina.getByRole('dialog').count() === 0);
  resultado.ok = true;
} catch (erro) {
  resultado.ok = false;
  resultado.falha = erro.message;
  process.exitCode = 1;
  fs.writeFileSync(`${dir}/falha-tela.txt`, await pagina.locator('body').innerText());
  await pagina.screenshot({ path: `${dir}/falha.png`, fullPage: true });
} finally {
  await navegador.close();
  fs.writeFileSync(`${dir}/resultado.json`, JSON.stringify(resultado, null, 2) + '\n');
  console.log(JSON.stringify(resultado));
}
