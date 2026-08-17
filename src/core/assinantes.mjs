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
