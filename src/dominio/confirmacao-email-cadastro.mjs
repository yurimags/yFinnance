import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { transacao } from '../core/banco.mjs';

const SEGUNDO = 1000;
const DIA = 86400 * SEGUNDO;
const VALIDADE_DO_LINK = 30 * 60 * SEGUNDO;
const PAUSA_ENTRE_ENVIOS = 60 * SEGUNDO;
const MAXIMO_DE_ENVIOS = 5;
const PRAZO_DE_EXPURGO = 90 * DIA;
export const VALIDADE_DA_PROVA_SEGUNDOS = 7 * 86400;

const formatoSegredo = /^[a-f0-9]{64}$/;
const prefixoCheckout = 'yf-email-';
const formatoId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const segredo = () => randomBytes(32).toString('hex');
const resumir = (valor) => createHash('sha256').update(valor).digest('hex');

export function normalizarEmail(valor) {
  return typeof valor === 'string' ? valor.trim().toLowerCase() : '';
}

export function referenciaCheckout(id) {
  return prefixoCheckout + id;
}

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

async function bloquear(db, id) {
  await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', ['confirmacao-email:' + id]);
}

const porId = (db, id) => db.um('select * from confirmacoes_email_cadastro where id = $1', [id]);
const googleDoCadastro = (db, id) => db.um(
  'select sub_indice, concluido_em from google_cadastros where confirmacao_id = $1', [id],
);

async function identificarEmail(db, email) {
  const { indice } = await db.um(
    "select util.indice_cifrado(to_jsonb($1::text), jsonb_build_array(current_schema(), 'confirmacoes_email_cadastro', 'email')) as indice",
    [email],
  );
  // Serializa a criação da linha antes de haver um ID para bloquear.
  await bloquear(db, indice.toString('hex'));
  const linha = await db.um('select id from confirmacoes_email_cadastro where email_indice = $1', [indice]);
  if (linha) await bloquear(db, linha.id);
  return { indice, anterior: linha ? await porId(db, linha.id) : null };
}

export async function bloquearSujeitoCadastro(db, sub) {
  const { indice } = await db.um(
    "select util.indice_cifrado(to_jsonb($1::text), jsonb_build_array(current_schema(), 'google_vinculos', 'sub')) as indice",
    [sub],
  );
  await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', ['cadastro-google:' + indice.toString('hex')]);
  return indice;
}

export async function reservarCadastroGoogle(db, { email, sub, plano, mercado, idioma, agora, verificarConta }) {
  const prova = segredo();
  return transacao(db, async (b) => {
    const subIndice = await bloquearSujeitoCadastro(b, sub);
    const vinculado = await b.um('select 1 from google_vinculos where sub_indice = $1', [subIndice]);
    if (vinculado) return null;
    const { indice, anterior } = await identificarEmail(b, email);
    const outraReserva = await b.um('select confirmacao_id from google_cadastros where sub_indice = $1', [subIndice]);
    const google = anterior && await googleDoCadastro(b, anterior.id);
    if ((outraReserva && outraReserva.confirmacao_id !== anterior?.id)
      || google?.concluido_em || (google && !google.sub_indice.equals(subIndice))
      || await verificarConta(b, google ? anterior : null)) return null;
    if (anterior && !google && (anterior.stripe_cliente || anterior.checkout_id || anterior.assinante_id
      || (anterior.prova_hash && +new Date(anterior.prova_expira_em) > agora.getTime()))) return null;

    const id = anterior?.id ?? randomUUID();
    const hash = resumir(prova);
    const expira = new Date(agora.getTime() + VALIDADE_DA_PROVA_SEGUNDOS * SEGUNDO);
    // Ao retomar um Checkout anterior, preserva a escolha que originou o preço.
    const preservar = Boolean(anterior?.stripe_cliente || anterior?.checkout_id);
    if (anterior) {
      await b.executar(`update confirmacoes_email_cadastro
          set token_hash = null, token_expira_em = null, prova_hash = $2, prova_expira_em = $3,
              enviada_em = $4, plano = $5, mercado = $6, idioma = $7
        where id = $1`,
      [id, hash, expira, agora, preservar ? anterior.plano : plano,
        preservar ? anterior.mercado : mercado, preservar ? anterior.idioma : idioma]);
    } else {
      await b.executar(`insert into confirmacoes_email_cadastro
        (id, email_indice, email, prova_hash, prova_expira_em, enviada_em, janela_iniciada_em, envios, plano, mercado, idioma)
        values ($1, $2, $3, $4, $5, $6, $6, 1, $7, $8, $9)`,
      [id, indice, email, hash, expira, agora, plano, mercado, idioma]);
    }
    if (!google) await b.executar('insert into google_cadastros (confirmacao_id, sub_indice) values ($1, $2)', [id, subIndice]);
    return { prova, mercado: preservar ? anterior.mercado : mercado };
  });
}

