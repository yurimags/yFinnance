import { nomeCategoria, t } from './idioma.js';
import { el } from './componentes.js';
import { dataCurta, inteiro } from './formato.js';
import { cartao, linhaDeLista, vazio } from './pecas.js';

const TAMANHO_PAGINA = 40;
const INTERVALO_ATUALIZACAO = 12_000;
const NOMES = { telegram: 'Telegram', whatsapp: 'WhatsApp' };

export async function renderLancamentosCanal(api, abrirLancamento, canal) {
  const nome = NOMES[canal];
  let pagina = 0;
  let versao = 0;
  let dadosAnteriores = '';
  let carregando = false;
  const lista = el('div');
  const aviso = el('p', { class: 'texto-suave', role: 'status' });
  const retry = el('button', { class: 'acao acao--secundaria', type: 'button', hidden: true,
    texto: t('Tentar de novo', 'Try again'), onclick: () => carregar(pagina) });
  const anterior = el('button', { class: 'acao acao--secundaria', type: 'button',
    texto: t('Anterior', 'Previous'), onclick: () => carregar(pagina - 1) });
  const proxima = el('button', { class: 'acao acao--secundaria', type: 'button',
    texto: t('Próxima', 'Next'), onclick: () => carregar(pagina + 1) });
  const indicador = el('span', { class: 'texto-suave' });
  const paginas = el('nav', { class: 'conferir__acoes', 'aria-label': t('Páginas dos lançamentos', 'Transaction pages'), hidden: true },
    [anterior, indicador, proxima]);
  const raiz = cartao([lista, aviso, retry, paginas], { titulo: t('Lançamentos confirmados', 'Confirmed transactions'), classe: 'mais-cartao' });

  async function carregar(destino, emSegundoPlano = false) {
    const pedido = ++versao;
    if (!emSegundoPlano) {
      carregando = true;
      lista.setAttribute('aria-busy', 'true');
    }
    try {
      const dados = await api('/api/assistente/' + canal + '/lancamentos', {
        query: { limite: TAMANHO_PAGINA, deslocamento: destino * TAMANHO_PAGINA },
      });
      if (pedido !== versao || (emSegundoPlano && (!raiz.isConnected || document.querySelector('dialog[open]')))) return;
      const totalPaginas = Math.max(1, Math.ceil(dados.total / TAMANHO_PAGINA));
      if (destino >= totalPaginas) return await carregar(totalPaginas - 1, emSegundoPlano);

      pagina = destino;
      const assinatura = JSON.stringify(dados.linhas);
      if (assinatura !== dadosAnteriores) {
        dadosAnteriores = assinatura;
        lista.replaceChildren(dados.linhas.length ? el('ul', { class: 'lancamentos-canal__lista' }, dados.linhas.map((registro) => {
          const valor = Number(registro.valor_centavos);
          const linha = linhaDeLista({
            titulo: registro.descricao, detalhe: [dataCurta(registro.data), registro.conta_nome, nomeCategoria(registro.categoria_id, registro.categoria_nome)].filter(Boolean).join(' · '),
            valor: Math.abs(valor), entrada: valor > 0, aoClicar: () => abrirLancamento(registro),
          });
          linha.setAttribute('aria-label', registro.pagamento_de_fatura_id
            ? t('Ver pagamento de fatura {descricao}', 'View bill payment {descricao}', { descricao: registro.descricao })
            : t('Editar lançamento {descricao}', 'Edit transaction {descricao}', { descricao: registro.descricao }));
          return el('li', {}, [linha]);
        })) : vazio({ titulo: t('Nenhum lançamento do {canal}', 'No transactions from {canal}', { canal: nome }) }));
      }
      paginas.hidden = totalPaginas === 1;
      anterior.disabled = pagina === 0;
      proxima.disabled = pagina + 1 >= totalPaginas;
      indicador.textContent = t('{pagina} de {total}', '{pagina} of {total}', { pagina: inteiro(pagina + 1), total: inteiro(totalPaginas) });
      aviso.textContent = '';
      retry.hidden = true;
    } catch {
      if (pedido === versao && !emSegundoPlano) {
        aviso.textContent = t('Não foi possível carregar os lançamentos do {canal}.', 'Could not load transactions from {canal}.', { canal: nome });
        retry.hidden = false;
      }
    } finally {
      if (!emSegundoPlano && pedido === versao) {
        carregando = false;
        lista.removeAttribute('aria-busy');
      }
    }
  }

  async function consultarNovidades() {
    if (!raiz.isConnected) return;
    if (!document.hidden && !carregando && !document.querySelector('dialog[open]')) await carregar(pagina, true);
    if (raiz.isConnected) setTimeout(consultarNovidades, INTERVALO_ATUALIZACAO);
  }

  await carregar(0);
  setTimeout(consultarNovidades, INTERVALO_ATUALIZACAO);
  return raiz;
}
