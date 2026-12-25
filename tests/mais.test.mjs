import test from 'node:test';
import assert from 'node:assert/strict';
import { clicar, comDocumento } from './apoio-dom.mjs';

// Instala o handler de teclado real do modal durante a importação dos componentes.
const [mais, casca, primeiroAcesso, { renderAtendimento }, { renderOpenFinance }] = await comDocumento(() => Promise.all([
  import('../src/web/mais.js'),
  import('../src/web/casca.js'),
  import('../src/web/primeiro-acesso.js'),
  import('../src/web/atendimento.js'),
  import('../src/web/open-finance.js'),
]));
const { textoDoAssistente, tenantDaSessao, ORGANIZACAO_PERFIL } = mais;
const { montarCasca, mostrarAssistenteNaLateral } = casca;
const { iniciarPrimeiroAcesso } = primeiroAcesso;


test('os pontos de entrada do assistente oferecem somente o Telegram disponível', () => comDocumento(({ todos }) => {
  for (const assistente of [undefined, null, {}, { whatsapp: { disponivel: true }, instagram: { disponivel: true } },
    { telegram: { disponivel: false } }, { telegram: { disponivel: 'true' } }]) {
    assert.equal(mais.conviteDoTelegram(assistente), null);
    assert.equal(mais.linkDoTelegram(assistente, { texto: 'Abrir' }), null);
  }
  const assistente = { telegram: { disponivel: true } };
  const convite = mais.conviteDoTelegram(assistente);
  assert.match(convite.textContent, /Telegram/);
  assert.ok(todos(convite).some(n => n.attrs.href === '#/telegram'));
  assert.equal(mais.linkDoTelegram(assistente, { texto: 'Abrir' }).attrs.href, '#/telegram');
}));

test('lateral só oferece os canais liberados para a conta e remove convites obsoletos', () => comDocumento(({ lateral, todos }) => {
  montarCasca({ aoNovoLancamento() {} });
  const links = () => todos(lateral).filter(n => n.tagName === 'a').map(n => n.attrs.href);
  assert.deepEqual(links(), []);
  mostrarAssistenteNaLateral({ telegram: { disponivel: true }, whatsapp: { disponivel: true } });
  assert.deepEqual(links(), ['#/telegram']);
  mostrarAssistenteNaLateral({ whatsapp: { exibivel: true, disponivel: true }, instagram: { exibivel: true, disponivel: true } });
  assert.deepEqual(links(), ['#/whatsapp']);
  mostrarAssistenteNaLateral(null);
  assert.deepEqual(links(), []);
}));

test('passo legado whatsapp retoma conclusão neutra e conclui sem rede ou convite indisponível', () => comDocumento(({ area, todos, memoria }) => {
  let concluido = 0;
  const consultaInesperada = () => { throw Error('a conclusão não precisa consultar canal'); };
  assert.equal(iniciarPrimeiroAcesso({ area, estado: { contas: [], info: { banco: { linhas: { transacoes: 0 } } } },
    tenant: 'teste-ui', api: consultaInesperada,
    abrirLancamento() { throw Error('não retoma um gasto'); }, aoConcluir() { concluido++; } }), true);
  assert.match(area.textContent, /Passo 3 de 3/);
  assert.match(area.textContent, /Sua conta está pronta/);
  assert.doesNotMatch(area.textContent, /WhatsApp|Instagram|convite/i);
  const continuar = todos(area).find(n => n.tagName === 'button' && n.textContent === 'Ir para o Início');
  assert.ok(continuar);
  continuar.eventos.click();
  assert.equal(concluido, 1);
  assert.equal(memoria.get('financas.primeiroAcesso.tenant.teste-ui'), 'concluido');
}));

test('o acesso direto ao painel dispensa o guia neste perfil e mantém a escolha ao reabrir', () => comDocumento(({ area, memoria }) => {
  const opcoes = {
    area, estado: { contas: [], info: { banco: { linhas: { transacoes: 0 } } } }, tenant: 'teste-desktop',
  };

  assert.equal(iniciarPrimeiroAcesso({ ...opcoes, abrirDiretoNoPainel: true }), false);
  assert.equal(memoria.get('financas.primeiroAcesso.tenant.teste-desktop'), 'concluido');
  assert.equal(area.childNodes.length, 0);
  assert.equal(iniciarPrimeiroAcesso(opcoes), false);

  assert.equal(iniciarPrimeiroAcesso({ ...opcoes, tenant: 'outra-conta' }), true);
  assert.match(area.textContent, /Onde está o seu dinheiro/);
}));

