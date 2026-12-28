import { timingSafeEqual } from 'node:crypto';
import { abrir, comEscopoNaTransacao, transacao } from '../core/banco.mjs';
import { DIR_MIGRATIONS_REGISTRO, DIR_MIGRATIONS_TENANT, listarArquivos } from '../core/migracoes.mjs';

const destinos = new Map([
  ['homologacao', { origem: 'https://yfinnance-hml.ytech.app.br', major: 18 }],
  ['producao', { origem: 'https://yfinnance.ytech.app.br', major: 17 }],
]);

async function conferirHistorico(banco, arquivos) {
  const linhas = await banco.todos('select nome, numero, checksum from _migrations order by numero');
  return arquivos.length > 0 && linhas.length === arquivos.length && linhas.every((linha, i) =>
    linha.nome === arquivos[i].nome && linha.numero === arquivos[i].numero && linha.checksum === arquivos[i].checksum);
}

// O pool é o da aplicação. Só catálogo e histórico de migrações, com escopo
// local por schema e uma única fotografia do banco durante toda a verificação.
export async function conferirBanco(major, pool = null) {
  const registro = listarArquivos(DIR_MIGRATIONS_REGISTRO);
  const tenant = listarArquivos(DIR_MIGRATIONS_TENANT);
  return transacao(abrir('registro', { pool }), async (banco) => {
    await banco.exec("set local lock_timeout = '2s'; set local statement_timeout = '5s'");
    const estado = await banco.um(`
      select current_user = 'yf_runtime' and current_user = session_user
        and not rolbypassrls and not rolsuper and not rolcreaterole
        and current_setting('transaction_read_only') = 'on'
        and current_setting('server_version_num')::int / 10000 = $1
        and (select count(*) from pg_stat_activity) < current_setting('max_connections')::int - 1
        and (select bool_and(c.relrowsecurity and c.relforcerowsecurity)
               from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where c.relkind in ('r', 'p') and (n.nspname = 'registro' or left(n.nspname, 7) = 'tenant_'))
        and to_regclass('registro.google_cadastros') is not null
        and (select count(*) from pg_attribute
              where attrelid = 'registro.google_oauth_estados'::regclass
                and attname in ('cadastro_plano','cadastro_mercado','cadastro_idioma')
                and not attisdropped and not attnotnull) = 3 as ok
      from pg_roles where rolname = current_user`, [major]);
    if (!estado?.ok || !await conferirHistorico(banco, registro)) return false;
    const schemas = await banco.todos("select nspname from pg_namespace where left(nspname, 7) = 'tenant_'");
    for (const { nspname } of schemas) {
      const destino = abrir(nspname, { pool });
      if (!await comEscopoNaTransacao(banco, destino, db => conferirHistorico(db, tenant))) return false;
    }
    return schemas.length > 0;
  }, { repetivel: true, somenteLeitura: true });
}

export async function checarEntrega(request, env = process.env, conferir = conferirBanco) {
  const destino = destinos.get(env.YF_AMBIENTE);
  const esperado = env.YF_VERIFICACAO_ENTREGA;
  const recebido = request.headers.get('x-yf-entrega');
  const url = new URL(request.url);
  const formato = /^[a-f0-9]{64}$/;
  const resposta = status => Response.json({ ok: status === 200 }, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
  if (env.CONTEXT !== 'production' || url.origin !== destino?.origem ||
      url.pathname !== '/api/interno/entrega' || url.search ||
      request.method !== 'POST' || !formato.test(esperado) || !formato.test(recebido) ||
      !timingSafeEqual(Buffer.from(esperado), Buffer.from(recebido))) return resposta(404);
  try {
    return resposta(await conferir(destino.major) === true ? 200 : 503);
  } catch {
    return resposta(503);
  }
}
