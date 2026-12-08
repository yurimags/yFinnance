import { ambienteHospedado } from '../core/ambiente-hospedado.mjs';

export const CANAIS_META = ['whatsapp', 'instagram'];
export const LIMITE_ANEXO_META = 8 * 1024 * 1024;
const GRAPH = 'https://graph.facebook.com';
const JANELA_RESPOSTA = 24 * 60 * 60;
const DIAS_REENTREGA = 7;
const ID = /^\d{1,30}$/;
const TELEFONE = /^[1-9]\d{6,14}$/;
const BSUID = /^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/;
const STATUS_WHATSAPP = new Set(['sent', 'delivered', 'read', 'failed']);
const ERROS_META_TRANSITORIOS = new Set([1, 2, 4, 17, 32, 613, 130429, 131000, 131016, 131048, 131056]);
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

function identificadorWhatsApp(valor) {
  return typeof valor === 'string' && (TELEFONE.test(valor) || BSUID.test(valor));
}

function destinatariosWhatsApp(valor) {
  const destinatarios = new Map();
  for (const item of valor.split(',')) {
    const [remetente, resposta = remetente, ...extras] = item.split(':').map(parte => parte.trim());
    if (extras.length || !identificadorWhatsApp(remetente) || destinatarios.has(remetente)) return null;
    // Alguns números brasileiros chegam sem o nono dígito no número de teste.
    // Somente o remetente declarado pode iniciar o fluxo.
    if (resposta !== remetente && (!/^55[1-9]\d[6-9]\d{7}$/.test(remetente)
      || resposta !== remetente.slice(0, 4) + '9' + remetente.slice(4))) return null;
    destinatarios.set(remetente, resposta);
  }
  return destinatarios;
}

function modoWhatsAppCompativel(modo) {
  const declarado = env('YF_AMBIENTE');
  let hospedado;
  try {
    hospedado = ambienteHospedado();
  } catch {
    return false;
  }
  if (modo === 'producao') {
    return declarado === 'producao' && hospedado.ambiente === 'producao';
  }
  return modo === 'teste' && (hospedado.plataforma
    ? hospedado.ambiente === 'homologacao'
    : !declarado || declarado === 'homologacao');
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
  if (!segredo || !verificacao || !token || !ID.test(conta) || !/^v\d{1,3}\.0$/.test(versao)) return null;
  const comum = { canal, segredo, verificacao, token, conta, perfil, versao };
  if (canal === 'instagram') {
    return /^[a-z0-9._]{1,30}$/i.test(perfil) ? { ...comum, waba: null, teste: null } : null;
  }

  const modo = env(base + '_MODO');
  if (!modoWhatsAppCompativel(modo)) return null;
  const waba = env(base + '_WABA_ID');
  const allowlist = env(base + '_TESTE_DESTINATARIOS');
  const teste = modo === 'teste' ? destinatariosWhatsApp(allowlist) : null;
  if (!TELEFONE.test(perfil) || !ID.test(waba) || (modo === 'teste' ? !teste : allowlist)) return null;
  return { ...comum, waba, modo, teste, exibir: env(base + '_EXIBIR') === '1' };
}

export function destinoDoConvite(config, comando) {
  return config.canal === 'whatsapp'
    ? 'https://wa.me/' + config.perfil + '?text=' + encodeURIComponent(comando)
    : 'https://ig.me/m/' + config.perfil;
}

function textoLimitado(valor, maximo) {
  return typeof valor === 'string' && valor.length > 0 && valor.length <= maximo ? valor : null;
}

function mensagem(id, remetente, instante, conteudo) {
  if (!textoLimitado(id, 512) || !Number.isSafeInteger(instante)) return null;
  const agora = Math.floor(Date.now() / 1000);
  if (instante > agora + 120 || instante < agora - DIAS_REENTREGA * JANELA_RESPOSTA) return null;
  return { id, remetente, instante, ...conteudo };
}

