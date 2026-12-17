import { createHash, randomBytes } from 'node:crypto';
import { comEscopoNaTransacao, transacao } from '../core/banco.mjs';
import { porTenant, temAcesso } from '../core/assinantes.mjs';
import * as auth from './auth.mjs';
import { registrar } from './auditoria.mjs';
import { bloquearSujeitoCadastro } from './confirmacao-email-cadastro.mjs';

export const SEGUNDOS_DO_ESTADO = 600;
const INICIOS_POR_MODALIDADE = 300;
const INICIOS_POR_TITULAR = 10;
const INICIOS_POR_REDE = 30;
const SEGUNDOS_DO_CODIGO_DESKTOP = 90;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const tokenValido = (valor) => typeof valor === 'string' && valor.length === 43 && TOKEN.test(valor);
const hash = (valor) => createHash('sha256').update(valor).digest('base64url');
const gerar = () => randomBytes(32).toString('base64url');
const provas = (navegador) => ({
  nonce: hash('nonce:' + navegador),
  verificador: hash('pkce:' + navegador),
});
const ERRO_SESSAO = () => Object.assign(new Error('Sessão inválida ou expirada.'), { status: 401 });
const INDICE_SUB = "util.indice_cifrado(to_jsonb($1::text), jsonb_build_array(current_schema(), 'google_vinculos', 'sub'))";

