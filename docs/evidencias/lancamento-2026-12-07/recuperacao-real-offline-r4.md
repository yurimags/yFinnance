# Recuperação operacional real em destino offline dedicado — R4

**Concluída em 07/12/2026 às 20:32:41 UTC, exit 0.** O resguardo único real
de produção foi autenticado e restaurado em PostgreSQL 17.6 novo e isolado.
As 485 tabelas físicas e os resumos financeiros coincidiram com uma baseline
posterior somente leitura da origem. Nenhum dado real entrou no laboratório,
suíte, homologação, aplicação, navegador, repositório ou novo destinatário cloud.

Resultado agregado e oito tentativas recusadas preservadas:
[recuperacao-real-offline-r4.json](recuperacao-real-offline-r4.json).
A cópia original e seus hashes estão documentados em
[resguardo-producao-local.md](resguardo-producao-local.md).

## Alvo, material e isolamento comprovados

O alvo de origem foi exclusivamente o projeto `qogpfhaeqlgznkrwanjl`, banco
`postgres`, papel operacional `postgres`, pooler de sessão 5432 e CA com
fingerprint já fixado no resguardo. Sua conexão usou TLS verificado e transação
`REPEATABLE READ READ ONLY`; não houve migration, alteração de papel/grant ou
escrita na origem. A credencial veio somente da variável autorizada do arquivo
original, por seleção exata, sem emitir DSN ou senha.

Os arquivos locais `frota.yfbackup` e `papeis.yfbackup` tiveram tamanho e SHA
fixos conferidos antes da abertura e depois de cada tentativa. O kit DPAPI do
operador foi aberto em memória; somente `dados` e `indice` seguiram por stdin
ao helper. Senhas runtime/provisionador não foram usadas. AES-GCM foi
autenticado nos escopos originais; arquivo nativo e globais circularam somente
em memória e stdin. Nenhum dump nativo em claro foi gravado no host.

O motor de recuperação foi Linux, em imagem oficial imutável:

`postgres@sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929`

Container e volume receberam UUID novos e label exclusivo
`yf.execucao=recuperacao-real-20261207`, sem reutilizar qualquer recurso do
laboratório. As guardas verificaram `network=none`, zero portas publicadas,
`listen_addresses=''`, zero bind mounts do host, rootfs somente leitura,
processo PostgreSQL como usuário do sistema `postgres`, `cap-drop ALL`,
`no-new-privileges` e Docker logging `none`. Havia um único volume no alvo
`/var/lib/postgresql/data` e somente dois tmpfs conhecidos, `/tmp` e
`/var/run/postgresql`. Sem conexão desse recovery a qualquer app ou suíte.

Antes de inserir dados, uma fase com root e **somente CAP_CHOWN** preparou o
volume novo vazio como UID/GID 999, modo 0700. Depois, o servidor rodou sem
capabilities adicionais. Metadados/resultados no Windows ficaram em pasta
nova de LocalAppData, fora do Git, com ACL protegida do usuário e SYSTEM.

## Restauração e verificações efetivamente realizadas

O TOC exigiu os mesmos **485 TABLE DATA** e o DDL das extensões `pgcrypto` e
`unaccent`. Os globais sem PASSWORD foram aplicados com `ON_ERROR_STOP`; o
arquivo custom foi restaurado com `--single-transaction --exit-on-error`.
Não se ignorou um erro de SQL nem se usou `--enable-row-security`.

| Verificação | Resultado |
| --- | --- |
| Tabelas/linhas físicas restauradas | 485 / 52.015 |
| HMAC de todas as linhas físicas, por tabela | 0 tabelas divergentes |
| Views cifradas/linhas autenticadas integralmente | 395 / 51.838 |
| Tenants inventariados | 25 |
| Saldos/faturas comparados | 25 / 12 |
| Resumos e totais financeiros por HMAC | 0 tenants divergentes |
| RLS com escopo inválido | 485 tabelas, 26 escopos: 25 tenants e registro, sem linhas acessíveis |
| Estrutura de relações, views, RLS, policies, constraints e ACL | Igual à baseline |
| Papéis e memberships, nomes/flags normalizados | Iguais à baseline; sem exportar senhas |
| Owner/permissões de DATABASE no destino | Reconstituídos do catálogo somente leitura da origem e conferidos |
| Extensões recuperadas | pgcrypto 1.3, unaccent 1.1 |
| Remoção de acentos e busca FTS | Aprovadas |
| Índices inválidos | 0 |

