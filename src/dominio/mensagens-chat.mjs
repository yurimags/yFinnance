import { formatarBRL } from '../core/money.mjs';

const PORTUGUES = Object.freeze({
  convite: 'Gere um link de vínculo na sua conta do yFinnance.',
  jaVinculado: 'Este chat já está vinculado a uma conta yFinnance. Para trocar de conta, desvincule o chat na conta atual e gere um novo convite.',
  vinculado: 'Chat vinculado. Envie um texto, uma foto ou um PDF para revisar no yFinnance.',
  assistentePausado: 'O assistente está pausado. Para retomar, abra Perfil → Telegram no yFinnance.',
  transferenciaPropria: 'Não registrei a transferência entre suas contas. No yFinnance, confira no Extrato a saída da conta de origem e a entrada na conta de destino.',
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
  chatIA: Object.freeze({
    saudacao: 'Olá! Posso ajudar com seus gastos. Para registrar um lançamento, use /lancar e escreva a descrição e o valor.',
    aviso: 'Autorize o processamento das suas mensagens de texto pelo OpenRouter para consultar seus dados pelo chat. A autorização pode ser alterada pelo /start.',
    autorizar: 'Autorizar chat com IA',
    desativar: 'Desativar chat com IA',
    ativado: 'Consultas em linguagem livre com IA estão ativadas.',
    autorizacaoConfirmada: 'Chat com IA autorizado. Faça uma pergunta sobre seus gastos. Use /start para desativar.',
    autorizacaoRevogada: 'Chat com IA desativado. Você pode alterar essa escolha pelo /start.',
    indisponivel: 'A consulta com IA está indisponível no momento. Tente novamente mais tarde. Para registrar, use /lancar e escreva a descrição e o valor.',
    textoLongo: 'Faça uma pergunta de até 600 caracteres. Para registrar um lançamento, use /lancar.',
    esclarecer: Object.freeze({
      periodo: 'Qual período você quer consultar? Para comparar, informe os dois intervalos.',
      categoria: 'Qual categoria do Extrato você quer consultar? Se o nome se repetir, informe também a categoria pai.',
      destinatario: 'Qual destinatário consta no Extrato?',
      pedido: 'Você quer consultar seus gastos ou registrar um lançamento? Para registrar explicitamente, use /lancar e escreva a descrição e o valor.',
      fora_do_escopo: 'Posso consultar totais, maiores gastos e agrupamentos por categoria ou destinatário na conta yFinnance vinculada. Também posso comparar períodos.',
    }),
  }),
});

const INGLES = Object.freeze({
  convite: 'Create a connection link from your yFinnance account.',
  jaVinculado: 'This chat is already linked to a yFinnance account. To switch accounts, disconnect the chat from the current account and create a new invite.',
  vinculado: 'Chat connected. Send a text, photo, or PDF to review in yFinnance.',
  assistentePausado: 'The assistant is paused. To resume, open Profile → Telegram in yFinnance.',
  transferenciaPropria: 'I did not record the transfer between your accounts. In yFinnance, check the withdrawal and the matching deposit in each account’s statement.',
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
  chatIA: Object.freeze({
    saudacao: 'Hello! I can help with your spending. To record a transaction, use /lancar and include the description and amount.',
    aviso: 'Allow OpenRouter to process your text messages so you can look up spending in this chat. Use /start to change your consent.',
    autorizar: 'Allow AI chat',
    desativar: 'Disable AI chat',
    ativado: 'Spending questions with AI are enabled.',
    autorizacaoConfirmada: 'AI chat is authorized. Ask a question about your spending. Use /start to disable it.',
    autorizacaoRevogada: 'AI chat is disabled. Use /start to change your consent.',
    indisponivel: 'AI queries are currently unavailable. Try again later. To record a transaction, use /lancar and provide the description and amount.',
    textoLongo: 'Ask a question of up to 600 characters. To record a transaction, use /lancar.',
    esclarecer: Object.freeze({
      periodo: 'Which period would you like to see? For a comparison, specify both date ranges.',
      categoria: 'Which category in your statement would you like to see? If the name is used more than once, include the parent category.',
      destinatario: 'Which payee appears in your statement?',
      pedido: 'Would you like to look up spending or record a transaction? To record one, use /lancar and provide the description and amount.',
      fora_do_escopo: 'I can look up spending totals, largest expenses, and spending by category or payee for the linked yFinnance account. I can also compare periods.',
    }),
  }),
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
