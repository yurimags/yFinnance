/**
 * assinantes.mjs — o registro de quem paga, e o direito de acesso que decorre.
 *
 * ⛔ Vive FORA do banco financeiro do cliente (`<YF_DIR_DADOS>/assinantes.db`),
 * e essa não é preferência de organização: é a regra 11 do README. A assinatura
 * do app não é transação do usuário, e dinheiro registrado na conta errada não
 * dá erro — dá relatório errado. Ver o cabeçalho de `001-assinantes.sql`.
 *
 * ## O que é puro e o que toca disco
 *
 * `temAcesso` é FUNÇÃO PURA e recebe `agora` por parâmetro (ADR-0014). Sem
 * isso, o teste da expiração da graça seria refém do calendário da máquina:
 * passaria hoje e reprovaria em três dias, e a reprovação pareceria flake.
 *
 * ## O que este módulo NÃO faz
 *
 * Não fala com o Stripe, não conhece webhook e não verifica assinatura HMAC.
 * Ele guarda o estado que o webhook escreve e responde a pergunta que a API
 * faz. A tradução do vocabulário do Stripe (`active`, `past_due`, `canceled`)
 * para o daqui acontece na borda, na Fase C, e é de propósito que ela não
 * esteja aqui: o vocabulário de um fornecedor não deve vazar para o núcleo.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrir, transacao } from './db.mjs';
import { migrar } from './migracoes.mjs';
import { garantirDiretorio } from './backup.mjs';
import { agoraISO } from './datas.mjs';
import { validarTenant, novoIdDeTenant } from './tenant.mjs';

/**
 * Erro próprio, em vez de reusar o `ErroDeDominio` de `dominio/contas.mjs`.
 *
 * `core/` não importa `dominio/` em lugar nenhum deste projeto, e abrir a
 * exceção aqui inverteria a direção das dependências para economizar seis
 * linhas. Carrega `status` com o mesmo contrato que o roteador já entende.
 */