Cada linha física foi serializada e autenticada no servidor por HMAC com
chave aleatória efêmera do ensaio; somente contagens e HMACs saíram das
consultas. As views cifradas foram integralmente percorridas como `yf_runtime`,
com escopo correto e chaves locais à transação, autenticando os envelopes e
a leitura do conteúdo. Consultas com escopo incorreto percorreram as tabelas
de todos os schemas e retornaram zero. Valores de saldos/faturas e seus totais
foram comparados por HMAC, sem emitir montantes, nomes, e-mails ou documentos.

A baseline da origem foi concluída às **20:29:09.904 UTC** e pertence a uma
transação repetível posterior ao dump. O snapshot original do resguardo já
estava encerrado e não tinha um resumo financeiro salvo. Portanto, este ensaio
não inventa igualdade com um resumo daquele instante: demonstrou igualdade
com a leitura posterior, incluindo as 485 tabelas. Se houvesse alteração entre
os instantes, a divergência seria reportada, sem ser ocultada como sucesso.

Quatro dos 25 tenants já não tinham `v_saldos` nem `v_faturas` **na origem**;
isso foi inventariado antes de criar o destino. Foram comparadas todas as
views financeiras dos 21 schemas que as possuem, e a ausência dos quatro
schemas parciais também foi preservada pela comparação estrutural. Não se
criou view, completou schema parcial ou removeu dados para obter igualdade.

## Impedimentos reais encontrados e resolvidos

As oito recusas anteriores permaneceram nos resultados privados e no JSON
agregado. Nenhuma delas foi reclassificada como aprovação. Todas reconferiram
os dois GCM e os 32 históricos com os mesmos hashes.

1. Duas tentativas pararam na baseline, antes de criar destino, porque a
   consulta pressupunha views financeiras em todos os tenants. A segunda
   isolou SQLSTATE 42P01 no ordinal 9. O inventário explicitou os quatro
   schemas parciais, mantendo a comparação de todos os objetos existentes.
2. Uma guarda recusou a representação de tmpfs do Docker Desktop: nessa
   instalação os dois tmpfs aparecem em `HostConfig.Tmpfs`, e `Mounts` traz
   somente o volume. Uma reprodução com container novo **vazio**, sem material
   real, confirmou isso. A guarda passou a exigir os alvos/opções exatos em
   HostConfig, sem aceitar binds ou mounts adicionais. O probe foi removido.
