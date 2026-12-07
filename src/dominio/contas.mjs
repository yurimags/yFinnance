/**
 * contas.mjs — CRUD de contas e saldos.
 *
 * Regra 4.5: saldo NUNCA é coluna. Segue a expressão SQL de `v_saldos`, que soma
 * `transacoes`. Um saldo denormalizado é um número que pode divergir, e
 * divergir em silêncio é o que este app recusa.
 */
import { transacao } from '../core/banco.mjs';
import { exigirDataISO, hojeISO } from '../core/datas.mjs';
import { ehCentavosValidos, TETO_BRL } from '../core/money.mjs';
import { registrar, diferenca } from './auditoria.mjs';

export class ErroDeDominio extends Error {
  constructor(mensagem, { status = 400, campo = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeDominio';
    this.status = status;
    this.campo = campo;
  }
}

/**
 * ⛔ OS TETOS DE TEXTO LIVRE — um mapa, e não um `if` por campo (ADR-0058 §3).
 *
 * ## O defeito que eles fecham
 *
 * `descricao` não tinha teto nenhum, e o limite de CORPO é de 32 MB (dimensionado
 * para um OFX de anos inteiros). Duas requisições AUTENTICADAS com descrição de
 * 31 MB levaram o banco de um assinante a 260 MB e o `-wal` a 132 MB — e o
 * backup automático copia o arquivo inteiro, toda vez, para sempre. Num volume
 * compartilhado entre assinantes, um cliente pagante infla o custo da frota à
 * vontade, sem nada de errado do ponto de vista do app.
 *
 * ## Por que um mapa, e por que aqui
 *
 * O repo já tinha o padrão — `nome` limitado a 80 desde a Fase 1 — e ele estava
 * em UM campo de UM módulo. Espalhar `if (x.length > N)` pelos outros nove
 * campos criaria nove números escritos à mão, e o décimo campo nasceria sem
 * nenhum. O mapa mora ao lado de `ErroDeDominio`, que TODO módulo de domínio já
 * importa deste arquivo, e `tests/limites-texto.test.mjs` mede a cobertura com o
 * denominador afirmado.
 *
 * ## Os números, e a razão de cada faixa
 *
 *   ·   80 — identificadores que uma pessoa digita e depois lê numa lista:
 *            nome de conta, de categoria, de assinatura, de perfil, instituição.
 *            É o teto que já existia, e ele fica;
 *   ·  500 — descrição de lançamento. O memo mais longo que um OFX ou um CSV de
 *            fatura produz fica na casa das dezenas de caracteres; 500 é uma
 *            ordem de grandeza acima do pior caso observado, e ainda assim
 *            **62 mil vezes** menor que os 31 MB que passavam;
 *   ·  120 — contraparte (nome de estabelecimento);
 *   · 2000 — observação. É o único campo que existe para o titular escrever
 *            prosa, e é por isso que ele é o mais folgado dos cinco;
 *   ·   40 — cada tag, e cor/ícone, que são rótulos curtos por natureza.
 *
 * ⚠️ O teto é por CAMPO e não substitui o limite de corpo: ele fecha o vetor
 * barato (um campo gigante), não o caro (milhões de lançamentos legítimos). A
 * cota por assinante continua sendo trabalho de `PLANOS`, e continua não feita.
 */
export const LIMITES_DE_TEXTO = Object.freeze({
  nome: 80,
  instituicao: 80,
  descricao: 500,
  descricao_original: 500,
  contraparte: 120,
  observacao: 2000,
  tag: 40,
  cor: 40,
  icone: 40,
});

/**
 * Recusa texto acima do teto do campo, com 400 e mensagem que diz o número.
 *
 * Devolve o próprio texto para poder ser usada em posição de expressão — o
 * padrão que os chamadores já tinham (`const nome = String(...).trim()`).
 *
 * ⚠️ Mede em UNIDADES DE CÓDIGO UTF-16, que é o que `String.length` dá e o que
 * o teto de 80 de `nome` já media. Não é contagem de grafemas, e não precisa
 * ser: o que este teto guarda é BYTE em disco, e um emoji que conta 2 aqui
 * ocupa 4 lá — a aproximação erra para o lado seguro.
 */
/**
 * ⛔ CARACTERE DE CONTROLE NÃO É TEXTO (ADR-0059 §3).
 *
 * O byte NUL entrava em `descricao` e era devolvido intacto pela API. Não
 * corrompe o SQLite — corrompe quem lê depois: NUL é fim de string em toda
 * ferramenta C, `\r` sozinho quebra linha em planilha, e ESC + sequência é
 * injeção de escape no terminal de quem inspeciona o banco. O dado sai daqui
 * para exportação, para o assistente e para os olhos do titular, e nenhum
 * desses três destinos tem defesa própria contra isto.
 *
 * ⚠️ `\t`, `\n` e `\r` ficam DE FORA da recusa, e isso não é frouxidão: a
 * `observacao` existe para o titular escrever prosa, e prosa tem parágrafo.
 * Recusá-los quebraria o único campo do app feito para texto de várias linhas
 * — trocaria um risco de terceiros por uma perda de função.
 *
 * O mesmo teste já existia em `src/core/tenant.mjs` para o identificador de
 * assinante; aqui ele vale para o texto que o titular escreve.
 */
// Escrito com ESCAPES, e nao com os caracteres literais, pela licao de
// src/core/tenant.mjs: um byte de controle solto no fonte e invisivel na
// revisao e sobrevive a um copiar-e-colar errado sem que ninguem veja.
const CONTROLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function limitarTexto(texto, campo, { rotulo = campo, max = LIMITES_DE_TEXTO[campo] } = {}) {
  if (!Number.isInteger(max)) {
    throw new ErroDeDominio(`campo de texto sem teto declarado: ${campo}`, { status: 500, campo });
  }
  if (typeof texto === 'string' && texto.length > max) {
    throw new ErroDeDominio(`${rotulo} muito longo (máx. ${max} caracteres)`, { campo });
  }
  if (typeof texto === 'string' && CONTROLE.test(texto)) {
    throw new ErroDeDominio(`${rotulo} tem caractere de controle, que não é texto`, { campo });
  }
  return texto;
}

export const TIPOS = ['conta_corrente', 'cartao_credito', 'dinheiro', 'investimento', 'poupanca', 'outro'];

function validar(entrada, { parcial = false } = {}) {
  const c = {};

  if (!parcial || entrada.nome !== undefined) {
    const nome = String(entrada.nome ?? '').trim();
    if (!nome) throw new ErroDeDominio('nome da conta é obrigatório', { campo: 'nome' });
    limitarTexto(nome, 'nome', { rotulo: 'nome da conta' });
    c.nome = nome;
  }

  if (!parcial || entrada.tipo !== undefined) {
    if (!TIPOS.includes(entrada.tipo)) {
      throw new ErroDeDominio(`tipo inválido; use um de: ${TIPOS.join(', ')}`, { campo: 'tipo' });
    }
    c.tipo = entrada.tipo;
  }

  if (!parcial || entrada.instituicao !== undefined) {
    c.instituicao = limitarTexto(String(entrada.instituicao ?? '').trim(), 'instituicao', { rotulo: 'instituição' });
  }

  if (!parcial || entrada.saldo_inicial_centavos !== undefined) {
    const v = entrada.saldo_inicial_centavos ?? 0;
    if (!ehCentavosValidos(v)) {
      throw new ErroDeDominio(
        `saldo inicial precisa ser centavos inteiros, entre -${TETO_BRL} e ${TETO_BRL}`,
        { campo: 'saldo_inicial_centavos' },
      );
    }
    c.saldo_inicial_centavos = v;
  }

  if (!parcial || entrada.data_saldo_inicial !== undefined) {
    c.data_saldo_inicial = exigirDataISO(entrada.data_saldo_inicial ?? hojeISO(), 'data do saldo inicial');
  }

  if (!parcial || entrada.moeda !== undefined) {
    const m = String(entrada.moeda ?? 'BRL').toUpperCase();
    if (m.length !== 3) throw new ErroDeDominio('moeda precisa ter 3 letras (ex.: BRL)', { campo: 'moeda' });
    c.moeda = m;
  }

  if (entrada.arquivada !== undefined) c.arquivada = entrada.arquivada ? 1 : 0;
  if (entrada.cor !== undefined) c.cor = limitarTexto(String(entrada.cor ?? ''), 'cor');

  // Campos de cartão. O schema também recusa, mas o erro daqui é legível.
  const tipoFinal = c.tipo ?? entrada.tipo;
  if (tipoFinal === 'cartao_credito') {
    for (const campo of ['dia_fechamento', 'dia_vencimento']) {
      const v = entrada[campo];
      if (!parcial || v !== undefined) {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 31) {
          throw new ErroDeDominio(`${campo} é obrigatório para cartão e deve estar entre 1 e 31`, { campo });
        }
        c[campo] = n;
      }
    }
    if (entrada.limite_total_centavos !== undefined && entrada.limite_total_centavos !== null) {
      const l = entrada.limite_total_centavos;
      if (!ehCentavosValidos(l) || l < 0) {
        throw new ErroDeDominio(
          `limite precisa ser centavos inteiros entre 0 e ${TETO_BRL}`,
          { campo: 'limite_total_centavos' },
        );
      }
      c.limite_total_centavos = l;
    }
  } else if (tipoFinal !== undefined) {
    c.dia_fechamento = null;
    c.dia_vencimento = null;
    c.limite_total_centavos = null;
  }

