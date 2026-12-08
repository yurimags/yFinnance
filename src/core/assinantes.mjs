/**
 * assinantes.mjs — o registro de quem paga, e o direito de acesso que decorre.
 *
 * ⛔ Vive FORA do banco financeiro do cliente: no schema `registro`, nunca num
 * `tenant_<slug>`. Isso não é preferência de organização — é a regra 11 do
 * README. A assinatura do app não é transação do usuário, e dinheiro registrado
 * na conta errada não dá erro: dá relatório errado. Ver o cabeçalho de
 * `src/migrations-pg/registro/001-inicial.sql`.
 *
 * ⚠️ A separação era um ARQUIVO ao lado da raiz dos tenants
 * (`<YF_DIR_DADOS>/assinantes.db`) e passou a ser um SCHEMA (ADR-0060). Ela
 * ficou mais forte, e não mais fraca: `registro` e `tenant_*` nunca estão no
 * mesmo `search_path`, e nada os liga — nenhuma FK, nenhum JOIN (regra 19).
 * Antes, a garantia dependia de ninguém abrir o arquivo errado.
 *
 * ## O que é puro e o que toca o banco
 *
 * `temAcesso` e `retencaoVencida` são FUNÇÕES PURAS e recebem `agora` por
 * parâmetro (ADR-0014). Sem isso, o teste da expiração da graça seria refém do
 * calendário da máquina: passaria hoje e reprovaria em três dias, e a reprovação
 * pareceria flake.
 *
 * ⛔ Todo o resto é `async` (O.3). Quem chama espera — uma Promise não aguardada
 * é um objeto, e objeto é sempre verdadeiro; `if (porTenant(db, t))` sem `await`
 * entra no ramo errado toda vez, sem erro e sem log. O portão é
 * `tests/await-esquecido.test.mjs`.
 *
 * ⚠️ `assinante_id` é `bigint`, e `bigint` volta do `pg` como STRING (armadilha
 * 52). Ninguém aqui o compara com número, e quem for compará-lo do lado de fora
 * converte na borda, uma vez — `a.assinante_id === 1` é falso mesmo para a
 * linha 1.
 *
 * ## O que este módulo NÃO faz
 *
 * Não fala com o Stripe, não conhece webhook e não verifica assinatura HMAC.
 * Ele guarda o estado que o webhook escreve e responde a pergunta que a API
 * faz. A tradução do vocabulário do Stripe (`active`, `past_due`, `canceled`)
 * para o daqui acontece na borda, na Fase C, e é de propósito que ela não
 * esteja aqui: o vocabulário de um fornecedor não deve vazar para o núcleo.
 */
import { abrir, transacao } from './banco.mjs';
import { SCHEMA_REGISTRO } from './esquemas.mjs';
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
 * `registro/001-inicial.sql`. O preço é do Stripe; copiá-lo criaria uma segunda
 * fonte que envelhece na primeira alteração de tabela e passa a mentir na tela
 * do operador. O que este mapa guarda é o que o APP precisa saber para aplicar
 * o plano, e nada mais.
 */
