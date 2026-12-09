/**
 * backup.mjs — cópia de segurança do SCHEMA de um assinante.
 *
 * ## ⛔ O QUE ESTE ARQUIVO AINDA NÃO É, e é obrigatório dizer
 *
 * A forma CERTA de copiar um schema Postgres é `pg_dump --schema=tenant_<slug>`.
 * Ela não está aqui porque `pg_dump` **não existe no PATH desta máquina**
 * (medido em 20/08/2026: `which pg_dump` responde ausente), e é o pré-voo P8.
 *
 * O que está aqui é a saída alternativa prevista no plano: um DUMP LÓGICO
 * escrito pelo próprio `pg` — lê o catálogo e gera `insert`s. ⚠️ Ele é mais
 * lento e mais frágil que `pg_dump`, e as três limitações são estas:
 *
 *   1. **não leva o DDL.** Restaurar exige um schema já criado e migrado —
 *      é `criarSchema` mais `migrar` antes, e só então este dump por cima;
 *   2. **não leva sequências.** `restaurarTenant` refaz o `setval` a partir
 *      do maior id de cada tabela, e é por isso que este arquivo NÃO pode ser
 *      aplicado por um `psql < arquivo` cru;
 *   3. **cabe em memória.** Um banco pessoal cabe com folga; no dia em que
 *      não couber, isto falha por falta de RAM e não por erro claro.
 *
 * ⛔ **Uma ferramenta de backup que nunca foi executada não é backup.** As
 * funções abaixo têm de ser rodadas de verdade — e a restauração conferida —
 * antes de qualquer cliente real.
 *
 * ⚠️ As funções de ROTAÇÃO de arquivo (`listarBackups`, `rotacionar`,
 * `horasDesdeUltimoBackup`) continuam mexendo em disco e continuam certas:
 * elas governam ARQUIVOS DE DUMP num diretório do operador, e nunca
 * dependeram do banco. Só não fazem sentido dentro de uma função serverless,
 * onde não há diretório que sobreviva à invocação.
 */
import fs from 'node:fs';
import path from 'node:path';
import { carimbo } from './datas.mjs';
import { cifrarBackup, configuracaoDeChaves } from './chaves-dados.mjs';
import { tabelasDeUsuario, transacao } from './banco.mjs';

export class ErroDeBackup extends Error {
  constructor(mensagem, causa) {
    super(mensagem);
    this.name = 'ErroDeBackup';
    if (causa) this.cause = causa;
  }
}

const RE_BACKUP = /^financas-(\d{8})-(\d{6})(?:-(\d+))?\.sql$/;
const RE_PRE_MIGRACAO = /^pre-migracao-\d{3}-\d{8}-\d{6}(?:-\d+)?\.sql$/;

// A autorização do provedor e o extrato de leitura não voltam no tempo
// junto com o livro financeiro. O cache volta a ser preenchido com um novo
// consentimento depois de restaurar o assinante.
export const TABELAS_CACHE_OPEN_FINANCE = Object.freeze(['open_finance_conexoes', 'open_finance_transacoes']);

