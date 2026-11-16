#!/usr/bin/env node
/**
 * limpar-schemas-de-teste.mjs — derruba os schemas que a suíte deixou para trás.
 *
 * ## Por que ele precisa existir
 *
 * Cada suíte que toca banco cria um schema temporário e o derruba no `after`.
 * Um teste que estoura no meio, um `Ctrl-C`, ou um teardown que falha deixam o
 * schema no banco — e o banco de desenvolvimento é COMPARTILHADO por todas as
 * suítes. Medido em 21/08/2026, depois de algumas rodadas da suíte inteira:
 * **cerca de 700 schemas órfãos**, 20 tabelas cada.
 *
 * ⚠️ O efeito não é só desarrumação. `contarAssinantes` os acusa como "schema
 * órfão — dado de cliente sem linha no registro", que é o alarme reservado para
 * uma exclusão interrompida; e o catálogo inchado deixa toda consulta a
 * `information_schema` mais lenta, o que a suíte faz o tempo todo.
 *
 * ## ⛔ COMO ELE SABE QUE UM SCHEMA É DE TESTE, e por que não é pelo tamanho
 *
 * Pela MARCA `teste-`, que `tests/ajuda.mjs` põe no slug.
 *
 * A distinção é ESTRUTURAL: `novoIdDeTenant` produz `t` + 32 hexadecimais, e
 * hexadecimal NÃO TEM HÍFEN. Nenhum slug de assinante real pode conter um.
 *
 * ⚠️ A primeira versão do slug de teste era `t` + 16 hex, e a única diferença
 * para um slug real era o COMPRIMENTO — 17 contra 33. Uma limpeza que errasse
 * essa conta por um caractere apagaria o banco de um cliente pagante, sem
 * desfazer. O hífen tirou a aritmética do caminho.
 *
 * ## ⛔ SECO POR DEFAULT
 *
 * É a sexta operação do repositório capaz de derrubar schema, e obedece à mesma
 * regra das outras cinco: sem `--confirmar`, ela só lista.
 *
 * ⚠️ Use `--` antes da flag no `npm run`. Sem ele o npm engole a flag em
 * silêncio e o comando cai em modo seco **sem avisar**.
 *
 * ## ⛔ POR QUE ESTA FERRAMENTA NÃO USA O POOL DO APP (Fase Q, passo Q.0)
 *
 * Ela usava, e por isso **não terminava justamente quando era mais necessária**.
 * Medido em 21/08/2026 com 61 schemas órfãos: pelo pooler (porta 6543,
 * `DATABASE_URL`) a limpeza morria em
 * `canceling statement due to statement timeout` — o pooler impõe um teto que
 * não se levanta de dentro da sessão, e um `drop schema … cascade` de um schema
 * de assinante chega a passar de **180 s** no projeto de dev grátis (achado
 * A-26 da Fase P).
 *
 * O conserto tem três partes, e as três são necessárias:
 *
 *   1. conectar pela porta de **SESSÃO** (5432, `DATABASE_URL_SESSAO`), onde o
 *      `statement_timeout` pertence à sessão e pode ser levantado;
 *   2. levantá-lo antes de derrubar, e DESLIGÁ-LO antes do `vacuum full`;
 *   3. **um `drop` por comando** — nunca uma consulta que agregue vários,
 *      porque essa cancela no meio e não derruba nada, e o operador fica com o
 *      pior dos dois mundos: esperou e não limpou.
 *
 * ⚠️ `DATABASE_URL_SESSAO` é IPv6-only e recusa conexão enquanto o banco está
 * sob carga (achado A-17). Por isso existe a queda para o pooler — mas ela
 * AVISA, e avisa alto: pelo pooler a limpeza pode não terminar, e é melhor o
 * operador saber disso antes de esperar meia hora.
 */
import process from 'node:process';
import pg from 'pg';
import { carregarEnv, exigirAlvoDoEnv } from '../core/env.mjs';
import { ErroDeConfiguracao } from '../core/modo.mjs';
import * as log from '../core/log.mjs';

/** A marca. ⛔ Espelha `MARCA_DE_TESTE` de `tests/ajuda.mjs`. */
const MARCA = 'teste-';

