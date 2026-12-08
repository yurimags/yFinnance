/**
 * parcelamentos.mjs — REGRA 6.5.
 *
 * O total de uma compra parcelada NÃO é despesa do mês da compra. Cada parcela
 * é despesa do SEU mês de competência. E a soma das parcelas tem de dar
 * exatamente o total — é para isso que `ratear` existe.
 *
 * Editar um parcelamento propaga SOMENTE para parcelas futuras não
 * conciliadas. O passado nunca é reescrito.
 *
 * `parcelar` faz o caminho de trás para a frente: pega um lançamento à vista
 * que já existe e o troca pelas N parcelas. É o caso comum — a compra é lançada
 * antes de a pessoa lembrar em quantas vezes dividiu.
 *
 * ## ⛔ POR QUE TODO ESTE ARQUIVO VIVE DENTRO DE `transacao()`
 *
 * Um parcelamento de 24x são 24 INSERTs, 24 UPDATEs de vínculo de fatura e as
 * leituras de conferência no fim. Fora de uma transação, cada consulta avulsa
 * custa QUATRO idas de rede (`begin`, `set_config`, a consulta, `commit`) —
 * ~200 viagens até `sa-east-1` para uma compra (armadilha 59).
 *
 * ⚠️ E isso não é otimização: sem a transação, um parcelamento interrompido no
 * meio deixaria o cabeçalho gravado com 11 das 24 parcelas — a soma não fecharia
 * com o total, que é exatamente o que a regra 6.5 promete que não acontece.
 */
import { transacao } from '../core/banco.mjs';
import { exigirDataISO, somarMeses, hojeISO, comparar } from '../core/datas.mjs';
import { ratear, ehCentavosValidos, formatarBRL } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto, porId as contaPorId } from './contas.mjs';
import { faturaDaCompra, garantirFatura } from './faturas.mjs';
import { aplicarTags, porId as transacaoPorId, excluir as excluirTransacao } from './transacoes.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import crypto from 'node:crypto';

/**
 * ⛔ A BORDA ONDE `bigint` DEIXA DE SER STRING (armadilha 52).
 *
 * Aqui o defeito seria aritmético e mudo: `porId` soma as parcelas com
 * `reduce((a, b) => a + b.valor_centavos, 0)`, e com string isso é
 * CONCATENAÇÃO — `0 + "-3333" + "-3333"` vira `"0-3333-3333"`. A conferência
 * logo abaixo (`criado.soma_parcelas !== total`) então dispara SEMPRE, e a
 * mensagem acusaria a regra 6.5 de estar quebrada quando o que quebrou foi o
 * tipo.
 *
 * `numero_parcelas`, `parcela_numero`, `parcela_total` e `conciliado` são
 * `smallint`/`integer` e já voltam como NÚMERO — ficam de fora, e
 * `p.conciliado === 1` continua exato.
 */
const COLUNAS_INTEIRAS = [
  'parcelamento_id', 'conta_id', 'categoria_id', 'valor_total_centavos',
  'soma_parcelas', 'restante_centavos',
  'transacao_id', 'valor_centavos', 'iof_centavos', 'fatura_id',
  'transferencia_par_id', 'estorno_de_id', 'lote_importacao_id',
  'pagamento_de_fatura_id', 'assinatura_id',
];

function paraInteiro(valor, coluna) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(
      `${coluna} passou do inteiro seguro do JS: ${valor}`,
      { status: 500, campo: coluna },
    );
  }
  return n;
}

function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

/**
 * `hoje` entra por parâmetro em toda consulta que separa passado de futuro.
 *
 * A versão anterior usava `date('now')` dentro do SQL, que é UTC — às 21h de
 * Brasília o banco já está no dia seguinte, e a parcela do dia deixaria de ser
 * "futura" três horas antes da hora. É a regra 6.8 valendo também no SQL, e
 * vale igual em Postgres: a data VEM DO JAVASCRIPT, nunca de `now()`.
 */
