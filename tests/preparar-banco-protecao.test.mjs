import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { registroMigrado, fecharBanco } from './ajuda.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { contarRegistro } from '../src/ferramentas/preparar-banco.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';

test('recriação conta dados cifrados e novas tabelas sem chave de decifragem e bloqueia escritas até a decisão', async t => {
  const db=await registroMigrado();t.after(()=>fecharBanco(db));
  await assinantes.criar(db,{tenant:'teste-protecao-cli',email:'cli@qa.invalid',estado:'ativa'});
  await db.exec('create table tabela_nova (id integer primary key); insert into tabela_nova values (1)');
  const c=new pg.Client(opcoesTlsPg(process.env.DATABASE_URL));
  const escritor=new pg.Client(opcoesTlsPg(process.env.DATABASE_URL));
  await c.connect();await escritor.connect();
  let gravacao;
  try {
    const {rows:[{pid}]}=await escritor.query('select pg_backend_pid() pid');
    const {rows:[{sql}]}=await escritor.query("select format('insert into %I.tabela_nova values (2)', $1::text) sql",[db.schema]);
    await c.query('begin');
    const contagens=await contarRegistro(c,{schema:db.schema,bloquear:true});
    assert.equal(contagens._yf_assinantes,1,'a view cifrada não pode ser confundida com tabela vazia');
    assert.equal(contagens.tabela_nova,1,'o inventário não depende de lista antiga de tabelas');
    assert.ok(!Object.hasOwn(contagens,'_migrations'));
    gravacao=escritor.query(sql); // await-ok: concorrência intencional; awaited após liberar locks em finally
    let bloqueado=false;
    const limite=Date.now()+3000;
    do {
      const {rows:[r]}=await c.query('select wait_event_type from pg_stat_activity where pid=$1',[pid]);
      bloqueado=r?.wait_event_type==='Lock';
      if(!bloqueado)await new Promise(resolve=>setImmediate(resolve));
    } while(!bloqueado&&Date.now()<limite);
    assert.ok(bloqueado,'escrita nova aguarda a decisão, não entra entre contagem e DROP');
  } finally {
    await c.query('rollback');
    if(gravacao)await gravacao;
    await c.end();await escritor.end();
  }
  assert.equal((await db.um('select count(*)::int n from tabela_nova')).n,2);
});

test('falha de permissão ao contar tabela impede recriação em vez de contar zero', async t => {
  const db=await registroMigrado();t.after(()=>fecharBanco(db));
  await db.exec('create table tabela_nova (id integer); insert into tabela_nova values (1)');
  const c=new pg.Client(opcoesTlsPg(process.env.DATABASE_URL));await c.connect();
  try {
    await c.query('begin');await c.query('set local role yf_runtime');
    await assert.rejects(()=>contarRegistro(c,{schema:db.schema}),e=>e.code==='42501');
  } finally {await c.query('rollback');await c.end();}
  assert.equal((await db.um('select count(*)::int n from tabela_nova')).n,1);
});