test('o texto do Telegram distingue falha, desligado, escuta e configuração por webhook', () => {
  assert.match(textoDoAssistente(null), /Não foi possível/);
  assert.match(textoDoAssistente({ ativo: false }), /desligado/);
  assert.match(textoDoAssistente({}), /Não foi possível/);
  assert.match(textoDoAssistente({ ativo: true, configurado: false }), /falta configurar/);
  const webhook = { ativo: true, configurado: true, laco: { rodando: false, motivo: null }, lancadas: 2 };
  assert.match(textoDoAssistente(webhook), /ligado nas configurações.*2 lançamentos/);
  assert.match(textoDoAssistente({ ativo: true, laco: { rodando: true }, lancadas: 2 }), /2 lançamentos/);
});

test('Minha assinatura troca os dois preços juntos e envia somente o ID do plano e ciclo escolhido', () => comDocumento(async ({ todos }) => {
  const localAnterior = globalThis.location;
  const destinos = [];
  globalThis.location = { search: '', assign: url => destinos.push(url) };
  try {
    const chamadas = [];
    const planos = ['basico', 'plus'].flatMap((nivel, i) => [
      { nivel, id: nivel + '-mes', intervalo: 'month', intervalo_total: 1, moeda: 'brl',
        centavos: [1190, 1690][i], mensal_equivalente_centavos: [1190, 1690][i], economia_centavos: 0 },
      { nivel, id: nivel + '-ano', intervalo: 'year', intervalo_total: 1, moeda: 'brl',
        centavos: [11290, 15990][i], mensal_equivalente_centavos: [11290, 15990][i] / 12,
        economia_centavos: [2990, 4290][i] },
    ]);
    const api = async (rota, opcoes) => {
      chamadas.push([rota, opcoes]);
      if (rota === '/api/cobranca/minha-assinatura') return {
        atual: { teste: true, centavos: 990, moeda: 'brl', intervalo: 'month', intervalo_total: 1 },
        oferta: { planos, dias_de_teste: 3 }, pode_aderir: true,
      };
      return { url: 'https://checkout.stripe.com/fixture' };
    };
    const pagina = await mais.renderMinhaAssinatura(api);
    const achar = predicado => todos(pagina).find(predicado);
    const escolher = () => todos(pagina).filter(no => no.tagName === 'button' && no.textContent.startsWith('Escolher '));
    assert.equal(escolher().length, 2);
    assert.match(pagina.textContent, /R\$\s11,90 por mês/);
    assert.match(pagina.textContent, /teste grátis dura 3 dias/);
    assert.match(pagina.textContent, /antes do fim do teste.*assinatura será cancelada/);
    for (const dados of [{ teste: true, dias_de_teste: 3 }, { dias_de_teste: 0 }]) {
      const outra = await mais.renderMinhaAssinatura(async () => ({ oferta: { planos, ...dados }, pode_aderir: true }));
      assert.doesNotMatch(outra.textContent, /assinatura será cancelada/);
      if (dados.teste) assert.match(outra.textContent, /preços de homologação são de teste/);
    }
    assert.match(pagina.textContent, /Modo de teste\. R\$\s9,90 por mês/);
    const telegram = achar(no => no.tagName === 'tr' && no.textContent.includes('Telegram'));
    assert.match(telegram.childNodes[1].textContent, /Indisponível/);
    assert.match(telegram.childNodes[2].textContent, /Incluído/);

    const anual = achar(no => no.tagName === 'input' && no.attrs.value === 'year-1');
    assert.equal(achar(no => no.attrs.id === anual.attrs['aria-describedby']).textContent, 'Maior economia');
    anual.eventos.change();
    assert.equal(escolher().length, 2);
    assert.match(pagina.textContent, /R\$\s112,90 por ano.*Economize R\$\s29,90/);
    assert.match(pagina.textContent, /R\$\s159,90 por ano.*Economize R\$\s42,90/);
    await escolher()[1].eventos.click();
    assert.deepEqual(chamadas.at(-1), ['/api/cobranca/adesao', { metodo: 'POST', corpo: { plano: 'plus-ano' } }]);
    assert.deepEqual(destinos, ['https://checkout.stripe.com/fixture']);

    const semAutorizacao = await mais.renderMinhaAssinatura(async rota => ({ ...await api(rota), pode_aderir: false }));
    assert.doesNotMatch(semAutorizacao.textContent, /assinatura será cancelada/);
    assert.ok(!todos(semAutorizacao).some(no => no.tagName === 'button' && no.textContent.startsWith('Escolher ')));
    const pendente = await mais.renderMinhaAssinatura(async rota => ({
      ...await api(rota), pendente: { estado: 'open', preco: 'plus-ano' },
    }));
    const botoes = todos(pendente).filter(no => no.tagName === 'button').map(no => no.textContent);
    assert.deepEqual(botoes, ['Retomar Checkout', 'Encerrar Checkout', 'Abrir portal de cobrança']);

    planos.push({
      nivel: 'plus', id: 'plus-sem', intervalo: 'month', intervalo_total: 6, moeda: 'brl',
      centavos: 7200, mensal_equivalente_centavos: 1200, economia_centavos: 2940,
    });
    const comSemestralMaisBarato = await mais.renderMinhaAssinatura(api);
    assert.doesNotMatch(comSemestralMaisBarato.textContent, /Maior economia/);
  } finally {
    if (localAnterior === undefined) delete globalThis.location;
    else globalThis.location = localAnterior;
  }
}));

