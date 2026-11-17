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
import process from 'node:process';
import { carregarEnv, exigirAlvoDoEnv } from '../src/core/env.mjs';
import { ErroDeConfiguracao } from '../src/core/modo.mjs';

carregarEnv();

/**
 * ⛔ A SUÍTE NÃO SOBE CONTRA UM BANCO QUE NÃO É O DO `.env` (AUD-014).
 *
 * Uma `DATABASE_URL` esquecida na janela do terminal vence o `.env` em
 * silêncio. A suíte cria e derruba schema e escreve no registro: contra a
 * produção, isso é dano. Sai aqui, antes de qualquer teste abrir conexão.
 */
try {
  exigirAlvoDoEnv();
} catch (e) {
  if (!(e instanceof ErroDeConfiguracao)) throw e;
  process.stderr.write(`
⛔ suíte recusada: ${e.message}

`);
  process.exit(9);
}

/**
 * ⛔ O TETO DE CONEXÕES DA SUÍTE, e por que ele mora aqui.
 *
 * `node --test` roda os arquivos em PARALELO — um processo por arquivo, tantos
 * quantos forem os núcleos. Cada processo abre o próprio pool, e o pool padrão
 * é `max: 3`. Com 8 arquivos em voo são 24 conexões de um lado só, contra um
 * `max_connections` de 60 medido no projeto de desenvolvimento.
 *
 * Medido em 21/08/2026: a suíte inteira TRAVOU — parou de emitir resultado e
 * ficou pendurada — e, com ela pendurada, uma conexão nova pela porta de sessão
 * era recusada com `ECONNRESET` antes mesmo do TLS. Não é lentidão: é a fila do
 * pooler cheia, e `pool.connect()` esperando por vaga que não vem.
 *
 * Um pool por processo de teste basta: dentro de um arquivo os casos rodam em
 * sequência, então a segunda e a terceira conexões nunca serviram para nada
 * aqui — só ocupavam vaga do arquivo vizinho.
 *
 * ⚠️ Não confunda com o teto de PRODUÇÃO: lá o pool serve requisições
 * concorrentes na mesma instância, e 3 é o número certo. Quem manda em produção
 * é o default de `core/conexao.mjs`, e ele não muda por causa desta linha.
 */
if (!process.env.YF_PG_POOL_MAX) process.env.YF_PG_POOL_MAX = '1';
