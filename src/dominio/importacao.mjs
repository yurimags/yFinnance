/**
 * importacao.mjs — pré-visualização, confirmação e reversão de lote.
 *
 * Secao 7.3, e é o coração da Fase 2:
 *   - NADA entra no banco sem eu confirmar na tela;
 *   - a importação de um lote é ATÔMICA: ou entra tudo o que eu marquei, ou nada;
 *   - todo lote é reversível com um clique.
 *
 * ## ⛔ OS BYTES SAÍRAM DO DISCO (Fase R — revoga parte do ADR-0062)
 *
 * Este módulo lia `importar/`: uma pasta na máquina do dono, listada por nome e
 * protegida por verificação de prefixo do caminho resolvido. Numa função Vercel
 * não há disco entre invocações, e o ADR-0062 DESLIGOU as três rotas que
 * dependiam dela em vez de fingir que a pasta vazia era "nenhum extrato".
 *
 * Elas voltam por outra porta: os bytes chegam por `POST /api/importar/upload`,
 * são guardados em `arquivos_importados` (`bytea`, dentro do schema do
 * assinante) e daí em diante são endereçados por **id**, nunca por nome.
 *
 * ⚠️ E isso apaga uma classe inteira de defeito em vez de mudá-la de lugar: não
 * existe mais caminho para escapar, então `caminhoSeguro` — com o `\0`, o
 * `basename`, o prefixo resolvido e o separador acrescentado de propósito —
 * deixou de ter o que proteger. Um id inteiro não tem `../`.
 *
 * ⛔ O que NÃO mudou: `confirmar` continua recebendo os itens no CORPO, e por
 * isso nunca precisou de uma linha de mudança. Isso não foi sorte.
 */
// ⚠️ `node:fs` saiu daqui na Fase R. `path` fica, e apenas por `extname` —
// sobre o NOME declarado pelo cliente, que é dado, nunca endereço.
import path from 'node:path';
import crypto from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { hashDedupe, semelhanca, normalizarDescricao } from '../importadores/dedupe.mjs';
import { lerOfx } from '../importadores/ofx.mjs';
import { lerCsv, proporMapeamento, aplicar, tipoCsv, assinatura as assinaturaCsv } from '../importadores/csv.mjs';
import { inspecionarPdf, lerPdfDocumento } from '../importadores/pdf-documento.mjs';
import { camposIlegiveis, reconciliar, referenciaDe, validarMovimento } from '../importadores/documento.mjs';
import {
  naturezaDe, podeSerTransferenciaPropria, metodoDaNatureza, semMarcaDeEstorno,
} from '../importadores/natureza.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto, porId as contaPorId } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { categorizar } from './categorizar.mjs';
import {
  garantirFatura, faturaDaCompra, dataDeVencimento, statusDeFatura,
} from './faturas.mjs';
import {
  diffDias, somarDias, somarMeses, mesDe, somarMesesNoMes, hojeISO, ehDataISO, ehMesISO,
} from '../core/datas.mjs';

const EXTENSOES = new Set(['.ofx', '.qfx', '.csv', '.txt', '.pdf']);

/**
 * ⛔ O que o ASSISTENTE pode guardar, e por que é uma lista diferente.
 *
 * Um anexo do Telegram não é um extrato: quase sempre é a FOTO de uma nota
 * fiscal, que a IA lê para achar valor e estabelecimento. Ele passa pela mesma
 * porta (`guardarArquivo`) e mora na mesma tabela, e essa é a decisão do S.3.2
 * do prompt: *"duas tabelas de bytes com prazos diferentes é como se descobre,
 * meses depois, que só uma estava sendo limpa"*.
 *
 * ⚠️ Mas a lista de extensões NÃO podia ser a mesma. `EXTENSOES` existe para
 * impedir que alguém mande um JPEG para a IMPORTAÇÃO, onde ele seria oferecido
 * a um parser de extrato; alargá-la para caber a foto do assistente abriria
 * exatamente esse caminho. São duas perguntas diferentes — "isto é um extrato?"
 * e "isto é um anexo de mensagem?" — e uma lista só responderia mal às duas.
 *
 * `.pdf` está nas duas porque está mesmo nas duas: a fatura do cartão chega
 * pelos dois caminhos.
 */
export const EXTENSOES_DE_ANEXO = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.ofx', '.qfx', '.csv', '.txt']);

/**
 * ⛔ O prazo de vida dos bytes: 30 dias. O MESMO número da migration
 * `tenant/003`, e a igualdade tem portão em `tests/importacao-upload.test.mjs`.
 *
 * Eles são uma PONTE — upload → inspecionar → prévia → confirmar —, e depois
 * disso o produto não precisa deles: o que vale são os lançamentos, e o
 * `desfazer` de um lote usa `lotes_importacao`, nunca o conteúdo original.
 * O prazo é generoso de propósito, para dar margem a refazer uma importação e a
 * investigar uma queixa com o arquivo real na mão.
 */
export const PRAZO_ARQUIVO_DIAS = 30;

const emDias = (agora, dias) => new Date(agora.getTime() + dias * 86400000).toISOString();

// ---------------------------------------------------------------------------
// Os bytes do extrato, dentro do schema do assinante
// ---------------------------------------------------------------------------

/**
 * Guarda os bytes de um extrato e devolve o id por onde ele passa a ser
 * endereçado.
 *
 * ⛔ O HASH É CALCULADO AQUI, uma vez, e não a cada prévia. Ele é o mesmo
 * `sha256` que `lotes_importacao.hash_arquivo` guarda, e é por ele que
 * reimportar o mesmo extrato não duplica lançamento.
 *
 * ⚠️ A extensão é conferida sobre o nome porque é ela que `formatoProvavel`
 * usa para sugerir o formato na tela. Isso NÃO é decidir o parser pelo nome: o
 * formato de verdade continua vindo do que o titular escolhe na prévia, e os
 * leitores (`lerOfx`, `lerCsv`, `lerPdfFatura`) olham os bytes.
 */
export async function guardarArquivo(db, {
  nome, tipoDeclarado = '', conteudo, agora = new Date(), extensoesAceitas = EXTENSOES,
}) {
  if (!Buffer.isBuffer(conteudo) || conteudo.length === 0) {
    throw new ErroDeDominio('arquivo vazio', { campo: 'arquivo' });
  }

  /**
   * ⚠️ `extensoesAceitas` é PARÂMETRO, com o default do caminho de importação.
   *
   * O default é o que mantém a rota de upload exatamente como estava — nenhum
   * chamador dela mudou. Quem passa outra lista é o assistente, e ele passa
   * porque a pergunta dele é outra (ver `EXTENSOES_DE_ANEXO`). Deixar a lista
   * fixa aqui obrigaria a alargá-la, e alargá-la ofereceria um JPEG ao parser
   * de extrato.
   */
  const extensao = path.extname(String(nome ?? '')).toLowerCase();
  if (!extensoesAceitas.has(extensao)) {
    throw new ErroDeDominio(
      `extensão "${extensao || '(nenhuma)'}" não é aceita; aceito ${[...extensoesAceitas].join(', ')}`,
      { campo: 'arquivo' },
    );
  }

  const hashArquivo = crypto.createHash('sha256').update(conteudo).digest('hex');
  const recebidoEm = agora.toISOString();

  const r = await db.um(
    `insert into arquivos_importados
       (nome, tipo_declarado, bytes, conteudo, hash_arquivo, recebido_em, expira_em)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning arquivo_id, nome, bytes, hash_arquivo, recebido_em, expira_em`,
    [nome, String(tipoDeclarado ?? '').slice(0, 255), conteudo.length, conteudo,
      hashArquivo, recebidoEm, emDias(agora, PRAZO_ARQUIVO_DIAS)],
  );

  // ⚠️ `arquivo_id` é `bigint`, e o `pg` devolve `int8` como STRING. Sem o
  // `Number()` o id sai da API como texto e o cliente o concatena.
  return {
    ...r,
    arquivo_id: Number(r.arquivo_id),
    bytes: Number(r.bytes),
    extensao,
    formato_provavel: formatoProvavel(nome),
  };
}

/**
 * O arquivo enviado, por id.
 *
 * ⛔ Substitui `caminhoSeguro`, e a substituição APAGA a classe de defeito em
 * vez de mudá-la de lugar: um id inteiro não tem `../`, não tem byte nulo e
 * não tem separador. O que resta guardar é o PRAZO.
 *
 * ⚠️ **410 e não 404 para o que expirou**, e a diferença é o que o titular faz
 * a seguir: 404 diz "você errou o endereço" e manda procurar; 410 diz "isto
 * existiu e o prazo venceu", e a ação certa é reenviar o arquivo.
 */
export async function arquivoPorId(db, arquivoId, { agora = new Date() } = {}) {
  const id = Number(arquivoId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ErroDeDominio('identificador de arquivo inválido', { campo: 'arquivo_id' });
  }

  const r = await db.um('select * from arquivos_importados where arquivo_id = $1', [id]);
  if (!r) throw new ErroDeDominio('arquivo enviado não encontrado', { status: 404, campo: 'arquivo_id' });

  if (r.expira_em <= agora.toISOString()) {
    throw new ErroDeDominio(
      `o arquivo enviado expirou (prazo de ${PRAZO_ARQUIVO_DIAS} dias); envie-o de novo`,
      { status: 410, campo: 'arquivo_id' },
    );
  }
  return r;
}

/** Os arquivos enviados e ainda dentro do prazo, do mais recente para o mais antigo. */
export async function listarArquivos(db, { agora = new Date() } = {}) {
  const linhas = await db.todos(
    `select arquivo_id, nome, tipo_declarado, bytes, hash_arquivo, recebido_em, expira_em
       from arquivos_importados
      where expira_em > $1
      order by recebido_em desc, arquivo_id desc`,
    [agora.toISOString()],
  );

  return linhas.map((l) => ({
    ...l,
    arquivo_id: Number(l.arquivo_id),
    bytes: Number(l.bytes),
    extensao: path.extname(l.nome).toLowerCase(),
    formato_provavel: formatoProvavel(l.nome),
  }));
}

