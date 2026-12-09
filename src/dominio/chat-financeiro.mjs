import { transacao } from '../core/banco.mjs';
import { chatFinanceiroDisponivel, interpretarComIA, redigirComIA } from '../integracoes/ia-chat-financeiro.mjs';
import { executarConsultaDeGastos } from './consulta-gastos.mjs';
import { consultaEmContexto, estadoDoChat, guardarContexto } from './contexto-chat-financeiro.mjs';
import { interpretar } from './interpretar.mjs';
import { validarPlano } from './plano-chat-financeiro.mjs';

export { chatFinanceiroDisponivel };
export { consentimentoDoChat, marcarRespostaDoChat, mudarConsentimentoDoChat } from './contexto-chat-financeiro.mjs';

const DESAMBIGUACAO = {
  periodo: 'Qual período você quer consultar? Para comparar, informe os dois intervalos.',
  categoria: 'Qual categoria do Extrato você quer consultar? Se o nome se repetir, informe também a categoria pai.',
  destinatario: 'Qual destinatário consta no Extrato?',
  pedido: 'Você quer consultar seus gastos ou registrar um lançamento? Para registrar explicitamente, use /lancar e escreva a descrição e o valor.',
  fora_do_escopo: 'Posso consultar totais, maiores gastos e agrupamentos por categoria ou destinatário na conta yFinnance vinculada. Também posso comparar períodos.',
};
const IA_INDISPONIVEL = 'A consulta com IA está indisponível no momento. Tente novamente mais tarde. Para registrar, use /lancar e escreva a descrição e o valor.';
const INTERROGACAO = /[?¿]|\b(?:como|quanto[sa]?|quantas?|quais?|qual|compare|comparar|consulte|consultar|liste|mostre|ranking|maiores|menores|saldo|total|m[eé]dia|soma|top|quero saber)\b/iu;
const COMANDO_DE_REGISTRO = /^(?:por favor,? )?(?:lance|lançar|registre|registrar|anote) /iu;
const DECLARACAO = /^(?:(?:hoje|ontem|anteontem|eu) )?(?:gastei|paguei|recebi|comprei|ganhei) /iu;
const ROTULO_SEGUIDO_DE_VALOR = /^(?:[\p{L}][\p{L}\p{M}'’-]* ){1,5}(?:r\$ *)?\d[\d.,]{0,14}(?: (?:reais?|pix|(?:no )?cr[eé]dito|(?:no )?d[eé]bito|dinheiro|boleto|ted|hoje|ontem|anteontem|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))*$/iu;
const VALOR_SEGUIDO_DE_ROTULO = /^(?:(?:hoje|ontem|anteontem|pix) )?(?:r\$ *)?\d[\d.,]{0,14} [\p{L}][\p{L}\p{M}'’-]*(?: [\p{L}][\p{L}\p{M}'’-]*){0,5}$/iu;

function podePrepararPrevia(texto, dia) {
  // Guarda de escrita. O classificador de perguntas é o modelo, e a prévia
  // continua a usar somente os valores presentes no texto original.
  const frase = texto.replace(/\s+/g, ' ').trim();
  if (INTERROGACAO.test(frase)) return false;
  if (COMANDO_DE_REGISTRO.test(frase)) return true;
  return (DECLARACAO.test(frase) || ROTULO_SEGUIDO_DE_VALOR.test(frase) || VALOR_SEGUIDO_DE_ROTULO.test(frase))
    && interpretar(texto, { hoje: dia }).valorCentavos !== null;
}

function textoParaModelo(texto) {
  // Minimize identificadores digitados no chat. O provedor não recebe
  // mensagens do histórico, cadastros, anexos ou linhas de nenhuma consulta.
  return texto
    .replace(/https?:\/\/\S+|\b[^\s@]+@[^\s@]+\.\w+\b/giu, '[omitido]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/gu, '[omitido]')
    .replace(/\b\d(?:[ -]?\d){7,}\b/gu, '[omitido]');
}

function faseAnterior(contexto) {
  if (!contexto) return null;
  const { ferramenta, de, ate, deAnterior, ateAnterior, categoria, destinatario } = contexto;
  return { ferramenta, de, ate, deAnterior, ateAnterior, temCategoria: Boolean(categoria), temDestinatario: Boolean(destinatario) };
}

function esclarecer(motivo) {
  return { tipo: 'resposta', texto: DESAMBIGUACAO[motivo] ?? DESAMBIGUACAO.pedido };
}

export async function atenderTextoFinanceiro(db, vinculo, { buscar, autorizar = async () => true } = {}) {
  const { texto, dia, ordem } = vinculo;
  const explicito = /^\/lancar(?:\s+([\s\S]+))?$/u.exec(texto);
  if (explicito) {
    return explicito[1] ? { tipo: 'lancamento', texto: explicito[1] } : esclarecer('pedido');
  }
  if (texto.length > 600) {
    return { tipo: 'resposta', texto: 'Faça uma pergunta de até 600 caracteres. Para registrar um lançamento, use /lancar.' };
  }

  const previa = () => podePrepararPrevia(texto, dia) ? { tipo: 'lancamento' } : null;
  if (!chatFinanceiroDisponivel()) return previa() ?? { tipo: 'indisponivel', texto: IA_INDISPONIVEL };
  const estado = await estadoDoChat(db, vinculo);
  if (!estado?.consentiu) return previa() ?? { tipo: 'consentimento' };
  const reentrega = estado.ordemConsulta === ordem;
  if (reentrega && (estado.respondida || estado.expiraEm <= Date.now())) return { tipo: 'ignorar' };
  const responder = resposta => ({ ...resposta, ordemConsentimento: estado.ordemConsentimento });

  const aindaPermitido = async () => {
    if (!await autorizar()) return false;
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
    if (modelo.estado !== 'ok') return previa() ?? { tipo: 'indisponivel', texto: IA_INDISPONIVEL };
    const plano = validarPlano(modelo.valor, { dia, contexto });
    if (!plano) return responder(esclarecer('pedido'));
    if (plano.acao === 'esclarecer') return responder(esclarecer(plano.motivo));
    if (plano.acao === 'lancamento') return responder(previa() ?? esclarecer('pedido'));
    chamada = plano.chamada;
    continuacao = modelo.valor.continuar;
  }

  const resultado = await transacao(db, b => executarConsultaDeGastos(b, chamada), {
    repetivel: true, somenteLeitura: true,
  });
  if (!await aindaPermitido()) return { tipo: 'ignorar' };
  if (resultado.estado === 'esclarecer') return responder(esclarecer(resultado.motivo));
  let abertura = estado.abertura;
  if (!reentrega) {
    abertura = await redigirComIA({ ferramenta: chamada.ferramenta, continuacao, desfecho: 'consulta_concluida' }, { buscar });
    if (!await aindaPermitido()) return { tipo: 'ignorar' };
    const guardado = await guardarContexto(db, vinculo, estado.ordemConsentimento, chamada, abertura);
    if (!guardado && (await estadoDoChat(db, vinculo))?.ordemConsulta === ordem) return { tipo: 'ignorar' };
  }
  return responder({ tipo: 'resposta', registrarEntrega: true, texto: abertura ? abertura + '\n\n' + resultado.texto : resultado.texto });
}