async function criarDesafio(db, {
  assinanteId = null, usuarioId = null, familia = null, senhaVersao = null, desktop = null, origens = null, cadastro = null,
} = {}) {
  const modalidade = desktop ? 'desktop' : assinanteId === null ? 'entrada' : 'perfil';
  await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`google-oauth:${db.schema}:${modalidade}`]);
  const { total, titular, rede } = await db.um(
    `select count(*)::int as total,
            (count(*) filter (where e.assinante_id = $1 and e.usuario_id = $2))::int as titular,
            (count(*) filter (where e.origem_hash = any($4::text[])))::int as rede
       from google_oauth_estados e left join google_oauth_desktop d using (estado_hash)
      where e.expira_em > statement_timestamp() and (e.assinante_id is null) = ($1::bigint is null)
        and (d.estado_hash is not null) = $3`,
    [assinanteId, usuarioId, Boolean(desktop), origens],
  );
  if (total >= INICIOS_POR_MODALIDADE || titular >= INICIOS_POR_TITULAR || rede >= INICIOS_POR_REDE) {
    throw Object.assign(new Error('Muitas tentativas com Google. Aguarde alguns minutos e tente novamente.'), { status: 429 });
  }

  // A reserva conta até o TTL mesmo quando usada ou invalidada. O expurgo
  // limita o trabalho de cada nova autorização e não bloqueia o retorno em andamento.
  await db.executar(`with expirados as materialized (
      select estado_hash from google_oauth_estados
        where expira_em <= statement_timestamp()
        order by expira_em limit 100 for update skip locked
    )
    delete from google_oauth_estados e using expirados
      where e.estado_hash = expirados.estado_hash`);
  const estado = gerar();
  const navegador = gerar();
  await db.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em, assinante_id, usuario_id, familia, senha_versao,
         origem_hash, cadastro_plano, cadastro_mercado, cadastro_idioma)
     values ($1, $2, statement_timestamp() + $3 * interval '1 second', $4, $5, $6, $7, $8, $9, $10, $11)`,
    [hash(estado), hash(navegador), SEGUNDOS_DO_ESTADO, assinanteId, usuarioId, familia, senhaVersao, origens?.[0] ?? null,
      cadastro?.plano ?? null, cadastro?.mercado ?? null, cadastro?.idioma ?? null],
  );
  if (desktop) {
    await db.executar(
      `insert into google_oauth_desktop (estado_hash, porta, retorno, desafio) values ($1, $2, $3, $4)`,
      [hash(estado), desktop.porta, desktop.retorno, desktop.desafio],
    );
  }
  return { estado, navegador, ...provas(navegador), cadastro };
}

export function iniciar(registro, origens = null) {
  return transacao(registro, (db) => criarDesafio(db, { origens }));
}

export function iniciarCadastro(registro, cadastro, origens = null) {
  return transacao(registro, (db) => criarDesafio(db, { cadastro, origens }));
}

export function iniciarDesktop(registro, { porta, retorno, desafio } = {}, origens = null) {
  if (typeof porta !== 'string' || !/^[1-9][0-9]{3,4}$/.test(porta) || Number(porta) < 1024 || Number(porta) > 65535
      || String(Number(porta)) !== porta || !tokenValido(retorno) || !tokenValido(desafio)) {
    throw Object.assign(new Error('Solicitação inválida do yFinnance Desktop.'), { status: 400 });
  }
  return transacao(registro, (db) => criarDesafio(db, { desktop: { porta: Number(porta), retorno, desafio }, origens }));
}

export async function consumir(registro, estado, { navegador, navegadorDesktop } = {}) {
  const navegadorHash = tokenValido(navegador) ? hash(navegador) : null;
  const desktopHash = tokenValido(navegadorDesktop) ? hash(navegadorDesktop) : null;
  if (!tokenValido(estado) || (!navegadorHash && !desktopHash)) return null;
  const vinculo = await registro.um(
    `with consumido as (
       update google_oauth_estados e set consumido_em = clock_timestamp()
        where e.estado_hash = $1 and e.expira_em > clock_timestamp()
          and e.navegador_hash = case when exists (
            select 1 from google_oauth_desktop d where d.estado_hash = e.estado_hash
          ) then $3 else $2 end
          and consumido_em is null and invalidado_em is null
        returning estado_hash, assinante_id, usuario_id, familia, senha_versao,
                  cadastro_plano, cadastro_mercado, cadastro_idioma
     )
     select e.*, d.porta as desktop_porta, d.retorno as desktop_retorno
       from consumido e left join google_oauth_desktop d using (estado_hash)`,
    [hash(estado), navegadorHash, desktopHash],
  );
  return vinculo && { ...vinculo, ...provas(vinculo.desktop_porta ? navegadorDesktop : navegador) };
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
    return executar(b, noTenant, conta);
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
    const indice = await bloquearSujeitoCadastro(b, sub);
    const reserva = await b.um(
      `select 1 from google_cadastros g join confirmacoes_email_cadastro c
          on c.id = g.confirmacao_id
        where g.sub_indice = $1 and g.concluido_em is null
          and (c.stripe_cliente is not null or c.prova_expira_em > statement_timestamp())`, [indice],
    );
    if (reserva) throw Object.assign(new Error('Há um cadastro em andamento com esta conta Google.'), { status: 409 });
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

export function concluirCadastro(registro, resolvido, assinanteId, { comprovar, nome, metadados }) {
  return comConta(registro, resolvido, assinanteId, (b, noTenant, conta) => comprovar(b, conta, async (db, cadastro) => {
    const falha = () => Object.assign(new Error('Não foi possível concluir o cadastro com Google.'), { status: 409 });
    if (!cadastro.sub_indice) throw falha();
    const usuario = await noTenant(async (tenantDb) => {
      // O fluxo por senha usa a mesma trava para materializar o primeiro titular.
      await tenantDb.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', ['cadastro-dono']);
      if (await auth.porEmail(tenantDb, cadastro.email)) throw falha();
      return auth.registrar_(tenantDb, { email: cadastro.email, senha: gerar(), nome });
    });
    const vinculo = await db.um(
      `insert into google_vinculos (assinante_id, usuario_id, sub_indice)
        values ($1, $2, $3) on conflict do nothing returning usuario_id`,
      [assinanteId, usuario.usuario_id, cadastro.sub_indice],
    );
    if (!vinculo) throw falha();
    const concluiu = await db.um(
      `update google_cadastros set concluido_em = statement_timestamp()
        where confirmacao_id = $1 and concluido_em is null returning confirmacao_id`, [cadastro.id],
    );
    if (!concluiu) throw falha();
    return noTenant((tenantDb) => abrirSessaoGoogle(tenantDb, usuario.usuario_id, resolvido.tenant, metadados));
  }));
}

export function desvincular(registro, resolvido, assinanteId, prova) {
  return comConta(registro, resolvido, assinanteId, async (b, noTenant) => {
    await b.executar(
      `update google_oauth_estados e set invalidado_em = statement_timestamp()
        where e.invalidado_em is null and e.expira_em > statement_timestamp()
          and ((e.assinante_id = $1 and e.usuario_id = $2) or exists (
            select 1 from google_oauth_desktop d
             where d.estado_hash = e.estado_hash and d.assinante_id = $1 and d.usuario_id = $2
               and d.resgatado_em is null
          ))`,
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
    return noTenant((db) => abrirSessaoGoogle(db, vinculo.usuario_id, resolvido.tenant, metadados));
  });
}

async function abrirSessaoGoogle(db, usuarioId, tenant, metadados) {
  const usuario = await auth.usuarioGoogleAtivo(db, usuarioId);
  await auth.registrarAcessoBemSucedido(db, usuario.usuario_id);
  return auth.abrirSessao(db, usuario, { ...metadados, tenant });
}

export function emitirCodigoDesktop(registro, resolvido, vinculo, sub, estadoHash) {
  return comConta(registro, resolvido, vinculo.assinante_id, async (b, noTenant) => {
    await noTenant((db) => auth.usuarioGoogleAtivo(db, vinculo.usuario_id));
    const codigo = gerar();
    const emitido = await b.um(
      `update google_oauth_desktop d
          set codigo_hash = $2, assinante_id = v.assinante_id, usuario_id = v.usuario_id, sub_indice = v.sub_indice,
              codigo_expira_em = least(e.expira_em, clock_timestamp() + $6 * interval '1 second')
         from google_oauth_estados e, google_vinculos v
        where d.estado_hash = $5 and d.estado_hash = e.estado_hash and d.codigo_hash is null
          and e.consumido_em is not null and e.invalidado_em is null and e.expira_em > clock_timestamp()
          and v.assinante_id = $3 and v.usuario_id = $4 and v.sub_indice = ${INDICE_SUB}
        returning d.estado_hash`,
      [sub, hash(codigo), vinculo.assinante_id, vinculo.usuario_id, estadoHash, SEGUNDOS_DO_CODIGO_DESKTOP],
    );
    if (!emitido) throw ERRO_SESSAO();
    return codigo;
  });
}

export function conferirCodigoDesktop(registro, codigo, verificador) {
  if (!tokenValido(codigo) || !tokenValido(verificador)) {
    throw ERRO_SESSAO();
  }
  return registro.um(
    `select a.tenant, d.assinante_id
       from google_oauth_desktop d join google_oauth_estados e using (estado_hash) join assinantes a on a.assinante_id = d.assinante_id
      where d.codigo_hash = $1 and d.desafio = $2 and d.resgatado_em is null
        and d.codigo_expira_em > clock_timestamp() and e.invalidado_em is null`,
    [hash(codigo), hash(verificador)],
  );
}

export function resgatarSessaoDesktop(registro, resolvido, assinanteId, codigo, verificador, metadados) {
  return comConta(registro, resolvido, assinanteId, async (b, noTenant) => {
    const emitido = await b.um(
      `update google_oauth_desktop d set resgatado_em = clock_timestamp()
         from google_oauth_estados e, google_vinculos v
        where d.codigo_hash = $1 and d.desafio = $2 and d.assinante_id = $3
          and d.resgatado_em is null and d.codigo_expira_em > clock_timestamp()
          and d.estado_hash = e.estado_hash and e.invalidado_em is null
          and v.assinante_id = d.assinante_id and v.usuario_id = d.usuario_id and v.sub_indice = d.sub_indice
        returning d.usuario_id`,
      [hash(codigo), hash(verificador), assinanteId],
    );
    if (!emitido) throw ERRO_SESSAO();
    return noTenant((db) => abrirSessaoGoogle(db, emitido.usuario_id, resolvido.tenant, metadados));
  });
}
