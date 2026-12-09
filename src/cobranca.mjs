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
 *      `select` antes do `insert`, que perde a corrida;
 *   2. **tudo ou nada** — evento e efeito na MESMA transação. Gravar o evento
 *      fora dela abriria a janela em que ele consta processado e o efeito não
 *      aconteceu — e essa janela não se recupera, porque o Stripe não reenvia
 *      o que respondeu 200;
 *   3. **fora de ordem não retrocede** — com configuração Stripe, o evento
 *      dispara a consulta do estado atual sob lock por cliente. A política por
 *      data fica em `definirEstado` para os chamadores sem consulta remota.
 *
 * ## ⛔ Nada aqui deriva acesso do cliente
 *
 * O redirect do checkout não entra neste arquivo em forma nenhuma. A única
 * entrada é um corpo assinado pelo Stripe, já verificado pela rota: *"o direito
 * de acesso deriva do estado guardado"*.
 */
import { transacao } from './core/banco.mjs';
import * as assinantes from './core/assinantes.mjs';
import { validarVinculoCheckout, vincularAssinante } from './dominio/confirmacao-email-cadastro.mjs';
import { assinaturaDoPlano, consultarAssinatura, interpretarEvento, planoDoPreco, reconciliarEvento } from './integracoes/stripe.mjs';
import { agoraISO } from './core/datas.mjs';
import * as log from './core/log.mjs';
import {TIPOS_RISCO} from './integracoes/stripe-risco.mjs';
import {aplicarRisco} from './dominio/cobranca-risco.mjs';

/**
 * `unique_violation` do Postgres. O CÓDIGO SQLSTATE, e não a mensagem.
 *
 * A mensagem (`duplicate key value violates unique constraint …`) é texto e
 * muda com o locale do servidor; o SQLSTATE é do padrão SQL e não muda. Casar
 * por substring aqui faria a idempotência virar um `insert` duplicado em
 * silêncio no dia em que alguém trocasse o `lc_messages` do banco — e o sintoma
 * seria cobrança aplicada duas vezes.
 *
 * ⚠️ Ele SUBSTITUI o `SQLITE_CONSTRAINT_PRIMARYKEY = 1555` da versão anterior, e
 * a troca não é só de número: `errcode` era propriedade do `node:sqlite`, e
 * `code` é do `pg`. Um código conferido na propriedade errada é sempre
 * `undefined`, e `undefined === 1555` é `false` — a idempotência teria parado de
 * funcionar sem um único erro.
 */
const UNIQUE_VIOLATION = '23505';

/**
 * A chave primária de `stripe_eventos`, pelo nome que o Postgres lhe deu.
 *
 * ⚠️ Conferir o NOME da constraint, e não só o SQLSTATE, importa aqui: a tabela
 * tem uma PK e nenhum outro índice único hoje, mas `23505` sozinho passaria a
 * significar "repetido" para qualquer unicidade que alguém acrescente depois — e
 * o efeito seria tratar um erro novo como reenvio, calado.
 */
const PK_STRIPE_EVENTOS = 'stripe_eventos_pkey';

