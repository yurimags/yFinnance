// Somente laboratório sintético fixo; application/API/PG reais, sem interceptação.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { abrir, fechar as fecharBanco } from '../src/core/banco.mjs';
import { fechar as fecharPool } from '../src/core/conexao.mjs';
import { prepararTenant } from '../src/app.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as auth from '../src/dominio/auth.mjs';
import * as contas from '../src/dominio/contas.mjs';
import { excluirAssinante } from '../src/core/exclusao.mjs';

for (const nome of ['DATABASE_URL', 'DATABASE_URL_SESSAO']) {
  const u = new URL(process.env[nome]);
  assert.equal(u.hostname, '127.0.0.1'); assert.equal(u.port, '55437');
  assert.equal(u.pathname, '/yf_lancamento_sintetico');
}
const arg = nome => process.argv.find(a => a.startsWith('--' + nome + '='))?.split('=').slice(1).join('=');
assert.ok(arg('playwright'), 'Informe o módulo Playwright já instalado');
const { chromium } = await import(pathToFileURL(path.resolve(arg('playwright'))).href);
const navegador = await chromium.launch({ headless: true, ...(arg('chromium') ? { executablePath: arg('chromium') } : {}) });
const origem = 'https://localhost:3187';
const senha = 'Sintetica-QA-2026!teste';
const registro = abrir('registro');
const nascidos = [];
const resultado = { instante: new Date().toISOString(), alvo: origem, dados: 'sintéticos', interceptacoes: 0, verificacoes: [], capturas: [], erros: [] };
const dir = 'docs/evidencias/lancamento-2026-12-07/navegador-direitos';
fs.mkdirSync(dir, { recursive: true });
const verificar = (nome, condicao) => { assert.ok(condicao, nome); resultado.verificacoes.push(nome); };
const api = (pagina, caminho, opcoes = {}) => pagina.evaluate(async ([c, o]) => (await import('/app.js')).api(c, o), [caminho, opcoes]);
async function login(pagina, tenant, email) {
  await pagina.goto(`${origem}/?conta=${tenant}`);
  await pagina.getByLabel('E-mail', { exact: true }).fill(email);
  await pagina.getByLabel('Senha', { exact: true }).fill(senha);
  await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
  await pagina.getByRole('link', { name: /Meus dados/ }).waitFor();
}
async function captura(pagina, nome) {
  verificar(nome + ': sem overflow', await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const arquivo = `${dir}/${nome}.png`;
  await pagina.screenshot({ path: arquivo, fullPage: true }); resultado.capturas.push(arquivo);
}
let operador;
try {
  const admContexto = await navegador.newContext({ ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
  operador = await admContexto.newPage();
  await operador.goto(origem + '/admin');
  await operador.getByLabel('E-mail', { exact: true }).fill('operador@qa.invalid');
  await operador.getByLabel('Senha', { exact: true }).fill(senha);
  await operador.getByRole('button', { name: 'Entrar', exact: true }).click();
  await operador.getByRole('button', { name: 'Direitos dos titulares', exact: true }).waitFor();
  const autorizar = async protocolo => {
    await operador.getByRole('button', { name: 'Direitos dos titulares', exact: true }).click();
    await operador.getByRole('row').filter({ hasText: protocolo }).getByRole('button', { name: 'Autorizar', exact: true }).click();
    await operador.getByRole('dialog').getByRole('button', { name: 'Autorizar', exact: true }).click();
    await operador.getByRole('row').filter({ hasText: protocolo }).getByText('Autorizada', { exact: true }).waitFor();
  };
  const cenarios = [
    ['inadimplente', 'claro', 1280], ['licenca', 'escuro', 375],
    ['suspenso', 'claro', 375], ['suspenso', 'escuro', 1280],
  ];
  for (const [indice, [motivo, tema, largura]] of cenarios.entries()) {
    const tenant = `teste-ui-direitos-${Date.now().toString(36)}-${indice}`;
    const email = tenant + '@qa.invalid';
    nascidos.push(tenant);
    await assinantes.criar(registro, { tenant, email });
    await assinantes.definirEstado(registro, tenant, 'ativa');
    const { db } = await prepararTenant(tenant, { criarSeFaltar: true, silencioso: true });
    try {
      await auth.registrar_(db, { email, senha, nome: 'Direitos Sintéticos' });
      await contas.criar(db, { nome: 'Conta preservada na exportação', tipo: 'conta_corrente' });
    } finally { await fecharBanco(db); }
    if (motivo === 'inadimplente') await registro.executar("update assinantes set estado='inadimplente',graca_ate='2000-01-01T00:00:00.000Z' where tenant=$1", [tenant]);
    else if (motivo === 'licenca') await registro.executar("update assinantes set licenca_fim='2000-01-01T00:00:00.000Z' where tenant=$1", [tenant]);
    else await registro.executar("update assinantes set suspenso_em=$1,suspensao_motivo='Ensaio sintético' where tenant=$2", [new Date().toISOString(), tenant]);
    const contexto = await navegador.newContext({ ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: largura, height: 900 }, acceptDownloads: true });
    await contexto.addInitScript(t => localStorage.setItem('financas.tema', t), tema);
    const pagina = await contexto.newPage(); pagina.on('pageerror', e => resultado.erros.push(e.message));
    await login(pagina, tenant, email);
    verificar(`${motivo}/${tema}: login e Perfil disponíveis`, true);
    await pagina.getByRole('link', { name: /Meus dados/ }).click();
    await pagina.getByRole('heading', { name: 'Meus dados', exact: true }).waitFor();
    verificar(`${motivo}/${tema}: acesso financeiro permanece 402`, await pagina.evaluate(async () => {
      try { await (await import('/app.js')).api('/api/contas'); return false; } catch (e) { return e.status === 402; }
    }));
    let botaoBaixar = 'Baixar meus dados';
    if (motivo === 'suspenso') {
      await pagina.getByRole('button', { name: 'Solicitar uma cópia', exact: true }).click();
      await pagina.getByRole('button', { name: 'Atualizar andamento', exact: true }).waitFor();
      const pedido = (await api(pagina, '/api/direitos')).solicitacoes.find(p => p.tipo === 'exportar');
      verificar(`${motivo}/${tema}: protocolo após solicitação real`, /^YFD-[a-f0-9]{32}$/.test(pedido.protocolo));
      await autorizar(pedido.protocolo);
      await pagina.getByRole('button', { name: 'Atualizar andamento', exact: true }).click();
      botaoBaixar = 'Baixar cópia autorizada';
      await pagina.getByRole('button', { name: botaoBaixar, exact: true }).waitFor();
      const outra = await navegador.newContext({ ignoreHTTPSErrors: true });
      const outraPagina = await outra.newPage(); await login(outraPagina, tenant, email);
      verificar(`${motivo}/${tema}: autorização não passa a outra sessão`, await outraPagina.evaluate(async protocolo => {
        try { await (await import('/app.js')).api('/api/direitos/exportar', { query: { protocolo } }); return false; }
        catch (e) { return e.status === 403; }
      }, pedido.protocolo));
      await outra.close();
    }
    await captura(pagina, `${indice}-${motivo}-${tema}-${largura}`);
    const [download] = await Promise.all([pagina.waitForEvent('download'), pagina.getByRole('button', { name: botaoBaixar, exact: true }).click()]);
    const exportacao = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    verificar(`${motivo}/${tema}: download JSON real contém a conta`, exportacao.dados.contas.some(c => c.nome === 'Conta preservada na exportação'));
    verificar(`${motivo}/${tema}: exportação sem sessões ou hashes`, !/senha_hash|refresh_hash|familia_hash/.test(JSON.stringify(exportacao)));
    if (motivo === 'suspenso') {
      const [respostaPedido] = await Promise.all([
        pagina.waitForResponse(r => r.url().endsWith('/direitos/solicitacoes') && r.request().method() === 'POST'),
        pagina.getByRole('button', { name: 'Solicitar exclusão', exact: true }).click(),
      ]);
      assert.equal(respostaPedido.status(), 200);
      const pedido = await respostaPedido.json();
      await autorizar(pedido.protocolo); await pagina.reload();
      await pagina.getByRole('button', { name: 'Excluir conta autorizada', exact: true }).click();
    } else await pagina.getByRole('button', { name: 'Excluir minha conta', exact: true }).click();
    await pagina.getByLabel('Digite APAGAR MINHA CONTA para confirmar', { exact: true }).fill('APAGAR MINHA CONTA');
    await pagina.getByRole('button', { name: 'Excluir definitivamente', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Conta excluída', exact: true }).waitFor();
    verificar(`${motivo}/${tema}: exclusão confirmada removeu registro`, await assinantes.porTenant(registro, tenant) === null);
    await contexto.close();
  }
  verificar('JavaScript sem erros nas quatro configurações', resultado.erros.length === 0);
  resultado.ok = true;
} catch (e) {
  resultado.ok = false; resultado.falha = e.message; process.exitCode = 1;
} finally {
  await navegador.close();
  for (const tenant of nascidos) if (await assinantes.porTenant(registro, tenant)) await excluirAssinante(tenant, { registro, forcar: true });
  await fecharBanco(registro); await fecharPool();
  fs.writeFileSync(`${dir}/resultado.json`, JSON.stringify(resultado, null, 2) + '\n');
  console.log(JSON.stringify(resultado, null, 2));
}
