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
import { hashDedupe, semelhanca, normalizarDescricao } from '../importadores/dedupe.mjs';
import { lerOfx } from '../importadores/ofx.mjs';
import { lerCsv, proporMapeamento, aplicar, assinatura as assinaturaCsv } from '../importadores/csv.mjs';
import { lerPdfFatura } from '../importadores/pdf-fatura.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { diffDias } from '../core/datas.mjs';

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
  if (ext === '.pdf') return 'pdf_fatura';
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
  const lido = lerCsv(arq.conteudo, { delimitador });
  const proposta = proporMapeamento(lido.linhas, { temCabecalho });
  return {
    arquivo_id: Number(arq.arquivo_id),
    arquivo: arq.nome,
    ...lido,
    linhas: undefined,
    totalLinhas: lido.linhas.length,
    ...proposta,
  };
}

// ---------------------------------------------------------------------------
// Pré-visualização
// ---------------------------------------------------------------------------

/**
 * Classifica cada lançamento em `nova`, `duplicada` ou `suspeita`.
 *
 *  - duplicada: hash idêntico já existe na conta. Bloqueada (o banco também
 *    recusaria, mas aqui o motivo fica legível).
 *  - suspeita: não é idêntica, mas tem mesmo valor, data a até 3 dias e
 *    descrição parecida. Vai para a coluna "você decide".
 */
/**
 * Classifica lançamentos LIDOS contra o que já existe na conta: `nova`,
 * `duplicada` ou `suspeita`.
 *
 * Vive separada porque tinha DOIS consumidores: a importação por arquivo (OFX,
 * CSV, PDF) e a sincronização com a Pluggy. **Hoje tem um** — a Pluggy saiu do
 * produto na Fase L (ADR-0054), e `grep -rn "classificar" src/` confirma que o
 * único chamador restante é a importação por arquivo, neste mesmo módulo.
 *
 * Fica separada mesmo assim, e a razão mudou de "dois chamadores" para "um
 * contrato": a restrição 2.9 do briefing exige que TUDO que vira lançamento
 * passe pela mesma pré-visualização e pelo mesmo dedupe. Uma fonte nova
 * qualquer — e o assistente de entrada já é uma, por outro caminho — encontra
 * a porta pronta em vez de nascer com um dedupe próprio.
 *
 * `lidos` é a forma normalizada que todo importador produz:
 * `{ data, valor_centavos, descricao_original, fitid?, metodo?, ... }`.
 */