/**
 * Apaga os que venceram. Devolve quantos saíram.
 *
 * ⛔ Sem alguém chamando isto, o schema de todo assinante cresce sem teto — e é
 * exatamente por isso que o prompt da Fase R exigiu que o prazo fosse DECIDIDO
 * em vez de deixado implícito.
 */
export async function expurgarArquivosVencidos(db, { agora = new Date() } = {}) {
  const saíram = await db.todos(
    'delete from arquivos_importados where expira_em <= $1 returning arquivo_id',
    [agora.toISOString()],
  );
  return saíram.length;
}

function formatoProvavel(nome) {
  const ext = path.extname(nome).toLowerCase();
  if (ext === '.ofx' || ext === '.qfx') return 'ofx';
  if (ext === '.pdf') return /extrato/i.test(nome) ? 'pdf_conta' : 'pdf_fatura';
  if (/fatura|cartao|cartão|credit/i.test(nome)) return 'csv_fatura';
  return 'csv_conta';
}

// ---------------------------------------------------------------------------
// Leitura e proposta de mapeamento
// ---------------------------------------------------------------------------

/**
 * Inspeciona um CSV JÁ ENVIADO e propõe o mapeamento.
 *
 * ⚠️ O nome da função dizia "sem tocar no banco", e isso deixou de ser verdade:
 * os bytes moram no banco agora. O que ela continua não fazendo — e é o que
 * importava na frase original — é **gravar** qualquer coisa.
 */
export async function inspecionar(db, arquivoId, { delimitador = null, temCabecalho = null, agora = new Date() } = {}) {
  const arq = await arquivoPorId(db, arquivoId, { agora });
  if (path.extname(arq.nome).toLowerCase() === '.pdf') {
    const tipo = await inspecionarPdf(arq.conteudo);
    return { arquivo_id: Number(arq.arquivo_id), tipo_documento: tipo,
      formato_provavel: tipo ? (tipo === 'fatura' ? 'pdf_fatura' : 'pdf_conta') : formatoProvavel(arq.nome) };
  }
  const lido = lerCsv(arq.conteudo, { delimitador });
  const proposta = proporMapeamento(lido.linhas, { temCabecalho });
  const tipo = tipoCsv(lido.linhas);
  return {
    arquivo_id: Number(arq.arquivo_id),
    arquivo: arq.nome,
    tipo_documento: tipo,
    formato_provavel: tipo ? (tipo === 'fatura' ? 'csv_fatura' : 'csv_conta') : formatoProvavel(arq.nome),
    ...lido,
    linhas: undefined,
    numerosLinhas: undefined,
    totalLinhas: lido.linhas.length,
    ...proposta,
  };
}

// ---------------------------------------------------------------------------
// Pré-visualização
// ---------------------------------------------------------------------------

/** Janela, em dias, entre as duas pernas de uma transferência ou de um pagamento. */
const JANELA_TRANSFERENCIA_DIAS = 3;
const JANELA_PAGAMENTO_DIAS = 5;
/** Até quantos dias depois da compra um estorno ainda procura a compra original. */
const JANELA_ESTORNO_DIAS = 180;

const inteiro = (v) => (v === null || v === undefined ? null : Number(v));

/** Quantos meses vão de `de` até `ate` (`AAAA-MM`). */
function mesesEntre(de, ate) {
  return (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5, 7)) - Number(de.slice(5, 7));
}

/**
 * A fatura que um pagamento quita: a do cartão cujo vencimento fica mais perto
 * da data do pagamento. Paga-se perto do vencimento; um mês antes ou depois
 * cobre quem adianta ou atrasa.
 */
export function faturaDoPagamento(dataPagamento, cartao) {
  const base = mesDe(dataPagamento);
  let melhor = null;
  for (const delta of [-1, 0, 1]) {
    const mes = somarMesesNoMes(base, delta);
    const venc = dataDeVencimento(mes, cartao.dia_fechamento, cartao.dia_vencimento);
    const dist = Math.abs(diffDias(venc, dataPagamento));
    if (!melhor || dist < melhor.dist) melhor = { mes, dist };
  }
  return melhor.mes;
}

/** O cartão que a descrição cita pelo nome, se exatamente um for citado. */
function cartaoCitado(descricao, cartoes) {
  const d = ` ${normalizarDescricao(descricao)} `;
  const GENERICAS = new Set(['cartao', 'credito', 'conta', 'banco', 'fatura']);
  const citados = cartoes.filter((c) => normalizarDescricao(c.nome).split(' ')
    .some((p) => p.length >= 3 && !GENERICAS.has(p) && d.includes(` ${p} `)));
  return citados.length === 1 ? citados[0] : null;
}

/**
 * Classifica lançamentos LIDOS contra o que já existe na conta: `nova`,
 * `duplicada` ou `suspeita`, e propõe o que a importação faz com cada um.
 *
 *  - duplicada: hash idêntico já existe na conta. Bloqueada (o banco também
 *    recusaria, mas aqui o motivo fica legível). Também é duplicada a linha de
 *    pagamento de fatura cujo pagamento já está registrado.
 *  - suspeita: não é idêntica, mas tem mesmo valor, data a até 3 dias e
 *    descrição parecida. Vai para a coluna "você decide".
 *
 * Desde a etapa 3, cada item traz também a `natureza` (compra, parcela, Pix,
 * transferência, estorno, pagamento de fatura) e, quando cabe, um `vinculo`:
 *
 *  - `pagamento_fatura`: o pagamento vira transferência entre a conta e o
 *    cartão, ligado à fatura. As compras do cartão continuam sendo a despesa;
 *  - `transferencia`: a outra perna já está noutra conta sua. As duas ficam
 *    pareadas e saem dos totais de receita e despesa;
 *  - `estorno`: a compra original, na mesma conta, já lançada ou no mesmo lote.
 *
 * Vive separada porque a restrição 2.9 do briefing exige que TUDO que vira
 * lançamento passe pela mesma pré-visualização e pelo mesmo dedupe. Ela roda de
 * novo na confirmação, dentro da transação: o que o cliente devolve no corpo só
 * escolhe itens, e nunca decide vínculo.
 *
 * `lidos` é a forma normalizada que todo importador produz:
 * `{ data, valor_centavos, descricao_original, fitid?, metodo?, ... }`.
 */
