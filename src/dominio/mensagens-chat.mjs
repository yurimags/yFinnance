import { formatarBRL } from '../core/money.mjs';

const PORTUGUES = Object.freeze({
  convite: 'Gere um link de vínculo na sua conta do yFinnance.',
  jaVinculado: 'Este chat já está vinculado a uma conta yFinnance. Para trocar de conta, desvincule o chat na conta atual e gere um novo convite.',
  vinculado: 'Chat vinculado. Envie um texto, uma foto ou um PDF para revisar no yFinnance.',
  revisar: 'Revisar no yFinnance',
  confirmar: 'Confirmar lançamento',
  reviseAntes: 'Revise os dados no yFinnance antes de confirmar.',
  confirmado: 'Lançamento confirmado no yFinnance.',
  arquivoGrande: 'Envie uma imagem ou um PDF de até 8 MB.',
  comprovanteConfirmado: 'Este comprovante já foi confirmado.',
  comprovanteDescartado: 'Este comprovante já foi descartado.',
  fatura: (n) => 'Prévia da fatura com ' + n + ' compra(s). Revise e confirme o lote no yFinnance.',
  faturaVazia: 'Fatura recebida. Abra o yFinnance para informar as compras.',
  previa: 'Prévia',
  duplicada: 'Prévia já registrada',
  valorVazio: 'Valor a preencher',
  descricaoVazia: 'Descrição a preencher',
  dataVazia: 'Data a preencher',
  contaVazia: 'Conta a escolher',
  vinculadoWhatsApp: 'Chat vinculado. Envie o comprovante e confirme a prévia no yFinnance.',
  confirmarWhatsApp: 'Confirmar',
  faturaWhatsApp: (n) => 'Prévia da fatura: ' + n + ' compra(s).',
  revisarWhatsApp: 'Revise e confirme a prévia no yFinnance:',
  importarWhatsApp: 'Para importar um extrato ou uma fatura que o chat não recebe, envie OFX, CSV ou PDF no yFinnance:',
});

const INGLES = Object.freeze({
  convite: 'Create a connection link from your yFinnance account.',
  jaVinculado: 'This chat is already linked to a yFinnance account. To switch accounts, disconnect the chat from the current account and create a new invite.',
  vinculado: 'Chat connected. Send a text, photo, or PDF to review in yFinnance.',
  revisar: 'Review in yFinnance',
  confirmar: 'Confirm transaction',
  reviseAntes: 'Review the details in yFinnance before confirming.',
  confirmado: 'Transaction confirmed in yFinnance.',
  arquivoGrande: 'Send an image or PDF up to 8 MB.',
  comprovanteConfirmado: 'This receipt has already been confirmed.',
  comprovanteDescartado: 'This receipt has already been discarded.',
  fatura: (n) => 'Card bill preview with ' + n + (n === 1 ? ' purchase.' : ' purchases.') + ' Review and confirm the batch in yFinnance.',
  faturaVazia: 'Card bill received. Open yFinnance to enter the purchases.',
  previa: 'Preview',
  duplicada: 'Preview already recorded',
  valorVazio: 'Enter an amount',
  descricaoVazia: 'Enter a description',
  dataVazia: 'Enter a date',
  contaVazia: 'Choose an account',
  vinculadoWhatsApp: 'Chat connected. Send your receipt and confirm the preview in yFinnance.',
  confirmarWhatsApp: 'Confirm',
  faturaWhatsApp: (n) => 'Card bill preview: ' + n + (n === 1 ? ' purchase.' : ' purchases.'),
  revisarWhatsApp: 'Review and confirm the preview in yFinnance:',
  importarWhatsApp: 'To import a bank or card statement the chat cannot receive, upload its OFX, CSV, or PDF file in yFinnance:',
});

export function mensagensDoChat(idioma) {
  return idioma === 'en-US' ? INGLES : PORTUGUES;
}

const reaisEmIngles = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'BRL' });

export function dataDoChat(data, idioma) {
  if (idioma !== 'en-US' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return data;
  const [ano, mes, dia] = data.split('-');
  return [mes, dia, ano].join('/');
}

export function valorDoChat(centavos, idioma) {
  return idioma === 'en-US' ? reaisEmIngles.format(Number(centavos) / 100) : formatarBRL(Number(centavos));
}

export function textoDaPrevia(mensagem, idioma) {
  const texto = mensagensDoChat(idioma);
  if (mensagem.situacao === 'lancada') return texto.comprovanteConfirmado;
  if (mensagem.situacao === 'descartada') return texto.comprovanteDescartado;
  if (mensagem.previa?.tipo === 'lote') {
    const n = mensagem.previa.itens.length;
    return n ? texto.fatura(n) : texto.faturaVazia;
  }
  const centavos = mensagem.valor_centavos;
  const valor = centavos == null ? texto.valorVazio : valorDoChat(centavos, idioma);
  return [
    mensagem.duplicada ? texto.duplicada : texto.previa,
    valor,
    mensagem.descricao || texto.descricaoVazia,
    dataDoChat(mensagem.data_sugerida, idioma) || texto.dataVazia,
    mensagem.conta_nome || texto.contaVazia,
  ].join('\n');
}