3. Duas tentativas de globais recusaram uma membership, SQLSTATE 42501,
   linha 118: grant de infraestrutura `anon` a `authenticator`, atribuído a
   `supabase_admin`. Na origem, esse último é o bootstrap de OID 10; no initdb
   padrão ele se tornava apenas outro SUPERUSER, o que não é equivalente para
   a regra de grantor do PostgreSQL 17. O novo cluster foi inicializado com a
   identidade de bootstrap confirmada por leitura, preservando os grantors e
   opções originais. Removeu-se apenas seu CREATE duplicado; os ALTER e as
   demais declarações foram aplicados. `postgres` foi recriado com seus
   atributos originais. Não se reescreveram memberships para um grantor
   diferente nem se ampliaram privilégios na origem.
   [Regra oficial de GRANTED BY e bootstrap](https://www.postgresql.org/docs/17/sql-grant.html).
4. Três tentativas chegaram ao nativo. A primeira registrou a recusa genérica;
   a repetição diagnosticou `ALTER TABLE` limitado por `temp_file_limit=0`.
   Mesmo elevando exclusivamente a memória de sort/manutenção a 128 MiB,
   outra tentativa recusou no mesmo limite. Com alinhamento da coordenação,
   **somente o pg_restore** recebeu até 256 MiB temporários. Ele não recebeu
   as chaves da aplicação e operou as tabelas físicas cifradas/identificadores.
   O servidor permaneceu em volume novo 0700, sem rede ou logging. As
   consultas posteriores que decifram conteúdo voltaram a `READ ONLY` e
   `temp_file_limit=0`, com memória de trabalho de 128 MiB.

Na execução aprovada, `pg_stat_database` mostrou **30 arquivos temporários,
9.773.056 bytes**, aproximadamente 9,32 MiB. O catálogo confirmou zero
tablespaces externos, `temp_tablespaces=''` e `data_directory` no único volume
guardado. O total de temporários permaneceu igual durante a validação; não
houve spill adicional das consultas decifradas. Os temporários do PostgreSQL
usaram o tablespace padrão no volume guardado; não havia bind do host.
Nenhum temporário foi copiado ao host. Cgroup limitou o container a 1.536 MiB
e duas CPUs.

## Preservação, duração e limites da prova

O helper confirmou os UUIDs, nomes e labels antes de remover **somente** o
container e o volume recém-criados. Depois do resultado, o inventário do
Docker para esse label retornou **zero containers e zero volumes**. Os
resguardos reais não foram removidos, rotacionados ou sobrescritos:

- frota: 78.852.061 bytes; SHA256
  `ff2dcbf0cad645b8609461a5a825fd524f59e5c12b7d8db68b88a7950d8e125d`;
- papéis: 11.740 bytes; SHA256
  `829789df592aa6cad579aa446ef75435bee1b821917fd07793a3e86997b0a4d4`;
- 32 resguardos históricos: mesmos tamanhos/SHA já registrados, sem alteração
  de permissões.

Uma conferência adicional individual das ACLs confirmou exatamente usuário e
SYSTEM, FullControl, nos **dois arquivos GCM novos**. Nos **32 históricos**, a
ACL preexistente herdada inclui também Administradores locais: três regras
FullControl, sem outro principal retornado. Essa diferença foi registrada;
nenhuma ACL histórica ou owner foi alterado. O helper exigiu a pasta nova
protegida para o resguardo e os metadados desta execução; não se extrapolou
essa proteção para afirmar que os históricos tinham a mesma ACL restrita.

A execução aprovada levou **234.777 ms**, incluindo baseline, inicialização,
restauração e verificações. Não é RTO prometido nem benchmark da aplicação.
Ela começou depois de concluída a suíte integral coordenada, para preservar
as medições de performance; CPU/laboratório foram liberados às outras frentes
após a remoção dos recursos exclusivos.

Os helpers ficaram **ignorados**, sem alterar fontes/testes/configs versionados:
`.vercel/recuperacao-real-r4.mjs` (SHA256
`7c84765f428d76bb8661bd435dad32193cbe9b8c5e1fc0de95cac7268edf4aa7`)
e `.vercel/recuperacao-real-r4.ps1` (SHA256
`5ee47a1fe9aa5e6ea492d5e48ee58ef114796223ac9648452f5dbdff2d33bc84`).
Não contêm as chaves ou credenciais; recebem material somente na execução.

Esta prova recuperou dados reais em um motor Linux dedicado e confirmou
integridade funcional. A abertura do material **ainda usou o DPAPI do perfil
Windows original**: não prova um cofre real independente, frase preservada,
recuperação da conta/MFA ou acesso após perda desse perfil. A ACL de DATABASE
foi conferida/reconstituída da baseline atual; não se declarou provado que o
arquivo nativo, sozinho, carrega todo o contexto de um novo provedor. As senhas
dos papéis não estão nos globais por desenho; autenticação LOGIN com novas
credenciais não foi objeto do ensaio offline, que usou socket local e SET ROLE.

Rotina recorrente, quota privada, recebimento de alertas e custódia portátil
real permanecem portões próprios, documentados em
[destino-resguardo-gratuito-r4.md](destino-resguardo-gratuito-r4.md).
Nenhum desses portões foi declarado concluído por esta restauração.