export async function classificar(db, conta, lidos, origem, { escolhas = {} } = {}) {
  const contaId = Number(conta.conta_id);
  const ehCartao = conta.tipo === 'cartao_credito';

  // ⛔ UMA consulta por necessidade, e o índice montado em memória: uma
  // consulta POR ITEM custaria 4 idas de rede cada (armadilha 59), e um
  // extrato de um ano tem centenas.
  const existentesBrutos = await db.todos(
    `select t.transacao_id, t.data, t.valor_centavos, t.descricao_original, t.hash_dedupe, t.fitid,
            t.parcela_numero, t.parcela_total, t.categoria_id, t.estorno_de_id, t.pagamento_de_fatura_id, t.origem,
            l.hash_arquivo as hash_arquivo
       from transacoes t left join lotes_importacao l on l.lote_id = t.lote_importacao_id where t.conta_id = $1`,
    [contaId],
  );
  const existentes = existentesBrutos.map((t) => ({
    ...t,
    transacao_id: Number(t.transacao_id),
    valor_centavos: Number(t.valor_centavos),
    categoria_id: inteiro(t.categoria_id),
    estorno_de_id: inteiro(t.estorno_de_id),
    pagamento_de_fatura_id: inteiro(t.pagamento_de_fatura_id),
    parcela_numero: inteiro(t.parcela_numero),
    parcela_total: inteiro(t.parcela_total),
  }));
  const porHash = new Map(existentes.map((t) => [t.hash_dedupe, t]));
  const hashPorCampos = (l, nonce = null) => hashDedupe({
    contaId, data: l.data, valorCentavos: l.valor_centavos, descricaoOriginal: l.descricao_original,
    parcelaNumero: inteiro(l.parcela_numero), parcelaTotal: inteiro(l.parcela_total), nonce,
  });
  const porCampos = new Map();
  const representantesPorCampos = new Map();
  const porIdentificador = new Map();
  const indexar = (l) => {
    const chave = hashPorCampos(l);
    if (!porCampos.has(chave)) porCampos.set(chave, []);
    porCampos.get(chave).push(l);
    if (l.fitid && !porIdentificador.has(chave + ':' + l.fitid)) porIdentificador.set(chave + ':' + l.fitid, l);
    if (!representantesPorCampos.has(chave)) representantesPorCampos.set(chave, new Map());
    const grupo = [l.origem, l.hash_arquivo, Boolean(l.fitid), Boolean(l.transacao_id)].join(':');
    if (!representantesPorCampos.get(chave).has(grupo)) representantesPorCampos.get(chave).set(grupo, l);
  };
  for (const t of existentes) if (t.origem !== 'manual' && t.origem !== 'recorrencia') indexar(t);
  const porValor = new Map();
  for (const t of existentes) {
    const chave = String(t.valor_centavos);
    if (!porValor.has(chave)) porValor.set(chave, new Map());
    const campos = hashPorCampos(t);
    const importada = t.origem !== 'manual' && t.origem !== 'recorrencia';
    const grupo = campos + ':' + importada;
    if (!porValor.get(chave).has(grupo)) porValor.get(chave).set(grupo, { campos, importada, linhas: [] });
    porValor.get(chave).get(grupo).linhas.push(t);
  }
  const jaEstornadas = new Set(existentes.map((t) => t.estorno_de_id).filter(Boolean));
  const pernasDePagamento = existentes.filter((t) => t.pagamento_de_fatura_id !== null);

  const contas = (await db.todos(
    'select conta_id, nome, tipo, arquivada, dia_fechamento, dia_vencimento from contas',
  )).map((c) => ({
    ...c,
    conta_id: Number(c.conta_id),
    dia_fechamento: inteiro(c.dia_fechamento),
    dia_vencimento: inteiro(c.dia_vencimento),
  }));
  const ativa = (c) => !c.arquivada || c.arquivada === 0 || c.arquivada === '0';
  const cartoes = contas.filter((c) => c.tipo === 'cartao_credito' && c.conta_id !== contaId && ativa(c));
  const contasDeOrigem = contas.filter((c) => c.tipo !== 'cartao_credito' && c.conta_id !== contaId && ativa(c));

  /**
   * ⛔ A perna ÓRFÃ de um pagamento de fatura.
   *
   * A fatura do cartão pode chegar antes do extrato da conta, ou o contrário.
   * O lado que chega primeiro sem saber o par entra com a categoria de
   * pagamento e sem vínculo. Quando o outro lado chega, ele se pareia com essa
   * perna, em vez de criar uma segunda: criar a segunda contaria o pagamento
   * duas vezes no saldo do cartão.
   */
  const catPagamento = Number(await idDeSistema(db, 'categoria_pagamento_fatura_id'));
  const naturezasLidas = lidos.map((l) => naturezaDe(l, conta));
  const orfas = naturezasLidas.includes('pagamento_fatura')
    ? (await db.todos(
      `select transacao_id, conta_id, data, valor_centavos from transacoes
        where conta_id <> $1 and categoria_id = $2 and transferencia_par_id is null`,
      [contaId, catPagamento],
    )).map((t) => ({
      ...t, transacao_id: Number(t.transacao_id), conta_id: Number(t.conta_id), valor_centavos: Number(t.valor_centavos),
    }))
    : [];

  // As candidatas à outra perna de uma transferência: lançamentos ainda sem
  // par nas outras contas próprias (cartão não recebe Pix nem TED).
  const naturezas = naturezasLidas;
  let outrasPernas = [];
  if (!ehCartao && naturezas.some(podeSerTransferenciaPropria) && contasDeOrigem.length > 0) {
    const datas = lidos.map((l) => l.data).sort();
    const tipos = new Map(contas.map((c) => [c.conta_id, c]));
    outrasPernas = (await db.todos(
      `select transacao_id, conta_id, data, valor_centavos, descricao_original, metodo
         from transacoes
        where conta_id <> $1 and transferencia_par_id is null and pagamento_de_fatura_id is null
          and data between $2 and $3`,
      [contaId, somarDias(datas[0], -JANELA_TRANSFERENCIA_DIAS), somarDias(datas.at(-1), JANELA_TRANSFERENCIA_DIAS)],
    )).map((t) => ({
      ...t,
      transacao_id: Number(t.transacao_id),
      conta_id: Number(t.conta_id),
      valor_centavos: Number(t.valor_centavos),
    })).filter((t) => {
      const c = tipos.get(t.conta_id);
      return c && c.tipo !== 'cartao_credito' && podeSerTransferenciaPropria(naturezaDe(t, c));
    });
  }

  const vistosNoLote = new Map();
  const ocorrencias = new Map();
  const usadas = new Set(); // pernas e pagamentos já casados com um item deste lote
  const itens = [];

  for (const [i, l] of lidos.entries()) {
    const parcela = { parcelaNumero: inteiro(l.parcela_numero), parcelaTotal: inteiro(l.parcela_total) };
    const origemItem = l.origem ?? origem;
    const campos = hashPorCampos(l);
    // O identificador continua distinguindo movimentos iguais no mesmo
    // formato, mas pode ser reaproveitado pelo banco em movimentos diferentes.
    const grupo = String(l.arquivo_id ?? 'interno') + ':' + campos;
    const ocorrencia = Number.isSafeInteger(l.ocorrencia) && l.ocorrencia > 0
      ? l.ocorrencia : (ocorrencias.get(grupo) ?? 0) + 1;
    ocorrencias.set(grupo, Math.max(ocorrencias.get(grupo) ?? 0, ocorrencia));
    const hashArquivo = String(l.hash_arquivo ?? '');
    const hashOcorrencia = l.fitid ? hashPorCampos(l, origemItem + ':' + l.fitid)
      : ocorrencia === 1 ? campos : hashPorCampos(l, 'ocorrencia:' + ocorrencia);
    const chaveRevisao = hashArquivo ? hashPorCampos(l, `distinta:${hashArquivo}:${ocorrencia}`) : hashOcorrencia;
    let hash = hashOcorrencia;
    const daRevisao = porHash.get(chaveRevisao);
    const exato = daRevisao ?? porHash.get(hash);
    // Uma identidade exata ou um representante por origem/documento bastam
    // para a revisão. Milhares de ocorrências iguais não geram scans quadráticos.
    const candidatas = exato ? [exato] : hashArquivo
      ? [...(representantesPorCampos.get(campos)?.values() ?? [])] : porCampos.get(campos) ?? [];
    const iguais = candidatas.filter((t) =>
      (t.origem !== origemItem || !t.fitid || !l.fitid || t.fitid === l.fitid)
      && (!hashArquivo || t.hash_arquivo !== hashArquivo || !t.transacao_id || t.fitid || l.fitid
        || t.hash_dedupe === hashOcorrencia || t.hash_dedupe === chaveRevisao));
    const porConteudo = iguais.length === 1 ? iguais[0] : null;
    const natureza = naturezas[i];

    let situacao = 'nova';
    let motivo = '';
    let conflito = null;
    let duplicidade = null;
    const resumir = (t) => ({ transacao_id: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos, descricao: t.descricao_original });

    // O hash ANTERIOR à etapa 3, sem a parcela: o que já foi importado antes
    // dela foi gravado com ele, e sem o número da parcela.
    const hashSemParcela = parcela.parcelaNumero && !l.fitid
      ? hashDedupe({ contaId, data: l.data, valorCentavos: l.valor_centavos, descricaoOriginal: l.descricao_original })
      : null;

    const identidadeForte = l.fitid && porIdentificador.get(campos + ':' + l.fitid);
    const mesmaFonte = hashArquivo && exato?.hash_arquivo === hashArquivo;
    const visto = vistosNoLote.get(hash);
    const mesmoArquivoNoLote = hashArquivo && visto?.hash_arquivo === hashArquivo;
    const legadoInterno = !hashArquivo && (exato || porConteudo?.transacao_id);
    if (identidadeForte?.transacao_id || (exato && (mesmaFonte || legadoInterno || l.fitid))) {
      situacao = 'duplicada';
      const t = identidadeForte ?? exato;
      hash = t.hash_dedupe ?? hash;
      motivo = l.fitid && l.fitid === t.fitid ? `FITID ${l.fitid} já importado` : 'mesma conta, data, valor e descrição já existem';
      conflito = resumir(t);
    } else if ((visto && (l.fitid || mesmoArquivoNoLote)) || identidadeForte) {
      situacao = 'duplicada';
      motivo = `linha repetida dentro do próprio lote (igual à linha ${(visto?.indice ?? identidadeForte.indice) + 1})`;
    } else if (exato || iguais.length || (!l.fitid && ocorrencia > 1)) {
      const mesmoArquivo = (!l.fitid && ocorrencia > 1 && !exato)
        || iguais.some((t) => !t.transacao_id && t.arquivo_id === l.arquivo_id);
      const decisao = escolhas[chaveRevisao]?.duplicidade;
      duplicidade = { pendente: decisao !== 'distinta' && decisao !== 'repetida',
        tipo: mesmoArquivo ? 'ocorrencia_no_arquivo' : 'sobreposicao', decisao: decisao ?? null };
      // Uma ocorrência adicional no mesmo documento tem ordinal estável. Entre
      // documentos, uma compra distinta precisa da identidade do arquivo: o
      // replay desse arquivo jamais cria outra compra igual.
      hash = mesmoArquivo && !exato ? hashOcorrencia : chaveRevisao;
      situacao = decisao === 'repetida' ? 'duplicada' : decisao === 'distinta' ? 'nova' : 'suspeita';
      motivo = decisao === 'repetida' ? 'repetição conferida pelo titular'
        : decisao === 'distinta' ? 'compra igual, mas distinta, conferida pelo titular'
          : mesmoArquivo ? `ocorrência ${ocorrencia} com os mesmos campos no arquivo; confira se é uma compra distinta ou repetida`
            : 'há uma compra com os mesmos campos em outro documento; confira se é distinta ou repetida';
      const candidata = exato ?? iguais.find((t) => t.transacao_id);
      if (candidata?.transacao_id) conflito = resumir(candidata);
    } else if (hashSemParcela && porHash.get(hashSemParcela)?.parcela_numero === null) {
      situacao = 'suspeita';
      const t = porHash.get(hashSemParcela);
      motivo = `um lançamento igual de ${t.data} foi importado antes sem o número da parcela`;
      conflito = resumir(t);
    } else if (natureza === 'pagamento_fatura') {
      const perna = pernasDePagamento.find((t) => !usadas.has(t.transacao_id)
        && t.valor_centavos === l.valor_centavos
        && Math.abs(diffDias(t.data, l.data)) <= JANELA_PAGAMENTO_DIAS);
      if (perna) {
        usadas.add(perna.transacao_id);
        situacao = 'duplicada';
        motivo = `pagamento de fatura já registrado em ${perna.data}`;
        conflito = resumir(perna);
      }
    }

    if (situacao === 'nova' && !duplicidade) {
      buscarSemelhante: for (const grupo of porValor.get(String(l.valor_centavos))?.values() ?? []) {
        // Compras importadas com os mesmos campos já foram examinadas acima.
        // Mantém a suspeita contra lançamentos manuais/recorrentes equivalentes.
        if (grupo.importada && grupo.campos === campos) continue;
        for (const t of grupo.linhas) {
          // Parcelas diferentes da mesma compra têm valor, data e descrição
          // iguais por definição. Não são duplicata uma da outra.
          if (parcela.parcelaNumero && t.parcela_numero && t.parcela_numero !== parcela.parcelaNumero) continue;
          if (t.pagamento_de_fatura_id !== null) continue;
          const dias = Math.abs(diffDias(t.data, l.data));
          if (dias > 3) continue;
          const sem = semelhanca(t.descricao_original, l.descricao_original);
          if (sem >= 0.55) {
            situacao = 'suspeita';
            motivo = `parecido com um lançamento de ${t.data} (${Math.round(sem * 100)}% de semelhança, ${dias} dia(s) de diferença)`;
            conflito = resumir(t);
            break buscarSemelhante;
          }
        }
      }
    }

    if (!vistosNoLote.has(hash)) vistosNoLote.set(hash, { indice: i, hash_arquivo: hashArquivo });
    // Ocorrências ambíguas já têm um representante neste índice. Não acumular
    // cada repetição evita reler um grupo crescente para cada linha do arquivo.
    if (situacao !== 'duplicada' && !duplicidade) indexar({ ...l, indice: i, origem: origemItem, ocorrencia });

    // --- o vínculo proposto -------------------------------------------------
    let vinculo = null;
    let opcoes = null;
    const escolha = escolhas[hash] ?? null;
    if (situacao !== 'duplicada' && !duplicidade?.pendente) {
      if (natureza === 'pagamento_fatura') {
        // Do lado da conta, o par é um cartão; do lado do cartão, a conta que pagou.
        const lado = ehCartao ? contasDeOrigem : cartoes;
        opcoes = lado.map((c) => ({ conta_id: c.conta_id, nome: c.nome }));
        const orfa = escolha?.recusar === true ? null : orfas
          .filter((t) => !usadas.has(t.transacao_id) && t.valor_centavos === -l.valor_centavos
            && Math.abs(diffDias(t.data, l.data)) <= JANELA_PAGAMENTO_DIAS
            && lado.some((c) => c.conta_id === t.conta_id)
            && (!escolha?.conta_id || t.conta_id === Number(escolha.conta_id)))
          .sort((a, b) => Math.abs(diffDias(a.data, l.data)) - Math.abs(diffDias(b.data, l.data)))[0] ?? null;
        let par = null;
        if (orfa) par = lado.find((c) => c.conta_id === orfa.conta_id);
        else if (escolha?.conta_id) par = lado.find((c) => c.conta_id === Number(escolha.conta_id)) ?? null;
        else if (!ehCartao) par = cartaoCitado(l.descricao_original, cartoes) ?? (cartoes.length === 1 ? cartoes[0] : null);
        else par = contasDeOrigem.length === 1 ? contasDeOrigem[0] : null;

        if (par && escolha?.recusar !== true) {
          if (orfa) usadas.add(orfa.transacao_id);
          const cartao = ehCartao ? conta : par;
          vinculo = {
            tipo: 'pagamento_fatura',
            conta_id: par.conta_id,
            conta_nome: par.nome,
            mes_referencia: faturaDoPagamento(l.data, cartao),
            // Com a perna órfã, o pagamento se completa sem criar outra.
            transacao_id: orfa?.transacao_id ?? null,
          };
        }
      } else if (podeSerTransferenciaPropria(natureza) && escolha?.recusar !== true) {
        const candidatas = outrasPernas
          .filter((t) => !usadas.has(t.transacao_id) && t.valor_centavos === -l.valor_centavos)
          .map((t) => ({ t, dias: Math.abs(diffDias(t.data, l.data)) }))
          .filter((x) => x.dias <= JANELA_TRANSFERENCIA_DIAS)
          .sort((a, b) => a.dias - b.dias);
        // Duas candidatas igualmente perto: escolher uma seria chutar.
        if (candidatas.length === 1 || (candidatas.length > 1 && candidatas[0].dias < candidatas[1].dias)) {
          const { t } = candidatas[0];
          usadas.add(t.transacao_id);
          const outra = contas.find((c) => c.conta_id === t.conta_id);
          vinculo = {
            tipo: 'transferencia',
            transacao_id: t.transacao_id,
            conta_id: t.conta_id,
            conta_nome: outra?.nome ?? '',
            data: t.data,
            descricao: t.descricao_original,
          };
        } else if (candidatas.length > 1) {
          motivo = motivo || `${candidatas.length} lançamentos noutras contas podem ser a outra perna; nenhum foi escolhido`;
        }
      } else if ((natureza === 'estorno' || (ehCartao && natureza === 'credito')) && escolha?.recusar !== true) {
        const alvo = semMarcaDeEstorno(l.descricao_original);
        const parecida = (desc) => semelhanca(alvo, desc) >= 0.5;
        const doBanco = existentes
          .filter((t) => !jaEstornadas.has(t.transacao_id) && t.valor_centavos === -l.valor_centavos
            && diffDias(t.data, l.data) >= 0 && diffDias(t.data, l.data) <= JANELA_ESTORNO_DIAS
            && parecida(t.descricao_original))
          .sort((a, b) => (a.data < b.data ? 1 : -1))[0];
        const doLote = doBanco ? null : itens
          .filter((x) => x.situacao !== 'duplicada' && !x.estornada && x.valor_centavos === -l.valor_centavos
            && diffDias(x.data, l.data) >= 0 && diffDias(x.data, l.data) <= JANELA_ESTORNO_DIAS
            && parecida(x.descricao_original))
          .at(-1);
        if (doBanco) {
          jaEstornadas.add(doBanco.transacao_id);
          vinculo = { tipo: 'estorno', transacao_id: doBanco.transacao_id, data: doBanco.data, descricao: doBanco.descricao_original };
        } else if (doLote) {
          doLote.estornada = true;
          vinculo = { tipo: 'estorno', indice: doLote.indice, data: doLote.data, descricao: doLote.descricao_original };
        }
      }
    }

    // Em qual fatura a compra do cartão cai. O mês declarado pela fatura vence
    // a data da compra: uma parcela 2/10 traz a data da compra original, mas
    // pertence à fatura que a cobra.
    //
    // ⛔ E a regra 6.4 vale do mesmo jeito: a fatura de uma compra é a que o dia
    // de fechamento determina pela DATA. Por isso a parcela não fica com a data
    // da compra original: ela é gravada no mesmo dia do mês em que é cobrada,
    // como faz `parcelamentos.criar`. O hash continua sendo o da linha lida.
    let mesFatura = null;
    let dataGravada = l.data;
    if (ehCartao && natureza !== 'pagamento_fatura' && conta.dia_fechamento) {
      const fech = Number(conta.dia_fechamento);
      const pelaData = faturaDaCompra(l.data, fech);
      mesFatura = pelaData;
      if (l.mes_fatura && l.mes_fatura !== pelaData && parcela.parcelaNumero > 1) {
        const delta = mesesEntre(pelaData, l.mes_fatura);
        const deslocada = somarMeses(l.data, delta);
        if (faturaDaCompra(deslocada, fech) === l.mes_fatura) {
          dataGravada = deslocada;
          mesFatura = l.mes_fatura;
        }
      }
      if (l.mes_fatura && mesFatura !== l.mes_fatura) {
        motivo = motivo || `pelo dia de fechamento cadastrado (${fech}), cai na fatura ${mesFatura}, e não na ${l.mes_fatura} do arquivo`;
      }
    }

    itens.push({
      indice: i,
      situacao,
      motivo,
      conflito,
      hash_dedupe: hash,
      chave_revisao: chaveRevisao,
      duplicidade,
      ocorrencia,
      hash_arquivo: hashArquivo,
      data: l.data,
      data_caixa: l.data_caixa ?? null,
      valor_centavos: l.valor_centavos,
      descricao_original: l.descricao_original,
      descricao_normalizada: normalizarDescricao(l.descricao_original),
      contraparte: l.contraparte ?? '',
      metodo: metodoDaNatureza(natureza, l.metodo ?? null),
      fitid: l.fitid ?? null,
      parcela_numero: parcela.parcelaNumero,
      parcela_total: parcela.parcelaTotal,
      natureza,
      vinculo,
      opcoes,
      mes_fatura: mesFatura,
      // O mês que o arquivo declarou: é ele que volta na confirmação.
      mes_fatura_arquivo: l.mes_fatura ?? null,
      data_gravada: dataGravada,
      arquivo_id: l.arquivo_id ?? null,
      referencia: l.referencia ?? null,
      origem: origemItem,
    });
  }

  for (const x of itens) delete x.estornada;
  return itens;
}

