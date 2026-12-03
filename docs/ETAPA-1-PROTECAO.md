# Etapa 1 — proteção do Postgres do yFinnance

## Produção em 03/12/2026

- Projeto Vercel `yurimags21/yfinnance`, domínio `yfinnance.vercel.app`, função em `gru1`.
- Supabase `qogpfhaeqlgznkrwanjl`, PostgreSQL 17.6 em `sa-east-1`. O pooler de execução usa a porta 6543 e o papel `yf_runtime`. O provisionamento usa um papel próprio. O operador usa a conexão de sessão com credencial distinta.
- 26 schemas e 482 tabelas com RLS habilitada e forçada. As 477 views da aplicação seguem as permissões de quem as invoca. Os schemas recém-provisionados recebem as políticas na mesma transação da criação.
- 393 tabelas foram convertidas e regravadas. A interface SQL mantém os tipos usados pela aplicação. A migração conferiu cada tabela e comparou os saldos e as faturas antes e depois de cifrar.
- A criptografia protege os dados na persistência. O contexto e as chaves chegam ao Postgres durante a transação. As chaves ficam na Vercel e no material local de recuperação protegido por DPAPI. A função e os utilitários de migração validam a CA do pooler.

## Resguardo e restauração

O resguardo autenticado pré-migração da frota está em `C:/Users/yuri_/AppData/Local/yFinnance/etapa-1/producao/aplicar-20261203-134627.yfbackup`. O inventário do arquivo contém 482 itens de dados. O arquivo `chaves-e-papeis.dpapi` no mesmo diretório é protegido pelo perfil Windows do operador. As permissões do diretório e o material de recuperação devem acompanhar o resguardo.

- `node src/ferramentas/proteger-frota.mjs ensaiar <resguardo>` captura a frota e testa cada schema com rollback. O modo `aplicar` usa uma transação por schema para respeitar o limite de locks do banco. Os comandos exigem o alvo explícito, `DATABASE_URL_SESSAO`, `YF_PG_CA_ARQUIVO`, as chaves e os binários PostgreSQL.
- `npm run backup` e `npm run restaurar:tenant` usam a cópia lógica autenticada por schema. Para restaurar, use a credencial do operador, as chaves da versão correspondente e a CA. O processo valida o envelope, mantém a auditoria existente e verifica as chaves estrangeiras antes do commit.
- A reversão ao código anterior exige restaurar também o esquema anterior. Em um banco isolado, valide o arquivo com `abrirBackup(texto, projeto)` de `src/core/chaves-dados.mjs`, decodifique o resultado de base64 e envie o arquivo em memória à entrada padrão de `pg_restore --single-transaction --exit-on-error`. Confira a versão, os totais e as faturas antes de qualquer troca de domínio. Se houver escritas após o corte, resguarde e reconcilie essas escritas antes da reversão.
- O formato do resguardo nativo foi restaurado em um banco local com saldos e faturas sintéticos. Cópias e WAL históricos do provedor seguem a retenção do ambiente.

## Referências

- `src/migrations-pg/bootstrap/002-papeis-e-rls.sql`, `003-cifra-dados.sql` e `004-armazenamento-cifrado-v1.sql`
- `src/migrations-pg/registro/004-dados-cifrados.sql` e `src/migrations-pg/tenant/006-dados-cifrados.sql`
- `src/core/backup.mjs`, `src/manutencao.mjs` e `tests/protecao-pg.test.mjs`

## Evidência da publicação e dos testes

- Revisão da aplicação `27e98eb`, deploy `dpl_FvwiY99a59YxL25pk3ixDK6mxoMr`. O domínio público respondeu HTTP 200 em `/`, `/api/saude` e `/api/auth/estado`. A rota de transações recusou acesso sem sessão com HTTP 401.
- Uma cópia da mesma revisão no ambiente Production, com um alias temporário e o modo de múltiplos assinantes, validou dois clientes sintéticos. Os logins, as gravações, os totais e a fatura passaram. A API rejeitou tokens trocados e o banco, com `yf_runtime`, bloqueou acesso cruzado.
- Depois de alterar um lançamento sintético e restaurar sua cópia autenticada, a API voltou a exibir os saldos de R$ 1.098,77 e R$ 2.273,22, e a fatura de R$ 43,21. O outro cliente permaneceu isolado.
- Os dados e schemas sintéticos, o alias temporário, os quatro deploys de diagnóstico e o bypass criado para os testes foram removidos. O registro voltou ao total original de quatro assinantes.
- A suíte paralela passou em 1.094 de 1.096 casos. A busca textual com 50 mil lançamentos levou 3.667 ms, frente ao limite de 3.600 ms. Os dois cenários de desempenho passaram em execução isolada.
- A varredura de respostas confirmou a ausência de caminhos internos nos corpos examinados, mas seu portão de inventário encontrou 55 rotas onde a fixture esperava 52. A mesma divergência foi reproduzida no commit anterior `bd10ac9`.
