/**
 * ia.mjs — leitura de foto de nota/comprovante pela Claude API. OPCIONAL.
 *
 * ⚠️ ESTA É A ÚNICA PARTE DO APP QUE ENVIA DADO SEU PARA FORA. Ela está
 * desligada por padrão em dois níveis, e os dois têm de estar ligados:
 *
 *   1. `assistente_ia = '1'` nas configurações (banco);
 *   2. `ANTHROPIC_API_KEY` no .env.
 *
 * Faltando qualquer um, `disponivel()` devolve false e nada aqui é chamado —
 * o assistente continua funcionando por regras locais, e foto vira pendência
 * com anexo para eu conferir à mão.
 *
 * O que sai daqui: a IMAGEM da nota e o texto da mensagem. O que NÃO sai:
 * saldo, extrato, nomes de conta, histórico, nada do banco. O modelo recebe a
 * foto e devolve o que leu nela — ele não conhece as minhas finanças, e não é
 * ele que escolhe a categoria (isso é `categorizar.mjs`, com o meu histórico,
 * aqui dentro).
 */
import process from 'node:process';
import { ehDataISO } from '../core/datas.mjs';

const MODELO = 'claude-opus-4-5';
const URL = 'https://api.anthropic.com/v1/messages';
const TEMPO_LIMITE_MS = 12_000;

export function chave() {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}

export function disponivel(cfg) {
  return Boolean(cfg?.ia && chave());
}

/**
 * O prompt.
 *
 * Ele pede EXTRAÇÃO, não interpretação: valor total, data, estabelecimento. A
 * categoria fica de fora de propósito — quem categoriza é o meu histórico, e
 * um modelo que nunca viu o meu plano de contas chutaria nomes que não existem
 * nele.
 *
 * "Se não conseguir ler, devolva null" é a instrução mais importante do texto:
 * sem ela o modelo preenche o campo com o número mais plausível da imagem, e
 * um valor plausível e errado é pior que um campo vazio — ele não pede
 * conferência.
 */
const INSTRUCAO = `Você lê comprovantes, notas fiscais e recibos brasileiros.

Extraia APENAS o que estiver legível na imagem e devolva SOMENTE um objeto JSON, sem markdown e sem explicação, com estas chaves:

{
  "valor_total": número em reais com ponto decimal, ou null,
  "data": "AAAA-MM-DD" ou null,
  "estabelecimento": texto curto ou null,
  "forma_pagamento": um de "pix","credito","debito","dinheiro","boleto", ou null,
  "parcelas": inteiro >= 1 ou null,
  "confianca": inteiro de 0 a 100
}

Regras:
- Se um campo não estiver claramente legível, devolva null. NÃO adivinhe.
- "valor_total" é o TOTAL PAGO, não o subtotal, não o troco, não o valor de um item.
- Ignore CNPJ, chave de acesso, número de série e código de autorização.
- "confianca" é o quanto você conseguiu ler, não o quanto o resultado parece razoável.`;

/**
 * Lê uma imagem. Devolve `{ leitura, dados, modelo }` ou `null`.
 *
 * Nunca lança: uma falha de rede, uma chave inválida ou um limite de uso não
 * podem derrubar o recebimento da mensagem. Sem resposta, a mensagem entra na
 * caixa como pendente com o anexo — que é exatamente o que aconteceria se a IA
 * estivesse desligada.
 */
export async function lerImagem(base64, tipoMime, { texto = '' } = {}) {
  const apiKey = chave();
  if (!apiKey) return null;

  const controle = new AbortController();
  const alarme = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  try {
    const resposta = await fetch(URL, {
      method: 'POST',
      signal: controle.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 512,
        system: INSTRUCAO,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: tipoMime, data: base64 } },
            { type: 'text', text: texto ? `Legenda enviada junto: ${texto}` : 'Leia este comprovante.' },
          ],
        }],
      }),
    });

    if (!resposta.ok) return null;
    const corpo = await resposta.json();
    const bruto = corpo?.content?.find((c) => c.type === 'text')?.text ?? '';
    const dados = extrairJson(bruto);
    if (!dados) return null;

    return { leitura: emTexto(dados), dados, previa: previaDosDados(dados), modelo: MODELO };
  } catch {
    return null;
  } finally {
    clearTimeout(alarme);
  }
}

/**
 * Tira o JSON da resposta.
 *
 * O recorte por primeira `{` e última `}` existe porque o modelo às vezes
 * embrulha em ```json apesar da instrução. Falhar nisso significaria descartar
 * uma leitura correta por causa de três crases.
 */
function extrairJson(texto) {
  const inicio = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (inicio < 0 || fim <= inicio) return null;
  try {
    return JSON.parse(texto.slice(inicio, fim + 1));
  } catch {
    return null;
  }
}

/**
 * Valida a extração para a mesma prévia estruturada dos comprovantes locais.
 * Texto livre permanece descrição e nunca é fonte de valor ou comando.
 */
export function previaDosDados(d) {
  const total = typeof d?.valor_total === 'number' && Number.isFinite(d.valor_total) && d.valor_total > 0
    ? Math.round(d.valor_total * 100) : null;
  return {
    tipo: 'recibo',
    valor_centavos: Number.isSafeInteger(total) && total > 0 && total <= 1_000_000_000 ? total : null,
    data: ehDataISO(d?.data) ? d.data : null,
    estabelecimento: typeof d?.estabelecimento === 'string'
      ? d.estabelecimento.replace(/\s+/g, ' ').trim().slice(0, 160) || null : null,
    metodo: ['pix', 'credito', 'debito', 'dinheiro', 'boleto'].includes(d?.forma_pagamento) ? d.forma_pagamento : null,
    parcelas: Number.isInteger(d?.parcelas) && d.parcelas >= 2 && d.parcelas <= 60 ? d.parcelas : 1,
  };
}

export function emTexto(d) {
  const previa = previaDosDados(d);
  const partes = [];
  if (previa.valor_centavos) partes.push(`R$ ${(previa.valor_centavos / 100).toFixed(2).replace('.', ',')}`);
  if (previa.data) {
    partes.push(`${previa.data.slice(8, 10)}/${previa.data.slice(5, 7)}/${previa.data.slice(0, 4)}`);
  }
  if (previa.metodo) partes.push(previa.metodo);
  if (previa.parcelas > 1) partes.push(`${previa.parcelas}x`);
  // Texto de exibição. O domínio usa `previa`, sem reinterpretar este rótulo.
  if (previa.estabelecimento) partes.push(previa.estabelecimento);
  return partes.join(' ').trim();
}
