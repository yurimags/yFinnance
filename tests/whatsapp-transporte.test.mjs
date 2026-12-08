import assert from 'node:assert/strict';
import test from 'node:test';
import * as meta from '../src/integracoes/meta-mensagens.mjs';

const TELEFONE = '5511998765432';
const TELEFONE_LEGADO = '551198765432';
const BSUID = 'BR.SinteticoYf123';
const OUTRO_BSUID = 'BR.SinteticoOutro234';
const CORRELACAO = 'evento-sintetico-1';

function configurar(t, opcoes = {}) {
  const valores = {
    VERCEL: null,
    VERCEL_ENV: null,
    NETLIFY: null,
    CONTEXT: null,
    YF_AMBIENTE: null,
    YF_META_GRAPH_VERSAO: 'v27.0',
    YF_WHATSAPP_APP_SECRET: 'segredo-sintetico',
    YF_WHATSAPP_VERIFY_TOKEN: 'verificacao-sintetica',
    YF_WHATSAPP_ACCESS_TOKEN: 'token-sintetico',
    YF_WHATSAPP_ACCOUNT_ID: '301',
    YF_WHATSAPP_WABA_ID: '401',
    YF_WHATSAPP_PERFIL: '15555550123',
    YF_WHATSAPP_MODO: 'teste',
    YF_WHATSAPP_EXIBIR: null,
    YF_WHATSAPP_TESTE_DESTINATARIOS: BSUID,
    ...opcoes,
  };
  const anteriores = new Map();
  for (const [nome, valor] of Object.entries(valores)) {
    anteriores.set(nome, process.env[nome]);
    if (valor === null) delete process.env[nome];
    else process.env[nome] = valor;
  }
  t.after(() => {
    for (const [nome, valor] of anteriores) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });
  return meta.configMeta('whatsapp');
}

function webhook({ messages, statuses, waba = '401', conta = '301' }) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: waba,
      changes: [{
        field: 'messages',
        value: { metadata: { phone_number_id: conta }, messages, statuses },
      }],
    }],
  };
}

function mensagem(opcoes = {}) {
  return {
    id: 'wamid.entrada-sintetica',
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: 'text',
    text: { body: 'Comprei café por 20 reais' },
    ...opcoes,
  };
}

test('WhatsApp sem modo declarado fica desativado mesmo com credenciais completas', (t) => {
  assert.equal(configurar(t, {
    YF_WHATSAPP_MODO: null, YF_WHATSAPP_TESTE_DESTINATARIOS: TELEFONE,
  }), null);
});

test('WhatsApp de teste exige allowlist válida e exposição explícita', async (t) => {
  await t.test('liga transporte de teste sem expor atalho por padrão', (sub) => {
    const config = configurar(sub);
    assert.equal(config.modo, 'teste');
    assert.equal(config.exibir, false);
  });
  await t.test('expõe quando configuração declara prova concluída', (sub) => {
    assert.equal(configurar(sub, { YF_WHATSAPP_EXIBIR: '1' }).exibir, true);
  });
  await t.test('recusa identidade BSUID como alias para outro destinatário', (sub) => {
    assert.equal(configurar(sub, { YF_WHATSAPP_TESTE_DESTINATARIOS: BSUID + ':' + TELEFONE }), null);
  });
  await t.test('recusa ausência da allowlist de teste', (sub) => {
    assert.equal(configurar(sub, { YF_WHATSAPP_TESTE_DESTINATARIOS: null }), null);
  });
});

test('produção recusa lista sandbox e aceita remetente sem telefone com WABA e número corretos', async (t) => {
  await t.test('recusa allowlist legada', (sub) => {
    assert.equal(configurar(sub, {
      VERCEL_ENV: 'production', YF_AMBIENTE: 'producao', YF_WHATSAPP_MODO: 'producao',
    }), null);
  });
  await t.test('identifica remetente pelo BSUID e rejeita evento de outro destino', (sub) => {
    const config = configurar(sub, {
      VERCEL_ENV: 'production', YF_AMBIENTE: 'producao',
      YF_WHATSAPP_MODO: 'producao', YF_WHATSAPP_TESTE_DESTINATARIOS: null,
    });
    const messages = [mensagem({ from_user_id: BSUID })];
    const [recebida] = meta.traduzirWebhook(config, webhook({ messages }));
    assert.equal(recebida.remetente, BSUID);
    assert.equal(recebida.telefone, null);
    assert.deepEqual(meta.traduzirWebhook(config, webhook({ messages, waba: '499' })), []);
    assert.deepEqual(meta.traduzirWebhook(config, webhook({ messages, conta: '399' })), []);
  });
});