/** Lê um arquivo enviado no formato escolhido. */
async function lerArquivo(arq, {
  formato, mapeamento, temCabecalho, delimitador, formatoData, inverterSinal, mesReferencia, leituraAssistida,
}) {
  const buffer = arq.conteudo;
  const extensao = path.extname(arq.nome).toLowerCase();
  const compativel = formato === 'ofx' ? ['.ofx', '.qfx']
    : ['csv_fatura', 'csv_conta'].includes(formato) ? ['.csv', '.txt']
      : ['pdf_fatura', 'pdf_conta'].includes(formato) ? ['.pdf'] : [];
  if (!compativel.includes(extensao)) {
    throw new ErroDeDominio('o formato escolhido não corresponde à extensão do arquivo', { campo: 'formato' });
  }
  if (formato === 'ofx') {
    const r = lerOfx(buffer);
    return {
      movimentos: r.movimentos,
      tipo: r.tipoDocumento,
      moeda: r.conta.moeda?.toUpperCase() ?? 'BRL',
      declarados: { saldo_final_centavos: r.saldo?.valor_centavos ?? null },
      periodo_declarado: r.periodoDeclarado,
      meta: { dialeto: r.dialeto, encoding: r.encoding, conta_do_arquivo: r.conta, saldo: r.saldo },
    };
  }
  if (formato === 'csv_conta' || formato === 'csv_fatura') {
    const lido = lerCsv(buffer, { delimitador });
    const tipo = formato === 'csv_fatura' ? 'fatura' : 'extrato';
    const detectado = tipoCsv(lido.linhas);
    if (detectado && detectado !== tipo) {
      throw new ErroDeDominio('o conteúdo indica outro tipo de CSV. Confira o tipo e a conta de destino.', { campo: 'formato' });
    }
    const proposta = proporMapeamento(lido.linhas, { temCabecalho });
    const mapa = mapeamento ?? proposta.mapeamento;
    if (mapa.data == null || mapa.descricao == null || (mapa.valor == null && (mapa.entrada == null || mapa.saida == null))) {
      throw new ErroDeDominio('confira o mapeamento da data, descrição e valor nas colunas do CSV', { campo: 'mapeamento' });
    }
    const r = aplicar(lido.linhas, {
      mapeamento: mapa, temCabecalho: proposta.temCabecalho, formatoData, numerosLinhas: lido.numerosLinhas,
      inverterSinal: inverterSinal ?? (tipo === 'fatura'),
    });
    const avisos = [];
    const mes = tipo === 'fatura' ? mesReferencia : null;
    if (tipo === 'fatura' && !mes && r.movimentos.some((l) => l.parcela_numero > 1)) {
      avisos.push('Há parcelas sem o mês de referência da fatura. Informe o mês para que cada parcela entre na fatura que a cobra.');
    }
    return {
      movimentos: r.movimentos.map((l) => (mes ? { ...l, mes_fatura: mes } : l)),
      tipo, moeda: 'BRL',
      meta: { encoding: lido.encoding, delimitador: lido.delimitador, assinatura: lido.assinatura, mapeamento: mapa, avisos, mesReferencia: mes },
    };
  }
  if (formato === 'pdf_fatura' || formato === 'pdf_conta') {
    const tipo = formato === 'pdf_fatura' ? 'fatura' : 'extrato';
    const r = await lerPdfDocumento(buffer, { tipo, mesReferencia, leituraAssistida });
    return {
      ...r, tipo,
      movimentos: r.movimentos.map((l) => ({ ...l, mes_fatura: r.mesReferencia })),
      meta: { avisos: r.avisos, mesReferencia: r.mesReferencia, leitura: r.leitura },
    };
  }
  throw new ErroDeDominio(`formato "${formato}" não suportado`, { campo: 'formato' });
}

