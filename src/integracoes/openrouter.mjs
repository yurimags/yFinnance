const ENDERECO = 'https://openrouter.ai/api/v1/chat/completions';

/** A rota só aceita modelos gratuitos com parâmetros obrigatórios e retenção zero. */
export function modeloOpenRouterDisponivel({ chave, modelo }) {
  return Boolean(chave && modelo?.endsWith(':free'));
}

export async function pedirJsonOpenRouter({ chave, modelo, messages, response_format, maxTokens = 512 }, {
  buscar = globalThis.fetch, limiteMs = 12_000,
} = {}) {
  if (!modeloOpenRouterDisponivel({ chave, modelo })) return { estado: 'indisponivel' };
  try {
    const resposta = await buscar(ENDERECO, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(limiteMs),
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: maxTokens,
        messages,
        response_format,
        provider: { require_parameters: true, data_collection: 'deny', zdr: true },
      }),
    });
    if (!resposta.ok) return { estado: `http_${resposta.status}` };
    const json = await resposta.json();
    if (json.error) return { estado: 'erro_provedor' };
    const conteudo = json.choices?.[0]?.message?.content;
    if (typeof conteudo !== 'string' || conteudo.length > 8192) return { estado: 'saida_invalida' };
    const valor = JSON.parse(conteudo.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    return { estado: 'ok', valor, modelo: json.model, custo: json.usage?.cost };
  } catch (erro) {
    return { estado: erro instanceof SyntaxError ? 'saida_invalida' : 'falha_api' };
  }
}
