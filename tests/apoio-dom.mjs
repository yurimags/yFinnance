export const eventosDoDocumento = new EventTarget();

export const todos = no => no.childNodes.flatMap(filho => [filho, ...todos(filho)]);

export function clicar(no, alvo = no) {
  if (no.disabled) return;
  return no.eventos.click?.({ target: alvo, preventDefault() {} });
}

function corresponde(no, seletor) {
  const negacao = seletor.match(/:not\(([^)]+)\)$/);
  if (negacao) return corresponde(no, seletor.slice(0, negacao.index)) && !corresponde(no, negacao[1]);
  const atributo = seletor.match(/\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
  if (atributo) {
    const valor = no.getAttribute(atributo[1]);
    return corresponde(no, seletor.slice(0, atributo.index)) && valor !== null
      && (atributo[2] === undefined || valor === atributo[2]);
  }
  if (seletor.startsWith('.')) return no.classList.contains(seletor.slice(1));
  if (seletor.startsWith('#')) return no.id === seletor.slice(1);
  return !seletor || no.tagName === seletor;
}

class No {
  constructor(tag) {
    this.tagName = tag;
    this.childNodes = [];
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.eventos = {};
    this.classList = {
      contains: nome => (this.className ?? '').split(/\s+/).includes(nome),
      add: nome => { if (!this.classList.contains(nome)) this.className = [this.className, nome].filter(Boolean).join(' '); },
      remove: nome => { this.className = (this.className ?? '').split(/\s+/).filter(classe => classe !== nome).join(' '); },
      toggle: (nome, valor = !this.classList.contains(nome)) => {
        if (valor) this.classList.add(nome);
        else this.classList.remove(nome);
        return valor;
      },
    };
  }

  set textContent(texto) { this.replaceChildren(); this.texto = String(texto); }
  get textContent() { return (this.texto ?? '') + this.childNodes.map(n => n.textContent).join(''); }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get id() { return this.getAttribute('id'); }
  get isConnected() { return this === document.body || Boolean(this.parentNode?.isConnected); }
  get hidden() { return this.getAttribute('hidden') !== null; }
  set hidden(valor) { this.toggleAttribute('hidden', valor); }
  get disabled() { return this.getAttribute('disabled') !== null; }
  set disabled(valor) { this.toggleAttribute('disabled', valor); }
  get value() {
    if (this.tagName === 'select') return this.valor ?? this.childNodes.find(no => no.selected)?.value ?? this.childNodes[0]?.value ?? '';
    return this.valor ?? this.getAttribute('value') ?? '';
  }
  set value(valor) { this.valor = String(valor); }

  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) {
    if (k.startsWith('data-')) return this.dataset[k.slice(5).replace(/-([a-z])/g, (_, letra) => letra.toUpperCase())] ?? this.attrs[k] ?? null;
    return this.attrs[k] ?? null;
  }
  removeAttribute(k) { delete this.attrs[k]; }
  toggleAttribute(k, valor = this.getAttribute(k) === null) {
    if (valor) this.setAttribute(k, '');
    else this.removeAttribute(k);
    return valor;
  }
  addEventListener(k, v) { this.eventos[k] = v; }
  appendChild(no) { no.remove(); this.childNodes.push(no); no.parentNode = this; return no; }
  insertBefore(no, referencia) {
    if (referencia === null) return this.appendChild(no);
    if (no === referencia) return no;
    if (referencia.parentNode !== this) throw new Error('nó de referência ausente');
    no.remove();
    this.childNodes.splice(this.childNodes.indexOf(referencia), 0, no);
    no.parentNode = this;
    return no;
  }
  append(...nos) { nos.filter(Boolean).forEach(no => this.appendChild(no)); }
  replaceChildren(...nos) {
    for (const no of this.childNodes) no.parentNode = null;
    this.texto = '';
    this.childNodes = [];
    this.append(...nos);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter(no => no !== this);
    this.parentNode = null;
  }
  focus() {
    this.focado = true;
    if (!this.disabled) document.activeElement = this;
  }
  querySelectorAll(seletores) {
    return todos(this).filter(no => seletores.split(',').some(seletor => corresponde(no, seletor.trim())));
  }
  querySelector(seletores) { return this.querySelectorAll(seletores)[0] ?? null; }
  closest(seletor) {
    return corresponde(this, seletor) ? this : this.parentNode?.closest(seletor) ?? null;
  }
  contains(no) { return this === no || todos(this).includes(no); }
}

// Árvore DOM mínima para executar renderizadores reais sem rede nem navegador.
export async function comDocumento(fazer) {
  const anteriores = { document: globalThis.document, localStorage: globalThis.localStorage, Node: globalThis.Node };
  const lateral = new No('aside');
  lateral.setAttribute('id', 'lateral-acoes');
  const area = new No('main');
  area.setAttribute('id', 'conteudo');
  const body = new No('body');
  body.append(lateral, area);
  const memoria = new Map([['financas.primeiroAcesso.tenant.teste-ui', 'whatsapp']]);
  globalThis.document = {
    createElement: tag => new No(tag),
    createElementNS: (_, tag) => new No(tag),
    createTextNode: texto => Object.assign(new No('#text'), { textContent: texto }),
    getElementById: id => body.querySelector('#' + id),
    querySelector: seletor => body.querySelector(seletor),
    querySelectorAll: seletores => body.querySelectorAll(seletores),
    addEventListener: eventosDoDocumento.addEventListener.bind(eventosDoDocumento),
    dispatchEvent: eventosDoDocumento.dispatchEvent.bind(eventosDoDocumento),
    body,
    activeElement: body,
  };
  globalThis.Node = No;
  globalThis.localStorage = { getItem: k => memoria.get(k), setItem: (k, v) => memoria.set(k, v) };
  try { return await fazer({ lateral, area, body, todos, memoria }); }
  finally {
    for (const [k, v] of Object.entries(anteriores)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  }
}
