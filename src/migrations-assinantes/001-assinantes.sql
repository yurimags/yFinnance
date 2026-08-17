-- 001-assinantes.sql — o registro de quem assina, e de qual tenant é de quem.
--
-- ⛔ ESTE BANCO NÃO É O BANCO DE NINGUÉM. Ele vive em `<YF_DIR_DADOS>/assinantes.db`,
-- FORA da raiz dos tenants, e o banco financeiro de cada cliente não sabe que
-- ele existe. A separação é o item 3 do ADR-0041 §4, e a razão é a regra 11 do
-- README: a assinatura do app não é transação do usuário.
--
-- Se `stripe_customer_id` morasse dentro do `financas.db` do cliente, ele
-- entraria em todo backup dele, em toda exportação JSON e — pior — ficaria a um
-- `JOIN` de distância de virar linha no extrato. O cliente veria "yFinnance
-- R$ 29,90" como despesa DELE, misturado com o mercado e a conta de luz, e o
-- fluxo de caixa somaria a mensalidade do produto ao orçamento doméstico. É a
-- mesma classe de erro da regra 3 (pagamento de fatura não é despesa nova):
-- dinheiro registrado na conta errada não dá erro, dá relatório errado.
--
-- ## O que este banco NÃO guarda, e não é esquecimento
--
--   · cartão, CVV, número, validade — nada disso chega ao app (Stripe Checkout
--     hospedado). Não há coluna para eles porque não há dado para elas;
--   · valor cobrado, moeda, nota fiscal — a fonte é o Stripe, e copiar aqui
--     criaria uma segunda fonte que envelhece na primeira alteração de preço;
--   · senha do cliente — ela vive no banco DELE, com o `scrypt` da migration
--     012, e nunca sai de lá.
--
-- O que guarda é o mínimo para responder duas perguntas, e só elas: "quem é o
-- dono deste tenant?" e "esta assinatura dá direito de acesso hoje?".

CREATE TABLE assinantes (
  assinante_id           INTEGER PRIMARY KEY AUTOINCREMENT,

  -- Minúsculas, como em `usuarios.email` da migration 012 e pelo mesmo motivo:
  -- sem normalizar, "Yuri@x.com" e "yuri@x.com" seriam dois assinantes — e
  -- portanto DOIS tenants, dois bancos, e um deles com o dinheiro do outro.
  email                  TEXT    NOT NULL UNIQUE
                                 CHECK (email = lower(email) AND email LIKE '%_@_%._%'),

  -- O diretório do cliente. A forma é a mesma de `core/tenant.mjs`, repetida
  -- aqui de propósito: o banco é a última linha de defesa, e uma constraint que
  -- confia no código de cima não é constraint. `GLOB` do SQLite não tem
  -- quantificador, então a forma é escrita como "primeiro caractere válido, e
  -- nenhum caractere inválido no resto".
  tenant                 TEXT    NOT NULL UNIQUE
                                 CHECK (
                                   length(tenant) BETWEEN 3 AND 63
                                   AND tenant = lower(tenant)
                                   AND substr(tenant, 1, 1) GLOB '[a-z0-9]'
                                   AND NOT tenant GLOB '*[^a-z0-9-]*'
                                 ),

  /*
   * O estado da assinatura. É ele — e nada mais — que decide o acesso.
   *
   * NUNCA derivado do cliente, de parâmetro de URL ou de "o checkout
   * redirecionou com sucesso". Redirect é dica de interface; a verdade é o
   * webhook, e o webhook escreve aqui.
   *
   * O CHECK é a guarda que faz o entitlement FALHAR FECHADO: estado que o
   * código não conhece não pode sequer ser gravado, então não existe linha
   * capaz de produzir "acesso por engano". Escrito em pt-BR como o resto do
   * schema; o vocabulário do Stripe (`active`, `past_due`, `canceled`) é
   * traduzido na borda, e não vazado para dentro.
   */
  estado                 TEXT    NOT NULL DEFAULT 'pendente'
                                 CHECK (estado IN ('pendente', 'ativa', 'inadimplente', 'cancelada')),

  -- Identificadores do Stripe. NULL enquanto não houver — e `UNIQUE` sem
  -- `NOT NULL` é exatamente o que se quer: o SQLite permite vários NULL num
  -- índice único, então muitos assinantes podem estar sem cliente do Stripe ao
  -- mesmo tempo, e nenhum id pode pertencer a dois.
  stripe_customer_id     TEXT    UNIQUE,
  stripe_subscription_id TEXT    UNIQUE,

  /*
   * As duas datas de negócio, decididas no ADR-0041 §5 e gravadas como INSTANTE
   * CALCULADO, não como "3" e "90" espalhados em `if`.
   *
   * `graca_ate`    3 dias após `invoice.payment_failed`. Dentro dela o acesso
   *                continua; fora, cai.
   * `retencao_ate` 90 dias após o cancelamento. Depois disso o diretório do
   *                tenant pode ser apagado — e é uma exclusão de arquivo, que
   *                é o que o ADR-0041 compra ao escolher a arquitetura A.
   *
   * Guardar o instante, e não o contador, é o que permite mudar a política sem
   * reescrever o passado: quem já está em graça mantém a data que recebeu.
   */
  graca_ate              TEXT,
  retencao_ate           TEXT,

  -- Última posição conhecida do Stripe, para descartar evento fora de ordem.
  -- O Stripe reenvia, e reenvia sem garantir ordem: um `subscription.updated`
  -- antigo chegando depois de um `deleted` não pode ressuscitar a assinatura.
  ultimo_evento_em       TEXT,

  criado_em              TEXT    NOT NULL,
  atualizado_em          TEXT    NOT NULL,

  -- Inadimplente sem prazo de graça é estado incoerente: o entitlement leria
  -- "sem data" e teria de escolher entre liberar (paga de graça) e cortar
  -- (corta antes dos 3 dias). O banco recusa em vez de deixar o código decidir.
  CHECK (estado <> 'inadimplente' OR graca_ate IS NOT NULL),
  -- Cancelada sem prazo de retenção apagaria dado de cliente sem os 90 dias.
  CHECK (estado <> 'cancelada' OR retencao_ate IS NOT NULL)
) STRICT;

CREATE INDEX idx_assinantes_estado ON assinantes (estado);
CREATE INDEX idx_assinantes_customer ON assinantes (stripe_customer_id);