  return c;
}

/**
 * ⛔ A BORDA ONDE `bigint` DEIXA DE SER STRING (armadilha 52).
 *
 * O driver `pg` devolve `bigint` como STRING, e isso é deliberado: converter em
 * massa com `pg.types.setTypeParser` reintroduziria a perda de precisão acima de
 * 2^53 que a regra 1 existe para impedir. A conversão acontece AQUI, num lugar
 * só, e recusa alto em vez de arredondar em silêncio.
 *
 * ⚠️ Sem esta borda o defeito não seria um erro, seria um NÚMERO ERRADO:
 * `0 + "10000"` é `"010000"`, e `consolidado()` devolveria uma string plausível
 * onde deveria haver centavos. Foi por isso que ela virou o primeiro passo de
 * toda leitura deste módulo, e não um `Number()` espalhado por chamador.
 *
 * Os flags (`arquivada`) e os dias de cartão são `smallint`/`int2` e já voltam
 * como NÚMERO — por isso não estão na lista, e `a.arquivada === 1` segue valendo.
 */
const COLUNAS_INTEIRAS = [
  'conta_id',
  'saldo_inicial_centavos',
  'limite_total_centavos',
  'saldo_centavos',
  'usado_do_limite_centavos',
  'qtd_transacoes',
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

/** Uma linha de `contas`/`v_saldos` com os `bigint` já em número. `null` passa reto. */
function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

/**
 * ⛔ A violação de unicidade é reconhecida por CÓDIGO, não por mensagem.
 *
 * O SQLite dizia "UNIQUE constraint failed"; o Postgres diz "duplicate key value
 * violates unique constraint". O `/UNIQUE/i` de antes casava com o primeiro e
 * NÃO casa com o segundo — o 409 viraria 500, e só em produção. `23505` é o
 * `unique_violation` do padrão SQLSTATE e não depende de idioma nem de versão.
 */
const UNIQUE_VIOLATION = '23505';

export async function criar(db, entrada) {
  const c = validar(entrada);
  const agora = new Date().toISOString();

  return transacao(db, async () => {
    let id;
    try {
      // `criado_em` e `atualizado_em` são o MESMO valor: um `$13` a mais seria
      // uma segunda oportunidade de os dois divergirem na próxima edição.
      const r = await db.um(
        `insert into contas (nome, tipo, instituicao, saldo_inicial_centavos, data_saldo_inicial,
                             moeda, arquivada, dia_fechamento, dia_vencimento, limite_total_centavos,
                             cor, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
         returning conta_id`,
        [
          c.nome, c.tipo, c.instituicao ?? '', c.saldo_inicial_centavos ?? 0, c.data_saldo_inicial,
          c.moeda ?? 'BRL', c.arquivada ?? 0, c.dia_fechamento ?? null, c.dia_vencimento ?? null,
          c.limite_total_centavos ?? null, c.cor ?? '', agora,
        ],
      );
      id = Number(r.conta_id);
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) throw new ErroDeDominio(`já existe uma conta chamada "${c.nome}"`, { status: 409, campo: 'nome' });
      throw e;
    }
    const criada = await porId(db, id);
    await registrar(db, { entidade: 'conta', entidadeId: id, acao: 'criar', depois: criada });
    return criada;
  });
}

