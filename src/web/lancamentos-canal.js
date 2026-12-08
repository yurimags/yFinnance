import { el } from './componentes.js';
import { dataCurta } from './formato.js';
import { cartao, linhaDeLista, vazio } from './pecas.js';

const TAMANHO_PAGINA = 40;
const INTERVALO_ATUALIZACAO = 12_000;

const ROTULOS = { telegram: 'do Telegram', whatsapp: 'do WhatsApp' };

export async function renderLancamentosCanal(api, abrirLancamento, canal) {
  let pagina = 0;
  let versao = 0;
  let dadosAnteriores = '';
  let carregando = false;
  const lista = el('div');
  const aviso = el('p', { class: 'texto-suave', role: 'status' });
  const retry = el('button', { class: 'acao acao--secundaria', type: 'button', hidden: true,
    texto: 'Tentar de novo', onclick: () => carregar(pagina) });
  const anterior = el('button', { class: 'acao acao--secundaria', type: 'button',
    texto: 'Anterior', onclick: () => carregar(pagina - 1) });
  const proxima = el('button', { class: 'acao acao--secundaria', type: 'button',
    texto: 'Próxima', onclick: () => carregar(pagina + 1) });
  const indicador = el('span', { class: 'texto-suave' });
  const paginas = el('nav', { class: 'conferir__acoes', 'aria-label': 'Páginas dos lançamentos', hidden: true },
    [anterior, indicador, proxima]);
  const raiz = cartao([lista, aviso, retry, paginas], { titulo: 'Lançamentos confirmados', classe: 'mais-cartao' });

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
        lista.replaceChildren(dados.linhas.length ? el('ul', { class: 'lancamentos-canal__lista' }, dados.linhas.map((t) => {
          const valor = Number(t.valor_centavos);
          const linha = linhaDeLista({
            titulo: t.descricao, detalhe: [dataCurta(t.data), t.conta_nome, t.categoria_nome].filter(Boolean).join(' · '),
            valor: Math.abs(valor), entrada: valor > 0, aoClicar: () => abrirLancamento(t),
          });
          const acao = t.pagamento_de_fatura_id ? 'Ver pagamento de fatura' : 'Editar lançamento';
          linha.setAttribute('aria-label', `${acao} ${t.descricao}`);
          return el('li', {}, [linha]);
        })) : vazio({ titulo: 'Nenhum lançamento ' + ROTULOS[canal] }));
      }
      paginas.hidden = totalPaginas === 1;
      anterior.disabled = pagina === 0;
      proxima.disabled = pagina + 1 >= totalPaginas;
      indicador.textContent = `${pagina + 1} de ${totalPaginas}`;
      aviso.textContent = '';
      retry.hidden = true;
    } catch {
      if (pedido === versao && !emSegundoPlano) {
        aviso.textContent = 'Não foi possível carregar os lançamentos ' + ROTULOS[canal] + '.';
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
