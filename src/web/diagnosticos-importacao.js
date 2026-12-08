import { idiomaAtual } from './idioma.js';
import { data, inteiro, mesExtenso } from './formato.js';

// Estes textos são emitidos pelo aplicativo nos campos de diagnóstico. Nomes
// de arquivo, contas, descrições do extrato e texto extraído não passam aqui.
const DIAGNOSTICOS = new Map([
  ['não identifiquei a coluna de DATA', 'The date column could not be identified.'],
  ['não identifiquei a coluna de VALOR (nem o par entrada/saída)', 'The amount column or the inflow and outflow columns could not be identified.'],
  ['não identifiquei a coluna de DESCRIÇÃO', 'The description column could not be identified.'],
  ['Há blocos do PDF com texto que o extrator local não leu.', 'Some PDF text blocks could not be read by the local extractor.'],
  ['Confira o PDF inteiro. A extração local não conseguiu separar as páginas.', 'Review the entire PDF. The local extractor could not separate its pages.'],
  ['O OCR lê até oito páginas digitalizadas por arquivo. Divida o PDF para ler as páginas restantes.', 'OCR reads up to eight scanned pages per file. Split the PDF to read the remaining pages.'],
  ['O OCR aceita até 8 páginas por PDF.', 'OCR can read up to 8 pages per PDF.'],
  ['Nenhuma página teve texto legível no OCR local.', 'Local OCR found no readable text on any page.'],
  ['O PDF declara valores diferentes para o mesmo total. Confira o documento original.', 'The PDF lists conflicting amounts for the same total. Check the original document.'],
  ['O PDF contém páginas lidas por OCR. Compare datas, descrições e valores com o original.', 'Some PDF pages were read with OCR. Compare the dates, descriptions, and amounts with the original.'],
  ['A leitura assistida propôs estes lançamentos. Compare cada linha com o documento original.', 'Assisted reading suggested these transactions. Compare each row with the original document.'],
  ['A leitura assistida falhou na validação. Confira a leitura local.', 'The assisted reading could not be validated. Review the locally extracted data.'],
  ['Nenhum lançamento reconhecido. Confira as páginas ou tente outro formato.', 'No transactions were recognized. Review the pages or try another format.'],
  ['Confira e informe as compras no app.', 'Review and enter the purchases in the app.'],
  ['Há parcelas sem o mês de referência da fatura. Informe o mês para que cada parcela entre na fatura que a cobra.', 'Some installments have no statement month. Enter it to put each installment on the correct statement.'],
  ['Há linhas com campos ilegíveis. Corrija ou confirme que deseja importar apenas as linhas legíveis.', 'Some rows have unreadable fields. Correct them or confirm that you want to import only readable rows.'],
  ['Os valores lidos divergem do documento. Confira os totais antes de importar.', 'The extracted amounts differ from the document. Check the totals before importing.'],
  ['A conta de destino usa BRL. Escolha um arquivo com valores em reais.', 'Imports accept Brazilian reais (BRL). Choose a file with amounts in BRL.'],
  ['mesma conta, data, valor e descrição já existem', 'A transaction with the same account, date, amount, and description already exists.'],
  ['repetição conferida pelo titular', 'The account holder confirmed this duplicate.'],
  ['compra igual, mas distinta, conferida pelo titular', 'The account holder confirmed this is a separate purchase with the same details.'],
  ['há uma compra com os mesmos campos em outro documento; confira se é distinta ou repetida', 'A purchase with the same details appears in another document. Check whether it is a separate purchase or a duplicate.'],
  ['arquivo vazio', 'The file is empty.'],
  ['identificador de arquivo inválido', 'This file identifier is invalid.'],
  ['arquivo enviado não encontrado', 'The uploaded file could not be found.'],
  ['o formato escolhido não corresponde à extensão do arquivo', 'The selected format does not match the file extension.'],
  ['o conteúdo indica outro tipo de CSV. Confira o tipo e a conta de destino.', 'This CSV appears to contain a different type of statement. Check the format and destination account.'],
  ['confira o mapeamento da data, descrição e valor nas colunas do CSV', 'Check the CSV column mapping for date, description, and amount.'],
  ['conta de destino não encontrada', 'The destination account could not be found.'],
  ['escolha ao menos um arquivo enviado', 'Select at least one uploaded file.'],
  ['escolha um cartão para fatura ou uma conta para extrato', 'Choose a card for a card statement or an account for a bank statement.'],
  ['revise os campos ilegíveis e as divergências antes de confirmar', 'Review unreadable fields and differences before confirming.'],
  ['uma linha marcada mudou ou já foi importada. Gere a prévia de novo.', 'A selected row changed or was already imported. Generate a new preview.'],
  ['confira se cada compra igual selecionada é distinta ou repetida', 'Check whether each matching purchase is separate or a duplicate.'],
  ['nenhum lançamento selecionado para importar', 'Select at least one transaction to import.'],
  ['um lançamento marcado não pertence a nenhum dos arquivos', 'A selected transaction does not belong to any of these files.'],
  ['data inválida num lançamento marcado', 'A selected transaction has an invalid date.'],
  ['valor inválido num lançamento marcado', 'A selected transaction has an invalid amount.'],
  ['a prévia não confere com os lançamentos enviados; gere a prévia de novo', 'The submitted transactions no longer match the preview. Generate a new preview.'],
  ['uma compra igual precisa de revisão antes de importar; gere a prévia de novo', 'Review the matching purchase before importing. Generate a new preview.'],
  ['conta do vínculo não encontrada', 'The linked account could not be found.'],
  ['a outra perna do pagamento mudou desde a prévia; gere a prévia de novo', 'The matching payment changed since the preview. Generate a new preview.'],
  ['a outra perna da transferência mudou desde a prévia; gere a prévia de novo', 'The matching transfer changed since the preview. Generate a new preview.'],
  ['lote não encontrado', 'The import batch could not be found.'],
  ['este lote já foi desfeito', 'This import was already undone.'],
  ['nome do perfil é obrigatório', 'Enter a mapping profile name.'],
  ['o arquivo não começa com %PDF-', 'The file does not have a valid PDF header.'],
  ['o arquivo não começa com %PDF- — não é um PDF', 'The file does not have a valid PDF header.'],
  ['o PDF excede 60 páginas. Divida o documento para importar.', 'The PDF exceeds 60 pages. Split it into smaller files before importing.'],
  ['este PDF é grande demais depois de descomprimido, e não foi lido', 'The PDF is too large after decompression. Split it into smaller files before importing.'],
  ['este PDF está protegido por senha ou criptografado', 'This PDF is password-protected or encrypted.'],
  ['não encontrei texto neste PDF', 'No text could be read in this PDF.'],
  ['não consegui descobrir o mês de referência desta fatura', 'The statement month could not be identified.'],
  ['extraí o texto do PDF, mas não reconheci nenhuma linha de lançamento', 'The PDF text was extracted, but no transaction rows were recognized.'],
  ['o arquivo termina com aspas abertas — provavelmente está truncado', 'The CSV ends with an unclosed quotation mark. The file may be incomplete.'],
  ['mapeamento sem coluna de data', 'Select which CSV column contains the date.'],
  ['CSV excede o limite de 10 MiB; divida o arquivo', 'The CSV exceeds 10 MiB. Split it into smaller files before importing.'],
  ['nenhuma linha com conteúdo', 'The file contains no non-empty rows.'],
  ['não encontrei o bloco <OFX> no arquivo — ele é mesmo um extrato OFX?', 'The file does not contain an <OFX> block. Check that it is an OFX statement.'],
  ['nenhum lançamento <STMTTRN> encontrado. O arquivo é um extrato OFX?', 'No <STMTTRN> transactions were found. Check that the file is an OFX statement.'],
  ['esta rota espera `multipart/form-data`; o cabeçalho `Content-Type` veio com outra coisa', 'The upload format was invalid. Select the file and try again.'],
  ['o `Content-Type` é multipart mas não traz `boundary`, e sem ela não há como separar as partes', 'The upload format was invalid. Select the file and try again.'],
  ['uma das partes não tem a linha em branco que separa cabeçalho de conteúdo', 'Part of the upload could not be read. Select the file and try again.'],
  ['uma das partes não traz `Content-Disposition`, e sem ele não há como saber o que ela é', 'Part of the upload could not be identified. Select the file and try again.'],
  ['mensagem não encontrada', 'This message could not be found.'],
  ['esta mensagem já virou lançamento', 'This message has already been recorded as a transaction.'],
  ['esta mensagem foi descartada', 'This message was discarded.'],
  ['escolha a conta do lote', 'Choose the account for this batch.'],
  ['informe de 1 a 100 compras para confirmar o lote', 'Enter between 1 and 100 purchases to confirm the batch.'],
  ['escolha um cartão de crédito ativo para a fatura', 'Select an active credit card for this statement.'],
  ['não dá para lançar sem valor; informe quanto foi', 'Enter the amount before confirming the transaction.'],
  ['escolha a conta de onde o dinheiro saiu', 'Choose the account the money came from.'],
  ['informe a data e a descrição do comprovante', 'Enter the date and description from the receipt.'],
  ['paginação inválida', 'The requested page is invalid.'],
  ['nenhum arquivo veio no formulário', 'Select a file to upload.'],
  ['o corpo da requisição veio vazio', 'The upload was empty. Select a file and try again.'],
  ['o nome do arquivo não sobrou nada depois de tirar caminho e caracteres de controle', 'Rename the file using a valid filename and try again.'],
  ['o corpo multipart está incompleto: falta a fronteira de fechamento', 'The upload was incomplete. Select the file and try again.'],
  ['o corpo não começa com a fronteira declarada no \x60Content-Type\x60', 'The upload format was invalid. Select the file and try again.'],
]);