test('Minha assinatura seleciona a oferta USD e envia mercado e Price do ciclo escolhido', () => comDocumento(async ({ todos }) => {
  const localAnterior = globalThis.location;
  globalThis.location = { search: '', assign() {} };
  const chamadas = [];
  try {
    const pagina = await mais.renderMinhaAssinatura(async (rota, opcoes) => {
      chamadas.push([rota, opcoes]);
      if (rota === '/api/cobranca/adesao') return { url: 'https://checkout.stripe.com/fixture' };
      const us = rota.endsWith('?mercado=US');
      const planos = [[us ? 499 : 1190, 'month', 1], [us ? 4499 : 11290, 'year', 1]]
        .map(([centavos, intervalo, intervalo_total]) => ({
          nivel: 'basico', id: (us ? 'us-' : 'br-') + intervalo, moeda: us ? 'usd' : 'brl', centavos, intervalo, intervalo_total,
        }));
      return { pode_aderir: true, oferta: { mercado: us ? 'US' : 'BR', mercados: ['BR', 'US'], planos, dias_de_teste: 3 } };
    });
    const achar = predicado => todos(pagina).find(predicado);
    const seletor = achar(no => no.tagName === 'select');
    assert.equal(seletor.value, 'BR');
    assert.match(pagina.textContent, /R\$\s11,90/);
    seletor.value = 'US';
    await seletor.eventos.change();
    assert.equal(chamadas.at(-1)[0], '/api/cobranca/minha-assinatura?mercado=US');
    assert.match(pagina.textContent, /US\$\s4,99/);
    assert.doesNotMatch(pagina.textContent, /R\$\s11,90/);
    achar(no => no.tagName === 'input' && no.attrs.value === 'year-1').eventos.change();
    assert.match(pagina.textContent, /US\$\s44,99 por ano/);
    await achar(no => no.tagName === 'button' && no.textContent === 'Escolher Básico').eventos.click();
    assert.deepEqual(chamadas.at(-1), ['/api/cobranca/adesao', { metodo: 'POST', corpo: { plano: 'us-year', mercado: 'US' } }]);
  } finally {
    if (localAnterior === undefined) delete globalThis.location;
    else globalThis.location = localAnterior;
  }
}));

test('a exclusão usa o tenant da sessão multi-assinante', () => {
  const sessao = (dados) => `cabecalho.${Buffer.from(JSON.stringify(dados)).toString('base64url')}.assinatura`;
  assert.equal(tenantDaSessao(sessao({ ten: 't-galeria' })), 't-galeria');
  for (const token of [null, 'ilegível', 'a.b.c', sessao({}), sessao({ ten: 'in.valido' })]) {
    assert.equal(tenantDaSessao(token), null);
  }
});

