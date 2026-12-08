import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { configMeta, responderMeta, traduzirWebhook } from '../src/integracoes/meta-mensagens.mjs';
import { DIR_MIGRATIONS, prepararTenant } from '../src/app.mjs';
import { abrir, comEscopoNaTransacao, transacao } from '../src/core/banco.mjs';
import { criar as criarAssinante, definirEstado, definirPlano } from '../src/core/assinantes.mjs';
import { definirIdioma } from '../src/dominio/auth.mjs';
import { bancoMigrado, cartao, contaCorrente, fecharBanco, servidorDeTeste, tempDir } from './ajuda.mjs';
import { casos, imagem, pdfFatura } from '../infra/ensaiar-comprovantes.mjs';

const SEGREDO = 'segredo-inventado-para-assinar-fixtures';
const VERIFICACAO = 'verificacao-sintetica';
const TELEFONE = '5511999990099';
const BSUID = 'BR.whatsappteste';
const WA_CONTA = '888001';
const WABA = '888002';
const IG_CONTA = '888003';
const IG_REMETENTE = '9990000000000000099';

const INSTAGRAM_MIDIA = 'https://synthetic.cdninstagram.com';

test('Meta: vínculo por canal, assinatura no corpo cru, OCR, PDF, reentrega e confirmação', { timeout: 60_000 }, async (t) => {
  const variaveis = {
    YF_META_GRAPH_VERSAO: 'v27.0',
    YF_WHATSAPP_MODO: 'teste',
    YF_WHATSAPP_EXIBIR: '1',
    YF_WHATSAPP_APP_SECRET: SEGREDO,
    YF_WHATSAPP_VERIFY_TOKEN: VERIFICACAO,
    YF_WHATSAPP_ACCESS_TOKEN: 'token-sintetico-wa',
    YF_WHATSAPP_ACCOUNT_ID: WA_CONTA,
    YF_WHATSAPP_WABA_ID: WABA,
    YF_WHATSAPP_PERFIL: '15550009900',
    YF_WHATSAPP_TESTE_DESTINATARIOS: TELEFONE,
    YF_INSTAGRAM_APP_SECRET: SEGREDO,
    YF_INSTAGRAM_VERIFY_TOKEN: VERIFICACAO,
    YF_INSTAGRAM_ACCESS_TOKEN: 'token-sintetico-ig',
    YF_INSTAGRAM_ACCOUNT_ID: IG_CONTA,
    YF_INSTAGRAM_PERFIL: 'contas_teste',
  };
  const anteriores = Object.fromEntries(Object.keys(variaveis).map((chave) => [chave, process.env[chave]]));
  Object.assign(process.env, variaveis);
  t.after(() => {
    for (const [chave, valor] of Object.entries(anteriores)) {
      if (valor === undefined) delete process.env[chave]; else process.env[chave] = valor;
    }
  });

  const app = await servidorDeTeste({ comRegistro: true });
  const outro = await bancoMigrado();
  const url = new URL(process.env.DATABASE_URL);
  url.username = 'yf_runtime';
  const pool = new pg.Pool({ connectionString: process.env.YF_DATABASE_URL_TESTE_EXECUCAO || url.href,
    ssl: { rejectUnauthorized: false }, max: 1 });
  t.after(async () => {
    await pool.end();
    await app.fechar();
    await fecharBanco(outro);
  });

  await criarAssinante(app.ctx.registro, { tenant: app.db.__slug, email: 'meta@example.test', estado: 'ativa' });
  const db = abrir(app.db.schema, { pool });
  const registro = abrir(app.ctx.registro.schema, { pool });
  Object.assign(app.ctx, { db, registro });
  await contaCorrente(db);
  const credito = await cartao(db, 'Cartão Teste');
  await db.executar("update configuracoes set valor = '1' where chave = 'assistente_lancar_direto'");
  await transacao(registro, async (b) => {
    const tarefa = comEscopoNaTransacao(b, db, async (destino) => { // await-ok: testa uma consulta irmã durante a troca.
      assert.equal((await destino.um('select current_schema() as schema')).schema, db.schema);
      await assert.rejects(b.um('select current_schema()'), /fora do escopo/);
      await destino.executar("update configuracoes set valor = '0' where chave = 'assistente_lancar_direto'");
      throw new Error('rollback da etapa sintética');
    });
    await assert.rejects(b.um('select current_schema()'), /fora do escopo/);
    await assert.rejects(tarefa, /rollback da etapa sintética/);
    assert.equal((await b.um('select current_schema() as schema')).schema, registro.schema);
  });
  assert.equal((await db.um("select valor from configuracoes where chave = 'assistente_lancar_direto'")).valor, '1');

  const foto = imagem(casos[0].linhas).toBuffer('image/png');
  const fatura = pdfFatura();
  const respostas = [];
  let falharEnvio = false;
  let pausarMidia = null;
  let antesDoRetornoGraph = null;
  let midias = 0;
  app.ctx.buscarMeta = async (destino, opcoes) => {
    const url = new URL(destino);
    assert.equal(opcoes.redirect, 'error');
    if (url.pathname.endsWith('/messages')) {
      assert.equal(url.host, 'graph.facebook.com');
      const conta = url.pathname.includes('/' + WA_CONTA + '/') ? WA_CONTA : IG_CONTA;
      assert.equal(url.pathname, '/v27.0/' + conta + '/messages');
      assert.equal(opcoes.headers.Authorization, 'Bearer token-sintetico-' + (conta === WA_CONTA ? 'wa' : 'ig'));
      respostas.push(JSON.parse(opcoes.body));
      if (antesDoRetornoGraph) await antesDoRetornoGraph(respostas.at(-1));
      if (falharEnvio) return new Response(null, { status: 503 });
      return Response.json({ messages: [{ id: 'wamid.saida-' + respostas.length }] });
    }
    midias++;
    if (url.host === 'graph.facebook.com') {
      assert.equal(opcoes.headers.Authorization, 'Bearer token-sintetico-wa');
      assert.equal(url.searchParams.get('phone_number_id'), WA_CONTA);
      return Response.json({ url: 'https://lookaside.fbsbx.com/wa/' + url.pathname.split('/').at(-1) });
    }
    if (url.host === 'lookaside.fbsbx.com' && url.pathname === '/wa/221') {
      return new Response(fatura, { headers: { 'content-type': 'application/pdf' } });
    }
    if (url.host === 'lookaside.fbsbx.com' && url.pathname === '/wa/222') {
      return new Response('Farmácia 51,20', { headers: { 'content-type': 'text/plain' } });
    }
    if (url.host === 'lookaside.fbsbx.com' && url.pathname === '/wa/225') {
      await pausarMidia?.();
      return new Response('Recibo sintético 29,05', { headers: { 'content-type': 'text/plain' } });
    }
    if (url.host === 'lookaside.fbsbx.com' && url.pathname === '/wa/224') {
      return new Response(foto, { headers: { 'content-type': 'image/png' } });
    }
    if (url.host === 'lookaside.fbsbx.com' && url.pathname === '/wa/223') {
      return new Response(Buffer.from('d0cf11e0a1b11ae1', 'hex'), { headers: { 'content-type': 'application/msword' } });
    }
    assert.equal(url.host, 'synthetic.cdninstagram.com');
    assert.equal(opcoes.headers.Authorization, undefined);
    if (url.pathname === '/invoice.pdf') return new Response(fatura);
    return new Response(foto, { headers: { 'content-type': 'image/png' } });
  };

  const pedir = (caminho, metodo = 'GET', corpo) => app.pedir('/api/' + caminho, { metodo, corpo });
  async function entrega(canal, evento, { segredo = SEGREDO, assinado, caminho } = {}) {
    const corpoCru = typeof evento === 'string' ? evento : JSON.stringify(evento, null, 2);
    const assinatura = createHmac('sha256', segredo).update(assinado ?? corpoCru).digest('hex');
    return app.pedir(caminho ?? '/api/' + canal + '/webhook', {
      metodo: 'POST', corpoCru, tipo: 'application/json', semAuth: true,
      cabecalhos: { Origin: '', 'X-Hub-Signature-256': 'sha256=' + assinatura },
    });
  }
  let id = 0;
  const instante = () => Math.ceil(Date.now() / 1000);
  const waEvento = (value, { conta = WA_CONTA, waba = WABA } = {}) =>
    ({ object: 'whatsapp_business_account', entry: [{ id: waba, changes: [{ field: 'messages',
      value: { metadata: { phone_number_id: conta }, ...value } }] }] });
  const wa = (dados, { de = TELEFONE, bsuid, ...alvo } = {}) =>
    waEvento({
      messages: [{ id: 'wamid.' + ++id, from: de, from_user_id: bsuid, timestamp: String(instante()), ...dados }],
    }, alvo);
  const ig = (dados, de = IG_REMETENTE) => ({ object: 'instagram', entry: [{ id: IG_CONTA,
    messaging: [{ sender: { id: de }, recipient: { id: IG_CONTA }, timestamp: instante() * 1000,
      message: { mid: 'mid.' + ++id, ...dados } }] }] });
  const waTexto = (body, opcoes) => wa({ type: 'text', text: { body } }, opcoes);
  const waDoc = (id, mime_type) => wa({ type: 'document', document: { id, mime_type } });
  const pendencias = async () => (await pedir('entrada?situacao=pendente')).corpo.mensagens;
  const contagem = async (tabela) => (await db.um('select count(*)::int n from ' + tabela)).n;
  const estado = async (canal) => (await pedir('assistente')).corpo[canal];
  const fotoIg = () => ig({ attachments: [{ type: 'image', payload: { url: INSTAGRAM_MIDIA + '/receipt.png' } }] });

  for (const canal of ['whatsapp', 'instagram']) {
    const webhook = '/api/' + canal + '/webhook';
    const params = '?hub.mode=subscribe&hub.challenge=00125&hub.verify_token=';
    const desafio = await app.pedir(webhook + params + VERIFICACAO, { semAuth: true });
    assert.equal(desafio.status, 200);
    assert.deepEqual(desafio.corpo, { erro: '00125' });
    assert.equal((await app.pedir(webhook + params + VERIFICACAO + '&hub.challenge=4', { semAuth: true })).status, 403);
    assert.equal((await app.pedir(webhook + params + 'errado', { semAuth: true })).status, 403);
    assert.equal((await app.pedir('/api/assistente/' + canal + '/vincular', { metodo: 'POST', semAuth: true })).status, 401);
  }
  assert.equal((await entrega('whatsapp', waTexto('Mercado 18,50'), { segredo: 'errado' })).status, 401);
  assert.equal((await entrega('whatsapp', waTexto('Mercado 18,50'), { assinado: '{}' })).status, 401);
  assert.equal((await entrega('whatsapp', 'inválido')).status, 400);
  assert.equal((await entrega('whatsapp', waTexto('Mercado 18,50'))).status, 200);
  assert.equal(await contagem('entrada_mensagens'), 0);

  assert.deepEqual(await estado('whatsapp'), {
    exibivel: true, disponivel: false, exigePlus: true, vinculado: false,
  });
  assert.equal((await pedir('assistente/whatsapp/vincular', 'POST')).status, 402);
  await definirPlano(registro, app.db.__slug, 'plus');
  const conviteWa = (await pedir('assistente/whatsapp/vincular', 'POST')).corpo;
  assert.equal(new URL(conviteWa.url).searchParams.get('text'), conviteWa.comando);
  const conviteIg = (await pedir('assistente/instagram/vincular', 'POST')).corpo;
  assert.equal(conviteIg.url, 'https://ig.me/m/contas_teste');
  await entrega('whatsapp', waTexto(conviteWa.comando, { conta: '8' }));
  await entrega('whatsapp', waTexto(conviteWa.comando, { waba: '8' }));
  await entrega('whatsapp', waTexto(conviteWa.comando, { de: '5511999991111' }));
  await entrega('whatsapp', waTexto(conviteIg.comando));
  await entrega('instagram', ig({ text: conviteWa.comando, is_echo: true }));
  assert.deepEqual(await estado('whatsapp'), { exibivel: true, disponivel: true, vinculado: false });
  assert.deepEqual(await estado('instagram'), { disponivel: true, vinculado: false });
  assert.equal((await entrega('whatsapp', waTexto(conviteWa.comando))).status, 200);
  assert.equal((await entrega('instagram', ig({ text: conviteIg.comando }))).status, 200);
  assert.equal((await estado('whatsapp')).vinculado, true);
  assert.equal((await estado('instagram')).vinculado, true);
  assert.equal((await pedir('assistente/whatsapp/vincular', 'POST')).status, 409);

  const texto = waTexto('Mercado 18,50 pix 03/12/2026');
  falharEnvio = true;
  assert.equal((await entrega('whatsapp', texto)).status, 503);
  assert.equal(await contagem('entrada_mensagens'), 1);
  falharEnvio = false;
  assert.equal((await entrega('whatsapp', texto)).status, 200);
  const respostasAntes = respostas.length;
  await entrega('whatsapp', texto);
  assert.equal(respostas.length, respostasAntes);
  await entrega('whatsapp', waTexto('Mercado 18,50 pix 03/12/2026'));
  await entrega('instagram', ig({ text: 'Café 9,20 pix 03/12/2026', is_echo: true }));
  const [previaTexto] = await pendencias();
  assert.equal(await contagem('entrada_mensagens'), 1);
  assert.equal(await contagem('transacoes'), 0);
  assert.equal(previaTexto.canal, 'whatsapp');
  assert.equal(Number(previaTexto.valor_centavos), -1850);
  assert.equal((await pedir('entrada/confirmar/' + previaTexto.entrada_id, 'POST', { valor_centavos: -1890 })).status, 200);

  const fotoId = fotoIg();
  falharEnvio = true;
  assert.equal((await entrega('instagram', fotoId)).status, 503);
  const midiasAntes = midias;
  falharEnvio = false;
  assert.equal((await entrega('instagram', fotoId)).status, 200);
  assert.equal(midias, midiasAntes);
  const [previaFoto] = await pendencias();
  assert.equal(previaFoto.canal, 'instagram');
  assert.equal(previaFoto.previa.estabelecimento, 'Padaria Ipê');
  const fotoConfirmada = await pedir('entrada/confirmar/' + previaFoto.entrada_id, 'POST', { descricao: 'Padaria revisada' });
  assert.equal(fotoConfirmada.status, 200, JSON.stringify(fotoConfirmada.corpo));
  await entrega('instagram', fotoIg());
  assert.equal(await contagem('arquivos_importados'), 1);
  const transacoes = (await pedir('transacoes')).corpo;
  assert.equal(transacoes.total, 2);
  assert.equal(transacoes.linhas.find((t) => t.descricao === 'Padaria revisada').canal_entrada, 'instagram');

  const pdf = waDoc('221', 'application/pdf');
  assert.equal((await entrega('whatsapp', pdf)).status, 200);
  const [previaPdf] = await pendencias();
  assert.equal(previaPdf.previa.itens.length, 3);
  const confirmacoes = await Promise.all([1, 2].map(() => pedir('entrada/confirmar/' + previaPdf.entrada_id, 'POST',
    { conta_id: Number(credito.conta_id), itens: previaPdf.previa.itens })));
  assert.deepEqual(confirmacoes.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await contagem('transacoes'), 5);

  assert.equal((await entrega('whatsapp', waDoc('222', 'text/plain'))).status, 200);
  const [previaTxt] = await pendencias();
  assert.equal(Number(previaTxt.valor_centavos), -5120);
  assert.equal((await entrega('whatsapp', waDoc('223', 'application/msword'))).status, 200);
  assert.ok((await pendencias()).some((m) => m.previa?.avisos[0]?.includes('Complete')));
  const midiasAntesDoInvalido = midias;
  await entrega('instagram', ig({ attachments: [{ type: 'image',
    payload: { url: 'https://synthetic.cdninstagram.com.example.test/receipt.png' } }] }));
  assert.equal(midias, midiasAntesDoInvalido);
  assert.match(respostas.at(-1).message.text, /#\/transacoes\/importar$/);

  const papel = await registro.um('select rolbypassrls from pg_roles where rolname = current_user');
  assert.equal(papel.rolbypassrls, false);
  assert.equal((await registro.um("select count(*)::int n from pg_class where oid in"
    + " ('_yf_meta_vinculos'::regclass, 'meta_entregas'::regclass, 'meta_whatsapp_aliases'::regclass) and relrowsecurity and relforcerowsecurity")).n, 3);
  const fisico = await registro.um('select jsonb_agg(v)::text dados from _yf_meta_vinculos v');
  assert.doesNotMatch(fisico.dados, /convite_hash":"[^"]+|usuario_id|expira_em|vinculado_em|5511999990099|9990000000000000099/);
  assert.equal((await abrir(outro.schema, { pool }).um(
    'select count(*)::int n from "' + registro.schema + '"._yf_meta_vinculos')).n, 0);

  assert.equal((await entrega('whatsapp', wa({ type: 'image', image: { id: '224', mime_type: 'image/png' } }))).status, 200);
  assert.ok((await pendencias()).some((m) => m.canal === 'whatsapp' && m.previa?.estabelecimento === 'Padaria Ipê'));
  const arquivoIg = ig({ attachments: [{ type: 'file', payload: { url: INSTAGRAM_MIDIA + '/invoice.pdf' } }] });
  assert.equal((await entrega('instagram', arquivoIg)).status, 200);
  assert.ok((await pendencias()).some((m) => m.canal === 'instagram' && m.previa?.itens?.length === 3));

  await definirEstado(registro, app.db.__slug, 'cancelada');
  assert.equal((await entrega('instagram', ig({ text: 'Conta bloqueada 21,00' }))).status, 200);
  assert.equal(await contagem('entrada_mensagens'), 7);
  await definirEstado(registro, app.db.__slug, 'ativa');

  const allowlist = process.env.YF_WHATSAPP_TESTE_DESTINATARIOS;
  process.env.YF_WHATSAPP_MODO = 'producao';
  delete process.env.YF_WHATSAPP_TESTE_DESTINATARIOS;
  try {
    process.env.YF_WHATSAPP_EXIBIR = '0';
    assert.equal((await estado('whatsapp')).disponivel, false);
    assert.equal((await pedir('assistente/whatsapp/vincular', 'POST')).status, 404);
    await entrega('whatsapp', waTexto('Canal sem liberação 20,50', { bsuid: BSUID }));
    process.env.YF_WHATSAPP_EXIBIR = '1';
    await entrega('whatsapp', waTexto('Telefone legado em modo comercial 20,50'));
    await entrega('whatsapp', waTexto('Promoção indevida em modo comercial 20,50', { bsuid: BSUID }));
    assert.equal(await contagem('entrada_mensagens'), 7);
    assert.equal(Number((await registro.um('select count(*) as n from meta_whatsapp_aliases')).n), 0);
  } finally {
    process.env.YF_WHATSAPP_MODO = 'teste';
    process.env.YF_WHATSAPP_TESTE_DESTINATARIOS = allowlist;
    process.env.YF_WHATSAPP_EXIBIR = '1';
  }

  // No sandbox, a lista de teste permite a promoção quando a Meta fornece os dois IDs.
  const quantidadeOriginal = await contagem('entrada_mensagens');
  await entrega('whatsapp', waTexto('Mercado 18,50 pix 03/12/2026', { bsuid: BSUID }));
  assert.equal(await contagem('entrada_mensagens'), quantidadeOriginal);
  assert.equal(Number((await registro.um('select count(*) as n from meta_whatsapp_aliases')).n), 1);
  await entrega('whatsapp', waTexto('Telefone antigo 32,55'));
  await entrega('whatsapp', waTexto('BSUID conflitante 32,55', { bsuid: 'BR.outroteste' }));
  assert.equal(await contagem('entrada_mensagens'), quantidadeOriginal);

  const titular = await db.um("select usuario_id from usuarios where papel = 'dono' and ativo = 1");
  await definirIdioma(db, titular.usuario_id, 'en-US');
  await entrega('whatsapp', waTexto('Padaria 23,45 pix 03/12/2026', { bsuid: BSUID }));
  const previaWhats = respostas.at(-1);
  assert.match(previaWhats.interactive.body.text, /^Preview\n/);
  assert.match(previaWhats.interactive.body.text, /Padaria/);
  assert.equal(previaWhats.interactive.action.buttons[0].reply.title, 'Confirm');
  const botao = previaWhats.interactive.action.buttons[0].reply.id;
  const correlacao = previaWhats.biz_opaque_callback_data;
  const idDaSaida = 'wamid.saida-' + respostas.length;
  assert.match(botao, /^c1\.[A-Za-z0-9_-]{54}$/);
  const statusDaResposta = (status, acrescimos = {}) => waEvento({
    statuses: [{ id: idDaSaida, status, timestamp: String(instante()),
      biz_opaque_callback_data: correlacao, ...acrescimos }],
  });
  assert.equal((await entrega('whatsapp', statusDaResposta('delivered'))).status, 200);
  assert.equal((await entrega('whatsapp', statusDaResposta('sent'))).status, 200);
  assert.deepEqual(await registro.um(
    'select resposta_status, resposta_codigo from meta_entregas where evento_hash = $1', [correlacao],
  ), { resposta_status: 'delivered', resposta_codigo: null });

  const tocar = (id) => wa({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id } } }, { bsuid: BSUID });
  const quantidadeAntesDoToque = await contagem('transacoes');
  const ultimoCaractere = botao.endsWith('A') ? 'B' : 'A';
  assert.equal((await entrega('whatsapp', tocar(botao.slice(0, -1) + ultimoCaractere))).status, 200);
  assert.equal(await contagem('transacoes'), quantidadeAntesDoToque);
  assert.equal((await entrega('whatsapp', tocar(botao))).status, 200);
  assert.equal((await entrega('whatsapp', tocar(botao))).status, 200);
  assert.equal(await contagem('transacoes'), quantidadeAntesDoToque + 1);
  assert.equal(respostas.at(-1).text.body, 'Transaction confirmed in yFinnance.');
  await definirIdioma(db, titular.usuario_id, 'pt-BR');

  const mensagemComEnvioIncerto = waTexto('Estacionamento 16,80 pix', { bsuid: BSUID });
  antesDoRetornoGraph = async (corpo) => {
    const statusAdiantado = waEvento({
      statuses: [{ id: 'wamid.saida-' + respostas.length, status: 'delivered', timestamp: String(instante()),
        biz_opaque_callback_data: corpo.biz_opaque_callback_data }],
    });
    assert.equal((await entrega('whatsapp', statusAdiantado)).status, 200);
  };
  falharEnvio = true;
  assert.equal((await entrega('whatsapp', mensagemComEnvioIncerto)).status, 503);
  antesDoRetornoGraph = null;
  falharEnvio = false;
  const enviosAntesDaRetentativa = respostas.length;
  assert.equal((await entrega('whatsapp', mensagemComEnvioIncerto)).status, 200);
  assert.equal(respostas.length, enviosAntesDaRetentativa);

  const midiaChegou = Promise.withResolvers();
  const liberarMidia = Promise.withResolvers();
  pausarMidia = () => {
    midiaChegou.resolve();
    return liberarMidia.promise;
  };
  const antesDaMidia = await contagem('entrada_mensagens');
  const [entregue] = await Promise.all([
    entrega('whatsapp', wa({ type: 'document', document: { id: '225', mime_type: 'text/plain' } }, { bsuid: BSUID })),
    (async () => {
      await midiaChegou.promise;
      try {
        await definirPlano(registro, app.db.__slug, 'basico');
      } finally {
        liberarMidia.resolve();
      }
    })(),
  ]);
  assert.equal(entregue.status, 200);
  assert.equal(await contagem('entrada_mensagens'), antesDaMidia);

  assert.deepEqual(await estado('whatsapp'), {
    exibivel: true, disponivel: false, exigePlus: true, vinculado: true,
  });
  const quantasRespostas = respostas.length;
  assert.equal((await entrega('whatsapp', waTexto('Mensagem após downgrade 32,00', { bsuid: BSUID }))).status, 200);
  assert.equal(respostas.length, quantasRespostas);
  assert.equal((await pedir('assistente/whatsapp/vinculo', 'DELETE')).status, 200);
  await entrega('whatsapp', waTexto('Lançamento de chat revogado 10', { bsuid: BSUID }));
  assert.equal((await estado('whatsapp')).vinculado, false);
  assert.equal((await estado('instagram')).vinculado, true);
  assert.equal(await contagem('entrada_mensagens'), antesDaMidia);
  assert.equal((await pedir('assistente/instagram/vinculo', 'DELETE')).status, 200);
  assert.equal((await estado('instagram')).vinculado, false);
});

test('Só a migration aditiva do Instagram pode ficar pendente no deploy com os canais desligados', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const temp = tempDir('yf-meta-migrations-');
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dirMigrations = path.join(temp, 'tenant');
  fs.mkdirSync(dirMigrations);
  for (const nome of fs.readdirSync(DIR_MIGRATIONS).filter((n) => /^00[1-7]-/.test(n))) {
    fs.copyFileSync(path.join(DIR_MIGRATIONS, nome), path.join(dirMigrations, nome));
  }
  const cfg = { aplicarMigrations: false, silencioso: true, dirMigrations };
  const pendentesPermitidas = ['007-canal-instagram.sql'];
  await db.executar('delete from _migrations where numero >= 7');
  await assert.rejects(prepararTenant(db.__slug, cfg), (erro) =>
    erro.problemas.some((p) => p.detalhe === '007-canal-instagram.sql'));
  const preparado = await prepararTenant(db.__slug, { ...cfg, pendentesPermitidas });
  assert.equal(preparado.versaoSchema, 6);
  await assert.rejects(prepararTenant(db.__slug, { ...cfg, dirMigrations: DIR_MIGRATIONS, pendentesPermitidas }), (erro) =>
    erro.problemas.some((p) => p.detalhe === '008-extrato-pdf.sql'));
  await db.executar('delete from _migrations where numero = 6');
  await assert.rejects(prepararTenant(db.__slug, { ...cfg, pendentesPermitidas }), (erro) =>
    erro.problemas.some((p) => p.detalhe === '006-dados-cifrados.sql'));
});

