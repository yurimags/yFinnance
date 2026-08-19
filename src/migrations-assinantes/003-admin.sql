-- 003-admin.sql — a administração da plataforma: quem opera, e o que ele fez.
--
-- ⛔ ESTE ARQUIVO VIVE NA SEQUÊNCIA DO REGISTRO (`migrations-assinantes/`), e
-- não na do cliente. A razão é a mesma do cabeçalho de `001-assinantes.sql`: o
-- vocabulário de plataforma — plano, licença, suspensão, operador — não pode
-- encostar no `financas.db` de ninguém. Um `plano` dentro do banco do cliente
-- entraria em todo backup dele e em toda exportação JSON, e um dia viraria
-- linha de extrato. É a regra 11 do README.
--
-- ## O que ele acrescenta, e por que cada coisa é coluna e não tabela
--
-- `plano`, `licenca_inicio`, `licenca_fim`, `suspenso_em` e `suspensao_motivo`
-- são propriedades do ASSINANTE, uma por assinante, lidas em toda requisição
-- pelo entitlement. Numa tabela à parte cada leitura viraria um `JOIN` no
-- caminho mais quente do app, e o estado "sem linha" teria de ser traduzido
-- para "plano nenhum" em cada consumidor — que é exatamente o default
-- silencioso que `core/assinantes.mjs` existe para não ter.
--
-- ## Compatibilidade com bancos que já existem
--
-- Só `ALTER TABLE ... ADD COLUMN`, nunca recriação. Recriar `assinantes` para
-- acrescentar um `CHECK` de plano custaria copiar as linhas de clientes
-- pagantes entre duas tabelas dentro de uma migration — e o modo de falha
-- disso é perder o vínculo entre e-mail e tenant, que é a única informação
-- deste banco que não se reconstrói de lugar nenhum.
--
-- ⚠️ O PREÇO, declarado: `ADD COLUMN` do SQLite não aceita `CHECK` que
-- referencie a linha, então a lista de planos válidos NÃO é garantida pelo
-- banco — ela é garantida por `PLANOS` em `core/assinantes.mjs`, e só por lá.
-- É uma exceção à disciplina de "o banco é a última linha de defesa", e ela é
-- ESTREITA de propósito: o valor nunca vem do cliente, só de uma rota de admin
-- autenticada, e `definirPlano` recusa o que não está na lista. O `DEFAULT`
-- fecha o outro lado: nenhuma linha antiga fica sem plano.

ALTER TABLE assinantes ADD COLUMN plano TEXT NOT NULL DEFAULT 'essencial';

-- As duas datas da LICENÇA, e elas são diferentes das duas de `001`.
--
-- `graca_ate` e `retencao_ate` são consequência do que o STRIPE disse; estas
-- duas são o que o OPERADOR concedeu. Misturá-las faria uma extensão manual
-- ser apagada pelo próximo webhook — `definirEstado` recalcula graça e
-- retenção a cada transição, e é justamente por isso que ela não pode escrever
-- na vigência concedida à mão.
--
-- `NULL` em `licenca_fim` significa "sem prazo" — a assinatura corrente manda.
-- Não é "vencida": um default que fechasse o acesso ao aplicar esta migration
-- derrubaria toda a base no deploy.
ALTER TABLE assinantes ADD COLUMN licenca_inicio TEXT;
ALTER TABLE assinantes ADD COLUMN licenca_fim TEXT;

-- A SUSPENSÃO é ortogonal ao estado, e é de propósito.
--
-- A tentação era acrescentar 'suspensa' ao `CHECK` de `estado`. Duas coisas o
-- impedem. Primeiro, o `CHECK` está numa tabela `STRICT` já povoada, e mudá-lo
-- exige recriar a tabela (ver acima). Segundo, e mais importante: o estado é
-- escrito pelo WEBHOOK, e o próximo `customer.subscription.updated` sobrescreveria
-- a suspensão sem que ninguém notasse. Suspensão é decisão de operador; ela tem
-- de sobreviver ao Stripe, e por isso mora numa coluna que o webhook não toca.
ALTER TABLE assinantes ADD COLUMN suspenso_em TEXT;
ALTER TABLE assinantes ADD COLUMN suspensao_motivo TEXT;

CREATE INDEX idx_assinantes_plano ON assinantes (plano);

-- ---------------------------------------------------------------------------
-- Os operadores
-- ---------------------------------------------------------------------------

/*
 * ⛔ ADMIN NÃO É USUÁRIO. As duas identidades não se encontram em lugar nenhum.
 *
 * `usuarios` vive no `financas.db` de CADA assinante; `admins` vive aqui, no
 * registro, que não é banco de ninguém. Não há coluna que ligue um ao outro, e
 * a ausência é a garantia: uma flag `admin` na tabela `usuarios` daria a cada
 * cliente uma coluna que, se algum dia fosse escrita pelo caminho errado,
 * promoveria o titular a operador da plataforma inteira.
 *
 * A senha segue o mesmo esquema de `012-autenticacao.sql`: `scrypt`, sal por
 * linha, e os parâmetros gravados junto para que trocá-los não invalide as
 * senhas existentes. NUNCA texto puro — nem aqui, nem na variável de ambiente
 * do bootstrap, que carrega o hash pronto.
 */