test('Perfil oferece WhatsApp só após a liberação explícita e mantém Instagram oculto', () => comDocumento(async ({ todos }) => {
  assert.match(ORGANIZACAO_PERFIL.find(([rota]) => rota === 'telegram')[3], /histórico/);
  const rotas = async (whatsapp) => {
    const perfil = await mais.renderMais(null, async () => ({ whatsapp, instagram: { exibivel: true, disponivel: true } }));
    return todos(perfil).map(n => n.attrs.href);
  };
  for (const whatsapp of [undefined, { disponivel: true }, { exibivel: 'true', disponivel: true }]) {
    assert.ok(!(await rotas(whatsapp)).includes('#/whatsapp'));
  }
  const visiveis = await rotas({ exibivel: true, disponivel: false, exigePlus: true });
  assert.ok(visiveis.includes('#/whatsapp'), 'a conta no Básico ainda pode abrir o histórico');
  assert.ok(!visiveis.includes('#/instagram'));
}));

test('Perfil oferece Sair no cartão da conta mesmo com a assinatura bloqueada', () => comDocumento(async ({ todos }) => {
  for (const bloqueio of [null, { mensagem: 'Assinatura vencida' }]) {
    const perfil = mais.renderMais(bloqueio, null);
    const saidas = todos(perfil).filter(no => no.attrs.href === '#/sair');
    assert.equal(saidas.length, 1);
    assert.ok(saidas[0].classList.contains('perfil-cartao__sair'));
    assert.match(saidas[0].textContent, /Sair/);
  }
}));

test('Perfil mostra Open Finance e prefere importação de arquivo se não há provedor', () => comDocumento(async ({ todos }) => {
  const perfil = mais.renderMais(null, null);
  assert.ok(todos(perfil).some(no => no.attrs.href === '#/open-finance'));
  assert.ok(!todos(perfil).some(no => no.attrs.href === '#/ajustes'));
  let chamadas = 0;
  const tela = renderOpenFinance(() => { chamadas++; }, { disponivel: false });
  assert.equal(chamadas, 0);
  assert.match(tela.textContent, /Conexão indisponível/);
  assert.ok(todos(tela).some(no => no.attrs.href === '#/importar'));
}));

test('atalho direto para WhatsApp indisponível não consulta histórico', () => comDocumento(async () => {
  await assert.rejects(mais.renderWhatsApp(async (rota) => {
    assert.equal(rota, '/api/assistente');
    return { whatsapp: { disponivel: true } };
  }, { aba: 'lancamentos' }), { status: 404 });
}));

test('WhatsApp vincula no Plus e permite revogar no Básico sem perder o acesso ao histórico', () => comDocumento(async ({ todos }) => {
  const url = 'https://wa.me/10000000000?text=convite-sintetico';
  const whatsapp = { exibivel: true, disponivel: true, vinculado: false };
  const api = async (rota, opcoes) => {
    if (rota === '/api/assistente') return { whatsapp };
    if (rota === '/api/assistente/whatsapp/vincular' && opcoes.metodo === 'POST') return { url };
    if (rota === '/api/assistente/whatsapp/vinculo' && opcoes.metodo === 'DELETE') {
      whatsapp.vinculado = false;
      return { vinculado: false };
    }
    throw new Error('Rota inesperada');
  };
  const tela = await mais.renderWhatsApp(api);
  const botao = (pagina, nome) => todos(pagina).find(n => n.tagName === 'button' && n.textContent === nome);
  await botao(tela, 'Gerar link de vínculo').eventos.click();
  const link = todos(tela).find(n => n.attrs.href === url);
  assert.equal(link.textContent, 'Abrir no WhatsApp');
  assert.equal(link.attrs.rel, 'noopener noreferrer');
  assert.equal(link.focado, true);

  whatsapp.vinculado = true;
  await botao(tela, 'Verificar vínculo').eventos.click();
  assert.ok(todos(tela).some(n => n.attrs.href === '#/lancamentos/conferir'));

  whatsapp.disponivel = false;
  whatsapp.exigePlus = true;
  const basico = await mais.renderWhatsApp(api);
  assert.match(basico.textContent, /plano Plus/);
  assert.equal(botao(basico, 'Gerar link de vínculo'), undefined);
  await botao(basico, 'Desvincular chat').eventos.click();
  assert.equal(botao(basico, 'Desvincular chat'), undefined);
  assert.ok(todos(basico).some(n => n.attrs.href === '#/whatsapp/lancamentos'));
}));

