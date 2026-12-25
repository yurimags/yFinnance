// Prova destrutiva somente em um contêiner novo, efêmero, sem rede ou mounts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { IMAGEM } from './pacote-producao.mjs';
import { lerDiario, reconciliarExclusoes, selarDiario } from './diario-exclusoes.mjs';

const docker = (args, input) => execFileSync('docker', args, {
  input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000, windowsHide: true,
});
const instalar = readFileSync(new URL('diario-exclusoes.sql', import.meta.url), 'utf8');
const reverter = readFileSync(new URL('diario-reverter.sql', import.meta.url), 'utf8');
const cid = docker(['run', '--detach', '--rm', '--pull', 'never', '--network', 'none',
  '--log-driver', 'none', '--tmpfs', '/var/lib/postgresql/data', '--env',
  'POSTGRES_HOST_AUTH_METHOD=trust', IMAGEM]).toString().trim();
assert.match(cid, /^[a-f0-9]{64}$/);
try {
  const executar = (args, input) => docker(['exec', '-i', cid, ...args], input);
  const sql = (texto, db = 'postgres') => executar(['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', db], texto).toString().trim();
  const diario = db => lerDiario({ query: async consulta => ({
    rows: [JSON.parse(sql('begin read only; select to_jsonb(d) from (' + consulta + ') d; rollback;', db))],
  }) }, 'hml');
  for (let i = 0; ; i++) {
    try {
      executar(['pg_isready', '-q', '-U', 'postgres', '-h', '127.0.0.1']);
      break;
    } catch (e) {
      if (i > 90) throw e;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  }
  const aplicar = "begin; set local yf.diario_ambiente='hml';" + instalar + '\ncommit;';
  const desfazer = "begin; set local yf.diario_ambiente='hml';" +
    "select set_config('yf.diario_origem',origem::text,true) is not null from registro.diario_estado;" +
    reverter + '\ncommit;';
  sql(`
    create database recuperado;
    create role yf_runtime;
    create role yf_provisionador;
    create schema registro;
    create schema tenant_remover;
    create schema tenant_preservar;
    create table registro._yf_assinantes(assinante_id bigint generated always as identity primary key, tenant text unique);
    grant usage on schema registro to yf_runtime, yf_provisionador;
    grant select, insert, delete on registro._yf_assinantes to yf_provisionador;
    insert into registro._yf_assinantes (tenant) values ('remover'), ('preservar');
  `);
  sql(aplicar);
  sql(desfazer);
  sql(aplicar);
  assert.throws(() => sql('truncate registro._yf_assinantes;'));
  assert.throws(() => sql('update registro._yf_assinantes set assinante_id=default;'));
  sql("begin;set local role yf_provisionador;delete from registro._yf_assinantes;rollback;");
  const inicial = await diario('postgres');
  assert.equal(inicial.cursor, '0');
  const dump = executar(['pg_dump', '-U', 'postgres', '--format=custom', '-d', 'postgres']);
  sql(`
    begin;
    drop schema tenant_remover;
    set local role yf_provisionador;
    delete from registro._yf_assinantes where tenant='remover';
    insert into registro._yf_assinantes (tenant) values ('remover');
    commit;
    create schema tenant_remover;
  `);
  assert.throws(() => sql(desfazer));
  assert.throws(() => sql('set role yf_runtime;select * from registro.diario_exclusoes;'));
  assert.equal(sql(`
    grant select on registro.diario_exclusoes to yf_runtime;
    create policy yf_operacoes on registro.diario_exclusoes for all to yf_runtime using(true) with check(true);
    set role yf_runtime;
    select count(*) from registro.diario_exclusoes;
  `), '0');
  const corrente = await diario('postgres');
  assert.equal(corrente.cursor, '1');
  const chave = randomBytes(32);
  const cifrado = selarDiario(corrente, chave, 'hml', selarDiario(inicial, chave, 'hml'));
  executar(['pg_restore', '-U', 'postgres', '-d', 'recuperado', '--exit-on-error', '--single-transaction'], dump);
  const restaurado = await diario('recuperado');
  const { origem, cursor, corte } = corrente;
  const parametros = { restaurado, cifrado, ambiente: 'hml', chave, marcoFinal: { origem, cursor, corte } };
  const local = texto => sql(texto, 'recuperado');
  const fixture = id => {
    assert.equal(id, corrente.eventos[0].identidade);
    return "select a.tenant from registro.diario_identidades i join registro._yf_assinantes a using(assinante_id) where i.identidade='" + id + "'::uuid";
  };
  const destino = {
    isolado: true, origem: restaurado.origem,
    presente: id => !!local(fixture(id)),
    excluirPorIdentidade: id => {
      assert.equal(local(fixture(id)), 'remover');
      local("begin;drop schema tenant_remover; delete from registro._yf_assinantes where tenant='remover';commit;");
    },
    ausenciaConfirmada: id => !local(fixture(id)) && local("select to_regnamespace('tenant_remover') is null") === 't',
  };
  assert.deepEqual(await reconciliarExclusoes(parametros, destino), { conferidas: 1, reaplicadas: 1 });
  assert.deepEqual(await reconciliarExclusoes(parametros, destino), { conferidas: 1, reaplicadas: 0 });
  assert.equal(local("select count(*) from registro._yf_assinantes where tenant='preservar' and to_regnamespace('tenant_preservar') is not null"), '1');
  assert.equal(sql("select count(*) from registro._yf_assinantes where tenant='remover'"), '1');
  console.log(JSON.stringify({ ok: true, sintetico: true, rollback: true, reversao: true, rls: true,
    exclusoesReaplicadas: 1, repeticao: 0, preservadas: 1 }));
} finally {
  docker(['rm', '--force', cid]);
}