export async function listar(db, { contaId = null, hoje = hojeISO() } = {}) {
  // ⛔ Os placeholders são POSICIONAIS: `$1` é o primeiro item do array e não
  // "o próximo `?`". `hoje` aparece duas vezes na consulta e reusa o MESMO `$1`;
  // o filtro de conta, quando existe, vira `$2` derivado de `params.length`.
  const params = [hoje];
  let cond = '';
  if (contaId) {
    params.push(Number(contaId));
    cond = `where p.conta_id = $${params.length}`;
  }

  const linhas = await db.todos(
    `select p.*, c.nome as conta_nome, c.tipo as conta_tipo, cat.nome as categoria_nome,
            (select count(*)::int from transacoes t where t.parcelamento_id = p.parcelamento_id) as parcelas_geradas,
            (select coalesce(sum(t.valor_centavos), 0)::bigint from transacoes t
              where t.parcelamento_id = p.parcelamento_id) as soma_parcelas,
            (select coalesce(sum(t.valor_centavos), 0)::bigint from transacoes t
              where t.parcelamento_id = p.parcelamento_id and t.data > $1) as restante_centavos,
            (select count(*)::int from transacoes t
              where t.parcelamento_id = p.parcelamento_id and t.data > $1) as parcelas_futuras
       from parcelamentos p
       join contas c on c.conta_id = p.conta_id
       left join categorias cat on cat.categoria_id = p.categoria_id
       ${cond}
      order by p.data_primeira_parcela desc`,
    params,
  );
  return linhas.map(normalizar);
}

export async function porId(db, id) {
  const p = normalizar(await db.um('select * from parcelamentos where parcelamento_id = $1', [Number(id)]));
  if (!p) return null;
  const parcelas = (await db.todos(
    `select t.*, f.mes_referencia as fatura_mes, f.status as fatura_status
       from v_transacoes t
       left join faturas f on f.fatura_id = t.fatura_id
      where t.parcelamento_id = $1
      order by t.parcela_numero`,
    [p.parcelamento_id],
  )).map(normalizar);
  return { ...p, parcelas, soma_parcelas: parcelas.reduce((a, b) => a + b.valor_centavos, 0) };
}

/**
 * Cria o parcelamento e gera as N transações filhas, uma por mês.
 *
 * O sinal segue a convenção do app: compra parcelada é DESPESA, portanto o
 * total é negativo. Aceito positivo por conveniência e normalizo.
 */
export async function criar(db, entrada, opcoes = {}) {
  return comIdempotencia(db, 'criar', entrada.chave_idempotencia, entrada, opcoes.usuarioId,
    () => criarParcelamento(db, entrada, opcoes));
}

function canonico(valor) {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === 'object') return Object.fromEntries(Object.keys(valor).sort().map((k) => [k, canonico(valor[k])]));
  return valor;
}

async function comIdempotencia(db, operacao, chave, corpo, usuarioId, executar) {
  if (chave === undefined || chave === null) return executar();
  if (typeof chave !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(chave)) {
    throw new ErroDeDominio('chave de idempotência inválida: use de 8 a 100 letras, dígitos, hífen ou sublinhado', { campo: 'chave_idempotencia' });
  }
  const hash = (valor) => crypto.createHash('sha256').update(JSON.stringify(valor)).digest('hex');
  const identidade = hash([usuarioId ?? 0, operacao, chave]);
  const impressao = hash(canonico(corpo));
  return transacao(db, async () => {
    try {
      // A tabela lógica é uma view cifrada; o savepoint permite recuperar a
      // colisão de PK sem deixar a transação externa abortada.
      await transacao(db, () => db.executar('insert into pedidos_parcelamento (chave, impressao) values ($1, $2)', [identidade, impressao]));
    } catch (e) {
      if (e.code !== '23505' || e.constraint !== 'pedidos_parcelamento_pkey') throw e;
      const anterior = await db.um('select impressao, resposta from pedidos_parcelamento where chave = $1', [identidade]);
      if (anterior?.impressao !== impressao) throw new ErroDeDominio('esta chave de idempotência já foi usada em outro pedido; abra o formulário de novo', { status: 409, campo: 'chave_idempotencia' });
      return anterior.resposta;
    }
    const resposta = await executar();
    await db.executar('update pedidos_parcelamento set resposta = $1::jsonb where chave = $2', [JSON.stringify(resposta), identidade]);
    return resposta;
  });
}