test('histórico do WhatsApp no Básico abre o lançamento no mesmo editor do extrato', (t) => comDocumento(async ({ todos }) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lancamento = { transacao_id: 11, descricao: 'Café de teste', data: '2026-12-08', valor_centavos: -500 };
  const abertos = [];
  const tela = await mais.renderWhatsApp(async (rota) => {
    if (rota === '/api/assistente') return { whatsapp: { exibivel: true, exigePlus: true, vinculado: false } };
    if (rota === '/api/assistente/whatsapp/lancamentos') return { total: 1, linhas: [lancamento] };
    throw new Error('Rota inesperada');
  }, { aba: 'lancamentos', abrirLancamento: t => abertos.push(t.transacao_id) });
  const editar = todos(tela).find(n => n.attrs['aria-label'] === 'Editar lançamento Café de teste');
  assert.equal(editar.tagName, 'button');
  editar.eventos.click();
  assert.deepEqual(abertos, [11]);
}));

test('Tela do Telegram oferece vínculo só no Plus e mantém o acesso ao histórico no Básico', () => comDocumento(async ({ todos }) => {
  const carregar = (telegram) => mais.renderTelegram(async (rota) => {
    assert.equal(rota, '/api/assistente');
    return { telegram };
  });
  const basico = await carregar({ disponivel: false, exigePlus: true });
  const plus = await carregar({ disponivel: true, vinculado: false });
  const plusSemBot = await carregar({ disponivel: false });
  const temAcaoDeVinculo = (tela) => todos(tela).some((n) => n.tagName === 'button' && /link de vínculo/i.test(n.textContent));
  assert.match(basico.textContent, /disponível no plano Plus/);
  assert.ok(todos(basico).some((n) => n.attrs.href === '#/telegram/lancamentos'));
  assert.equal(temAcaoDeVinculo(basico), false);
  assert.equal(temAcaoDeVinculo(plus), true);
  assert.equal(temAcaoDeVinculo(plusSemBot), false);
  assert.equal(mais.linkDoTelegram({ telegram: { disponivel: false, exigePlus: true } }), null);
  assert.equal(mais.linkDoTelegram({ telegram: { disponivel: true } }).attrs.href, '#/telegram');
}));

test('Telegram mantém o link e permite verificar novamente após falha transitória', () => comDocumento(async ({ todos }) => {
  let consultas = 0;
  const api = async (rota) => {
    if (rota === '/api/assistente/telegram/vincular') return { url: 'https://t.me/bot_sintetico' };
    assert.equal(rota, '/api/assistente');
    consultas++;
    if (consultas === 2) throw new Error('Falha transitória sintética');
    return { telegram: { disponivel: true, vinculado: consultas === 3 } };
  };
  const tela = await mais.renderTelegram(api);
  const buscarBotao = rotulo => todos(tela).find(no => no.tagName === 'button' && no.textContent === rotulo);
  await clicar(buscarBotao('Gerar link de vínculo'));
  await clicar(buscarBotao('Verificar vínculo'));

  const erro = todos(tela).find(no => no.attrs.role === 'alert');
  assert.match(erro?.textContent ?? '', /não foi possível verificar o vínculo/i);
  assert.ok(todos(tela).some(no => no.attrs.href === 'https://t.me/bot_sintetico'));
  assert.equal(buscarBotao('Verificar vínculo')?.disabled, false);

  await clicar(buscarBotao('Verificar vínculo'));
  assert.match(tela.textContent, /Chat vinculado/);
  assert.doesNotMatch(tela.textContent, /não foi possível verificar o vínculo/i);
}));