function ehEventoRepetido(e) {
  if (e?.code !== UNIQUE_VIOLATION) return false;
  // Cinto e suspensório, e a mesma disciplina da versão SQLite: se um `pg`
  // futuro deixar de expor `constraint`, a idempotência não pode simplesmente
  // parar de funcionar em silêncio — na ausência do nome, o SQLSTATE decide.
  return e.constraint === undefined || e.constraint === PK_STRIPE_EVENTOS;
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
async function acharAssinante(db, intencao, { cadastroVerificado, checkout, preservarContaExistente }) {
  if (intencao.subscriptionId) {
    const porAssinatura = await db.um(
      'select * from assinantes where stripe_subscription_id = $1',
      [intencao.subscriptionId],
    );
    if (porAssinatura) {
      if (porAssinatura.stripe_customer_id && porAssinatura.stripe_customer_id !== intencao.customerId) {
        return { ...porAssinatura, [CONFLITO_DE_VINCULO]: true };
      }
      return porAssinatura;
    }
  }
  if (intencao.customerId) {
    const porCliente = await assinantes.porCustomerStripe(db, intencao.customerId);
    if (porCliente) {
      if (porCliente.stripe_subscription_id && porCliente.stripe_subscription_id !== intencao.subscriptionId) {
        return { ...porCliente, [CONFLITO_DE_VINCULO]: true };
      }
      return porCliente;
    }
  }
  if (intencao.email && checkout) {
    const porEmail = await assinantes.porEmail(db, intencao.email);
    if (porEmail) {
      /**
       * ⛔ O E-MAIL NÃO RELIGA QUEM JÁ TEM CLIENTE NO STRIPE (AUD-004).
       *
       * Chegar aqui quer dizer que a assinatura e o cliente do evento NÃO são
       * os do assinante. Se ele já está vinculado a outro cliente e a
       * assinatura dele não foi cancelada, este evento é de OUTRA compra com o
       * mesmo e-mail: uma compra duplicada, ou alguém digitando o e-mail
       * alheio no Payment Link. Aplicá-lo trocava os ids do assinante, e daí
       * em diante o cancelamento da compra excedente derrubava o acesso de
       * quem continuava pagando a primeira.
       *
       * ⚠️ A recusa vale só para quem está `ativa`, de propósito. Quem cancelou
       * e quem está inadimplente (o cartão falhou e ele pagou de novo pelo
       * Payment Link, em vez de trocar o cartão no portal) recebem um cliente
       * novo do Stripe, e é pelo e-mail que voltam. Recusar ali deixaria a
       * pessoa pagando a assinatura nova e sem acesso (revisão final, I3).
       */
      const vinculadoAOutro = porEmail.stripe_customer_id
        && intencao.customerId
        && porEmail.stripe_customer_id !== intencao.customerId
        && (cadastroVerificado || porEmail.estado === 'ativa');
      if (vinculadoAOutro || preservarContaExistente) return { ...porEmail, [CONFLITO_DE_VINCULO]: true };
      return porEmail;
    }
  }
  return null;
}

/** Marca, no retorno de `acharAssinante`, o casamento por e-mail recusado. */
const CONFLITO_DE_VINCULO = Symbol('cobranca.conflitoDeVinculo');

/** Exclusão e webhook compartilham o lock até o commit do registro. */
export function comClienteStripeBloqueado(db, customerId, executar) {
  return transacao(db, async (b) => {
    if (customerId) await b.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', ['stripe-cliente:' + customerId]);
    return executar(b);
  });
}

async function travarCadastroStripe(db, customerId, email) {
  const chaves = [customerId && 'stripe-cliente:' + customerId,
    email && 'stripe-cadastro:' + String(email).trim().toLowerCase()].filter(Boolean).sort();
  for (const chave of chaves) {
    await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [chave]);
  }
}

/** A sessão concluída e a prova do navegador foram conferidas pelo cadastro. */
export async function recuperarCadastroDoStripe(db, sessao, plano, { buscar } = {}) {
  const email = String(sessao.customer_details?.email ?? sessao.customer_email ?? '').trim().toLowerCase();
  if (!email) return null;
  return transacao(db, async (b) => {
    await travarCadastroStripe(b, sessao.customer, email);
    const confirmacao = await validarVinculoCheckout(b, {
      referencia: sessao.client_reference_id, cliente: sessao.customer, checkout: sessao.id, email, livemode: sessao.livemode,
    });
    if (confirmacao === null) return null;
    const atual = await assinantes.porCustomerStripe(b, sessao.customer);
    if (atual) {
      if (confirmacao && atual.email !== confirmacao.email) return null;
      await vincularAssinante(b, confirmacao, atual);
      return atual;
    }
    if (await assinantes.porEmail(b, email)) return null;

    // A leitura acontece depois da trava. O webhook e uma segunda conclusão
    // veem a mesma associação, e nenhum e-mail substitui cliente ou assinatura.
    const assinatura = await consultarAssinatura({
      subscriptionId: sessao.subscription.id, chave: plano.chaveSecreta, buscar,
    });
    if (assinatura?.id !== sessao.subscription.id || assinatura.customer !== sessao.customer
        || !['active', 'trialing'].includes(assinatura.status) || !assinaturaDoPlano(assinatura, plano)) {
      return null;
    }
    const criada = await assinantes.criar(b, { email, estado: 'pendente' });
    const atualizada = await assinantes.definirEstado(b, criada.tenant, 'ativa', {
      stripe: { customerId: sessao.customer, subscriptionId: assinatura.id,
        plano: planoDoPreco(assinatura.items.data[0].price.id, plano) },
    });
    await vincularAssinante(b, confirmacao, atualizada);
    return atualizada;
  });
}