export function garantirDiretorio(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Escreve o dump lógico de um schema. Devolve o caminho absoluto do arquivo.
 *
 * `prefixo` é "financas" (rotina) ou "pre-migracao-NNN".
 */
export async function criarBackup(db, dirBackups, { prefixo = 'financas', agora = new Date() } = {}) {
  garantirDiretorio(dirBackups);

  const base = `${prefixo}-${carimbo(agora)}`;
  let destino = path.join(dirBackups, `${base}.sql`);
  let n = 1;
  while (fs.existsSync(destino)) {
    // Dois backups no mesmo segundo: desempata sem sobrescrever nada.
    destino = path.join(dirBackups, `${base}-${n}.sql`);
    n += 1;
  }

  let conteudo;
  try {
    const chaves = configuracaoDeChaves();
    conteudo = chaves
      ? cifrarBackup(await copiaDeLinhas(db, agora), db.schema, chaves)
      : await dumpLogico(db, { agora });
  } catch (e) {
    throw new ErroDeBackup(`falha ao gerar backup de ${db.schema}: ${e.message}`, e);
  }

  fs.writeFileSync(destino, conteudo, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  if (!fs.existsSync(destino) || fs.statSync(destino).size === 0) {
    throw new ErroDeBackup(`backup ${destino} saiu vazio`);
  }
  return destino;
}

/**
 * Um literal SQL a partir de um valor devolvido pelo `pg`.
 *
 * ⚠️ `bigint` chega como NÚMERO quando cabe em `Number.MAX_SAFE_INTEGER`, e
 * como STRING quando não cabe — é o parser de `core/conexao.mjs`, e a guarda
 * dele existe exatamente por causa deste arquivo. Os dois casos saem certos: o
 * número vira literal numérico, a string vira literal citado, e o Postgres
 * aceita ambos numa coluna `bigint`.
 *
 * ⛔ O que NÃO pode acontecer é alguém "simplificar" convertendo a string para
 * Number aqui. Isso reintroduziria a perda acima de 2^53 dentro do BACKUP, que
 * é o pior lugar possível para perder precisão: o dado original ainda existe
 * quando se faz a cópia, e já não existe quando se descobre.
 */
function literal(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return String(v);
  // ⚠️ UMA barra só no SQL gerado (`'\x4a6f'::bytea`), que é o formato hex do
  // Postgres com `standard_conforming_strings` ligado — o default desde a 9.1.
  // Duas barras produziriam um bytea começando por uma barra literal, e o erro
  // só apareceria na restauração.
  if (Buffer.isBuffer(v)) return `'\\x${v.toString('hex')}'::bytea`;
  return `'${String(v).split('\'').join('\'\'')}'`;
}

/**
 * O dump lógico do schema, como texto SQL. Sem DDL — ver o cabeçalho.
 *
 * ⚠️ Roda tudo dentro de UMA transação, e não é otimização: é o que faz o dump
 * ser um retrato COERENTE. Tabela a tabela em transações separadas capturaria
 * `faturas` antes e `transacoes` depois de uma escrita, e o backup ficaria com
 * um pagamento sem a fatura dele.
 */
export const FORMATO_LINHAS = 'yf-linhas-1';

async function copiaDeLinhas(db, agora) {
  return transacao(db, async (b) => {
    const tabelas = {};
    for (const tabela of await tabelasDeUsuario(b)) {
      if (tabela === '_migrations' || TABELAS_CACHE_OPEN_FINANCE.includes(tabela)) continue;
      const nome = '"' + tabela.replaceAll('"', '""') + '"';
      const colunas = (await b.todos(
        `select a.attname as nome from pg_attribute a
          join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = $1 and c.relname = $2 and a.attnum > 0
           and not a.attisdropped and a.attgenerated = '' order by a.attnum`,
        [b.schema, tabela],
      )).map(({ nome }) => nome).filter((c) => tabela !== 'transacoes' || c !== 'busca');
      const linhas = await b.um(
        "select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)::text as dados from (select "
        + colunas.map((c) => '"' + c.replaceAll('"', '""') + '"').join(', ')
        + ' from ' + nome + ') r',
      );
      tabelas[tabela] = { colunas, dados: linhas.dados };
    }
    return JSON.stringify({ formato: FORMATO_LINHAS, schema: b.schema, criadoEm: agora.toISOString(), tabelas });
  }, { repetivel: true });
}

export async function dumpLogico(db, { agora = new Date() } = {}) {
  return transacao(db, async (b) => {
    const tabelas = await tabelasDeUsuario(b);
    const linhas = [
      `-- yFinnance — dump lógico de ${b.schema}`,
      `-- gerado em ${agora.toISOString()}`,
      '-- ⛔ NÃO contém DDL nem sequências. Restaure com `npm run restaurar:tenant`,',
      '-- que cria o schema, migra, aplica isto e refaz os setval.',
      '',
      'begin;',
    ];

    for (const t of tabelas) {
      // ⛔ `_migrations` fica DE FORA. Quem a preenche é o executor, e trazê-la
      // do dump faria o schema restaurado alegar uma versão que o DDL dele
      // pode não ter — a pior forma de mentira sobre estado de banco.
      if (t === '_migrations' || TABELAS_CACHE_OPEN_FINANCE.includes(t)) continue;

      // ⛔ O nome da tabela é interpolado, e a única razão de ser seguro é a
      // origem: `tabelasDeUsuario` lê `information_schema` filtrando pelo
      // schema DESTE handle. Nenhum caractere veio de cliente. As aspas
      // duplas são a segunda cinta.
      const dados = await b.todos(`select * from "${t}"`);
      if (dados.length === 0) continue;
      const colunas = Object.keys(dados[0]).filter((c) => t !== 'transacoes' || c !== 'busca');
      linhas.push(`-- ${t}: ${dados.length} linha(s)`);
      for (const linha of dados) {
        const valores = colunas.map((c) => literal(linha[c])).join(', ');
        const nomes = colunas.map((c) => `"${c}"`).join(', ');
        linhas.push(`insert into "${t}" (${nomes}) overriding system value values (${valores});`);
      }
    }

    linhas.push('commit;');
    linhas.push('');
    return linhas.join('\n');
  });
}

/** Lista backups de rotina, do mais novo para o mais antigo. */
export function listarBackups(dirBackups) {
  if (!fs.existsSync(dirBackups)) return [];
  return fs
    .readdirSync(dirBackups)
    .filter((nome) => RE_BACKUP.test(nome))
    .map((nome) => {
      const m = RE_BACKUP.exec(nome);
      return {
        nome,
        caminho: path.join(dirBackups, nome),
        dia: m[1], // YYYYMMDD
        mes: m[1].slice(0, 6), // YYYYMM
        chave: `${m[1]}${m[2]}${String(m[3] ?? '0').padStart(4, '0')}`,
        bytes: fs.statSync(path.join(dirBackups, nome)).size,
      };
    })
    .sort((a, b) => (a.chave < b.chave ? 1 : a.chave > b.chave ? -1 : 0));
}

export function listarBackupsPreMigracao(dirBackups) {
  if (!fs.existsSync(dirBackups)) return [];
  return fs
    .readdirSync(dirBackups)
    .filter((nome) => RE_PRE_MIGRACAO.test(nome))
    .map((nome) => ({ nome, caminho: path.join(dirBackups, nome) }))
    .sort((a, b) => (a.nome < b.nome ? 1 : -1));
}

/**
 * Rotação: mantém os 30 backups mais recentes + o mais recente de cada um dos
 * últimos 12 meses. NUNCA apaga o mais recente.
 *
 * Backups `pre-migracao-*` ficam de fora da rotação de propósito: são raros e
 * são a última linha de defesa contra uma migration ruim.
 */
export function rotacionar(dirBackups, { manterRecentes = 30, manterMensais = 12 } = {}) {
  const todos = listarBackups(dirBackups);
  if (todos.length === 0) return { mantidos: [], removidos: [] };

  const manter = new Set();
  manter.add(todos[0].nome); // o mais recente, sempre

  for (const b of todos.slice(0, manterRecentes)) manter.add(b.nome);

  const mesesVistos = new Set();
  for (const b of todos) {
    if (mesesVistos.has(b.mes)) continue;
    mesesVistos.add(b.mes);
    if (mesesVistos.size <= manterMensais) manter.add(b.nome);
  }

  const removidos = [];
  for (const b of todos) {
    if (manter.has(b.nome)) continue;
    fs.rmSync(b.caminho, { force: true });
    removidos.push(b.nome);
  }

  return { mantidos: [...manter], removidos };
}

/** Idade do backup mais recente, em horas. `null` se não houver nenhum. */
export function horasDesdeUltimoBackup(dirBackups, agora = new Date()) {
  const todos = listarBackups(dirBackups);
  if (todos.length === 0) return null;
  const mtime = fs.statSync(todos[0].caminho).mtimeMs;
  return (agora.getTime() - mtime) / 3600000;
}

/**
 * Secao 4.4: ao iniciar, se o último backup tem mais de 24 h, gera um novo.
 */
export async function backupAutomatico(db, dirBackups, { horas = 24, agora = new Date() } = {}) {
  const idade = horasDesdeUltimoBackup(dirBackups, agora);
  if (idade !== null && idade < horas) {
    return { criado: false, motivo: `último backup tem ${idade.toFixed(1)} h`, caminho: null };
  }
  const caminho = await criarBackup(db, dirBackups, { agora });
  const rot = rotacionar(dirBackups);
  return {
    criado: true,
    motivo: idade === null ? 'nenhum backup existente' : `último backup tem ${idade.toFixed(1)} h`,
    caminho,
    removidos: rot.removidos,
  };
}

/**
 * A exportação inteira, EM MEMÓRIA (secao 4.4: garantia contra lock-in).
 *
 * Separada de `exportarJson` porque tem dois consumidores com necessidades
 * opostas: a ferramenta quer um arquivo no disco, e a rota de retenção precisa
 * entregar os bytes ao titular pela resposta HTTP — ele não tem acesso ao disco
 * do servidor. Escrever num arquivo e depois lê-lo de volta seria a mesma
 * exportação por um caminho a mais, com o efeito colateral de deixar uma cópia
 * dos dados de um cliente CANCELADO no volume.
 *
 * Não usa streaming de propósito — um banco pessoal cabe em memória com folga, e
 * a saída precisa ser um JSON válido único.
 */
/**
 * Uma linha pronta para virar JSON: `bytea` sai em base64 (AUD-012, A8-02).
 *
 * O `pg` devolve `bytea` como `Buffer`, e `JSON.stringify` escreve `Buffer`
 * como `{"type":"Buffer","data":[137,80,...]}`: um número por byte, e com a
 * indentação do roteador um número por LINHA. Uma foto de 300 KB virava 4,9 MiB
 * de resposta, acima do que a função entrega, e a exportação do titular (a
 * única porta que o cancelado tem, ADR-0045 §1) falhava inteira.
 *
 * Em base64 o anexo cresce um terço, e sai com o tamanho ao lado, que é o que
 * deixa quem recebe o arquivo conferir e reabrir o anexo.
 */
const TABELAS_INTERNAS_EXPORTACAO = new Set([
  'sessoes', '_saude', '_migrations', 'telegram_updates', 'meta_entregas', 'meta_whatsapp_aliases',
]);
const COLUNAS_INTERNAS_EXPORTACAO = new Set([
  'senha_hash', 'senha_sal', 'senha_params', 'falhas_seguidas', 'bloqueado_ate',
]);

function linhaExportavel(linha, agora) {
  // ⚠️ Linha com `expira_em` vencido leva só os metadados (revisão final, I4).
  // Os bytes de um arquivo enviado são "ponte, não arquivo" (ADR-0063 §2) e
  // deveriam ter sido expurgados em 30 dias; enquanto o expurgo não roda
  // (A8-04, em aberto), exportá-los todos faria a soma voltar a passar do teto.
  const fim = linha.expira_em ? Date.parse(linha.expira_em) : NaN;
  const expirado = Number.isFinite(fim) && fim <= agora.getTime();

  const saida = {};
  for (const [coluna, valor] of Object.entries(linha)) {
    if (COLUNAS_INTERNAS_EXPORTACAO.has(coluna)) continue;
    if (!Buffer.isBuffer(valor)) saida[coluna] = valor;
    else if (expirado) saida[coluna] = { bytes: valor.length, expirado: true };
    else saida[coluna] = { bytes: valor.length, base64: valor.toString('base64') };
  }
  return saida;
}

export async function montarExportacao(db, { agora = new Date() } = {}) {
  const tabelas = await tabelasDeUsuario(db);
  const dados = {};
  for (const t of tabelas) {
    // A portabilidade do titular não é um resguardo operacional: sessões,
    // deduplicação e verificadores de senha não devem sair neste arquivo.
    // copiaDeLinhas/dumpLogico mantêm os dados necessários à restauração.
    if (TABELAS_INTERNAS_EXPORTACAO.has(t) || TABELAS_CACHE_OPEN_FINANCE.includes(t)) continue;
    // ⛔ O nome da tabela vem de `information_schema` filtrado pelo schema
    // deste handle, nunca de entrada do usuário. Ver `tabelasDeUsuario`.
    dados[t] = (await db.todos(`select * from "${t}"`)).map((linha) => linhaExportavel(linha, new Date(agora)));
  }
  return {
    formato: 'financas-export-v1',
    exportado_em: agora.toISOString(),
    tabelas: Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v.length])),
    dados,
  };
}

/** A exportação, escrita num arquivo. */
export async function exportarJson(db, caminhoDestino, { agora = new Date() } = {}) {
  const saida = await montarExportacao(db, { agora });
  garantirDiretorio(path.dirname(caminhoDestino));
  fs.writeFileSync(caminhoDestino, JSON.stringify(saida, null, 2), 'utf8');
  return { caminho: caminhoDestino, tabelas: saida.tabelas };
}