const MODELOS = [
  [/^Páginas sem texto legível: (\d+(?:, \d+)*)\.$/, (_, paginas) => 'Pages without readable text: ' + paginas + '.'],
  [/^Mês de referência (\d{4}-\d{2}) foi DEDUZIDO do texto do PDF — confira antes de confirmar\.$/,
    (_, mes) => 'The PDF suggests ' + mesExtenso(mes) + ' as the statement month. Verify it before confirming.'],
  [/^(\d+) lançamento\(s\) vieram SEM ANO no PDF\. Confira as datas perto da virada do ano\.$/,
    (_, n) => n === '1' ? 'One transaction has no year in the PDF. Check dates around the new year.'
      : inteiro(n) + ' transactions have no year in the PDF. Check dates around the new year.'],
  [/^(\d+) bloco\(s\) do PDF usam um filtro não suportado e foram ignorados\. Se faltar lançamento, é aqui\.$/,
    (_, n) => 'PDF blocks skipped because of unsupported compression: ' + inteiro(n) + '. Check for missing transactions.'],
  [/^(\d+) compra\(s\) com data abreviada precisam ser incluídas na revisão\.$/,
    (_, n) => 'Purchases with abbreviated dates to check: ' + inteiro(n) + '.'],
  [/^(\d+) lançamento\(s\) vieram SEM ANO no PDF\. O ano foi derivado do mês de referência (\d{4}-\d{2}) — confira os que estiverem perto da virada do ano\.$/,
    (_, n, mes) => 'The year for ' + inteiro(n) + ' transactions was inferred from the ' + mesExtenso(mes) + ' statement. Check dates around the new year.'],
  [/^FITID (.+) já importado$/s, (_, id) => 'FITID ' + id + ' was already imported.'],
  [/^linha repetida dentro do próprio lote \(igual à linha (\d+)\)$/,
    (_, linha) => 'Repeated row in this batch (matches row ' + inteiro(linha) + ').'],
  [/^ocorrência (\d+) com os mesmos campos no arquivo; confira se é uma compra distinta ou repetida$/,
    (_, n) => 'Occurrence ' + inteiro(n) + ' has the same details. Check whether it is a separate purchase or a duplicate.'],
  [/^um lançamento igual de (\d{4}-\d{2}-\d{2}) foi importado antes sem o número da parcela$/,
    (_, dia) => 'A matching transaction on ' + data(dia) + ' was already imported without an installment number.'],
  [/^pagamento de fatura já registrado em (\d{4}-\d{2}-\d{2})$/,
    (_, dia) => 'A statement payment was already recorded on ' + data(dia) + '.'],
  [/^parecido com um lançamento de (\d{4}-\d{2}-\d{2}) \((\d+)% de semelhança, (\d+) dia\(s\) de diferença\)$/,
    (_, dia, porcentagem, dias) => 'Similar to a transaction on ' + data(dia) + ' (' + porcentagem + '% match, '
      + inteiro(dias) + (dias === '1' ? ' day apart).' : ' days apart).')],
  [/^(\d+) lançamentos noutras contas podem ser a outra perna; nenhum foi escolhido$/,
    (_, n) => inteiro(n) + ' transactions in other accounts could match this transfer. No match was selected.'],
  [/^pelo dia de fechamento cadastrado \((\d+)\), cai na fatura (\d{4}-\d{2}), e não na (\d{4}-\d{2}) do arquivo$/,
    (_, dia, mes, original) => 'With closing day ' + dia + ', this purchase belongs on the ' + mesExtenso(mes)
      + ' statement. The file lists it under ' + mesExtenso(original) + '.'],
  [/^o conteúdo indica (extrato|fatura)\. Confira o tipo e a conta de destino\.$/,
    (_, tipo) => 'This file appears to be a ' + (tipo === 'fatura' ? 'card' : 'bank') + ' statement. Check the format and destination account.'],
  [/^extensão "([^"]*)" não é aceita; aceito (.+)$/s,
    (_, extensao, aceitas) => 'Unsupported extension' + (extensao === '(nenhuma)' ? '' : ': ' + extensao) + '. Accepted: ' + aceitas + '.'],
  [/^o arquivo enviado expirou \(prazo de (\d+) dias\); envie-o de novo$/,
    (_, dias) => 'The upload expired after ' + inteiro(dias) + ' days. Upload the file again.'],
  [/^formato "([^"]*)" não suportado$/, (_, formato) => 'Unsupported file format: ' + formato + '.'],
  [/^data, descrição, valor ou identificador inválido na linha (\d+)$/,
    (_, linha) => 'Check the date, description, amount, or identifier on line ' + inteiro(linha) + '.'],
  [/^no máximo (\d+) arquivos por importação$/, (_, n) => 'Each import can contain up to ' + inteiro(n) + ' files.'],
  [/^o lançamento de (\d{4}-\d{2}-\d{2}) \((.*)\) já existe nesta conta\. Nada foi importado\.$/s,
    (_, dia, nome) => 'The transaction on ' + data(dia) + ' (' + nome + ') already exists in this account. No rows were imported.'],
  [/^o lançamento de (\d{4}-\d{2}-\d{2}) \((.*)\) tem um dado que o banco recusa\. Nada foi importado\.$/s,
    (_, dia, nome) => 'Check the details for the transaction on ' + data(dia) + ' (' + nome + '). No rows were imported.'],
  [/^a fatura (\d{4}-\d{2}) de (.*) já tem pagamento registrado\. Desmarque o vínculo ou desfaça o pagamento\.$/s,
    (_, mes, conta) => 'A payment is already recorded for ' + conta + ' (' + mesExtenso(mes) + '). Unlink it or undo the payment.'],
  [/^CSV excede o limite de (\d+) (colunas|células|linhas); divida o arquivo$/,
    (_, n, unidade) => 'The CSV exceeds ' + inteiro(n) + ' ' + ({ colunas: 'columns', células: 'cells', linhas: 'rows' })[unidade] + '. Split the file before importing.'],
  [/^o nome do arquivo tem (\d+) caracteres; o limite é (\d+)$/,
    (_, n, limite) => 'The filename has ' + inteiro(n) + ' characters. Shorten it to ' + inteiro(limite) + ' or fewer.'],
  [/^o arquivo "(.*)" veio vazio$/s, (_, arquivo) => 'The file "' + arquivo + '" is empty.'],
  [/^o arquivo "(.*)" tem (\d+) bytes; o limite é (\d+)$/s,
    (_, arquivo, tamanho, limite) => '"' + arquivo + '" is ' + inteiro(tamanho) + ' bytes. The limit is ' + inteiro(limite) + ' bytes.'],
  [/^os campos de texto somam mais de (\d+) bytes$/,
    (_, n) => 'The upload text exceeds ' + inteiro(n) + ' bytes.'],
  [/^vieram \d+ arquivos, e esta rota aceita um arquivo por vez$/, () => 'Upload one file at a time.'],
  [/^vieram \d+ arquivos, e esta rota aceita no máximo (\d+)$/, (_, n) => 'Upload no more than ' + inteiro(n) + ' files at a time.'],
  [/^revise o valor, a data e a descrição da compra (\d+)$/,
    (_, n) => 'Review the amount, date, and description for purchase ' + inteiro(n) + '.'],
  [/^(\d+) lançamento\(s\) foram mantidos porque você os editou depois de importar\. Eles perderam o vínculo com o lote\.$/,
    (_, n) => 'Edited transactions kept in your history and unlinked from this import: ' + inteiro(n) + '.'],
];

