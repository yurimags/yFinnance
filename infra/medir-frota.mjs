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
 * ## ⛔ O QUE MUDOU COM O POSTGRES, e por que o número medido é outro
 *
 * Na era do SQLite, "assinante aberto" era um ARQUIVO aberto: N assinantes
 * eram N descritores, e o limite que doía primeiro era `ulimit -n` — a falha
 * não era lentidão, era `EMFILE` no meio de uma requisição. Esse custo
 * **deixou de existir**: em Postgres o handle de `core/banco.mjs` é um par
 * (schema, pool), a conexão é tomada emprestada por unidade de trabalho, e o
 * pool é módulo-global. Mil assinantes em cache são mil objetos pequenos e
 * `YF_PG_POOL_MAX` conexões, não mil descritores.
 *
 * Então a contagem de descritores saiu daqui. Ela não foi "esquecida": ela
 * mediria o nada, e um número que mede o nada é pior que número nenhum — ele
 * entra em decisão como se significasse algo.
 *
 * O que sobrou, e continua valendo: quanto de RSS custa cada handle no cache, e
 * quanto custa a PRIMEIRA resolução (que vai ao registro pela rede) contra a
 * segunda (que bate no cache). É essa razão que decide se vale despejar.
 *
 * ## ⚠️ O N padrão caiu de 50 para 5, de propósito
 *
 * Cada assinante provisionado é um SCHEMA com ~83 objetos de catálogo, num
 * Postgres compartilhado e com cota. Uma rodada de 50 já foi o suficiente, na
 * Fase P, para levar o projeto de desenvolvimento a somente-leitura. O padrão
 * baixo é a cinta; quem quiser 50 pede 50, sabendo o que pede.
 *
 * ⛔ E este script DERRUBA o que criou, ao terminar e também no caminho de erro.
 * A versão anterior imprimia "apague à mão quando terminar" — o que, medido, é
 * o mesmo que não apagar.
 */
import process from 'node:process';
import { provisionarAssinante } from '../src/provisionar.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { abrirRegistro, listar } from '../src/core/assinantes.mjs';
import { prepararTenant } from '../src/app.mjs';
import { dropSchema } from '../src/core/esquemas.mjs';
import { fechar } from '../src/core/banco.mjs';
import { fechar as fecharPool } from '../src/core/conexao.mjs';
import { carregarEnv } from '../src/core/env.mjs';

/**
 * ⛔ Sem isto o script morre em `DATABASE_URL não está definida`, e a mensagem
 * manda procurar um `.env` ausente que está lá. Os testes carregam o ambiente
 * em `tests/setup.mjs`; um script de `infra/` roda fora dele e tem de carregar
 * o seu.
 */
carregarEnv();

const N = Number(process.argv[2] ?? 5);
const DOMINIO = 'yfinnance.exemplo.com';
const SENHA = 'uma senha bem longa 123';

const mb = (b) => (b / 1024 / 1024).toFixed(1);
const linha = (k, v) => process.stdout.write(`${k.padEnd(34)} ${v}\n`);

const criados = [];
let registro = null;

async function limpar() {
  for (const tenant of criados) {
    try {
      await dropSchema(tenant);
    } catch (e) {
      process.stderr.write(`não consegui derrubar ${tenant}: ${e.message}\n`);
    }
    try {
      await registro?.executar('delete from assinantes where tenant = $1', [tenant]);
    } catch { /* a linha pode já ter sumido junto com o schema */ }
  }
  if (registro) await fechar(registro).catch(() => {});
  await fecharPool().catch(() => {});
}

try {
  registro = await abrirRegistro();

  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) {
    const r = await provisionarAssinante({
      email: `medir-frota-${Date.now()}-${i}@exemplo.invalid`,
      senha: SENHA,
      nome: 'Dono',
      registro,
    });
    criados.push(r.assinante.tenant);
  }
  const tProv = Number((process.hrtime.bigint() - t0) / 1000000n);

  const todos = await listar(registro);
  const tenants = todos.map((a) => a.tenant).filter((t) => criados.includes(t));

  const antes = process.memoryUsage();
  const resolvedor = criarResolvedor({
    dominio: DOMINIO,
    registro,
    preparar: ({ tenant, ...resto }) => prepararTenant(tenant, { ...resto, silencioso: true }),
  });

  const t1 = process.hrtime.bigint();
  for (const t of tenants) await resolvedor.resolver(`${t}.${DOMINIO}`);
  const tFrio = Number((process.hrtime.bigint() - t1) / 1000000n);

  const t2 = process.hrtime.bigint();
  for (const t of tenants) await resolvedor.resolver(`${t}.${DOMINIO}`);
  const tQuente = Number((process.hrtime.bigint() - t2) / 1000000n);

  const depois = process.memoryUsage();

  linha('assinantes', tenants.length);
  linha('provisionar todos', `${tProv} ms  (${(tProv / N).toFixed(1)} ms cada)`);
  linha('1a resolução (vai ao registro)', `${tFrio} ms  (${(tFrio / N).toFixed(2)} ms cada)`);
  linha('2a resolução (cache quente)', `${tQuente} ms  (${(tQuente / N).toFixed(3)} ms cada)`);
  linha('handles no cache', resolvedor.abertos);
  linha('RSS antes → depois', `${mb(antes.rss)} → ${mb(depois.rss)} MB  (+${mb(depois.rss - antes.rss)})`);
  linha('heap usado antes → depois', `${mb(antes.heapUsed)} → ${mb(depois.heapUsed)} MB`);
  linha('external antes → depois', `${mb(antes.external)} → ${mb(depois.external)} MB`);
  linha('por assinante aberto', `${((depois.rss - antes.rss) / N / 1024).toFixed(0)} KB de RSS`);

  await resolvedor.fecharTudo();
} finally {
  await limpar();
}
