export const CANAIS_META = ['whatsapp', 'instagram'];
export const LIMITE_ANEXO_META = 8 * 1024 * 1024;
const GRAPH = 'https://graph.facebook.com';
const JANELA_RESPOSTA = 24 * 60 * 60;
const DIAS_REENTREGA = 7;
const ID = /^\d{1,30}$/;
const TELEFONE = /^[1-9]\d{6,14}$/;
const OBJETOS = { whatsapp: 'whatsapp_business_account', instagram: 'instagram' };
const DOCUMENTOS = new Map([
  ['application/pdf', '.pdf'],
  ['text/plain', '.txt'],
  ['text/csv', '.csv'],
  ['application/x-ofx', '.ofx'],
  ['application/vnd.intu.qfx', '.qfx'],
  ['application/msword', '.doc'],
  ['application/vnd.ms-excel', '.xls'],
  ['application/vnd.ms-powerpoint', '.ppt'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx'],
]);
const IMAGENS = new Map([['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp']]);

const env = (nome) => process.env[nome]?.trim() || '';
const lista = (valores) => Array.isArray(valores) ? valores : [];
const texto = (valor) => typeof valor === 'string' ? valor.trim() : '';
const mime = (valor) => texto(valor).toLowerCase().split(';')[0].trim();
const statusErro = (mensagem, status) => Object.assign(new Error(mensagem), { status });

function destinatariosWhatsApp(valor) {
  const destinatarios = new Map();
  for (const item of valor.split(',')) {
    const [remetente, resposta = remetente, ...extras] = item.split(':').map(parte => parte.trim());
    if (extras.length || !TELEFONE.test(remetente) || !TELEFONE.test(resposta) || destinatarios.has(remetente)) return null;
    // Em alguns números móveis do Brasil, a Meta omite o nono dígito no webhook,
    // mas exige a forma cadastrada no sandbox para enviar a resposta.
    if (resposta !== remetente && (!/^55[1-9]\d[6-9]\d{7}$/.test(remetente)
      || resposta !== remetente.slice(0, 4) + '9' + remetente.slice(4))) return null;
    destinatarios.set(remetente, resposta);
  }
  return destinatarios;
}

export function configMeta(canal) {
  if (!CANAIS_META.includes(canal)) return null;
  const base = 'YF_' + canal.toUpperCase();
  const segredo = env(base + '_APP_SECRET');
  const verificacao = env(base + '_VERIFY_TOKEN');
  const token = env(base + '_ACCESS_TOKEN');
  const conta = env(base + '_ACCOUNT_ID');
  const perfil = env(base + '_PERFIL');
  const versao = env('YF_META_GRAPH_VERSAO');
  const whats = canal === 'whatsapp';
  const waba = whats ? env(base + '_WABA_ID') : null;
  const teste = whats ? destinatariosWhatsApp(env(base + '_TESTE_DESTINATARIOS')) : null;
  if (!segredo || !verificacao || !token || !ID.test(conta) || !/^v\d{1,3}\.0$/.test(versao)) return null;
  if (whats ? !TELEFONE.test(perfil) || !ID.test(waba) || !teste
    : !/^[a-z0-9._]{1,30}$/i.test(perfil)) return null;
  return { canal, segredo, verificacao, token, conta, perfil, versao, waba, teste };
}

export function destinoDoConvite(config, comando) {
  return config.canal === 'whatsapp'
    ? 'https://wa.me/' + config.perfil + '?text=' + encodeURIComponent(comando)
    : 'https://ig.me/m/' + config.perfil;
}

function mensagem(id, remetente, instante, conteudo) {
  if (typeof id !== 'string' || id.length < 1 || id.length > 512
    || !ID.test(remetente) || !Number.isSafeInteger(instante)) return null;
  const agora = Math.floor(Date.now() / 1000);
  if (instante > agora + 120 || instante < agora - DIAS_REENTREGA * JANELA_RESPOSTA) return null;
  return { id, remetente, instante, ...conteudo };
}

function traduzirWhatsApp(config, entrada) {
  if (entrada?.id !== config.waba) return [];
  return lista(entrada.changes).flatMap((mudanca) => {
    const { field, value } = mudanca ?? {};
    if (field !== 'messages' || value?.metadata?.phone_number_id !== config.conta) return [];
    return lista(value.messages).map((m) => {
      if (!m || !config.teste.has(m.from) || m.group_id || m.context?.group_id) return null;
      if (m.type === 'reaction' || m.type === 'system') return null;
      const anexo = m.type === 'image' || m.type === 'document' ? m[m.type] : null;
      return mensagem(m.id, m.from, Number(m.timestamp), {
        texto: texto(anexo?.caption ?? m.text?.body),
        anexos: anexo ? [{ tipo: m.type === 'image' ? 'imagem' : 'documento',
          id: anexo.id, mime: anexo.mime_type, nome: anexo.filename }] : [],
        incompatível: m.type !== 'text' && !anexo,
      });
    }).filter(Boolean);
  });
}

function traduzirInstagram(config, entrada) {
  if (entrada?.id !== config.conta) return [];
  return lista(entrada.messaging).map((evento) => {
    const m = evento?.message;
    if (!m || evento.recipient?.id !== config.conta || evento.sender?.id === config.conta
      || m.is_echo || m.is_self || m.is_deleted) return null;
    const anexos = lista(m.attachments).map((a) => ({
      tipo: a?.type === 'image' ? 'imagem' : a?.type === 'file' ? 'documento' : 'incompatível',
      url: a?.payload?.url,
    }));
    return mensagem(m.mid, evento.sender?.id, Math.floor(Number(evento.timestamp) / 1000), {
      texto: texto(m.text), anexos, incompatível: Boolean(m.is_unsupported),
    });
  }).filter(Boolean);
}

export function traduzirWebhook(config, evento) {
  if (evento?.object !== OBJETOS[config.canal]) return [];
  const traduzir = config.canal === 'whatsapp' ? traduzirWhatsApp : traduzirInstagram;
  return lista(evento.entry).flatMap((entrada) => traduzir(config, entrada));
}

async function requisitar(buscar, url, opcoes) {
  try {
    return await buscar(url, { signal: AbortSignal.timeout(8000), redirect: 'error', ...opcoes });
  } catch {
    throw statusErro('A Meta não respondeu. A entrega será tentada novamente.', 503);
  }
}

function urlDeMidia(valor, canal) {
  try {
    const url = new URL(valor);
    const host = url.hostname;
    const permitido = canal === 'whatsapp' ? host === 'lookaside.fbsbx.com' || host === 'lookaside.facebook.com'
      : host === 'lookaside.fbsbx.com' || host.endsWith('.cdninstagram.com') || host.endsWith('.fbcdn.net');
    return permitido && url.protocol === 'https:' && !url.port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

async function lerBytes(resposta) {
  if (!resposta.body || Number(resposta.headers.get('content-length')) > LIMITE_ANEXO_META) {
    await resposta.body?.cancel().catch(() => {});
    return null;
  }
  const leitor = resposta.body.getReader();
  const partes = [];
  let tamanho = 0;
  try {
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.byteLength;
      if (tamanho > LIMITE_ANEXO_META) return null;
      partes.push(Buffer.from(value));
    }
    return tamanho ? Buffer.concat(partes, tamanho) : null;
  } catch {
    throw statusErro('Download do comprovante interrompido.', 503);
  } finally {
    await leitor.cancel().catch(() => {});
    leitor.releaseLock();
  }
}

function extensaoDoArquivo(tipo, bytes, anexo) {
  if (tipo === 'application/pdf') return bytes.subarray(0, 5).toString() === '%PDF-' ? '.pdf' : null;
  if (tipo === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? '.png' : null;
  if (tipo === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? '.jpg' : null;
  if (tipo === 'image/webp') return bytes.subarray(0, 4).toString() === 'RIFF'
    && bytes.subarray(8, 12).toString() === 'WEBP' ? '.webp' : null;
  const ext = DOCUMENTOS.get(tipo);
  if (ext === '.txt') {
    const enviada = /\.(csv|ofx|qfx)$/i.exec(texto(anexo.nome));
    return enviada ? enviada[0].toLowerCase() : ext;
  }
  return ext;
}

export async function baixarAnexoMeta(config, anexo, { buscar = globalThis.fetch } = {}) {
  if (anexo.tipo === 'incompatível') return null;
  const whats = config.canal === 'whatsapp';
  const headers = whats ? { Authorization: 'Bearer ' + config.token } : {};
  let endereco = anexo.url;
  let declarado = mime(anexo.mime);
  if (whats) {
    if (!ID.test(anexo.id) || declarado && !IMAGENS.has(declarado) && !DOCUMENTOS.has(declarado)) return null;
    const url = new URL(GRAPH + '/' + config.versao + '/' + anexo.id);
    url.searchParams.set('phone_number_id', config.conta);
    const resposta = await requisitar(buscar, url, { headers });
    if (!resposta.ok) throw statusErro('Mídia do WhatsApp temporariamente indisponível.', 503);
    const dados = await resposta.json().catch(() => null);
    if (!dados?.url) throw statusErro('A Meta não forneceu a URL da mídia.', 503);
    if (Number(dados.file_size) > LIMITE_ANEXO_META) return null;
    endereco = dados.url;
    declarado = mime(dados.mime_type) || declarado;
  }
  const url = urlDeMidia(endereco, config.canal);
  if (!url) return null;
  const resposta = await requisitar(buscar, url, { headers });
  if (!resposta.ok) {
    await resposta.body?.cancel().catch(() => {});
    if (!whats && [403, 404, 410].includes(resposta.status)) return null;
    throw statusErro('Mídia da Meta temporariamente indisponível.', 503);
  }
  const recebido = mime(resposta.headers.get('content-type'));
  let tipoMime = recebido === 'application/octet-stream' || !recebido ? declarado : recebido;
  if (!whats && !tipoMime && anexo.tipo === 'documento') tipoMime = 'application/pdf';
  if (anexo.tipo === 'imagem' ? !IMAGENS.has(tipoMime) : !DOCUMENTOS.has(tipoMime)) {
    await resposta.body?.cancel().catch(() => {});
    return null;
  }
  const conteudo = await lerBytes(resposta);
  if (!conteudo) return null;
  const extensao = extensaoDoArquivo(tipoMime, conteudo, anexo);
  if (!extensao) return null;
  return { nome: 'comprovante' + extensao, tipoMime, conteudo };
}

export async function responderMeta(config, msg, textoResposta, { buscar = globalThis.fetch } = {}) {
  // Margem para evitar a borda da janela. Só responde a mensagens recebidas.
  if (Date.now() / 1000 >= msg.instante + JANELA_RESPOSTA - 60) return;
  const whats = config.canal === 'whatsapp';
  const destinatario = whats ? config.teste.get(msg.remetente) : msg.remetente;
  if (!destinatario) return;
  const corpo = whats
    ? { messaging_product: 'whatsapp', recipient_type: 'individual', to: destinatario, type: 'text',
      text: { body: textoResposta, preview_url: false } }
    : { recipient: { id: destinatario }, message: { text: textoResposta } };
  const resposta = await requisitar(buscar, GRAPH + '/' + config.versao + '/' + config.conta + '/messages', {
    method: 'POST', headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  await resposta.body?.cancel().catch(() => {});
  if (!resposta.ok) throw statusErro('Não foi possível enviar a resposta pela Meta.', 503);
}
