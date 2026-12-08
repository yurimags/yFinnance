
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as proximaRodada } from 'node:timers/promises';
import { clicar, comDocumento, todos } from './apoio-dom.mjs';

const conta = { conta_id: 1, tipo: 'cartao_credito', nome: 'Cartão de teste', dia_fechamento: 10, dia_vencimento: 17 };
const origem = 'http://127.0.0.1';
let telas;
let app;

async function comTelas(responder, testar) {
  await comDocumento(async () => {
    const anteriores = Object.fromEntries(['fetch', 'location', 'sessionStorage'].map(nome => [nome, globalThis[nome]]));
    Object.assign(globalThis, {
      location: new URL('/?conta=regressao-ui#/faturas', origem),
      sessionStorage: { getItem: () => null },
      async fetch(caminho) {
        const url = new URL(caminho, origem);
        const rota = url.pathname.replace('/api/t/regressao-ui/', '/api/');
        if (rota === '/api/auth/estado') return Response.json({ precisa_criar_conta: true });
        return responder(rota);
      },
    });
    try {
      document.documentElement = document.createElement('html');
      app ??= await import('../src/web/app.js');
      telas ??= (await import('../src/web/telas.js')).TELAS;
      await proximaRodada();
      app.estado.contas = [conta];
      await testar(telas);
    } finally {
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

test('Conferir mostra uma pendência antes da resposta do assistente e só exibe o atalho quando elegível', async () => {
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
    } finally {
      responderAssistente(Response.json({ telegram: { disponivel: true } }));
      await renderizacao;
      await proximaRodada();
    }
    const atalho = todos(tela).find(no => no.textContent === 'Configurar Telegram' && no.tagName === 'a');
    assert.equal(atalho?.getAttribute('href'), '#/telegram');
  });
});

test('Conferir recupera a lista e mantém o Telegram oculto quando uma consulta anterior responde fora de ordem', async () => {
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
      responderConsultaAnterior(Response.json({ telegram: { disponivel: true } }));
      await proximaRodada();
      assert.ok(!tela.textContent.includes('Configurar Telegram'));
    } finally {
      responderConsultaAnterior(Response.json({ telegram: { disponivel: false } }));
    }
  });
});
