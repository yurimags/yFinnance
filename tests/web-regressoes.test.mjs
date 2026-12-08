
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as proximaRodada } from 'node:timers/promises';
import { clicar, comDocumento, todos } from './apoio-dom.mjs';

const conta = { conta_id: 1, tipo: 'cartao_credito', nome: 'Cartão de teste', dia_fechamento: 10, dia_vencimento: 17 };
const origem = 'http://127.0.0.1';
let telas;
let app;

async function comTelas(responder, testar, { contas = [conta] } = {}) {
  await comDocumento(async () => {
    const anteriores = Object.fromEntries(['fetch', 'location', 'sessionStorage'].map(nome => [nome, globalThis[nome]]));
    Object.assign(globalThis, {
      location: new URL('/?conta=regressao-ui#/faturas', origem),
      sessionStorage: { getItem: () => null },
      async fetch(caminho, opcoes) {
        const url = new URL(caminho, origem);
        const rota = url.pathname.replace('/api/t/regressao-ui/', '/api/');
        if (rota === '/api/auth/estado') return Response.json({ precisa_criar_conta: true });
        return responder(rota, opcoes);
      },
    });
    try {
      document.documentElement = document.createElement('html');
      app ??= await import('../src/web/app.js');
      telas ??= (await import('../src/web/telas.js')).TELAS;
      await proximaRodada();
      app.estado.contas = contas;
      await testar(telas);
    } finally {
      const { fecharModal } = await import('../src/web/componentes.js');
      fecharModal();
      for (const [nome, valor] of Object.entries(anteriores)) {
        if (valor === undefined) delete globalThis[nome];
        else globalThis[nome] = valor;
      }
    }
  });
}

test('Faturas soma vencimentos até hoje sem pagamento registrado no indicador de atraso', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T01:30:00Z') });
  const linha = (id, mes, vencimento, total, pagamento = null, status = 'fechada') => ({
    fatura_id: id, mes_referencia: mes, data_fechamento: mes + '-01', data_vencimento: vencimento,
    total_centavos: total, total_pago_centavos: pagamento ? -total : 0, pagamento_transacao_id: pagamento,
    qtd_lancamentos: total ? 1 : 0, status,
  });
  const faturas = [
    linha(1, '2026-11', '2026-11-17', -5900),
    linha(2, '2026-12', '2026-12-08', -2100, null, 'aberta'),
    linha(3, '2026-10', '2026-10-17', -3000, 10, 'paga'),
    linha(4, '2026-09', '2026-09-17', 0),
    linha(5, '2027-01', '2027-01-17', -9000, null, 'futura_projetada'),
  ];
  const rotas = {
    '/api/faturas': { faturas },
    '/api/faturas/projecao': { conta, projecoes: [] },
    '/api/parcelamentos': { parcelamentos: [] },
    '/api/parcelamentos/nao-agrupados': { grupos: [] },
  };
  await comTelas((rota) => Response.json(rotas[rota]), async (telas) => {
    const tela = await telas.faturas.render([]);
    const indicador = todos(tela).find(no => no.className?.split(' ').includes('kpi')
      && no.textContent.startsWith('Vencido em aberto'));
    assert.match(indicador?.textContent ?? '', /R\$\s80,00/);
    assert.match(indicador?.textContent ?? '', /2 fatura\(s\) vencida\(s\)/);
    assert.match(tela.textContent, /novembro de 2026.*fechada/i);
  });
});

test('Conferir mostra uma pendência antes da resposta do assistente e exibe os canais elegíveis', async () => {
  let responderAssistente;
  const disponibilidade = new Promise(resolve => { responderAssistente = resolve; });
  const pendencia = { entrada_id: 1, canal: 'telegram', texto: 'Compra sintética, R$ 20,00',
    valor_centavos: -2000, descricao: 'Compra sintética', conta_id: 1 };
  await comTelas((rota) => rota === '/api/assistente' ? disponibilidade
    : Response.json({ mensagens: [pendencia] }), async (telas) => {
    let tela;
    const renderizacao = telas.transacoes.render(['conferir']).then(renderizada => { tela = renderizada; });
    try {
      await proximaRodada();
      assert.match(tela?.textContent ?? '', /Compra sintética, R\$\s20,00/);
      assert.ok(!tela.textContent.includes('Configurar Telegram'));
      assert.ok(!tela.textContent.includes('Configurar WhatsApp'));
    } finally {
      responderAssistente(Response.json({ telegram: { disponivel: true }, whatsapp: { exibivel: true, disponivel: true } }));
      await renderizacao;
      await proximaRodada();
    }
    const atalho = todos(tela).find(no => no.textContent === 'Configurar Telegram' && no.tagName === 'a');
    assert.equal(atalho?.getAttribute('href'), '#/telegram');
    const atalhoWhatsApp = todos(tela).find(no => no.textContent === 'Configurar WhatsApp' && no.tagName === 'a');
    assert.equal(atalhoWhatsApp?.getAttribute('href'), '#/whatsapp');
  });
});

