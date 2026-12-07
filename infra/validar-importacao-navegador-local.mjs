// Ensaio de importação em navegador real sobre PostgreSQL sintético local.
import assert from 'node:assert/strict';
import { createHash, X509Certificate, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { criarContexto } from '../src/app.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import { schemaExiste } from '../src/core/esquemas.mjs';
import { fechar } from '../src/core/conexao.mjs';
import { registrar_ } from '../src/dominio/auth.mjs';
import { contaCorrente, cartao, prepararDeTeste, fecharBanco } from '../tests/ajuda.mjs';
import { amostrasDoBanco, bancosSinteticos } from './amostras-bancarias-sinteticas.mjs';

const env = parseEnv(readFileSync('.env', 'utf8'));
for (const name of ['DATABASE_URL', 'DATABASE_URL_SESSAO', 'YF_DATABASE_URL_PROVISIONAMENTO']) {
  const valor = process.env[name] ?? env[name];
  if (!valor && name === 'YF_DATABASE_URL_PROVISIONAMENTO') continue;
  const alvo = URL.parse(valor ?? '');
  assert.ok(
    alvo?.hostname === '127.0.0.1' && alvo.port === '55437' && alvo.pathname === '/yf_lancamento_sintetico',
    'Alvo sintético recusado para ' + name,
  );
}
const argumento = (nome) => {
  const prefixo = '--' + nome + '=';
  return process.argv.find((arg) => arg.startsWith(prefixo))?.slice(prefixo.length);
};
const playwright = argumento('playwright');
assert.ok(playwright, 'Informe --playwright=<caminho de index.mjs do Playwright instalado>.');
const { chromium } = await import(pathToFileURL(resolve(playwright)).href);
const executavel = argumento('chromium');
const evid = resolve(argumento('resultado') ?? join(tmpdir(), 'yfinnance-importacao-browser.json'));
const fontes = [
  'src/web/index.html', 'src/web/app.js', 'src/web/casca.css', 'src/web/telas.js', 'src/web/estilo.css',
  'src/http/rotas.mjs', 'src/dominio/importacao.mjs',
  'src/importadores/ofx.mjs', 'src/importadores/csv.mjs', 'src/importadores/pdf-documento.mjs',
  'src/integracoes/ocr.mjs',
];
const hashes = () => Object.fromEntries(fontes.map((arquivo) => [
  arquivo, createHash('sha256').update(readFileSync(arquivo)).digest('hex'),
]));
const resultado = {
  revisao: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(),
  fontes: hashes(),
  dados: 'sintéticos',
  interceptacoes: 0,
  verificacoes: [],
  ciclos: [],
};
const conferir = (nome, condicao) => {
  assert.ok(condicao, nome);
  resultado.verificacoes.push(nome);
};

const configuracoes = [
  [1280, 'claro', 0, 'extrato-csv'],
  [1280, 'escuro', 1, 'fatura-ofx'],
  [375, 'claro', 2, 'fatura-pdf-ocr'],
  [375, 'escuro', 3, 'extrato-pdf-texto'],
];
const email = 'titular@fin-validacao.invalid';
const senha = randomBytes(32).toString('base64url');
const tlsCert = readFileSync(argumento('cert') ?? '.vercel/postgres-local.crt');
const spki = new X509Certificate(tlsCert).publicKey.export({type: 'spki', format: 'der'});
const pin = createHash('sha256').update(spki).digest('base64');
const tlsKey = readFileSync(argumento('chave') ?? '.vercel/postgres-local.key');

let fixture;
let servidor;
let navegador;

try {
  fixture = await prepararDeTeste();
  await registrar_(fixture.db, {email, senha, nome: 'Titular Financeiro Sintético'});
  const conta = await contaCorrente(fixture.db, 'Conta ensaio importação', {
    saldo_inicial_centavos: 10000, data_saldo_inicial: '2026-12-01',
  });
  const cc = await cartao(fixture.db, 'Cartão ensaio importação');
  const ctx = criarContexto(fixture, {tenant: fixture.db.__slug});
  servidor = createServer({
    cert: tlsCert, key: tlsKey,
  }, criarManipulador(ctx));
  const portaAberta = once(servidor, 'listening');
  servidor.listen(0, '127.0.0.1');
  await portaAberta;
  ctx.porta = servidor.address().port;
  ctx.hosts.push('localhost:' + ctx.porta);
  const origem = 'https://localhost:' + ctx.porta;
  navegador = await chromium.launch({
    headless: true,
    ...(executavel ? {executablePath: resolve(executavel)} : {}),
    // Aceita somente o certificado sintético deste servidor em loopback.
    args: ['--ignore-certificate-errors-spki-list=' + pin],
  });
  for (const [largura, tema, idxBanco, tipo] of configuracoes) {
    const banco = bancosSinteticos[idxBanco];
    const caso = amostrasDoBanco(banco).find(a => a.chave === tipo);
    const prefixo = largura + '/' + tema + '/' + banco.nome + '/' + tipo;
    const contexto = await navegador.newContext({viewport: {width: largura, height: 900}, reducedMotion: 'reduce'});
    await contexto.addInitScript(t => localStorage.setItem('financas.tema', t), tema);
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(20000);
    const erros = [];
    pagina.on('pageerror', e => erros.push(e.message));
    try {
      await pagina.goto(origem + '/');
      await pagina.getByLabel('E-mail', {exact: true}).fill(email);
      await pagina.getByLabel('Senha', {exact: true}).fill(senha);
      const login = pagina.waitForResponse(r => r.url().endsWith('/auth/login') && r.request().method() === 'POST');
      await pagina.getByRole('button', {name: 'Entrar', exact: true}).click();
      conferir(prefixo + ' login real', (await login).status() === 200);
      await pagina.waitForLoadState('networkidle');
      await pagina.evaluate(() => { location.hash = '/transacoes/importar'; });
      const arquivos = pagina.getByLabel('Arquivos do banco', {exact: true});
      await arquivos.waitFor();
      const avaliarTema = () => pagina.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        tema: document.documentElement.getAttribute('data-tema') || document.body.getAttribute('data-tema'),
      }));
      const dimensoes = await avaliarTema();
      conferir(prefixo + ' tema e tela sem overflow', dimensoes.scrollWidth <= dimensoes.innerWidth + 1 && dimensoes.tema === tema);
      async function enviar(nome) {
        await arquivos.setInputFiles({
          name: nome,
          mimeType: caso.formato.startsWith('pdf') ? 'application/pdf' : 'text/plain',
          buffer: caso.dados,
        });
        const resposta = pagina.waitForResponse(r => r.url().endsWith('/importar/upload') && r.request().method() === 'POST');
        await pagina.getByRole('button', {name: 'Enviar arquivos', exact: true}).click();
        conferir(prefixo + ' upload real ' + nome, (await resposta).status() === 201);
      }
      async function previa(nome) {
        const row = pagina.getByRole('row').filter({has: pagina.getByText(nome, {exact: true})});
        await row.getByRole('button', {name: 'Importar', exact: true}).click();
        await pagina.getByLabel(/^Formato/).selectOption(caso.formato);
        await pagina.getByLabel(/^Conta ou cartão de destino/).selectOption(String((caso.cartao ? cc : conta).conta_id));
        if ('mes_referencia' in caso.opcoes && caso.formato !== 'ofx') {
          await pagina.getByLabel(/^Mês de referência/).fill(caso.opcoes.mes_referencia);
        }
        if (caso.opcoes.mapeamento) await pagina.getByRole('button', {name: 'Detectar colunas', exact: true}).click();
        for (const [campo, indice] of Object.entries(caso.opcoes.mapeamento || {})) {
          await pagina.locator('[name=col_' + campo + ']').selectOption(String(indice));
        }
        const resposta = pagina.waitForResponse(r => r.url().endsWith('/importar/previa') && r.request().method() === 'POST');
        await pagina.getByRole('button', {name: 'Pré-visualizar', exact: true}).click();
        const res = await resposta;
        assert.equal(res.status(), 200);
        const plano = await res.json();
        await pagina.locator('.previa__linha').nth(2).waitFor();
        return plano;
      }
      const nome = caso.nome;
      const tipoNome = nome.lastIndexOf('.');
      const repeticao = nome.slice(0, tipoNome) + '-reenvio' + nome.slice(tipoNome);
      await enviar(nome);
      const plano = await previa(nome);
      conferir(prefixo + ' prévia contém as três linhas e os centavos', plano.itens.length === 3 && plano.itens.every((i, pos) => i.valor_centavos === caso.valores[pos]));
      if (caso.cartao) {
        conferir(prefixo + ' parcela 1/3 preservada', plano.itens[1].parcela_numero === 1 && plano.itens[1].parcela_total === 3);
        conferir(prefixo + ' estorno identificado', plano.itens[2].natureza === 'estorno');
      }
      const modal = pagina.getByRole('dialog');
      await pagina.keyboard.press('Tab');
      conferir(prefixo + ' foco permanece no modal', await modal.evaluate(el => el.contains(document.activeElement)));
      const semOverflowPrevia = await avaliarTema();
      conferir(prefixo + ' prévia sem overflow da página', semOverflowPrevia.scrollWidth <= semOverflowPrevia.innerWidth + 1);
      const confirmar = modal.getByRole('button', {name: 'Importar marcadas', exact: true});
      if (caso.ocr) {
        conferir(prefixo + ' OCR exige revisão', plano.requer_revisao && plano.arquivos[0].meta.leitura === 'ocr');
        await confirmar.click();
        await pagina.getByText('Confirme a revisão dos documentos antes de importar.', {exact: true}).waitFor();
        conferir(prefixo + ' confirmação pela UI bloqueada sem revisão', await modal.isVisible());
        await modal.getByLabel(/^Conferi os campos/).check();
      } else if (caso.formato.startsWith('pdf')) {
        conferir(prefixo + ' comprovado texto nativo', plano.arquivos[0].meta.leitura === 'texto');
      }
      const confirmacao = pagina.waitForResponse(r => r.url().endsWith('/importar/confirmar') && r.request().method() === 'POST');
      await confirmar.click();
      const confirmada = await confirmacao;
      assert.equal(confirmada.status(), 201);
      const lote = await confirmada.json();
      conferir(prefixo + ' confirmação real gravou três lançamentos', lote.gravadas === 3);
      await modal.waitFor({state: 'hidden'});
      await enviar(repeticao);
      const replay = await previa(repeticao);
      conferir(prefixo + ' reenvio dos bytes classifica três duplicatas', replay.resumo.duplicadas === 3);
      conferir(prefixo + ' UI impede selecionar as três duplicatas', await pagina.locator('.previa__linha--duplicada').count() === 3 && await pagina.locator('.previa__linha input:enabled').count() === 0);
      await modal.getByRole('button', {name: 'Cancelar', exact: true}).click();
      const historico = pagina.getByRole('row').filter({has: pagina.getByText(nome, {exact: true})});
      await historico.getByRole('button', {name: 'Desfazer', exact: true}).click();
      const reversao = pagina.waitForResponse(r => /\/importar\/lotes\/\d+$/.test(r.url()) && r.request().method() === 'DELETE');
      await modal.getByRole('button', {name: 'Desfazer', exact: true}).click();
      const desfeita = await reversao;
      assert.equal(desfeita.status(), 200);
      conferir(prefixo + ' reversão pela UI removeu três transações', (await desfeita.json()).removidas === 3);
      await historico.getByText('desfeito', {exact: true}).waitFor();
      const integridade = await pagina.evaluate(async () => (await import('/app.js')).api('/api/integridade'));
      conferir(prefixo + ' zero lançamentos após reversão e integridade verificada',
        Number((await fixture.db.um('select count(*) n from transacoes')).n) === 0 && integridade.ok);
      conferir(prefixo + ' sem exceções JS', erros.length === 0);
      resultado.ciclos.push({largura, tema, banco: banco.nome, amostra: tipo, lotes: 1, removidas: 3, dimensoes, semOverflowPrevia});
    } finally {
      await contexto.close();
    }
  }
  assert.deepEqual(hashes(), resultado.fontes, 'As fontes do produto mudaram durante o ensaio.');
  resultado.ok = true;
} catch (e) {
  resultado.ok = false;
  resultado.falha = e.message;
  resultado.pilha = e.stack;
  process.exitCode = 1;
} finally {
  await navegador?.close();
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  if (fixture) {
    const slug = fixture.db.__slug;
    await fecharBanco(fixture.db);
    resultado.fixtureLimpa = !(await schemaExiste(slug));
    if (!resultado.fixtureLimpa) process.exitCode = 1;
  }
  await fechar();
  writeFileSync(evid, JSON.stringify(resultado, null, 2) + '\n');
  console.log(JSON.stringify({ok: resultado.ok, falha: resultado.falha, verificacoes: resultado.verificacoes.length, ciclos: resultado.ciclos, fixtureLimpa: resultado.fixtureLimpa, evidencia: evid}, null, 2));
}
