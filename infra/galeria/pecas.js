import { el } from '/componentes.js';
import * as P from '/pecas.js';
import { aplicar } from '/tema.js';
const categoria = 'Alimentação e compras para toda família!';
const grade = document.getElementById('pecas');
const tema = document.getElementById('tema');
tema.value = new URLSearchParams(location.search).get('tema') === 'escuro' ? 'escuro' : 'claro';
aplicar(tema.value); tema.addEventListener('change', () => aplicar(tema.value));
grade.append(
  P.cartao([P.valorGrande(125000000, { rotulo: 'Você gastou neste mês' }), P.selo('Sobram R$ 652,70 do planejado')], { principal: true }),
  P.cartao([P.pilulas(['dia','semana','mes','ano'].map((valor) => ({ valor, rotulo: ({dia:'Dia',semana:'Semana',mes:'Mês',ano:'Ano'})[valor] })), 'mes', () => {}, { aria: 'Período' }), el('p', { texto: 'Seu dinheiro, no seu tempo.' }), P.selo('Você passou do planejado', { tom: 'alerta' })], { titulo: 'Escolha o período' }),
  P.cartao([P.linhaDeLista({ titulo: categoria, detalhe: 'Pelo app · hoje', valor: -125000000 }), P.linhaDeLista({ titulo: 'Trabalho', detalhe: 'Conta do dia a dia', valor: 500000, entrada: true })], { titulo: 'Entrou e saiu' }),
  P.cartao([P.barraDeGasto({ rotulo: categoria, valor: 125000000, fracao: .75 }), P.barraDeGasto({ rotulo: 'Transporte', valor: 25000, fracao: .3, tom: 1 })], { titulo: 'Para onde foi' }),
  P.cartao(P.barrasDoPeriodo([50,80,20,100,60,40,25].map((centavos,i) => ({ rotulo: ['S','T','Q','Q','S','S','D'][i], centavos: centavos*100, hoje: i===3 })), { aria: 'Gastos da semana' }), { titulo: 'A sua semana' }),
  P.cartao(el('div', { class: 'galeria-acoes' }, [P.botaoAcao('Abrir folha', () => P.folha('Novo lançamento', el('label', {}, ['Descrição', el('input', { 'aria-label':'Descrição' })]), {})), P.botaoAcao('Ação em andamento', () => new Promise((r) => setTimeout(r, 1200)), { secundario: true })]), { titulo: 'Ações e folha' }),
  P.cartao(P.vazio({ titulo: 'Você começa por aqui', texto: 'Lance um gasto para entender para onde seu dinheiro foi.', acao: P.botaoAcao('Lançar um gasto', () => {}) })),
);