export async function classificar(db, conta, lidos, origem) {
  // ⛔ UMA consulta, e o índice montado em memória. Já era assim em SQLite, e
  // em Postgres passou a ser obrigatório: uma consulta POR ITEM custaria 4
  // idas de rede cada (armadilha 59), e um extrato de um ano tem centenas.
  const existentes = await db.todos(
    'select transacao_id, data, valor_centavos, descricao_original, hash_dedupe, fitid from transacoes where conta_id = $1',
    [conta.conta_id],
  );
  const porHash = new Map(existentes.map((t) => [t.hash_dedupe, t]));
  const porValor = new Map();
  for (const t of existentes) {
    const chave = String(t.valor_centavos);
    if (!porValor.has(chave)) porValor.set(chave, []);
    porValor.get(chave).push(t);
  }

  const vistosNoLote = new Map();

  return lidos.map((l, i) => {
    const hash = hashDedupe({
      contaId: conta.conta_id,
      data: l.data,
      valorCentavos: l.valor_centavos,
      descricaoOriginal: l.descricao_original,
      fitid: l.fitid ?? null,
    });

    let situacao = 'nova';
    let motivo = '';
    let conflito = null;

    if (porHash.has(hash)) {
      situacao = 'duplicada';
      const t = porHash.get(hash);
      motivo = l.fitid ? `FITID ${l.fitid} já importado` : 'mesma conta, data, valor e descrição já existem';
      conflito = { transacao_id: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos, descricao: t.descricao_original };
    } else if (vistosNoLote.has(hash)) {
      situacao = 'duplicada';
      motivo = `linha repetida dentro do próprio lote (igual à linha ${vistosNoLote.get(hash) + 1})`;
    } else {
      const candidatos = porValor.get(String(l.valor_centavos)) ?? [];
      for (const t of candidatos) {
        const dias = Math.abs(diffDias(t.data, l.data));
        if (dias > 3) continue;
        const sem = semelhanca(t.descricao_original, l.descricao_original);
        if (sem >= 0.55) {
          situacao = 'suspeita';
          motivo = `parecido com um lançamento de ${t.data} (${Math.round(sem * 100)}% de semelhança, ${dias} dia(s) de diferença)`;
          conflito = { transacao_id: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos, descricao: t.descricao_original };
          break;
        }
      }
    }

    vistosNoLote.set(hash, i);

    return {
      indice: i,
      situacao,
      motivo,
      conflito,
      hash_dedupe: hash,
      data: l.data,
      data_caixa: l.data_caixa ?? null,
      valor_centavos: l.valor_centavos,
      descricao_original: l.descricao_original,
      descricao_normalizada: normalizarDescricao(l.descricao_original),
      contraparte: l.contraparte ?? '',
      metodo: l.metodo ?? null,
      fitid: l.fitid ?? null,
      parcela_numero: l.parcela_numero ?? null,
      parcela_total: l.parcela_total ?? null,
      origem,
    };
  });
}

export async function previsualizar(db, {
  arquivoId, contaId, formato, mapeamento = null, temCabecalho = true,
  delimitador = null, formatoData = 'auto', inverterSinal = false, mesReferencia = null,
  agora = new Date(),
}) {
  const conta = await db.um('select * from contas where conta_id = $1', [Number(contaId)]);
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });

  const arq = await arquivoPorId(db, arquivoId, { agora });
  const buffer = arq.conteudo;
  const arquivo = arq.nome;
  // ⚠️ Já calculado no upload, e por isso NÃO recalculado aqui. Recalcular a
  // cada prévia daria a mesma resposta gastando CPU — e abriria a chance de os
  // dois cálculos divergirem um dia, que é o defeito caro: o dedupe passaria a
  // depender de qual dos dois caminhos gravou a linha.
  const hashArquivo = arq.hash_arquivo;

  let lidos;
  let meta = {};

  if (formato === 'ofx') {
    const r = lerOfx(buffer);
    lidos = r.lancamentos;
    meta = { dialeto: r.dialeto, encoding: r.encoding, conta_do_arquivo: r.conta, saldo: r.saldo, avisos: r.avisos, periodo: r.periodo };
  } else if (formato === 'csv_conta' || formato === 'csv_fatura') {
    const lido = lerCsv(buffer, { delimitador });
    const mapa = mapeamento ?? proporMapeamento(lido.linhas, { temCabecalho }).mapeamento;
    const r = aplicar(lido.linhas, { mapeamento: mapa, temCabecalho, formatoData, inverterSinal });
    lidos = r.lancamentos;
    meta = { encoding: lido.encoding, delimitador: lido.delimitador, rejeitadas: r.rejeitadas, periodo: r.periodo, assinatura: lido.assinatura, mapeamento: mapa };
  } else if (formato === 'pdf_fatura') {
    const r = lerPdfFatura(buffer, { mesReferencia });
    lidos = r.lancamentos;
    meta = { periodo: r.periodo, avisos: r.avisos, mesReferencia: r.mesReferencia, confianca: r.confianca };
  } else {
    throw new ErroDeDominio(`formato "${formato}" não suportado`, { campo: 'formato' });
  }

  const origem = formato === 'ofx' ? 'ofx' : formato;
  const itens = await classificar(db, conta, lidos, origem);
  const resumo = {
    novas: itens.filter((i) => i.situacao === 'nova').length,
    duplicadas: itens.filter((i) => i.situacao === 'duplicada').length,
    suspeitas: itens.filter((i) => i.situacao === 'suspeita').length,
    total: itens.length,
  };

  const datas = itens.map((i) => i.data).sort();

  return {
    arquivo,
    arquivo_id: Number(arq.arquivo_id),
    formato,
    conta: { conta_id: conta.conta_id, nome: conta.nome, tipo: conta.tipo },
    hash_arquivo: hashArquivo,
    bytes: buffer.length,
    resumo,
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    itens,
    meta,
    // Se este arquivo exato já foi importado antes, é sinal e não erro.
    ja_importado: await db.todos(
      'select lote_id, importado_em, qtd_novas from lotes_importacao where hash_arquivo = $1 and desfeito_em is null',
      [hashArquivo],
    ),
  };
}