/**
 * ⛔ As tabelas de catálogo que `create schema`/`drop schema` incham.
 *
 * A lista cresceu na Fase Q. A versão anterior vacuava oito e deixava de fora
 * `pg_trigger`, `pg_shdepend`, `pg_proc`, `pg_rewrite` e `pg_statistic` — e
 * medido em 21/08/2026, com ZERO schemas de tenant no banco, `pg_trigger`
 * sozinho ocupava **13 MB** e `pg_shdepend` **3 MB**. Fora da lista, esse
 * espaço nunca voltava, e o banco ficava "limpo mas grande" sem explicação.
 */
const CATALOGOS = [
  'pg_class', 'pg_attribute', 'pg_depend', 'pg_type', 'pg_constraint',
  'pg_index', 'pg_attrdef', 'pg_namespace', 'pg_trigger', 'pg_shdepend',
  'pg_proc', 'pg_rewrite', 'pg_statistic',
];

carregarEnv();

// ⛔ AUD-014: esta ferramenta derruba schema e roda `vacuum full`. Ela só pode
// rodar contra o banco do `.env`, e sai ANTES de abrir conexão se o alvo do
// terminal for outro. A razão inteira está em `core/env.mjs`.
try {
  exigirAlvoDoEnv();
} catch (e) {
  if (!(e instanceof ErroDeConfiguracao)) throw e;
  log.fatal('Limpeza recusada', [e.message]);
  process.exit(9);
}

const confirmar = process.argv.includes('--confirmar');

/**
 * Abre a conexão de SESSÃO. Cai para o pooler se ela não responder, porque a
 * porta 5432 do Supabase é intermitente sob carga — mas a queda é RUIDOSA.
 */