export const PLANOS = Object.freeze({
  basico: Object.freeze({
    rotulo: 'Básico',
    limites: Object.freeze({ contas: 10, transacoes: 20_000 }),
  }),
  plus: Object.freeze({
    rotulo: 'Plus',
    limites: Object.freeze({ contas: 10, transacoes: 20_000 }),
  }),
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

/** O plano de quem nunca teve um. Espelha o `default` da coluna `plano`. */
export const PLANO_PADRAO = 'essencial';

export const ehPlano = (p) => Object.prototype.hasOwnProperty.call(PLANOS, String(p ?? ''));

/**
 * Os limites de um assinante, a partir do plano gravado na linha dele.
 *
 * ⛔ FALHA no plano desconhecido, e não cai no padrão. A coluna `plano` NÃO tem
 * `CHECK` — o motivo está no cabeçalho de `registro/001-inicial.sql`: um CHECK
 * ali faria lançar um plano novo virar migration. Esta função é, portanto, a
 * única barreira que existe, e uma barreira que responde "essencial" para lixo
 * transformaria um erro de escrita num downgrade silencioso de um cliente
 * pagante.
 */
export function limitesDoPlano(plano) {
  const nome = String(plano ?? '');
  if (!ehPlano(nome)) {
    throw new ErroDeAssinatura(`plano desconhecido: ${nome || '(vazio)'}`, { status: 500, campo: 'plano' });
  }
  return PLANOS[nome].limites;
}

const DIAS_MS = 86_400_000;

/**
 * ⛔ NÃO EXISTEM MAIS `NOME_ARQUIVO`, `caminhoDoRegistro` NEM
 * `DIR_MIGRATIONS_ASSINANTES`, e as três ausências são a mesma (ADR-0060).
 *
 * As duas primeiras eram caminho de ARQUIVO, e não há arquivo: o registro é um
 * schema de nome fixo. Um `caminhoDoRegistro` que devolvesse qualquer string
 * hoje estaria mentindo, e a mentira sairia em `GET /api/estado` — que é
 * justamente o vazamento de caminho que a O.2a fechou.
 *
 * A terceira apontava para `src/migrations-assinantes/` (SQLite). As migrations
 * do registro em Postgres são `DIR_MIGRATIONS_REGISTRO`, e quem as conhece é
 * `app.mjs` — ver `abrirRegistro` logo abaixo.
 */

/**
 * Abre o registro da plataforma: um handle para o schema `registro`.
 *
 * ⛔ NÃO recebe mais `dirDados`, e não teria o que fazer com ele: o schema tem
 * nome fixo e é único por banco. Um parâmetro aqui seria a porta por onde o
 * registro de outra instalação entraria — a mesma família de defeito que
 * `core/tenant.mjs` fecha recusando identificador vindo de fora.
 *
 * ⛔ E ela NÃO MIGRA MAIS. Quem abre, migra e verifica é `prepararRegistro()`,
 * em `app.mjs`, o único lugar que conhece `DIR_MIGRATIONS_REGISTRO`. Migrar aqui
 * daria DOIS donos para a mesma decisão, e dois donos divergem — e custaria duas
 * viagens de rede em toda abertura de um handle que `abrir()` entrega sem tocar
 * no banco.
 *
 * ⚠️ É `async` sem aguardar nada, e é deliberado: depois da O.3 toda função que
 * toca banco é `async` — a regra não tem exceção justamente para que ninguém
 * precise lembrar de qual é qual — e no dia em que esta precisar de uma ida ao
 * banco, nenhum chamador muda.
 */
export async function abrirRegistro({ silencioso = true } = {}) {
  const registro = abrir(SCHEMA_REGISTRO);
  if (!silencioso) process.stdout.write(`registro de assinantes: schema ${SCHEMA_REGISTRO}\n`);
  return registro;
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

export async function porEmail(db, email) {
  return db.um('select * from assinantes where email = $1', [normalizarEmail(email)]);
}

export async function porTenant(db, tenant) {
  return db.um('select * from assinantes where tenant = $1', [String(tenant ?? '')]);
}

export async function porCustomerStripe(db, customerId) {
  if (!customerId) return null;
  return db.um('select * from assinantes where stripe_customer_id = $1', [String(customerId)]);
}

export async function listar(db) {
  return db.todos('select * from assinantes order by assinante_id');
}

/**
 * A listagem do painel: busca, filtros e paginação, em UMA consulta por página.
 *
 * ⚠️ Devolve `{ itens, total, pagina, tamanho }`, e o `total` é contado com o
 * MESMO `where` da página — não com um `count(*)` da tabela inteira. Um total
 * que ignora o filtro faz a paginação prometer páginas que não existem, e o
 * operador conclui que "sumiram assinantes".
 *
 * ⚠️ `count(*)` devolve `bigint`, que o `pg` entrega como STRING (armadilha 52).
 * `Math.ceil(total / t)` ainda funcionaria por coerção, mas o `total` sairia
 * como TEXTO no JSON da resposta, e a interface compararia string com número. O
 * `::int` resolve na consulta, que é o lugar em que se resolve uma vez só.
 *
 * A busca casa e-mail OU tenant, com `like` e curinga dos dois lados. ⚠️ O
 * `like` do Postgres é sensível à caixa — o do SQLite não era —, e mesmo assim
 * não há segunda normalização aqui: o termo já chega em minúsculas e as duas
 * colunas são minúsculas por `CHECK`. Normalizar de novo é o que faz dois
 * caminhos discordarem sobre o que é "o mesmo e-mail".
 *
 * ⛔ O teto de `tamanho` não é cortesia de desempenho: sem ele, `?tamanho=1e9`
 * traria a base inteira de clientes numa resposta só.
 */
export const TAMANHO_PAGINA_MAXIMO = 200;

export async function buscar(db, { busca = '', estado = null, plano = null, pagina = 1, tamanho = 25 } = {}) {
  const cond = [];
  const params = [];

  const termo = String(busca ?? '').trim().toLowerCase();
  if (termo) {
    // `%` e `_` do termo são escapados: um operador que digite `_` esperando o
    // caractere receberia "qualquer caractere", e a lista mentiria em silêncio.
    params.push(`%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    // O MESMO `$n` nos dois lados do OR: é um valor só, e gastar um `$2` para
    // repeti-lo empurraria o mesmo texto duas vezes pela rede.
    const alvo = `$${params.length}`;
    cond.push(`(email like ${alvo} escape '\\' or tenant like ${alvo} escape '\\')`);
  }
  if (estado) {
    if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });
    params.push(estado);
    cond.push(`estado = $${params.length}`);
  }
  if (plano) {
    if (!ehPlano(plano)) throw new ErroDeAssinatura(`plano desconhecido: ${plano}`, { campo: 'plano' });
    params.push(plano);
    cond.push(`plano = $${params.length}`);
  }

  const filtro = cond.length ? `where ${cond.join(' and ')}` : '';

  const p = Math.max(1, Math.floor(Number(pagina) || 1));
  const t = Math.min(TAMANHO_PAGINA_MAXIMO, Math.max(1, Math.floor(Number(tamanho) || 25)));

  const linha = await db.um(`select count(*)::int as n from assinantes ${filtro}`, params);
  const total = linha.n;
  const itens = await db.todos(
    `select * from assinantes ${filtro}
      order by criado_em desc, assinante_id desc
      limit $${params.length + 1} offset $${params.length + 2}`,
    [...params, t, (p - 1) * t],
  );

  return { itens, total, pagina: p, tamanho: t, paginas: Math.max(1, Math.ceil(total / t)) };
}

export async function quantos(db) {
  const linha = await db.um('select count(*)::int as n from assinantes');
  return linha.n;
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

/**
 * Cria o assinante e SORTEIA o tenant dele.
 *
 * O identificador não é parâmetro de propósito: quem chama não escolhe onde o
 * banco de um cliente vai parar. Isso fecha, por construção, a família inteira
 * de defeitos em que uma entrada de fora acaba virando nome de schema.
 *
 * Não cria schema nem migra — quem faz isso é o provisionamento. Aqui é só o
 * registro, e a ordem importa: registrar primeiro e provisionar depois deixa,
 * no pior caso, uma linha sem schema (visível, corrigível); a ordem inversa
 * deixaria um schema sem dono, que é dado de cliente órfão.
 */
export async function criar(db, { email, tenant = null, estado = 'pendente' } = {}) {
  const limpo = validarEmail(email);
  const id = tenant === null ? novoIdDeTenant() : validarTenant(tenant);
  if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });

  const agora = agoraISO();
  return transacao(db, async (b) => {
    if (await porEmail(b, limpo)) {
      throw new ErroDeAssinatura('já existe assinante com este e-mail', { status: 409, campo: 'email' });
    }
    // ⛔ `um()` com `returning`, e nunca `executar()`: um insert que perdesse o
    // `returning` numa edição futura devolveria `rows: []` e NÃO erro (armadilha
    // 62). Assim ele devolve `null`, e quem usar o retorno estoura à vista.
    //
    // `criado_em` e `atualizado_em` são o MESMO instante, e por isso o mesmo
    // `$4`: dois parâmetros com o mesmo valor abririam a chance de um deles
    // mudar sozinho numa edição distraída.
    return b.um(
      `insert into assinantes (email, tenant, estado, criado_em, atualizado_em)
            values ($1, $2, $3, $4, $4)
         returning *`,
      [limpo, id, estado, agora],
    );
  });
}

/**
 * Muda o estado, calculando as datas que o estado exige.
 *
 * `agora` entra por parâmetro pelo mesmo motivo de `temAcesso`. `eventoEm` é o
 * `created` do evento do Stripe é mantido para auditoria. Sem uma consulta
 * atual ao Stripe, eventos antigos são ignorados e empates favorecem revogação.
 * Com estado atual consultado sob lock, ele prevalece sobre o snapshot antigo.
 */
export async function definirEstado(db, tenant, estado, { agora = new Date(), eventoEm = null, stripe = {}, estadoAtualDoStripe = false } = {}) {
  if (!ESTADOS.includes(estado)) throw new ErroDeAssinatura(`estado desconhecido: ${estado}`, { campo: 'estado' });
  if (stripe.plano != null && !ehPlano(stripe.plano)) {
    throw new ErroDeAssinatura('plano de cobrança desconhecido', { campo: 'plano' });
  }

  return transacao(db, async (b) => {
    const a = await b.um('select * from assinantes where tenant = $1 for update', [String(tenant)]);
    if (!a) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });

    // Sem consulta atual (modo legado), empate favorece o estado que revoga
    // acesso. Um deleted do mesmo segundo não pode perder para payment_failed.
    const prioridade = { ativa: 0, pendente: 1, inadimplente: 2, cancelada: 3 };
    if (!estadoAtualDoStripe && eventoEm && a.ultimo_evento_em
      && (String(eventoEm) < a.ultimo_evento_em
        || (String(eventoEm) === a.ultimo_evento_em && prioridade[estado] <= prioridade[a.estado]))) {
      return { ...a, ignorado: true };
    }

    const iso = new Date(agora).toISOString();
    const emDias = (n) => new Date(new Date(agora).getTime() + n * DIAS_MS).toISOString();

    // As datas são propriedade do estado, e não acumulam: sair de inadimplente
    // para ativa LIMPA a graça, senão uma graça velha ficaria de pé esperando a
    // próxima falha de pagamento e daria 3 dias que já foram gastos.
    const graca = estado === 'inadimplente' ? (a.graca_ate ?? emDias(GRACA_DIAS)) : null;
    const retencao = estado === 'cancelada' ? (a.retencao_ate ?? emDias(RETENCAO_DIAS)) : null;

    // `returning *` em vez de reler com `porTenant`: é a mesma linha, na mesma
    // transação, e a releitura seria uma ida de rede para perguntar ao banco o
    // que ele acabou de dizer.
    return b.um(
      `update assinantes
          set estado = $1, graca_ate = $2, retencao_ate = $3,
              stripe_customer_id = coalesce($4, stripe_customer_id),
              stripe_subscription_id = coalesce($5, stripe_subscription_id),
              ultimo_evento_em = coalesce($6, ultimo_evento_em),
              atualizado_em = $7, plano = coalesce($9, plano)
        where tenant = $8
       returning *`,
      [
        estado, graca, retencao,
        stripe.customerId ?? null, stripe.subscriptionId ?? null,
        eventoEm && a.ultimo_evento_em ? (eventoEm > a.ultimo_evento_em ? eventoEm : a.ultimo_evento_em) : eventoEm,
        iso, a.tenant, stripe.plano ?? null,
      ],
    );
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
 *
 * ⚠️ `aplicar` recebe o handle DA TRANSAÇÃO (`b`), e não o de fora. Os dois são
 * o mesmo objeto hoje, e o parâmetro existe para que continuem sendo: ler com um
 * handle e escrever com outro é o defeito que `transacao()` existe para tornar
 * impossível de escrever por acidente.
 */
async function alterar(db, tenant, aplicar) {
  return transacao(db, async (b) => {
    const antes = await b.um('select * from assinantes where tenant = $1 for update', [String(tenant)]);
    if (!antes) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });
    await aplicar(b, antes);
    const depois = await b.um(
      'update assinantes set atualizado_em = $1 where tenant = $2 returning *',
      [agoraISO(), antes.tenant],
    );
    return { antes, depois };
  });
}

export async function definirPlano(db, tenant, plano) {
  const nome = String(plano ?? '');
  if (!ehPlano(nome)) throw new ErroDeAssinatura(`plano desconhecido: ${nome || '(vazio)'}`, { campo: 'plano' });
  return alterar(db, tenant, async (b, a) => {
    await b.executar('update assinantes set plano = $1 where tenant = $2', [nome, a.tenant]);
  });
}

/**
 * A vigência administrativa e a cortesia têm prazos independentes.
 * Uma cortesia autoriza acesso sem alterar a situação da cobrança.
 *
 * As três são a mesma escrita com aritmética diferente, e por isso são um
 * parâmetro e não três funções — três funções com um `update` cada dariam três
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
export const ACOES_DE_LICENCA = Object.freeze(['conceder', 'estender', 'renovar', 'revogar']);

export async function definirLicenca(db, tenant, { acao, dias = 0, agora = new Date() } = {}) {
  if (!ACOES_DE_LICENCA.includes(acao)) {
    throw new ErroDeAssinatura(`ação de licença desconhecida: ${acao ?? '(vazia)'}`, { campo: 'acao' });
  }

  const n = Number(dias);
  if (acao !== 'revogar' && (!Number.isInteger(n) || n <= 0 || n > 3650)) {
    throw new ErroDeAssinatura('`dias` precisa ser inteiro entre 1 e 3650', { campo: 'dias' });
  }

  const agoraMs = new Date(agora).getTime();
  const iso = new Date(agoraMs).toISOString();

  return alterar(db, tenant, async (b, a) => {
    if (acao === 'conceder' || a.cortesia_ate) {
      const atual = Date.parse(a.cortesia_ate ?? '');
      const base = acao === 'estender' && atual > agoraMs ? atual : agoraMs;
      const cortesiaAte = acao === 'revogar' ? null : new Date(base + n * DIAS_MS).toISOString();
      await b.executar('update assinantes set cortesia_ate = $1 where tenant = $2', [cortesiaAte, a.tenant]);
      return;
    }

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
    await b.executar(
      'update assinantes set licenca_inicio = $1, licenca_fim = $2 where tenant = $3',
      [inicio, fim, a.tenant],
    );
  });
}

export async function suspender(db, tenant, { motivo = '', agora = new Date() } = {}) {
  const texto = String(motivo ?? '').trim();
  if (!texto) throw new ErroDeAssinatura('a suspensão exige um motivo', { campo: 'motivo' });
  return alterar(db, tenant, async (b, a) => {
    // Idempotente por construção: suspender quem já está suspenso mantém a data
    // ORIGINAL. Sem isso, um clique repetido moveria o início da suspensão e a
    // trilha passaria a contar a história errada.
    const quando = a.suspenso_em ?? new Date(agora).toISOString();
    await b.executar(
      'update assinantes set suspenso_em = $1, suspensao_motivo = $2 where tenant = $3',
      [quando, texto.slice(0, 300), a.tenant],
    );
  });
}

export async function reativar(db, tenant) {
  return alterar(db, tenant, async (b, a) => {
    await b.executar(
      'update assinantes set suspenso_em = null, suspensao_motivo = null where tenant = $1',
      [a.tenant],
    );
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
   * `licenca_fim` NULL é "sem prazo concedido", e não "prazo vencido": a coluna
   * nasce vazia para toda a base, e um `NULL` que fechasse a porta derrubaria
   * todos os clientes no deploy que a criasse. Data ilegível, por outro lado,
   * FECHA — mesma disciplina do `graca_ate`.
   */
  if (assinante.suspenso_em) return false;
  if (Date.parse(assinante.cortesia_ate ?? '') > new Date(agora).getTime()) return true;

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

/** Já passou a retenção? Só então o schema do assinante pode ser apagado. */
export function retencaoVencida(assinante, { agora = new Date() } = {}) {
  if (!assinante || assinante.estado !== 'cancelada') return false;
  const t = Date.parse(assinante.retencao_ate ?? '');
  if (!Number.isFinite(t)) return false;
  return new Date(agora).getTime() >= t;
}