// ---------------------------------------------------------------------------
// Confirmação — atômica
// ---------------------------------------------------------------------------

/**
 * Grava o lote. `hashes` é a lista de `hash_dedupe` que EU marquei na tela.
 * Nada que não esteja nessa lista entra.
 */
export async function confirmar(db, {
  arquivo, formato, contaId, bytes = 0, hashArquivo = '', itens, hashesAceitos,
  categoriaPadraoId = null, observacao = '',
}) {
  const conta = await db.um('select * from contas where conta_id = $1', [Number(contaId)]);
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });

  const aceitos = new Set(hashesAceitos ?? []);
  /**
   * ⛔ NO MÁXIMO UM ITEM POR HASH (AUD-008, achado A11-01).
   *
   * Duas linhas idênticas no mesmo extrato (duas corridas de R$ 15,00 no mesmo
   * dia) têm o MESMO hash: a prévia marca a primeira `nova` e a cópia
   * `duplicada`. Filtrar só por hash trazia as duas de volta, a segunda violava
   * a unicidade e o extrato INTEIRO era recusado, com uma mensagem dizendo que
   * o lançamento "já existe" (ele não existia; estava repetido no arquivo).
   *
   * ⚠️ A segunda corrida legítima continua sem entrar pela importação: o hash
   * por campos a declara duplicada. Fazer a ordem de ocorrência entrar no hash
   * é decisão do dono (D-7 da triagem), e não é tomada aqui.
   */
  const jaEscolhidos = new Set();
  const paraGravar = itens.filter((i) => {
    if (!aceitos.has(i.hash_dedupe) || jaEscolhidos.has(i.hash_dedupe)) return false;
    jaEscolhidos.add(i.hash_dedupe);
    return true;
  });
  if (paraGravar.length === 0) throw new ErroDeDominio('nenhum lançamento selecionado para importar');

  const catPadrao = categoriaPadraoId ?? await idDeSistema(db, 'categoria_nao_categorizado_id');
  const agora = new Date().toISOString();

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
    const datas = paraGravar.map((i) => i.data).sort();
    const r = await b.um(
      `insert into lotes_importacao (conta_id, arquivo, formato, bytes, hash_arquivo, importado_em,
                                     qtd_novas, qtd_duplicadas, qtd_suspeitas, periodo_inicio, periodo_fim, observacao)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       returning lote_id`,
      [
        conta.conta_id, arquivo, formato === 'ofx' ? 'ofx' : formato, bytes, hashArquivo, agora,
        paraGravar.length,
        itens.filter((i) => i.situacao === 'duplicada').length,
        itens.filter((i) => i.situacao === 'suspeita').length,
        datas[0] ?? null, datas.at(-1) ?? null, observacao,
      ],
    );
    const loteId = Number(r.lote_id);

    // ⚠️ Não existe mais um objeto "statement preparado" reusável: `banco.mjs`
    // expõe consulta por chamada, e o `pg` já reaproveita o plano do lado do
    // servidor. O SQL fica numa constante para que o laço não o remonte.
    const SQL_INSERIR = `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                             categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                             fitid, conciliado, observacao, lote_importacao_id, criado_em, atualizado_em)
       values ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12, 0, '', $13, $14, $15)`;

    let gravadas = 0;
    for (const i of paraGravar) {
      try {
        await b.executar(SQL_INSERIR, [
          conta.conta_id, i.data, i.data_caixa ?? null, i.descricao_original, i.descricao_original,
          i.valor_centavos, catPadrao, i.contraparte ?? '', i.metodo ?? null, i.origem,
          i.hash_dedupe, i.fitid ?? null, loteId, agora, agora,
        ]);
        gravadas += 1;
      } catch (e) {
        // ⛔ O SQLSTATE, e não a MENSAGEM. A versão anterior casava
        // `/UNIQUE/i` contra `e.message`, que era texto do SQLite. O Postgres
        // diz "duplicate key value violates unique constraint" — sem a
        // palavra UNIQUE em maiúscula isolada —, então o teste de substring
        // passaria a NUNCA casar: a duplicata viraria erro 500 cru em vez da
        // mensagem que explica o que aconteceu.
        if (e.code === '23505') {
          // Corrida com outra importação, ou marcação de suspeita que era
          // duplicata mesmo. Abortar o lote inteiro é o comportamento certo:
          // meia importação é pior que nenhuma.
          throw new ErroDeDominio(
            `o lançamento de ${i.data} (${i.descricao_original}) já existe nesta conta. Nada foi importado.`,
            { status: 409 },
          );
        }
        throw e;
      }
    }

    await b.executar('update lotes_importacao set qtd_novas = $1 where lote_id = $2', [gravadas, loteId]);

    await registrar(b, {
      entidade: 'lote_importacao',
      entidadeId: loteId,
      acao: 'importar',
      depois: { arquivo, formato, conta: conta.nome, gravadas, periodo: { inicio: datas[0], fim: datas.at(-1) } },
      contexto: `importação de ${arquivo}`,
    });

    return { lote_id: loteId, gravadas, arquivo, conta: conta.nome };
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
 */
