const ENDERECO = 'https://openrouter.ai/api/v1/chat/completions';
const MODELO_TOOLCALL = 'scaledown/toolcall:free';

export function modeloAceitaPlanoPorFerramenta(modelo) {
  return modelo === MODELO_TOOLCALL;
}

/** A rota só aceita modelos gratuitos com parâmetros obrigatórios e retenção zero. */
export function modeloOpenRouterDisponivel({ chave, modelo }) {
  return Boolean(chave && modelo?.endsWith(':free'));
}

export async function pedirJsonOpenRouter({ chave, modelo, messages, response_format, maxTokens = 512, planoPorFerramenta = false }, {
  buscar = globalThis.fetch, limiteMs = 12_000,
} = {}) {
  if (!modeloOpenRouterDisponivel({ chave, modelo })) return { estado: 'indisponivel' };
  const esquema = response_format?.json_schema;
  if (planoPorFerramenta && (!modeloAceitaPlanoPorFerramenta(modelo) || !esquema?.name)) {
    return { estado: 'indisponivel' };
  }
  const provider = { require_parameters: true, data_collection: 'deny', zdr: true };
  const ferramenta = esquema?.name;
  const corpo = planoPorFerramenta ? {
    model: modelo, messages,
    tools: [{ type: 'function', function: {
      name: ferramenta, strict: true, parameters: esquema.schema,
    } }],
    tool_choice: { type: 'function', function: { name: ferramenta } },
    provider: { ...provider, only: ['scaledown/us'], allow_fallbacks: false },
  } : { model: modelo, messages, temperature: 0, max_tokens: maxTokens, response_format, provider };
  try {
    const resposta = await buscar(ENDERECO, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(limiteMs),
      body: JSON.stringify(corpo),
    });
    if (!resposta.ok) return { estado: `http_${resposta.status}` };
    const json = await resposta.json();
    if (json.error || (planoPorFerramenta && json.usage?.cost !== 0)) return { estado: 'erro_provedor' };
    const mensagem = json.choices?.[0]?.message;
    const chamadas = mensagem?.tool_calls;
    if (planoPorFerramenta && (chamadas?.length !== 1 || chamadas[0]?.type !== 'function'
        || chamadas[0]?.function?.name !== ferramenta)) return { estado: 'saida_invalida' };
    const conteudo = planoPorFerramenta ? chamadas[0].function.arguments : mensagem?.content;
    if (typeof conteudo !== 'string' || conteudo.length > 8192) return { estado: 'saida_invalida' };
    const valor = JSON.parse(conteudo.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    return { estado: 'ok', valor, modelo: json.model, custo: json.usage?.cost };
  } catch (erro) {
    return { estado: erro instanceof SyntaxError ? 'saida_invalida' : 'falha_api' };
  }
}
