import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';
import http from 'node:http';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
import { abrir } from '../src/core/banco.mjs';
import { criar as criarAssinante, definirPlano } from '../src/core/assinantes.mjs';
import {
  servidorDeTeste, contaCorrente, bancoMigrado, fecharBanco, registroMigrado, prepararDeTeste, lancar, cartao,
} from './ajuda.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import { medirImagem } from '../src/integracoes/ia-comprovantes.mjs';
import { lerComprovante } from '../src/dominio/comprovantes.mjs';
import { casos, imagem, pdfFatura } from '../infra/ensaiar-comprovantes.mjs';

const SEGREDO = 'segredo-sintetico-do-webhook-de-teste';
const CHAT = 100_001;

test('Vincula por sessão, revisa texto e comprovantes e confirma a fatura uma vez', async (t) => {
  const antes = { token: process.env.TELEGRAM_BOT_TOKEN, bot: process.env.TELEGRAM_BOT_USERNAME,
    chave: process.env.OPENROUTER_API_KEY, modelo: process.env.YF_OPENROUTER_MODELO };
  process.env.TELEGRAM_BOT_TOKEN = '000000:token-sintetico';
  process.env.TELEGRAM_BOT_USERNAME = 'YfFinanceTesteBot';
  t.after(() => {
    for (const [k, v] of [['TELEGRAM_BOT_TOKEN', antes.token], ['TELEGRAM_BOT_USERNAME', antes.bot],
      ['OPENROUTER_API_KEY', antes.chave], ['YF_OPENROUTER_MODELO', antes.modelo]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const chamadas = [];
  const foto = imagem(casos[0].linhas).toBuffer('image/png');
  const fatura = pdfFatura();
  const buscar = async (url, opcoes = {}) => {
    const api = new URL(url);
    if (api.pathname.includes('/file/')) {
      return new Response(api.pathname.endsWith('.pdf') ? fatura : foto);
    }
    if (api.pathname.endsWith('/getFile')) {
      const ext = api.searchParams.get('file_id').startsWith('fatura') ? 'pdf' : 'png';
      return Response.json({ ok: true, result: { file_path: 'comprovantes/fixture.' + ext } });
    }
    chamadas.push({ metodo: api.pathname.split('/').at(-1), corpo: JSON.parse(opcoes.body) });
    return Response.json({ ok: true, result: {} });
  };
  const s = await servidorDeTeste({
    comRegistro: true, telegram: { segredoWebhook: SEGREDO }, buscarTelegram: buscar,
  });
  t.after(() => s.fechar());
  await criarAssinante(s.ctx.registro, { tenant: s.db.__slug, email: 'titular-sintetico@example.test', estado: 'ativa' });
  const outro = await bancoMigrado();
  t.after(() => fecharBanco(outro));
  const url = new URL(process.env.DATABASE_URL);
  url.username = 'yf_runtime';
  const pool = new pg.Pool({ connectionString: process.env.YF_DATABASE_URL_TESTE_EXECUCAO || url.href,
    ssl: { rejectUnauthorized: false }, max: 3 });
  t.after(() => pool.end());
  const runtime = abrir(s.db.schema, { pool });
  const registro = abrir(s.ctx.registro.schema, { pool });
  s.ctx.db = runtime;
  s.ctx.registro = registro;

  await contaCorrente(runtime);
  const cartao = await runtime.um(
    `insert into contas (nome,tipo,data_saldo_inicial,dia_fechamento,dia_vencimento,criado_em,atualizado_em)
      values ('Cartão sintético','cartao_credito','2026-12-01',10,17,'2026-12-01','2026-12-01') returning conta_id`,
  );
  await runtime.executar("update configuracoes set valor = '1' where chave = 'assistente_lancar_direto'");

  let id = 9000;
  const mensagem = (campos, chat = CHAT, tipo = 'private') => ({
    update_id: ++id, message: { message_id: id, date: 1796320800,
      chat: { id: chat, type: tipo }, from: { id: chat }, ...campos },
  });
  const entregar = (update, segredo = SEGREDO) => s.pedir('/api/telegram/webhook', {
    metodo: 'POST', corpo: update, semAuth: true, cabecalhos: { 'X-Telegram-Bot-Api-Secret-Token': segredo },
  });
  const viaSessao = (caminho, metodo, corpo) => s.pedir('/api/' + caminho, { metodo, corpo });
  const quantidade = async (relacao) => (await runtime.um('select count(*)::int n from ' + relacao)).n;

  assert.equal((await s.pedir('/api/assistente/telegram/vincular', { metodo: 'POST', semAuth: true })).status, 401);
  assert.equal((await entregar(mensagem({ text: 'Mercado 18,50' }), 'errado')).status, 401);
  assert.equal((await entregar(mensagem({ text: 'Mercado 18,50' }))).status, 200);
  assert.equal(await quantidade('entrada_mensagens'), 0);

  const novo = await viaSessao('assistente/telegram/vincular', 'POST');
  assert.equal(novo.status, 200, JSON.stringify(novo.corpo));
  const convite = new URL(novo.corpo.url).searchParams.get('start');
  assert.equal((await entregar(mensagem({ text: '/start ' + convite }, CHAT, 'group'))).status, 200);
  const estado = async () => (await s.pedir('/api/assistente')).corpo.telegram.vinculado;
  assert.equal(await estado(), false);
  const inicio = mensagem({ text: '/start ' + convite });
  assert.equal((await entregar(inicio)).status, 200);
  assert.equal(await estado(), true);
  process.env.OPENROUTER_API_KEY = 'chave-sintetica-de-teste';
  process.env.YF_OPENROUTER_MODELO = 'empresa/modelo:free';
  const ia = await viaSessao('assistente/telegram/ia', 'PUT', { ativa: true });
  assert.deepEqual(ia, { status: 200, corpo: { ativa: true } });
  assert.equal((await s.pedir('/api/assistente')).corpo.telegram.iaAtiva, true);
  assert.equal((await viaSessao('assistente/telegram/ia', 'PUT', { ativa: false })).status, 200);
  await entregar(mensagem({ text: '/start ' + convite }, CHAT + 1));
  await entregar(mensagem({ text: 'Mercado 18,50' }, CHAT + 1));
  assert.equal(await quantidade('entrada_mensagens'), 0);
  assert.equal((await registro.um('select rolbypassrls from pg_roles where rolname = current_user')).rolbypassrls, false);
  assert.equal((await runtime.um(`select count(*)::int n from "${registro.schema}"._yf_telegram_vinculos`)).n, 0);
  assert.equal((await abrir(outro.schema, { pool }).um(`select count(*)::int n from "${runtime.schema}"._yf_entrada_mensagens`)).n, 0);
  const persistido = await registro.um('select to_jsonb(v)::text dados from _yf_telegram_vinculos v');
  assert.doesNotMatch(persistido.dados, /usuario_id|geracao|expira_em|100001|\\b' + convite + '/);
  assert.equal((await registro.um("select relrowsecurity and relforcerowsecurity as rls from pg_class where oid = '_yf_telegram_vinculos'::regclass")).rls, true);

  const texto = mensagem({ text: 'Mercado 18,50 pix 03/12/2026' });
  assert.equal((await entregar(texto)).status, 200);
  const callback = chamadas.at(-1).corpo.reply_markup.inline_keyboard[1][0].callback_data;
  await entregar(texto);
  await entregar(mensagem({ text: texto.message.text }));
  assert.equal(await quantidade('entrada_mensagens'), 1);
  assert.equal(await quantidade('transacoes'), 0);
  const toque = (chat) => ({ update_id: ++id, callback_query: { id: String(id), data: callback,
    from: { id: chat }, message: { message_id: 500, chat: { id: chat, type: 'private' } } } });
  await entregar(toque(CHAT + 1));
  assert.equal(await quantidade('transacoes'), 0);
  const toques = await Promise.all([entregar(toque(CHAT)), entregar(toque(CHAT))]);
  assert.deepEqual(toques.map((r) => r.status), [200, 200]);
  assert.equal(await quantidade('transacoes'), 1);
  await entregar(mensagem({ text: texto.message.text }));
  assert.equal(await quantidade('transacoes'), 1);

  const fotoMsg = mensagem({ photo: [{ file_id: 'foto-1', file_unique_id: 'imagem-1' }] });
  assert.equal((await entregar(fotoMsg)).status, 200);
  assert.equal((await entregar(mensagem({ photo: [{ file_id: 'foto-2', file_unique_id: 'imagem-2' }] }))).status, 200);
  const pendentes = async () => (await s.pedir('/api/entrada?situacao=pendente')).corpo.mensagens;
  const [previaFoto] = await pendentes();
  assert.equal(previaFoto.previa.estabelecimento, 'Padaria Ipê');
  assert.equal(Number(previaFoto.valor_centavos), -2870);
  const bitmap = await runtime.um('select to_jsonb(a)::text dados from _yf_arquivos_importados a');
  assert.doesNotMatch(bitmap.dados, /comprovante\.png|tipo_declarado|hash_arquivo/);
  assert.equal(await quantidade('arquivos_importados'), 1);
  const editado = await viaSessao('entrada/confirmar/' + previaFoto.entrada_id, 'POST', { descricao: 'Padaria revisada', valor_centavos: -2900 });
  assert.equal(editado.status, 200);
  assert.equal((await runtime.um("select valor_centavos from transacoes where descricao = 'Padaria revisada'")).valor_centavos, -2900);

  assert.equal((await entregar(mensagem({ document: { file_id: 'fatura-1' } }))).status, 200);
  const [previaFatura] = await pendentes();
  assert.equal(previaFatura.previa.itens.length, 3);
  const itens = previaFatura.previa.itens;
  const confirmar = (compras) => viaSessao('entrada/confirmar/' + previaFatura.entrada_id,
    'POST', { conta_id: Number(cartao.conta_id), itens: compras });
  assert.equal((await confirmar([...itens.slice(0, 2), { ...itens[2], data: '2026-02-30' }])).status, 400);
  assert.equal(await quantidade('lotes_importacao'), 0);
  assert.equal(await quantidade('transacoes'), 2);
  itens[2].valor_centavos = -1540;
  const respostas = await Promise.all([confirmar(itens), confirmar(itens)]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await quantidade('lotes_importacao'), 1);
  assert.equal((await runtime.um('select total_centavos from v_faturas')).total_centavos, -13460);
  const historicoTelegram = await s.pedir('/api/assistente/telegram/lancamentos');
  assert.equal(historicoTelegram.status, 200);
  assert.equal(historicoTelegram.corpo.linhas.filter((t) => t.origem === 'pdf_fatura').length, 3);
  assert.equal(await quantidade('transacoes'), 5);
  assert.equal((await entregar(mensagem({ document: { file_id: 'fatura-2' } }))).status, 200);
  assert.equal((await pendentes()).length, 0);
  assert.equal(await quantidade('arquivos_importados'), 2);
  assert.equal(await quantidade('transacoes'), 5);

  s.ctx.stripe = { ...s.ctx.stripe, precosPlus: ['price_plus_fixture'] };
  assert.equal((await viaSessao('assistente/telegram/vincular', 'POST')).status, 402);
  assert.equal((await viaSessao('assistente/telegram/ia', 'PUT', { ativa: true })).status, 402);
  const recebidas = await quantidade('entrada_mensagens');
  await entregar(mensagem({ text: 'Mercado 41,77 pix 03/12/2026' }));
  assert.equal(await quantidade('entrada_mensagens'), recebidas);
  assert.equal((await s.pedir('/api/assistente/telegram/lancamentos')).corpo.total, 5);
  s.ctx.stripe = undefined;
  assert.equal((await viaSessao('assistente/telegram/vinculo', 'DELETE')).status, 200);
  assert.equal(await estado(), false);
  await entregar(mensagem({ text: 'Mercado 62,23' }));
  assert.equal((await pendentes()).length, 0);
});

test('Lê a fatura escaneada e conserva o campo ilegível com saída estruturada', async () => {
  const extraido = await lerComprovante({ tipoMime: 'application/pdf', conteudo: pdfFatura(true) });
  assert.equal(extraido.previa.tipo, 'lote');
  assert.deepEqual(extraido.previa.itens.map((i) => i.valor_centavos), [-2140, -9780, -1520]);
  const caso = casos.find((v) => v.nome === 'recibo-ilegivel');
  const leitura = await medirImagem({ tipoMime: 'image/png', base64: imagem(caso.linhas).toBuffer('image/png').toString('base64') }, {
    chave: 'chave-sintetica', modelo: 'empresa/modelo:free',
    buscar: async (url, opcoes) => {
      const pedido = JSON.parse(opcoes.body);
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      assert.deepEqual(pedido.provider, { require_parameters: true, data_collection: 'deny', zdr: true });
      assert.equal(pedido.response_format.json_schema.strict, true);
      return Response.json({ choices: [{ message: { content: JSON.stringify(caso.esperado) } }] });
    },
  });
  assert.equal(leitura.estado, 'ok');
  assert.deepEqual(leitura.leitura, caso.esperado);
});

test('Telegram de dois clientes mantém vínculos, consentimento de IA e lançamentos separados', { timeout: 45000 }, async t => {
  const { criarServidor, escutar, fecharTudo, ENDERECO } = await import('../src/app.mjs');
  const { criarResolvedor } = await import('../src/http/tenants.mjs');
  const { registroMigrado, prepararDeTeste } = await import('./ajuda.mjs');
  const http = await import('node:http');
  const dominio = 'telegram-fixture.example.invalid';
  const contaA = await bancoMigrado();
  t.after(() => fecharBanco(contaA));
  const contaB = await bancoMigrado();
  t.after(() => fecharBanco(contaB));
  const registroProprio = await registroMigrado();
  t.after(() => fecharBanco(registroProprio));
  const base = await prepararDeTeste();
  t.after(() => fecharBanco(base.db));

  const pool = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), options: '-c role=yf_runtime', max: 3 });
  t.after(() => pool.end());
  const registro = abrir(registroProprio.schema, { pool });
  const clientes = [
    { tenant: contaA.__slug, email: 'alfa@telegram.example.invalid', chat: 202001, db: abrir(contaA.schema, { pool }) },
    { tenant: contaB.__slug, email: 'beta@telegram.example.invalid', chat: 202002, db: abrir(contaB.schema, { pool }) },
  ];
  for (const c of clientes) {
    await criarAssinante(registro, { tenant: c.tenant, email: c.email, estado: 'ativa' });
    await definirPlano(registro, c.tenant, 'plus');
  }
  const bancos = new Map(clientes.map(c => [c.tenant, c.db]));
  const resolvedor = criarResolvedor({ registro, dominio, preparar: async ({ tenant }) => {
    assert.ok(bancos.has(tenant));
    return { db: bancos.get(tenant) };
  } });

  const variaveis = {
    TELEGRAM_BOT_TOKEN: '000000:bot-fixture-multi',
    TELEGRAM_BOT_USERNAME: 'YfSuiteMultiBot',
    TELEGRAM_LEGACY_BOT_ID: '000000',
    OPENROUTER_API_KEY: 'chave-fixture-modelo',
    YF_OPENROUTER_MODELO: 'fixture/visao:free',
  };
  const ambiente = Object.fromEntries(Object.keys(variaveis).map(nome => [nome, process.env[nome]]));
  Object.assign(process.env, variaveis);
  t.after(() => {
    for (const [nome, valor] of Object.entries(ambiente)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });
  const fotos = casos.slice(0, 2).map(c => imagem(c.linhas).toBuffer('image/png'));
  const mensagens = new Map();
  const enviosModelo = [];
  const destinosInesperados = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes) => {
    if (url !== 'https://openrouter.ai/api/v1/chat/completions') {
      destinosInesperados.push(new URL(url).origin);
      throw new Error('A fixture nunca usa transporte externo');
    }
    const pedido = JSON.parse(opcoes.body);
    assert.equal(pedido.model, variaveis.YF_OPENROUTER_MODELO);
    assert.deepEqual(pedido.provider, { require_parameters: true, data_collection: 'deny', zdr: true });
    assert.equal(pedido.response_format.json_schema.strict, true);
    enviosModelo.push(pedido.messages[0].content[1].image_url.url);
    if (enviosModelo.length > 1) return new Response(null, { status: 429 });
    const leitura = { valor_centavos: 2999, data: '2026-12-03', estabelecimento: 'Comprovante de teste do modelo' };
    return Response.json({ choices: [{ message: { content: JSON.stringify(leitura) } }] });
  });
  let mensagensEnviadas = 10_000;
  const { servidor } = criarServidor(base, {
    hosts: [dominio], registro, resolvedor, telegram: { segredoWebhook: SEGREDO },
    buscarTelegram: async (destino, opcoes = {}) => {
      const url = new URL(destino);
      assert.equal(url.origin, 'https://api.telegram.org');
      if (url.pathname.endsWith('/getFile')) {
        const indice = Number(url.searchParams.get('file_id').split('-').at(-1));
        return Response.json({ ok: true, result: { file_path: 'fotos/' + indice + '.png', file_size: fotos[indice].length } });
      }
      if (url.pathname.includes('/file/')) {
        const indice = Number(url.pathname.match(/\/(\d+)\.png$/)[1]);
        return new Response(fotos[indice]);
      }
      const metodo = url.pathname.split('/').at(-1);
      const corpo = JSON.parse(opcoes.body);
      if (metodo === 'sendMessage') {
        const resposta = { ...corpo, mensagemId: ++mensagensEnviadas };
        mensagens.set(corpo.chat_id, resposta);
        return Response.json({ ok: true, result: { message_id: resposta.mensagemId } });
      }
      assert.ok(['answerCallbackQuery', 'editMessageText'].includes(metodo));
      return Response.json({ ok: true, result: true });
    },
  });
  t.after(async () => { await resolvedor.fecharTudo(); await fecharTudo(servidor, base.db); });
  const porta = await escutar(servidor, 0);
  function pedir(c, caminho, metodo = 'GET', corpo) {
    return new Promise((resolve, reject) => {
      const host = c ? c.tenant + '.' + dominio : dominio;
      const headers = { Host: host, Origin: 'https://' + host };
      if (c?.access) headers.Authorization = 'Bearer ' + c.access;
      if (!c) headers['X-Telegram-Bot-Api-Secret-Token'] = SEGREDO;
      const dados = corpo === undefined ? undefined : JSON.stringify(corpo);
      if (dados !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(dados);
      }
      const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers,
        signal: AbortSignal.timeout(15000) }, res => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', parte => { texto += parte; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, corpo: JSON.parse(texto) }); }
          catch (erro) { reject(erro); }
        });
      });
      req.on('error', reject);
      req.end(dados);
    });
  }
  for (const c of clientes) {
    const cadastro = await pedir(c, '/api/auth/registrar', 'POST', {
      email: c.email, senha: 'senha sintética da suíte de dois clientes', nome: 'Titular sintético',
    });
    assert.equal(cadastro.status, 201, JSON.stringify(cadastro.corpo));
    c.access = cadastro.corpo.access;
    c.conta = await contaCorrente(c.db, 'Conta sintética individual');
  }
  const [a, b] = clientes;
  let sequencia = 7_000;
  const chatDe = c => ({ id: c.chat, type: 'private' });
  const entregar = async update => assert.deepEqual(await pedir(null, '/api/telegram/webhook', 'POST',
    { update_id: ++sequencia, ...update }), { status: 200, corpo: { ok: true } });
  const mensagem = (c, campos) => entregar({ message: {
    message_id: sequencia + 1, date: 1796320800, chat: chatDe(c), from: { id: c.chat }, ...campos,
  } });
  const iniciar = (c, convite) => mensagem(c, { text: '/start ' + convite });
  const conviteDe = async c => {
    const r = await pedir(c, '/api/assistente/telegram/vincular', 'POST');
    assert.equal(r.status, 200);
    const link = new URL(r.corpo.url);
    assert.equal(link.pathname, '/' + variaveis.TELEGRAM_BOT_USERNAME);
    return link.searchParams.get('start');
  };
  const estado = async c => (await pedir(c, '/api/assistente')).corpo.telegram;
  const lancamentos = c => c.db.todos('select conta_id, valor_centavos from transacoes order by transacao_id');
  const pendencias = async c => (await pedir(c, '/api/entrada?situacao=pendente')).corpo.mensagens;

  await definirPlano(registro, a.tenant, 'basico');
  assert.deepEqual(await estado(a), { disponivel: false, exigePlus: true });
  assert.equal((await pedir(a, '/api/assistente/telegram/vincular', 'POST')).status, 402);
  assert.equal((await pedir(a, '/api/assistente/telegram/ia', 'PUT', { ativa: true })).status, 402);
  await definirPlano(registro, a.tenant, 'plus');
  const [conviteA, conviteB] = await Promise.all([conviteDe(a), conviteDe(b)]);
  assert.ok(conviteA !== conviteB, 'contas diferentes recebem convites distintos');
  await iniciar(a, conviteA);
  assert.match(mensagens.get(a.chat).text, /^Chat vinculado\./);
  await iniciar(a, conviteB);
  assert.match(mensagens.get(a.chat).text, /este chat já está vinculado.*desvincule/i);
  assert.equal((await estado(a)).vinculado, true);
  assert.equal((await estado(b)).vinculado, false);
  await definirPlano(registro, b.tenant, 'basico');
  await iniciar(b, conviteB);
  assert.doesNotMatch(mensagens.get(b.chat).text, /^Chat vinculado\./);
  await definirPlano(registro, b.tenant, 'plus');
  await iniciar(b, conviteB);
  assert.match(mensagens.get(b.chat).text, /^Chat vinculado\./);
  assert.equal((await estado(b)).vinculado, true);

  const role = await a.db.um('select current_user as papel, rolbypassrls from pg_roles where rolname = current_user');
  assert.deepEqual(role, { papel: 'yf_runtime', rolbypassrls: false });
  await Promise.all(clientes.map((c, i) => mensagem(c, {
    text: ['Gastei 18,50 no Mercado Alfa pix 03/12/2026', 'Mercado Beta 27,40 pix 03/12/2026'][i],
  })));
  const [mensagemA, mensagemB] = clientes.map(c => mensagens.get(c.chat));
  const callback = m => m.reply_markup.inline_keyboard[1][0].callback_data;
  for (const [c, m] of [[a, mensagemA], [b, mensagemB]]) {
    assert.equal(new URL(m.reply_markup.inline_keyboard[0][0].url).hostname, c.tenant + '.' + dominio);
    assert.equal((await pendencias(c)).length, 1);
    assert.deepEqual(await lancamentos(c), []);
  }
  const tocar = (c, m) => entregar({ callback_query: { id: String(sequencia + 1), data: callback(m),
    from: { id: c.chat }, message: { message_id: m.mensagemId, chat: chatDe(c) } } });
  await tocar(b, mensagemA);
  assert.deepEqual(await lancamentos(b), []);
  await Promise.all([tocar(a, mensagemA), tocar(a, mensagemA), tocar(b, mensagemB)]);
  assert.deepEqual(await lancamentos(a), [{ conta_id: a.conta.conta_id, valor_centavos: -1850 }]);
  assert.deepEqual(await lancamentos(b), [{ conta_id: b.conta.conta_id, valor_centavos: -2740 }]);
  assert.equal((await a.db.um('select count(*)::int as n from "' + b.db.schema + '"._yf_transacoes')).n, 0);
  assert.equal((await b.db.um('select count(*)::int as n from "' + a.db.schema + '"._yf_transacoes')).n, 0);

  assert.deepEqual(await pedir(a, '/api/assistente/telegram/ia', 'PUT', { ativa: true }), { status: 200, corpo: { ativa: true } });
  assert.equal((await estado(b)).iaAtiva, false);
  const foto = (c, i, caption) => mensagem(c, {
    photo: [{ file_id: 'foto-' + i, file_size: fotos[i].length }], caption,
  });
  await foto(b, 0);
  assert.equal(enviosModelo.length, 0);
  assert.equal(Number((await pendencias(b))[0].valor_centavos), -2870);
  await foto(a, 0, 'Quanto gastei ontem?');
  assert.equal(enviosModelo.length, 1);
  assert.equal(enviosModelo[0], 'data:image/png;base64,' + fotos[0].toString('base64'));
  assert.equal(Number((await pendencias(a))[0].valor_centavos), -2999);
  await foto(a, 1);
  assert.equal(enviosModelo.length, 2);
  assert.ok((await pendencias(a)).some(pre => Number(pre.valor_centavos) === -12090));
  assert.equal((await lancamentos(a)).length, 1, 'fotos ainda precisam de confirmação');
  assert.equal((await lancamentos(b)).length, 1);
  assert.deepEqual(destinosInesperados, []);

  await mensagem(a, { text: 'Mercado pendente 9,90 pix 04/12/2026' });
  const previaAntesDaTroca = mensagens.get(a.chat);
  const pendenciasAntesDaTroca = (await pendencias(a)).length;
  await definirPlano(registro, a.tenant, 'basico');
  await mensagem(a, { text: 'Mercado após troca 42,75 pix 05/12/2026' });
  await tocar(a, previaAntesDaTroca);
  assert.equal((await pendencias(a)).length, pendenciasAntesDaTroca);
  assert.equal((await lancamentos(a)).length, 1);
  assert.equal((await pedir(a, '/api/assistente/telegram/lancamentos')).corpo.total, 1);
  assert.equal((await pedir(a, '/api/assistente/telegram/vinculo', 'DELETE')).status, 200);
  await definirPlano(registro, a.tenant, 'plus');
  assert.equal((await estado(a)).vinculado, false);
  assert.equal((await estado(b)).vinculado, true);
  await mensagem(b, { text: 'Padaria Beta 12,50 pix 03/12/2026' });
  assert.equal((await pendencias(b)).length, 2);

  const expirado = await conviteDe(a);
  await registro.executar('update telegram_vinculos set expira_em = $1 where convite_hash = $2',
    ['2000-01-01T00:00:00.000Z', createHash('sha256').update(expirado).digest('hex')]);
  await iniciar(a, expirado);
  assert.equal((await estado(a)).vinculado, false);

  const substituido = await conviteDe(a);
  const valido = await conviteDe(a);
  assert.equal(new Set([conviteA, conviteB, expirado, substituido, valido]).size, 5);
  await iniciar(a, substituido);
  assert.equal((await estado(a)).vinculado, false);

  const outroChat = { chat: 202004 };
  await Promise.all([iniciar(a, valido), iniciar(outroChat, valido)]);
  const confirmacoes = [a, outroChat].filter(c => /^Chat vinculado\./.test(mensagens.get(c.chat)?.text));
  assert.equal(confirmacoes.length, 1, 'um convite só pode ser consumido por um chat');
  assert.equal((await estado(a)).vinculado, true);
  assert.equal((await estado(b)).vinculado, true);

  assert.equal((await pedir(a, '/api/assistente/telegram/vinculo', 'DELETE')).status, 200);
  const conviteLegado = await conviteDe(a);
  process.env.TELEGRAM_BOT_TOKEN = '999999:bot-fixture-oficial';
  assert.equal((await estado(b)).vinculado, false, 'um vínculo do bot antigo precisa de nova confirmação');
  await iniciar(a, conviteLegado);
  assert.equal((await estado(a)).vinculado, false);
  await mensagem(b, { text: '/start' });
  assert.equal((await estado(b)).vinculado, false);
  const conviteOficial = await conviteDe(b);
  await iniciar(b, conviteOficial);
  assert.equal((await estado(b)).vinculado, true);

  await t.test('Consultas usam o período civil e somente os gastos da conta yFinnance vinculada', async () => {
    await iniciar(a, await conviteDe(a));
    const contaDestino = await contaCorrente(a.db, 'Conta sintética de destino');
    const contaUSD = await contaCorrente(a.db, 'Conta sintética em dólar', { moeda: 'USD' });
    const contaCartao = await cartao(a.db, 'Cartão da fatura sintética');
    const valorA = (data, descricao, valor, extra) => lancar(a.db, a.conta.conta_id, data, descricao, valor, extra);
    await valorA('2026-11-30', 'Fora do mês anterior', -8000);
    await valorA('2026-12-01', 'Primeiro dia do mês', -1000);
    await valorA('2026-12-30', 'Gasto na véspera da virada', -475);
    await valorA('2026-12-31', 'Gasto no último dia', -2150, { data_caixa: '2027-01-02' });
    await valorA('2026-12-31', 'Receita na virada', 55000);
    await valorA('2027-01-01', 'Fora do mês anterior', -9000);
    const debito = await valorA('2026-12-31', 'Saída para a própria conta', -50000);
    const credito = await lancar(a.db, contaDestino.conta_id, '2027-01-01', 'Entrada da própria conta', 50000);
    await a.db.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2',
      [credito.transacao_id, debito.transacao_id]);
    await a.db.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2',
      [debito.transacao_id, credito.transacao_id]);
    await lancar(a.db, contaCartao.conta_id, '2026-12-01', 'Compra da fatura', -650, { metodo: 'credito' });
    const hoje = '2027-01-02';
    await faturas.vincularCompras(a.db, contaCartao.conta_id, { hoje });
    const [fatura] = await faturas.listar(a.db, { contaId: contaCartao.conta_id, hoje });
    await faturas.registrarPagamento(a.db, fatura.fatura_id, {
      contaOrigemId: a.conta.conta_id, data: '2026-12-31', hoje,
    });
    await lancar(b.db, b.conta.conta_id, '2026-12-31', 'Gasto de outro cliente', -8125);
    await valorA('2028-02-29', 'Gasto em reais no dia bissexto', -850);
    await lancar(a.db, contaUSD.conta_id, '2028-02-29', 'Gasto em dólares no dia bissexto', -1275);

    const gravacoes = c => c.db.um(`select (select count(*) from transacoes) as transacoes,
                                           (select count(*) from entrada_mensagens) as entradas`);
    const antes = await Promise.all(clientes.map(gravacoes));
    const fimDoDia = '2027-01-01T02:59:59Z';
    const inicioDoDia = '2027-01-01T03:00:00Z';
    const perguntar = async (c, text, instante, chat = chatDe(c)) => {
      mensagens.delete(c.chat);
      await mensagem(c, { text, date: Date.parse(instante) / 1000, chat });
      return mensagens.get(c.chat);
    };
    for (const [cliente, texto, instante, valor, periodo] of [
      [a, 'Quanto gastei ontem?', fimDoDia, 'R$ 4,75', '30/12/2026'],
      [a, 'Quanto gastei ontem?', inicioDoDia, 'R$ 21,50', '31/12/2026'],
      [a, 'Ontem, quanto gastei?', inicioDoDia, 'R$ 21,50', '31/12/2026'],
      [b, 'Quanto gastei ontem?', inicioDoDia, 'R$ 81,25', '31/12/2026'],
      [a, '  QUANTO eu gastei no mes passado ? ', inicioDoDia, 'R$ 61,25', '01/12/2026 a 31/12/2026'],
      [a, 'Quanto gastei mês passado?', '2028-03-01T03:00:00Z', 'R$ 8,50\nUSD 12,75', '01/02/2028 a 29/02/2028'],
      [b, 'Quanto gastei ontem?', '2028-03-01T03:00:00Z', 'R$ 0,00', '29/02/2028'],
    ]) {
      const resposta = await perguntar(cliente, texto, instante);
      const [cabecalho, ...valores] = resposta?.text.split('\n') ?? [];
      assert.ok(cabecalho?.includes(periodo), texto + '\n' + resposta?.text);
      assert.deepEqual(valores, valor.split('\n'));
      assert.equal(resposta.reply_markup, undefined);
    }

    for (const texto of ['Quanto gastei?', 'Quanto gastei hoje?', 'Por favor, quanto gastei ontem ou mês passado?',
      'Quanto gastei ontem no mercado?', 'Ontem, quanto gastei no mercado?', 'Quanto gastei ontem? Mercado 23,45']) {
      const resposta = await perguntar(a, texto, inicioDoDia);
      assert.match(resposta?.text, /quanto gastei ontem\?.*quanto gastei mês passado\?/is);
      assert.equal(resposta.reply_markup, undefined);
    }

    const desconhecido = { chat: 202005 };
    assert.equal(await perguntar(desconhecido, 'Quanto gastei ontem?', inicioDoDia), undefined);
    assert.equal(await perguntar(a, 'Quanto gastei ontem?', inicioDoDia, { id: a.chat, type: 'group' }), undefined);
    await a.db.executar('update usuarios set ativo = 0 where email = $1', [a.email]);
    assert.equal(await perguntar(a, 'Quanto gastei ontem?', inicioDoDia), undefined);
    await a.db.executar('update usuarios set ativo = 1 where email = $1', [a.email]);
    await definirPlano(registro, a.tenant, 'basico');
    assert.equal(await perguntar(a, 'Quanto gastei ontem?', inicioDoDia), undefined);
    assert.match((await perguntar(b, 'Quanto gastei ontem?', inicioDoDia))?.text, /R\$ 81,25/);
    assert.deepEqual(await Promise.all(clientes.map(gravacoes)), antes);
  });
});
