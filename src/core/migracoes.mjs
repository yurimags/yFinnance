/**
 * migracoes.mjs — migrations SQL numeradas, imutáveis, com checksum.
 *
 * O DESENHO É O MESMO da versão SQLite: arquivos numerados, aplicados em ordem,
 * cada um em UMA transação; tabela `_migrations` com nome, checksum e
 * timestamp; checksum divergente de migration já aplicada ABORTA, porque
 * migration aplicada é imutável — editar uma já rodada é a forma mais comum de
 * dois bancos com o mesmo "número de versão" e schemas diferentes.
 *
 * ## O que mudou com o Postgres, e o que NÃO mudou
 *
 * Mudou o alvo: `db` (uma conexão para um arquivo) virou `banco` (um par
 * schema+pool de `core/banco.mjs`). `_migrations` mora DENTRO do schema — cada
 * assinante tem a própria versão, e é isso que permite `migrar:frota` iterar
 * schemas um a um sem que um assinante atrasado bloqueie os outros.
 *
 * ⛔ NÃO mudou a exigência de resguardo antes de migrar banco já povoado, e ela
 * é a razão de `antesDeAplicar` existir. Em SQLite isso era `VACUUM INTO`, que
 * este módulo chamava sozinho. Em Postgres o resguardo é `pg_dump --schema`, que
 * é um PROCESSO EXTERNO — e este módulo não executa processo. Quem sabe fazer
 * dump injeta a função; quem não injeta não migra banco povoado.
 *
 * ⚠️ A alternativa recusada foi deixar o resguardo opcional com default `null`.
 * Ela transformaria "esqueci de configurar o backup" em "migrei sem backup e
 * ninguém avisou" — que é exatamente a classe de falha silenciosa que o
 * checksum acima existe para impedir. Falhar fechado custa uma linha de
 * configuração; a outra escolha custa o banco de um cliente.
 *
 * ## ⚠️ Sobre DDL transacional
 *
 * O Postgres reverte DDL num `ROLLBACK`, e o SQLite também revertia — a
 * migration que falha no meio não deixa schema pela metade nos dois. O
 * resguardo NUNCA foi para esse caso: ele é para a migration que roda inteira,
 * com sucesso, e estava errada.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { transacao } from './banco.mjs';

/**
 * Onde as migrations moram, declarado AQUI e não em `app.mjs`.
 *
 * ⛔ A razão é um ciclo de import. `app.mjs` importa `http/rotas.mjs`, que
 * importa `http/api.mjs` — e `api.mjs` precisa saber onde estão as migrations
 * para responder `/api/estado`. Importar de `app.mjs` fecharia
 * `app → rotas → api → app`, e ESM tolera ciclo mas este projeto não: um ciclo
 * com efeito de topo (`rotas.mjs` chama `compilarRotas()` na carga) quebra pela
 * ORDEM de avaliação, com um erro que aponta para o módulo errado.
 *
 * `core/` não importa `http/` nem `app.mjs`, então a constante aqui não tem
 * como fechar ciclo nenhum. ⚠️ `app.mjs` REEXPORTA estes três nomes para os
 * chamadores antigos — a definição é uma só.
 */
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DIR_MIGRATIONS_TENANT = path.join(RAIZ, 'src', 'migrations-pg', 'tenant');
export const DIR_MIGRATIONS_REGISTRO = path.join(RAIZ, 'src', 'migrations-pg', 'registro');
export const DIR_MIGRATIONS_BOOTSTRAP = path.join(RAIZ, 'src', 'migrations-pg', 'bootstrap');

export class ErroDeMigracao extends Error {
  constructor(mensagem, detalhes = {}) {
    super(mensagem);
    this.name = 'ErroDeMigracao';
    Object.assign(this, detalhes);
  }
}

const RE_NOME = /^(\d{3})-[a-z0-9-]+\.sql$/;