test('WhatsApp responde à forma cadastrada sem autorizar um segundo remetente', async (t) => {
  const remetente = '551198765012';
  const cadastrado = '5511998765012';
  const variaveis = {
    YF_META_GRAPH_VERSAO: 'v25.0',
    YF_WHATSAPP_MODO: 'teste',
    YF_WHATSAPP_EXIBIR: '1',
    YF_WHATSAPP_APP_SECRET: 'app-secret-sintetico',
    YF_WHATSAPP_VERIFY_TOKEN: 'verificador-sintetico',
    YF_WHATSAPP_ACCESS_TOKEN: 'token-sintetico',
    YF_WHATSAPP_ACCOUNT_ID: '555001',
    YF_WHATSAPP_WABA_ID: '555002',
    YF_WHATSAPP_PERFIL: '15550009900',
    YF_WHATSAPP_TESTE_DESTINATARIOS: remetente + ':' + cadastrado,
  };
  const anteriores = Object.fromEntries(Object.keys(variaveis).map(chave => [chave, process.env[chave]]));
  t.after(() => {
    for (const [chave, valor] of Object.entries(anteriores)) {
      if (valor === undefined) delete process.env[chave]; else process.env[chave] = valor;
    }
  });
  Object.assign(process.env, variaveis);

  const config = configMeta('whatsapp');
  assert.ok(config);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const evento = {
    object: 'whatsapp_business_account',
    entry: [{ id: config.waba, changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: config.conta },
      messages: [remetente, cadastrado].map(from => ({
        id: 'wamid.teste.' + from, from, timestamp, type: 'text', text: { body: 'Ensaio sintético' },
      })),
    } }] }],
  };

  const mensagens = traduzirWebhook(config, evento);
  assert.equal(mensagens.length, 1);
  assert.equal(mensagens[0].remetente, remetente);
  let destinatario;
  await responderMeta(config, mensagens[0], 'Recebido', {
    buscar: async (_url, opcoes) => {
      destinatario = JSON.parse(opcoes.body).to;
      return Response.json({ messages: [{ id: 'wamid.saida-simulada' }] });
    },
  });
  assert.equal(destinatario, cadastrado);

  process.env.YF_WHATSAPP_TESTE_DESTINATARIOS = remetente + ':5511998765013';
  assert.equal(configMeta('whatsapp'), null);
});
