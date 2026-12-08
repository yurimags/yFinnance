import { abrir, fechar, schemaDoTenant, transacao } from '../core/banco.mjs';
import * as log from '../core/log.mjs';
import { ErroDeAdmin } from './admin.mjs';
import { chatDoBotAtual, habilitado, prefixoVinculoDoAmbiente } from './telegram-vinculo.mjs';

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

const LIMITE_CSV = 5000;

function filtrosDoPainel(corpo) {
  const {
    dias = 30, busca = '', atividade = 'todas', telegram = 'todos',
    ordem = 'atividade', modo = 'painel', depois = '0',
  } = corpo ?? {};
  if (![7, 14, 30].includes(dias)) throw new ErroDeAdmin('Selecione 7, 14 ou 30 dias.');
  if (typeof busca !== 'string' || busca.length > 254 || busca.includes('\0')) {
    throw new ErroDeAdmin('Digite um e-mail ou parte dele.');
  }
  if (!['todas', 'com_login', 'sem_login'].includes(atividade)
      || !['todos', 'vinculado', 'sem_vinculo', 'indisponivel'].includes(telegram)
      || !['atividade', 'recente', 'email'].includes(ordem)
      || !['painel', 'pagina', 'csv'].includes(modo)) {
    throw new ErroDeAdmin('Confira os filtros do relatório.');
  }
  if (typeof depois !== 'string') throw new ErroDeAdmin('Página inválida.');
  return { dias, busca: busca.trim().toLowerCase(), atividade, telegram, ordem, modo, depois: cursorDeContas(depois) };
}

// A migração marca a disponibilidade da coleta. O expurgo limita o histórico
// agregado aos últimos 30 dias. Um último login antigo pode continuar na ficha.
// O vínculo do filtro é o registro confirmado para o bot atual, não um teste
// de alcance do chat. Nenhum dado dos livros entra nesta seleção.
const RECORTE = `
  with coleta as (
    select aplicada_em::timestamptz as iniciada_em from _migrations where numero = 13
  ), relogio as (
    select $2::timestamptz as agora, ($2::timestamptz at time zone 'America/Sao_Paulo')::date as hoje,
           (select iniciada_em from coleta) as coleta_iniciada_em,
           greatest($2::timestamptz - interval '30 days', (select iniciada_em from coleta)) as coleta_de
  ), janela as (
    select *, hoje - ($1::int - 1) as inicio,
      greatest((hoje - ($1::int - 1))::timestamp at time zone 'America/Sao_Paulo', coleta_de) as desde
    from relogio
  ), cadastro as (
    select a.assinante_id, a.tenant, nullif(a.email, '') as email,
      case when $5::text is not null then
        coalesce(left(v.chat_hash, length($5)) = $5 and substr(v.chat_hash, length($5) + 1) ~ '^[a-f0-9]{64}$', false)
      end as telegram_vinculado
    from assinantes a left join telegram_vinculos v using (assinante_id)
    where $3::text = '' or strpos(lower(a.email), $3) > 0
  ), elegiveis as (
    select * from cadastro
    where $4::text = 'todos'
       or ($4 = 'vinculado' and telegram_vinculado is true)
       or ($4 = 'sem_vinculo' and telegram_vinculado is false)
       or ($4 = 'indisponivel' and telegram_vinculado is null)
  ), eventos as (
    select l.assinante_id, l.login_id, l.ocorrido_em
    from uso_logins l join elegiveis e using (assinante_id) cross join janela j
    where l.ocorrido_em between j.desde and j.agora
  ), totais as (
    select assinante_id, count(*)::int as logins, max(ocorrido_em) as ultimo_no_periodo
    from eventos group by assinante_id
  ), filtradas as (
    select e.*, coalesce(t.logins, 0) as logins, t.ultimo_no_periodo
    from elegiveis e left join totais t using (assinante_id)
    where $6::text = 'todas'
       or ($6 = 'com_login' and t.logins is not null)
       or ($6 = 'sem_login' and t.logins is null)
  )
`;

const RESUMO_DO_PAINEL = RECORTE + `
  , historia as (
    select (e.ocorrido_em at time zone 'America/Sao_Paulo')::date as dia,
      count(*)::int as logins, count(distinct e.assinante_id)::int as contas
    from eventos e join filtradas f using (assinante_id) group by 1
  ), dias as (
    select (j.inicio + n)::text as dia,
      case when j.inicio + n >= (j.coleta_de at time zone 'America/Sao_Paulo')::date
           then coalesce(h.logins, 0) end as logins,
      case when j.inicio + n >= (j.coleta_de at time zone 'America/Sao_Paulo')::date
           then coalesce(h.contas, 0) end as contas
    from janela j cross join generate_series(0, $1::int - 1) as n
    left join historia h on h.dia = j.inicio + n
  ), ranking as (
    select tenant, email, logins, ultimo_no_periodo from filtradas where logins > 0
    order by logins desc, ultimo_no_periodo desc, tenant limit 10
  ), recentes as (
    select f.tenant, f.email, e.ocorrido_em, e.login_id
    from eventos e join filtradas f using (assinante_id)
    order by e.ocorrido_em desc, e.login_id desc limit 10
  )
  select j.inicio::text, j.hoje::text as fim, j.coleta_de, j.coleta_iniciada_em,
    (select json_build_object(
      'contas', count(*)::int,
      'contas_com_login', count(*) filter (where logins > 0)::int,
      'logins', coalesce(sum(logins), 0)::int,
      'telegram_vinculado', count(*) filter (where telegram_vinculado is true)::int,
      'telegram_sem_vinculo', count(*) filter (where telegram_vinculado is false)::int,
      'telegram_indisponivel', count(*) filter (where telegram_vinculado is null)::int
    ) from filtradas) as totais,
    (select json_agg(d order by d.dia) from dias d) as serie,
    coalesce((select json_agg(r order by r.logins desc, r.ultimo_no_periodo desc, r.tenant) from ranking r), '[]') as ranking,
    coalesce((select json_agg(json_build_object('tenant', r.tenant, 'email', r.email, 'ocorrido_em', r.ocorrido_em)
      order by r.ocorrido_em desc, r.login_id desc) from recentes r), '[]') as recentes
  from janela j
`;

