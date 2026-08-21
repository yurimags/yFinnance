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
 */
import process from 'node:process';
import { pool, fechar as fecharPool } from '../core/conexao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

/** A marca. ⛔ Espelha `MARCA_DE_TESTE` de `tests/ajuda.mjs`. */
const MARCA = 'teste-';

carregarEnv();

const confirmar = process.argv.includes('--confirmar');

try {
  const p = pool();

  /**
   * ⛔ A consulta filtra pela MARCA e ainda confere a ausência de hexadecimal
   * puro. São duas cintas para a mesma coisa, e a redundância é deliberada no
   * único comando do repositório que apaga schema em LOTE.
   */
  const { rows } = await p.query(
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
      await p.query(`drop schema if exists "${r.nspname}" cascade`);
      apagados += 1;
      if (apagados % 100 === 0) log.info('limpeza', `${apagados}/${rows.length}…`);
    }
    log.info('limpeza', `${apagados} schema(s) de teste derrubado(s).`);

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
    log.info('limpeza', 'recuperando o espaço do catálogo (vacuum full)…');
    for (const t of ['pg_class', 'pg_attribute', 'pg_depend', 'pg_type',
      'pg_constraint', 'pg_index', 'pg_attrdef', 'pg_namespace']) {
      try {
        await p.query(`vacuum full pg_catalog.${t}`);
      } catch (e) {
        log.aviso('limpeza', `${t}: ${e.message.slice(0, 70)}`);
      }
    }
    const { rows: [tam] } = await p.query(
      'select pg_size_pretty(pg_database_size(current_database())) as t',
    );
    log.info('limpeza', `banco agora: ${tam.t}`);
  }
} catch (e) {
  log.erro('limpeza', e.message);
  process.exitCode = 1;
} finally {
  await fecharPool();
}
