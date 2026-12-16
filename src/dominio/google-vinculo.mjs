import { createHash, randomBytes } from 'node:crypto';
import { comEscopoNaTransacao, transacao } from '../core/banco.mjs';
import { porTenant, temAcesso } from '../core/assinantes.mjs';
import * as auth from './auth.mjs';
import { registrar } from './auditoria.mjs';

export const SEGUNDOS_DO_ESTADO = 600;
const INICIOS_POR_MODALIDADE = 300;
const INICIOS_POR_TITULAR = 10;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hash = (valor) => createHash('sha256').update(valor).digest('base64url');
const gerar = () => randomBytes(32).toString('base64url');
const provas = (navegador) => ({
  nonce: hash('nonce:' + navegador),
  verificador: hash('pkce:' + navegador),
});
const ERRO_SESSAO = () => Object.assign(new Error('Sessão inválida ou expirada.'), { status: 401 });
const INDICE_SUB = "util.indice_cifrado(to_jsonb($1::text), jsonb_build_array(current_schema(), 'google_vinculos', 'sub'))";

async function criarDesafio(db, { assinanteId = null, usuarioId = null, familia = null, senhaVersao = null } = {}) {
  const modalidade = assinanteId === null ? 'entrada' : 'perfil';
  await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`google-oauth:${db.schema}:${modalidade}`]);
  const { total, titular } = await db.um(
    `select count(*)::int as total, (count(*) filter (where assinante_id = $1 and usuario_id = $2))::int as titular
       from google_oauth_estados
      where expira_em > statement_timestamp() and (assinante_id is null) = ($1::bigint is null)`,
    [assinanteId, usuarioId],
  );
  if (total >= INICIOS_POR_MODALIDADE || titular >= INICIOS_POR_TITULAR) {
    throw Object.assign(new Error('Muitas tentativas com Google. Aguarde alguns minutos e tente novamente.'), { status: 429 });
  }

  // A reserva conta até o TTL mesmo quando usada ou invalidada. O expurgo
  // limita o trabalho de cada nova autorização e não bloqueia o retorno em andamento.
  await db.executar(`delete from google_oauth_estados
    where estado_hash in (
      select estado_hash from google_oauth_estados
        where expira_em <= statement_timestamp()
        order by expira_em limit 100 for update skip locked
    )`);
  const estado = gerar();
  const navegador = gerar();
  await db.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em, assinante_id, usuario_id, familia, senha_versao)
     values ($1, $2, statement_timestamp() + $3 * interval '1 second', $4, $5, $6, $7)`,
    [hash(estado), hash(navegador), SEGUNDOS_DO_ESTADO, assinanteId, usuarioId, familia, senhaVersao],
  );
  return { estado, navegador, ...provas(navegador) };
}

export function iniciar(registro) {
  return transacao(registro, (db) => criarDesafio(db));
}

export async function consumir(registro, estado, navegador) {
  if (typeof estado !== 'string' || typeof navegador !== 'string' || !TOKEN.test(estado) || !TOKEN.test(navegador)) return null;
  const vinculo = await registro.um(
    `update google_oauth_estados set consumido_em = clock_timestamp()
      where estado_hash = $1 and navegador_hash = $2 and expira_em > clock_timestamp()
        and consumido_em is null and invalidado_em is null
      returning estado_hash, assinante_id, usuario_id, familia, senha_versao`,
    [hash(estado), hash(navegador)],
  );
  return vinculo && { ...vinculo, ...provas(navegador) };
}

export async function confirmarSenha(db, sessao, senha) {
  if (typeof senha !== 'string' || !senha.length) {
    throw Object.assign(new Error('Informe a senha atual.'), { status: 400 });
  }
  const atual = await auth.porId(db, sessao.sub);
  if (!atual) throw ERRO_SESSAO();
  const usuario = await auth.autenticar(db, { email: atual.email, senha, registrarAcesso: false });
  if (String(usuario.usuario_id) !== String(sessao.sub)) throw ERRO_SESSAO();
  return { usuarioId: usuario.usuario_id, familia: sessao.fam, senhaVersao: hash(usuario.senha_sal) };
}

export async function vinculado(registro, assinanteId, usuarioId) {
  return Boolean(await registro.um(
    'select 1 from google_vinculos where assinante_id = $1 and usuario_id = $2', [assinanteId, usuarioId],
  ));
}

export function contaDoVinculo(registro, sub) {
  return registro.um(
    `select a.tenant, v.assinante_id, v.usuario_id
       from google_vinculos v join assinantes a using (assinante_id)
      where v.sub_indice = ${INDICE_SUB}`, [sub],
  );
}

export function contaDoEstado(registro, id) {
  return registro.um('select tenant from assinantes where assinante_id = $1', [id]);
}

// A exclusão, a suspensão e alterações de acesso do registro passam pela mesma
// linha de assinante. O tenant já foi resolvido antes de reservar a conexão.
async function comConta(registro, resolvido, assinanteId, executar) {
  return transacao(registro, async (b) => {
    const linha = await b.um('select assinante_id from _yf_assinantes where assinante_id = $1 for update', [assinanteId]);
    const conta = linha && await porTenant(b, resolvido.tenant);
    if (!conta || String(conta.assinante_id) !== String(assinanteId) || !temAcesso(conta)) {
      throw Object.assign(new Error('Conta indisponível.'), { status: 403 });
    }
    const noTenant = (fn) => comEscopoNaTransacao(b, resolvido.preparado.db, fn);
    return executar(b, noTenant);
  });
}

export function iniciarVinculo(registro, resolvido, assinanteId, prova) {
  return comConta(registro, resolvido, assinanteId, async (db) => {
    if (await vinculado(db, assinanteId, prova.usuarioId)) {
      throw Object.assign(new Error('Já existe uma conta Google vinculada.'), { status: 409 });
    }
    return criarDesafio(db, { ...prova, assinanteId });
  });
}

async function confirmarSessao(db, { usuarioId, familia, senhaVersao }) {
  const usuario = await auth.usuarioGoogleAtivo(db, usuarioId);
  if (hash(usuario.senha_sal) !== senhaVersao || !await auth.bloquearSessaoAtiva(db, { sub: usuarioId, fam: familia })) {
    throw ERRO_SESSAO();
  }
}

export function vincular(registro, resolvido, estado, sub) {
  const { assinante_id: assinanteId, usuario_id: usuarioId, familia, senha_versao: senhaVersao } = estado;
  return comConta(registro, resolvido, assinanteId, async (b, noTenant) => {
    // O provedor é consultado fora da transação. Confere a reserva de novo
    // sob a mesma trava que a desvinculação usa para invalidar os desafios.
    const valido = await b.um(
      `select 1 from google_oauth_estados
        where estado_hash = $1 and assinante_id = $2 and usuario_id = $3 and expira_em > clock_timestamp()
          and consumido_em is not null and invalidado_em is null`,
      [estado.estado_hash, assinanteId, usuarioId],
    );
    if (!valido) throw ERRO_SESSAO();
    const inserido = await b.um(
      `insert into google_vinculos (assinante_id, usuario_id, sub_indice)
        values ($2, $3, ${INDICE_SUB}) on conflict do nothing returning usuario_id`,
      [sub, assinanteId, usuarioId],
    );
    if (!inserido) throw Object.assign(new Error('Esta conta Google já está vinculada.'), { status: 409 });
    await noTenant(async (db) => {
      await confirmarSessao(db, { usuarioId, familia, senhaVersao });
      await registrar(db, { entidade: 'usuario', entidadeId: usuarioId, acao: 'atualizar', contexto: 'Conta Google vinculada' });
    });
  });
}

export function desvincular(registro, resolvido, assinanteId, prova) {
  return comConta(registro, resolvido, assinanteId, async (b, noTenant) => {
    await b.executar(
      `update google_oauth_estados set invalidado_em = statement_timestamp()
        where assinante_id = $1 and usuario_id = $2 and invalidado_em is null and expira_em > statement_timestamp()`,
      [assinanteId, prova.usuarioId],
    );
    const removido = await b.um(
      'delete from google_vinculos where assinante_id = $1 and usuario_id = $2 returning usuario_id',
      [assinanteId, prova.usuarioId],
    );
    await noTenant(async (db) => {
      await confirmarSessao(db, prova);
      if (removido) await registrar(db, {
        entidade: 'usuario', entidadeId: prova.usuarioId, acao: 'atualizar', contexto: 'Conta Google desvinculada',
      });
    });
  });
}

export function abrirSessao(registro, resolvido, vinculo, sub, metadados) {
  return comConta(registro, resolvido, vinculo.assinante_id, async (b, noTenant) => {
    const atual = await contaDoVinculo(b, sub);
    if (!atual || String(atual.assinante_id) !== String(vinculo.assinante_id)
      || String(atual.usuario_id) !== String(vinculo.usuario_id)) throw ERRO_SESSAO();
    return noTenant(async (db) => {
      const usuario = await auth.usuarioGoogleAtivo(db, vinculo.usuario_id);
      await auth.registrarAcessoBemSucedido(db, usuario.usuario_id);
      return auth.abrirSessao(db, usuario, { ...metadados, tenant: resolvido.tenant });
    });
  });
}