const ORDEM_DO_RELATORIO = RECORTE + `
  , ordenadas as (
    select f.*, row_number() over (order by
      case when $7::text = 'email' then lower(f.email) end asc nulls last,
      case when $7 = 'atividade' then f.logins end desc,
      case when $7 in ('atividade', 'recente') then f.ultimo_no_periodo end desc nulls last,
      f.assinante_id) as posicao
    from filtradas f
  ), selecionadas as (
    select * from ordenadas
    where $8::bigint = 0 or posicao > (select posicao from ordenadas where assinante_id = $8)
    order by posicao limit $9
  )
`;

const ULTIMO_LOGIN = `
  (select l.ocorrido_em from uso_logins l where l.assinante_id = s.assinante_id
   order by l.ocorrido_em desc, l.login_id desc limit 1) as ultimo_login_em
`;
const PAGINA_DO_RELATORIO = ORDEM_DO_RELATORIO + `
  select s.assinante_id, s.tenant, s.email, s.logins, s.telegram_vinculado, ` + ULTIMO_LOGIN + `,
    exists (select 1 from pg_catalog.pg_namespace n where n.nspname = util.schema_do_tenant(s.tenant)) as livro_existe
  from selecionadas s order by s.posicao
`;
const CSV_DO_RELATORIO = ORDEM_DO_RELATORIO + `
  select s.email, s.logins, s.telegram_vinculado, ` + ULTIMO_LOGIN + `
  from selecionadas s order by s.posicao
`;

function celulaCsv(valor) {
  const texto = String(valor ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ');
  const seguro = /^\s*[=+@\-]/u.test(texto) ? "'" + texto : texto;
  return '"' + seguro.replaceAll('"', '""') + '"';
}

function csvDeAtividade(linhas, dias, idioma) {
  const ingles = idioma === 'en-US';
  const formato = new Intl.DateTimeFormat(ingles ? 'en-US' : 'pt-BR', {
    timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
  });
  const cabecalho = ingles
    ? ['Email', 'Logins in ' + dias + ' days', 'Last observed login (São Paulo)', 'Telegram connection']
    : ['E-mail', 'Logins em ' + dias + ' dias', 'Último login observado (São Paulo)', 'Vínculo Telegram'];
  const [semEmail, indisponivel, vinculado, semVinculo] = ingles
    ? ['Account owner email unavailable', 'Unavailable', 'Connected', 'Not connected']
    : ['Titular sem e-mail disponível', 'Indisponível', 'Vinculado', 'Sem vínculo'];
  const dados = linhas.map(({ email, logins, ultimo_login_em, telegram_vinculado }) => [
    email ?? semEmail,
    logins,
    ultimo_login_em ? formato.format(ultimo_login_em) : '',
    telegram_vinculado === null ? indisponivel : telegram_vinculado ? vinculado : semVinculo,
  ]);
  return [cabecalho, ...dados].map((linha) => linha.map(celulaCsv).join(';')).join('\r\n');
}

export async function consultarPainel(ctx, registro, corpo, agora = new Date()) {
  const { dias, busca, atividade, telegram, ordem, modo, depois } = filtrosDoPainel(corpo);
  const base = [dias, agora, busca, telegram, prefixoVinculoDoAmbiente(ctx), atividade];
  try {
    if (modo === 'csv') {
      const linhas = await registro.todos(CSV_DO_RELATORIO, [...base, ordem, '0', LIMITE_CSV + 1]);
      if (linhas.length > LIMITE_CSV) throw new ErroDeAdmin('Refine os filtros para exportar até 5.000 contas.');
      return { csv: csvDeAtividade(linhas, dias, corpo?.idioma) };
    }

    const obterPagina = (b) => b.todos(PAGINA_DO_RELATORIO, [...base, ordem, depois, TAMANHO_DA_PAGINA + 1]);
    const { resumo, linhas } = modo === 'pagina'
      ? { linhas: await obterPagina(registro) }
      : await transacao(registro, async (b) => ({
        resumo: await b.um(RESUMO_DO_PAINEL, base),
        linhas: await obterPagina(b),
      }), { somenteLeitura: true, repetivel: true });
    const pagina = linhas.slice(0, TAMANHO_DA_PAGINA);
    const itens = [];
    for (const { tenant, email, logins, ultimo_login_em, telegram_vinculado, livro_existe } of pagina) {
      const livro = livro_existe ? await lerLivro(tenant, ultimo_login_em, null) : null;
      itens.push({
        tenant, email, logins, ultimo_login_em, telegram_vinculado,
        lancamentos: livro?.lancamentos ?? null,
        ultimo_acesso_legado_em: livro?.ultimo_acesso_legado_em ?? null,
      });
    }
    return {
      ...(resumo ? { resumo } : {}),
      itens,
      proximo_cursor: linhas.length > TAMANHO_DA_PAGINA ? String(pagina.at(-1).assinante_id) : null,
    };
  } catch (e) {
    if (e instanceof ErroDeAdmin) throw e;
    // Mensagens de driver podem ecoar valores recebidos. O filtro fica no corpo
    // do POST e nem ele nem detalhes do banco entram no log.
    throw new ErroDeAdmin('Não foi possível consultar o uso agora.', { status: 503 });
  }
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
