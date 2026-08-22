#!/usr/bin/env node
/**
 * preparar-banco.mjs — deixa um Postgres VAZIO pronto para receber assinantes.
 *
 * É o primeiro comando a rodar contra um projeto novo, e o único que toca o
 * banco fora de qualquer schema de assinante. Faz duas coisas, nesta ordem:
 *
 *   1. o BOOTSTRAP — `extensions`, `util` e as cinco funções. Idempotente;
 *   2. o REGISTRO  — `create schema registro` e as migrations dele.
 *
 * ## ⛔ Ele usa a conexão de SESSÃO, não o pooler
 *
 * `create extension` exige privilégio que o papel do pooler pode não ter, e o
 * pooler em modo transação não é lugar de DDL longa. `DATABASE_URL_SESSAO`
 * (porta 5432) é obrigatória aqui; `DATABASE_URL` (6543) é o que a aplicação
 * usa, e só ela.
 *
 * ## ⛔⛔ E ELE PREPARAVA DOIS BANCOS DIFERENTES NA MESMA EXECUÇÃO
 *
 * Este é o defeito mais caro que esta ferramenta já teve, e ele foi medido em
 * 22/08/2026 preparando um banco de PRODUÇÃO recém-criado (Fase R, R.7.2).
 *
 * Os passos 1 e 2 — bootstrap e `create schema registro` — usavam o cliente
 * montado a partir de `DATABASE_URL_SESSAO`, o alvo que o operador escolheu.
 * O passo 3 chamava `abrir(SCHEMA_REGISTRO)` **sem pool**, e `abrir` cai no
 * pool padrão da aplicação — que lê `DATABASE_URL`, do `.env`.
 *
 * O resultado, com `.env` apontando para desenvolvimento:
 *
 *   · produção recebeu `extensions`, `util` e um `registro` **VAZIO**;
 *   · o executor de migrations rodou contra o **DESENVOLVIMENTO**;
 *   · e a última linha do relatório — "registro na versão 1" — era o banco
 *     ERRADO respondendo, com cara de sucesso.
 *
 * ⚠️ Naquele dia nada quebrou porque o dev já estava na versão 1 e nada foi
 * aplicado. Com UMA migration de registro pendente, ela teria sido aplicada em
 * desenvolvimento enquanto o operador lia "preparando produção" — e o dano
 * apareceria depois, sem ninguém saber de onde veio.
 *
 * ⛔ A correção é o pool ir por PARÂMETRO até o fim. Um comando que recebe o
 * alvo numa variável não pode ter um passo que pergunta o alvo a outra.
 * Há portão em `tests/npm-run.test.mjs`.
 *
 * ## ⛔ `--recriar-registro` DESTRÓI, e por isso tem três travas
 *
 * Ele derruba `registro` inteiro — assinantes, admins, trilha de auditoria e o
 * histórico de eventos do Stripe. As travas, todas as três:
 *
 *   - modo SECO por default: sem `--confirmar` ele só descreve;
 *   - **CONTA AS LINHAS antes** e recusa se qualquer tabela tiver dado. Não há
 *     `--forcar`: se há dado, a resposta é `pg_dump` e uma migration, não este
 *     comando;
 *   - só existe para o caso que o motivou — o `registro` do banco de
 *     desenvolvimento aplicado à mão, sem arquivo, com cinco divergências
 *     contra as convenções do schema de assinante (ver o cabeçalho de
 *     `src/migrations-pg/registro/001-inicial.sql`).
 *
 * ⚠️ Use sempre `--` antes das flags no `npm run`. Sem ele o npm engole a flag
 * em silêncio e o comando cai em modo seco **sem avisar**.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import pg from 'pg';
import { carregarEnv } from '../core/env.mjs';
import { migrar, versaoDoSchema } from '../core/migracoes.mjs';
import { abrir, fechar } from '../core/banco.mjs';
import { SCHEMA_REGISTRO } from '../core/esquemas.mjs';
import { RAIZ, DIR_MIGRATIONS_REGISTRO, DIR_MIGRATIONS_BOOTSTRAP } from '../app.mjs';

const AS_TABELAS_DO_REGISTRO = ['assinantes', 'admins', 'stripe_eventos', 'admin_sessoes', 'admin_auditoria'];

function lerArgs(argv) {
  return {
    confirmar: argv.includes('--confirmar'),
    recriarRegistro: argv.includes('--recriar-registro'),
  };
}

/** Conta as linhas de cada tabela do registro. `null` se o schema não existe. */
async function contarRegistro(cliente) {
  const existe = await cliente.query('select 1 from pg_namespace where nspname = $1', [SCHEMA_REGISTRO]);
  if (existe.rowCount === 0) return null;

  const contagens = {};
  for (const t of AS_TABELAS_DO_REGISTRO) {
    try {
      const r = await cliente.query(`select count(*)::int as c from registro.${t}`);
      contagens[t] = r.rows[0].c;
    } catch {
      // A tabela pode não existir num registro parcial. Ausente conta como 0,
      // e a diferença aparece na listagem final.
      contagens[t] = 0;
    }
  }
  return contagens;
}