test('WhatsApp impede cruzar recursos de teste e produção entre ambientes', async (t) => {
  const matriz = [
    ['local aceita teste', {}, true],
    ['local recusa produção', { YF_WHATSAPP_MODO: 'producao' }, false],
    ['preview aceita teste', { VERCEL_ENV: 'preview' }, true],
    ['preview recusa produção mesmo com declaração', {
      VERCEL_ENV: 'preview', YF_AMBIENTE: 'producao', YF_WHATSAPP_MODO: 'producao',
    }, false],
    ['hml publicado no contexto production aceita teste', {
      VERCEL_ENV: 'production', YF_AMBIENTE: 'homologacao',
    }, true],
    ['hml publicado no contexto production recusa ativos live', {
      VERCEL_ENV: 'production', YF_AMBIENTE: 'homologacao', YF_WHATSAPP_MODO: 'producao',
    }, false],
    ['publicação sem classificação explícita recusa ativos live', {
      VERCEL_ENV: 'production', YF_WHATSAPP_MODO: 'producao',
    }, false],
    ['produção recusa recursos de teste', { VERCEL_ENV: 'production', YF_AMBIENTE: 'producao' }, false],
    ['produção Vercel declarada aceita ativos live', {
      VERCEL_ENV: 'production', YF_AMBIENTE: 'producao', YF_WHATSAPP_MODO: 'producao',
    }, true],
    ['Netlify hml recusa ativos live', {
      NETLIFY: 'true', CONTEXT: 'production', YF_AMBIENTE: 'homologacao', YF_WHATSAPP_MODO: 'producao',
    }, false],
  ];
  for (const [nome, ambiente, configurado] of matriz) {
    await t.test(nome, (sub) => {
      const config = configurar(sub, {
        YF_WHATSAPP_TESTE_DESTINATARIOS: ambiente.YF_WHATSAPP_MODO === 'producao' ? null : BSUID,
        ...ambiente,
      });
      assert.equal(Boolean(config), configurado);
    });
  }
});

test('WhatsApp filtra testers no sandbox e preserva telefone legado junto ao BSUID', (t) => {
  const config = configurar(t);
  const recebidas = meta.traduzirWebhook(config, webhook({
    messages: [
      mensagem({ from_user_id: BSUID, from: TELEFONE }),
      mensagem({ from_user_id: OUTRO_BSUID, from: TELEFONE }),
      mensagem({ from_user_id: BSUID, group_id: 'grupo' }),
    ],
  }));
  assert.equal(recebidas.length, 1);
  assert.equal(recebidas[0].remetente, BSUID);
  assert.equal(recebidas[0].telefone, TELEFONE);
});

test('WhatsApp coleta confirmação interativa sem interpretar título como lançamento', (t) => {
  const config = configurar(t);
  const [clique] = meta.traduzirWebhook(config, webhook({
    messages: [mensagem({
      type: 'interactive', from_user_id: BSUID,
      interactive: { type: 'button_reply', button_reply: { id: 'acao-opaca', title: 'Confirmar' } },
    })],
  }));
  assert.equal(clique.botaoId, 'acao-opaca');
  assert.equal(clique.texto, '');
  assert.equal(clique.incompatível, false);
});

test('WhatsApp retorna somente status técnicos de entrega no destino configurado', (t) => {
  const config = configurar(t);
  const statuses = [
    { id: 'wamid.saida', status: 'sent', biz_opaque_callback_data: CORRELACAO },
    { id: 'wamid.saida', status: 'delivered', biz_opaque_callback_data: CORRELACAO },
    { id: 'wamid.saida', status: 'read', biz_opaque_callback_data: CORRELACAO },
    { id: 'wamid.falha', status: 'failed', errors: [{ code: 130497, message: 'detalhes internos' }] },
    { id: 'wamid.outro', status: 'deleted' },
    { id: 'wamid.grupo', status: 'sent', recipient_type: 'group' },
  ];
  assert.deepEqual(meta.traduzirStatusWhatsApp(config, webhook({ statuses })), [
    { id: 'wamid.saida', status: 'sent', codigo: null, correlacao: CORRELACAO },
    { id: 'wamid.saida', status: 'delivered', codigo: null, correlacao: CORRELACAO },
    { id: 'wamid.saida', status: 'read', codigo: null, correlacao: CORRELACAO },
    { id: 'wamid.falha', status: 'failed', codigo: 130497, correlacao: null },
  ]);
  assert.deepEqual(meta.traduzirStatusWhatsApp(config, webhook({ statuses, conta: '399' })), []);
});

test('WhatsApp responde por BSUID com botão e correlação pelo webhook de status', async (t) => {
  const config = configurar(t);
  const [recebida] = meta.traduzirWebhook(config, webhook({
    messages: [mensagem({ from_user_id: BSUID, from: TELEFONE })],
  }));
  const resultado = await meta.responderMeta(config, recebida, {
    texto: 'Confira o lançamento.',
    botao: { id: 'acao-opaca', titulo: 'Confirmar' },
    correlacao: CORRELACAO,
  }, {
    buscar: async (_url, opcoes) => {
      const corpo = JSON.parse(opcoes.body);
      assert.equal(corpo.recipient, BSUID);
      assert.equal(corpo.to, undefined);
      assert.equal(corpo.biz_opaque_callback_data, CORRELACAO);
      assert.equal(corpo.type, 'interactive');
      assert.deepEqual(corpo.interactive, {
        type: 'button', body: { text: 'Confira o lançamento.' },
        action: { buttons: [{ type: 'reply', reply: { id: 'acao-opaca', title: 'Confirmar' } }] },
      });
      return Response.json({ messages: [{ id: 'wamid.saida' }] });
    },
  });
  assert.deepEqual(resultado, { status: 'aceito', id: 'wamid.saida' });
});

