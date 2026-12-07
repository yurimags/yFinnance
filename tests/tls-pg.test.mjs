import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';

test('URL não desliga TLS nem substitui a CA; conexão remota verifica certificado em todos os ambientes',()=>{
  for(const ambiente of ['preview','development','']){
    const o=opcoesTlsPg('postgres://teste:senha@banco.exemplo.invalid/db?sslmode=disable&sslrootcert=outra&sslkey=outra&sslcert=outro',{ambiente:{VERCEL_ENV:ambiente}});
    assert.equal(o.ssl.rejectUnauthorized,true);
    assert.equal(new URL(o.connectionString).search,'');
  }
  assert.throws(()=>opcoesTlsPg('postgres://teste:senha@banco.exemplo.invalid/db',{ambiente:{VERCEL_ENV:'production'}}),/CA/);
  const o=opcoesTlsPg('postgres://teste:senha@banco.exemplo.invalid/db?sslmode=no-verify',{ambiente:{YF_PG_CA:'CA sintética'}});
  assert.deepEqual(o.ssl,{ca:'CA sintética',rejectUnauthorized:true});
});

test('CA incorreta é recusada pelo driver no PostgreSQL sintético local',async()=>{
  const u=new URL(process.env.DATABASE_URL);
  assert.equal(u.hostname,'127.0.0.1');
  u.searchParams.set('sslmode','disable');
  const c=new pg.Client(opcoesTlsPg(u.href,{ambiente:{YF_PG_CA:'CA incorreta sintética'}}));
  try { await assert.rejects(()=>c.connect()); } finally { await c.end(); }
});