export class ErroDeAssinatura extends Error {
  constructor(mensagem, { status = 400, campo = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeAssinatura';
    this.status = status;
    this.campo = campo;
  }
}

/** Os quatro estados. Espelham o `CHECK` da migration — e o banco é quem manda. */
export const ESTADOS = Object.freeze(['pendente', 'ativa', 'inadimplente', 'cancelada']);

/**
 * Os dois números de negócio, decididos pelo dono do produto (ADR-0041 §5).
 *
 * Vivem AQUI e em nenhum outro lugar. O §6.5 do prompt da Fase B é explícito
 * sobre o motivo: espalhar `if` de data por manipulador faz a política divergir
 * silenciosamente entre dois caminhos, e o que diverge em cobrança é dinheiro.
 */
export const GRACA_DIAS = 3;
export const RETENCAO_DIAS = 90;

/**
 * Os PLANOS, e os limites que decorrem de cada um.
 *
 * ⛔ Vivem AQUI pelo mesmo motivo de `GRACA_DIAS` e `RETENCAO_DIAS`: são número
 * de negócio, e número de negócio espalhado por manipulador diverge em
 * silêncio. A diferença é que estes são conferidos no caminho de ESCRITA do
 * cliente (ver `LIMITES_POR_ROTA` em `http/rotas.mjs`), então divergir aqui não
 * dá relatório errado — dá cliente pagando por um limite que o app não aplica.
 *
 * `null` é SEM LIMITE, e é escrito como `null` em vez de `Infinity` porque o
 * valor viaja em JSON: `Infinity` vira `null` na serialização de qualquer jeito,
 * e ter duas grafias para a mesma coisa faria a interface comparar a errada.
 *
 * ⚠️ Preço NÃO mora aqui, e a ausência é decisão — é a mesma do cabeçalho de
 * `001-assinantes.sql`. O preço é do Stripe; copiá-lo criaria uma segunda fonte
 * que envelhece na primeira alteração de tabela e passa a mentir na tela do
 * operador. O que este mapa guarda é o que o APP precisa saber para aplicar o
 * plano, e nada mais.
 */
export const PLANOS = Object.freeze({
  essencial: Object.freeze({
    rotulo: 'Essencial',
    limites: Object.freeze({ contas: 10, transacoes: 20_000 }),
  }),
  profissional: Object.freeze({
    rotulo: 'Profissional',
    limites: Object.freeze({ contas: 50, transacoes: 200_000 }),
  }),
  ilimitado: Object.freeze({
    rotulo: 'Ilimitado',
    limites: Object.freeze({ contas: null, transacoes: null }),
  }),
});

/** O plano de quem nunca teve um. Espelha o `DEFAULT` da migration 003. */
export const PLANO_PADRAO = 'essencial';

export const ehPlano = (p) => Object.prototype.hasOwnProperty.call(PLANOS, String(p ?? ''));

/**
 * Os limites de um assinante, a partir do plano gravado na linha dele.
 *
 * ⛔ FALHA no plano desconhecido, e não cai no padrão. O `ADD COLUMN` da
 * migration 003 não conseguiu levar um `CHECK` junto (o motivo está no cabeçalho
 * dela), então esta função é a única barreira que sobrou — e uma barreira que
 * responde "essencial" para lixo transformaria um erro de escrita num
 * downgrade silencioso de um cliente pagante.
 */
export function limitesDoPlano(plano) {
  const nome = String(plano ?? '');
  if (!ehPlano(nome)) {
    throw new ErroDeAssinatura(`plano desconhecido: ${nome || '(vazio)'}`, { status: 500, campo: 'plano' });
  }
  return PLANOS[nome].limites;
}

const DIAS_MS = 86_400_000;

/** O nome do arquivo, ao lado da raiz dos tenants e nunca dentro dela. */
export const NOME_ARQUIVO = 'assinantes.db';

/**
 * O diretório de migrations DO REGISTRO — separado do do cliente.
 *
 * Via `fileURLToPath`, como `app.mjs`, e não desmontando `import.meta.url` à
 * mão: no Windows a URL vem `file:///C:/…`, e o `pathname` cru começa com uma
 * barra sobrando. Um `replace` para corrigir isso é a segunda implementação de
 * uma conversão que a stdlib já faz certo nos três sistemas.
 */
export const DIR_MIGRATIONS_ASSINANTES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'migrations-assinantes',
);

export function caminhoDoRegistro(dirDados) {
  const raiz = String(dirDados ?? '').trim();
  if (!raiz) throw new ErroDeAssinatura('o registro de assinantes exige o diretório de dados', { status: 500 });
  return path.join(raiz, NOME_ARQUIVO);
}

/**
 * Abre (criando, se preciso) o registro e aplica as migrations dele.
 *
 * Reusa `migrar` com um DIRETÓRIO PRÓPRIO de migrations. As migrations do
 * cliente e as do registro não podem compartilhar sequência: são dois bancos
 * com ciclos de vida diferentes, e um `_migrations` comum faria a numeração de
 * um bloquear a do outro.
 */
export function abrirRegistro(dirDados, { silencioso = true } = {}) {
  const caminho = caminhoDoRegistro(dirDados);
  garantirDiretorio(path.dirname(caminho));
  const db = abrir(caminho);
  migrar(db, DIR_MIGRATIONS_ASSINANTES, { dirBackups: null });
  if (!silencioso) process.stdout.write(`registro de assinantes: ${caminho}\n`);
  return db;
}

const normalizarEmail = (e) => String(e ?? '').trim().toLowerCase();

function validarEmail(email) {
  const limpo = normalizarEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo)) {
    throw new ErroDeAssinatura('e-mail inválido', { campo: 'email' });
  }
  return limpo;
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

export function porEmail(db, email) {
  return db.prepare('SELECT * FROM assinantes WHERE email = ?').get(normalizarEmail(email)) ?? null;
}