function revisarMovimentos(lido, revisoes) {
  const pendencias = [...(lido.pendencias ?? [])];
  const movimentos = lido.movimentos.map((m) => {
    const correcao = revisoes?.[referenciaDe(m)];
    try {
      if (!correcao) return validarMovimento(m);
      const revisto = { ...m };
      for (const campo of ['data', 'descricao_original', 'valor_centavos']) {
        if (Object.hasOwn(correcao, campo)) revisto[campo] = correcao[campo];
      }
      return validarMovimento(revisto);
    } catch {
      throw new ErroDeDominio('data, descrição, valor ou identificador inválido na linha ' + m.referencia.linha, { campo: 'revisoes' });
    }
  });
  const ilegiveis = movimentos.filter((m) => camposIlegiveis(m).length)
    .map((m) => ({ ...m, campos: camposIlegiveis(m) }));
  const declarados = lido.declarados ?? {};
  const conciliacao = reconciliar({ tipo: lido.tipo, movimentos, declarados });
  if (ilegiveis.length) pendencias.push('Há linhas com campos ilegíveis. Corrija ou confirme que deseja importar apenas as linhas legíveis.');
  if (conciliacao.some((c) => !c.coincide)) pendencias.push('Os valores lidos divergem do documento. Confira os totais antes de importar.');
  if (lido.moeda !== 'BRL') pendencias.push('A conta de destino usa BRL. Escolha um arquivo com valores em reais.');
  return {
    lidos: lido.moeda === 'BRL' ? movimentos.filter((m) => !camposIlegiveis(m).length) : [],
    documento: {
      tipo: lido.tipo, moeda: lido.moeda, periodo_declarado: lido.periodo_declarado ?? null,
      declarados, conciliacao, ilegiveis, pendencias,
    },
  };
}

async function sugerirCategorias(db, itens) {
  const porDescricao = new Map();
  let nomes;
  for (const i of itens) {
    if (i.situacao === 'duplicada' || i.vinculo || ['pagamento_fatura', 'estorno'].includes(i.natureza)) continue;
    const sentido = i.valor_centavos > 0 ? 'entrada' : 'saida';
    const chave = sentido + ':' + i.descricao_normalizada;
    if (!porDescricao.has(chave)) {
      porDescricao.set(chave, await categorizar(db, { termo: i.descricao_original, sentido }));
    }
    const sugestao = porDescricao.get(chave);
    if (!sugestao) continue;
    nomes ??= new Map((await db.todos('select categoria_id, nome from categorias where arquivada = 0'))
      .map((c) => [Number(c.categoria_id), c.nome]));
    const nome = nomes.get(sugestao.categoriaId);
    if (nome) i.categoria_sugerida = { ...sugestao, nome };
  }
}

/** Totais de uma lista de itens, em centavos. */
function somar(itens) {
  let entradas = 0;
  let saidas = 0;
  for (const i of itens) {
    if (i.valor_centavos > 0) entradas += i.valor_centavos;
    else saidas += i.valor_centavos;
  }
  return { quantidade: itens.length, entradas_centavos: entradas, saidas_centavos: saidas, liquido_centavos: entradas + saidas };
}

/**
 * Os meses que o lote cobre, com os totais de cada um, e os meses vazios no
 * meio do período (a lacuna que um arquivo a mais preencheria).
 */
function meses(itens) {
  const porMes = new Map();
  for (const i of itens) {
    // No cartão, o mês é o da FATURA: é por fatura que o titular confere.
    const m = i.mes_fatura ?? mesDe(i.data_gravada ?? i.data);
    if (!porMes.has(m)) porMes.set(m, []);
    porMes.get(m).push(i);
  }
  const ordenados = [...porMes.keys()].sort();
  const lista = ordenados.map((mes) => {
    const doMes = porMes.get(mes);
    const importaveis = doMes.filter((i) => i.situacao !== 'duplicada');
    return {
      mes,
      novas: doMes.filter((i) => i.situacao === 'nova').length,
      suspeitas: doMes.filter((i) => i.situacao === 'suspeita').length,
      duplicadas: doMes.filter((i) => i.situacao === 'duplicada').length,
      ...somar(importaveis),
    };
  });
  const lacunas = [];
  if (ordenados.length > 1) {
    for (let m = ordenados[0]; m < ordenados.at(-1); m = somarMesesNoMes(m, 1)) {
      if (!porMes.has(m)) lacunas.push(m);
    }
  }
  return { meses: lista, lacunas };
}

/**
 * Pré-visualiza um ou VÁRIOS arquivos da mesma conta ou do mesmo cartão.
 *
 * Vários meses de extrato ou de fatura entram juntos: os itens de todos os
 * arquivos passam por UMA classificação, então o mês que aparece em dois
 * extratos sobrepostos sai como "repetido no lote" e entra uma vez só.
 *
 * `arquivoId` (um) continua aceito; `arquivoIds` (vários) é o caminho novo.
 */
export async function previsualizar(db, {
  arquivoId = null, arquivoIds = null, contaId, formato, mapeamento = null, temCabecalho = null,
  delimitador = null, formatoData = 'auto', inverterSinal = null, mesReferencia = null,
  escolhas = {}, mesesReferencia = {}, revisoes = {}, leituraAssistida = null, agora = new Date(),
}) {
  const conta = await db.um('select * from contas where conta_id = $1', [Number(contaId)]);
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });

  const ids = [...new Set((arquivoIds ?? [arquivoId]).map(Number))];
  if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new ErroDeDominio('escolha ao menos um arquivo enviado', { campo: 'arquivo_id' });
  }
  if (ids.length > MAX_ARQUIVOS_POR_LOTE) {
    throw new ErroDeDominio(`no máximo ${MAX_ARQUIVOS_POR_LOTE} arquivos por importação`, { campo: 'arquivo_ids' });
  }

  const arquivos = [];
  const lidos = [];
  for (const id of ids) {
    const arq = await arquivoPorId(db, id, { agora });
    let lido;
    try {
      // ⚠️ O mês de referência digitado vale para UM arquivo. Com vários, cada
      // fatura em PDF declara o seu.
      lido = await lerArquivo(arq, {
        formato, mapeamento, temCabecalho, delimitador, formatoData, inverterSinal, leituraAssistida,
        mesReferencia: (ehMesISO(mesesReferencia?.[id]) ? mesesReferencia[id] : null)
          ?? (ids.length === 1 && ehMesISO(mesReferencia) ? mesReferencia : null),
      });
    } catch (e) {
      if (ids.length === 1) throw e;
      const falha = new ErroDeDominio(`${arq.nome}: ${e.message}`, { campo: 'arquivo_ids' });
      const esperado = ['ErroDeCsv', 'ErroDeOfx', 'ErroDePdf', 'ErroDeDominio'].includes(e.name);
      falha.diagnosticoImportacao = { arquivo: arq.nome, erro: esperado ? e.message : null };
      throw falha;
    }
    // ⚠️ O hash já foi calculado no upload, e por isso NÃO é recalculado aqui:
    // o dedupe por arquivo não pode depender de qual dos dois cálculos gravou.
    const { lidos: completos, documento } = revisarMovimentos(lido, revisoes[id]);
    if ((lido.tipo === 'fatura') !== (conta.tipo === 'cartao_credito')) {
      throw new ErroDeDominio('escolha um cartão para fatura ou uma conta para extrato', { campo: 'conta_id' });
    }
    arquivos.push({
      arquivo_id: Number(arq.arquivo_id),
      arquivo: arq.nome,
      hash_arquivo: arq.hash_arquivo,
      bytes: arq.conteudo.length,
      meta: lido.meta,
      documento,
    });
    for (const l of completos) lidos.push({ ...l, arquivo_id: Number(arq.arquivo_id), hash_arquivo: arq.hash_arquivo });
  }

  const origem = formato === 'ofx' ? 'ofx' : formato;
  const itens = await classificar(db, conta, lidos, origem, { escolhas });
  await sugerirCategorias(db, itens);

  const hashes = arquivos.map((a) => a.hash_arquivo);
  const jaImportado = await db.todos(
    `select lote_id, hash_arquivo, importado_em, qtd_novas from lotes_importacao
      where hash_arquivo = any($1::text[]) and desfeito_em is null
      order by importado_em desc`,
    [hashes],
  );

  for (const a of arquivos) {
    const doArquivo = itens.filter((i) => i.arquivo_id === a.arquivo_id);
    const datas = doArquivo.map((i) => i.data).sort();
    a.periodo = { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null };
    a.documento.periodo = a.documento.periodo_declarado?.inicio && a.documento.periodo_declarado?.fim
      ? a.documento.periodo_declarado : a.periodo;
    a.resumo = {
      total: doArquivo.length,
      novas: doArquivo.filter((i) => i.situacao === 'nova').length,
      duplicadas: doArquivo.filter((i) => i.situacao === 'duplicada').length,
      suspeitas: doArquivo.filter((i) => i.situacao === 'suspeita').length,
    };
    a.ja_importado = jaImportado.filter((j) => j.hash_arquivo === a.hash_arquivo);
  }

  const importaveis = itens.filter((i) => i.situacao !== 'duplicada');
  const resumo = {
    novas: itens.filter((i) => i.situacao === 'nova').length,
    duplicadas: itens.filter((i) => i.situacao === 'duplicada').length,
    suspeitas: itens.filter((i) => i.situacao === 'suspeita').length,
    total: itens.length,
    vinculos: {
      pagamentos_de_fatura: importaveis.filter((i) => i.vinculo?.tipo === 'pagamento_fatura').length,
      transferencias: importaveis.filter((i) => i.vinculo?.tipo === 'transferencia').length,
      estornos: importaveis.filter((i) => i.vinculo?.tipo === 'estorno').length,
    },
  };
  const naturezasContadas = {};
  for (const i of itens) naturezasContadas[i.natureza] = (naturezasContadas[i.natureza] ?? 0) + 1;

  const datas = itens.map((i) => i.data).sort();
  const primeiro = arquivos[0];
  const avisos = arquivos.flatMap((a) => (a.meta.avisos ?? []).map((x) => (arquivos.length > 1 ? `${a.arquivo}: ${x}` : x)));

  return {
    // Os campos de um arquivo só continuam no topo: a tela e os testes da
    // importação de um arquivo os leem assim.
    arquivo: arquivos.length === 1 ? primeiro.arquivo : `${arquivos.length} arquivos`,
    arquivo_id: primeiro.arquivo_id,
    hash_arquivo: primeiro.hash_arquivo,
    bytes: primeiro.bytes,
    arquivos,
    formato,
    conta: { conta_id: Number(conta.conta_id), nome: conta.nome, tipo: conta.tipo },
    resumo,
    totais: { arquivo: somar(itens), importaveis: somar(importaveis) },
    naturezas: naturezasContadas,
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    ...meses(itens),
    itens,
    requer_revisao: arquivos.some((a) => a.documento.pendencias.length),
    meta: { ...primeiro.meta, avisos },
    // Se este arquivo exato já foi importado antes, é sinal e não erro.
    ja_importado: jaImportado,
  };
}