test('Conferir recupera a lista sem exibir canais de uma consulta anterior', async () => {
  let responderConsultaAnterior;
  const consultaAnterior = new Promise(resolve => { responderConsultaAnterior = resolve; });
  let tentativasLista = 0;
  let tentativasAssistente = 0;
  await comTelas((rota) => {
    if (rota === '/api/assistente') return ++tentativasAssistente === 1 ? consultaAnterior
      : Response.json({ telegram: { disponivel: false, exigePlus: true } });
    if (++tentativasLista === 1) return Response.json({ erro: 'Indisponibilidade de teste' }, { status: 503 });
    return Response.json({ mensagens: [] });
  }, async (telas) => {
    try {
      const tela = await telas.transacoes.render(['conferir']);
      assert.match(tela.textContent, /Não deu para carregar as mensagens/);
      const repetir = todos(tela).find(no => no.tagName === 'button' && no.textContent === 'Tentar de novo');
      await clicar(repetir);
      assert.match(tela.textContent, /Nada para conferir/);
      responderConsultaAnterior(Response.json({ telegram: { disponivel: true }, whatsapp: { exibivel: true, disponivel: true } }));
      await proximaRodada();
      assert.ok(!tela.textContent.includes('Configurar Telegram'));
      assert.ok(!tela.textContent.includes('Configurar WhatsApp'));
    } finally {
      responderConsultaAnterior(Response.json({ telegram: { disponivel: false } }));
    }
  });
});

const nubankCsv = { arquivo_id: 7, nome: 'nubank.csv', formato_provavel: 'csv_conta', bytes: 80, recebido_em: '2026-12-08T15:00:00Z' };
const nubankCartao = { ...conta, nome: 'Nubank' };
const nubankConta = { conta_id: 2, tipo: 'conta_corrente', nome: 'Nubank' };
const inspecaoNubank = { formato_provavel: 'csv_fatura', tipo_documento: 'fatura' };

async function abrirMapeamento(telas, { lote = false, duranteInspecao } = {}) {
  const origem = await telas.importar.render([]);
  if (lote) {
    for (const marcado of todos(origem).filter(no => no.getAttribute('aria-label')?.startsWith('Marcar '))) {
      marcado.checked = true;
      marcado.eventos.change();
    }
  }
  const rotulo = lote ? 'Importar marcados' : 'Importar';
  const abrir = todos(origem).find(no => no.tagName === 'button' && no.textContent === rotulo);
  const abertura = clicar(abrir);
  await duranteInspecao?.(abrir);
  await abertura;
  const dialogo = document.querySelector('[role="dialog"]');
  assert.ok(dialogo, 'abre o mapeamento do arquivo enviado');
  return dialogo;
}

function respostaDeImportacao(rota, arquivos = [nubankCsv]) {
  if (rota === '/api/importar/arquivos') return Response.json({ arquivos });
  if (rota === '/api/importar/lotes') return Response.json({ lotes: [] });
  if (rota === '/api/importar/inspecionar') return Response.json(inspecaoNubank);
}

const valoresDasOpcoes = seletor => seletor.querySelectorAll('option').map(no => no.value).filter(Boolean);
const alterarFormato = (tela, formato) => {
  const controle = tela.querySelector('[name="formato"]');
  controle.value = formato;
  controle.eventos.change();
};
const botaoPrevia = tela => todos(tela).find(no => no.tagName === 'button' && no.textContent === 'Pré-visualizar');

test('Importar distingue conta e cartão Nubank homônimos e descarta destino incompatível ao trocar formato', async () => {
  const poupanca = { conta_id: 3, tipo: 'poupanca', nome: 'Reserva' };
  const arquivado = { ...nubankCartao, conta_id: 4, arquivada: true };
  await comTelas(rota => respostaDeImportacao(rota), async telas => {
    const tela = await abrirMapeamento(telas);
    assert.equal(tela.querySelector('[name="formato"]').value, 'csv_fatura');
    let destino = tela.querySelector('[name="conta_id"]');
    assert.deepEqual(valoresDasOpcoes(destino), ['1']);
    assert.equal(destino.value, '1');
    assert.match(destino.parentNode.textContent, /Cartão de destino.*Nubank.*cartão de crédito/i);

    alterarFormato(tela, 'csv_conta');
    destino = tela.querySelector('[name="conta_id"]');
    assert.deepEqual(valoresDasOpcoes(destino), ['2', '3']);
    assert.equal(destino.value, '');
    assert.match(destino.parentNode.textContent, /Conta de destino.*Nubank.*conta corrente/i);
    destino.value = '2';
    destino.eventos.change?.();

    alterarFormato(tela, 'ofx');
    destino = tela.querySelector('[name="conta_id"]');
    assert.deepEqual(valoresDasOpcoes(destino), ['1', '2', '3']);
    assert.equal(destino.value, '2');

    alterarFormato(tela, 'pdf_fatura');
    destino = tela.querySelector('[name="conta_id"]');
    assert.deepEqual(valoresDasOpcoes(destino), ['1']);
    assert.equal(destino.value, '1');
    alterarFormato(tela, 'pdf_conta');
    assert.deepEqual(valoresDasOpcoes(tela.querySelector('[name="conta_id"]')), ['2', '3']);
  }, { contas: [nubankCartao, nubankConta, poupanca, arquivado] });
});

