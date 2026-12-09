import { createHash } from 'node:crypto';
import { transacao } from '../core/banco.mjs';

const DURACAO_CONTEXTO_MS = 30 * 60_000;

function chaveDoVinculo({ canal, chaveChat, geracao }) {
  return createHash('sha256').update(JSON.stringify([canal, chaveChat, geracao])).digest('hex');
}

async function consultar(db, chave) {
  const linha = await db.um('select estado from chat_financeiro_contextos where vinculo = $1', [chave]);
  return linha?.estado ?? null;
}

export async function estadoDoChat(db, vinculo) {
  return consultar(db, chaveDoVinculo(vinculo));
}

export async function consentimentoDoChat(db, vinculo, ordemEsperada = null) {
  const estado = await estadoDoChat(db, vinculo);
  return Boolean(estado?.consentiu && (ordemEsperada === null || estado.ordemConsentimento === ordemEsperada));
}

export async function assistenteDoChatAtivo(db, vinculo) {
  const estado = await estadoDoChat(db, { ...vinculo, canal: vinculo.canal + '-assistente' });
  return estado?.ativo !== false;
}

async function alterar(db, vinculo, mudar) {
  const chave = chaveDoVinculo(vinculo);
  return transacao(db, async b => {
    await b.um(
      "select pg_advisory_xact_lock(hashtextextended(current_schema() || ':chat-financeiro:' || $1, 0))",
      [chave],
    );
    const anterior = await consultar(b, chave);
    const atual = mudar(anterior);
    if (!atual) return false;
    if (anterior) {
      await b.executar('update chat_financeiro_contextos set estado = $2 where vinculo = $1', [chave, atual]);
    } else {
      await b.executar('insert into chat_financeiro_contextos (vinculo, estado) values ($1, $2)', [chave, atual]);
    }
    return true;
  });
}

export function mudarEstadoDoAssistenteDoChat(db, vinculo, ativo) {
  return alterar(db, { ...vinculo, canal: vinculo.canal + '-assistente' }, anterior =>
    (anterior?.ativo !== false) === ativo ? null : { ativo });
}

export async function mudarConsentimentoDoChat(db, vinculo, consentiu) {
  const { ordem } = vinculo;
  if (!Number.isSafeInteger(ordem) || ordem < 1 || typeof consentiu !== 'boolean') return false;
  return alterar(db, vinculo, anterior => {
    if (anterior?.ordemConsentimento >= ordem) return null;
    return { consentiu, ordemConsentimento: ordem };
  });
}

export function consultaEmContexto(estado, ordem, agora = Date.now()) {
  return estado?.respondida && estado.ordemConsulta < ordem && estado.expiraEm > agora ? estado.consulta : null;
}

export async function guardarContexto(db, vinculo, ordemConsentimento, consulta, abertura = '') {
  return alterar(db, vinculo, anterior => {
    if (!anterior?.consentiu || anterior.ordemConsentimento !== ordemConsentimento
      || anterior.ordemConsulta >= vinculo.ordem) return null;
    return {
      ...anterior, consulta, abertura, ordemConsulta: vinculo.ordem,
      expiraEm: Date.now() + DURACAO_CONTEXTO_MS, respondida: false,
    };
  });
}

export async function marcarRespostaDoChat(db, vinculo, ordemConsentimento) {
  return alterar(db, vinculo, anterior => {
    if (!anterior?.consentiu || anterior.ordemConsentimento !== ordemConsentimento
      || anterior.ordemConsulta !== vinculo.ordem || anterior.respondida) return null;
    return { ...anterior, respondida: true, expiraEm: Date.now() + DURACAO_CONTEXTO_MS };
  });
}