/** Teto de arquivos numa importação só: doze meses e alguma folga. */
export const MAX_ARQUIVOS_POR_LOTE = 24;

export async function confirmarArquivos(db, { parametros, hashesAceitos, revisado, categoriaPadraoId, observacao }) {
  const previa = await previsualizar(db, parametros);
  if (previa.requer_revisao && revisado !== true) {
    throw new ErroDeDominio('revise os campos ilegíveis e as divergências antes de confirmar', { status: 409, campo: 'revisado' });
  }
  const disponiveis = new Set(previa.itens.filter((i) => i.situacao !== 'duplicada').map((i) => i.hash_dedupe));
  if (hashesAceitos.some((hash) => !disponiveis.has(hash))) {
    throw new ErroDeDominio('uma linha marcada mudou ou já foi importada. Gere a prévia de novo.', { status: 409, campo: 'hashes_aceitos' });
  }
  const categoriasPorHash = new Map(previa.itens.filter((i) => i.categoria_sugerida)
    .map((i) => [i.hash_dedupe, i.categoria_sugerida.categoriaId]));
  return confirmar(db, {
    formato: previa.formato, contaId: previa.conta.conta_id, arquivos: previa.arquivos, itens: previa.itens,
    hashesAceitos, categoriaPadraoId, observacao, escolhas: parametros.escolhas, categoriasPorHash,
  });
}

// ---------------------------------------------------------------------------
// Confirmação — atômica
// ---------------------------------------------------------------------------

const SQL_INSERIR = `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                         categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                         fitid, conciliado, observacao, lote_importacao_id, criado_em, atualizado_em,
                         fatura_id, parcela_numero, parcela_total, estorno_de_id, pagamento_de_fatura_id)
   values ($1, $2, $3, $4, $4, $5, $6, 0, $7, $8, $9, $10, $11, 0, '', $12, $13, $13, $14, $15, $16, $17, $18)
   returning transacao_id`;

/**
 * Grava o lote. `hashes` é a lista de `hash_dedupe` que EU marquei na tela.
 * Nada que não esteja nessa lista entra.
 *
 * Com vários arquivos, cada arquivo vira o SEU lote (e se desfaz sozinho), mas
 * todos entram na mesma transação: ou tudo, ou nada.
 *
 * `escolhas` é o que a pessoa decidiu sobre os vínculos, por hash:
 * `{ recusar: true }` para importar sem vínculo, ou `{ conta_id }` para dizer
 * qual cartão foi pago (ou de qual conta saiu o pagamento).
 */