function traduzirDiagnostico(mensagem) {
  const fixa = DIAGNOSTICOS.get(mensagem);
  if (fixa) return fixa;
  for (const [padrao, formatar] of MODELOS) {
    const partes = padrao.exec(mensagem);
    if (partes) return formatar(...partes);
  }
  return null;
}

export function diagnosticoDeImportacao(mensagem, alternativa = 'Review the original document.') {
  if (!mensagem || idiomaAtual() !== 'en-US') return mensagem;
  return traduzirDiagnostico(mensagem) ?? alternativa;
}

export function avisosDaImportacao(previa) {
  const avisos = previa.meta?.avisos ?? [];
  if (idiomaAtual() !== 'en-US') return avisos;
  const arquivos = previa.arquivos ?? [];
  if (arquivos.length > 1 && arquivos.every((arquivo) => arquivo.meta)) {
    return arquivos.flatMap(({ arquivo, meta }) =>
      (meta.avisos ?? []).map((mensagem) => arquivo + ': ' + diagnosticoDeImportacao(mensagem)));
  }
  return avisos.map((mensagem) => diagnosticoDeImportacao(mensagem));
}

export function metodoDeMapeamento(metodo) {
  if (!metodo || idiomaAtual() !== 'en-US') return metodo;
  if (metodo === 'cabeçalho') return 'column header';
  const confianca = /^conteúdo \((\d+%)\)$/.exec(metodo);
  if (confianca) return 'cell contents (' + confianca[1] + ')';
  if (metodo === 'conteúdo (coluna de texto)') return 'text column contents';
  return 'a sample of the file';
}

export function erroDaImportacao(resposta) {
  if (idiomaAtual() !== 'en-US') return resposta?.erro;
  const porArquivo = resposta?.diagnostico_importacao;
  if (porArquivo) {
    return porArquivo.arquivo + ': ' + (traduzirDiagnostico(porArquivo.erro) ?? 'Review this file before importing.');
  }
  return traduzirDiagnostico(resposta?.erro ?? '');
}


const FORMATOS = {
  csv_conta: 'Bank statement (CSV)',
  csv_fatura: 'Card statement (CSV)',
  pdf_conta: 'Bank statement (PDF)',
  pdf_fatura: 'Card statement (PDF)',
  desconhecido: 'Unknown format',
};

export function formatoDaImportacao(formato) {
  if (idiomaAtual() !== 'en-US') return formato;
  if (Object.hasOwn(FORMATOS, formato)) return FORMATOS[formato];
  return typeof formato === 'string' ? formato.toUpperCase() : FORMATOS.desconhecido;
}
