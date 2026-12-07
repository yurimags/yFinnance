import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDoAssistente, tenantDaSessao, ORGANIZACAO_PERFIL } from '../src/web/mais.js';
import * as mais from '../src/web/mais.js';
import { montarCasca, mostrarAssistenteNaLateral } from '../src/web/casca.js';
import { iniciarPrimeiroAcesso } from '../src/web/primeiro-acesso.js';

// Árvore DOM mínima para executar os renderizadores reais, sem rede/browser
// instrumentado. Não substitui a prova hospedada do fluxo de cadastro.
function comDocumento(fazer) {
  const anteriores = { document: globalThis.document, localStorage: globalThis.localStorage };
  class No {
    constructor(tag) { this.tagName = tag; this.childNodes = []; this.attrs = {}; this.dataset = {}; this.style = {}; this.eventos = {}; }
    set textContent(texto) { this.texto = String(texto); this.childNodes = []; }
    get textContent() { return (this.texto ?? '') + this.childNodes.map(n => n.textContent).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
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
  try { return fazer({ lateral, area, todos, memoria }); }
  finally {
    for (const [k, v] of Object.entries(anteriores)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  }
}

test('canal ausente, falso ou ilegível não convida WhatsApp; true conserva o convite', () => comDocumento(({ todos }) => {
  for (const assistente of [undefined, null, {}, { ativo: true }, { whatsapp: {} },
    { whatsapp: { disponivel: false } }, { whatsapp: { disponivel: 'true' } }]) {
    assert.equal(mais.conviteDoWhatsApp(assistente), null);
    assert.equal(mais.linkDoWhatsApp(assistente, { texto: 'Abrir' }), null);
  }
  const assistente = { whatsapp: { disponivel: true } };
  const convite = mais.conviteDoWhatsApp(assistente);
  assert.match(convite.textContent, /WhatsApp/);
  assert.ok(todos(convite).some(n => n.attrs.href === '#/whatsapp'));
  assert.equal(mais.linkDoWhatsApp(assistente, { texto: 'Abrir' }).attrs.href, '#/whatsapp');
}));

test('lateral começa sem propaganda e relê capacidade efetiva sem manter convite obsoleto', () => comDocumento(({ lateral, todos }) => {
  montarCasca({ aoNovoLancamento() {} });
  const links = () => todos(lateral).filter(n => n.attrs.href === '#/whatsapp');
  assert.equal(links().length, 0, 'capacidade ainda não consultada não é disponibilidade');
  mostrarAssistenteNaLateral({ whatsapp: { disponivel: true } });
  assert.equal(links().length, 1);
  mostrarAssistenteNaLateral({ whatsapp: { disponivel: false }, ativo: true });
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

test('a exclusão usa o tenant da sessão multi-assinante', () => {
  const sessao = (dados) => `cabecalho.${Buffer.from(JSON.stringify(dados)).toString('base64url')}.assinatura`;
  assert.equal(tenantDaSessao(sessao({ ten: 't-galeria' })), 't-galeria');
  for (const token of [null, 'ilegível', 'a.b.c', sessao({}), sessao({ ten: 'in.valido' })]) {
    assert.equal(tenantDaSessao(token), null);
  }
});

test('Perfil mantém os canais Meta visíveis sem prometer vínculo neste lançamento', () => {
  // Conteúdo público da navegação: o adiamento não pode apagar o canal nem
  // trocar o convite funcional do Telegram pelo aviso dos canais futuros.
  for (const canal of ['whatsapp', 'instagram']) {
    const entrada = ORGANIZACAO_PERFIL.find(([rota]) => rota === canal);
    assert.ok(entrada, `o canal ${canal} sumiu da navegação`);
    assert.match(entrada[3], /Indisponível neste lançamento/);
    assert.doesNotMatch(entrada[3], /Vincule|envie comprovantes/i);
  }
  assert.match(ORGANIZACAO_PERFIL.find(([rota]) => rota === 'telegram')[3], /Vincule um chat/);
});