export async function desfazer(db, loteId) {
  const lote = await db.um('select * from lotes_importacao where lote_id = $1', [Number(loteId)]);
  if (!lote) throw new ErroDeDominio('lote não encontrado', { status: 404 });
  if (lote.desfeito_em) throw new ErroDeDominio('este lote já foi desfeito', { status: 409 });

  return transacao(db, async (b) => {
    const transacoes = await b.todos('select * from transacoes where lote_importacao_id = $1', [lote.lote_id]);

    const preservadas = [];
    const removidas = [];

    for (const t of transacoes) {
      const foiEditada = t.categoria_manual === 1
        || t.conciliado === 1
        || t.descricao !== t.descricao_original
        || t.observacao !== ''
        || t.transferencia_par_id !== null;

      if (foiEditada) {
        preservadas.push({ transacao_id: t.transacao_id, descricao: t.descricao });
        await b.executar(
          'update transacoes set lote_importacao_id = null, atualizado_em = $1 where transacao_id = $2',
          [new Date().toISOString(), t.transacao_id],
        );
        continue;
      }
      await b.executar('delete from transacao_tags where transacao_id = $1', [t.transacao_id]);
      await b.executar('delete from transacoes where transacao_id = $1', [t.transacao_id]);
      removidas.push(t.transacao_id);
    }

    await b.executar(
      'update lotes_importacao set desfeito_em = $1 where lote_id = $2',
      [new Date().toISOString(), lote.lote_id],
    );

    await registrar(b, {
      entidade: 'lote_importacao',
      entidadeId: lote.lote_id,
      acao: 'desfazer',
      antes: { arquivo: lote.arquivo, qtd_novas: lote.qtd_novas },
      depois: { removidas: removidas.length, preservadas: preservadas.length },
      contexto: `desfazer importação de ${lote.arquivo}`,
    });

    return {
      lote_id: lote.lote_id,
      removidas: removidas.length,
      preservadas,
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
