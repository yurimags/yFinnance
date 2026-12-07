/**
 * tenant.mjs — a fronteira entre assinantes, decidida em UM lugar só.
 *
 * Executa o ADR-0041: **instância por assinante**. Um assinante é um diretório,
 * um arquivo SQLite e um conjunto de backups. Nada é compartilhado — nem
 * `importar/`, nem `anexos/`, nem temporário.
 *
 * ⛔ ESTE ARQUIVO FALHA FECHADO, e a razão é diferente da de `modo.mjs`. Lá, o
 * default errado abre a API para a internet. Aqui, o default errado **serve o
 * banco de outra pessoa** — um extrato bancário alheio devolvido com 200 e cara
 * de resposta legítima. Por isso não existe `?? padrão` em nenhum ponto deste
 * módulo: identificador ausente, vazio ou fora da forma é ERRO, nunca fallback.
 *
 * ## Por que a forma é tão estreita
 *
 * O identificador é `[a-z0-9-]`, minúsculas e mais nada, e a validação
 * **RECUSA** em vez de normalizar. Normalizar seria o defeito: `Alice` e
 * `alice` viram o mesmo diretório, e dois assinantes distintos passam a
 * compartilhar o banco — exatamente o vazamento que o ADR-0041 existe para
 * impedir. Windows e macOS não diferenciam caixa no sistema de arquivos, Linux
 * diferencia; um produto que roda nos três não pode depender de qual.
 *
 * Recusando a caixa alta, a colisão deixa de existir POR CONSTRUÇÃO — é a mesma
 * disciplina do mapa explícito de estáticos do ADR-0009, que elimina a classe
 * do path traversal em vez de filtrá-la.
 *
 * ## Por que o identificador é sorteado, e não escolhido
 *
 * `novoIdDeTenant()` sorteia 128 bits. Deixar o cliente escolher poria o e-mail
 * (ou o nome da empresa) no caminho do sistema de arquivos, o que é PII em
 * lugar de log, em nome de backup e em mensagem de erro — de graça, porque o
 * identificador nunca é mostrado a ninguém.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ErroDeConfiguracao } from './modo.mjs';

export class ErroDeTenant extends Error {
  constructor(mensagem, { id = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeTenant';
    // O identificador NÃO entra na mensagem: ele pode vir do cliente, e um
    // eco literal de entrada em resposta de erro é refletor de conteúdo.
    this.id = id;
  }
}

/**
 * A forma do identificador.
 *
 * Começa por letra ou dígito (nada de `-` inicial, que vira flag em linha de
 * comando), **3 a 56 caracteres**.
 *
 * ⛔ O TETO É 56, E ELE É DO POSTGRES — não do DNS (ADR-0060, §0.4 mina 1).
 *
 * Era 63, o do rótulo de DNS, e 63 estava certo enquanto o assinante era um
 * DIRETÓRIO: nome de diretório não tem teto que importe. Com o isolamento por
 * SCHEMA, o identificador passa a compor `tenant_<slug>`, e aí o teto que manda
 * é o `max_identifier_length` do Postgres — 63 BYTES, medido, não 63
 * caracteres:
 *
 *   select current_setting('max_identifier_length');           -- 63
 *   select length(('tenant_'||repeat('a',56))::name);          -- 63, inteiro
 *   select length(('tenant_'||repeat('a',57))::name);          -- 63, TRUNCADO
 *
 * ⚠️ E o Postgres trunca em SILÊNCIO, sem aviso e sem erro:
 *
 *   select ('tenant_'||repeat('a',56)||'b')::name
 *        = ('tenant_'||repeat('a',56)||'c')::name;             -- t  (57: colidem)
 *   select ('tenant_'||repeat('a',55)||'b')::name
 *        = ('tenant_'||repeat('a',55)||'c')::name;             -- f  (56: não)
 *
 * Dois assinantes DISTINTOS acabariam no MESMO schema, lendo e escrevendo os
 * dados um do outro — o colapso exato do que o ADR-0041 existe para impedir, e
 * sem nenhum erro em lugar nenhum para denunciá-lo.
 *
 * 56 é o último comprimento que sobrevive inteiro: `length('tenant_')` é 7, e
 * 7 + 56 = 63. Continua cabendo num rótulo de DNS, que aceita até 63 — o teto
 * novo é mais apertado que o antigo, então o subdomínio segue possível.
 *
 * ⛔ Este teto vive em DOIS lugares e eles têm de concordar: aqui e em
 * `util.slug_valido`, em `src/migrations-pg/bootstrap/001-extensoes-e-util.sql`.
 * `tests/tenant.test.mjs` compara os dois — divergir é reabrir a mina por um
 * lado só.
 */
export const FORMA_TENANT = /^[a-z0-9][a-z0-9-]{2,55}$/;

/** Prefixo dos identificadores sorteados. Facilita ler um caminho de log. */
const PREFIXO = 't';

/** 128 bits em hex. Colisão não é ameaça realista, e não há nome a adivinhar. */
export function novoIdDeTenant() {
  return `${PREFIXO}${crypto.randomBytes(16).toString('hex')}`;
}

/**
 * Valida e devolve o identificador. Lança em todo caso duvidoso.
 *
 * A checagem de `FORMA_TENANT` já recusaria traversal, separador, vazio, ponto
 * e caractere de controle — mas as guardas explícitas ficam, e não são
 * redundância decorativa: elas são o que o teste consegue nomear. Um portão que
 * só sabe dizer "não casou o regex" não distingue "recusou `../`" de "recusou
 * porque o regex quebrou numa edição futura".
 */
