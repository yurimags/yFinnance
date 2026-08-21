-- ===========================================================================
-- O SCHEMA DE UM ASSINANTE, em Postgres.
--
-- Portado do ESTADO FINAL das 14 migrations de `src/migrations/`, e não da
-- sequência delas: a 014 desfaz a 009, e replicar a sequência importaria
-- defeitos já corrigidos.
--
-- Inventário conferido contra o dump, não contra a prosa do plano:
--   25 objetos `table` no sqlite_master, dos quais 5 são do FTS5
--   (`transacoes_fts` e as sombras `_config`, `_data`, `_docsize`, `_idx`)
--   → 20 TABELAS REAIS · 34 índices · 4 views · 6 triggers
--
-- ⛔ NENHUM `create schema` aqui, e nenhum nome qualificado por schema. Este
-- arquivo é aplicado DENTRO de um `search_path` já posicionado no schema do
-- assinante (regra 21). Qualificar por schema aqui exigiria montar o nome por
-- concatenação, que é injeção de schema.
--
-- ⛔ E NENHUMA COLUNA `tenant_id`, em lugar nenhum (regra 19). O isolamento é o
-- schema. Um `WHERE tenant_id = ?` esquecido vaza a base inteira; um schema
-- errado não é alcançável sem trocar o `search_path` de propósito.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- AS TRÊS DECISÕES DE TIPO, e por que duas contrariam a tabela do plano.
--
-- 1. DINHEIRO É `bigint`. Nunca `numeric`, nunca `real`, nunca `double
--    precision` (regra 1). O driver `pg` devolve `bigint` como STRING, e isso é
--    o comportamento desejado — converter em massa para `Number` reintroduz a
--    perda de precisão acima de 2^53 que a regra existe para impedir. A
--    conversão acontece na borda, com teste de teto.
--
--    ⚠️ `sum(bigint)` devolve `numeric` no Postgres. Toda soma de centavos nas
--    views leva `::bigint` de volta — sem isso, `v_saldos.saldo_centavos`
--    nasceria `numeric` e o portão da regra 1 reprovaria, com razão.
--
-- 2. ⛔ DATA E HORA CONTINUAM `text`, e o plano dizia `timestamptz`.
--
--    Medido antes de decidir, e são dois fatos independentes:
--
--    (a) o repositório JÁ PROIBIU data dentro do SQL, duas vezes, por escrito e
--        com o motivo. `src/dominio/parcelamentos.mjs:28` conta que a versão
--        anterior usava `date('now')` e errava o dia às 21h de Brasília;
--        `src/dominio/relatorios.mjs:364` conta o mesmo de `strftime('%w')`.
--        Toda a aritmética de data vive em `src/core/datas.mjs`, via `Date.UTC`,
--        "sem fuso, sem horário de verão". Não há UMA operação de data no SQL
--        para `timestamptz` acelerar;
--
--    (b) `agoraISO()` é `toISOString()` — UTC, sufixo `Z`, largura fixa. Em
--        ISO-8601 assim, ordem lexicográfica É ordem cronológica: índice,
--        `ORDER BY`, `BETWEEN` e `expira_em <= $1` continuam exatos como texto.
--
--    Adotar `timestamptz` custaria a armadilha 53 em cada uma das 284 chamadas
--    (`s.expira_em <= agoraISO()` viraria `Date` contra string, que coage para
--    algo que ÀS VEZES acerta) e não compraria nada. Promover as datas a tipo
--    nativo é uma migração de modelo, separável desta, e fica para ADR próprio.
--
--    O que se perde, e está escrito para não ser descoberto por acidente: o
--    banco não valida calendário — `2026-02-30` casa a regex. ⚠️ Isso é
--    PARIDADE, não regressão: o `GLOB` do SQLite aceitava exatamente o mesmo, e
--    a checagem de calendário mora em `exigirDataISO`, onde o ADR-0059 §2 a
--    colocou de propósito.
--
-- 3. ⛔ OS FLAGS CONTINUAM 0/1, e o plano dizia `boolean`.
--
--    `boolean` é a modelagem certa em Postgres e mesmo assim é a escolha errada
--    AQUI. Medido: 14 lugares escrevem `? 1 : 0` e 10 leem `=== 1`
--    (`antes.sistema === 1` em `categorias.mjs:115`, por exemplo) — e os flags
--    saem na resposta JSON, então trocá-los muda o CONTRATO visto pelo cliente,
--    não só o banco.
--
--    `smallint CHECK (x IN (0,1))` é tipo Postgres legítimo e preserva os dois
--    lados exatamente. É a mesma disciplina da §6 do ADR-0060: não empilhar uma
--    troca de modelo sobre uma troca de driver que precisa poder ser bissetada.
--    `int2` volta como número em JS — só `int8` volta como string.
-- ---------------------------------------------------------------------------