export async function reservarEnvio(db, { email, plano, mercado, idioma, agora, verificarConta }) {
  const token = segredo();
  return transacao(db, async (b) => {
    const { indice, anterior } = await identificarEmail(b, email);
    const tempo = agora.getTime();
    if (anterior && await googleDoCadastro(b, anterior.id)) {
      if (anterior.stripe_cliente || anterior.checkout_id || anterior.assinante_id
        || +new Date(anterior.prova_expira_em) > tempo) return null;
      await b.executar('delete from google_cadastros where confirmacao_id = $1', [anterior.id]);
    }
    const preservarEscolha = anterior?.checkout_id || (anterior?.prova_hash && +new Date(anterior.prova_expira_em) > tempo);
    const mesmaJanela = anterior && tempo - +new Date(anterior.janela_iniciada_em) < DIA;
    if (anterior && (tempo - +new Date(anterior.enviada_em) < PAUSA_ENTRE_ENVIOS
        || (mesmaJanela && anterior.envios >= MAXIMO_DE_ENVIOS))) {
      throw erro(429, 'Limite de envios atingido. Aguarde antes de pedir outro link.');
    }

    const existente = await verificarConta(b, anterior);
    const id = anterior?.id ?? randomUUID();
    const tokenHash = existente ? null : resumir(token);
    const expira = existente ? null : new Date(tempo + VALIDADE_DO_LINK);
    const janela = mesmaJanela ? anterior.janela_iniciada_em : agora;
    const envios = mesmaJanela ? anterior.envios + 1 : 1;
    if (anterior) {
      // Uma solicitação pública não revoga a prova de outro navegador.
      // Preserve a escolha quando o e-mail já foi confirmado.
      await b.executar(`update confirmacoes_email_cadastro
          set token_hash = $2, token_expira_em = $3, enviada_em = $4, janela_iniciada_em = $5,
              envios = $6, plano = $7, mercado = $8, idioma = $9
        where id = $1`,
      [id, tokenHash, expira, agora, janela, envios,
        preservarEscolha ? anterior.plano : plano, preservarEscolha ? anterior.mercado : mercado,
        preservarEscolha ? anterior.idioma : idioma]);
    } else {
      await b.executar(`insert into confirmacoes_email_cadastro
          (id, email_indice, email, token_hash, token_expira_em, enviada_em, janela_iniciada_em, envios, plano, mercado, idioma)
          values ($1, $2, $3, $4, $5, $6, $6, 1, $7, $8, $9)`,
      [id, indice, email, tokenHash, expira, agora, plano, mercado, idioma]);
    }
    return existente ? null : {
      id, token, idioma: preservarEscolha ? anterior.idioma : idioma,
      anterior: anterior?.token_hash ? {
        hash: anterior.token_hash, expira: anterior.token_expira_em,
        plano: anterior.plano, mercado: anterior.mercado, idioma: anterior.idioma,
      } : null,
    };
  });
}

