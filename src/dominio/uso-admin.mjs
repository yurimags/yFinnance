import { abrir, fechar, schemaDoTenant, transacao } from '../core/banco.mjs';
import * as log from '../core/log.mjs';
import { ErroDeAdmin } from './admin.mjs';
import { chatDoBotAtual, habilitado } from './telegram-vinculo.mjs';

const DIAS_DE_HISTORICO = 30;
const TAMANHO_DA_PAGINA = 10;
const inicioDaJanela = (agora) => new Date(new Date(agora).getTime() - DIAS_DE_HISTORICO * 86_400_000);

/** Só é chamado após gravar uma nova sessão de titular. A métrica é auxiliar à autenticação. */
export async function registrarLogin(registro, assinante) {
  if (!registro || !assinante) return;
  try {
    await registro.executar('insert into uso_logins (assinante_id) values ($1)', [assinante.assinante_id]);
  } catch {
    log.aviso('uso', 'não foi possível registrar um login de titular');
  }
}

export async function resumo(registro, agora = new Date()) {
  const inicio = inicioDaJanela(agora);
  const ranking = await registro.todos(
    `with mais_ativos as (
       select assinante_id, count(*)::int as logins, max(ocorrido_em) as ultimo_login_em
         from uso_logins
        where ocorrido_em between $1 and $2
        group by assinante_id
        order by logins desc, ultimo_login_em desc, assinante_id
        limit 10
     )
     select a.tenant, m.logins, m.ultimo_login_em
       from mais_ativos m join assinantes a using (assinante_id)
      order by m.logins desc, m.ultimo_login_em desc, m.assinante_id`,
    [inicio, agora],
  );
  const recentes = await registro.todos(
    `select a.tenant, l.ocorrido_em
       from uso_logins l join assinantes a using (assinante_id)
      where l.ocorrido_em between $1 and $2
      order by l.ocorrido_em desc, l.login_id desc
      limit 10`,
    [inicio, agora],
  );
  return { dias: DIAS_DE_HISTORICO, ranking, recentes };
}

function cursorDeContas(depois = '0') {
  if (!/^\d{1,19}$/.test(depois) || BigInt(depois) > 9223372036854775807n) {
    throw new ErroDeAdmin('cursor de contas inválido');
  }
  return depois;
}

async function lerLivro(tenant, ultimoLogin, titularDoTelegram) {
  let livro;
  try {
    livro = abrir(schemaDoTenant(tenant));
    return await transacao(livro, (db) => db.um(
      `select (select count(*)::int from transacoes) as lancamentos,
              case when $1 then (select max(ultimo_acesso_em) from usuarios) end as ultimo_acesso_legado_em,
              exists (select 1 from usuarios where usuario_id = $2 and ativo = 1) as titular_ativo`,
      [ultimoLogin === null, titularDoTelegram],
    ), { somenteLeitura: true });
  } catch {
    return null;
  } finally {
    if (livro) await fechar(livro);
  }
}

export async function contas(ctx, registro, depois) {
  const linhas = await registro.todos(
    `select a.assinante_id, a.tenant, v.chat_hash, v.usuario_id,
            exists (select 1 from pg_catalog.pg_namespace n
                     where n.nspname = util.schema_do_tenant(a.tenant)) as livro_existe,
            (select l.ocorrido_em from uso_logins l where l.assinante_id = a.assinante_id
              order by l.ocorrido_em desc, l.login_id desc limit 1) as ultimo_login_em
       from assinantes a
       left join telegram_vinculos v using (assinante_id)
      where a.assinante_id > $1
      order by a.assinante_id limit $2`,
    [cursorDeContas(depois), TAMANHO_DA_PAGINA + 1],
  );
  const pagina = linhas.slice(0, TAMANHO_DA_PAGINA);
  const telegramDisponivel = habilitado(ctx);
  const itens = [];
  // Cada consulta usa o escopo de um único assinante e solta a conexão antes da próxima.
  for (const { tenant, ultimo_login_em, chat_hash, usuario_id, livro_existe } of pagina) {
    const vinculo = telegramDisponivel && chatDoBotAtual(chat_hash);
    const livro = livro_existe ? await lerLivro(tenant, ultimo_login_em, vinculo ? usuario_id : null) : null;
    itens.push({
      tenant,
      ultimo_login_em,
      lancamentos: livro?.lancamentos ?? null,
      ultimo_acesso_legado_em: livro?.ultimo_acesso_legado_em ?? null,
      telegram_vinculado: telegramDisponivel ? vinculo && (livro?.titular_ativo ?? null) : null,
    });
  }
  return {
    itens,
    proximo_cursor: linhas.length > TAMANHO_DA_PAGINA ? String(pagina.at(-1).assinante_id) : null,
  };
}

/** Mantém o último login conhecido de cada conta além da janela do painel. */
export async function expurgarLoginsAntigos(registro, agora) {
  const { linhas } = await registro.executar(
    `delete from uso_logins l
      where l.ocorrido_em < $1
        and exists (
          select 1 from uso_logins posterior
           where posterior.assinante_id = l.assinante_id
             and (posterior.ocorrido_em, posterior.login_id) > (l.ocorrido_em, l.login_id)
        )`,
    [inicioDaJanela(agora)],
  );
  return linhas;
}