async function criarParcelamento(db, entrada, {
  hoje = hojeISO(),
  contexto = 'cada parcela é despesa do seu mês de competência (regra 6.5)',
} = {}) {
  const descricao = limitarTexto(String(entrada.descricao ?? '').trim(), 'descricao', { rotulo: 'descrição' });
  if (!descricao) throw new ErroDeDominio('descrição é obrigatória', { campo: 'descricao' });

  const n = Number(entrada.numero_parcelas);
  if (!Number.isInteger(n) || n < 2 || n > 99) {
    throw new ErroDeDominio('número de parcelas precisa ser inteiro entre 2 e 99', { campo: 'numero_parcelas' });
  }

  const bruto = entrada.valor_total_centavos;
  if (!ehCentavosValidos(bruto) || bruto === 0) {
    throw new ErroDeDominio('valor total precisa ser centavos inteiros diferentes de zero', { campo: 'valor_total_centavos' });
  }
  const total = entrada.tipo === 'receita' ? Math.abs(bruto) : -Math.abs(bruto);

  /**
   * ⛔ NÃO EXISTE PARCELA DE ZERO CENTAVO (ADR-0059 §1).
   *
   * `ratear(-1, 3)` devolve `[0, 0, -1]`, e está CERTO: a regra 6.1 manda a
   * soma das partes ser exatamente o total, e com um centavo para três partes
   * duas delas só podem ser zero. O defeito não era o rateio — era ninguém
   * perguntar antes se o pedido fazia sentido. As duas parcelas de zero batiam
   * no `CHECK (valor_centavos <> 0)` do banco, e o titular recebia **500
   * "erro interno do servidor"** por um pedido que só estava errado.
   *
   * A guarda mora aqui, e não em `parcelar`, porque `parcelar` chama `criar`:
   * pôr a conferência na porta de fora deixaria a porta de dentro aberta, e a
   * criação direta de parcelamento tem exatamente o mesmo pedido possível.
   *
   * ⚠️ `Math.abs` porque despesa é negativa: comparar o total com sinal contra
   * `n` aprovaria −5 em 3 parcelas (−5 < 3) — o caso que se quer barrar.
   */
  if (Math.abs(total) < n) {
    throw new ErroDeDominio(
      `valor total de ${formatarBRL(total)} é pequeno demais para ${n} parcelas: `
      + 'cada parcela precisa de ao menos 1 centavo',
      { campo: 'numero_parcelas' },
    );
  }

  const primeira = exigirDataISO(entrada.data_primeira_parcela, 'data da primeira parcela');

  // `contas.porId` e não um `select *` cru: é lá que mora a borda de `bigint`
  // das contas, e `hashDedupe` RECUSA `contaId` que não seja inteiro — com a
  // linha crua, `conta_id` chegaria como string e a criação morreria num
  // `TypeError` em vez de gravar.
  const conta = await contaPorId(db, Number(entrada.conta_id));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });

  const categoriaId = entrada.categoria_id ? Number(entrada.categoria_id) : null;
  if (categoriaId && !(await db.um('select 1 from categorias where categoria_id = $1', [categoriaId]))) {
    throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
  }

  // Regra 6.1: a soma das partes é EXATAMENTE o total. O residual vai para a
  // última parcela (ADR-0004).
  //
  // ⛔ A ARITMÉTICA DO CENTAVO RESIDUAL NÃO MUDOU E NÃO PODE MUDAR: quem decide
  // onde ele cai é `core/money.mjs`, e a conversão para Postgres mexeu só no
  // dialeto e no `async`. A suposição pendente é de lá, e está na tabela de
  // pendências do README como pendência 1.
  //
  // ⚠️ Esta frase NÃO repete o marcador de validação, e a omissão é deliberada:
  // um portão do README exige que todo arquivo com o marcador tenha linha na
  // tabela, e citá-lo aqui criava um marcador FANTASMA — este arquivo não supõe
  // nada, ele aponta para quem supõe. É a armadilha 27: escrever sobre um termo
  // polui a varredura que o procura.
  const valores = ratear(total, n);
  const agora = new Date().toISOString();

  // Tags valem para o parcelamento inteiro, e portanto para cada parcela: o
  // formulário de lançamento é o MESMO, e uma tag que some ao marcar "parcelar"
  // seria perda silenciosa de dado do usuário.
  const tags = Array.isArray(entrada.tags) ? entrada.tags.map(String).filter((s) => s.trim()) : [];
  const contraparte = limitarTexto(String(entrada.contraparte ?? ''), 'contraparte');
  const metodo = conta.tipo === 'cartao_credito' ? 'credito' : (entrada.metodo ?? null);
  const observacao = limitarTexto(String(entrada.observacao ?? ''), 'observacao', { rotulo: 'observação' });

  return transacao(db, async () => {
    // `criado_em` e `atualizado_em` reusam `$8`: é o mesmo instante, e um `$9` a
    // mais seria uma segunda chance de os dois divergirem.
    const r = await db.um(
      `insert into parcelamentos (descricao, valor_total_centavos, numero_parcelas, data_primeira_parcela,
                                  conta_id, categoria_id, observacao, criado_em, atualizado_em)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       returning parcelamento_id`,
      [descricao, total, n, primeira, conta.conta_id, categoriaId, observacao, agora],
    );
    const parcelamentoId = Number(r.parcelamento_id);

    for (let i = 0; i < n; i++) {
      // Competência da parcela i é o mês da primeira + i. `somarMeses` satura
      // no fim do mês: 31/01 + 1 é 28/02, não 03/03.
      const data = somarMeses(primeira, i);
      const texto = `${descricao} — ${i + 1}/${n}`;
      const inserida = await db.um(
        `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 conciliado, observacao, parcelamento_id, parcela_numero, parcela_total,
                                 criado_em, atualizado_em)
         values ($1, $2, null, $3, $3, $4, $5, $6, $7, $8, 'manual', $9, 0, '', $10, $11, $12, $13, $13)
         returning transacao_id`,
        [
          conta.conta_id, data, texto, valores[i], categoriaId, categoriaId ? 1 : 0,
          contraparte, metodo,
          hashDedupe({
            contaId: conta.conta_id, data, valorCentavos: valores[i], descricaoOriginal: texto, nonce: crypto.randomUUID(),
          }),
          parcelamentoId, i + 1, n, agora,
        ],
      );
      if (tags.length) await aplicarTags(db, Number(inserida.transacao_id), tags);
    }

    // Cartão: cada parcela precisa cair na fatura do seu mês.
    if (conta.tipo === 'cartao_credito') await vincularParcelasAFaturas(db, conta, parcelamentoId, hoje);

    const criado = await porId(db, parcelamentoId);
    if (criado.soma_parcelas !== total) {
      // Invariante da regra 6.5. Se cair aqui, é bug — não arredonde por cima.
      throw new ErroDeDominio(`soma das parcelas (${criado.soma_parcelas}) difere do total (${total})`, { status: 500 });
    }

    await registrar(db, {
      entidade: 'parcelamento',
      entidadeId: parcelamentoId,
      acao: 'criar',
      depois: { descricao, valor_total_centavos: total, numero_parcelas: n, primeira_parcela: primeira },
      contexto,
    });
    return criado;
  });
}