// Uma recusa explícita do transporte preserva o link anterior e o limite
// de envios. Um timeout não é prova de recusa e pode resultar em entrega.
export async function restaurarTokenAnterior(db, { id, token, anterior }) {
  if (!anterior) return;
  await transacao(db, async (b) => {
    await bloquear(b, id);
    const cadastro = await porId(b, id);
    if (cadastro?.token_hash !== resumir(token)) return;
    await b.executar(`update confirmacoes_email_cadastro
        set token_hash = $2, token_expira_em = $3, plano = $4, mercado = $5, idioma = $6
        where id = $1`, [id, anterior.hash, anterior.expira, anterior.plano, anterior.mercado, anterior.idioma]);
  });
}

export async function consumirToken(db, token, agora) {
  if (typeof token !== 'string' || !formatoSegredo.test(token)) return null;
  const tokenHash = resumir(token);
  const prova = segredo();
  return transacao(db, async (b) => {
    const achada = await b.um('select id from confirmacoes_email_cadastro where token_hash = $1', [tokenHash]);
    if (!achada) return null;
    await bloquear(b, achada.id);
    const cadastro = await porId(b, achada.id);
    if (cadastro?.token_hash !== tokenHash || +new Date(cadastro.token_expira_em) <= agora.getTime()
      || await googleDoCadastro(b, achada.id)) return null;
    await b.executar(`update confirmacoes_email_cadastro
        set token_hash = null, token_expira_em = null, prova_hash = $2, prova_expira_em = $3
        where id = $1`,
    [cadastro.id, resumir(prova), new Date(agora.getTime() + VALIDADE_DA_PROVA_SEGUNDOS * SEGUNDO)]);
    return { cadastro, prova };
  });
}

export async function porProva(db, prova, agora, google = false) {
  if (typeof prova !== 'string' || !formatoSegredo.test(prova)) return null;
  return db.um(`select c.*, g.sub_indice from confirmacoes_email_cadastro c
    left join google_cadastros g on g.confirmacao_id = c.id
    where c.prova_hash = $1 and c.prova_expira_em > $2 and (g.sub_indice is not null) = $3
      and g.concluido_em is null`,
  [resumir(prova), agora, google]);
}

export async function comProvaBloqueada(db, prova, agora, executar, google = false) {
  return transacao(db, async (b) => {
    const cadastro = await porProva(b, prova, agora, google);
    if (!cadastro) throw erro(403, 'Confirme seu e-mail antes de continuar para o Checkout.');
    await bloquear(b, cadastro.id);
    const atual = await porProva(b, prova, agora, google);
    if (!atual) throw erro(403, 'Confirme seu e-mail antes de continuar para o Checkout.');
    return executar(b, atual);
  });
}

export async function validarVinculoCheckout(db, { referencia, cliente, checkout, email, livemode }) {
  if (typeof referencia !== 'string' || !referencia.startsWith(prefixoCheckout)) return undefined;
  const id = referencia.slice(prefixoCheckout.length);
  if (!formatoId.test(id)) return null;
  const cadastro = await porId(db, id);
  if (!cadastro?.prova_hash || cadastro.stripe_live !== livemode || cadastro.stripe_cliente !== cliente
      || cadastro.checkout_id !== checkout || cadastro.email !== normalizarEmail(email)) return null;
  return cadastro;
}

export async function vincularAssinante(db, cadastro, assinante) {
  if (!cadastro || cadastro.assinante_id === assinante.assinante_id) return;
  await bloquear(db, cadastro.id);
  await db.executar('update confirmacoes_email_cadastro set assinante_id = $2 where id = $1',
    [cadastro.id, assinante.assinante_id]);
}

export async function expurgarAbandonados(db, agora) {
  const prazo = new Date(agora.getTime() - PRAZO_DE_EXPURGO);
  // O limite mantém o custo da primeira solicitação após uma interrupção previsível.
  await db.executar(`with expirados as materialized (
      select id from _yf_confirmacoes_email_cadastro
        where assinante_id is null and enviada_em < $1
        order by enviada_em limit 100 for update skip locked
    )
    delete from _yf_confirmacoes_email_cadastro c using expirados where c.id = expirados.id`, [prazo]);
}
