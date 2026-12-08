/**
 * entrada.mjs — a caixa de entrada do assistente.
 *
 * O caminho de uma mensagem é: CHEGA → é interpretada → espera → vira
 * lançamento. As quatro etapas são separadas por decisão, não por acaso:
 *
 *   · `receber` grava a mensagem CRUA e só depois interpreta. Se o parser
 *     mudar amanhã (ou eu ligar a IA), a mensagem original continua lá para
 *     ser reinterpretada. Interpretar antes de gravar perderia o que não foi
 *     entendido — justamente o material que serve para melhorar a leitura;
 *
 *   · `confirmar` é a ÚNICA porta para `transacoes`, e ela não escreve SQL
 *     nenhum: chama `transacoes.criar`, com as mesmas validações, o mesmo
 *     dedupe e o mesmo log de auditoria de um lançamento digitado à mão. Um
 *     INSERT próprio aqui seria uma segunda porta com regras próprias, que é
 *     como um app financeiro passa a ter dois totais diferentes;
 *
 *   · a mensagem NÃO é apagada ao virar lançamento. Ela fica com
 *     `transacao_id` — é o extrato de onde aquele número veio.
 *
 * A `origem` da transação criada é `'manual'`, e não uma origem nova. O motivo
 * está na migration 010: mudar o CHECK de `transacoes.origem` exigiria
 * recriar a tabela central do app. A procedência fica nesta tabela e no
 * `contexto` do log de auditoria.
 */
import { transacao } from '../core/banco.mjs';
import { agoraISO, ehDataISO, hojeISO } from '../core/datas.mjs';
import { ErroDeDominio } from './contas.mjs';
import { interpretar, normalizar } from './interpretar.mjs';
import { categorizar, aprender } from './categorizar.mjs';
import * as transacoes from './transacoes.mjs';
import * as parcelamentos from './parcelamentos.mjs';
import { createHash } from 'node:crypto';
import { guardarPrevia, lerPrevia, MAX_COMPRAS, PREFACIO_PREVIA } from './comprovantes.mjs';
import { confirmar as confirmarImportacao } from './importacao.mjs';
import { faturaDaCompra, garantirFatura } from './faturas.mjs';

export const SITUACOES = ['pendente', 'lancada', 'descartada', 'erro'];
export const CANAIS = ['telegram', 'whatsapp', 'instagram', 'manual'];

const CONTEXTO = 'assistente';
const NOMES_DOS_CANAIS = { telegram: 'Telegram', whatsapp: 'WhatsApp', instagram: 'Instagram' };

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

export async function configuracao(db) {
  const linhas = await db.todos("select chave, valor from configuracoes where chave like 'assistente_%'");
  const c = Object.fromEntries(linhas.map((l) => [l.chave, l.valor]));
  return {
    ativo: c.assistente_ativo === '1',
    ia: c.assistente_ia === '1',
    lancarDireto: c.assistente_lancar_direto === '1',
    contaPadraoId: c.assistente_conta_padrao ? Number(c.assistente_conta_padrao) : null,
  };
}

/**
 * Conta de destino da mensagem.
 *
 * Ordem: o que a mensagem disser ("no nubank") → a conta padrão dos ajustes →
 * a única conta corrente, se houver só uma. Fora disso devolve `null`, e a
 * mensagem espera na caixa de entrada em vez de escolher sozinha: lançar na
 * conta errada é pior do que não lançar, porque o saldo das DUAS fica errado.
 */
export async function escolherConta(db, texto, { contaPadraoId = null } = {}) {
  const t = normalizar(texto);
  const contas = await db.todos('select conta_id, nome, tipo from contas where arquivada = 0');

  let achada = null;
  for (const c of contas) {
    const nome = normalizar(c.nome);
    if (nome.length < 3 || !t.includes(nome)) continue;
    if (!achada || nome.length > normalizar(achada.nome).length) achada = c;
  }
  if (achada) return { contaId: achada.conta_id, motivo: 'mensagem' };

  if (contaPadraoId && contas.some((c) => c.conta_id === contaPadraoId)) {
    return { contaId: contaPadraoId, motivo: 'padrao' };
  }

  const correntes = contas.filter((c) => c.tipo === 'conta_corrente');
  if (correntes.length === 1) return { contaId: correntes[0].conta_id, motivo: 'unica' };

  return { contaId: null, motivo: 'indefinida' };
}

// ---------------------------------------------------------------------------
// Recebimento
// ---------------------------------------------------------------------------