test('Importar fatura sem cartão orienta o cadastro e impede prévia com conta homônima', async () => {
  for (const contas of [[nubankConta], []]) {
    await comTelas(rota => respostaDeImportacao(rota), async telas => {
      const tela = await abrirMapeamento(telas);
      const destino = tela.querySelector('[name="conta_id"]');
      assert.deepEqual(valoresDasOpcoes(destino), []);
      assert.equal(botaoPrevia(tela).disabled, true);
      assert.match(tela.textContent, /Cadastre um cartão de crédito.*importar/i);
      const cadastrar = todos(tela).find(no => no.tagName === 'button' && no.textContent === 'Cadastrar cartão');
      await clicar(cadastrar);
      assert.equal(document.querySelector('[role="dialog"]').querySelector('[name="tipo"]').value, 'cartao_credito');
    }, { contas });
  }
});

test('Importar fatura valida o mês no campo, preserva a ausência do mês e não o envia para extrato', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previas = [];
  await comTelas((rota, opcoes) => {
    if (rota !== '/api/importar/previa') return respostaDeImportacao(rota);
    previas.push(JSON.parse(opcoes.body));
    return Response.json({ erro: 'Prévia encerrada no limite da fixture' }, { status: 422 });
  }, async telas => {
    const tela = await abrirMapeamento(telas);
    const mes = tela.querySelector('[name="mes_referencia"]');
    assert.match(mes.parentNode.textContent, /datas das compras/i);
    mes.value = '2026-13';
    await clicar(botaoPrevia(tela));
    assert.equal(previas.length, 0);
    assert.equal(document.activeElement, mes);
    assert.equal(mes.getAttribute('aria-invalid'), 'true');
    assert.match(tela.querySelector('[role="alert"]')?.textContent ?? '', /AAAA-MM/);

    mes.value = '';
    await clicar(botaoPrevia(tela));
    assert.equal(previas.at(-1).mes_referencia, null);
    mes.value = '2026-12';
    await clicar(botaoPrevia(tela));
    assert.equal(previas.at(-1).mes_referencia, '2026-12');

    alterarFormato(tela, 'csv_conta');
    await clicar(botaoPrevia(tela));
    assert.equal(previas.at(-1).conta_id, 2);
    assert.equal(previas.at(-1).mes_referencia, null);

    alterarFormato(tela, 'pdf_fatura');
    assert.match(mes.parentNode.textContent, /deduzir o mês do PDF/i);
  }, { contas: [nubankCartao, nubankConta] });
});

test('Importar marcados mantém todos os IDs e deixa o mês de um lote de faturas por arquivo', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const arquivos = [nubankCsv, { ...nubankCsv, arquivo_id: 8, nome: 'nubank-anterior.csv' }];
  let responderInspecao;
  const inspecao = new Promise(resolve => { responderInspecao = resolve; });
  const previas = [];
  await comTelas((rota, opcoes) => {
    if (rota === '/api/importar/inspecionar') return inspecao;
    if (rota !== '/api/importar/previa') return respostaDeImportacao(rota, arquivos);
    previas.push(JSON.parse(opcoes.body));
    return Response.json({ erro: 'Prévia encerrada no limite da fixture' }, { status: 422 });
  }, async telas => {
    const tela = await abrirMapeamento(telas, {
      lote: true,
      duranteInspecao: async (abrir) => {
        try {
          await proximaRodada();
          assert.equal(abrir.disabled, true);
          assert.equal(document.querySelector('[role="dialog"]'), null);
        } finally {
          responderInspecao(Response.json(inspecaoNubank));
        }
      },
    });
    assert.match(tela.textContent, /Importar 2 arquivos/);
    assert.equal(tela.querySelector('[name="mes_referencia"]'), null);
    await clicar(botaoPrevia(tela));
    assert.deepEqual(previas.at(-1).arquivo_ids, [7, 8]);
    assert.equal(previas.at(-1).conta_id, 1);
    assert.equal(previas.at(-1).mes_referencia, null);
  }, { contas: [nubankCartao, nubankConta] });
});
