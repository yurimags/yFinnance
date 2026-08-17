/**
 * cobranca.mjs — o evento do Stripe vira estado de assinatura, uma vez só.
 *
 * Fica ao lado de `provisionar.mjs`, e não em `core/` nem em `integracoes/`,
 * porque orquestra as duas: lê a intenção que `integracoes/stripe.mjs` traduziu
 * e a grava com `core/assinantes.mjs`. É a mesma altitude do provisionamento —
 * `core/` não pode importar `integracoes/` sem inverter a direção das
 * dependências, e `integracoes/` não pode conhecer banco sem virar outra coisa.
 *
 * ## As três garantias, e onde cada uma mora
 *
 *   1. **exatamente uma vez** — a CHAVE PRIMÁRIA de `stripe_eventos`, nunca um
 *      `SELECT` antes do `INSERT`, que perde a corrida (ver 002-stripe-eventos.sql);
 *   2. **tudo ou nada** — evento e efeito na MESMA transação. Gravar o evento
 *      fora dela abriria a janela em que ele consta processado e o efeito não
 *      aconteceu — e essa janela não se recupera, porque o Stripe não reenvia
 *      o que respondeu 200;
 *   3. **fora de ordem não retrocede** — `definirEstado` já descarta evento mais
 *      velho que o último aplicado. Este módulo NÃO reimplementa isso; ele passa
 *      `eventoEm` e confia. Reimplementar daria duas políticas de ordenação que
 *      divergiriam na primeira edição de uma delas.
 *
 * ## ⛔ Nada aqui deriva acesso do cliente
 *
 * O redirect do checkout não entra neste arquivo em forma nenhuma. A única
 * entrada é um corpo assinado pelo Stripe, já verificado pela rota. É o §5.5 do
 * prompt da Fase C: *"o direito de acesso deriva do estado guardado"*.
 */
import { transacao } from './core/db.mjs';
import * as assinantes from './core/assinantes.mjs';
import { interpretarEvento } from './integracoes/stripe.mjs';
import { agoraISO } from './core/datas.mjs';

/**
 * `SQLITE_CONSTRAINT_PRIMARYKEY`. O código NUMÉRICO, e não a mensagem.
 *
 * A mensagem (`UNIQUE constraint failed: stripe_eventos.event_id`) é texto do
 * SQLite e muda entre versões; o código é da API e não muda. Casar por
 * substring aqui faria a idempotência virar um `INSERT` duplicado em silêncio
 * no dia de um upgrade de Node — e o sintoma seria cobrança aplicada duas vezes.
 */
const SQLITE_CONSTRAINT_PRIMARYKEY = 1555;

function ehEventoRepetido(e) {
  return e?.errcode === SQLITE_CONSTRAINT_PRIMARYKEY
    // Cinto e suspensório: se um Node futuro deixar de expor `errcode`, a
    // idempotência não pode simplesmente parar de funcionar em silêncio.
    //
    // ⚠️ MEDIDO em 17/08/2026: cada metade sozinha faz a suíte passar, e
    // NENHUMA sabotagem que remova só uma delas reprova. Só remover as DUAS
    // derruba três casos de `cobranca.test.mjs`. É a armadilha 10 da Fase B —
    // *"redundância só é redundância enquanto a guarda anterior estiver
    // certa"* — e por isso a redundância fica, apesar de individualmente
    // intestável. O que um portão não consegue distinguir, o comentário tem de
    // dizer.
    || /UNIQUE constraint failed: stripe_eventos\.event_id/.test(String(e?.message ?? ''));
}

/**
 * Acha o assinante de um evento, do identificador mais forte para o mais fraco.
 *
 * A ordem importa. `stripe_subscription_id` é o vínculo mais específico;
 * `stripe_customer_id` cobre o cliente que trocou de assinatura; o e-mail é o
 * último recurso e só serve ao PRIMEIRO evento de um cliente novo, antes de
 * qualquer identificador do Stripe estar gravado.
 *
 * ⚠️ Casar por e-mail nos demais casos seria perigoso: o cliente pode trocar o
 * e-mail no Stripe, e aí o e-mail apontaria para o assinante errado enquanto o
 * `customer_id` — que não muda — apontaria para o certo.
 */
function acharAssinante(db, intencao) {
  if (intencao.subscriptionId) {
    const porAssinatura = db
      .prepare('SELECT * FROM assinantes WHERE stripe_subscription_id = ?')
      .get(intencao.subscriptionId);
    if (porAssinatura) return porAssinatura;
  }
  if (intencao.customerId) {
    const porCliente = assinantes.porCustomerStripe(db, intencao.customerId);
    if (porCliente) return porCliente;
  }
  if (intencao.email) {
    const porEmail = assinantes.porEmail(db, intencao.email);
    if (porEmail) return porEmail;
  }
  return null;
}

