/**
 * setup.mjs — o que TODA suíte precisa antes da primeira linha dela. NÃO é um
 * teste, e não declara nenhum.
 *
 * ## ⛔ Por que ele existe, e por que não bastava pôr isto em `ajuda.mjs`
 *
 * `DATABASE_URL` é o que decide se a suíte tem banco. `tests/ajuda.mjs` a
 * carrega — mas só para quem o importa, e nem toda suíte importa: as que
 * exercitam `core/` direto (`assinantes`, `seguranca`, `migracoes`) montam o
 * próprio cenário e nunca tocaram nas fixtures.
 *
 * O sintoma disso é o pior que uma suíte pode ter: `ErroDeConexao: DATABASE_URL
 * não está definida` **depois que o teste terminou**, como `unhandledRejection`
 * — o teste "passa", a rejeição aparece solta no fim, e o relatório fica com um
 * verde que não significa nada. Medido em 21/08/2026, em 25 testes de
 * `seguranca.test.mjs` de uma vez.
 *
 * ## Como ele é carregado
 *
 * Por `--import` no `npm test`, e não por import de cada arquivo. A diferença
 * importa: `--import` roda ANTES de qualquer módulo da suíte ser avaliado,
 * então um módulo que leia `process.env.DATABASE_URL` na CARGA — e
 * `core/conexao.mjs` quase o faz — já a encontra.
 *
 * ⚠️ O runner do Node repassa os `execArgv` aos processos filhos de cada
 * arquivo de teste, então uma linha no `package.json` cobre as 56 suítes.
 *
 * ## ⛔ O que ele NÃO faz
 *
 * Não cria schema, não migra e não limpa nada. Isolamento é por suíte
 * (`bancoMigrado`/`registroMigrado` de `ajuda.mjs`, com `drop schema` no
 * teardown), e um setup global que criasse estado compartilhado faria as suítes
 * passarem a depender da ordem em que rodam.
 */
import { carregarEnv } from '../src/core/env.mjs';

carregarEnv();