test('Telegram pausa e retoma o assistente sem mudar o vínculo, o histórico ou a IA', () => comDocumento(async ({ area, todos }) => {
  const telegram = { disponivel: true, vinculado: true, assistenteAtivo: true, iaDisponivel: true, iaAtiva: true,
    conversaIA: { disponivel: false, autorizada: true } };
  const escritas = [];
  let erroDePausa = true;
  const tela = await mais.renderTelegram(async (rota, opcoes) => {
    if (rota === '/api/assistente') return { telegram: { ...telegram } };
    assert.equal(rota, '/api/assistente/telegram/estado');
    escritas.push(opcoes);
    if (erroDePausa) throw new Error('Falha sintética');
    telegram.assistenteAtivo = opcoes.corpo.ativo;
  });
  area.append(tela);
  const botao = rotulo => todos(tela).find(no => no.tagName === 'button' && no.textContent === rotulo);
  const href = destino => todos(tela).some(no => no.attrs.href === destino);

  await clicar(botao('Pausar assistente'));
  assert.match(tela.textContent, /não foi possível atualizar o estado/i);
  assert.equal(botao('Pausar assistente').disabled, false);
  erroDePausa = false;
  await clicar(botao('Pausar assistente'));
  assert.match(tela.textContent, /Assistente pausado/);
  assert.match(tela.textContent, /A IA de conversa está indisponível/);
  assert.match(tela.textContent, /Quanto gastei esse mês/);
  assert.ok(botao('Desativar IA para fotos'));
  assert.ok(botao('Desvincular chat'));
  assert.ok(href('#/lancamentos/conferir'));
  assert.ok(href('#/telegram/lancamentos'));
  assert.equal(document.activeElement, botao('Retomar assistente'));

  await clicar(botao('Retomar assistente'));
  assert.match(tela.textContent, /Chat vinculado/);
  assert.doesNotMatch(tela.textContent, /não foi possível atualizar o estado/i);
  assert.equal(document.activeElement, botao('Pausar assistente'));
  assert.deepEqual(escritas, [false, false, true].map(ativo => ({ metodo: 'PUT', corpo: { ativo } })));
}));

test('Atendimento permite cancelar o diálogo e encerra uma vez após a confirmação', t => comDocumento(async ({ area, body, todos }) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const operador of [false, true]) {
    const base = operador ? '/api/admin/atendimento' : '/api/atendimento';
    const conversa = { protocolo: 'sintetica', categoria: 'duvida', atualizada_em: '2026-12-08T15:00:00Z' };
    const chamadasDeEncerramento = [];
    const tela = await renderAtendimento(async (rota, opcoes) => {
      if (rota === base) return { conversas: [conversa], proxima_pagina: null };
      if (rota === base + '/sintetica') return { conversa, antes: null, mensagens: [] };
      assert.equal(rota, base + '/sintetica/encerrar');
      chamadasDeEncerramento.push(opcoes.metodo);
      return { ...conversa, encerrada_em: '2026-12-08T16:00:00Z', encerrada_por: operador ? 'equipe' : 'cliente' };
    }, { operador });
    area.replaceChildren(tela);
    await clicar(todos(tela).find(no => no.tagName === 'button' && no.textContent.startsWith('Dúvida')));
    const acao = todos(tela).find(no => no.tagName === 'button' && no.textContent === 'Encerrar atendimento');
    const dialogo = () => todos(body).find(no => no.attrs.role === 'dialog');
    const botaoDoDialogo = (janela, rotulo) => todos(janela).find(no => no.tagName === 'button'
      && (no.textContent === rotulo || no.attrs['aria-label'] === rotulo));
    const saídas = [
      ['Cancelar', janela => clicar(botaoDoDialogo(janela, 'Cancelar'))],
      ['X', janela => clicar(botaoDoDialogo(janela, 'Fechar'))],
      ['Escape', () => document.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }))],
      ['fundo', janela => clicar(janela.parentNode)],
    ];
    for (const [nome, sair] of saídas) {
      const fechamento = clicar(acao);
      assert.ok(dialogo(), 'deve abrir a confirmação');
      await sair(dialogo());
      const resultado = await Promise.race([
        fechamento.then(() => 'resolvido'),
        new Promise(resolve => setImmediate(() => resolve('pendente'))),
      ]);
      assert.equal(resultado, 'resolvido', nome);
      assert.equal(dialogo(), undefined, nome);
      assert.equal(acao.disabled, false, nome);
      assert.equal(acao.hidden, false, nome);
      assert.equal(chamadasDeEncerramento.length, 0, nome);
    }
    const fechamento = clicar(acao);
    await clicar(acao);
    assert.equal(todos(body).filter(no => no.attrs.role === 'dialog').length, 1);
    await clicar(botaoDoDialogo(dialogo(), 'Encerrar atendimento'));
    await fechamento;
    assert.deepEqual(chamadasDeEncerramento, ['POST']);
    assert.equal(acao.hidden, true);
    assert.match(tela.textContent, /Atendimento encerrado/);
  }
}));

