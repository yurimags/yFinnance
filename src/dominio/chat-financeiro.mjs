import { transacao } from '../core/banco.mjs';
import { chatFinanceiroDisponivel, interpretarComIA, redigirComIA } from '../integracoes/ia-chat-financeiro.mjs';
import { executarConsultaDeGastos } from './consulta-gastos.mjs';
import { consultaEmContexto, estadoDoChat, guardarContexto } from './contexto-chat-financeiro.mjs';
import { interpretar } from './interpretar.mjs';
import { validarPlano } from './plano-chat-financeiro.mjs';
import { mensagensDoChat } from './mensagens-chat.mjs';
import { mesDe, primeiroDiaDoMes } from '../core/datas.mjs';

export { chatFinanceiroDisponivel, chatFinanceiroHabilitado } from '../integracoes/ia-chat-financeiro.mjs';
export { consentimentoDoChat, marcarRespostaDoChat, mudarConsentimentoDoChat } from './contexto-chat-financeiro.mjs';

const INTERROGACAO = /[?¿]|\b(?:como|quanto[sa]?|quantas?|quais?|qual|compare|comparar|consulte|consultar|liste|mostre|ranking|maiores|menores|saldo|total|m[eé]dia|soma|top|quero saber|how|what|which|when|where|show|list|largest|smallest|balance|average|sum)\b/iu;
const COMANDO_DE_REGISTRO = /^(?:por favor,? )?(?:lance|lançar|registre|registrar|anote) /iu;
const DECLARACAO = /^(?:(?:hoje|ontem|anteontem|eu) )?(?:gastei|paguei|recebi|comprei|ganhei) /iu;
const VALOR = /(?:r\$ *)?\d[\d.,]{0,14}(?: (?:real|reais))?/u;
const VALOR_NA_PONTA = new RegExp('^' + VALOR.source + ' | ' + VALOR.source + '$', 'iu');
const PERIODO = /^(?:(?:(?:no|na|n?est[ea]|n?ess[ea]|por) )?(?:(?:[uú]ltim[oa]|pr[oó]xim[oa]) )?(?:dia|semana|m[eê]s|ano)(?: (?:passad[oa]|anterior|atual|que vem))?|(?:last|this|next) (?:day|week|month|year))$/iu;
const MES_EM_INGLES = /^(?:in |(?:in the )?month of )?(?:january|february|march|april|may|june|july|august|september|october|november|december)$/iu;
const MES_EM_PORTUGUES = /^(?:em |(?:no )?m[eê]s de )?(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)$/iu;
const ROTULO_SEGUIDO_DE_VALOR = /^(?:[\p{L}][\p{L}\p{M}'’-]* ){1,5}(?:r\$ *)?\d[\d.,]{0,14}(?: (?:reais?|pix|(?:no )?cr[eé]dito|(?:no )?d[eé]bito|dinheiro|boleto|ted|hoje|ontem|anteontem|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))*$/iu;
const VALOR_SEGUIDO_DE_ROTULO = /^(?:(?:hoje|ontem|anteontem|pix) )?(?:r\$ *)?\d[\d.,]{0,14} [\p{L}][\p{L}\p{M}'’-]*(?: [\p{L}][\p{L}\p{M}'’-]*){0,5}$/iu;

export function podePrepararPrevia(texto, dia) {
  // Guarda de escrita. O classificador de perguntas é o modelo, e a prévia
  // continua a usar somente os valores presentes no texto original.
  const frase = texto.replace(/\s+/g, ' ').trim();
  const rotulo = frase.replace(VALOR_NA_PONTA, '');
  if (INTERROGACAO.test(frase) || PERIODO.test(rotulo) || MES_EM_PORTUGUES.test(rotulo) || MES_EM_INGLES.test(rotulo)) return false;
  if (COMANDO_DE_REGISTRO.test(frase)) return true;
  return (DECLARACAO.test(frase) || ROTULO_SEGUIDO_DE_VALOR.test(frase) || VALOR_SEGUIDO_DE_ROTULO.test(frase))
    && interpretar(texto, { hoje: dia }).valorCentavos !== null;
}

export function comandoLancamento(texto) {
  return /^\/lancar(?:\s+([\s\S]+))?$/u.exec(texto);
}

export function perguntaDoMesAtual(texto) {
  const frase = texto.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
  return /^(?:quanto (?:eu )?gastei (?:neste|nesse|este|esse|no) mes|how much (?:did i spend|have i spent) this month)[?.!]*$/iu.test(frase);
}

export async function totalDoMesNoChat(db, dia, idioma) {
  const chamada = { ferramenta: 'total', de: primeiroDiaDoMes(mesDe(dia)), ate: dia };
  return transacao(db, b => executarConsultaDeGastos(b, chamada, idioma), { repetivel: true, somenteLeitura: true });
}

function textoParaModelo(texto) {
  // Minimize identificadores digitados no chat. O provedor não recebe
  // mensagens do histórico, cadastros, anexos ou linhas de nenhuma consulta.
  return texto
    .replace(/https?:\/\/\S+|\b[^\s@]+@[^\s@]+\.\w+\b/giu, '[omitido]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/gu, '[omitido]')
    .replace(/(?:R\$|US\$|[€£$])\s*-?\d[\d.,]*|\b\d[\d.,]*\s+(?:reais|d[oó]lares|euros|BRL|USD|EUR)\b/giu, '[valor omitido]')
    .replace(/\b\d(?:[ -]?\d){7,}\b/gu, '[omitido]');
}

function faseAnterior(contexto) {
  if (!contexto) return null;
  const { ferramenta, de, ate, deAnterior, ateAnterior, categoria, destinatario } = contexto;
  return { ferramenta, de, ate, deAnterior, ateAnterior, temCategoria: Boolean(categoria), temDestinatario: Boolean(destinatario) };
}

export async function atenderTextoFinanceiro(db, vinculo, { buscar, autorizar = async () => true } = {}) {
  const { texto, dia, ordem, idioma } = vinculo;
  const mensagens = mensagensDoChat(idioma).chatIA;
  const esclarecer = motivo => ({ tipo: 'resposta', texto: mensagens.esclarecer[motivo] ?? mensagens.esclarecer.pedido });
  const explicito = comandoLancamento(texto);
  if (explicito) {
    return explicito[1] ? { tipo: 'lancamento', texto: explicito[1] } : esclarecer('pedido');
  }
  if (texto.length > 600) {
    return { tipo: 'resposta', texto: mensagens.textoLongo };
  }

  const previa = () => podePrepararPrevia(texto, dia) ? { tipo: 'lancamento' } : null;
  if (!chatFinanceiroDisponivel()) return previa() ?? { tipo: 'indisponivel', texto: mensagens.indisponivel };
  const estado = await estadoDoChat(db, vinculo);
  if (!estado?.consentiu) return previa() ?? { tipo: 'consentimento' };
  const reentrega = estado.ordemConsulta === ordem;
  if (reentrega && (estado.respondida || estado.expiraEm <= Date.now())) return { tipo: 'ignorar' };
  const responder = resposta => ({ ...resposta, ordemConsentimento: estado.ordemConsentimento });

  const aindaPermitido = async () => {
    if (!chatFinanceiroDisponivel() || !await autorizar()) return false;
    const atual = await estadoDoChat(db, vinculo);
    return atual?.consentiu && atual.ordemConsentimento === estado.ordemConsentimento;
  };
  if (!await aindaPermitido()) return { tipo: 'ignorar' };
  let chamada = estado.consulta;
  let continuacao = false;
  if (!reentrega) {
    const contexto = consultaEmContexto(estado, ordem);
    const modelo = await interpretarComIA({ mensagem: textoParaModelo(texto), dia, contexto: faseAnterior(contexto) }, { buscar });
    if (!await aindaPermitido()) return { tipo: 'ignorar' };
    if (modelo.estado !== 'ok') return previa() ?? { tipo: 'indisponivel', texto: mensagens.indisponivel };
    const plano = validarPlano(modelo.valor, { dia, contexto });
    if (!plano) return responder(esclarecer('pedido'));
    if (plano.acao === 'esclarecer') return responder(esclarecer(plano.motivo));
    if (plano.acao === 'lancamento') return responder(previa() ?? esclarecer('pedido'));
    chamada = plano.chamada;
    continuacao = modelo.valor.continuar;
  }

  const resultado = await transacao(db, b => executarConsultaDeGastos(b, chamada, idioma), {
    repetivel: true, somenteLeitura: true,
  });
  if (!await aindaPermitido()) return { tipo: 'ignorar' };
  if (resultado.estado === 'esclarecer') return responder(esclarecer(resultado.motivo));
  let abertura = estado.abertura;
  if (!reentrega) {
    abertura = await redigirComIA({ ferramenta: chamada.ferramenta, continuacao, desfecho: 'consulta_concluida', idioma }, { buscar });
    if (!await aindaPermitido()) return { tipo: 'ignorar' };
    const guardado = await guardarContexto(db, vinculo, estado.ordemConsentimento, chamada, abertura);
    if (!guardado && (await estadoDoChat(db, vinculo))?.ordemConsulta === ordem) return { tipo: 'ignorar' };
  }
  return responder({ tipo: 'resposta', registrarEntrega: true, texto: abertura ? abertura + '\n\n' + resultado.texto : resultado.texto });
}