export async function atualizar(db, id, entrada) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('conta não encontrada', { status: 404 });

  const c = validar({ ...antes, ...entrada }, { parcial: false });
  const agora = new Date().toISOString();

  return transacao(db, async () => {
    try {
      await db.executar(
        `update contas set nome = $1, tipo = $2, instituicao = $3, saldo_inicial_centavos = $4,
                           data_saldo_inicial = $5, moeda = $6, arquivada = $7, dia_fechamento = $8,
                           dia_vencimento = $9, limite_total_centavos = $10, cor = $11, atualizado_em = $12
          where conta_id = $13`,
        [
          c.nome, c.tipo, c.instituicao ?? '', c.saldo_inicial_centavos ?? 0, c.data_saldo_inicial,
          c.moeda ?? 'BRL', c.arquivada ?? 0, c.dia_fechamento ?? null, c.dia_vencimento ?? null,
          c.limite_total_centavos ?? null, c.cor ?? '', agora, id,
        ],
      );
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) throw new ErroDeDominio(`já existe uma conta chamada "${c.nome}"`, { status: 409, campo: 'nome' });
      throw e;
    }
    const depois = await porId(db, id);
    await registrar(db, { entidade: 'conta', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

/**
 * Exclusão. Regra 4.2: conta com transação ou histórico vinculado NÃO é excluída — a operação falha
 * e o app sugere arquivar. Apagar histórico financeiro por engano não tem volta.
 */
export async function excluir(db, id) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('conta não encontrada', { status: 404 });

  // `count(*)` é `bigint` e voltaria como STRING: `"0" > 0` é `false`, mas
  // `"12" > 0` é `true` por coerção — o acerto seria por sorte. `::int` resolve
  // no lado do banco, que é onde a contagem já cabe em 32 bits com folga.
  const linha = await db.um('select count(*)::int as n from transacoes where conta_id = $1', [id]);
  const qtd = linha.n;
  if (qtd > 0) {
    throw new ErroDeDominio(
      `a conta "${antes.nome}" tem ${qtd} lançamento(s) e não pode ser excluída. Arquive-a em vez disso.`,
      { status: 409 },
    );
  }

  try {
    return await transacao(db, async () => {
      await db.executar('delete from contas where conta_id = $1', [id]);
      await registrar(db, { entidade: 'conta', entidadeId: id, acao: 'excluir', antes });
      return { excluida: true, conta: antes };
    });
  } catch (e) {
    // O histórico pode sobreviver ao último lançamento (ex.: lote desfeito),
    // ou uma referência surgir depois da contagem. A FK continua sendo a
    // autoridade. Traduzir só depois do rollback preserva a transação inteira.
    if (e.code === '23503') {
      throw new ErroDeDominio(
        `a conta "${antes.nome}" tem histórico ou vínculos e não pode ser excluída. Arquive-a em vez disso.`,
        { status: 409 },
      );
    }
    throw e;
  }
}

export async function porId(db, id) {
  return normalizar(await db.um('select * from contas where conta_id = $1', [id]));
}

export async function listar(db, { incluirArquivadas = false } = {}) {
  const filtro = incluirArquivadas ? '' : 'where c.arquivada = 0';
  // Mesma projeção de v_saldos, com uma agregação compartilhada em vez de
  // repetir SUM/COUNT por conta. Não guarda saldo nem traz o extrato para JS.
  const linhas = await db.todos(
    `with contas_de_saida as materialized (
       select c.* from contas c ${filtro}
     ), agregados as materialized (
       select t.conta_id, sum(t.valor_centavos) as soma, count(*) as quantidade
         from transacoes t join contas_de_saida c on c.conta_id = t.conta_id
        group by t.conta_id
     )
     select c.*,
            (c.saldo_inicial_centavos + coalesce(a.soma, 0))::bigint as saldo_centavos,
            coalesce(a.quantidade, 0)::bigint as qtd_transacoes,
            case when c.tipo = 'cartao_credito' and coalesce(c.limite_total_centavos, 0) > 0
              then abs(c.saldo_inicial_centavos + coalesce(a.soma, 0))::bigint
              else null end as usado_do_limite_centavos
       from contas_de_saida c left join agregados a using (conta_id)
      order by c.arquivada, c.tipo, c.nome`,
  );
  return linhas.map(normalizar);
}

/** Saldo consolidado por moeda. Somar moedas diferentes seria inventar câmbio. */
export async function consolidado(db, { incluirArquivadas = false } = {}, contasCarregadas = null) {
  // A mesma resposta pode já ter lido v_saldos; não recalcular o extrato.
  const contas = contasCarregadas ?? await listar(db, { incluirArquivadas });
  const porMoeda = {};
  for (const c of contas) {
    porMoeda[c.moeda] ??= { total_centavos: 0, contas: 0, por_tipo: {} };
    porMoeda[c.moeda].total_centavos += c.saldo_centavos;
    porMoeda[c.moeda].contas += 1;
    porMoeda[c.moeda].por_tipo[c.tipo] = (porMoeda[c.moeda].por_tipo[c.tipo] ?? 0) + c.saldo_centavos;
  }
  return porMoeda;
}
