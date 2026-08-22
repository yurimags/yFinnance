-- ===========================================================================
-- OS BYTES DO EXTRATO, dentro do Postgres — a religação da importação.
--
-- ⛔ POR QUE ESTA TABELA EXISTE, e o que ela revoga.
--
-- O ADR-0062 DESLIGOU três rotas de importação porque elas liam o arquivo de um
-- diretório do servidor, e uma função Vercel não tem disco entre requisições. A
-- decisão de desligar estava certa; o que faltava era escolher onde os bytes
-- passam a morar.
--
-- Escolhido: `bytea` no próprio Postgres. A razão é a **regra 8** — uma
-- dependência de NPM, exatamente `pg`. Vercel Blob, S3 ou Supabase Storage
-- exigiriam um cliente novo, e portanto um ADR revogando aquela regra, para
-- comprar uma capacidade que este produto não precisa ter: os arquivos são
-- pequenos, vivem poucos dias e nunca são servidos ao público.
--
-- ⚠️ E o `bytea` traz de graça o que um armazenamento externo cobraria caro
-- aqui: os bytes de um assinante nascem DENTRO do schema dele, então o
-- isolamento do ADR-0041 vale para eles sem uma linha de código a mais, o
-- `pg_dump --schema` do resguardo já os leva junto, e a exclusão de retenção
-- (`drop schema … cascade`) já os apaga. Um bucket externo teria de repetir as
-- três coisas, e cada repetição é uma chance de esquecer uma.
--
-- ===========================================================================
-- ⛔ O PRAZO DE VIDA, e por que ele é uma COLUNA e não uma constante
-- ===========================================================================
--
-- Estes bytes são uma PONTE, não um arquivo. Eles existem para atravessar
-- quatro requisições — `upload` → `inspecionar` → `previa` → `confirmar` — e
-- depois disso o produto não precisa mais deles: o que vale são os lançamentos,
-- e o `desfazer` de um lote usa `lotes_importacao`, nunca o conteúdo original.
--
-- O prazo é **30 dias**, e ele é generoso de propósito: dá margem para refazer
-- uma importação que deu errado e para investigar uma queixa de "isto importou
-- torto" com o arquivo real na mão.
--
-- ⛔ `expira_em` é COLUNA e não uma constante no código de uma varredura, e a
-- diferença importa: com a data na linha, mudar o prazo no futuro não reescreve
-- o destino dos arquivos que já existem, e qualquer um consegue responder
-- "quando isto sai daqui?" olhando a linha. Uma constante em JS deixaria a
-- resposta dependendo de qual versão do código rodar a varredura.
--
-- ⚠️ Sem varredura o banco de todo assinante cresce sem teto — é a razão de o
-- prompt da Fase R exigir que o prazo fosse DECIDIDO, e não deixado implícito.
-- ===========================================================================

create table arquivos_importados (
  arquivo_id     bigint generated always as identity primary key,

  -- ⛔ O nome é do CLIENTE, e por isso é dado e nunca caminho. Ele existe para
  -- aparecer na tela ("Importando extrato-janeiro.ofx") e para virar
  -- `lotes_importacao.arquivo`. Nada neste app o resolve contra um sistema de
  -- arquivos, porque não há sistema de arquivos — e a barreira contra `../`,
  -- byte nulo e barra vive no parser de multipart, ANTES de a string chegar
  -- aqui.
  nome           text    not null check (length(nome) between 1 and 255),

  -- O `Content-Type` que o cliente DECLAROU. Guardado para diagnóstico e nunca
  -- para decisão: quem descobre o formato de verdade é `inspecionar`, olhando
  -- os bytes. Confiar nesta coluna seria deixar o cliente escolher o parser.
  tipo_declarado text    not null default '' check (length(tipo_declarado) <= 255),

  -- ---------------------------------------------------------------------------
  -- ⛔ O TETO DE TAMANHO MORA NO BANCO, e não só no parser.
  --
  -- 10 MiB = 10.485.760 bytes. Um OFX de anos inteiros, um CSV de extrato ou um
  -- PDF de fatura cabem com folga larga; o teto existe para que um cliente —
  -- ou um bug — não encha o schema de um assinante com um arquivo só.
  --
  -- ⚠️ O parser de multipart recusa antes, com 413, e sem ler tudo na memória.
  -- Este CHECK é a SEGUNDA cinta, e ele é o que continua valendo se alguém um
  -- dia inserir por outro caminho que não a rota.
  -- ---------------------------------------------------------------------------
  bytes          integer not null check (bytes > 0 and bytes <= 10485760),

  conteudo       bytea   not null,

  -- ⛔ A invariante que impede a linha de mentir sobre si mesma: o tamanho
  -- declarado é o tamanho real. Sem ela, `bytes` viraria um número que alguém
  -- escreveu e ninguém confere, e o teto acima passaria a valer sobre a
  -- afirmação em vez do fato.
  constraint arquivos_importados_tamanho_confere
    check (octet_length(conteudo) = bytes),

  -- O mesmo hash que `lotes_importacao.hash_arquivo` guarda, e é por ele que
  -- reimportar o mesmo extrato não duplica lançamento.
  --
  -- ⚠️ NÃO é UNIQUE, de propósito: enviar o mesmo arquivo de novo é legítimo
  -- (uma prévia que se quer refazer, um lote desfeito que se quer repetir), e
  -- quem impede a DUPLICAÇÃO é o `hash_dedupe` por lançamento, não este.
  hash_arquivo   text    not null check (length(hash_arquivo) between 16 and 128),

  recebido_em    text    not null,

  -- Ver o bloco do prazo de vida, acima.
  expira_em      text    not null,

  constraint arquivos_importados_expira_depois
    check (expira_em > recebido_em)
);

create index idx_arquivos_importados_hash  on arquivos_importados (hash_arquivo);
create index idx_arquivos_importados_prazo on arquivos_importados (expira_em);

comment on table arquivos_importados is
  'Os bytes de um extrato enviado, entre o upload e o confirmar. Ponte, não '
  'arquivo: cada linha carrega a PRÓPRIA data de expurgo em expira_em.';

comment on column arquivos_importados.tipo_declarado is
  'O Content-Type que o CLIENTE declarou. Diagnóstico, nunca decisão — quem '
  'descobre o formato é inspecionar, olhando os bytes.';