export async function confirmar(db, {
  arquivo, formato, contaId, bytes = 0, hashArquivo = '', itens, hashesAceitos,
  categoriaPadraoId = null, observacao = '', arquivos = null, escolhas = {},
  hashDoChamador = false, categoriasPorHash = new Map(),
}) {
  const conta = await db.um('select * from contas where conta_id = $1', [Number(contaId)]);
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });
  const contaIdNum = Number(conta.conta_id);

  const aceitos = new Set(hashesAceitos ?? []);
  for (const item of itens ?? []) {
    if (aceitos.has(item.hash_dedupe) && item.duplicidade?.pendente) {
      throw new ErroDeDominio('confira se cada compra igual selecionada é distinta ou repetida', { status: 409, campo: 'escolhas' });
    }
  }
  /**
   * ⛔ NO MÁXIMO UM ITEM POR HASH (AUD-008, achado A11-01).
   *
   * Duas linhas idênticas no mesmo extrato (duas corridas de R$ 15,00 no mesmo
   * dia) têm o MESMO hash: a prévia marca a primeira `nova` e a cópia
   * `duplicada`. Filtrar só por hash trazia as duas de volta, a segunda violava
   * a unicidade e o extrato INTEIRO era recusado, com uma mensagem dizendo que
   * o lançamento "já existe" (ele não existia; estava repetido no arquivo).
   *
   * D7: ocorrências legítimas iguais agora têm hashes distintos e revisão
   * explícita. Esta guarda continua impedindo inserir duas vezes a MESMA
   * identidade, inclusive quando arquivos sobrepostos são enviados juntos.
   */
  const jaEscolhidos = new Set();
  const paraGravar = (itens ?? []).filter((i) => {
    if (!aceitos.has(i.hash_dedupe) || jaEscolhidos.has(i.hash_dedupe)) return false;
    jaEscolhidos.add(i.hash_dedupe);
    return true;
  });
  if (paraGravar.length === 0) throw new ErroDeDominio('nenhum lançamento selecionado para importar');

  // Os arquivos do lote. Sem a lista, é a importação de um arquivo só.
  const listaArquivos = Array.isArray(arquivos) && arquivos.length > 0
    ? arquivos.map((a) => ({
      arquivo_id: inteiro(a.arquivo_id),
      arquivo: limitarTexto(String(a.arquivo ?? a.nome ?? '').trim() || 'arquivo', 'nome', { rotulo: 'nome do arquivo', max: 255 }),
      hash_arquivo: String(a.hash_arquivo ?? ''),
      bytes: Number(a.bytes ?? 0) || 0,
    }))
    : [{ arquivo_id: null, arquivo, hash_arquivo: hashArquivo || itens?.[0]?.hash_arquivo || '', bytes }];
  if (listaArquivos.length > MAX_ARQUIVOS_POR_LOTE) {
    throw new ErroDeDominio(`no máximo ${MAX_ARQUIVOS_POR_LOTE} arquivos por importação`, { campo: 'arquivos' });
  }
  const arquivoDoItem = (i) => (listaArquivos.length === 1
    ? listaArquivos[0]
    : listaArquivos.find((a) => a.arquivo_id === inteiro(i.arquivo_id)) ?? null);
  for (const i of paraGravar) {
    if (!arquivoDoItem(i)) throw new ErroDeDominio('um lançamento marcado não pertence a nenhum dos arquivos', { campo: 'itens' });
  }

  const catPadrao = categoriaPadraoId ?? await idDeSistema(db, 'categoria_nao_categorizado_id');
  const catPagamento = await idDeSistema(db, 'categoria_pagamento_fatura_id');
  const catTransferencia = await idDeSistema(db, 'categoria_transferencia_id');
  const agora = new Date().toISOString();
  const hoje = hojeISO();
  const origem = formato === 'ofx' ? 'ofx' : formato;

  /**
   * ⛔ UMA transação para o lote inteiro. Falhou no meio, não sobra nada.
   *
   * ⚠️ Em Postgres ela é também o CAMINHO RÁPIDO, e não só a garantia de
   * atomicidade: fora dela, cada `insert` do laço abaixo custaria 4 idas de
   * rede (`begin`, `set_config`, o comando, `commit`). Um extrato de 500
   * linhas seriam 2000 viagens até `sa-east-1`. Dentro dela, o `begin` e o
   * `set_config` são pagos UMA vez (armadilha 59).
   */
  return transacao(db, async (b) => {
    // A unicidade por hash não basta para duas exportações com formatos
    // diferentes. Na mesma conta, a segunda confirmação reclassifica após a primeira.
    await b.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':importacao:' || $1, 0))", [String(contaIdNum)]);
    /**
     * ⛔ A classificação RODA DE NOVO aqui dentro. O corpo traz os itens da
     * prévia, mas quem decide duplicata e vínculo é o banco de agora: entre a
     * prévia e o clique pode ter entrado outro lote, e um vínculo apontado
     * pelo cliente nunca chega a tocar o lançamento de outra conta.
     */
    const lidos = paraGravar.map((i) => ({
      data: i.data,
      data_caixa: i.data_caixa ?? null,
      valor_centavos: Number(i.valor_centavos),
      descricao_original: String(i.descricao_original ?? ''),
      contraparte: i.contraparte ?? '',
      metodo: i.metodo ?? null,
      fitid: i.fitid ?? null,
      parcela_numero: inteiro(i.parcela_numero),
      parcela_total: inteiro(i.parcela_total),
      mes_fatura: i.mes_fatura_arquivo ?? null,
      arquivo_id: inteiro(i.arquivo_id),
      ocorrencia: i.ocorrencia,
      hash_arquivo: arquivoDoItem(i)?.hash_arquivo ?? i.hash_arquivo ?? '',
    }));
    for (const l of lidos) {
      if (!ehDataISO(l.data)) throw new ErroDeDominio('data inválida num lançamento marcado', { campo: 'itens' });
      if (!ehCentavosValidos(l.valor_centavos) || l.valor_centavos === 0) {
        throw new ErroDeDominio('valor inválido num lançamento marcado', { campo: 'itens' });
      }
      if (l.mes_fatura !== null && !ehMesISO(l.mes_fatura)) l.mes_fatura = null;
    }
    const atuais = await classificar(b, conta, lidos, origem, { escolhas });

    for (const [k, atual] of atuais.entries()) {
      /**
       * ⚠️ `hashDoChamador` é só para quem chama por dentro (a fatura confirmada
       * pelo Telegram), que tem a própria chave por mensagem e a própria trava
       * contra reenvio. A rota HTTP nunca liga esta opção.
       */
      if (hashDoChamador) {
        atual.hash_dedupe = paraGravar[k].hash_dedupe;
        if (atual.situacao === 'duplicada') atual.situacao = 'nova';
        continue;
      }
      if (atual.hash_dedupe !== paraGravar[k].hash_dedupe) {
        throw new ErroDeDominio('a prévia não confere com os lançamentos enviados; gere a prévia de novo', { status: 409 });
      }
      if (atual.situacao === 'duplicada') {
        throw new ErroDeDominio(
          `o lançamento de ${atual.data} (${atual.descricao_original}) já existe nesta conta. Nada foi importado.`,
          { status: 409 },
        );
      }
      if (atual.duplicidade?.pendente) {
        throw new ErroDeDominio('uma compra igual precisa de revisão antes de importar; gere a prévia de novo', { status: 409, campo: 'escolhas' });
      }
    }

    // Um lote por arquivo, com as contagens do arquivo inteiro.
    const lotes = new Map();
    for (const a of listaArquivos) {
      const doArquivo = (itens ?? []).filter((i) => listaArquivos.length === 1 || inteiro(i.arquivo_id) === a.arquivo_id);
      const marcados = atuais.filter((x, k) => arquivoDoItem(paraGravar[k]) === a);
      if (marcados.length === 0) continue;
      // A data que fica gravada: a parcela k>1 entra no mês da fatura dela.
      const datas = marcados.map((x) => x.data_gravada ?? x.data).sort();
      const r = await b.um(
        `insert into lotes_importacao (conta_id, arquivo, formato, bytes, hash_arquivo, importado_em,
                                       qtd_novas, qtd_duplicadas, qtd_suspeitas, periodo_inicio, periodo_fim, observacao)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         returning lote_id`,
        [
          contaIdNum, a.arquivo, origem, a.bytes, a.hash_arquivo, agora,
          marcados.length,
          doArquivo.filter((i) => i.situacao === 'duplicada').length,
          doArquivo.filter((i) => i.situacao === 'suspeita').length,
          datas[0], datas.at(-1), observacao,
        ],
      );
      lotes.set(a, { lote_id: Number(r.lote_id), arquivo: a.arquivo, gravadas: 0, periodo: { inicio: datas[0], fim: datas.at(-1) } });
    }

    const faturaCache = new Map();
    const faturaDe = async (cartao, mes) => {
      const chave = `${cartao.conta_id}:${mes}`;
      if (!faturaCache.has(chave)) {
        const fonte = cartao.conta_id === contaIdNum && (origem === 'pdf_fatura' || origem === 'csv_fatura') ? origem : 'derivada';
        faturaCache.set(chave, await garantirFatura(b, cartao.conta_id, mes, { fonte, hoje, conta: cartao }));
      }
      return faturaCache.get(chave);
    };
    const contaCompleta = async (id) => {
      const c = await contaPorId(b, Number(id));
      if (!c) throw new ErroDeDominio('conta do vínculo não encontrada', { status: 409 });
      return c;
    };
    const cartaoDestino = conta.tipo === 'cartao_credito' ? await contaCompleta(contaIdNum) : null;

    const idPorIndice = new Map();
    const contagem = { pagamentos_de_fatura: 0, transferencias: 0, estornos: 0 };

    for (const [k, i] of atuais.entries()) {
      const lote = lotes.get(arquivoDoItem(paraGravar[k]));
      const v = i.vinculo;

      let categoria = categoriaPadraoId ?? categoriasPorHash.get(i.hash_dedupe) ?? catPadrao;
      let estornoDe = null;
      let faturaId = null;
      let dataCaixa = i.data_caixa ?? null;
      let pagamento = null;

      if (i.natureza === 'pagamento_fatura') categoria = catPagamento;

      if (v?.tipo === 'pagamento_fatura') {
        const cartao = cartaoDestino ?? await contaCompleta(v.conta_id);
        const fatura = await faturaDe(cartao, v.mes_referencia);
        if (fatura.pagamento_transacao_id) {
          throw new ErroDeDominio(
            `a fatura ${v.mes_referencia} de ${cartao.nome} já tem pagamento registrado. Desmarque o vínculo ou desfaça o pagamento.`,
            { status: 409 },
          );
        }
        pagamento = { cartao, fatura };
      } else if (v?.tipo === 'transferencia') {
        categoria = catTransferencia;
      } else if (v?.tipo === 'estorno') {
        estornoDe = v.transacao_id ?? idPorIndice.get(v.indice) ?? null;
        if (estornoDe) {
          const original = await b.um('select categoria_id from transacoes where transacao_id = $1', [estornoDe]);
          if (original?.categoria_id) categoria = Number(original.categoria_id);
        }
      }

      if (cartaoDestino && i.mes_fatura && i.natureza !== 'pagamento_fatura') {
        const fatura = await faturaDe(cartaoDestino, i.mes_fatura);
        faturaId = fatura.fatura_id;
        dataCaixa = fatura.data_vencimento;
      }

      let id;
      try {
        const r = await b.um(SQL_INSERIR, [
          contaIdNum, i.data_gravada ?? i.data, dataCaixa, i.descricao_original, i.valor_centavos, categoria,
          i.contraparte ?? '', i.metodo ?? null, origem, i.hash_dedupe, i.fitid ?? null,
          lote.lote_id, agora, faturaId, i.parcela_numero, i.parcela_total, estornoDe,
          pagamento ? pagamento.fatura.fatura_id : null,
        ]);
        id = Number(r.transacao_id);
      } catch (e) {
        // ⛔ O SQLSTATE, e não a MENSAGEM: o Postgres diz "duplicate key value
        // violates unique constraint", e casar texto do SQLite nunca pegaria.
        // Corrida com outra importação: meia importação é pior que nenhuma.
        if (e.code === '23505') {
          throw new ErroDeDominio(
            `o lançamento de ${i.data} (${i.descricao_original}) já existe nesta conta. Nada foi importado.`,
            { status: 409 },
          );
        }
        if (e.code === '23514') {
          throw new ErroDeDominio(
            `o lançamento de ${i.data} (${i.descricao_original}) tem um dado que o banco recusa. Nada foi importado.`,
            { campo: 'itens' },
          );
        }
        throw e;
      }
      idPorIndice.set(i.indice, id);
      lote.gravadas += 1;

      if (pagamento) {
        // A outra perna: a entrada no cartão (ou a saída da conta que pagou).
        // Ela é deste lote também, e por isso sai junto ao desfazer.
        const { cartao, fatura } = pagamento;
        let outraId;
        if (v.transacao_id) {
          // A perna órfã que o outro lado deixou: completa o pagamento, se
          // ainda estiver solta AGORA.
          const r = await b.executar(
            `update transacoes set transferencia_par_id = $1, pagamento_de_fatura_id = $2, atualizado_em = $3
              where transacao_id = $4 and conta_id = $5 and transferencia_par_id is null and categoria_id = $6`,
            [id, fatura.fatura_id, agora, Number(v.transacao_id), Number(v.conta_id), catPagamento],
          );
          if (r.linhas !== 1) {
            throw new ErroDeDominio('a outra perna do pagamento mudou desde a prévia; gere a prévia de novo', { status: 409 });
          }
          outraId = Number(v.transacao_id);
        } else {
          const outraContaId = cartaoDestino ? Number(v.conta_id) : cartao.conta_id;
          const descricao = `Pagamento da fatura ${fatura.mes_referencia} — ${cartao.nome}`;
          const hash = hashDedupe({
            contaId: outraContaId, data: i.data, valorCentavos: -i.valor_centavos,
            descricaoOriginal: descricao, nonce: crypto.randomUUID(),
          });
          const r = await b.um(SQL_INSERIR, [
            outraContaId, i.data, null, descricao, -i.valor_centavos, catPagamento,
            '', i.metodo ?? null, origem, hash, null, lote.lote_id, agora, null, null, null, null,
            fatura.fatura_id,
          ]);
          outraId = Number(r.transacao_id);
        }
        // As duas pernas apontam uma para a outra (a órfã já aponta, e repetir é inofensivo).
        await b.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2', [id, outraId]);
        await b.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2', [outraId, id]);

        // `pagamento_transacao_id` aponta a perna da CONTA, como em
        // `registrarPagamento`; o status é recalculado na leitura das faturas.
        const pernaDaConta = cartaoDestino ? outraId : id;
        const valor = Math.abs(i.valor_centavos);
        const cheia = await b.um('select total_centavos from v_faturas where fatura_id = $1', [fatura.fatura_id]);
        const status = statusDeFatura(fatura.mes_referencia, Number(cartao.dia_fechamento), {
          hoje, quitada: valor >= Math.abs(Number(cheia?.total_centavos ?? 0)),
        });
        await b.executar(
          `update faturas set pagamento_transacao_id = $1, total_pago_centavos = $2, status = $3, atualizado_em = $4
            where fatura_id = $5`,
          [pernaDaConta, valor, status, agora, fatura.fatura_id],
        );
        fatura.pagamento_transacao_id = pernaDaConta;
        contagem.pagamentos_de_fatura += 1;
      } else if (v?.tipo === 'transferencia') {
        // ⛔ A outra perna só é pareada se ainda estiver solta AGORA.
        const r = await b.executar(
          `update transacoes set transferencia_par_id = $1, atualizado_em = $2
            where transacao_id = $3 and conta_id <> $4 and transferencia_par_id is null`,
          [id, agora, v.transacao_id, contaIdNum],
        );
        if (r.linhas !== 1) {
          throw new ErroDeDominio('a outra perna da transferência mudou desde a prévia; gere a prévia de novo', { status: 409 });
        }
        await b.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2', [v.transacao_id, id]);
        contagem.transferencias += 1;
      } else if (estornoDe) {
        contagem.estornos += 1;
      }
    }

    const resultado = [...lotes.values()];
    for (const lote of resultado) {
      await b.executar('update lotes_importacao set qtd_novas = $1 where lote_id = $2', [lote.gravadas, lote.lote_id]);
      await registrar(b, {
        entidade: 'lote_importacao',
        entidadeId: lote.lote_id,
        acao: 'importar',
        depois: { arquivo: lote.arquivo, formato: origem, conta: conta.nome, gravadas: lote.gravadas, periodo: lote.periodo },
        contexto: `importação de ${lote.arquivo}`,
      });
    }

    const gravadas = resultado.reduce((s, l) => s + l.gravadas, 0);
    return {
      lote_id: resultado[0].lote_id,
      lotes: resultado,
      gravadas,
      arquivo: resultado.length === 1 ? resultado[0].arquivo : `${resultado.length} arquivos`,
      conta: conta.nome,
      vinculos: contagem,
    };
  });
}

