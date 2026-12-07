# R3 — Neon isolado de homologação preparado

07/12/2026. Novo recurso criado pelo root após autorização explícita do titular.
Nenhuma conexão de produção ou de outro projeto foi lida/usada. Nenhuma fonte,
`.env` padrão, configuração de deploy ou projeto existente foi alterado nesta frente.

## Alvo e resguardo

- Store: `store_VudXOn9Bhow5gb4G`; projeto Neon: `rapid-water-94447087`.
- Nome: `yfinnance-homologacao-20261207`; região `gru1`.
- Vercel: somente o novo projeto `prj_4Mfix06xkS7aw97QWWzb1tSEXfXO`, ambiente
  `development`; um único vínculo, confirmado pela API do recurso.
- Plano confirmado `free_v3`, Free, sem exigência de cartão; Auth desligada.
- Endpoint direto: `ep-square-firefly-b6ramjn4.c-2.sa-east-1.aws.neon.tech`;
  runtime usa a variante `-pooler`. Banco: `neondb`, PostgreSQL **18.7**.

Antes da primeira escrita, a consulta do catálogo confirmou **zero tabelas de
usuário**, apenas a extensão `plpgsql`. O identificador do projeto, os hosts,
o banco e o papel operador foram conferidos contra o arquivo privado e a API.
As **36 execuções mutantes** do preparo repetiram a guarda de alvo e a contagem
exata de dados de negócio: sempre zero. O histórico `_migrations` é metadado
do preparo, não cadastro de cliente.

## TLS e credenciais

TLS foi validado pelo Node com verificação de certificado e hostname habilitada.
O certificado do endpoint encadeia por Let's Encrypt YR2 até **ISRG Root X1**.
A raiz foi extraída do conjunto público confiável do Node e sua assinatura foi
conferida contra a cadeia apresentada pelo servidor. Fingerprint SHA-256:
`96:BC:EC:06:26:49:76:F3:74:60:77:9A:CF:28:C5:A7:CF:E8:A3:C0:AA:E1:1A:8F:FC:EE:05:C0:BD:DF:08:C6`.
A aplicação conecta com essa CA e `rejectUnauthorized: true`, sem exceção TLS.
A [documentação Neon](https://neon.com/docs/connect/connect-securely) recomenda
verificação completa do servidor.

Arquivos ignorados pelo Git:

- `.vercel/neon-homologacao-runtime.env`: conexões dos papéis da aplicação,
  cifra própria, índice, segredos de acesso/provisionamento e CA pública.
- `.vercel/neon-homologacao-operador.env`: conexão de manutenção separada e
  material necessário às migrations; **não é o arquivo de deploy**.
- `.vercel/neon-homologacao-ca.pem`: somente a raiz pública.

Os segredos foram gerados por `crypto.randomBytes`, com 256 bits, próprios deste
recurso. Nenhum segredo do laboratório ou de produção foi lido ou reutilizado.
Os dois arquivos privados têm herança de ACL removida e acesso somente ao usuário
atual e SYSTEM, conferido com `icacls`. Nenhum valor secreto aparece na evidência.

## Preparo e provas reais

Foram aplicados os quatro arquivos canônicos de bootstrap e as nove migrations
do registro, incluindo `007-exclusao-atomica`, `008-pedidos-operador` e
`009-solicitacoes-direitos`. Não houve alteração de SQL para acomodar o provedor.
`unaccent` e `pgcrypto` funcionaram no schema `extensions`.

Os papéis foram criados por SQL, sem associação a `neon_superuser`, e receberam
credenciais próprias. A [documentação de papéis Neon](https://neon.com/docs/manage/roles)
distingue essa criação da criação administrativa pelo Console/API.

O preflight real `verificarPapeisDeProducao()` passou com as novas conexões:
`current_user=session_user=yf_runtime` e `yf_provisionador`, respectivamente.
Ambos têm LOGIN e não têm SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB, INHERIT ou
associação a `neon_superuser`. O provisionador possui SELECT/DELETE em assinantes,
mas não INSERT/UPDATE nem leitura de admins. **11/11 tabelas físicas do registro
estão com RLS habilitada e forçada.**

Uma fixture sintética inserida pelo runtime foi lida pela view; a base guardou
BYTEA sem o texto em claro. Na mesma transação, trocar o escopo tornou o cadastro
invisível. A transação foi revertida integralmente. Nenhum titular/admin foi criado.

As nove migrations de tenant foram executadas pelo provisionador em uma transação
isolada, com cifra própria e schema temporário exclusivo. A semeadura e a conversão
cifrada passaram. O ROLLBACK eliminou o schema inteiro; foi confirmada sua ausência.
Não foi criada conta real nem feita chamada Stripe, deploy ou suíte ampla.

[Resultado estruturado e checksums](neon-homologacao-r3.json).

## Estado de entrega

Banco pronto para receber o Preview isolado de homologação. Registro na versão
**9**, sem dados de negócio ou tenant de ensaio. Falta ao root configurar o novo
Preview com o arquivo runtime e demais configurações de homologação, segredos
Stripe test e eventual acesso sintético do operador. O arquivo de manutenção
permanece separado. Nenhuma configuração de aplicativo ou publicação foi realizada
nesta frente, e nenhuma cobrança foi contratada.