-- ===========================================================================
-- CONTROLE
-- ===========================================================================

create table if not exists _migrations (
  nome        text    primary key,
  numero      integer not null,
  checksum    text    not null,
  aplicada_em text    not null,
  duracao_ms  integer not null
);

create table _saude (
  id              smallint primary key check (id = 1),
  criado_em       text     not null
                           check (criado_em ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}'),
  ultima_abertura text
);


-- ===========================================================================
-- CADASTROS
-- ===========================================================================

create table usuarios (
  usuario_id        bigint generated always as identity primary key,
  -- Guardado em minúsculas: e-mail não diferencia caixa na parte do domínio, e
  -- na prática nenhum provedor diferencia na parte local. Sem normalizar,
  -- "Yuri@x.com" e "yuri@x.com" seriam duas contas.
  email             text    not null unique check (email = lower(email) and email like '%_@_%._%'),
  nome              text    not null default '',

  senha_hash        text    not null,
  senha_sal         text    not null,
  senha_params      text    not null default 'scrypt:16384:8:1:64',

  papel             text    not null default 'dono' check (papel in ('dono', 'membro')),
  ativo             smallint not null default 1 check (ativo in (0, 1)),

  -- Freio de força bruta. `bloqueado_ate` é ISO; nulo = não bloqueado.
  falhas_seguidas   integer not null default 0 check (falhas_seguidas >= 0),
  bloqueado_ate     text,

  ultimo_acesso_em  text,
  criado_em         text    not null,
  atualizado_em     text    not null
);

-- ⛔ `usuarios` NÃO TEM, e nunca terá, coluna que a ligue a `registro.admins`
-- (ADR-0057, ADR-0060 §4). São duas identidades de naturezas diferentes: o
-- titular dos dados e o operador da plataforma. Nenhuma FK, nenhum JOIN.
comment on table usuarios is
  'O titular dos dados deste assinante. Sem relação nenhuma com registro.admins.';

create table sessoes (
  sessao_id         bigint generated always as identity primary key,
  usuario_id        bigint not null references usuarios (usuario_id) on delete cascade,

  -- Todas as renovações de um mesmo login compartilham a família. É ela que é
  -- revogada em bloco quando um token usado reaparece.
  familia           text    not null,
  token_hash        text    not null unique,

  criado_em         text    not null,
  expira_em         text    not null,
  -- Marcado na renovação. Token com `usado_em` que volta a aparecer é reuso.
  usado_em          text,
  revogada_em       text,
  motivo            text    not null default '',

  -- Diagnóstico: "de onde entrei". Nunca usado para autorizar — IP e user
  -- agent são informados pelo cliente e não provam nada.
  user_agent        text    not null default '',
  ip                text    not null default ''
);

create table categorias (
  categoria_id      bigint generated always as identity primary key,
  nome              text    not null,
  categoria_pai_id  bigint references categorias (categoria_id) on delete restrict,
  tipo              text    not null
                            check (tipo in ('despesa', 'receita', 'transferencia', 'investimento')),
  cor               text    not null default '',
  icone             text    not null default '',
  -- Separa gasto essencial de discricionário.
  essencial         smallint not null default 0 check (essencial in (0, 1)),
  -- Categoria de sistema não pode ser excluída: o app depende dela.
  sistema           smallint not null default 0 check (sistema in (0, 1)),
  arquivada         smallint not null default 0 check (arquivada in (0, 1)),
  criado_em         text    not null,
  atualizado_em     text    not null,

  check (categoria_pai_id is null or categoria_pai_id <> categoria_id)
);