function destinoWhatsApp(config, remetente, telefone) {
  if (!identificadorWhatsApp(remetente)) return null;
  if (config.modo === 'teste') {
    const destinoTelefone = config.teste.get(telefone);
    if (!destinoTelefone && !config.teste.has(remetente)) return null;
    if (destinoTelefone && destinoTelefone !== telefone) return { to: destinoTelefone };
  }
  return BSUID.test(remetente) ? { recipient: remetente } : { to: remetente };
}

function mudancasWhatsApp(config, entrada) {
  if (entrada?.id !== config.waba) return [];
  return lista(entrada.changes).flatMap((mudanca) => {
    const { field, value } = mudanca ?? {};
    return field === 'messages' && value?.metadata?.phone_number_id === config.conta ? [value] : [];
  });
}

function traduzirWhatsApp(config, entrada) {
  return mudancasWhatsApp(config, entrada).flatMap((value) => lista(value.messages).map((m) => {
    if (!m || m.group_id || m.context?.group_id || m.type === 'reaction' || m.type === 'system') return null;
    const telefone = typeof m.from === 'string' && TELEFONE.test(m.from) ? m.from : null;
    const bsuid = typeof m.from_user_id === 'string' && BSUID.test(m.from_user_id) ? m.from_user_id : null;
    const remetente = bsuid ?? telefone;
    if (!destinoWhatsApp(config, remetente, telefone)) return null;

    if (m.type === 'interactive') {
      const botaoId = m.interactive?.type === 'button_reply'
        ? textoLimitado(m.interactive.button_reply?.id, 256) : null;
      return botaoId && mensagem(m.id, remetente, Number(m.timestamp), {
        telefone, botaoId, texto: '', anexos: [], incompatível: false,
      });
    }

    const anexo = m.type === 'image' || m.type === 'document' ? m[m.type] : null;
    return mensagem(m.id, remetente, Number(m.timestamp), {
      telefone,
      texto: texto(anexo?.caption ?? m.text?.body),
      anexos: anexo ? [{ tipo: m.type === 'image' ? 'imagem' : 'documento',
        id: anexo.id, mime: anexo.mime_type, nome: anexo.filename }] : [],
      incompatível: m.type !== 'text' && !anexo,
    });
  }).filter(Boolean));
}

function codigoGraph(erro) {
  return Number.isSafeInteger(erro?.code) && erro.code > 0 && erro.code <= 2_147_483_647 ? erro.code : null;
}

function falhaTransitoriaMeta(resposta, erro) {
  return resposta.status >= 500 || resposta.status === 408 || resposta.status === 429
    || erro?.is_transient === true || ERROS_META_TRANSITORIOS.has(codigoGraph(erro));
}

export function traduzirStatusWhatsApp(config, evento) {
  if (config.canal !== 'whatsapp' || evento?.object !== OBJETOS.whatsapp) return [];
  return lista(evento.entry).flatMap((entrada) => mudancasWhatsApp(config, entrada)
    .flatMap((value) => lista(value.statuses).flatMap((item) => {
      if (!textoLimitado(item?.id, 512) || !STATUS_WHATSAPP.has(item.status)
        || item.recipient_type === 'group') return [];
      return [{
        id: item.id,
        status: item.status,
        codigo: item.status === 'failed' ? codigoGraph(lista(item.errors)[0]) : null,
        correlacao: textoLimitado(item.biz_opaque_callback_data, 512),
      }];
    })));
}

