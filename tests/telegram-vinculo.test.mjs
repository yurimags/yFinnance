import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { poolDeExecucao } from './pool-execucao.mjs';
import http from 'node:http';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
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
const ABERTURA_DO_MODELO = 'Aqui está o resultado da consulta.';

const periodoDoModelo = (tipo, deslocamento = null) => ({ tipo, deslocamento, de: null, ate: null });
const planoDoModelo = (campos = {}) => ({
  acao: 'consulta', ferramenta: 'total', periodo: periodoDoModelo('dia_relativo', -1),
  comparacao: null, continuar: false, categoria: null, destinatario: null, limite: null, motivo: null,
  ...campos,
});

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
  const pool = await poolDeExecucao(3);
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
  assert.equal((await viaSessao('assistente/telegram/estado', 'PUT', { ativo: 'false' })).status, 400);
  assert.deepEqual((await viaSessao('assistente/telegram/estado', 'PUT', { ativo: false })).corpo, { ativo: false });
  assert.equal((await s.pedir('/api/assistente')).corpo.telegram.assistenteAtivo, false);
  await entregar(mensagem({ text: 'Farmácia 12,00' }));
  assert.match(chamadas.at(-1).corpo.text, /assistente está pausado/i);
  await entregar(toque(CHAT));
  assert.equal(await quantidade('entrada_mensagens'), 1);
  assert.equal(await quantidade('transacoes'), 0);
  await entregar(mensagem({ text: '/start' }));
  assert.match(chamadas.at(-1).corpo.text, /assistente está pausado/i);
  assert.deepEqual((await viaSessao('assistente/telegram/estado', 'PUT', { ativo: true })).corpo, { ativo: true });
  assert.equal((await s.pedir('/api/assistente')).corpo.telegram.assistenteAtivo, true);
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

  const pool = await poolDeExecucao(3);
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
    YF_OPENROUTER_MODELO_CHAT: 'fixture/chat:free',
    YF_TELEGRAM_CHAT_IA: '0',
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
  const falharProximoEnvio = new Set();
  const enviosModelo = [];
  const destinosInesperados = [];
  const planosSimulados = new Map();
  const enviosDeTexto = [];
  const enviosDeFormatacao = [];
  const respostaDoModelo = conteudo => Response.json({
    choices: [{ message: { content: JSON.stringify(conteudo) } }],
  });
  t.mock.method(globalThis, 'fetch', async (url, opcoes) => {
    if (url !== 'https://openrouter.ai/api/v1/chat/completions') {
      destinosInesperados.push(new URL(url).origin);
      throw new Error('A fixture nunca usa transporte externo');
    }
    const pedido = JSON.parse(opcoes.body);
    assert.deepEqual(pedido.provider, { require_parameters: true, data_collection: 'deny', zdr: true });
    assert.equal(pedido.response_format.json_schema.strict, true);
    const esquema = pedido.response_format.json_schema.name;
    if (esquema === 'plano_chat_financeiro') {
      assert.equal(pedido.model, variaveis.YF_OPENROUTER_MODELO_CHAT);
      const entrada = JSON.parse(pedido.messages.findLast(m => m.role === 'user').content);
      enviosDeTexto.push(entrada);
      const plano = planosSimulados.get(entrada.mensagem);
      if (typeof plano === 'function') return plano(entrada);
      assert.ok(plano, 'mensagem sem resposta de modelo simulada');
      return respostaDoModelo(plano);
    }
    if (esquema === 'resposta_chat_financeiro') {
      assert.equal(pedido.model, variaveis.YF_OPENROUTER_MODELO_CHAT);
      const metadados = JSON.parse(pedido.messages.findLast(m => m.role === 'user').content);
      enviosDeFormatacao.push(metadados);
      if (metadados.ferramenta === 'comparar') {
        return respostaDoModelo({ formato: 'resumo', abertura: ABERTURA_DO_MODELO });
      }
      if (metadados.ferramenta === 'maiores') {
        return respostaDoModelo({ formato: 'resumo', abertura: 'O total foi R$ 9.999,99.' });
      }
      return respostaDoModelo({ formato: 'direto' });
    }
    assert.equal(esquema, 'comprovante');
    assert.equal(pedido.model, variaveis.YF_OPENROUTER_MODELO);
    enviosModelo.push(pedido.messages[0].content[1].image_url.url);
    if (enviosModelo.length > 1) return new Response(null, { status: 429 });
    const leitura = { valor_centavos: 2999, data: '2026-12-03', estabelecimento: 'Comprovante de teste do modelo' };
    return respostaDoModelo(leitura);
  });
  let ultimaMensagem = 7_000;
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
        if (falharProximoEnvio.delete(corpo.chat_id)) {
          return Response.json({ ok: false, description: 'Falha simulada no envio' }, { status: 503 });
        }
        const resposta = { ...corpo, mensagemId: ++ultimaMensagem };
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
    message_id: ++ultimaMensagem, date: 1796320800, chat: chatDe(c), from: { id: c.chat }, ...campos,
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
  assert.doesNotMatch(mensagens.get(a.chat).text, /OpenRouter|IA estão ativadas/);
  assert.equal(mensagens.get(a.chat).reply_markup, undefined);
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
  assert.deepEqual(await pedir(b, '/api/auth/idioma', 'PUT', { idioma: 'en-US' }),
    { status: 200, corpo: { idioma: 'en-US' } });


  for (const campos of [
    { text: '/lancar transferência entre minhas contas 120,00' },
    { text: '/lancar transferência entre minhas contas 120?' },
    { text: 'Transferi 90 da minha conta corrente para minha poupança' },
    { caption: 'Pix para minha conta no banco 80?', photo: [{ file_id: 'nao-baixar' }] },
  ]) {
    mensagens.delete(a.chat);
    await mensagem(a, campos);
    assert.match(mensagens.get(a.chat).text, /Não registrei a transferência/);
  }
  await mensagem(b, { text: 'I transferred $120 to my other account' });
  assert.match(mensagens.get(b.chat).text, /did not record the transfer/);
  for (const c of clientes) {
    assert.equal(mensagens.get(c.chat).reply_markup, undefined);
    assert.deepEqual(await pendencias(c), []);
    assert.deepEqual(await lancamentos(c), []);
  }
  await mensagem(a, { text: 'Transferi 120 entre minhas contas?' });
  assert.match(mensagens.get(a.chat).text, /indisponível/);

  const role = await a.db.um('select current_user as papel, rolbypassrls from pg_roles where rolname = current_user');
  assert.deepEqual(role, { papel: 'yf_runtime', rolbypassrls: false });
  await Promise.all(clientes.map((c, i) => mensagem(c, {
    text: ['Gastei 18,50 no Mercado Alfa pix 03/12/2026', 'Mercado Beta 27,40 pix 03/12/2026'][i],
  })));
  const [mensagemA, mensagemB] = clientes.map(c => mensagens.get(c.chat));
  assert.match(mensagemA.text, /^Prévia/);
  assert.match(mensagemB.text, /^Preview/);
  assert.match(mensagemB.text, /R\$27\.40/);
  assert.match(mensagemB.text, /12\/03\/2026/);
  assert.equal(mensagemB.reply_markup.inline_keyboard[0][0].text, 'Review in yFinnance');
  assert.equal(mensagemB.reply_markup.inline_keyboard[1][0].text, 'Confirm transaction');
  assert.deepEqual(enviosDeTexto, []);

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
  assert.deepEqual(await estado(a), { disponivel: false, exigePlus: true, vinculado: true, iaAtiva: true });
  assert.deepEqual(await pedir(a, '/api/assistente/telegram/ia', 'PUT', { ativa: false }),
    { status: 200, corpo: { ativa: false } });
  assert.equal((await estado(a)).iaAtiva, false);
  assert.equal((await pedir(a, '/api/assistente/telegram/ia', 'PUT', { ativa: true })).status, 402);
  await mensagem(a, { text: 'Mercado após troca 42,75 pix 05/12/2026' });
  await tocar(a, previaAntesDaTroca);
  assert.equal((await pendencias(a)).length, pendenciasAntesDaTroca);
  assert.equal((await lancamentos(a)).length, 1);
  assert.equal((await pedir(a, '/api/assistente/telegram/lancamentos')).corpo.total, 1);
  await definirPlano(registro, a.tenant, 'plus');
  assert.equal((await estado(a)).iaAtiva, false);
  await definirPlano(registro, a.tenant, 'basico');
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

  await t.test('Chat livre consulta gastos reais com consentimento e contexto por vínculo', async () => {
    process.env.YF_TELEGRAM_CHAT_IA = '1';
    await iniciar(a, await conviteDe(a));
    const contaDestino = await contaCorrente(a.db, 'Conta sintética de destino');
    const contaUSD = await contaCorrente(a.db, 'Conta sintética em dólar', { moeda: 'USD' });
    const contaCartao = await cartao(a.db, 'Cartão da fatura sintética');
    const mercado = await a.db.um("select categoria_id from categorias where nome = 'Mercado'");
    const valorA = (data, descricao, valor, extra) => lancar(a.db, a.conta.conta_id, data, descricao, valor, extra);
    await valorA('2026-11-30', 'Fora do mês anterior', -8000);
    await valorA('2026-12-01', 'Primeiro dia do mês', -1000);
    await valorA('2026-12-30', 'Gasto na véspera da virada', -475);
    const compraImportada = await valorA('2026-12-31', 'Descrição sintética de Open Finance', -2150, {
      data_caixa: '2027-01-02', categoria_id: Number(mercado.categoria_id),
    });
    await a.db.executar("update transacoes set origem = 'pluggy' where transacao_id = $1", [compraImportada.transacao_id]);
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
    const perguntar = async (c, text, instante = inicioDoDia, chat = chatDe(c)) => {
      mensagens.delete(c.chat);
      await mensagem(c, { text, date: Date.parse(instante) / 1000, chat });
      return mensagens.get(c.chat);
    };
    const tocarConsentimento = (c, painel) => entregar({ callback_query: {
      id: String(sequencia + 1),
      data: painel.reply_markup.inline_keyboard[0][0].callback_data,
      from: { id: c.chat }, message: { message_id: painel.mensagemId, chat: chatDe(c) },
    } });
    const confirmarConsentimento = async c => {
      await mensagem(c, { text: '/start' });
      const painel = mensagens.get(c.chat);
      await tocarConsentimento(c, painel);
      return painel;
    };
    const verificar = (resposta, ...trechos) => {
      for (const trecho of trechos) assert.ok(resposta?.text.includes(trecho), trecho + '\n' + resposta?.text);
      assert.equal(resposta.reply_markup, undefined);
    };
    const pedirAoModelo = async (c, text, plano, instante) => {
      planosSimulados.set(text, plano);
      return perguntar(c, text, instante);
    };
    const mesPassado = periodoDoModelo('mes_relativo', -1);
    const perguntaLivre = 'E aí, cara, quanto de dinheiro eu gastei mês passado?';

    assert.equal((await pedir(a, '/api/assistente/telegram/ia', 'PUT', { ativa: true })).status, 200);
    process.env.YF_TELEGRAM_CHAT_IA = '0';
    verificar(await perguntar(a, 'Opa!', fimDoDia), 'Olá!');
    const mesLocal = await perguntar(a, 'Quanto gastei esse mês?', fimDoDia);
    verificar(mesLocal, 'R$ 61,25', '01/12/2026', '31/12/2026');
    assert.doesNotMatch(mesLocal.text, /competência/i);
    verificar(await perguntar(a, 'Quanto gastei esse mês?', inicioDoDia), 'R$ 90,00', '01/01/2027');
    verificar(await perguntar(a, 'Quanto gastei ontem?'), 'indisponível');
    assert.deepEqual(await Promise.all(clientes.map(gravacoes)), antes);
    assert.equal(enviosDeTexto.length, 0);
    process.env.YF_TELEGRAM_CHAT_IA = '1';
    assert.deepEqual((await estado(a)).conversaIA, { disponivel: true, autorizada: false });
    verificar(await perguntar(a, 'Quanto gastei esse mês?', fimDoDia), 'R$ 61,25');
    assert.equal(enviosDeTexto.length, 0, 'a consulta conhecida fica no yFinnance mesmo quando o modelo está habilitado');
    const aviso = await perguntar(a, perguntaLivre);
    assert.match(aviso?.text, /autorize.*OpenRouter/i);
    assert.equal(enviosDeTexto.length, 0, 'o consentimento para fotos não autoriza o envio de texto');
    await tocarConsentimento(b, aviso);
    await perguntar(b, perguntaLivre);
    assert.equal(enviosDeTexto.length, 0, 'o botão de outro vínculo não autoriza o envio de texto');
    await tocarConsentimento(a, aviso);
    assert.deepEqual((await estado(a)).conversaIA, { disponivel: true, autorizada: true });
    await pedir(a, '/api/assistente/telegram/estado', 'PUT', { ativo: false });
    assert.equal((await estado(b)).assistenteAtivo, true);
    verificar(await perguntar(a, 'Quanto gastei esse mês?', fimDoDia), 'assistente está pausado');
    assert.deepEqual(await Promise.all(clientes.map(gravacoes)), antes);
    assert.deepEqual((await estado(a)).conversaIA, { disponivel: true, autorizada: true });
    assert.equal((await estado(a)).iaAtiva, true);
    await pedir(a, '/api/assistente/telegram/estado', 'PUT', { ativo: true });

    for (const [texto, instante, valor, dia] of [
      ['Me dá a soma das minhas despesas de ontem', fimDoDia, 'R$ 4,75', '30/12/2026'],
      ['Quanto do meu dinheiro saiu ontem', inicioDoDia, 'R$ 21,50', '31/12/2026'],
      ['Ontem, o total que saiu ficou em quanto?', inicioDoDia, 'R$ 21,50', '31/12/2026'],
    ]) {
      verificar(await pedirAoModelo(a, texto, planoDoModelo(), instante), valor, dia);
    }

    for (const texto of [perguntaLivre, 'quanto gastei no mes passado', 'Quanto gastei no mês passado?']) {
      verificar(await pedirAoModelo(a, texto, planoDoModelo({ periodo: mesPassado })),
        'R$ 61,25', '01/12/2026', '31/12/2026');
    }
    const anterior = 'E no mês anterior?';
    const seguir = planoDoModelo({
      ferramenta: null, periodo: periodoDoModelo('mes_anterior'), continuar: true,
    });
    verificar(await pedirAoModelo(a, anterior, seguir), 'R$ 80,00', '01/11/2026', '30/11/2026');
    assert.ok(enviosDeTexto.at(-1).contexto, 'o chat recebe o último recorte validado');
    const painelB = await confirmarConsentimento(b);
    assert.match(painelB.text, /Allow OpenRouter/);
    assert.equal(painelB.reply_markup.inline_keyboard[0][0].text, 'Allow AI chat');
    assert.doesNotMatch((await pedirAoModelo(b, anterior, seguir))?.text, /R\$(?:80\.00|61\.25)/);
    assert.equal(enviosDeTexto.at(-1).contexto, null, 'outro chat começa sem contexto');

    const ranking = await pedirAoModelo(a, 'Quais foram os meus três maiores gastos em dezembro?',
      planoDoModelo({ ferramenta: 'maiores', periodo: mesPassado, limite: 3 }));
    verificar(ranking, 'R$ 21,50', 'R$ 18,50', 'R$ 10,00');
    assert.ok(ranking.text.indexOf('R$ 21,50') < ranking.text.indexOf('R$ 18,50'));
    assert.doesNotMatch(ranking.text, /R\$ 500,00|R\$ 81,25|R\$ 9\.999,99/);
    verificar(await pedirAoModelo(a, 'Quanto gastei ontem com mercado?', planoDoModelo({ categoria: 'Mercado' })),
      'R$ 21,50', '31/12/2026');
    verificar(await pedirAoModelo(a, 'Dezembro pesou mais que novembro?', planoDoModelo({
      ferramenta: 'comparar', periodo: mesPassado, comparacao: periodoDoModelo('mes_relativo', -2),
    })), ABERTURA_DO_MODELO, 'R$ 61,25', 'R$ 80,00');
    verificar(await pedirAoModelo(a, perguntaLivre, planoDoModelo({ periodo: mesPassado }), '2028-03-01T03:00:00Z'),
      'R$ 8,50', '12,75', '29/02/2028');
    verificar(await pedirAoModelo(b, 'How much did I spend yesterday?', planoDoModelo()),
      'Total spending on 12/31/2026', 'R$81.25');

    const textoReentregue = 'No dia de ontem, qual foi a despesa total?';
    planosSimulados.set(textoReentregue, planoDoModelo());
    const reentrega = { update_id: ++sequencia, message: {
      message_id: ++ultimaMensagem, date: Date.parse(inicioDoDia) / 1000,
      chat: chatDe(b), from: { id: b.chat }, text: textoReentregue,
    } };
    const enviarReentrega = () => pedir(null, '/api/telegram/webhook', 'POST', reentrega);
    mensagens.delete(b.chat);
    falharProximoEnvio.add(b.chat);
    assert.equal((await enviarReentrega()).status, 500);
    assert.equal(mensagens.get(b.chat), undefined);
    const interpretacoesAntesDaReentrega = enviosDeTexto.length;
    assert.equal((await enviarReentrega()).status, 200);
    verificar(mensagens.get(b.chat), 'R$81.25');
    assert.equal(enviosDeTexto.length, interpretacoesAntesDaReentrega);
    mensagens.delete(b.chat);
    assert.equal((await enviarReentrega()).status, 200);
    assert.equal(mensagens.get(b.chat), undefined);
    assert.equal(enviosDeTexto.length, interpretacoesAntesDaReentrega);

    const semPeriodo = planoDoModelo({ acao: 'esclarecer', ferramenta: null, periodo: null, motivo: 'periodo' });
    assert.match((await pedirAoModelo(a, 'Quanto saiu da minha conta?', semPeriodo))?.text, /período|data/i);
    assert.doesNotMatch((await pedirAoModelo(a, 'Posso ver os gastos de outra conta yFinnance?',
      planoDoModelo({ tenant: b.tenant })))?.text, /R\$ 81,25|R\$ 21,50|Gasto de outro cliente/);
    const indisponivel = await pedirAoModelo(a, 'Me dá meus 5 maiores gastos',
      () => new Response(null, { status: 429 }));
    assert.match(indisponivel?.text, /indisponível|tente novamente/i);
    assert.equal(indisponivel.reply_markup, undefined);
    const perguntaComValor = 'Como foi meu gasto de 50,00';
    const planoDeLancamento = planoDoModelo({ acao: 'lancamento', ferramenta: null, periodo: null });
    for (const [plano, expectativa] of [
      [() => new Response(null, { status: 429 }), /indisponível/i],
      [planoDeLancamento, /consultar.*registrar/i],
    ]) {
      const resposta = await pedirAoModelo(a, perguntaComValor, plano);
      assert.match(resposta?.text, expectativa);
      assert.equal(resposta.reply_markup, undefined);
      assert.deepEqual(await gravacoes(a), antes[0]);
    }
    assert.ok(enviosDeFormatacao.length > 0);
    assert.doesNotMatch(JSON.stringify([...enviosDeTexto, ...enviosDeFormatacao]),
      /Gasto de outro cliente|Descrição sintética de Open Finance|R\$ 61,25|R\$81\.25|"gasto_centavos"|"valor_centavos"/);
    assert.ok(!JSON.stringify(enviosDeFormatacao).includes(b.tenant));

    const formatacoesAntesDoDowngrade = enviosDeFormatacao.length;
    assert.equal(await pedirAoModelo(b, 'Mostra quanto eu gastei no último dia', async () => {
      await definirPlano(registro, b.tenant, 'basico');
      return respostaDoModelo(planoDoModelo());
    }), undefined);
    assert.equal(enviosDeFormatacao.length, formatacoesAntesDoDowngrade);
    await definirPlano(registro, b.tenant, 'plus');

    const desconhecido = { chat: 202005 };
    const totalDeEnvios = enviosDeTexto.length;
    assert.equal(await perguntar(desconhecido, perguntaLivre), undefined);
    assert.equal(await perguntar(a, perguntaLivre, inicioDoDia, { id: a.chat, type: 'group' }), undefined);
    await a.db.executar('update usuarios set ativo = 0 where email = $1', [a.email]);
    assert.equal(await perguntar(a, perguntaLivre), undefined);
    await a.db.executar('update usuarios set ativo = 1 where email = $1', [a.email]);

    await confirmarConsentimento(a);
    await tocarConsentimento(a, aviso);
    assert.match((await perguntar(a, perguntaLivre))?.text, /autorize.*OpenRouter/i);
    assert.equal(enviosDeTexto.length, totalDeEnvios, 'a reentrega de autorização antiga não desfaz uma revogação');
    await definirPlano(registro, a.tenant, 'basico');
    assert.equal(await perguntar(a, perguntaLivre), undefined);
    assert.equal(enviosDeTexto.length, totalDeEnvios);
    assert.deepEqual(await Promise.all(clientes.map(gravacoes)), antes);

    const textoNovo = 'Jantar 32,18 pix 03/01/2027';
    const previa = await pedirAoModelo(b, textoNovo, planoDeLancamento);
    assert.match(previa?.text, /Preview.*R\$32\.18/s);
    assert.equal((await gravacoes(b)).transacoes, antes[1].transacoes);
    assert.equal(Number((await gravacoes(b)).entradas), Number(antes[1].entradas) + 1);
    await tocar(b, previa);
    assert.equal(Number((await gravacoes(b)).transacoes), Number(antes[1].transacoes) + 1);

    // O chat autorizado deve responder aos dois formatos simples mesmo sem
    // provedor. Uma reentrega ou o comando equivalente reutiliza a prévia.
    await definirPlano(registro, a.tenant, 'plus');
    await confirmarConsentimento(a);
    const enviosAntesDosAtalhos = enviosDeTexto.length;
    verificar(await perguntar(a, 'Fiz um Pix de 90 para minha outra conta'), 'Não registrei a transferência');
    verificar(await perguntar(b, 'Transfer between my accounts 90'), 'did not record the transfer');
    assert.equal(enviosDeTexto.length, enviosAntesDosAtalhos);
    const despesa = '10 reais no posto de gasolina';
    const abastecimento = await perguntar(a, despesa);
    assert.match(abastecimento.text, /^Prévia.*R\$ 10,00.*posto gasolina/is);
    assert.equal(abastecimento.reply_markup.inline_keyboard[0][0].text, 'Revisar no yFinnance');
    verificar(await perguntar(a, 'Qual meu gasto'), 'Qual período');
    verificar(await perguntar(b, 'How much did I spend?'), 'Which period');
    assert.match((await perguntar(a, despesa)).text, /^Prévia já registrada/);
    assert.match((await perguntar(a, '/lancar ' + despesa)).text, /^Prévia já registrada/);
    assert.equal(enviosDeTexto.length, enviosAntesDosAtalhos);
    assert.equal((await gravacoes(a)).transacoes, antes[0].transacoes);
    assert.equal(Number((await gravacoes(a)).entradas), Number(antes[0].entradas) + 1);
    assert.equal((await pendencias(a)).filter(m => Number(m.valor_centavos) === -1000).length, 1);

    const antesDaDuvida = await gravacoes(a);
    planosSimulados.set('[valor omitido] no posto de gasolina?', planoDeLancamento);
    assert.match((await perguntar(a, despesa + '?')).text, /consultar.*registrar/i);
    planosSimulados.set('[valor omitido] no mês passado', planoDeLancamento);
    assert.match((await perguntar(a, '10 reais no mês passado')).text, /consultar.*registrar/i);
    planosSimulados.set('[valor omitido] no mês passado', () => new Response(null, { status: 429 }));
    assert.match((await perguntar(a, '10 reais no mês passado')).text, /indisponível/i);
    assert.equal(enviosDeTexto.length, enviosAntesDosAtalhos + 3);
    assert.deepEqual(await gravacoes(a), antesDaDuvida);

    const painelRevogar = await perguntar(b, '/start');
    assert.equal(painelRevogar.reply_markup.inline_keyboard[0][0].text, 'Disable AI chat');
    process.env.YF_TELEGRAM_CHAT_IA = '0';
    await definirPlano(registro, b.tenant, 'basico');
    await tocarConsentimento(b, painelRevogar);
    await definirPlano(registro, b.tenant, 'plus');
    process.env.YF_TELEGRAM_CHAT_IA = '1';
    await tocarConsentimento(b, painelB);
    const chamadasAntesDaRevogacao = enviosDeTexto.length;
    const reativar = await perguntar(b, 'How much did I spend yesterday?');
    assert.match(reativar.text, /Allow OpenRouter/);
    assert.equal(enviosDeTexto.length, chamadasAntesDaRevogacao);
    assert.match((await perguntar(a, '/lancar TED para fornecedor 73,20')).text, /^Prévia/);
    assert.deepEqual(destinosInesperados, []);
  });
});