/**
 * Converte um lançamento JÁ REGISTRADO à vista em parcelamento de N vezes.
 *
 * Existe porque o caso real é esse: a compra é lançada primeiro, e só depois se
 * lembra de que foi dividida no crédito. O valor do lançamento vira o TOTAL, a
 * data dele vira a competência da primeira parcela, e o original é REMOVIDO —
 * não somado às parcelas, o que contaria a compra duas vezes.
 *
 * Recusa em três situações, e nenhuma delas é conservadorismo:
 *  - já é parcela: reparcelar reescreveria um total que não é o dele;
 *  - conciliado: o extrato já bateu com aquela linha (regra 6.10);
 *  - transferência ou pagamento de fatura: não são compra (regras 6.2 e 6.3).
 */
export async function parcelar(db, transacaoId, { numero_parcelas: n, hoje = hojeISO(), chave_idempotencia: chave, usuarioId } = {}) {
  return comIdempotencia(db, `parcelar:${Number(transacaoId)}`, chave, { numero_parcelas: n }, usuarioId, () => transacao(db, async () => {
  // Mesma ordem de atualizar/excluir: advisory antes da linha. Inverter trava
  // a edição esperando nossa linha enquanto esperamos o advisory dela.
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':transacao:' || $1, 0))", [String(Number(transacaoId))]);
  const original = await db.um('select transacao_id from transacoes where transacao_id = $1 for update', [Number(transacaoId)]);
  if (!original) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  const t = await transacaoPorId(db, Number(transacaoId));
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  if (t.parcelamento_id) {
    throw new ErroDeDominio('este lançamento já é parcela de um parcelamento', { status: 409 });
  }
  if (t.conciliado === 1) {
    throw new ErroDeDominio(
      'lançamento conciliado com o extrato não pode ser reescrito; desconcilie antes',
      { status: 409 },
    );
  }
  if (t.transferencia_par_id !== null || t.pagamento_de_fatura_id !== null) {
    throw new ErroDeDominio('transferência e pagamento de fatura não são compra parcelada', { status: 409 });
  }

    const criado = await criar(db, {
      // A descrição base é a do lançamento; `criar` acrescenta o " — i/N".
      descricao: t.descricao,
      // O sinal do lançamento manda: uma venda a prazo continua receita.
      tipo: t.valor_centavos > 0 ? 'receita' : 'despesa',
      valor_total_centavos: t.valor_centavos,
      numero_parcelas: n,
      data_primeira_parcela: t.data,
      conta_id: t.conta_id,
      categoria_id: t.categoria_id,
      contraparte: t.contraparte,
      metodo: t.metodo,
      observacao: t.observacao,
      tags: (t.tags ?? []).map((x) => x.nome),
    }, { hoje, contexto: `parcelamento criado a partir do lançamento ${t.transacao_id} (regra 6.5)` });

    await db.executar('update entrada_mensagens set transacao_id = $1 where transacao_id = $2',
      [criado.parcelas[0].transacao_id, t.transacao_id]);
    await excluirTransacao(db, t.transacao_id, {
      contexto: `substituído pelas ${n} parcelas do parcelamento ${criado.parcelamento_id}`,
    });

    return criado;
  }));
}