/**
 * Aplica UM evento já verificado. Devolve o que aconteceu, sem lançar por
 * repetição — repetir é o caso normal, não erro.
 *
 * `{ novo: false }` significa "já processado antes": a rota responde 200 e não
 * reprocessa. Responder erro aqui faria o Stripe reenviar para sempre.
 */
export async function aplicarEvento(db, evento, { agora = new Date(), cadastroVerificado = false, stripe = null, buscarStripe = undefined, preservarContaExistente = false, emailLegado = null, permitirNovoCadastro = true } = {}) {
  if (TIPOS_RISCO.includes(evento?.type)) return aplicarRisco(db, evento, {stripe,buscarStripe});
  let intencao = interpretarEvento(evento);
  const checkout = intencao.tipo === 'checkout.session.completed' || intencao.tipo === 'checkout.session.async_payment_succeeded';
  const processadoEm = agoraISO();

  const registrar = (b, { tenant = null, aplicado = 0, motivo = null }) => b.executar(
    `insert into stripe_eventos (event_id, tipo, evento_em, tenant, aplicado, motivo, processado_em)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [intencao.id, intencao.tipo, intencao.eventoEm, tenant, aplicado, motivo, processadoEm],
  );

  try {
    return await transacao(db, async (b) => {
      // Serializa eventos diferentes do mesmo cliente ANTES de consultar o
      // estado atual no Stripe. A reserva por event_id continua sendo a PK.
      // O e-mail só coordena nascimentos simultâneos; não autoriza vínculo.
      if (intencao.aplicar) {
        await travarCadastroStripe(b, intencao.customerId, checkout && intencao.email);
      }
      /**
       * ⛔ O `insert` vem PRIMEIRO, e é isso que dá a garantia.
       *
       * Ele é a reserva do direito de processar este evento. Duas entregas
       * simultâneas do mesmo `evt_…` disputam esta linha, e só uma ganha: a
       * outra levanta `23505`, a transação dela volta atrás inteira, e nenhum
       * efeito é aplicado duas vezes. Um `select` antes do `insert`, que é a
       * forma que parece mais legível, perde exatamente essa corrida.
       *
       * Registrado como "não aplicado" e corrigido logo abaixo se o efeito
       * acontecer — dentro da mesma transação, então o estado intermediário
       * não é observável por ninguém.
       *
       * ⚠️ E em Postgres há uma consequência a mais que em SQLite não havia: um
       * comando que falha ABORTA a transação inteira, e todo comando seguinte
       * dentro dela responde `current transaction is aborted`. Por isso a
       * releitura do evento anterior (no `catch`) acontece FORA daqui, depois do
       * `rollback` que `transacao()` já fez.
       */
      if (!intencao.aplicar) {
        await registrar(b, { motivo: intencao.motivo ?? 'evento sem efeito' });
        return { ...intencao, novo: true, aplicado: false, tenant: null };
      }

      await registrar(b, { motivo: 'em processamento' });

      if (stripe) {
        intencao = await reconciliarEvento(evento, stripe, { buscar: buscarStripe ?? undefined });
        if (!intencao.aplicar) {
          await b.executar('update stripe_eventos set motivo = $1 where event_id = $2', [intencao.motivo, intencao.id]);
          return { ...intencao, novo: true, aplicado: false, tenant: null };
        }
      }

      const objetoDoCheckout = checkout ? evento.data.object : {};
      const confirmacao = checkout ? await validarVinculoCheckout(b, {
        referencia: stripe ? intencao.referenciaCheckout : objetoDoCheckout.client_reference_id,
        cliente: intencao.customerId,
        checkout: stripe ? intencao.idCheckout : objetoDoCheckout.id,
        email: intencao.email,
        livemode: stripe?.livemode ?? objetoDoCheckout.livemode,
      }) : undefined;
      if (confirmacao === null) {
        await b.executar('update stripe_eventos set motivo = $1 where event_id = $2',
          ['checkout não corresponde à confirmação de e-mail', intencao.id]);
        return { ...intencao, novo: true, aplicado: false, tenant: null };
      }

      let assinante = await acharAssinante(b, intencao, { cadastroVerificado, checkout, preservarContaExistente });

      if (assinante?.[CONFLITO_DE_VINCULO]) {
        // Registrado COM o tenant: é por ele que o operador acha de quem é a
        // cobrança excedente, para reembolsar e cancelar no Dashboard.
        await b.executar(
          'update stripe_eventos set tenant = $1, motivo = $2 where event_id = $3',
          [
            assinante.tenant,
            'e-mail casou com assinante já vinculado a outro cliente (possível compra duplicada)',
            intencao.id,
          ],
        );
        // ⚠️ E no LOG, com o tenant (que é sorteado e pode aparecer; o e-mail
        // nunca): não há tela para `stripe_eventos`, e uma cobrança excedente
        // que ninguém vê é um cliente pagando em dobro até reclamar.
        log.aviso('cobranca', `evento ${intencao.id} recusado: e-mail de assinante já vinculado a outro cliente do Stripe (tenant ${assinante.tenant}); possível compra duplicada a reembolsar`);
        return { ...intencao, novo: true, aplicado: false, tenant: assinante.tenant, conflitoDeVinculo: true };
      }

      /**
       * O nascimento de um assinante pagante.
       *
       * Só a partir de um checkout de ASSINATURA e PAGO (`estado: 'ativa'` mais
       * e-mail vindo de `checkout.session.completed`) — os demais eventos não
       * criam ninguém. Um `invoice.payment_failed` de um cliente que este app
       * não conhece é anomalia a registrar, não convite a criar conta.
       *
       * ⚠️ Cria só o REGISTRO. O SCHEMA do assinante nasce quando ele aparecer
       * pela primeira vez pelo subdomínio dele — ver `http/tenants.mjs`.
       * Provisionar a partir de um webhook faria o banco crescer com quem pagou
       * e nunca usou, e faria a entrega do webhook depender de DDL, que é o
       * oposto de "responda rápido".
       */
      if (permitirNovoCadastro && !assinante && intencao.estado === 'ativa' && intencao.email && checkout) {
        if (emailLegado === String(intencao.email).trim().toLowerCase()) {
          await b.executar('update stripe_eventos set motivo = $1 where event_id = $2', ['e-mail de uma conta existente', intencao.id]);
          return { ...intencao, novo: true, aplicado: false, tenant: null };
        }
        assinante = await assinantes.criar(b, { email: intencao.email, estado: 'pendente' });
      }

      if (!assinante) {
        await b.executar(
          'update stripe_eventos set motivo = $1 where event_id = $2',
          ['nenhum assinante casou com este evento', intencao.id],
        );
        return { ...intencao, novo: true, aplicado: false, tenant: null };
      }

      const depois = await assinantes.definirEstado(b, assinante.tenant, intencao.estado, {
        agora,
        eventoEm: intencao.eventoEm,
        estadoAtualDoStripe: intencao.estadoAtualDoStripe === true,
        stripe: { customerId: intencao.customerId ?? null, subscriptionId: intencao.subscriptionId ?? null,
          plano: intencao.planoStripe ?? (stripe?.precosPlus && intencao.estadoAtualDoStripe && assinante.plano === 'plus' ? 'basico' : null) },
      });

      // `ignorado` é o descarte por ordem, feito por `definirEstado`. A linha
      // do evento fica com `aplicado = 0` e o motivo REAL — sem isso, um
      // reenvio fora de ordem apareceria na auditoria como se tivesse mudado
      // alguma coisa.
      await vincularAssinante(b, confirmacao, assinante);
      const ignorado = depois?.ignorado === true;
      await b.executar(
        'update stripe_eventos set tenant = $1, aplicado = $2, motivo = $3 where event_id = $4',
        [
          assinante.tenant,
          // ⛔ 0/1, e não `false`/`true`: a coluna é `smallint` com
          // `check (aplicado in (0,1))`, pelo mesmo motivo de todos os outros
          // flags do projeto. Um booleano aqui viraria erro de tipo na hora.
          ignorado ? 0 : 1,
          ignorado ? 'evento anterior ao último aplicado' : null,
          intencao.id,
        ],
      );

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
      // `insert` que falhou. É o caminho de um reenvio, e é sucesso.
      const anterior = await db.um('select * from stripe_eventos where event_id = $1', [intencao.id]);
      return { ...intencao, novo: false, aplicado: false, tenant: anterior?.tenant ?? null, anterior };
    }
    throw e;
  }
}

/** Já vimos este evento? Leitura, para auditoria — a garantia é a PK, não isto. */
export async function eventoProcessado(db, eventId) {
  return db.um('select * from stripe_eventos where event_id = $1', [String(eventId ?? '')]);
}
