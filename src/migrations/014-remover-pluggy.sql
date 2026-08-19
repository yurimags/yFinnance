-- 014-remover-pluggy.sql — Fase L: a Pluggy sai do produto, inclusive do schema.
--
-- A integração em si já tinha saído na Fase 7, quando o dono pediu para
-- desfazer a conexão com o banco: sumiram o módulo que falava com
-- `api.pluggy.ai`, as rotas e o que `GET /api/estado` expunha. Sobraram três
-- tabelas vazias, três linhas de `configuracoes`, e uma seção de README
-- descrevendo um botão "Conectar banco" que não existe mais em `src/web/`.
--
-- O dono decidiu na Fase L que não haverá integração com a Pluggy neste app.
-- Isso torna o resíduo não uma herança inerte, mas uma PROMESSA FALSA: um
-- `pluggy_ativo` em `configuracoes` diz que existe algo para ligar, e
-- `pluggy_staging` diz que existe um lugar para onde dados iriam. Nenhum dos
-- dois é verdade, e nenhum dos dois tem código que os leia.
--
-- ## Por que uma migration NOVA, e não uma edição da 009
--
-- Migration aplicada é imutável. A 009 já rodou em todo banco que existe, e
-- `versao_schema` é a CONTAGEM de arquivos em `src/migrations/`
-- (`tests/seguranca.test.mjs`) — apagar a 009 renumeraria o schema inteiro
-- para trás e faria todo banco existente se declarar mais novo que o código.
-- A remoção é para frente: a 009 continua contando a história de que a staging
-- existiu, e esta aqui conta a de que ela saiu.
--
-- ## O que esta migration NÃO faz, e por quê
--
-- **Não mexe no CHECK de `transacoes.origem`**, que ainda aceita `'pluggy'`
-- entre os sete valores. Em SQLite, mudar um CHECK exige RECRIAR a tabela, e a
-- migration 010 já registrou essa decisão com estas palavras: *"reescrever a
-- tabela central do app para registrar por qual tela eu digitei é risco
-- desproporcional ao ganho"*. Vale igual aqui, e com menos ganho ainda: o
-- CHECK é o piso, e `ORIGENS` em `src/dominio/transacoes.mjs` é o teto. Depois
-- desta fase o teto tem seis valores e o piso tem sete — o app RECUSA
-- `origem = 'pluggy'` antes de o banco ter chance de aceitá-lo, e
-- `transacoes.criar` é o único caminho de escrita.
--
-- Medido antes de escrever esta migration, em `dados/financas.db`:
--
--   pluggy_staging 0 · pluggy_sincronizacoes 0 · pluggy_contas 0
--   transacoes com origem='pluggy': 0
--
-- Zero linhas nas três tabelas, e zero transações com a origem — o que era
-- esperado, porque o cliente da Pluggy nunca chegou a existir neste app: a
-- lista de saídas de rede sempre teve três hosts, e nenhum deles é o dela.
-- **Esta migration não destrói dado de ninguém. Ela destrói uma promessa.**
--
-- A ordem do DROP segue as referências: `pluggy_staging` aponta para
-- `pluggy_sincronizacoes`, então cai primeiro. Os índices caem junto com a
-- tabela; não precisam de DROP próprio.

DROP TABLE IF EXISTS pluggy_staging;
DROP TABLE IF EXISTS pluggy_sincronizacoes;
DROP TABLE IF EXISTS pluggy_contas;

-- As três linhas de `configuracoes`: `pluggy_ativo` veio da migration 002, as
-- outras duas da 009. `DELETE` nomeando as chaves, e não um `LIKE 'pluggy%'`,
-- porque uma chave futura de outro assunto que começasse com essas letras não
-- deve ser apagada por um curinga escrito hoje.
DELETE FROM configuracoes WHERE chave IN (
  'pluggy_ativo',
  'pluggy_ultima_sincronizacao',
  'pluggy_dias_janela'
);
