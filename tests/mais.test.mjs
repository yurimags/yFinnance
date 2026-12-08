import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDoAssistente, tenantDaSessao, ORGANIZACAO_PERFIL } from '../src/web/mais.js';
import * as mais from '../src/web/mais.js';
import { montarCasca, mostrarAssistenteNaLateral } from '../src/web/casca.js';
import { iniciarPrimeiroAcesso } from '../src/web/primeiro-acesso.js';

// Árvore DOM mínima para executar os renderizadores reais, sem rede/browser
// instrumentado. Não substitui a prova hospedada do fluxo de cadastro.
async function comDocumento(fazer) {
  const anteriores = { document: globalThis.document, localStorage: globalThis.localStorage };
  class No {
    constructor(tag) { this.tagName = tag; this.childNodes = []; this.attrs = {}; this.dataset = {}; this.style = {}; this.eventos = {}; }
    set textContent(texto) { this.texto = String(texto); this.childNodes = []; }
    get textContent() { return (this.texto ?? '') + this.childNodes.map(n => n.textContent).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, v) { this.eventos[k] = v; }
    appendChild(n) { this.childNodes.push(n); n.parentNode = this; return n; }
    append(...nos) { nos.filter(Boolean).forEach(n => this.appendChild(n)); }
    replaceChildren(...nos) { this.texto = ''; this.childNodes = []; this.append(...nos); }
    remove() { this.parentNode.childNodes = this.parentNode.childNodes.filter(n => n !== this); }
    focus() { this.focado = true; }
    querySelector(seletor) { return todos(this).find(n => seletor.startsWith('.') ? n.className?.split(' ').includes(seletor.slice(1)) : n.tagName === seletor) ?? null; }
  }
  const todos = n => n.childNodes.flatMap(c => [c, ...todos(c)]);
  const lateral = new No('aside');
  const area = new No('main');
  const memoria = new Map([['financas.primeiroAcesso.tenant.teste-ui', 'whatsapp']]);
  globalThis.document = {
    createElement: t => new No(t), createElementNS: (_, t) => new No(t),
    createTextNode: t => Object.assign(new No('#text'), { textContent: t }),
    getElementById: id => id === 'lateral-acoes' ? lateral : null,
    querySelector: s => lateral.querySelector(s),
    body: { classList: { add() {}, remove() {} } },
  };
  globalThis.localStorage = { getItem: k => memoria.get(k), setItem: (k, v) => memoria.set(k, v) };
  try { return await fazer({ lateral, area, todos, memoria }); }
  finally {
    for (const [k, v] of Object.entries(anteriores)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  }
}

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

test('lateral começa sem propaganda e relê capacidade efetiva sem manter convite obsoleto', () => comDocumento(({ lateral, todos }) => {
  montarCasca({ aoNovoLancamento() {} });
  const links = () => todos(lateral).filter(n => n.attrs.href === '#/telegram');
  assert.equal(links().length, 0, 'capacidade ainda não consultada não é disponibilidade');
  mostrarAssistenteNaLateral({ telegram: { disponivel: true } });
  assert.equal(links().length, 1);
  mostrarAssistenteNaLateral({ telegram: { disponivel: false }, ativo: true });
  assert.equal(links().length, 0);
  mostrarAssistenteNaLateral(null);
  assert.equal(links().length, 0);
}));

test('passo legado whatsapp retoma conclusão neutra e conclui sem rede ou convite indisponível', () => comDocumento(({ area, todos, memoria }) => {
  let concluido = 0;
  assert.equal(iniciarPrimeiroAcesso({ area, estado: { contas: [], info: { banco: { linhas: { transacoes: 0 } } } },
    tenant: 'teste-ui', api() { throw Error('a conclusão não precisa consultar canal'); },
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
    assert.match(pagina.textContent, /\$4\.99/);
    assert.doesNotMatch(pagina.textContent, /R\$\s11,90/);
    achar(no => no.tagName === 'input' && no.attrs.value === 'year-1').eventos.change();
    assert.match(pagina.textContent, /\$44\.99 por ano/);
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

test('Perfil oferece acesso à tela do Telegram e oculta os canais Meta', () => {
  for (const canal of ['whatsapp', 'instagram']) {
    assert.ok(!ORGANIZACAO_PERFIL.some(([rota]) => rota === canal));
  }
  assert.match(ORGANIZACAO_PERFIL.find(([rota]) => rota === 'telegram')[3], /histórico/);
});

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