create table contas (
  conta_id                bigint generated always as identity primary key,
  nome                    text    not null unique,
  tipo                    text    not null
                                  check (tipo in ('conta_corrente', 'cartao_credito', 'dinheiro',
                                                  'investimento', 'poupanca', 'outro')),
  instituicao             text    not null default '',
  saldo_inicial_centavos  bigint  not null default 0,
  data_saldo_inicial      text    not null
                                  check (data_saldo_inicial ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  moeda                   text    not null default 'BRL' check (length(moeda) = 3),
  arquivada               smallint not null default 0 check (arquivada in (0, 1)),

  -- Só para cartão de crédito.
  dia_fechamento          smallint check (dia_fechamento is null or dia_fechamento between 1 and 31),
  dia_vencimento          smallint check (dia_vencimento is null or dia_vencimento between 1 and 31),
  limite_total_centavos   bigint  check (limite_total_centavos is null or limite_total_centavos >= 0),

  cor                     text    not null default '',
  criado_em               text    not null,
  atualizado_em           text    not null,

  -- Cartão SEM dia de fechamento não permite montar fatura nenhuma. O banco
  -- recusa em vez de deixar a Fase 3 descobrir tarde.
  check (tipo <> 'cartao_credito' or (dia_fechamento is not null and dia_vencimento is not null)),
  -- Conta que não é cartão não tem fatura.
  check (tipo = 'cartao_credito' or (dia_fechamento is null and dia_vencimento is null))
);

create table tags (
  tag_id     bigint generated always as identity primary key,
  nome       text   not null unique,
  cor        text   not null default '',
  criado_em  text   not null
);


-- ===========================================================================
-- AGRUPADORES — precisam existir antes de `transacoes`, que os referencia
-- ===========================================================================

create table lotes_importacao (
  lote_id            bigint generated always as identity primary key,
  conta_id           bigint  not null references contas (conta_id) on delete restrict,
  arquivo            text    not null,
  formato            text    not null
                             check (formato in ('ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'pluggy', 'manual')),
  bytes              bigint  not null default 0,
  hash_arquivo       text    not null default '',
  importado_em       text    not null,
  qtd_novas          integer not null default 0,
  qtd_duplicadas     integer not null default 0,
  qtd_suspeitas      integer not null default 0,
  periodo_inicio     text,
  periodo_fim        text,
  desfeito_em        text,
  observacao         text    not null default ''
);

create table faturas (
  fatura_id              bigint generated always as identity primary key,
  conta_id               bigint  not null references contas (conta_id) on delete restrict,
  mes_referencia         text    not null check (mes_referencia ~ '^[0-9]{4}-[0-9]{2}$'),
  data_fechamento        text    not null check (data_fechamento ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  data_vencimento        text    not null check (data_vencimento ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  status                 text    not null default 'aberta'
                                 check (status in ('aberta', 'fechada', 'paga', 'futura_projetada')),
  total_pago_centavos    bigint  not null default 0,
  -- A FK para `transacoes` é acrescentada no fim do arquivo: as duas tabelas se
  -- referenciam mutuamente, e em Postgres não há como declarar as duas na
  -- criação. O SQLite aceitava porque só confere a FK no INSERT.
  pagamento_transacao_id bigint,
  fonte                  text    not null default 'derivada'
                                 check (fonte in ('derivada', 'csv_fatura', 'pdf_fatura', 'pluggy', 'manual')),
  criado_em              text    not null,
  atualizado_em          text    not null,

  unique (conta_id, mes_referencia)
);

create table parcelamentos (
  parcelamento_id       bigint generated always as identity primary key,
  descricao             text    not null,
  valor_total_centavos  bigint  not null check (valor_total_centavos <> 0),
  numero_parcelas       smallint not null check (numero_parcelas between 2 and 99),
  data_primeira_parcela text    not null check (data_primeira_parcela ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  conta_id              bigint  not null references contas (conta_id) on delete restrict,
  categoria_id          bigint  references categorias (categoria_id) on delete restrict,
  observacao            text    not null default '',
  criado_em             text    not null,
  atualizado_em         text    not null
);

create table assinaturas (
  assinatura_id       bigint generated always as identity primary key,
  nome                text    not null,
  conta_id            bigint  not null references contas (conta_id) on delete restrict,
  categoria_id        bigint  references categorias (categoria_id) on delete restrict,

  -- Valor ESPERADO. O valor real de cada cobrança está na transação vinculada,
  -- e é a comparação entre os dois que dispara o alerta de aumento.
  valor_centavos      bigint  not null check (valor_centavos <> 0),

  periodicidade       text    not null
                              check (periodicidade in ('semanal', 'mensal', 'bimestral',
                                                       'trimestral', 'semestral', 'anual')),
  dia_cobranca        smallint check (dia_cobranca is null or dia_cobranca between 1 and 31),
  data_inicio         text    not null check (data_inicio ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  data_fim            text    check (data_fim is null or data_fim ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  ativa               smallint not null default 1 check (ativa in (0, 1)),

  -- Tolerância do alerta de aumento. As duas valem ao mesmo tempo: só alerta se
  -- estourar AS DUAS. Assim um reajuste de R$ 0,50 em assinatura de R$ 9,90 não
  -- vira alarme, e um de R$ 40,00 em assinatura de R$ 400,00 vira.
  tolerancia_centavos bigint  not null default 100 check (tolerancia_centavos >= 0),
  tolerancia_pct      smallint not null default 5 check (tolerancia_pct >= 0 and tolerancia_pct <= 100),

  observacao          text    not null default '',
  criado_em           text    not null,
  atualizado_em       text    not null,
  tipo                text    not null default 'despesa' check (tipo in ('despesa', 'renda')),
  lancar_automatico   smallint not null default 0 check (lancar_automatico in (0, 1)),

  check (data_fim is null or data_fim >= data_inicio)
);


-- ===========================================================================
-- TRANSAÇÕES — o centro
-- ===========================================================================

create table transacoes (
  transacao_id          bigint generated always as identity primary key,
  conta_id              bigint  not null references contas (conta_id) on delete restrict,

  data                  text    not null check (data ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  data_caixa            text    check (data_caixa is null
                                       or data_caixa ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),

  descricao_original    text    not null,
  descricao             text    not null,
  -- Zero não é lançamento: é ruído de importação.
  valor_centavos        bigint  not null check (valor_centavos <> 0),

  categoria_id          bigint  references categorias (categoria_id) on delete restrict,
  categoria_manual      smallint not null default 0 check (categoria_manual in (0, 1)),

  contraparte           text    not null default '',
  metodo                text    check (metodo is null or metodo in
                                  ('pix', 'debito', 'credito', 'boleto', 'ted', 'dinheiro',
                                   'transferencia_interna')),
  origem                text    not null
                                check (origem in ('manual', 'ofx', 'csv_conta', 'csv_fatura',
                                                  'pdf_fatura', 'pluggy', 'recorrencia')),

  hash_dedupe           text    not null,
  fitid                 text,

  transferencia_par_id  bigint  references transacoes (transacao_id) on delete restrict,
  estorno_de_id         bigint  references transacoes (transacao_id) on delete restrict,

  conciliado            smallint not null default 0 check (conciliado in (0, 1)),
  observacao            text    not null default '',

  -- Compra internacional (regra 6.6): guardados separados, nunca fundidos.
  -- ⚠️ `valor_original` e `cotacao` são TEXT DE PROPÓSITO, e continuam TEXT: são
  -- o que veio no extrato, preservado literalmente. Virá-los numéricos aqui
  -- seria a regra 1 ao contrário — inventar precisão que a fonte não deu.
  valor_original        text,
  moeda_original        text    check (moeda_original is null or length(moeda_original) = 3),
  cotacao               text,
  iof_centavos          bigint,

  criado_em             text    not null,
  atualizado_em         text    not null,

  lote_importacao_id    bigint  references lotes_importacao (lote_id) on delete restrict,
  fatura_id             bigint  references faturas (fatura_id) on delete restrict,
  parcelamento_id       bigint  references parcelamentos (parcelamento_id) on delete restrict,
  parcela_numero        integer,
  parcela_total         integer,
  pagamento_de_fatura_id bigint references faturas (fatura_id) on delete restrict,
  assinatura_id         bigint  references assinaturas (assinatura_id) on delete restrict,

  check (transferencia_par_id is null or transferencia_par_id <> transacao_id),
  check (estorno_de_id is null or estorno_de_id <> transacao_id),

  -- Regra 7.3: a deduplicação é garantida pelo BANCO, não só pelo código.
  unique (conta_id, hash_dedupe)
);

-- A metade que faltava do ciclo `faturas` ↔ `transacoes`.
alter table faturas
  add constraint faturas_pagamento_transacao_fkey
  foreign key (pagamento_transacao_id) references transacoes (transacao_id) on delete restrict;

create table transacao_tags (
  transacao_id bigint not null references transacoes (transacao_id) on delete cascade,
  tag_id       bigint not null references tags (tag_id) on delete restrict,
  primary key (transacao_id, tag_id)
);


-- ===========================================================================
-- O RESTO
-- ===========================================================================

create table orcamentos (
  orcamento_id   bigint generated always as identity primary key,
  categoria_id   bigint  not null references categorias (categoria_id) on delete restrict,
  mes            text    not null check (mes ~ '^[0-9]{4}-[0-9]{2}$'),
  valor_centavos bigint  not null check (valor_centavos > 0),
  -- Sobra (ou estouro) do mês anterior entra no disponível deste mês.
  rollover       smallint not null default 0 check (rollover in (0, 1)),
  observacao     text    not null default '',
  criado_em      text    not null,
  atualizado_em  text    not null,

  unique (categoria_id, mes)
);

create table categorizacao_aprendida (
  termo             text    not null primary key,
  categoria_id      bigint  not null references categorias (categoria_id) on delete cascade,
  acertos           integer not null default 1 check (acertos >= 0),
  atualizado_em     text    not null
);

create table configuracoes (
  chave          text    primary key,
  valor          text    not null,
  tipo           text    not null
                         check (tipo in ('texto', 'inteiro', 'booleano', 'data', 'json')),
  descricao      text    not null,
  atualizado_em  text    not null
                         check (atualizado_em ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}')
);

create table perfis_importacao (
  perfil_id      bigint generated always as identity primary key,
  nome           text    not null unique,
  formato        text    not null check (formato in ('csv_conta', 'csv_fatura')),
  delimitador    text    not null default ',',
  -- Mapeamento campo → índice de coluna, em JSON.
  -- ⚠️ Continua `text`, e não `jsonb`. O domínio faz `JSON.parse` do valor, e
  -- `jsonb` normaliza a ordem das chaves e descarta duplicatas — mudaria o que
  -- o app lê de volta. Outra migração de modelo, separável desta.
  mapeamento     text    not null,
  tem_cabecalho  smallint not null default 1 check (tem_cabecalho in (0, 1)),
  formato_data   text    not null default 'auto',
  encoding       text    not null default 'auto',
  assinatura     text    not null default '',
  criado_em      text    not null,
  usado_em       text
);

create table reconciliacoes (
  reconciliacao_id         bigint generated always as identity primary key,
  conta_id                 bigint  not null references contas (conta_id) on delete restrict,
  data                     text    not null check (data ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  saldo_informado_centavos bigint  not null,
  saldo_calculado_centavos bigint  not null,
  delta_centavos           bigint  not null,
  resolvida                smallint not null default 0 check (resolvida in (0, 1)),
  ajuste_transacao_id      bigint  references transacoes (transacao_id) on delete restrict,
  observacao               text    not null default '',
  criado_em                text    not null
);

create table entrada_mensagens (
  entrada_id        bigint generated always as identity primary key,

  canal             text    not null default 'telegram'
                            check (canal in ('telegram', 'whatsapp', 'manual')),
  origem_msg_id     text    not null,
  remetente         text    not null default '',

  tipo              text    not null check (tipo in ('texto', 'foto', 'audio', 'documento')),
  texto             text    not null default '',
  leitura           text    not null default '',
  leitor            text    not null default 'regras',

  valor_centavos    bigint,
  data_sugerida     text,
  descricao         text    not null default '',
  categoria_id      bigint  references categorias (categoria_id) on delete set null,
  conta_id          bigint  references contas (conta_id) on delete set null,
  metodo            text,
  parcelas          integer not null default 1 check (parcelas >= 1),
  confianca         smallint not null default 0 check (confianca between 0 and 100),

  situacao          text    not null default 'pendente'
                            check (situacao in ('pendente', 'lancada', 'descartada', 'erro')),
  erro              text    not null default '',

  -- Sem CHECK amarrando `situacao` a esta coluna. Ver o cabeçalho da migration
  -- original.
  transacao_id      bigint  references transacoes (transacao_id) on delete set null,

  recebida_em       text    not null,
  processada_em     text,
  anexo             text    not null default ''
);

create table audit_log (
  audit_id     bigint generated always as identity primary key,
  timestamp    text    not null,
  entidade     text    not null,
  entidade_id  bigint,
  acao         text    not null
                       check (acao in ('criar', 'atualizar', 'excluir', 'importar',
                                       'desfazer', 'conciliar', 'sistema')),
  antes        text,
  depois       text,
  contexto     text    not null default ''
);


-- ===========================================================================
-- ÍNDICES — os 34, um a um
-- ===========================================================================

create index idx_assinaturas_ativa on assinaturas (ativa, conta_id);
create unique index idx_assinaturas_nome_conta on assinaturas (nome, conta_id);

create index idx_audit_entidade on audit_log (entidade, entidade_id, audit_id desc);
create index idx_audit_ts       on audit_log (audit_id desc);

-- `ifnull` → `coalesce`. O índice é sobre EXPRESSÃO, e é o que faz
-- "nome único entre irmãos" valer inclusive na raiz, onde o pai é nulo — um
-- `unique (nome, categoria_pai_id)` cru deixaria passar duas raízes homônimas,
-- porque em SQL nulo não é igual a nulo.
create unique index idx_categorias_nome_pai on categorias (nome, coalesce(categoria_pai_id, -1));
create index idx_categorias_pai  on categorias (categoria_pai_id);
create index idx_categorias_tipo on categorias (tipo);

create index idx_contas_tipo on contas (tipo, arquivada);

create unique index idx_entrada_msg      on entrada_mensagens (canal, origem_msg_id);
create index idx_entrada_situacao        on entrada_mensagens (situacao, recebida_em desc);
create index idx_entrada_transacao       on entrada_mensagens (transacao_id);

create index idx_faturas_conta  on faturas (conta_id, mes_referencia desc);
create index idx_faturas_status on faturas (status, data_vencimento);

create index idx_lotes_conta on lotes_importacao (conta_id, importado_em desc);

create index idx_orcamentos_mes on orcamentos (mes);

create index idx_parcelamentos_conta on parcelamentos (conta_id);

create index idx_reconciliacoes_conta on reconciliacoes (conta_id, data desc);

create index idx_sessoes_familia  on sessoes (familia);
create index idx_sessoes_usuario  on sessoes (usuario_id, criado_em desc);
create index idx_sessoes_validade on sessoes (expira_em);

create index idx_transacao_tags_tag on transacao_tags (tag_id);

create index idx_transacoes_assinatura       on transacoes (assinatura_id, data);
create index idx_transacoes_caixa            on transacoes (data_caixa);
create index idx_transacoes_categoria        on transacoes (categoria_id);
create index idx_transacoes_conciliado       on transacoes (conta_id, conciliado, data);
create index idx_transacoes_conta_data       on transacoes (conta_id, data desc);
create index idx_transacoes_data             on transacoes (data desc, transacao_id desc);
create index idx_transacoes_estorno          on transacoes (estorno_de_id);
create index idx_transacoes_fatura           on transacoes (fatura_id);
create index idx_transacoes_fitid            on transacoes (conta_id, fitid);
create index idx_transacoes_lote             on transacoes (lote_importacao_id);
create index idx_transacoes_pagamento_fatura on transacoes (pagamento_de_fatura_id);
create index idx_transacoes_par              on transacoes (transferencia_par_id);
create index idx_transacoes_parcelamento     on transacoes (parcelamento_id, parcela_numero);


-- ===========================================================================
-- A BUSCA — o que era FTS5
--
-- ⛔ AQUI A MIGRAÇÃO SIMPLIFICA, e é o único lugar onde isso acontece.
--
-- O FTS5 exigia uma tabela virtual, QUATRO tabelas-sombra (`_config`, `_data`,
-- `_docsize`, `_idx`) e TRÊS triggers (`trg_fts_insert`, `trg_fts_update`,
-- `trg_fts_delete`) só para manter o índice em dia. Uma coluna GERADA faz o
-- mesmo sozinha: 5 tabelas + 3 triggers → 1 coluna + 1 índice.
--
-- ⚠️ E A SEMÂNTICA MUDA — armadilha 57. O que se preserva é o COMPORTAMENTO
-- PROMETIDO ao titular ("acho 'padaria' digitando 'padaria', com ou sem
-- acento"), não a ordem de ranking que o SQLite dava.
--
-- ⛔ A configuração é `simple`, e NÃO `portuguese`. `portuguese` faz stemming,
-- e o FTS5 com `tokenize = "unicode61 remove_diacritics 2"` NÃO fazia: ele
-- separava, baixava a caixa e tirava acento, e mais nada. `simple` + `unaccent`
-- é a tradução FIEL; `portuguese` seria uma melhora que ninguém pediu e que
-- mudaria silenciosamente quais lançamentos aparecem numa busca de nome de
-- estabelecimento ("Casas" e "Casa" deixariam de ser distinguíveis).
--
-- As quatro colunas indexadas são as mesmas quatro de antes, na mesma ordem.
-- ===========================================================================

alter table transacoes
  add column busca tsvector
  generated always as (
    to_tsvector(
      'simple',
      util.sem_acento(
        coalesce(descricao, '')          || ' ' ||
        coalesce(descricao_original, '') || ' ' ||
        coalesce(contraparte, '')        || ' ' ||
        coalesce(observacao, '')
      )
    )
  ) stored;

create index idx_transacoes_busca on transacoes using gin (busca);

comment on column transacoes.busca is
  'Substitui a tabela virtual transacoes_fts e os 3 triggers que a mantinham. '
  'Config `simple` + unaccent = tradução fiel de unicode61 remove_diacritics 2. '
  'A CONSULTA precisa passar pelo MESMO util.sem_acento — ver o bloco abaixo.';

-- ---------------------------------------------------------------------------
-- ⛔ COMO CONSULTAR — e o defeito que aparece se isto for ignorado.
--
-- A forma correta, e a única:
--
--     where busca @@ to_tsquery('simple', util.sem_acento($1))
--
-- ⚠️ `util.sem_acento` PRECISA estar nos DOIS lados. Medido em 19/08/2026, com
-- a linha "Padaria do Zé" indexada:
--
--   to_tsquery('simple', 'zé:*')                     → 0 linhas   ⛔ ERRADO
--   to_tsquery('simple', util.sem_acento('zé:*'))    → 1 linha    ✅
--
-- A razão é que o FTS5 fazia a normalização DENTRO do tokenizador, e o
-- tokenizador roda nos dois lados — no conteúdo e na query. Aqui a coluna
-- gerada normaliza só o conteúdo; a query é responsabilidade de quem consulta.
--
-- ⛔ É um defeito que NENHUM teste de forma pega: o schema fica perfeito, o
-- índice existe, a busca funciona para todo termo sem acento — e falha em
-- silêncio exatamente para os nomes acentuados, que num app brasileiro são a
-- metade deles. Por isso o portão é escrito contra o COMPORTAMENTO PROMETIDO
-- ("acho 'padaria' digitando 'padaria', com ou sem acento"), e não contra a
-- existência do índice. É a armadilha 57 inteira.
--
-- ⛔ E `util.sem_acento` tem de ser a MESMA função dos dois lados. Normalizar o
-- termo em JS (`normalize('NFD')`…) pareceria equivalente e não é: qualquer
-- divergência entre a tabela do `unaccent` e a do Unicode do Node produz um
-- termo que existe no índice e não é encontrado, ou o contrário.
-- ---------------------------------------------------------------------------


-- ===========================================================================
-- TRIGGERS — os 3 que restam dos 6
--
-- Os três do FTS morreram com a coluna gerada. Os três que sobram são todos da
-- mesma família: `raise(ABORT, …)` do SQLite vira `raise exception` em plpgsql.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- `audit_log` é APPEND-ONLY.
--
-- ⛔ DUAS CAMADAS, e a segunda não é redundância decorativa: o trigger é
-- contornável por quem pode `alter table ... disable trigger`, e o privilégio
-- não é. Quem só tem o papel da aplicação não consegue nem uma coisa nem outra.
-- ---------------------------------------------------------------------------
create function trg_audit_append_only() returns trigger
  language plpgsql
as $$
begin
  raise exception 'audit_log e append-only';
end;
$$;

create trigger trg_audit_sem_delete
  before delete on audit_log
  for each row execute function trg_audit_append_only();

create trigger trg_audit_sem_update
  before update on audit_log
  for each row execute function trg_audit_append_only();

-- ---------------------------------------------------------------------------
-- ⛔ O TERCEIRO TRIGGER NÃO EXISTIA NO SQLITE, E PRECISA EXISTIR AQUI.
--
-- `before delete ... for each row` NÃO dispara em `TRUNCATE`. Medido no banco,
-- antes de existir esta linha:
--
--   truncate audit_log;              -- passou, sem erro
--   select count(*) from audit_log;  -- 0
--
-- A auditoria inteira apagada, o trigger nunca chamado. Em SQLite o buraco não
-- existia porque SQLite não tem `TRUNCATE` — `DELETE FROM audit_log` era o
-- único caminho, e o trigger o cobria. ⚠️ É a MIGRAÇÃO que arma esta mina, do
-- mesmo jeito que arma a do nome de schema truncado em 63 bytes.
--
-- `audit_log` é a evidência de adulteração de um ledger financeiro. Um caminho
-- silencioso para zerá-la não é um detalhe de dialeto.
-- ---------------------------------------------------------------------------
create trigger trg_audit_sem_truncate
  before truncate on audit_log
  for each statement execute function trg_audit_append_only();

-- ---------------------------------------------------------------------------
-- `descricao_original` é o que veio do banco, e não muda nunca. `descricao` é a
-- versão que o titular edita. Fundir as duas apagaria a origem do lançamento.
-- ---------------------------------------------------------------------------
create function trg_descricao_original_imutavel() returns trigger
  language plpgsql
as $$
begin
  raise exception 'descricao_original e imutavel';
end;
$$;

create trigger trg_transacoes_descricao_original_imutavel
  before update of descricao_original on transacoes
  for each row when (old.descricao_original is distinct from new.descricao_original)
  execute function trg_descricao_original_imutavel();


-- ===========================================================================
-- VIEWS — as 4
--
-- ⛔ TODA SOMA DE CENTAVOS LEVA `::bigint` DE VOLTA. `sum(bigint)` devolve
-- `numeric` no Postgres, e `numeric` para dinheiro é exatamente o que a regra 1
-- proíbe. Sem o cast, `v_saldos.saldo_centavos` nasceria `numeric` — e o portão
-- da regra 1 reprovaria, com razão.
--
-- `ifnull` → `coalesce` em todas.
-- ===========================================================================

create view v_saldos as
select
  c.*,
  (c.saldo_inicial_centavos + coalesce((
    select sum(t.valor_centavos) from transacoes t where t.conta_id = c.conta_id
  ), 0))::bigint as saldo_centavos,
  (select count(*) from transacoes t where t.conta_id = c.conta_id) as qtd_transacoes,
  -- Quanto do limite do cartão a dívida atual consome. NULL para quem não é
  -- cartão, e NULL também para cartão sem limite informado: dividir por zero ou
  -- por nada devolveria um número que não significa nada.
  case
    when c.tipo = 'cartao_credito' and coalesce(c.limite_total_centavos, 0) > 0
      then abs(c.saldo_inicial_centavos + coalesce((
             select sum(t.valor_centavos) from transacoes t where t.conta_id = c.conta_id
           ), 0))::bigint
    else null
  end as usado_do_limite_centavos
from contas c;

create view v_transacoes as
select
  t.*,
  c.tipo  as conta_tipo,
  c.nome  as conta_nome,
  cat.tipo      as categoria_tipo,
  cat.nome      as categoria_nome,
  cat.essencial as categoria_essencial,
  case
    when t.transferencia_par_id is not null   then 0
    when t.pagamento_de_fatura_id is not null then 0
    when cat.tipo = 'transferencia'           then 0
    when t.metodo = 'transferencia_interna'   then 0
    else 1
  end as conta_no_resultado,
  coalesce(t.data_caixa, t.data) as data_efetiva_caixa
from transacoes t
join contas c            on c.conta_id = t.conta_id
left join categorias cat on cat.categoria_id = t.categoria_id;

create view v_faturas as
select
  f.*,
  c.nome as conta_nome,
  c.dia_fechamento,
  c.dia_vencimento,
  c.limite_total_centavos,
  coalesce((select sum(t.valor_centavos) from transacoes t where t.fatura_id = f.fatura_id), 0)::bigint
    as total_centavos,
  (select count(*) from transacoes t where t.fatura_id = f.fatura_id) as qtd_lancamentos,
  coalesce((select sum(t.valor_centavos) from transacoes t
             where t.fatura_id = f.fatura_id and t.parcelamento_id is not null), 0)::bigint
    as total_parcelas_centavos
from faturas f
join contas c on c.conta_id = f.conta_id;

create view v_assinaturas as
select
  a.*,
  c.nome as conta_nome,
  c.tipo as conta_tipo,
  cat.nome as categoria_nome,
  (select count(*) from transacoes t where t.assinatura_id = a.assinatura_id) as cobrancas_observadas,
  (select max(t.data) from transacoes t where t.assinatura_id = a.assinatura_id) as ultima_cobranca,
  (select t.valor_centavos from transacoes t
    where t.assinatura_id = a.assinatura_id
    order by t.data desc, t.transacao_id desc limit 1) as ultimo_valor_centavos,
  (select t.valor_centavos from transacoes t
    where t.assinatura_id = a.assinatura_id
    order by t.data asc, t.transacao_id asc limit 1) as primeiro_valor_centavos
from assinaturas a
join contas c            on c.conta_id = a.conta_id
left join categorias cat on cat.categoria_id = a.categoria_id;