/**
 * Checksum do conteúdo com quebras de linha normalizadas.
 *
 * Normalizar CRLF→LF é obrigatório no Windows: o git pode reescrever a quebra
 * de linha no checkout e, sem isso, o app abortaria para sempre por uma
 * diferença que não é de conteúdo.
 */
export function checksum(texto) {
  return crypto.createHash('sha256').update(texto.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

export function listarArquivos(dirMigrations) {
  if (!fs.existsSync(dirMigrations)) {
    throw new ErroDeMigracao(`diretório de migrations não encontrado: ${dirMigrations}`);
  }

  const nomes = fs.readdirSync(dirMigrations).filter((n) => n.endsWith('.sql')).sort();
  const vistos = new Set();

  const arquivos = nomes.map((nome) => {
    if (!RE_NOME.test(nome)) {
      throw new ErroDeMigracao(
        `nome de migration inválido: "${nome}". Use "NNN-descricao-em-kebab.sql" (ex.: 001-inicial.sql)`,
      );
    }
    const numero = Number(RE_NOME.exec(nome)[1]);
    if (vistos.has(numero)) throw new ErroDeMigracao(`número de migration duplicado: ${numero}`);
    vistos.add(numero);

    const caminho = path.join(dirMigrations, nome);
    const sql = fs.readFileSync(caminho, 'utf8');
    return { nome, numero, caminho, sql, checksum: checksum(sql) };
  });

  arquivos.forEach((a, i) => {
    if (a.numero !== i + 1) {
      throw new ErroDeMigracao(
        `sequência de migrations com lacuna: esperado ${String(i + 1).padStart(3, '0')}, encontrado "${a.nome}"`,
      );
    }
  });

  return arquivos;
}

/**
 * Cria `_migrations` se ela não existir.
 *
 * ⛔ A tabela é criada AQUI e também pela 001 de cada alvo, as duas com
 * `if not exists`, e a duplicação é deliberada: o executor precisa dela para
 * PLANEJAR (antes de qualquer migration rodar), e o arquivo precisa dela para
 * que o schema seja legível sem o executor na mão. Tirar de um dos dois lados
 * quebra um dos dois usos.
 */
async function garantirTabela(banco) {
  await banco.exec(`
    create table if not exists _migrations (
      nome        text    primary key,
      numero      integer not null,
      checksum    text    not null,
      aplicada_em text    not null,
      duracao_ms  integer not null
    )
  `);
  /**
   * ⛔ `alvo` — QUAL CONJUNTO de migrations produziu este schema.
   *
   * Ela nasceu de um diagnóstico ERRADO que o executor dava, e o erro errado é
   * pior que o erro. `_migrations` é chaveada por NOME DE ARQUIVO, e os dois
   * conjuntos têm o mesmo primeiro nome: `tenant/001-inicial.sql` e
   * `registro/001-inicial.sql`. Apontar o diretório errado para um schema já
   * migrado fazia o checksum divergir, e a mensagem era:
   *
   *     a migration "001-inicial.sql" foi editada depois de aplicada.
   *     Migration aplicada é imutável. Crie uma migration nova em vez de editar.
   *
   * Nada disso aconteceu. Ninguém editou nada. A mensagem manda procurar por um
   * culpado que não existe, e some do rastro a única coisa que importa: o
   * chamador passou o CONJUNTO errado — e o próximo passo dele seria aplicar o
   * schema de assinante por cima do registro da plataforma.
   *
   * ⚠️ `add column if not exists` e não uma migration: esta tabela é do
   * EXECUTOR, e não do produto. Versioná-la exigiria um executor para migrar o
   * histórico do executor.
   */
  await banco.exec('alter table _migrations add column if not exists alvo text');
}

/** O nome do conjunto, tirado do último trecho do caminho: `tenant`, `registro`. */
function nomeDoAlvo(dirMigrations) {
  return path.basename(String(dirMigrations ?? '')).toLowerCase();
}

export async function listarAplicadas(banco) {
  if (!(await banco.um("select to_regclass('_migrations') as tabela"))?.tabela) return [];
  return banco.todos(
    `select nome, numero, checksum, aplicada_em, duracao_ms, to_jsonb(m)->>'alvo' as alvo
       from _migrations m order by numero`,
  );
}

/**
 * Confere o histórico contra os arquivos. Lança em qualquer divergência.
 * Devolve a lista de migrations pendentes.
 */
export async function planejar(banco, dirMigrations) {
  const arquivos = listarArquivos(dirMigrations);
  const aplicadas = await listarAplicadas(banco);
  const porNome = new Map(aplicadas.map((a) => [a.nome, a]));
  const alvo = nomeDoAlvo(dirMigrations);

  /**
   * ⛔ O CONJUNTO ERRADO É DETECTADO ANTES DO CHECKSUM, e a ordem é o ponto.
   *
   * Se esta conferência viesse depois, a divergência de checksum falaria
   * primeiro — e ela acusa "alguém editou uma migration aplicada", que é falso e
   * manda procurar um culpado inexistente. Ver o comentário de `garantirTabela`.
   *
   * ⚠️ `alvo` nulo é histórico ANTIGO, gravado antes de a coluna existir. Ele
   * passa: recusá-lo transformaria a correção de um diagnóstico numa quebra de
   * todo schema já migrado.
   */
  const doOutroConjunto = aplicadas.find((a) => a.alvo && a.alvo !== alvo);
  if (doOutroConjunto) {
    throw new ErroDeMigracao(
      `este schema foi migrado com o conjunto "${doOutroConjunto.alvo}", e você apontou "${alvo}".\n`
        + `  schema: ${banco.schema}\n`
        + '  Os conjuntos têm nomes de arquivo iguais (001-inicial.sql em cada um), então\n'
        + '  seguir daqui aplicaria o schema de um sobre o do outro.',
      { schema: banco.schema, esperado: doOutroConjunto.alvo, encontrado: alvo },
    );
  }

  for (const a of aplicadas) {
    const arquivo = arquivos.find((f) => f.nome === a.nome);
    if (!arquivo) {
      throw new ErroDeMigracao(
        `a migration "${a.nome}" consta como aplicada no banco mas o arquivo sumiu. `
          + 'O banco está à frente do código — não é seguro continuar.',
        { migration: a.nome },
      );
    }
    if (arquivo.checksum !== a.checksum) {
      throw new ErroDeMigracao(
        `a migration "${a.nome}" foi editada depois de aplicada.\n`
          + `  checksum no banco:   ${a.checksum}\n`
          + `  checksum do arquivo: ${arquivo.checksum}\n`
          + '  Migration aplicada é imutável. Crie uma migration nova em vez de editar esta.',
        { migration: a.nome, esperado: a.checksum, encontrado: arquivo.checksum },
      );
    }
  }

  const pendentes = arquivos.filter((f) => !porNome.has(f.nome));

  // As aplicadas precisam ser um prefixo contíguo da lista de arquivos.
  const primeiraPendente = arquivos.findIndex((f) => !porNome.has(f.nome));
  if (primeiraPendente !== -1) {
    const posteriorAplicada = arquivos.slice(primeiraPendente + 1).find((f) => porNome.has(f.nome));
    if (posteriorAplicada) {
      throw new ErroDeMigracao(
        `lacuna no histórico: "${arquivos[primeiraPendente].nome}" está pendente, mas `
          + `"${posteriorAplicada.nome}", posterior, já foi aplicada.`,
      );
    }
  }

  return { arquivos, aplicadas, pendentes };
}

/**
 * Aplica as pendentes. Cada uma em sua própria transação.
 *
 * `antesDeAplicar(banco, primeiraPendente)` é o resguardo, e é OBRIGATÓRIO
 * quando o schema já tem histórico. Devolve um rótulo (o caminho do dump, por
 * exemplo) que sai em `{ backup }` para o chamador guardar.
 *
 * ⛔ Schema VAZIO dispensa o resguardo, e só ele: não há o que resguardar antes
 * da primeira migration, e exigir dump de um schema recém-criado tornaria
 * impossível provisionar um assinante novo.
 */
export async function migrar(banco, dirMigrations, { antesDeAplicar = null, aoAplicar = null } = {}) {
  await garantirTabela(banco);
  const { pendentes, aplicadas } = await planejar(banco, dirMigrations);
  if (pendentes.length === 0) return { aplicadas: [], backup: null, jaAplicadas: aplicadas.length };

  let backup = null;
  const bancoJaTemHistorico = aplicadas.length > 0;
  if (bancoJaTemHistorico) {
    if (!antesDeAplicar) {
      throw new ErroDeMigracao(
        'há migrations pendentes num schema já migrado, mas nenhum resguardo foi informado. '
          + 'Passe `antesDeAplicar` — migrar banco povoado sem cópia de segurança não é permitido.',
        { schema: banco.schema, pendentes: pendentes.map((p) => p.nome) },
      );
    }
    backup = await antesDeAplicar(banco, pendentes[0]);
  }

  const feitas = [];
  for (const m of pendentes) {
    const inicio = process.hrtime.bigint();
    try {
      // ⛔ O INSERT vai DENTRO da mesma transação da migration. Fora dela, uma
      // migration bem-sucedida seguida de falha ao registrar deixaria o schema
      // alterado e o histórico dizendo que não — e a próxima execução tentaria
      // aplicá-la de novo, sobre um schema que já mudou.
      await transacao(banco, async (b) => {
        await b.exec(m.sql);
        await b.executar(
          `insert into _migrations (nome, numero, checksum, aplicada_em, duracao_ms, alvo)
           values ($1, $2, $3, $4, $5, $6)`,
          [m.nome, m.numero, m.checksum, new Date().toISOString(), 0, nomeDoAlvo(dirMigrations)],
        );
      });
    } catch (e) {
      throw new ErroDeMigracao(
        `falha ao aplicar "${m.nome}": ${e.message}\n`
          + '  O schema foi revertido ao estado anterior a esta migration.'
          + (backup ? `\n  Resguardo pré-migração: ${backup}` : ''),
        { migration: m.nome, cause: e },
      );
    }
    const ms = Number((process.hrtime.bigint() - inicio) / 1000000n);
    await banco.executar('update _migrations set duracao_ms = $1 where nome = $2', [ms, m.nome]);
    feitas.push({ nome: m.nome, duracao_ms: ms });
    if (aoAplicar) aoAplicar(m.nome, ms);
  }

  return { aplicadas: feitas, backup, jaAplicadas: aplicadas.length };
}

/**
 * A versão do schema aplicado.
 *
 * ⚠️ `max(numero)` de uma coluna `integer` volta como número; se algum dia ela
 * virar `bigint`, volta como STRING e esta função passaria a devolver texto sem
 * avisar (armadilha 52). O `Number()` explícito é a cinta contra isso.
 */
export async function versaoDoSchema(banco) {
  if (!(await banco.um("select to_regclass('_migrations') as tabela"))?.tabela) return 0;
  const linha = await banco.um('select max(numero) as v from _migrations');
  const v = linha?.v;
  return v === null || v === undefined ? 0 : Number(v);
}

/**
 * As pendentes, só os nomes — o que `verificarIntegridade` de `core/banco.mjs`
 * espera receber para afirmar o terceiro dos três fatos do §4.B B2.
 *
 * Existe separada porque `banco.mjs` não lê disco, de propósito, e quem sabe
 * quais migrations EXISTEM é este módulo.
 */
export async function pendentes(banco, dirMigrations) {
  const plano = await planejar(banco, dirMigrations);
  return plano.pendentes.map((p) => p.nome);
}
