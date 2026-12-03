import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { abrir } from '../src/core/banco.mjs';
import { criar as criarAssinante } from '../src/core/assinantes.mjs';
import { servidorDeTeste, contaCorrente, bancoMigrado, fecharBanco } from './ajuda.mjs';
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
  assert.equal(await quantidade('transacoes'), 5);
  assert.equal((await entregar(mensagem({ document: { file_id: 'fatura-2' } }))).status, 200);
  assert.equal((await pendentes()).length, 0);
  assert.equal(await quantidade('arquivos_importados'), 2);
  assert.equal(await quantidade('transacoes'), 5);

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