/**
 * Aplica UM evento já verificado. Devolve o que aconteceu, sem lançar por
 * repetição — repetir é o caso normal, não erro.
 *
 * `{ novo: false }` significa "já processado antes": a rota responde 200 e não
 * reprocessa. Responder erro aqui faria o Stripe reenviar para sempre.
 */
export function aplicarEvento(db, evento, { agora = new Date() } = {}) {
  const intencao = interpretarEvento(evento);
  const processadoEm = agoraISO();

  const registrar = ({ tenant = null, aplicado = 0, motivo = null }) => {
    db.prepare(
      `INSERT INTO stripe_eventos (event_id, tipo, evento_em, tenant, aplicado, motivo, processado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(intencao.id, intencao.tipo, intencao.eventoEm, tenant, aplicado, motivo, processadoEm);
  };

  try {
    return transacao(db, () => {
      /**
       * ⛔ O `INSERT` vem PRIMEIRO, e é isso que dá a garantia.
       *
       * Ele é a reserva do direito de processar este evento. Duas entregas
       * simultâneas do mesmo `evt_…` disputam esta linha, e só uma ganha: a
       * outra levanta 1555, a transação dela volta atrás inteira, e nenhum
       * efeito é aplicado duas vezes. Um `SELECT` antes do `INSERT`, que é a
       * forma que parece mais legível, perde exatamente essa corrida.
       *
       * Registrado como "não aplicado" e corrigido logo abaixo se o efeito
       * acontecer — dentro da mesma transação, então o estado intermediário
       * não é observável por ninguém.
       */
      if (!intencao.aplicar) {
        registrar({ motivo: intencao.motivo ?? 'evento sem efeito' });
        return { ...intencao, novo: true, aplicado: false, tenant: null };
      }

      registrar({ motivo: 'em processamento' });

      let assinante = acharAssinante(db, intencao);

      /**
       * O nascimento de um assinante pagante.
       *
       * Só a partir de um checkout de ASSINATURA e PAGO (`estado: 'ativa'` mais
       * e-mail vindo de `checkout.session.completed`) — os demais eventos não
       * criam ninguém. Um `invoice.payment_failed` de um cliente que este app
       * não conhece é anomalia a registrar, não convite a criar conta.
       *
       * ⚠️ Cria só o REGISTRO. O diretório e o banco nascem quando o assinante
       * aparecer pela primeira vez pelo subdomínio dele — ver `http/tenants.mjs`.
       * Provisionar disco a partir de um webhook faria o volume crescer com
       * quem pagou e nunca usou, e faria a entrega do webhook depender de I/O
       * de disco, que é o oposto de "responda rápido" (§5.4).
       */
      if (!assinante && intencao.estado === 'ativa' && intencao.email) {
        assinante = assinantes.criar(db, { email: intencao.email, estado: 'pendente' });
      }

      if (!assinante) {
        db.prepare('UPDATE stripe_eventos SET motivo = ? WHERE event_id = ?')
          .run('nenhum assinante casou com este evento', intencao.id);
        return { ...intencao, novo: true, aplicado: false, tenant: null };
      }

      const depois = assinantes.definirEstado(db, assinante.tenant, intencao.estado, {
        agora,
        eventoEm: intencao.eventoEm,
        stripe: { customerId: intencao.customerId ?? null, subscriptionId: intencao.subscriptionId ?? null },
      });

      // `ignorado` é o descarte por ordem, feito por `definirEstado`. A linha
      // do evento fica com `aplicado = 0` e o motivo REAL — sem isso, um
      // reenvio fora de ordem apareceria na auditoria como se tivesse mudado
      // alguma coisa.
      const ignorado = depois?.ignorado === true;
      db.prepare('UPDATE stripe_eventos SET tenant = ?, aplicado = ?, motivo = ? WHERE event_id = ?')
        .run(assinante.tenant, ignorado ? 0 : 1, ignorado ? 'evento anterior ao último aplicado' : null, intencao.id);

      return {
        ...intencao,
        novo: true,
        aplicado: !ignorado,
        ignoradoPorOrdem: ignorado,
        tenant: assinante.tenant,
        assinante: depois,
      };
    });
  } catch (e) {
    if (ehEventoRepetido(e)) {
      // Nada foi aplicado: a transação inteira voltou atrás junto com o
      // `INSERT` que falhou. É o caminho de um reenvio, e é sucesso.
      const anterior = db.prepare('SELECT * FROM stripe_eventos WHERE event_id = ?').get(intencao.id) ?? null;
      return { ...intencao, novo: false, aplicado: false, tenant: anterior?.tenant ?? null, anterior };
    }
    throw e;
  }
}

/** Já vimos este evento? Leitura, para auditoria — a garantia é a PK, não isto. */
export function eventoProcessado(db, eventId) {
  return db.prepare('SELECT * FROM stripe_eventos WHERE event_id = ?').get(String(eventId ?? '')) ?? null;
}