export function porTenant(db, tenant) {
  return db.prepare('SELECT * FROM assinantes WHERE tenant = ?').get(String(tenant ?? '')) ?? null;
}

export function porCustomerStripe(db, customerId) {
  if (!customerId) return null;
  return db.prepare('SELECT * FROM assinantes WHERE stripe_customer_id = ?').get(String(customerId)) ?? null;
}

export function listar(db) {
  return db.prepare('SELECT * FROM assinantes ORDER BY assinante_id').all();
}

/**
 * A listagem do painel: busca, filtros e paginação, em UMA consulta por página.
 *
 * ⚠️ Devolve `{ itens, total, pagina, tamanho }`, e o `total` é contado com o
 * MESMO `WHERE` da página — não com um `count(*)` da tabela inteira. Um total
 * que ignora o filtro faz a paginação prometer páginas que não existem, e o
 * operador conclui que "sumiram assinantes".
 *
 * A busca casa e-mail OU tenant, com `LIKE` e curinga dos dois lados. `LIKE` do
 * SQLite já é insensível a caixa para ASCII, e os dois campos são minúsculos por
 * `CHECK` — então não há segunda normalização aqui, que é o que faria dois
 * caminhos discordarem sobre o que é "o mesmo e-mail".
 *
 * ⛔ O teto de `tamanho` não é cortesia de desempenho: sem ele, `?tamanho=1e9`
 * traria a base inteira de clientes numa resposta só.
 */
export const TAMANHO_PAGINA_MAXIMO = 200;

