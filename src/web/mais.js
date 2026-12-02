import { el, icone } from './componentes.js';
import { botaoAcao, cartao } from './pecas.js';
import { TEMAS } from './tema.js';

export const CONVITE_WHATSAPP = 'Em breve: anote seus gastos pelo WhatsApp';
export const ROTA_WHATSAPP = '#/whatsapp';

export function textoDoAssistente(assistente) {
  if (!assistente) return 'Não foi possível consultar o assistente do Telegram.';
  if (!assistente.ativo) return 'O assistente do Telegram está desligado.';
  if (!assistente.laco?.rodando) return 'O assistente do Telegram está ligado nas configurações, sem escuta ativa.';
  const n = Number(assistente.lancadas) || 0;
  return `O assistente do Telegram está ligado. Já anotou ${n} ${n === 1 ? 'lançamento' : 'lançamentos'} por mensagem.`;
}

const organizacao = [
  ['contas', 'contas', 'Contas e cartões', 'Veja saldos e organize seus cartões.'],
  ['categorias', 'categorias', 'Categorias', 'Organize seus gastos e entradas.'],
  ['whatsapp', 'entrada', 'Conectar o WhatsApp', 'Veja o estado do assistente.'],
];

const preferencias = [
  ['aparencia', 'paleta', 'Aparência', 'Escolha como você quer ver o app.'],
];

function listaDeEntradas(itens) {
  return el('ul', { class: 'cartao mais-lista' }, itens.map(([rota, simbolo, titulo, detalhe]) =>
    el('li', {}, [el('a', { class: 'mais-entrada', href: `#/${rota}` }, [
      el('span', { class: 'mais-entrada__icone' }, [icone(simbolo, { tamanho: 22 })]),
      el('span', { class: 'mais-entrada__texto' }, [
        el('strong', { texto: titulo }),
        el('span', { class: 'texto-suave', texto: detalhe }),
      ]),
      icone('seta_direita', { tamanho: 18 }),
    ])])));
}

export function renderMais() {
  return paginaMais('Mais', [
    el('nav', { class: 'mais-grade', 'aria-label': 'Configurações de Mais' }, [
      listaDeEntradas(organizacao), listaDeEntradas(preferencias),
    ]),
    el('a', { class: 'mais-link', href: '#/ajustes', texto: 'Ajustes avançados' }),
  ], 'Gerencie suas contas, sua assinatura e suas preferências.');
}

export function paginaMais(titulo, conteudo, subtitulo = null) {
  return el('div', { class: 'mais-tela' }, [
    el('header', { class: 'mais-cabecalho' }, [
      el('h1', { texto: titulo }),
      subtitulo ? el('p', { class: 'texto-suave', texto: subtitulo }) : null,
    ]),
    ...[].concat(conteudo),
  ]);
}

export async function renderWhatsApp(lerAssistente) {
  const estado = el('p', { role: 'status' });
  const tentar = botaoAcao('Tentar de novo', carregar, { secundario: true });
  async function carregar() {
    estado.textContent = 'Consultando o assistente do Telegram…';
    const assistente = await lerAssistente().catch(() => null);
    estado.textContent = textoDoAssistente(assistente);
    if (assistente && document.activeElement === tentar) estado.focus();
    tentar.hidden = Boolean(assistente);
  }
  estado.tabIndex = -1;
  await carregar();
  return paginaMais('Conectar o WhatsApp', [
    cartao(el('p', { texto: CONVITE_WHATSAPP }), { titulo: 'WhatsApp', classe: 'mais-cartao mais-cartao--convite' }),
    cartao([estado, tentar], { titulo: 'Assistente do Telegram', classe: 'mais-cartao' }),
  ]);
}

const temas = {
  claro: ['Claro', 'Fundo claro o tempo todo.'],
  escuro: ['Escuro', 'Fundo escuro o tempo todo.'],
  sistema: ['Seguir o sistema', 'Use o tema do seu dispositivo.'],
};

export function renderAparencia(atual, aoMudar) {
  return paginaMais('Aparência', cartao(el('fieldset', { class: 'mais-temas' }, [
    el('legend', { texto: 'Tema do app' }),
    ...TEMAS.map((valor) => {
      const [rotulo, detalhe] = temas[valor];
      return el('label', { class: 'mais-tema' }, [
        el('input', { type: 'radio', name: 'tema', value: valor, checked: valor === atual, onchange: () => aoMudar(valor) }),
        el('span', {}, [el('strong', { texto: rotulo }), el('span', { class: 'texto-suave', texto: detalhe })]),
      ]);
    }),
  ]), { classe: 'mais-cartao' }));
}