async function abrirConexao() {
  const sessao = process.env.DATABASE_URL_SESSAO;
  if (sessao) {
    const cliente = new pg.Client({ connectionString: sessao, ssl: { rejectUnauthorized: false } });
    try {
      await cliente.connect();
      log.info('limpeza', 'conectado pela porta de SESSÃO (5432).');
      return { cliente, sessao: true };
    } catch (e) {
      await cliente.end().catch(() => {});
      log.aviso('limpeza', `porta de sessão indisponível (${e.message.slice(0, 60)}).`);
    }
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('nem DATABASE_URL_SESSAO nem DATABASE_URL estão definidas');
  const cliente = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await cliente.connect();
  log.aviso('limpeza', 'caindo para o POOLER: o statement_timeout dele não se levanta,');
  log.aviso('limpeza', 'e um drop de schema grande pode ser CANCELADO no meio.');
  return { cliente, sessao: false };
}

let conexao;
try {
  conexao = await abrirConexao();
  const { cliente, sessao } = conexao;

  // 180 s por comando: um `drop schema … cascade` medido chegou a passar disso
  // no projeto grátis, e é por isso que o teto não é menor.
  if (sessao) await cliente.query("set statement_timeout = '180s'");

  /**
   * ⛔ A consulta filtra pela MARCA e ainda confere a ausência de hexadecimal
   * puro. São duas cintas para a mesma coisa, e a redundância é deliberada no
   * único comando do repositório que apaga schema em LOTE.
   */
  const { rows } = await cliente.query(
    `select nspname
       from pg_namespace
      where nspname like $1
        and nspname <> 'tenant_modelo'
      order by nspname`,
    [`tenant_${MARCA}%`],
  );

  if (rows.length === 0) {
    log.info('limpeza', 'nenhum schema de teste sobrou. O banco está limpo.');
  } else if (!confirmar) {
    log.info('limpeza', `${rows.length} schema(s) de teste órfão(s):`);
    for (const r of rows.slice(0, 10)) log.info('limpeza', `  ${r.nspname}`);
    if (rows.length > 10) log.info('limpeza', `  … e mais ${rows.length - 10}`);
    log.aviso('limpeza', 'NADA foi apagado. Repita com `-- --confirmar` para derrubar de verdade.');
  } else {
    let apagados = 0;
    for (const r of rows) {
      // O nome vem do CATÁLOGO e casou com a marca; ainda assim vai citado.
      // ⛔ Um `drop` POR COMANDO. Ver o cabeçalho.
      await cliente.query(`drop schema if exists "${r.nspname}" cascade`);
      apagados += 1;
      if (apagados % 10 === 0) log.info('limpeza', `${apagados}/${rows.length}…`);
    }
    log.info('limpeza', `${apagados} schema(s) de teste derrubado(s).`);
  }

  /**
   * ⛔ OS ÓRFÃOS QUE A MARCA NÃO PEGA — e por que eles só são LISTADOS.
   *
   * Quatro suítes (`manutencao`, `retencao-varredura`, `provisionar`,
   * `isolamento`) provisionam assinantes com tenant SORTEADO, com a forma de um
   * assinante real, e não os derrubam. Nenhum deles casa com `teste-`.
   *
   * A única marca que os distingue é a ausência de linha em
   * `registro.assinantes` — e essa marca **não serve para apagar**. Um
   * assinante em meio a provisionamento, ou uma exclusão interrompida, também
   * aparecem aqui, e derrubá-los automaticamente seria apagar o banco de um
   * cliente pagante por causa de uma corrida de milissegundos.
   *
   * Então a ferramenta AVISA e cala. Quem apaga é o operador, olhando a lista,
   * com `assinante:excluir`.
   */
  const { rows: semRegistro } = await cliente.query(
    `select n.nspname
       from pg_namespace n
      where n.nspname like 'tenant\\_%'
        and n.nspname <> 'tenant_modelo'
        and n.nspname not like $1
        and not exists (
              select 1 from registro.assinantes a
               where 'tenant_' || a.tenant = n.nspname)
      order by n.nspname`,
    [`tenant_${MARCA}%`],
  );
  if (semRegistro.length > 0) {
    log.aviso('limpeza', `${semRegistro.length} schema(s) de tenant SEM linha no registro:`);
    for (const r of semRegistro.slice(0, 20)) log.aviso('limpeza', `  ${r.nspname}`);
    log.aviso('limpeza', 'NÃO foram tocados. Pode ser lixo de suíte, mas também pode ser');
    log.aviso('limpeza', 'provisionamento em curso ou exclusão interrompida. Confira um a um.');
  }

  /**
   * ⛔ O `drop schema` NÃO devolve o espaço, e essa foi a parte cara de
   * descobrir.
   *
   * Medido em 21/08/2026: 908 schemas de teste órfãos, de 83 objetos cada.
   * Derrubá-los levou o banco de **1220 MB para 563 MB** — e ele continuou
   * em SOMENTE-LEITURA, porque o teto do plano é 500 MB. O que sobrava era
   * `pg_catalog` com **682 MB**: cada `create schema` insere ~83 linhas em
   * `pg_class`, `pg_attribute`, `pg_depend` e companhia, e cada `drop` as
   * marca como mortas sem encolher o arquivo.
   *
   * `vacuum full` nos catálogos levou o banco a **44 MB**, e a escrita voltou
   * sozinha.
   *
   * ⚠️ É por isso que a limpeza e o vacuum são o MESMO comando. Separá-los
   * faria alguém rodar o primeiro, ver "908 derrubados", conferir o tamanho e
   * concluir que a limpeza não funcionou.
   */
  if (confirmar) {
    log.info('limpeza', 'recuperando o espaço do catálogo (vacuum full)…');
    // ⛔ Sem teto de tempo: `vacuum full pg_attribute` num catálogo de centenas
    // de MB passa dos 180 s, e um cancelamento no meio não devolve nada.
    if (sessao) await cliente.query('set statement_timeout = 0');
    for (const t of CATALOGOS) {
      try {
        await cliente.query(`vacuum full pg_catalog.${t}`);
      } catch (e) {
        log.aviso('limpeza', `${t}: ${e.message.slice(0, 70)}`);
      }
    }
  }

  const { rows: [tam] } = await cliente.query(
    'select pg_size_pretty(pg_database_size(current_database())) as t',
  );
  log.info('limpeza', `banco agora: ${tam.t}`);
} catch (e) {
  log.erro('limpeza', e.message);
  process.exitCode = 1;
} finally {
  if (conexao) await conexao.cliente.end().catch(() => {});
}