export function buscar(db, { busca = '', estado = null, plano = null, pagina = 1, tamanho = 25 } = {}) {
  const cond = [];
  const params = [];

  const termo = String(busca ?? '').trim().toLowerCase();
  if (termo) {
    cond.push("(email LIKE ? ESCAPE '\\' OR tenant LIKE ? ESCAPE '\\')");
    // `%` e `_` do termo são escapados: um operador que digite `_` esperando o
    // caractere receberia "qualquer caractere", e a lista mentiria em silêncio.
    const alvo = `%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(alvo, alvo);
  }
  if (estado) {
    if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });
    cond.push('estado = ?');
    params.push(estado);
  }
  if (plano) {
    if (!ehPlano(plano)) throw new ErroDeAssinatura(`plano desconhecido: ${plano}`, { campo: 'plano' });
    cond.push('plano = ?');
    params.push(plano);
  }

  const filtro = cond.length ? `WHERE ${cond.join(' AND ')}` : '';

  const p = Math.max(1, Math.floor(Number(pagina) || 1));
  const t = Math.min(TAMANHO_PAGINA_MAXIMO, Math.max(1, Math.floor(Number(tamanho) || 25)));

  const total = db.prepare(`SELECT count(*) AS n FROM assinantes ${filtro}`).get(...params).n;
  const itens = db.prepare(
    `SELECT * FROM assinantes ${filtro} ORDER BY criado_em DESC, assinante_id DESC LIMIT ? OFFSET ?`,
  ).all(...params, t, (p - 1) * t);

  return { itens, total, pagina: p, tamanho: t, paginas: Math.max(1, Math.ceil(total / t)) };
}

export function quantos(db) {
  return db.prepare('SELECT count(*) AS n FROM assinantes').get().n;
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

/**
 * Cria o assinante e SORTEIA o tenant dele.
 *
 * O identificador não é parâmetro de propósito: quem chama não escolhe onde o
 * banco de um cliente vai parar. Isso fecha, por construção, a família inteira
 * de defeitos em que uma entrada de fora acaba virando caminho de arquivo.
 *
 * Não cria diretório nem banco — quem faz isso é o provisionamento. Aqui é só o
 * registro, e a ordem importa: registrar primeiro e provisionar depois deixa,
 * no pior caso, uma linha sem diretório (visível, corrigível); a ordem inversa
 * deixaria um diretório sem dono, que é dado de cliente órfão.
 */
export function criar(db, { email, tenant = null, estado = 'pendente' } = {}) {
  const limpo = validarEmail(email);
  const id = tenant === null ? novoIdDeTenant() : validarTenant(tenant);
  if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });

  const agora = agoraISO();
  return transacao(db, () => {
    if (porEmail(db, limpo)) {
      throw new ErroDeAssinatura('já existe assinante com este e-mail', { status: 409, campo: 'email' });
    }
    db.prepare(
      'INSERT INTO assinantes (email, tenant, estado, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)',
    ).run(limpo, id, estado, agora, agora);
    return porEmail(db, limpo);
  });
}

/**
 * Muda o estado, calculando as datas que o estado exige.
 *
 * `agora` entra por parâmetro pelo mesmo motivo de `temAcesso`. `eventoEm` é o
 * `created` do evento do Stripe: eventos mais velhos que o último aplicado são
 * IGNORADOS, porque fora de ordem é o caso normal e um `updated` antigo
 * chegando depois de um `deleted` não pode ressuscitar a assinatura.
 */
export function definirEstado(db, tenant, estado, { agora = new Date(), eventoEm = null, stripe = {} } = {}) {
  if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });

  return transacao(db, () => {
    const a = porTenant(db, tenant);
    if (!a) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });

    if (eventoEm && a.ultimo_evento_em && String(eventoEm) <= a.ultimo_evento_em) {
      return { ...a, ignorado: true };
    }

    const iso = new Date(agora).toISOString();
    const emDias = (n) => new Date(new Date(agora).getTime() + n * DIAS_MS).toISOString();

    // As datas são propriedade do estado, e não acumulam: sair de inadimplente
    // para ativa LIMPA a graça, senão uma graça velha ficaria de pé esperando a
    // próxima falha de pagamento e daria 3 dias que já foram gastos.
    const graca = estado === 'inadimplente' ? (a.graca_ate ?? emDias(GRACA_DIAS)) : null;
    const retencao = estado === 'cancelada' ? (a.retencao_ate ?? emDias(RETENCAO_DIAS)) : null;

    db.prepare(
      `UPDATE assinantes
          SET estado = ?, graca_ate = ?, retencao_ate = ?,
              stripe_customer_id = COALESCE(?, stripe_customer_id),
              stripe_subscription_id = COALESCE(?, stripe_subscription_id),
              ultimo_evento_em = COALESCE(?, ultimo_evento_em),
              atualizado_em = ?
        WHERE tenant = ?`,
    ).run(
      estado, graca, retencao,
      stripe.customerId ?? null, stripe.subscriptionId ?? null,
      eventoEm ?? null, iso, a.tenant,
    );

    return porTenant(db, a.tenant);
  });
}

// ---------------------------------------------------------------------------
// Escrita de ADMINISTRAÇÃO — plano, licença e suspensão
// ---------------------------------------------------------------------------

/**
 * ⛔ AS TRÊS FUNÇÕES ABAIXO NÃO TOCAM `estado`, `graca_ate` NEM `retencao_ate`.
 *
 * Aquelas três colunas são escritas pelo WEBHOOK, e só por ele — é o §5.5 da
 * Fase C, e é o que faz o entitlement derivar de "quem pagou" e não de "quem
 * mexeu por último". Se `definirPlano` escrevesse `estado`, um operador
 * corrigindo um plano marcaria como ativa uma assinatura que o Stripe já tinha
 * cancelado, e o app entregaria o produto de graça sem nenhum erro aparecer.
 *
 * O caminho inverso também está fechado, e é o que torna a suspensão útil:
 * `definirEstado` não escreve `suspenso_em` nem `licenca_fim`, então o próximo
 * evento do Stripe não desfaz o que o operador decidiu.
 *
 * Todas devolvem `{ antes, depois }` — a linha inteira dos dois lados. Não é
 * conveniência: é o que a trilha de auditoria grava, e devolver só `depois`
 * obrigaria cada chamador a ler a linha antes por conta própria. Um chamador
 * que esquecesse produziria uma linha de trilha sem "de", que é a metade que
 * responde "o que foi que mudou?".
 */
function alterar(db, tenant, aplicar) {
  return transacao(db, () => {
    const antes = porTenant(db, tenant);
    if (!antes) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });
    aplicar(antes);
    db.prepare('UPDATE assinantes SET atualizado_em = ? WHERE tenant = ?').run(agoraISO(), antes.tenant);
    return { antes, depois: porTenant(db, antes.tenant) };
  });
}

export function definirPlano(db, tenant, plano) {
  const nome = String(plano ?? '');
  if (!ehPlano(nome)) throw new ErroDeAssinatura(`plano desconhecido: ${nome || '(vazio)'}`, { campo: 'plano' });
  return alterar(db, tenant, (a) => {
    db.prepare('UPDATE assinantes SET plano = ? WHERE tenant = ?').run(nome, a.tenant);
  });
}

/**
 * A VIGÊNCIA concedida à mão: estender, renovar ou revogar.
 *
 * As três são a mesma escrita com aritmética diferente, e por isso são um
 * parâmetro e não três funções — três funções com um `UPDATE` cada dariam três
 * lugares para a regra de "início nasce agora quando não havia" divergir.
 *
 *   · `estender` soma dias ao fim ATUAL, ou a agora se já venceu (ou nunca
 *     houve). Somar ao vencido daria um prazo que nasce no passado;
 *   · `renovar`  ignora o fim atual e conta os dias a partir de AGORA. É o que
 *     se quer depois de uma inadimplência longa: o cliente volta com o prazo
 *     cheio, não com o resto de um prazo que ele passou sem usar;
 *   · `revogar`  põe o fim em AGORA. Não apaga (`NULL` significa "sem prazo",
 *     que é o oposto de revogado) e não olha para trás — revogar é um evento
 *     com data, e a data é a de quem revogou.
 */
export const ACOES_DE_LICENCA = Object.freeze(['estender', 'renovar', 'revogar']);

export function definirLicenca(db, tenant, { acao, dias = 0, agora = new Date() } = {}) {
  if (!ACOES_DE_LICENCA.includes(acao)) {
    throw new ErroDeAssinatura(`ação de licença desconhecida: ${acao ?? '(vazia)'}`, { campo: 'acao' });
  }

  const n = Number(dias);
  if (acao !== 'revogar' && (!Number.isInteger(n) || n <= 0 || n > 3650)) {
    throw new ErroDeAssinatura('`dias` precisa ser inteiro entre 1 e 3650', { campo: 'dias' });
  }

  const agoraMs = new Date(agora).getTime();
  const iso = new Date(agoraMs).toISOString();

  return alterar(db, tenant, (a) => {
    let fim;
    if (acao === 'revogar') {
      fim = iso;
    } else {
      const atual = Date.parse(a.licenca_fim ?? '');
      const base = acao === 'estender' && Number.isFinite(atual) && atual > agoraMs ? atual : agoraMs;
      fim = new Date(base + n * DIAS_MS).toISOString();
    }
    // O início nasce na primeira concessão e não se mexe depois: ele é a
    // resposta a "desde quando este cliente tem licença nossa?", e reescrevê-lo
    // a cada renovação apagaria justamente essa resposta.
    const inicio = a.licenca_inicio ?? (acao === 'revogar' ? null : iso);
    db.prepare('UPDATE assinantes SET licenca_inicio = ?, licenca_fim = ? WHERE tenant = ?')
      .run(inicio, fim, a.tenant);
  });
}

export function suspender(db, tenant, { motivo = '', agora = new Date() } = {}) {
  const texto = String(motivo ?? '').trim();
  if (!texto) throw new ErroDeAssinatura('a suspensão exige um motivo', { campo: 'motivo' });
  return alterar(db, tenant, (a) => {
    // Idempotente por construção: suspender quem já está suspenso mantém a data
    // ORIGINAL. Sem isso, um clique repetido moveria o início da suspensão e a
    // trilha passaria a contar a história errada.
    const quando = a.suspenso_em ?? new Date(agora).toISOString();
    db.prepare('UPDATE assinantes SET suspenso_em = ?, suspensao_motivo = ? WHERE tenant = ?')
      .run(quando, texto.slice(0, 300), a.tenant);
  });
}

export function reativar(db, tenant) {
  return alterar(db, tenant, (a) => {
    db.prepare('UPDATE assinantes SET suspenso_em = NULL, suspensao_motivo = NULL WHERE tenant = ?').run(a.tenant);
  });
}

// ---------------------------------------------------------------------------
// Entitlement
// ---------------------------------------------------------------------------

/**
 * O direito de acesso, derivado SÓ do estado guardado. Função pura.
 *
 * ⛔ FALHA FECHADO em todo caminho: assinante ausente, estado desconhecido,
 * inadimplente sem data de graça e data ilegível resultam em `false`. Um
 * `default: true` aqui entregaria o produto de graça; um `default: false`
 * entrega, no pior caso, um cliente pagante bloqueado — que reclama, é visível,
 * e se conserta. A assimetria do custo é o que escolhe o default.
 */
export function temAcesso(assinante, { agora = new Date() } = {}) {
  if (!assinante || typeof assinante !== 'object') return false;

  /**
   * ⛔ AS DUAS PORTAS DO OPERADOR, conferidas ANTES do estado — e a ordem é a
   * decisão inteira.
   *
   * Depois do `switch`, elas só valeriam para quem já não tinha acesso, que é
   * exatamente ninguém: suspender um assinante `ativa` não faria nada, e a
   * função de suspender seria decoração. Antes dele, a suspensão vence a
   * assinatura paga — que é o que "suspender" significa.
   *
   * `licenca_fim` NULL é "sem prazo concedido", e não "prazo vencido": a
   * migration 003 acrescenta a coluna vazia em toda a base, e um `NULL` que
   * fechasse a porta derrubaria todos os clientes no deploy que a aplicasse.
   * Data ilegível, por outro lado, FECHA — mesma disciplina do `graca_ate`.
   */
  if (assinante.suspenso_em) return false;

  if (assinante.licenca_fim !== null && assinante.licenca_fim !== undefined) {
    const fim = Date.parse(assinante.licenca_fim);
    if (!Number.isFinite(fim)) return false;
    if (new Date(agora).getTime() >= fim) return false;
  }

  switch (assinante.estado) {
    case 'ativa':
      return true;

    case 'inadimplente': {
      // Os 3 dias do ADR-0041 §5. A data foi calculada na transição; aqui só se
      // compara — recalcular a partir de `atualizado_em` daria graça nova a cada
      // evento repetido, e o Stripe reenvia.
      const t = Date.parse(assinante.graca_ate ?? '');
      if (!Number.isFinite(t)) return false;
      return new Date(agora).getTime() < t;
    }

    case 'pendente':
    case 'cancelada':
      // Cancelada NÃO dá acesso, e ainda assim os dados ficam 90 dias
      // (`retencao_ate`): reter para exportar é obrigação, não permissão de uso.
      return false;

    default:
      return false;
  }
}

/** Já passou a retenção? Só então o diretório do tenant pode ser apagado. */
export function retencaoVencida(assinante, { agora = new Date() } = {}) {
  if (!assinante || assinante.estado !== 'cancelada') return false;
  const t = Date.parse(assinante.retencao_ate ?? '');
  if (!Number.isFinite(t)) return false;
  return new Date(agora).getTime() >= t;
}