/**
 * ⚠️ Chamada SEMPRE de dentro de `criar`, e portanto de dentro de uma
 * transação: são N leituras de fatura e N updates. O cache por mês existe pelo
 * mesmo motivo — 24 parcelas caem em 24 meses distintos, mas duas parcelas do
 * mesmo mês não pagam a leitura duas vezes (armadilha 59).
 */
async function vincularParcelasAFaturas(db, conta, parcelamentoId, hoje) {
  const parcelas = await db.todos(
    'select transacao_id, data from transacoes where parcelamento_id = $1',
    [parcelamentoId],
  );
  const cache = new Map();
  for (const p of parcelas) {
    const mesRef = faturaDaCompra(p.data, conta.dia_fechamento);
    if (!cache.has(mesRef)) {
      cache.set(mesRef, await garantirFatura(db, conta.conta_id, mesRef, { hoje, conta }));
    }
    const fatura = cache.get(mesRef);
    await db.executar(
      'update transacoes set fatura_id = $1, data_caixa = $2 where transacao_id = $3',
      [fatura.fatura_id, fatura.data_vencimento, p.transacao_id],
    );
  }
}

/**
 * Edita o parcelamento propagando SOMENTE para parcelas futuras e não
 * conciliadas. O passado não é reescrito — se ele estivesse errado, a correção
 * é lançamento a lançamento, com registro em auditoria.
 */