test('Telegram mantém somente as ações de revogação e o histórico após downgrade', () => comDocumento(async ({ todos }) => {
  const telegram = { disponivel: false, exigePlus: true, vinculado: true, iaAtiva: true, assistenteAtivo: true };
  const escritas = [];
  const tela = await mais.renderTelegram(async (rota, opcoes) => {
    if (rota === '/api/assistente') return { telegram: { ...telegram } };
    escritas.push([rota, opcoes]);
    if (rota === '/api/assistente/telegram/ia') telegram.iaAtiva = false;
    if (rota === '/api/assistente/telegram/vinculo') telegram.vinculado = false;
    return {};
  });
  const temHistorico = () => todos(tela).some(no => no.attrs.href === '#/telegram/lancamentos');
  const botoes = () => todos(tela).filter(no => no.tagName === 'button');
  const acionar = rotulo => clicar(botoes().find(no => no.textContent === rotulo));
  const rotulos = () => botoes().map(no => no.textContent);

  assert.deepEqual(rotulos(), ['Desvincular chat', 'Desativar IA para fotos']);
  assert.ok(temHistorico());
  assert.ok(!todos(tela).some(no => no.attrs.href === '#/lancamentos/conferir'));

  await acionar('Desativar IA para fotos');
  assert.deepEqual(rotulos(), ['Desvincular chat']);
  await acionar('Desvincular chat');
  assert.deepEqual(rotulos(), []);
  assert.ok(temHistorico());
  assert.deepEqual(escritas, [
    ['/api/assistente/telegram/ia', { metodo: 'PUT', corpo: { ativa: false } }],
    ['/api/assistente/telegram/vinculo', { metodo: 'DELETE' }],
  ]);
}));

test('Minha assinatura indica o preço vigente e abre a confirmação da troca para o ciclo selecionado', () => comDocumento(async ({ todos }) => {
  const anterior = globalThis.location;
  const destinos = [];
  globalThis.location = { search: '', assign: url => destinos.push(url) };
  try {
    const chamadas = [];
    const planos = ['basico', 'plus'].flatMap((nivel, i) => [
      { nivel, id: nivel + '-mes', intervalo: 'month', intervalo_total: 1, moeda: 'brl', centavos: [1190, 1690][i] },
      { nivel, id: nivel + '-ano', intervalo: 'year', intervalo_total: 1, moeda: 'brl', centavos: [11290, 15990][i] },
    ]);
    const pagina = await mais.renderMinhaAssinatura(async (rota, opcoes) => {
      chamadas.push([rota, opcoes]);
      if (rota !== '/api/cobranca/minha-assinatura') return { url: 'https://billing.stripe.com/p/session/fixture' };
      return { atual: { plano: 'basico', moeda: 'brl', centavos: 1190, intervalo: 'month', intervalo_total: 1 },
        oferta: { planos, dias_de_teste: 3 }, pode_aderir: false,
        troca: { preco_atual: 'basico-mes', precos: ['basico-ano', 'plus-ano'] } };
    });
    assert.doesNotMatch(pagina.textContent, /assinatura será cancelada/);
    const achar = predicado => todos(pagina).find(predicado);
    assert.equal(achar(no => no.tagName === 'button' && no.textContent === 'Seu plano atual').disabled, true);
    assert.equal(achar(no => no.tagName === 'button' && no.textContent === 'Trocar para Plus').disabled, true);
    achar(no => no.tagName === 'input' && no.attrs.value === 'year-1').eventos.change();
    const plus = achar(no => no.tagName === 'button' && no.textContent === 'Trocar para Plus');
    assert.equal(plus.disabled, false);
    assert.match(plus.attrs['aria-label'], /anual/i);
    await plus.eventos.click();
    assert.deepEqual(chamadas.at(-1), ['/api/cobranca/trocar-plano', { metodo: 'POST', corpo: { plano: 'plus-ano' } }]);
    assert.deepEqual(destinos, ['https://billing.stripe.com/p/session/fixture']);
  } finally {
    if (anterior === undefined) delete globalThis.location;
    else globalThis.location = anterior;
  }
}));
