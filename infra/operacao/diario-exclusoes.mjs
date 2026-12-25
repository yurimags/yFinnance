import { abrirBackup, cifrarBackup } from '../../src/core/chaves-dados.mjs';

// O cursor e as identidades fazem parte do mesmo dump que registro.
// Não filtre por timestamp: uma exclusão iniciada antes do snapshot pode
// confirmar depois dele. A leitura da origem precisa de um snapshot único.
export const SQL_DIARIO = `
select e.ambiente, e.origem::text,
  to_char(e.inicio at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as inicio,
  to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as corte,
  e.cursor_atual::text as cursor,
  coalesce((select jsonb_agg(jsonb_build_object('posicao',x.posicao::text,
    'identidade',x.identidade::text,'instante',to_char(x.registrado_em at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by x.posicao)
    from registro.diario_exclusoes x),'[]'::jsonb) as eventos
from registro.diario_estado e
where current_setting('transaction_read_only')='on'
  and (select rolsuper or rolbypassrls from pg_roles where rolname=current_user)
  and (select count(*)=2 from pg_trigger
       where tgrelid='registro._yf_assinantes'::regclass
         and tgfoid='registro.diario_capturar()'::regprocedure
         and tgname in ('diario_ciclo','diario_sem_truncate') and tgenabled='A')
  and not exists (select from registro._yf_assinantes a full join registro.diario_identidades i
     using (assinante_id) where a.assinante_id is null or i.assinante_id is null)
  and not exists (select from registro.diario_identidades join registro.diario_exclusoes using (identidade))
`;

const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const utc = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v)
  && Number.isFinite(Date.parse(v));
function exigir(ok) {
  if (!ok) throw new Error('Diário ausente, incompatível ou incompleto. Mantenha o destino isolado.');
}
function exatas(obj, campos) {
  exigir(obj && typeof obj === 'object' && Object.keys(obj).sort().join(',') === campos);
}
function validar(d, ambiente) {
  exigir(['prd','hml'].includes(ambiente));
  exatas(d, 'ambiente,corte,cursor,eventos,inicio,origem');
  exigir(d.ambiente === ambiente && uuid(d.origem) && utc(d.inicio) && utc(d.corte) && d.inicio <= d.corte);
  exigir(Array.isArray(d.eventos) && d.cursor === String(d.eventos.length));
  const ids = new Set();
  for (const [i, e] of d.eventos.entries()) {
    exatas(e, 'identidade,instante,posicao');
    exigir(e.posicao === String(i + 1) && uuid(e.identidade) && !ids.has(e.identidade));
    exigir(utc(e.instante) && e.instante >= d.inicio && e.instante <= d.corte);
    ids.add(e.identidade);
  }
  return d;
}
function extensao(anterior, atual) {
  exigir(anterior.origem === atual.origem && anterior.inicio === atual.inicio
    && anterior.corte <= atual.corte && anterior.eventos.length <= atual.eventos.length);
  for (const [i, e] of anterior.eventos.entries()) {
    exigir(e.identidade === atual.eventos[i].identidade && e.instante === atual.eventos[i].instante);
  }
}

export async function lerDiario(cliente, ambiente) {
  // Usar cliente em transação READ ONLY com destino conferido pelo operador.
  const { rows } = await cliente.query(SQL_DIARIO);
  exigir(rows.length === 1);
  return validar(rows[0], ambiente);
}

function material(chave) {
  exigir(Buffer.isBuffer(chave) && chave.length === 32);
  return { atual: '1', chaves: { 1: chave.toString('hex') } };
}
export function abrirDiario(cifrado, chave, ambiente) {
  try {
    exigir(typeof cifrado === 'string' && JSON.parse(cifrado).formato === 'yf-backup-1');
    return validar(JSON.parse(abrirBackup(cifrado, 'yf-diario-1-' + ambiente, material(chave))), ambiente);
  } catch { exigir(false); }
}
export function selarDiario(d, chave, ambiente, anterior = null) {
  validar(d, ambiente);
  if (anterior !== null) extensao(abrirDiario(anterior, chave, ambiente), d);
  return cifrarBackup(JSON.stringify(d), 'yf-diario-1-' + ambiente, material(chave));
}

// O marco final deve vir de uma leitura independente, com as exclusões
// suspensas para o corte. Se isso for impossível, não libere a restauração.
export function planoDeExclusoes({ restaurado, cifrado, chave, ambiente, marcoFinal }) {
  const salvo = abrirDiario(cifrado, chave, ambiente);
  validar(restaurado, ambiente);
  exatas(marcoFinal, 'corte,cursor,origem');
  exigir(marcoFinal.origem === salvo.origem && marcoFinal.cursor === salvo.cursor
    && marcoFinal.corte === salvo.corte);
  // O instante de leitura do banco restaurado é posterior ao do snapshot.
  // A posição no diário, e não esse instante, fixa as exclusões já aplicadas.
  extensao({ ...restaurado, corte: restaurado.inicio }, salvo);
  return salvo.eventos.slice(restaurado.eventos.length).map(e => e.identidade);
}

// O destino é um adaptador do operador, vinculado ao banco isolado.
// Resolver pelo UUID da geração da assinatura evita excluir uma nova conta
// que tenha reaproveitado o slug. Não executar SQL destrutivo por conta própria.
export async function reconciliarExclusoes(parametros, destino) {
  const identidades = planoDeExclusoes(parametros);
  exigir(destino?.isolado === true && destino.origem === parametros.restaurado.origem);
  let reaplicadas = 0;
  for (const id of identidades) {
    if (await destino.presente(id)) {
      await destino.excluirPorIdentidade(id);
      reaplicadas++;
    }
    exigir(await destino.ausenciaConfirmada(id) === true);
  }
  return { conferidas: identidades.length, reaplicadas };
}