export function validarTenant(id) {
  if (typeof id !== 'string') {
    throw new ErroDeTenant(`identificador de assinante precisa ser texto; veio ${typeof id}`);
  }

  // Sem `trim()` de propósito: aparar espaço é normalizar, e normalizar é o que
  // faz duas entradas distintas virarem o mesmo diretório.
  if (id.length === 0) throw new ErroDeTenant('identificador de assinante vazio');
  if (id === '.' || id === '..') throw new ErroDeTenant('identificador de assinante é referência a diretório', { id });
  if (id.includes('/') || id.includes('\\')) {
    throw new ErroDeTenant('identificador de assinante tem separador de caminho', { id });
  }
  if (id.includes('\0')) throw new ErroDeTenant('identificador de assinante tem byte nulo', { id });
  // Escrito com ESCAPES, nao com os caracteres literais: um byte de controle
  // solto no fonte e invisivel na revisao e sobrevive a um copiar-e-colar errado
  // sem que ninguem veja. Aconteceu ao escrever este proprio arquivo.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(id)) {
    throw new ErroDeTenant('identificador de assinante tem caractere de controle', { id });
  }
  if (path.isAbsolute(id)) throw new ErroDeTenant('identificador de assinante é caminho absoluto', { id });
  // `C:foo` não é absoluto para o Node e ainda assim é relativo A OUTRO drive.
  if (/^[a-zA-Z]:/.test(id)) throw new ErroDeTenant('identificador de assinante tem prefixo de unidade', { id });

  if (!FORMA_TENANT.test(id)) {
    throw new ErroDeTenant(
      'identificador de assinante fora da forma (3 a 56 caracteres, apenas a-z, 0-9 e hífen, começando por letra ou dígito)',
      { id },
    );
  }

  return id;
}

/**
 * A raiz que contém TODOS os diretórios de assinante.
 *
 * Fica dentro de `YF_DIR_DADOS` — o volume persistente — e não ao lado dele:
 * `dirDados/tenants/<id>`. O nível a mais existe para que `assinantes.db`, o
 * registro de quem é quem, possa viver em `dirDados/` sem nunca ser confundido
 * com o banco de um cliente ao varrer a raiz dos tenants.
 *
 * ⛔ Lança se `dirDados` não vier. Não existe raiz default: um default aqui
 * escreveria o banco de um cliente pagante dentro do repositório, e no próximo
 * deploy ele sumiria sem erro nenhum.
 */
export function raizDosTenants(dirDados) {
  const raiz = String(dirDados ?? '').trim();
  if (!raiz) {
    throw new ErroDeConfiguracao(
      'raizDosTenants exige o diretório de dados (YF_DIR_DADOS); sem ele não há onde isolar assinante',
    );
  }
  return path.join(raiz, 'tenants');
}

/**
 * Os caminhos de UM assinante. É a única função que monta caminho de tenant.
 *
 * Espelha, por assinante, os quatro caminhos que `app.mjs` define por processo
 * (`CAMINHO_BANCO_PADRAO`, `DIR_BACKUPS_PADRAO`, `DIR_IMPORTAR_PADRAO`,
 * `DIR_ANEXOS_PADRAO`). `prepararBanco` já recebe os quatro por parâmetro desde
 * sempre — é isso que torna o ADR-0041 barato: o domínio inteiro já é agnóstico
 * de onde o banco vive, e nenhuma das 413 chamadas síncronas muda.
 */
export function caminhosDoTenant(id, raizTenants) {
  validarTenant(id);

  const raiz = String(raizTenants ?? '').trim();
  if (!raiz) throw new ErroDeConfiguracao('caminhosDoTenant exige a raiz dos tenants');

  const raizAbs = path.resolve(raiz);
  const dir = path.resolve(raizAbs, id);

  /**
   * Confinamento, conferido depois de resolver.
   *
   * `validarTenant` já tornou este ramo inalcançável — é redundância
   * DELIBERADA, no ponto em que o erro custa caro. Se alguém afrouxar a forma
   * um dia (para aceitar ponto, para aceitar 64 caracteres), esta linha ainda
   * recusa o caminho que escapa da raiz. A guarda que só existe enquanto a
   * guarda anterior estiver certa não é guarda.
   */
  if (dir !== path.join(raizAbs, id) || !dir.startsWith(raizAbs + path.sep)) {
    throw new ErroDeTenant('o caminho do assinante escapa da raiz', { id });
  }

  return {
    id,
    dir,
    caminhoBanco: path.join(dir, 'financas.db'),
    dirBackups: path.join(dir, 'backups'),
    dirImportar: path.join(dir, 'importar'),
    dirAnexos: path.join(dir, 'anexos'),
  };
}

/** Existe o diretório deste assinante? Não abre nada, não cria nada. */
export function tenantExiste(id, raizTenants) {
  const { dir } = caminhosDoTenant(id, raizTenants);
  return fs.existsSync(dir);
}

/**
 * Os assinantes provisionados, lidos do disco.
 *
 * Filtra pela FORMA, e não só por "é diretório": um arquivo solto ou um resto
 * de cópia manual (`tenant-antigo.bak`) na raiz não vira assinante. Mesma
 * segunda guarda do filtro por extensão nas fontes de `rotas.mjs`.
 */
export function listarTenants(raizTenants) {
  const raiz = path.resolve(String(raizTenants ?? '').trim());
  if (!fs.existsSync(raiz)) return [];
  return fs.readdirSync(raiz, { withFileTypes: true })
    .filter((e) => e.isDirectory() && FORMA_TENANT.test(e.name))
    .map((e) => e.name)
    .sort();
}