/**
 * Grava uma mensagem e a interpreta.
 *
 * `origemMsgId` é a chave de deduplicação e é OBRIGATÓRIA: o Telegram
 * reentrega o mesmo update quando o `getUpdates` cai antes do ack, e sem esta
 * chave cada queda de conexão viraria um lançamento duplicado.
 *
 * Reentrega devolve a linha que já existia, com `duplicada: true`. Não é erro:
 * é o comportamento correto, e quem chama precisa saber para não responder
 * "lançado!" duas vezes no chat.
 */
export async function receber(db, {
  canal = 'telegram', origemMsgId, remetente = '', tipo = 'texto',
  texto = '', leitura = '', leitor = 'regras', anexo = '',
  hoje = hojeISO(), previa = null, exigirConfirmacao = false,
} = {}) {
  if (!CANAIS.includes(canal)) throw new ErroDeDominio('canal desconhecido', { campo: 'canal' });
  if (!origemMsgId) throw new ErroDeDominio('mensagem sem identificador de origem', { campo: 'origem_msg_id' });

  const jaExiste = await db.um(
    'select entrada_id from entrada_mensagens where canal = $1 and origem_msg_id = $2',
    [canal, String(origemMsgId)],
  );
  if (jaExiste) return { ...(await porId(db, jaExiste.entrada_id)), duplicada: true };

  const cfg = await configuracao(db);
  // Documento é dado: seus campos estruturados entram abaixo. O texto livre
  // do estabelecimento não pode comandar valor, data, sentido, conta ou parcelas.
  const paraLer = previa || leitor === 'ia' ? String(texto)
    : [texto, leitura].filter(Boolean).join(' ').trim();
  const lido = interpretar(paraLer, { hoje });
  if (previa) {
    lido.valorCentavos = previa.valor_centavos == null ? null : -previa.valor_centavos;
    lido.sentido = 'saida';
    lido.data = previa.data ?? null;
    lido.descricao = previa.estabelecimento ?? (previa.tipo === 'lote' ? 'Fatura' + (NOMES_DOS_CANAIS[canal] ? ' do ' + NOMES_DOS_CANAIS[canal] : '') : '');
    lido.termo = normalizar(lido.descricao);
    lido.parcelas = Number.isInteger(previa.parcelas) && previa.parcelas >= 2 && previa.parcelas <= 60 ? previa.parcelas : 1;
    lido.metodo = ['pix', 'credito', 'debito', 'dinheiro', 'boleto'].includes(previa.metodo) ? previa.metodo : null;
  }

  const conta = await escolherConta(db, previa || leitor === 'ia' ? texto : paraLer, { contaPadraoId: cfg.contaPadraoId });
  // ⛔ O `await` é load-bearing e já custou caro: sem ele `cat` é uma Promise,
  // que nunca é falsa — `if (!cat)` deixava de reduzir a confiança, `cat.motivo`
  // saía `undefined`, e a consulta solta continuava rodando DEPOIS do teardown,
  // contra um schema já derrubado. O sintoma não era este arquivo: era
  // `relation "categorias" does not exist` num teste seguinte, sem relação.
  const cat = lido.valorCentavos === null
    ? null
    : await categorizar(db, { termo: lido.termo, sentido: lido.sentido });

  // A confiança do parser é reduzida pelo que ainda falta para poder lançar.
  // Um valor lido com clareza mas sem conta continua sendo uma pendência.
  let confianca = lido.confianca;
  if (!conta.contaId) confianca = Math.min(confianca, 40);
  if (!cat) confianca = Math.min(confianca, 65);

  const agora = agoraISO();
  // ⛔ `returning entrada_id` no lugar de `lastInsertRowid` (armadilha 55).
  // Com `um()`, um `returning` perdido na conversão devolveria `null` de
  // forma VISÍVEL — `executar()` devolveria `rows: []` e o defeito só
  // apareceria na linha seguinte, com `undefined` no lugar do id.
  const r = await db.um(
    `insert into entrada_mensagens
       (canal, origem_msg_id, remetente, tipo, texto, leitura, leitor,
        valor_centavos, data_sugerida, descricao, categoria_id, conta_id, metodo, parcelas,
        confianca, situacao, recebida_em, anexo)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'pendente', $16, $17)
     returning entrada_id`,
    [
      canal, String(origemMsgId), String(remetente), tipo, String(texto), previa ? guardarPrevia(previa) : String(leitura), leitor,
      lido.valorCentavos, lido.data, lido.descricao, cat?.categoriaId ?? null, conta.contaId,
      lido.metodo, lido.parcelas, confianca, agora, String(anexo),
    ],
  );

  const entrada = await porId(db, Number(r.entrada_id));

  // Lançamento automático é OPT-IN e exige que não reste nada por adivinhar:
  // valor, conta e categoria presentes, e confiança alta. Qualquer um faltando
  // e a mensagem espera — o custo de esperar é um clique, o de errar é um
  // número errado no relatório do mês.
  const podeLancarSozinho = !exigirConfirmacao && cfg.lancarDireto
    && entrada.valor_centavos !== null
    && entrada.conta_id !== null
    && entrada.categoria_id !== null
    && confianca >= 80;

  if (!podeLancarSozinho) return { ...entrada, duplicada: false, lancadaAutomaticamente: false };

  try {
    const confirmada = await confirmar(db, entrada.entrada_id, {}, { automatico: true });
    return { ...confirmada, duplicada: false, lancadaAutomaticamente: true };
  } catch (e) {
    await marcarErro(db, entrada.entrada_id, e.message);
    return { ...(await porId(db, entrada.entrada_id)), duplicada: false, lancadaAutomaticamente: false };
  }
}

