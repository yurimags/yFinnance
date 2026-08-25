/**
 * medir-fumacas.mjs — as SEIS FUMAÇAS do preview, medidas e impressas.
 *
 * Existe para o S.2 da Fase S. Ele não decide nada e não conserta nada: bate na
 * URL que recebe por argumento, escreve o que voltou, e diz se bateu com o
 * esperado.
 *
 * Uso:
 *   node infra/medir-fumacas.mjs https://yfinnance-preview.vercel.app
 *
 * ## ⛔ O QUE ELE NÃO MEDE (armadilha 25)
 *
 * A sétima verificação do S.2 — *"o console do navegador sem erro de CSP"* —
 * **não está aqui, e não pode estar**: `fetch` não executa script e não avalia
 * política de conteúdo nenhuma. Um script inline bloqueado pelo navegador
 * chegaria aqui como um 200 impecável. Aquela parte exige navegador de verdade,
 * e continua sendo um passo à parte.
 *
 * ## ⚠️ Por que o `Host` forjado é um caso com nota, e não um número
 *
 * Medido na Fase R: ele devolveu **404**, e não o 403 da allowlist. A causa não
 * é o app — é a borda do Vercel, que recusa host desconhecido ANTES de invocar
 * a função. A allowlist de `seguranca.mjs` nunca chega a opinar. Ver a decisão
 * escrita no `docs/ANDAMENTO-FASE-S.md`, §3 (S.2): o que se espera aqui é
 * "recusado antes de servir dado", e 404 da borda satisfaz isso.
 */
import process from 'node:process';
import https from 'node:https';

const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!base.startsWith('https://')) {
  console.error('uso: node infra/medir-fumacas.mjs https://<host-do-preview>');
  process.exit(2);
}

const hostDoPreview = new URL(base).host;

/**
 * ⚠️ `redirect: 'manual'` de propósito: um 3xx seguido em silêncio esconderia a
 * resposta que se quer medir atrás da resposta seguinte.
 */
async function bater(caminho, { metodo = 'GET', cabecalhos = {}, corpo = null } = {}) {
  const inicio = Date.now();
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo,
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await r.text();
  return {
    status: r.status,
    ms: Date.now() - inicio,
    tipo: r.headers.get('content-type') ?? '',
    cabecalhos: r.headers,
    corpo: texto.length > 300 ? `${texto.slice(0, 300)}…` : texto,
  };
}

/**
 * ⛔ `fetch` NÃO CONSEGUE forjar `Host`, e descobrir isso custou uma medição
 * falsa.
 *
 * `Host` é *forbidden header name* na especificação de fetch: o undici o
 * descarta em silêncio, sem erro e sem aviso. A primeira versão deste arquivo
 * mediu o `Host` forjado com `fetch`, recebeu **401** e escreveu no relatório
 * que a allowlist tinha deixado passar — quando na verdade o header nunca saiu
 * da máquina, e o que foi medido era uma requisição comum.
 *
 * O cliente de `node:https` não tem essa restrição: ele manda o que se mandar.
 * ⚠️ `servername` é o que mantém o SNI apontando para o host de verdade — sem
 * ele o TLS falharia antes de a requisição existir, e a medição morreria por
 * outro motivo que não o que se quer medir.
 */
function comHostForjado(caminho, hostFalso) {
  const alvo = new URL(`${base}${caminho}`);
  const inicio = Date.now();
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: alvo.host,
        servername: alvo.hostname,
        path: alvo.pathname + alvo.search,
        method: 'GET',
        headers: { Host: hostFalso },
        timeout: 30_000,
      },
      (res) => {
        let corpo = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { corpo += c; });
        res.on('end', () => resolve({
          status: res.statusCode,
          ms: Date.now() - inicio,
          corpo: corpo.length > 200 ? `${corpo.slice(0, 200)}…` : corpo,
        }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', reject);
    req.end();
  });
}

const resultados = [];
function registrar(nome, esperado, obtido, ok, detalhe = '') {
  resultados.push({ nome, esperado, obtido, ok });
  const marca = ok ? 'OK  ' : 'FALHA';
  console.log(`${marca} ${nome}`);
  console.log(`      esperado: ${esperado}`);
  console.log(`      obtido:   ${obtido}`);
  if (detalhe) console.log(`      ${detalhe}`);
  console.log('');
}

// 1 — a interface carrega
{
  const r = await bater('/');
  registrar(
    '1. a interface carrega',
    '200 text/html',
    `${r.status} ${r.tipo} (${r.ms}ms)`,
    r.status === 200 && r.tipo.includes('text/html'),
  );
}

// 2 — rota de dados sem token
{
  const r = await bater('/api/contas');
  registrar(
    '2. rota de dados SEM token',
    '401',
    `${r.status} (${r.ms}ms) ${r.corpo}`,
    r.status === 401,
  );
}

// 3 — Host forjado. Ver a nota do cabeçalho: recusar é o requisito; QUEM recusa
//     (borda ou allowlist) é o que a nota explica.
{
  const r = await comHostForjado('/api/contas', 'invasor.exemplo.test');
  registrar(
    '3. `Host` forjado',
    'recusado sem servir dado (403 do app ou 404 da borda)',
    `${r.status} (${r.ms}ms) ${r.corpo}`,
    (r.status === 403 || r.status === 404) && !/conta|saldo|lancamento/i.test(r.corpo),
    r.status === 404 ? 'recusado pela BORDA, antes da função — ver a nota do cabeçalho' : '',
  );
}