test('WhatsApp preserva o alias brasileiro somente no sentido permitido em sandbox', async (t) => {
  const config = configurar(t, {
    YF_WHATSAPP_TESTE_DESTINATARIOS: TELEFONE_LEGADO + ':' + TELEFONE,
  });
  const [recebida] = meta.traduzirWebhook(config, webhook({
    messages: [mensagem({ from: TELEFONE_LEGADO, from_user_id: BSUID }), mensagem({ from: TELEFONE })],
  }));
  assert.equal(recebida.remetente, BSUID);
  const resultado = await meta.responderMeta(config, recebida, 'Revise no app.', {
    buscar: async (_url, opcoes) => {
      assert.equal(JSON.parse(opcoes.body).to, TELEFONE);
      return Response.json({ messages: [{ id: 'wamid.saida' }] });
    },
  });
  assert.equal(resultado.status, 'aceito');
  assert.deepEqual(meta.traduzirWebhook(config, webhook({ messages: [mensagem({ from: TELEFONE })] })), []);
});

test('WhatsApp classifica restrição da Meta como definitiva e preserva retry de falhas transitórias', async (t) => {
  const config = configurar(t);
  const [recebida] = meta.traduzirWebhook(config, webhook({ messages: [mensagem({ from_user_id: BSUID })] }));
  const buscarComErro = (code, status) => async () => Response.json({ error: { code } }, { status });
  const resposta = await meta.responderMeta(config, recebida, 'Revise no app.', { buscar: buscarComErro(130497, 400) });
  assert.deepEqual(resposta, { status: 'failed', id: null, codigo: 130497 });
  for (const [codigo, status] of [[130429, 400], [131016, 500]]) {
    await assert.rejects(meta.responderMeta(config, recebida, 'Revise no app.', {
      buscar: buscarComErro(codigo, status),
    }), { status: 503 });
  }
});

test('WhatsApp descarta resposta livre fora da janela de atendimento', async (t) => {
  const config = configurar(t);
  const [recebida] = meta.traduzirWebhook(config, webhook({
    messages: [mensagem({
      from_user_id: BSUID, timestamp: String(Math.floor(Date.now() / 1000) - 86_500),
    })],
  }));
  const buscar = async () => assert.fail('chamada da Graph fora da janela');
  assert.deepEqual(await meta.responderMeta(config, recebida, 'Revise no app.', { buscar }), {
    status: 'janela_encerrada', id: null,
  });
});


test('WhatsApp renova a URL expirada da mídia uma vez e oferece alternativa quando ela sumiu', async (t) => {
  const config = configurar(t);
  const anexo = { tipo: 'documento', id: '999', mime: 'application/pdf' };
  let consultas = 0;
  const baixar = (encontrado) => async (endereco, opcoes) => {
    const url = new URL(endereco);
    assert.equal(opcoes.headers.Authorization, 'Bearer token-sintetico');
    if (url.hostname === 'graph.facebook.com') {
      assert.equal(url.searchParams.get('phone_number_id'), '301');
      consultas++;
      return Response.json({
        url: 'https://lookaside.fbsbx.com/midia-' + consultas,
        mime_type: 'application/pdf',
      });
    }
    if (url.pathname.endsWith('-1') || !encontrado) return new Response(null, { status: 404 });
    return new Response('%PDF-sintetico', { headers: { 'content-type': 'application/pdf' } });
  };
  const arquivo = await meta.baixarAnexoMeta(config, anexo, { buscar: baixar(true) });
  assert.equal(arquivo.conteudo.toString(), '%PDF-sintetico');
  assert.equal(consultas, 2);

  consultas = 0;
  assert.equal(await meta.baixarAnexoMeta(config, anexo, { buscar: baixar(false) }), null);
  assert.equal(consultas, 2);
});

test('WhatsApp trata mídia removida como indisponível e continua permitindo retry de limite Graph', async (t) => {
  const config = configurar(t);
  const anexo = { tipo: 'documento', id: '999', mime: 'application/pdf' };
  const ausente = async () => Response.json({ error: { code: 100 } }, { status: 400 });
  const limitado = async () => Response.json({ error: { code: 4 } }, { status: 400 });
  assert.equal(await meta.baixarAnexoMeta(config, anexo, { buscar: ausente }), null);
  await assert.rejects(meta.baixarAnexoMeta(config, anexo, { buscar: limitado }), { status: 503 });
});