export async function prepararBancoInteiro({ argv = [], saida = console } = {}) {
  const args = lerArgs(argv);
  carregarEnv({ raiz: RAIZ });

  const url = process.env.DATABASE_URL_SESSAO;
  if (!url) {
    throw new Error(
      'DATABASE_URL_SESSAO não está definida. Este comando exige a conexão DIRETA (porta 5432), '
      + 'não o pooler: `create extension` pede privilégio que o pooler pode não ter.',
    );
  }

  const cliente = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await cliente.connect();

  /**
   * ⛔ O pool do passo 3 nasce AQUI, da MESMA `url` dos passos 1 e 2.
   *
   * Ver o cabeçalho: sem isto o executor de migrations ia para `DATABASE_URL`,
   * e a ferramenta preparava dois bancos diferentes na mesma execução.
   *
   * ⚠️ `max: 1` porque não há concorrência aqui e a porta de sessão é a mais
   * cara de abrir — e porque uma migration é, por construção, uma coisa de cada
   * vez (regra 21).
   */
  const poolDaSessao = new pg.Pool({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
    max: 1,
  });

  try {
    const versaoPg = (await cliente.query('select version() as v')).rows[0].v.split(' ').slice(0, 2).join(' ');
    saida.log(`banco: ${versaoPg}`);

    // ---------------------------------------------------------------------
    // 1. BOOTSTRAP — idempotente, não passa pelo executor de migrations.
    // ---------------------------------------------------------------------
    const arquivosBootstrap = fs.readdirSync(DIR_MIGRATIONS_BOOTSTRAP).filter((n) => n.endsWith('.sql')).sort();
    for (const nome of arquivosBootstrap) {
      const sql = fs.readFileSync(path.join(DIR_MIGRATIONS_BOOTSTRAP, nome), 'utf8');
      await cliente.query(sql);
      saida.log(`✔ bootstrap ${nome}`);
    }

    // ---------------------------------------------------------------------
    // 2. REGISTRO — recriação destrutiva, se pedida E se estiver vazio.
    // ---------------------------------------------------------------------
    const contagens = await contarRegistro(cliente);
    if (contagens) {
      const total = Object.values(contagens).reduce((s, x) => s + x, 0);
      saida.log(`registro existe: ${Object.entries(contagens).map(([t, c]) => `${t}=${c}`).join(' ')}`);

      if (args.recriarRegistro) {
        if (total > 0) {
          throw new Error(
            `⛔ RECUSADO: registro tem ${total} linha(s). --recriar-registro só age sobre schema VAZIO. `
            + 'Com dado dentro, o caminho é `pg_dump` e uma migration nova — nunca este comando.',
          );
        }
        if (!args.confirmar) {
          saida.log('');
          saida.log('SECO: --recriar-registro derrubaria `registro` (vazio) e o recriaria pelo arquivo.');
          saida.log('Para aplicar de verdade, repita com `-- --recriar-registro --confirmar`.');
          return { seco: true, contagens };
        }
        await cliente.query('drop schema registro cascade');
        saida.log('⚠️ registro derrubado (estava vazio)');
      }
    }

    await cliente.query('create schema if not exists registro');
    saida.log('✔ schema registro');
  } finally {
    await cliente.end();
  }

  // -----------------------------------------------------------------------
  // 3. As migrations do registro, pelo executor — com checksum e histórico.
  //    ⛔ NO POOL DA SESSÃO — o mesmo alvo dos passos 1 e 2. Ver o cabeçalho.
  // -----------------------------------------------------------------------
  const banco = abrir(SCHEMA_REGISTRO, { pool: poolDaSessao });
  try {
    const r = await migrar(banco, DIR_MIGRATIONS_REGISTRO, {
      aoAplicar: (nome, ms) => saida.log(`✔ registro/${nome} (${ms}ms)`),
    });
    const versao = await versaoDoSchema(banco);
    saida.log(`registro na versão ${versao} (${r.aplicadas.length} aplicada(s) agora)`);
    return { seco: false, versao, aplicadas: r.aplicadas };
  } finally {
    await fechar(banco);
    await poolDaSessao.end();
  }
}

const executadoDireto = process.argv[1]
  && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href;

if (executadoDireto) {
  const { fechar: fecharPool } = await import('../core/conexao.mjs');
  try {
    await prepararBancoInteiro({ argv: process.argv.slice(2) });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await fecharPool();
  }
}
