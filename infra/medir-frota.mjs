#!/usr/bin/env node
/**
 * medir-frota.mjs — quanto custa manter N assinantes abertos (Fase D, §5.6).
 *
 * NÃO é portão. É a medição que o §5.6 pede — *"o número em que isso dói ainda
 * não foi medido"* —, e existe para que a decisão sobre despejo no cache do
 * resolvedor venha de um número e não de desconforto.
 *
 * Uso:  node infra/medir-frota.mjs [N]
 *
 * Ele provisiona N assinantes num diretório temporário, resolve todos pelo
 * `Host` (que é o que abre o banco de cada um) e imprime tempo, memória e
 * tamanho do cache. Não sobe servidor: o que se quer medir é o custo por banco
 * aberto, e o HTTP só acrescentaria ruído.
 *
 * ⚠️ O diretório temporário fica no disco ao terminar, e o caminho é impresso.
 * Apagar N bancos SQLite abertos é justamente a operação que falha no Windows,
 * e um erro de limpeza no fim jogaria fora a medição inteira.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { prepararBanco } from '../src/app.mjs';
import { provisionarAssinante } from '../src/provisionar.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { abrirRegistro, listar } from '../src/core/assinantes.mjs';
import { fechar } from '../src/core/db.mjs';

const N = Number(process.argv[2] ?? 50);
const DOMINIO = 'yfinnance.exemplo.com';
const SENHA = 'uma senha bem longa 123';

const mb = (b) => (b / 1024 / 1024).toFixed(1);
const linha = (k, v) => process.stdout.write(`${k.padEnd(34)} ${v}\n`);

/**
 * Quantos DESCRITORES o processo tem abertos (Fase G, §5.5).
 *
 * O `criarResolvedor` diz, no próprio cabeçalho, que *"com N assinantes ativos,
 * são N descritores de arquivo abertos"*, e que o número em que isso dói não foi
 * medido. O RSS por assinante já era medido desde a Fase D; o descritor não, e é
 * ele que bate primeiro num container com `ulimit -n` baixo — a falha não é
 * lentidão, é `EMFILE` no meio de uma requisição.
 *
 * ⚠️ NÃO dá para medir isto com `process.report`: os handles que interessam são
 * abertos pelo SQLite em código nativo, e o libuv não os conhece. O que se lê
 * aqui é a contagem do SISTEMA OPERACIONAL para este processo, e ela é
 * inevitavelmente por plataforma:
 *
 *   - Linux/macOS: `/proc/self/fd` (macOS não tem, e cai no `null`);
 *   - Windows: `HandleCount` do processo — que conta MAIS que arquivo (thread,
 *     evento, chave de registro). Serve para a DERIVADA — quanto sobe por
 *     assinante aberto —, não para o valor absoluto.
 *
 * Devolve `null` onde não sabe medir, e quem imprime diz "não medido". Um zero
 * silencioso aqui seria pior que a ausência: ele viraria "medido, e é zero".
 */
function contarDescritores() {
  try {
    if (process.platform === 'linux') return fs.readdirSync('/proc/self/fd').length;
    if (process.platform === 'win32') {
      const saida = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).HandleCount`],
        { encoding: 'utf8', timeout: 20000 },
      ).trim();
      const n = Number(saida);
      return Number.isInteger(n) ? n : null;
    }
    return null;
  } catch {
    return null;
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-medir-'));
process.stdout.write(`diretório: ${dir}\n\n`);

const t0 = process.hrtime.bigint();
for (let i = 0; i < N; i++) {
  provisionarAssinante(dir, { email: `cliente${i}@exemplo.com`, senha: SENHA, nome: 'Dono' });
}
const tProv = Number((process.hrtime.bigint() - t0) / 1000000n);

const registro = abrirRegistro(dir);
const tenants = listar(registro).map((a) => a.tenant);

const fdAntes = contarDescritores();
const antes = process.memoryUsage();
const resolvedor = criarResolvedor({
  dirDados: dir,
  dominio: DOMINIO,
  registro,
  preparar: (o) => prepararBanco({ ...o, comBackupAutomatico: false, silencioso: true }),
});

const t1 = process.hrtime.bigint();
for (const t of tenants) resolvedor.resolver(`${t}.${DOMINIO}`);
const tFrio = Number((process.hrtime.bigint() - t1) / 1000000n);

const t2 = process.hrtime.bigint();
for (const t of tenants) resolvedor.resolver(`${t}.${DOMINIO}`);
const tQuente = Number((process.hrtime.bigint() - t2) / 1000000n);

const depois = process.memoryUsage();
const fdDepois = contarDescritores();

linha('assinantes', N);
linha('provisionar todos', `${tProv} ms  (${(tProv / N).toFixed(1)} ms cada)`);
linha('1a resolução (abre o banco)', `${tFrio} ms  (${(tFrio / N).toFixed(2)} ms cada)`);
linha('2a resolução (cache quente)', `${tQuente} ms  (${(tQuente / N).toFixed(3)} ms cada)`);
linha('bancos abertos no cache', resolvedor.abertos);
linha('RSS antes → depois', `${mb(antes.rss)} → ${mb(depois.rss)} MB  (+${mb(depois.rss - antes.rss)})`);
linha('heap usado antes → depois', `${mb(antes.heapUsed)} → ${mb(depois.heapUsed)} MB`);
linha('external antes → depois', `${mb(antes.external)} → ${mb(depois.external)} MB`);
linha('descritores antes → depois', fdAntes === null || fdDepois === null ? 'NÃO MEDIDO nesta plataforma' : fdAntes + ' → ' + fdDepois + '  (+' + (fdDepois - fdAntes) + ')');
linha('por assinante aberto (descritor)', fdAntes === null || fdDepois === null ? 'NÃO MEDIDO' : ((fdDepois - fdAntes) / N).toFixed(2));
linha('por assinante aberto', `${((depois.rss - antes.rss) / N / 1024).toFixed(0)} KB de RSS`);

resolvedor.fecharTudo();
fechar(registro);
process.stdout.write(`\napague à mão quando terminar: ${dir}\n`);