// ---------------------------------------------------------------------------
// Reversão
// ---------------------------------------------------------------------------

export async function listarLotes(db, { limite = 50 } = {}) {
  return db.todos(
    `select l.*, c.nome as conta_nome,
            (select count(*)::int from transacoes t where t.lote_importacao_id = l.lote_id) as transacoes_atuais
       from lotes_importacao l
       join contas c on c.conta_id = l.conta_id
      order by l.lote_id desc limit $1`,
    [limite],
  );
}

/**
 * Desfaz um lote inteiro (secao 7.3: "reversível com um clique").
 *
 * Lançamentos EDITADOS por mim depois da importação são preservados de
 * propósito: apagá-los descartaria trabalho manual que a importação não fez.
 * A resposta diz quantos foram mantidos e por quê.
 *
 * Etapa 3: o lote pode ter criado vínculos, e desfazer devolve cada um:
 *  - o pagamento de fatura sai com as DUAS pernas (as duas são do lote) e a
 *    fatura volta a ficar sem pagamento. Se uma das pernas foi editada, as duas
 *    ficam, porque meia transferência quebraria a regra 6.3;
 *  - a transferência pareada com um lançamento de outra conta solta o par:
 *    a outra perna fica, sem vínculo;
 *  - um estorno de outro lote que apontava uma compra deste perde a referência.
 */
export async function desfazer(db, loteId) {
  return transacao(db, async (b) => {
  const inicial = await b.um('select conta_id from lotes_importacao where lote_id = $1', [Number(loteId)]);
  if (!inicial) throw new ErroDeDominio('lote não encontrado', { status: 404 });
  await b.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':importacao:' || $1, 0))", [String(inicial.conta_id)]);
  const lote = await b.um('select * from lotes_importacao where lote_id = $1 for update', [Number(loteId)]);
  if (!lote) throw new ErroDeDominio('lote não encontrado', { status: 404 });
  if (lote.desfeito_em) throw new ErroDeDominio('este lote já foi desfeito', { status: 409 });
  const idLote = Number(lote.lote_id);

    const transacoes = (await b.todos('select * from transacoes where lote_importacao_id = $1 order by transacao_id for update', [idLote]))
      .map((t) => ({
        ...t,
        transacao_id: Number(t.transacao_id),
        transferencia_par_id: inteiro(t.transferencia_par_id),
        pagamento_de_fatura_id: inteiro(t.pagamento_de_fatura_id),
        categoria_manual: Number(t.categoria_manual),
        conciliado: Number(t.conciliado),
      }));
    const doLote = new Map(transacoes.map((t) => [t.transacao_id, t]));

    const editada = (t) => t.categoria_manual === 1
      || t.conciliado === 1
      || t.descricao !== t.descricao_original
      || t.observacao !== '';
    const preservar = new Set(transacoes.filter(editada).map((t) => t.transacao_id));
    // As duas pernas de um pagamento ficam ou saem juntas.
    for (const t of transacoes) {
      if (t.pagamento_de_fatura_id === null || t.transferencia_par_id === null) continue;
      if (preservar.has(t.transacao_id) || preservar.has(t.transferencia_par_id)) {
        preservar.add(t.transacao_id);
        if (doLote.has(t.transferencia_par_id)) preservar.add(t.transferencia_par_id);
      }
    }

    const agora = new Date().toISOString();
    const hoje = hojeISO();
    const preservadas = [];
    const sair = transacoes.filter((t) => !preservar.has(t.transacao_id));
    const idsSair = sair.map((t) => t.transacao_id);

    for (const t of transacoes) {
      if (!preservar.has(t.transacao_id)) continue;
      preservadas.push({ transacao_id: t.transacao_id, descricao: t.descricao });
      await b.executar(
        'update transacoes set lote_importacao_id = null, atualizado_em = $1 where transacao_id = $2',
        [agora, t.transacao_id],
      );
    }

    let pagamentosDesfeitos = 0;
    let paresSoltos = 0;
    if (idsSair.length > 0) {
      // ⛔ Os ponteiros soltam ANTES do DELETE: as FKs são RESTRICT.
      //
      // A perna de fora do lote que ele pareou volta a ficar solta. Se era a
      // perna órfã de um pagamento, ela deixa de apontar a fatura, e a fatura
      // perde o pagamento: um pagamento de uma perna só seria despesa solta.
      const parceiras = (await b.todos(
        `select transacao_id, pagamento_de_fatura_id from transacoes
          where transferencia_par_id = any($1::bigint[]) and not (transacao_id = any($1::bigint[]))`,
        [idsSair],
      )).map((t) => ({ transacao_id: Number(t.transacao_id), pagamento: inteiro(t.pagamento_de_fatura_id) }));
      const pernasDeFatura = [...idsSair, ...parceiras.filter((p) => p.pagamento !== null).map((p) => p.transacao_id)];
      const faturasPagas = await b.todos(
        `select f.fatura_id, f.mes_referencia, c.dia_fechamento
           from faturas f join contas c on c.conta_id = f.conta_id
          where f.pagamento_transacao_id = any($1::bigint[])`,
        [pernasDeFatura],
      );
      for (const f of faturasPagas) {
        await b.executar(
          `update faturas set pagamento_transacao_id = null, total_pago_centavos = 0, status = $1, atualizado_em = $2
            where fatura_id = $3`,
          [statusDeFatura(f.mes_referencia, Number(f.dia_fechamento), { hoje }), agora, Number(f.fatura_id)],
        );
        pagamentosDesfeitos += 1;
      }
      for (const p of parceiras) {
        await b.executar(
          `update transacoes set transferencia_par_id = null, pagamento_de_fatura_id = null, atualizado_em = $2
            where transacao_id = $1`,
          [p.transacao_id, agora],
        );
      }
      paresSoltos = parceiras.length;
      await b.executar(
        'update transacoes set estorno_de_id = null, atualizado_em = $2 where estorno_de_id = any($1::bigint[])',
        [idsSair, agora],
      );
      await b.executar('update transacoes set transferencia_par_id = null where transacao_id = any($1::bigint[])', [idsSair]);
      await b.executar('delete from transacao_tags where transacao_id = any($1::bigint[])', [idsSair]);
      await b.executar('delete from transacoes where transacao_id = any($1::bigint[])', [idsSair]);
    }

    await b.executar(
      'update lotes_importacao set desfeito_em = $1 where lote_id = $2',
      [agora, idLote],
    );

    await registrar(b, {
      entidade: 'lote_importacao',
      entidadeId: idLote,
      acao: 'desfazer',
      antes: { arquivo: lote.arquivo, qtd_novas: lote.qtd_novas },
      depois: { removidas: idsSair.length, preservadas: preservadas.length, pagamentos_desfeitos: pagamentosDesfeitos, pares_soltos: paresSoltos },
      contexto: `desfazer importação de ${lote.arquivo}`,
    });

    return {
      lote_id: idLote,
      removidas: idsSair.length,
      preservadas,
      pagamentos_desfeitos: pagamentosDesfeitos,
      pares_soltos: paresSoltos,
      aviso: preservadas.length
        ? `${preservadas.length} lançamento(s) foram mantidos porque você os editou depois de importar. Eles perderam o vínculo com o lote.`
        : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Perfis de mapeamento
// ---------------------------------------------------------------------------

export async function listarPerfis(db) {
  const linhas = await db.todos('select * from perfis_importacao order by nome');
  return linhas.map((p) => ({ ...p, mapeamento: JSON.parse(p.mapeamento) }));
}

export async function salvarPerfil(db, { nome, formato, delimitador, mapeamento, temCabecalho, formatoData, encoding, assinatura }) {
  const n = limitarTexto(String(nome ?? '').trim(), 'nome', { rotulo: 'nome do perfil' });
  if (!n) throw new ErroDeDominio('nome do perfil é obrigatório', { campo: 'nome' });

  const existente = await db.um('select perfil_id from perfis_importacao where nome = $1', [n]);
  const args = [formato, delimitador ?? ',', JSON.stringify(mapeamento ?? {}), temCabecalho ? 1 : 0,
    formatoData ?? 'auto', encoding ?? 'auto', assinatura ?? ''];

  if (existente) {
    await db.executar(
      `update perfis_importacao set formato = $1, delimitador = $2, mapeamento = $3, tem_cabecalho = $4,
                                    formato_data = $5, encoding = $6, assinatura = $7, usado_em = $8
        where perfil_id = $9`,
      [...args, new Date().toISOString(), existente.perfil_id],
    );
    return { perfil_id: existente.perfil_id, atualizado: true };
  }

  const r = await db.um(
    `insert into perfis_importacao (nome, formato, delimitador, mapeamento, tem_cabecalho, formato_data, encoding, assinatura, criado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning perfil_id`,
    [n, ...args, new Date().toISOString()],
  );
  return { perfil_id: Number(r.perfil_id), atualizado: false };
}

export async function perfilPorAssinatura(db, assinatura) {
  if (!assinatura) return null;
  const p = await db.um(
    'select * from perfis_importacao where assinatura = $1 order by usado_em desc limit 1',
    [assinatura],
  );
  return p ? { ...p, mapeamento: JSON.parse(p.mapeamento) } : null;
}

export { assinaturaCsv };