CREATE TABLE admins (
  admin_id        INTEGER PRIMARY KEY AUTOINCREMENT,

  email           TEXT    NOT NULL UNIQUE
                          CHECK (email = lower(email) AND email LIKE '%_@_%._%'),
  nome            TEXT    NOT NULL DEFAULT '',

  senha_hash      TEXT    NOT NULL,
  senha_sal       TEXT    NOT NULL,
  senha_params    TEXT    NOT NULL,

  ativo           INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),

  -- O mesmo freio de `auth.mjs`: cinco falhas seguidas bloqueiam por 15 min.
  -- Sem ele, esta é a única porta do app cuja senha protege TODOS os clientes
  -- ao mesmo tempo, e ela ficaria aberta a força bruta.
  falhas_seguidas INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate   TEXT,

  ultimo_acesso_em TEXT,
  criado_em       TEXT    NOT NULL,
  atualizado_em   TEXT    NOT NULL
) STRICT;

/*
 * A sessão de admin, guardada como HASH do token.
 *
 * ⛔ É uma tabela, e não um JWT como o access token do titular, e a diferença é
 * a REVOGAÇÃO. O access token de `auth.mjs` é sem estado por desenho — ele vale
 * 15 minutos e ninguém consegue cancelá-lo antes disso. Para uma credencial que
 * abre a base inteira de clientes, "não dá para cancelar agora" é a propriedade
 * errada: o `logout` daqui apaga a linha, e o efeito é imediato.
 *
 * O token cru NUNCA é gravado. Quem vaza esta tabela leva hashes SHA-256 de 256
 * bits aleatórios, que não são invertíveis nem por dicionário — não há senha
 * humana do outro lado.
 */
CREATE TABLE admin_sessoes (
  sessao_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id    INTEGER NOT NULL REFERENCES admins(admin_id) ON DELETE CASCADE,
  token_hash  TEXT    NOT NULL UNIQUE,
  criado_em   TEXT    NOT NULL,
  expira_em   TEXT    NOT NULL,
  revogada_em TEXT,
  motivo      TEXT,
  user_agent  TEXT    NOT NULL DEFAULT '',
  ip          TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_admin_sessoes_admin ON admin_sessoes (admin_id, criado_em);

/*
 * ⛔ A TRILHA. Toda ação de admin escreve uma linha aqui, na MESMA transação do
 * efeito — e não depois.
 *
 * Fora da transação existe a janela em que o plano foi trocado e a trilha não
 * registra: e essa janela não se recupera, porque não há segunda fonte. O
 * `audit_log` do banco do cliente responde "por que este saldo mudou?"; esta
 * tabela responde "quem, daqui de dentro, mexeu na conta de um cliente?", e é a
 * única resposta que existe para isso.
 *
 * `antes` e `depois` são JSON, como em `audit_log` — mesma forma, mesmo
 * `diferenca()` em `dominio/auditoria.mjs`. Guardar só "trocou de plano" faria a
 * trilha responder o QUE e não o DE-PARA, que é a metade que interessa quando
 * alguém pergunta por que um cliente perdeu acesso.
 *
 * ⚠️ Não há `DELETE` nem `UPDATE` sobre esta tabela em lugar nenhum do código.
 * Isso é uma propriedade do código, não do banco — SQLite não tem "append-only"
 * declarável —, e `tests/admin.test.mjs` a afirma por varredura estática.
 */
CREATE TABLE admin_auditoria (
  auditoria_id INTEGER PRIMARY KEY AUTOINCREMENT,

  timestamp    TEXT    NOT NULL,

  -- QUEM. O id pode ficar órfão (o admin some, a trilha fica), então não há
  -- chave estrangeira: apagar um operador não pode apagar o que ele fez. O
  -- e-mail é copiado junto pelo mesmo motivo — sem ele, a linha de um admin
  -- removido viraria um número sem dono.
  admin_id     INTEGER,
  admin_email  TEXT    NOT NULL,

  -- O QUÊ.
  acao         TEXT    NOT NULL,

  -- SOBRE QUEM. O `tenant`, nunca o e-mail do cliente — mesma regra de
  -- `core/tenant.mjs`: o identificador é sorteado justamente para poder
  -- aparecer em registro sem carregar PII de titular.
  alvo_tenant  TEXT,

  antes        TEXT,
  depois       TEXT,
  contexto     TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_admin_auditoria_alvo ON admin_auditoria (alvo_tenant, timestamp);
CREATE INDEX idx_admin_auditoria_quem ON admin_auditoria (admin_id, timestamp);
