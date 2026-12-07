import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {abrir, transacao} from '../src/core/banco.mjs';
import {prepararTenant} from '../src/app.mjs';
import {criarSchema, dropSchema} from '../src/core/esquemas.mjs';
import {criarBackup} from '../src/core/backup.mjs';
import {restaurarTenant} from '../src/manutencao.mjs';
import {abrirBackup} from '../src/core/chaves-dados.mjs';
import {opcoesTlsPg} from '../src/core/tls-pg.mjs';

const operador = new URL(process.env.DATABASE_URL);
const execucaoLocal = operador.hostname === '127.0.0.1';
operador.username = 'yf_runtime';
const url = process.env.YF_DATABASE_URL_TESTE_EXECUCAO || (execucaoLocal ? operador.href : null);

test('Migração, saldos, faturas e restauração com o papel de execução sob RLS', {
  skip: !url || !process.env.YF_CHAVES_DADOS,
}, async () => {
  const pool = new pg.Pool({...opcoesTlsPg(url), max:1});
  const a = 't' + randomBytes(12).toString('hex');
  const b = 't' + randomBytes(12).toString('hex');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-protecao-'));
  const antigas = path.join(temp, 'tenant');
  fs.mkdirSync(antigas);
  const migrations = new URL('../src/migrations-pg/tenant/', import.meta.url);
  for (const nome of fs.readdirSync(migrations).filter((n) => /^00[1-4]-/.test(n))) {
    fs.copyFileSync(new URL(nome, migrations), path.join(antigas, nome));
  }

  try {
    await criarSchema(a);
    await criarSchema(b);
    const {db: legado} = await prepararTenant(a, {dirMigrations:antigas,silencioso:true});
    const {db: segundo} = await prepararTenant(b, {silencioso:true});
    const criarConta = (db, nome, saldo) => db.um(
      `insert into contas (nome,tipo,instituicao,saldo_inicial_centavos,data_saldo_inicial,criado_em,atualizado_em)
       values ($1,'conta_corrente','Instituição sintética',$2,'2026-12-01','2026-12-01','2026-12-01') returning conta_id`,
      [nome,saldo],
    );
    await criarConta(legado, 'conta-sintetica-alfa', 120034);
    const cartao = await legado.um(
      `insert into contas (nome,tipo,data_saldo_inicial,dia_fechamento,dia_vencimento,criado_em,atualizado_em)
       values ('cartao-alfa','cartao_credito','2026-12-01',10,17,'2026-12-01','2026-12-01') returning conta_id`,
    );
    const fatura = await legado.um(
      `insert into faturas (conta_id,mes_referencia,data_fechamento,data_vencimento,criado_em,atualizado_em)
       values ($1,'2026-12','2026-12-10','2026-12-17','2026-12-01','2026-12-01') returning fatura_id`,
      [cartao.conta_id],
    );
    await legado.executar(
      `insert into transacoes (conta_id,data,descricao_original,descricao,valor_centavos,origem,hash_dedupe,
        fatura_id,criado_em,atualizado_em)
       values ($1,'2026-12-02','Pix sintético','compra-sintetica-alfa',-3321,'manual','dedupe-a',$2,'2026-12-02','2026-12-02')`,
      [cartao.conta_id, fatura.fatura_id],
    );
    const saldos = await legado.todos('select conta_id,saldo_centavos from v_saldos order by conta_id');
    const faturas = await legado.todos('select fatura_id,total_centavos from v_faturas order by fatura_id');
    await prepararTenant(a, {silencioso:true, antesDeAplicar:() => criarBackup(legado,temp,{prefixo:'pre-migracao-005'})});
    await criarConta(segundo, 'conta-sintetica-bravo', 50012);

    const execA = abrir(legado.schema,{pool});
    const execB = abrir(segundo.schema,{pool});
    const papel = await execA.um('select current_user nome, rolbypassrls from pg_roles where rolname=current_user');
    assert.deepEqual(papel,{nome:'yf_runtime',rolbypassrls:false});
    assert.deepEqual(await execA.todos('select conta_id,saldo_centavos from v_saldos order by conta_id'),saldos);
    assert.deepEqual(await execA.todos('select fatura_id,total_centavos from v_faturas order by fatura_id'),faturas);
    assert.equal((await execB.um('select saldo_centavos from v_saldos')).saldo_centavos,50012);
    assert.equal((await execA.um('select count(*)::int n from "'+segundo.schema+'".contas')).n,0);
    assert.equal((await execB.um('select count(*)::int n from "'+legado.schema+'".v_faturas')).n,0);
    await assert.rejects(() => execB.executar('insert into "'+legado.schema+'".contas (nome,tipo,data_saldo_inicial,criado_em,atualizado_em) values ($1,$2,$3,$3,$3)',
      ['prova-de-escrita-cruzada','dinheiro','2026-12-01']), {code:'42501'});
    assert.equal((await pool.query('select count(*)::int n from "'+legado.schema+'".contas')).rows[0].n,0);
    const persistido = await legado.um('select to_jsonb(t)::text linha, octet_length(t._yf_conteudo) bytes from _yf_transacoes t');
    assert.ok(persistido.bytes >= 68);
    assert.doesNotMatch(persistido.linha, /compra-sintetica-alfa|2026-12-02|"valor_centavos"/);
    const backup = await criarBackup(execA,temp);
    const arquivo = fs.readFileSync(backup,'utf8');
    assert.doesNotMatch(arquivo,/compra-sintetica-alfa|Pix sintético/);
    const envelope = JSON.parse(arquivo);
    envelope.tag = (envelope.tag.startsWith('a') ? 'b' : 'a') + envelope.tag.slice(1);
    assert.throws(()=>abrirBackup(JSON.stringify(envelope),legado.schema));
    await transacao(execA, x=>x.executar('update transacoes set valor_centavos = -5577'));
    assert.equal((await execA.um('select total_centavos from v_faturas')).total_centavos,-5577);
    // A12-102: simula sequência recém-criada no destino do desastre. O teste
    // não a recompõe; restaurarTenant precisa fazê-lo, ou o INSERT colide.
    const sequencia=await legado.um("select pg_get_serial_sequence(quote_ident($1)||'._yf_contas','conta_id') seq",[legado.schema]);
    await legado.um('select setval($1,1,false)',[sequencia.seq]);
    await restaurarTenant(a,backup,{dirBackups:temp});
    assert.deepEqual(await execA.todos('select conta_id,saldo_centavos from v_saldos order by conta_id'),saldos);
    assert.deepEqual(await execA.todos('select fatura_id,total_centavos from v_faturas order by fatura_id'),faturas);
    const novaConta=await criarConta(execA,'Conta depois de restaurar',0);
    assert.ok(novaConta.conta_id>Math.max(...saldos.map(c=>c.conta_id)),'restauração recompõe sequência antes da próxima escrita');
  } finally {
    await pool.end();
    await dropSchema(a);
    await dropSchema(b);
  }
});

