/**
 * medir-espelho.mjs — a ESTRUTURA de um banco, em linhas ordenadas e comparáveis.
 *
 * Existe para o R.7.3 da Fase R: provar que o banco de PRODUÇÃO espelha o de
 * desenvolvimento. Roda contra um banco de cada vez e escreve linhas; quem
 * compara é o `diff`.
 *
 * ⛔ Ele NÃO se conecta a dois bancos ao mesmo tempo, e isso é decisão. Um
 * comando que abre duas conexões é um comando que pode confundir qual é qual —
 * e a Fase R já pagou por isso uma vez, quando `preparar-banco` preparou dois
 * bancos diferentes na mesma execução (ver o cabeçalho de lá).
 *
 * Uso:
 *   node infra/medir-espelho.mjs "$DATABASE_URL" > dev.txt
 *   node infra/medir-espelho.mjs "$URL_DE_PRODUCAO" > prod.txt
 *   diff dev.txt prod.txt
 *
 * ⚠️ A URL vai por ARGUMENTO e nunca do `.env`: o alvo tem de ser escolhido a
 * cada execução, à vista de quem executa.
 */
import pg from 'pg';

const url = process.argv[2];
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();

const linhas = [];
const juntar = async (rotulo, sql) => {
  const r = await c.query(sql);
  for (const linha of r.rows) linhas.push(`${rotulo} ${linha.v}`);
};

// Colunas: nome, tipo, nulabilidade e default.
await juntar('COLUNA ', `
  select table_schema || '.' || table_name || '.' || column_name
         || ' :: ' || data_type
         || coalesce('(' || character_maximum_length || ')', '')
         || case when is_nullable = 'NO' then ' NOT NULL' else '' end
         || coalesce(' DEFAULT ' || column_default, '') as v
    from information_schema.columns
   where table_schema in ('registro', 'util')
   order by 1`);

// Restrições: PK, FK, UNIQUE e CHECK, com a definição.
await juntar('RESTRICAO ', `
  select n.nspname || '.' || rel.relname || '.' || con.conname
         || ' :: ' || pg_get_constraintdef(con.oid) as v
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
   where n.nspname in ('registro', 'util')
   order by 1`);

await juntar('INDICE ', `
  select schemaname || '.' || indexname || ' :: ' || indexdef as v
    from pg_indexes where schemaname in ('registro', 'util') order by 1`);

await juntar('TRIGGER ', `
  select n.nspname || '.' || rel.relname || '.' || t.tgname
         || ' :: ' || pg_get_triggerdef(t.oid) as v
    from pg_trigger t
    join pg_class rel on rel.oid = t.tgrelid
    join pg_namespace n on n.oid = rel.relnamespace
   where not t.tgisinternal and n.nspname in ('registro', 'util')
   order by 1`);

await juntar('FUNCAO ', `
  select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('util', 'registro') order by 1`);

await juntar('EXTENSAO ', `
  select e.extname || ' @ ' || n.nspname as v
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname not in ('plpgsql') order by 1`);

await juntar('SCHEMA ', `
  select nspname as v from pg_namespace
   where nspname in ('registro', 'util', 'extensions') or nspname like 'tenant_%'
   order by 1`);

console.log(linhas.join('\n'));
await c.end();