/**
 * 3b — ⛔ O RECÍPROCO, e ele não é cerimônia.
 *
 * O adaptador confia em `x-forwarded-host` para descobrir o `Host` real (a
 * plataforma reescreve o `host`). Se um CLIENTE puder mandar esse header e ele
 * chegar, a allowlist inteira vira decoração: bastaria forjá-lo para atravessar
 * a camada 3. O que torna a confiança segura é a borda SOBRESCREVER o valor —
 * e isso é comportamento de terceiro, do tipo que muda numa versão menor.
 *
 * Por isso é medido, e não presumido: se um dia esta linha acusar 403, o app
 * estará vendo o valor do cliente, e a confiança do adaptador terá de sair.
 */
{
  const r = await bater('/api/contas', { cabecalhos: { 'x-forwarded-host': 'invasor.exemplo.test' } });
  registrar(
    '3b. `x-forwarded-host` forjado NÃO atravessa a borda',
    'a borda sobrescreve; o app vê o host real (qualquer coisa menos 403)',
    `${r.status} (${r.ms}ms) ${r.corpo}`,
    r.status !== 403,
    r.status === 403
      ? '⛔ 403 aqui significa que o header do CLIENTE chegou ao app: a confiança do adaptador em `x-forwarded-host` é insegura neste alvo'
      : 'a borda sobrescreveu o header — a confiança do adaptador é segura aqui',
  );
}

// 4 — mutação pedida por GET
{
  const r = await bater('/api/auth/login');
  registrar(
    '4. mutação via GET',
    '405',
    `${r.status} (${r.ms}ms) ${r.corpo}`,
    r.status === 405,
  );
}

// 5 — os quatro cabeçalhos de resposta
{
  const r = await bater('/');
  const quatro = {
    'content-security-policy': r.cabecalhos.get('content-security-policy'),
    'x-content-type-options': r.cabecalhos.get('x-content-type-options'),
    'x-frame-options': r.cabecalhos.get('x-frame-options'),
    'strict-transport-security': r.cabecalhos.get('strict-transport-security'),
  };
  const faltando = Object.entries(quatro).filter(([, v]) => !v).map(([k]) => k);
  // ⛔ Presença não basta para a CSP: `unsafe-inline` presente é a restrição 6
  // violada, e ela passaria num teste que só perguntasse "existe?".
  const temInline = String(quatro['content-security-policy'] ?? '').includes('unsafe-inline');
  registrar(
    '5. cabeçalhos de resposta',
    'CSP (sem `unsafe-inline`), nosniff, X-Frame-Options, HSTS',
    faltando.length ? `faltando: ${faltando.join(', ')}` : `os quatro presentes${temInline ? ' — mas a CSP tem `unsafe-inline`' : ''}`,
    faltando.length === 0 && !temInline,
    Object.entries(quatro).map(([k, v]) => `${k}: ${v}`).join('\n      '),
  );
}

// 6 — webhook do Stripe com assinatura inválida
{
  const r = await bater('/api/stripe/webhook', {
    metodo: 'POST',
    cabecalhos: {
      'content-type': 'application/json',
      // ⚠️ Sintética, e inválida de propósito: uma assinatura VÁLIDA aqui
      // gravaria um evento no registro, e este script não escreve nada.
      'stripe-signature': 't=1,v1=0000000000000000000000000000000000000000000000000000000000000000',
      Host: hostDoPreview,
    },
    corpo: JSON.stringify({ id: 'evt_sintetico', type: 'invoice.paid' }),
  });
  registrar(
    '6. webhook com assinatura inválida',
    '400, e nada gravado',
    `${r.status} (${r.ms}ms) ${r.corpo}`,
    r.status === 400,
  );
}

// ---------------------------------------------------------------------------
// ⛔ A PROVA DE QUE O CORPO ATRAVESSA a fronteira é a fumaça 6, e não uma sonda
// à parte.
//
// A pergunta era real: a plataforma consome o corpo do POST antes do handler?
// Se consumisse, o webhook do Stripe — que assina os BYTES — nunca poderia
// funcionar aqui. A resposta veio medida: a fumaça 6 responde **400 com
// diagnóstico de assinatura**, e para chegar a esse diagnóstico a rota precisou
// ler o corpo cru inteiro e calcular o HMAC dele. Um corpo vazio daria outra
// coisa.
//
// ⚠️ Uma sonda separada em `/api/auth/login` foi tentada e descartada: sem dono
// cadastrado, a rota responde 401 ANTES de olhar o corpo, e o resultado era
// inconclusivo — pior que não medir, porque parecia medição.
// ---------------------------------------------------------------------------

const falharam = resultados.filter((r) => !r.ok);
console.log(`— ${resultados.length - falharam.length} de ${resultados.length} fumaças bateram com o esperado.`);
if (falharam.length) {
  console.log(`— falharam: ${falharam.map((r) => r.nome).join(' · ')}`);
  process.exit(1);
}