export async function atualizar(db, id, mudancas, { hoje = hojeISO() } = {}) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('parcelamento não encontrado', { status: 404 });

  const editaveis = {};
  if (mudancas.descricao !== undefined) {
    const d = limitarTexto(String(mudancas.descricao).trim(), 'descricao', { rotulo: 'descrição' });
    if (!d) throw new ErroDeDominio('descrição não pode ficar vazia', { campo: 'descricao' });
    editaveis.descricao = d;
  }
  if (mudancas.categoria_id !== undefined) {
    const c = mudancas.categoria_id ? Number(mudancas.categoria_id) : null;
    if (c !== null && !(await db.um('select 1 from categorias where categoria_id = $1', [c]))) {
      throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
    }
    editaveis.categoria_id = c;
  }
  if (mudancas.observacao !== undefined) editaveis.observacao = String(mudancas.observacao);

  return transacao(db, async () => {
    await db.executar(
      `update parcelamentos set descricao = $1, categoria_id = $2, observacao = $3, atualizado_em = $4
        where parcelamento_id = $5`,
      [
        editaveis.descricao ?? antes.descricao,
        editaveis.categoria_id !== undefined ? editaveis.categoria_id : antes.categoria_id,
        editaveis.observacao ?? antes.observacao,
        new Date().toISOString(), antes.parcelamento_id,
      ],
    );

    const futuras = antes.parcelas.filter((p) => comparar(p.data, hoje) > 0 && p.conciliado === 0);
    const preservadas = antes.parcelas.length - futuras.length;

    for (const p of futuras) {
      const novaDescricao = editaveis.descricao
        ? `${editaveis.descricao} — ${p.parcela_numero}/${p.parcela_total}`
        : p.descricao;
      const categoriaId = editaveis.categoria_id !== undefined ? editaveis.categoria_id : p.categoria_id;
      await db.executar(
        `update transacoes set descricao = $1, categoria_id = $2, categoria_manual = $3, atualizado_em = $4
          where transacao_id = $5`,
        [novaDescricao, categoriaId, categoriaId ? 1 : 0, new Date().toISOString(), p.transacao_id],
      );
    }

    await registrar(db, {
      entidade: 'parcelamento',
      entidadeId: antes.parcelamento_id,
      acao: 'atualizar',
      depois: { propagadas: futuras.length, preservadas },
      contexto: 'edição propaga só para parcelas futuras não conciliadas (regra 6.5)',
    });

    return { ...await porId(db, antes.parcelamento_id), propagadas: futuras.length, preservadas };
  });
}

export async function excluir(db, id) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('parcelamento não encontrado', { status: 404 });

  const conciliadas = antes.parcelas.filter((p) => p.conciliado === 1);
  if (conciliadas.length > 0) {
    throw new ErroDeDominio(
      `${conciliadas.length} parcela(s) já foram conciliadas com o extrato e não podem ser removidas. `
      + 'Desconcilie antes, ou exclua as parcelas restantes uma a uma.',
      { status: 409 },
    );
  }

  return transacao(db, async () => {
    for (const p of antes.parcelas) {
      await db.executar('delete from transacao_tags where transacao_id = $1', [p.transacao_id]);
      await db.executar('delete from transacoes where transacao_id = $1', [p.transacao_id]);
    }
    await db.executar('delete from parcelamentos where parcelamento_id = $1', [antes.parcelamento_id]);
    await registrar(db, {
      entidade: 'parcelamento',
      entidadeId: antes.parcelamento_id,
      acao: 'excluir',
      antes: { descricao: antes.descricao, parcelas: antes.parcelas.length },
    });
    return { excluido: true, parcelas_removidas: antes.parcelas.length };
  });
}

/**
 * Agrupa transações importadas que são parcelas do mesmo parcelamento.
 * A fatura em PDF é a única fonte confiável de "3/10" (secao 7.2), e o
 * importador já extrai `parcela_numero`/`parcela_total` quando reconhece.
 *
 * ⚠️ `min(descricao_original)` E NÃO `descricao_original` SOLTA.
 *
 * O SQLite deixava selecionar uma coluna que não está no `GROUP BY` e escolhia
 * a linha que quisesse; o Postgres RECUSA a consulta inteira (SQLSTATE 42803).
 * A chave do grupo é a descrição SEM o "i/N", então todas as linhas do grupo só
 * diferem naquele pedaço — qualquer uma serve de representante, e `min()` ao
 * menos torna a escolha determinística, o que a do SQLite nunca foi.
 */
export async function detectarNaoAgrupadas(db, contaId) {
  const linhas = await db.todos(
    `select min(descricao_original) as descricao_original,
            parcela_total,
            count(*)::int as encontradas,
            min(data) as primeira,
            max(data) as ultima,
            coalesce(sum(valor_centavos), 0)::bigint as soma
       from transacoes
      where conta_id = $1 and parcela_total is not null and parcelamento_id is null
      group by replace(descricao_original, parcela_numero::text || '/' || parcela_total::text, ''), parcela_total
      order by primeira desc`,
    [Number(contaId)],
  );
  // `sum()` de `bigint` é `numeric`, e `numeric` também volta como STRING: a
  // conversão acontece aqui, na borda, e não em quem for somar depois.
  return linhas.map((r) => ({ ...r, soma: paraInteiro(r.soma, 'soma') }));
}