// ---------------------------------------------------------------------------
// Confirmação
// ---------------------------------------------------------------------------

/**
 * Vira lançamento.
 *
 * `ajustes` são as correções feitas na tela antes de confirmar. Elas mandam
 * sobre o que o parser entendeu — a tela é a última palavra, sempre.
 *
 * Tudo dentro de UMA transação de banco: criar o lançamento, parcelar,
 * atualizar a mensagem e aprender a categoria. Se o parcelamento falhar, o
 * lançamento à vista não pode sobrar solto, e a mensagem não pode ficar
 * marcada como lançada apontando para uma transação que não existe mais.
 */
export async function confirmar(db, entradaId, ajustes = {}, { automatico = false } = {}) {
  return transacao(db, async (b) => {
    await travarEntrada(b, entradaId);
    const m = await porId(b, Number(entradaId));
    verificarPendente(m);
    if (m.previa?.tipo === 'lote') return confirmarLote(b, m, ajustes);
    const valor = ajustes.valor_centavos ?? m.valor_centavos;
    const contaId = ajustes.conta_id ?? m.conta_id;
    const categoriaId = ajustes.categoria_id !== undefined ? ajustes.categoria_id : m.categoria_id;
    const data = ajustes.data ?? m.data_sugerida;
    const descricao = String(ajustes.descricao ?? m.descricao ?? '').trim();
    const metodo = ajustes.metodo !== undefined ? ajustes.metodo : m.metodo;
    const parcelas = Number(ajustes.parcelas ?? m.parcelas ?? 1);

    if (valor == null || Number(valor) === 0) {
      throw new ErroDeDominio('não dá para lançar sem valor; informe quanto foi', { campo: 'valor_centavos' });
    }
    if (!contaId) throw new ErroDeDominio('escolha a conta de onde o dinheiro saiu', { campo: 'conta_id' });
    if (m.previa && (!ehDataISO(data) || !descricao)) {
      throw new ErroDeDominio('informe a data e a descrição do comprovante');
    }

    const criada = await transacoes.criar(b, {
      conta_id: Number(contaId),
      data,
      descricao: descricao || 'Lançamento pelo assistente',
      descricao_original: m.texto || descricao,
      valor_centavos: Number(valor),
      categoria_id: categoriaId ?? null,
      // `categoria_manual` NÃO é passado: `transacoes.validar` o DERIVA de ter
      // vindo `categoria_id` (secao 5), e mandá-lo aqui seria um campo
      // silenciosamente ignorado. A marca de "manual" fica certa mesmo assim,
      // porque toda mensagem passa pela minha revisão na caixa de entrada — e
      // o lançamento automático, quando ligado, é opt-in explícito meu.
      metodo,
      origem: 'manual',
      observacao: `Recebido pelo assistente (${m.canal}) em ${m.recebida_em}.`,
    }, { contexto: automatico ? `${CONTEXTO} (automático)` : CONTEXTO });

    let transacaoId = criada.transacao_id;
    if (parcelas > 1) {
      // `hoje` fica no padrão (a data real). Passar a data da COMPRA como
      // "hoje" faria `garantirFatura` decidir se a fatura está aberta ou
      // fechada olhando para o passado — uma compra de três meses atrás
      // reabriria fatura já paga.
      const p = await parcelamentos.parcelar(b, transacaoId, { numero_parcelas: parcelas });
      // `parcelar` substitui o lançamento à vista pelas parcelas. A mensagem
      // passa a apontar para a PRIMEIRA parcela — é ela que herda a data e o
      // lugar do lançamento original na linha do tempo.
      transacaoId = p.parcelas?.[0]?.transacao_id ?? null;
    }

    await b.executar(
      `update entrada_mensagens
          set situacao = 'lancada', transacao_id = $1, processada_em = $2, erro = '',
              valor_centavos = $3, data_sugerida = $4, descricao = $5, categoria_id = $6,
              conta_id = $7, metodo = $8, parcelas = $9
        where entrada_id = $10`,
      [transacaoId, agoraISO(), Number(valor), data, descricao, categoriaId ?? null,
        Number(contaId), metodo, parcelas, m.entrada_id],
    );

    // Aprender é o que faz a segunda mensagem igual chegar já categorizada.
    // Aprende também quando eu apenas concordei com o palpite: concordar é
    // informação, e sem isso a memória só cresceria com os meus erros.
    if (categoriaId) await aprender(b, { termo: normalizar(descricao), categoriaId });

    return porId(b, m.entrada_id);
  });
}