function traduzirInstagram(config, entrada) {
  if (entrada?.id !== config.conta) return [];
  return lista(entrada.messaging).map((evento) => {
    const m = evento?.message;
    if (!m || !ID.test(evento.sender?.id) || evento.recipient?.id !== config.conta || evento.sender?.id === config.conta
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

async function abrirMidiaWhatsApp(config, anexo, declarado, buscar) {
  if (!ID.test(anexo.id) || declarado && !IMAGENS.has(declarado) && !DOCUMENTOS.has(declarado)) return null;
  const consulta = new URL(GRAPH + '/' + config.versao + '/' + anexo.id);
  consulta.searchParams.set('phone_number_id', config.conta);
  const opcoes = { headers: { Authorization: 'Bearer ' + config.token } };

  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const metadados = await requisitar(buscar, consulta, opcoes);
    const dados = await metadados.json().catch(() => null);
    if (!metadados.ok) {
      if (falhaTransitoriaMeta(metadados, dados?.error)) {
        throw statusErro('Mídia do WhatsApp temporariamente indisponível.', 503);
      }
      return null;
    }
    if (!dados?.url) throw statusErro('A Meta não forneceu a URL da mídia.', 503);
    const endereco = urlDeMidia(dados.url, 'whatsapp');
    if (!endereco || Number(dados.file_size) > LIMITE_ANEXO_META) return null;

    const resposta = await requisitar(buscar, endereco, opcoes);
    if (resposta.ok) return { resposta, declarado: mime(dados.mime_type) || declarado };
    await resposta.body?.cancel().catch(() => {});
    // A Meta recomenda solicitar uma nova URL quando o download retorna 404.
    if (resposta.status === 404) continue;
    if (falhaTransitoriaMeta(resposta)) throw statusErro('Mídia do WhatsApp temporariamente indisponível.', 503);
    return null;
  }
  return null;
}

export async function baixarAnexoMeta(config, anexo, { buscar = globalThis.fetch } = {}) {
  if (anexo.tipo === 'incompatível') return null;
  const whats = config.canal === 'whatsapp';
  let declarado = mime(anexo.mime);
  let resposta;
  if (whats) {
    const midia = await abrirMidiaWhatsApp(config, anexo, declarado, buscar);
    if (!midia) return null;
    ({ resposta, declarado } = midia);
  } else {
    const url = urlDeMidia(anexo.url, config.canal);
    if (!url) return null;
    resposta = await requisitar(buscar, url, { headers: {} });
    if (!resposta.ok) {
      await resposta.body?.cancel().catch(() => {});
      if ([403, 404, 410].includes(resposta.status)) return null;
      throw statusErro('Mídia da Meta temporariamente indisponível.', 503);
    }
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

function mensagemDeResposta(destino, resposta) {
  const { texto: corpo, botao, correlacao } = typeof resposta === 'string' ? { texto: resposta } : resposta;
  const base = {
    messaging_product: 'whatsapp', recipient_type: 'individual', ...destino,
    ...(correlacao ? { biz_opaque_callback_data: correlacao } : {}),
  };
  if (!botao) return { ...base, type: 'text', text: { body: corpo, preview_url: false } };
  return {
    ...base, type: 'interactive',
    interactive: {
      type: 'button', body: { text: corpo },
      action: { buttons: [{ type: 'reply', reply: { id: botao.id, title: botao.titulo } }] },
    },
  };
}

async function resultadoWhatsApp(resposta) {
  const dados = await resposta.json().catch(() => null);
  if (resposta.ok) {
    // O aceite pode ser correlacionado pelo evento de status mesmo sem ID no corpo.
    return { status: 'aceito', id: textoLimitado(dados?.messages?.[0]?.id, 512) };
  }
  const erro = dados?.error;
  if (falhaTransitoriaMeta(resposta, erro)) {
    throw statusErro('Não foi possível enviar a resposta pela Meta.', 503);
  }
  return { status: 'failed', id: null, codigo: codigoGraph(erro) };
}

export async function responderMeta(config, msg, resposta, { buscar = globalThis.fetch } = {}) {
  const whats = config.canal === 'whatsapp';
  // Margem para evitar a borda da janela. Só responde a mensagens recebidas.
  if (Date.now() / 1000 >= msg.instante + JANELA_RESPOSTA - 60) {
    return whats ? { status: 'janela_encerrada', id: null } : undefined;
  }
  const destino = whats ? destinoWhatsApp(config, msg.remetente, msg.telefone) : null;
  if (whats ? !destino : !msg.remetente) return;
  const corpo = whats ? mensagemDeResposta(destino, resposta)
    : { recipient: { id: msg.remetente }, message: { text: resposta } };
  const enviada = await requisitar(buscar, GRAPH + '/' + config.versao + '/' + config.conta + '/messages', {
    method: 'POST', headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  if (whats) return resultadoWhatsApp(enviada);
  await enviada.body?.cancel().catch(() => {});
  if (!enviada.ok) throw statusErro('Não foi possível enviar a resposta pela Meta.', 503);
}