// A trava vale também para a visão cifrada, onde a situação é parte do envelope.
async function travarEntrada(db, entradaId) {
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':entrada:' || $1, 0))", [String(entradaId)]);
}

function verificarPendente(m) {
  if (!m) throw new ErroDeDominio('mensagem não encontrada', { status: 404 });
  if (m.situacao === 'lancada') throw new ErroDeDominio('esta mensagem já virou lançamento', { status: 409 });
  if (m.situacao === 'descartada') throw new ErroDeDominio('esta mensagem foi descartada', { status: 409 });
}

async function confirmarLote(db, mensagem, { conta_id, itens } = {}) {
  if (!Number.isSafeInteger(conta_id) || conta_id < 1) throw new ErroDeDominio('escolha a conta do lote');
  if (!Array.isArray(itens) || !itens.length || itens.length > MAX_COMPRAS) {
    throw new ErroDeDominio('informe de 1 a 100 compras para confirmar o lote');
  }
  const canal = NOMES_DOS_CANAIS[mensagem.canal];
  const compras = itens.map((item, i) => {
    const descricao = typeof item?.descricao === 'string' ? item.descricao.trim() : '';
    const valor = item?.valor_centavos;
    if (!descricao || descricao.length > 240 || !ehDataISO(item.data)
        || !Number.isSafeInteger(valor) || !valor || Math.abs(valor) > 1_000_000_000) {
      throw new ErroDeDominio('revise o valor, a data e a descrição da compra ' + (i + 1));
    }
    return {
      data: item.data, descricao_original: descricao, valor_centavos: valor, metodo: 'credito',
      origem: 'pdf_fatura', situacao: 'nova',
      hash_dedupe: createHash('sha256').update(mensagem.canal + ':' + mensagem.origem_msg_id + ':' + i).digest('hex'),
    };
  });
  const conta = await db.um("select * from contas where conta_id = $1 and arquivada = 0", [conta_id]);
  if (conta?.tipo !== 'cartao_credito') throw new ErroDeDominio('escolha um cartão de crédito ativo para a fatura');
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':assistente:cartao:' || $1, 0))", [String(conta_id)]);
  const lote = await confirmarImportacao(db, {
    arquivo: canal ? 'Fatura pelo ' + canal : 'Fatura pelo app', formato: 'pdf_fatura', contaId: conta_id, itens: compras,
    hashesAceitos: compras.map((i) => i.hash_dedupe), observacao: canal ? 'Confirmada pelo assistente do ' + canal : 'Confirmada pelo assistente',
    hashDoChamador: true,
  });
  const lancamentos = await db.todos('select transacao_id, data from transacoes where lote_importacao_id = $1', [lote.lote_id]);
  const faturas = new Map();
  for (const lancamento of lancamentos) {
    const mes = mensagem.previa.mesReferencia ?? faturaDaCompra(lancamento.data, conta.dia_fechamento);
    if (!faturas.has(mes)) faturas.set(mes, await garantirFatura(db, conta_id, mes, { conta, fonte: 'pdf_fatura' }));
    const fatura = faturas.get(mes);
    await db.executar('update transacoes set fatura_id = $1, data_caixa = $2 where transacao_id = $3',
      [fatura.fatura_id, fatura.data_vencimento, lancamento.transacao_id]);
  }
  const previa = guardarPrevia({ ...mensagem.previa, itens, lote_id: lote.lote_id });
  await db.executar(
    "update entrada_mensagens set situacao = 'lancada', processada_em = $1, conta_id = $2, leitura = $3 where entrada_id = $4",
    [agoraISO(), conta_id, previa, mensagem.entrada_id],
  );
  return { ...await porId(db, mensagem.entrada_id), lote };
}

/** Compras de fatura guardam o lote na prévia em vez de apontar para uma transação. */
export async function lancamentosDoTelegram(db, { limite, deslocamento } = {}) {
  limite = Number(limite ?? 40);
  deslocamento = Number(deslocamento ?? 0);
  if (!Number.isSafeInteger(limite) || limite < 1 || limite > 100
      || !Number.isSafeInteger(deslocamento) || deslocamento < 0) {
    throw new ErroDeDominio('paginação inválida');
  }
  const documentos = await db.todos(
    `select case when pg_input_is_valid(substr(leitura, $2::integer), 'jsonb')
             then substr(leitura, $2::integer)::jsonb ->> 'lote_id' end as lote_id
       from entrada_mensagens
      where canal = 'telegram' and situacao = 'lancada' and transacao_id is null
        and tipo = 'documento' and starts_with(leitura, $1)`,
    [PREFACIO_PREVIA, PREFACIO_PREVIA.length + 1],
  );
  const lotesTelegram = documentos.map((d) => Number(d.lote_id)).filter((id) => Number.isSafeInteger(id) && id > 0);
  return transacoes.listar(db, { limite, deslocamento, ordenar_por: 'criado_em' }, { lotesTelegram });
}

export async function descartar(db, entradaId) {
  return transacao(db, async (b) => {
    await travarEntrada(b, entradaId);
    const m = await porId(b, Number(entradaId));
    if (m?.situacao === 'descartada') return m;
    verificarPendente(m);
    await b.executar(
      "update entrada_mensagens set situacao = 'descartada', processada_em = $1 where entrada_id = $2",
      [agoraISO(), m.entrada_id],
    );
    return porId(b, m.entrada_id);
  });
}

export async function marcarErro(db, entradaId, mensagem) {
  await db.executar(
    "update entrada_mensagens set situacao = 'erro', erro = $1, processada_em = $2 where entrada_id = $3",
    [String(mensagem).slice(0, 500), agoraISO(), Number(entradaId)],
  );
  return porId(db, Number(entradaId));
}

// ---------------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------------

const SELECT_BASE = `
  SELECT e.*,
         c.nome AS categoria_nome,
         co.nome AS conta_nome
    FROM entrada_mensagens e
    LEFT JOIN categorias c ON c.categoria_id = e.categoria_id
    LEFT JOIN contas co ON co.conta_id = e.conta_id`;

export async function porId(db, entradaId) {
  return apresentarPrevia(await db.um(`${SELECT_BASE} where e.entrada_id = $1`, [Number(entradaId)]));
}

function apresentarPrevia(mensagem) {
  const previa = lerPrevia(mensagem?.leitura);
  return previa ? { ...mensagem, leitura: '', previa } : mensagem;
}

export async function listar(db, { situacao = null, limite = 100 } = {}) {
  const n = Math.min(500, Math.max(1, Number(limite) || 100));
  const mensagens = situacao && SITUACOES.includes(situacao)
    ? await db.todos(
      `${SELECT_BASE} where e.situacao = $1 order by e.recebida_em desc, e.entrada_id desc limit $2`,
      [situacao, n],
    )
    : await db.todos(
      `${SELECT_BASE} order by e.recebida_em desc, e.entrada_id desc limit $1`,
      [n],
    );
  return { mensagens: mensagens.map(apresentarPrevia), ...(await resumo(db)) };
}

export async function resumo(db) {
  // ⚠️ `count(*)` volta STRING no Postgres (é `bigint`). Sem o `::int`, os
  // quatro campos abaixo sairiam como texto na resposta da API, e o `?? 0`
  // não pegaria: `"0"` é diferente de `0` para quem consome.
  const linhas = await db.todos('select situacao, count(*)::int as n from entrada_mensagens group by situacao');
  const por = Object.fromEntries(linhas.map((l) => [l.situacao, l.n]));
  return {
    pendentes: por.pendente ?? 0,
    lancadas: por.lancada ?? 0,
    descartadas: por.descartada ?? 0,
    erros: por.erro ?? 0,
  };
}
