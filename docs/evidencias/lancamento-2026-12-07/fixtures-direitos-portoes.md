# Portões atualizados após exportação protegida e direitos

## Falha preservada

A execução integral `suite-2026-12-07T16-04-37-580Z.tap` terminou com 1.284 testes, 1.281 aprovados, três falhas e nenhum ignorado. Duas falhas pertenciam às fixtures aqui corrigidas; a terceira, de desempenho, é tratada em outra frente. Não se reclassifica essa execução como aprovada.

- `multiassinante.test.mjs`: o recíproco de entitlement incluía as quatro exceções autenticadas de direitos introduzidas no ADR-0072 e esperava 402 delas.
- `vazamento-erro.test.mjs`: o medidor de um único salto perdeu as duas exportações legadas após a extração de `exportacao-protegida.mjs`; encontrou três rotas onde o portão esperava cinco. A extração não retirou essas rotas do produto.

## Correção restrita aos testes

Em `multiassinante.test.mjs`, a lista esperada contém literalmente `DELETE /api/assinante`, `GET /api/direitos`, `GET /api/direitos/exportar` e `POST /api/direitos/solicitacoes`. A igualdade exata com `DIREITOS` impede ampliar a exceção financeira pelo próprio código de produção. As quatro chaves devem existir em `ROTAS` e continuar fora de `SEM_TOKEN`. O recíproco HTTP usa cadastro/login e sessão persistida reais: sem token exige 401; com sessão do próprio cancelado exercita os GETs 200 e as guardas de corpo 400 de POST/DELETE. Os controles financeiros `/api/contas`, `/api/transacoes` e `POST /api/exportar` permanecem explicitamente no conjunto que deve responder 402.

Em `vazamento-erro.test.mjs`, a análise direta existente é complementada apenas no teste pela aresta verificada no fonte `api → exportacao-protegida → backup`, sem alterar ferramentas ou produção. O inventário nominal conserva os cinco caminhos antigos e inclui `GET /api/direitos/exportar`, totalizando seis. Se uma rota direta ou delegada crescer ou desaparecer, a igualdade do inventário falha.

A fixture própria faz nove chamadas HTTP autenticadas sob dois diretórios transformados em arquivos, ambos criados em seu `mkdtemp`; nenhum diretório padrão ou volume existente é removido. O fluxo prova os seis caminhos, com exportação normal 201, retenção de ativo 403, retenção de cancelado dentro do prazo 200, exportação normal de cancelado 402, direitos 200 e exclusão real apenas do tenant sintético ao final. As exportações bem sucedidas precisam conter uma conta previamente criada pela fixture. A exclusão exige sessão real, frase e tenant corretos, retorno de exclusão e ausência posterior tanto no registro como no banco. O detector de caminhos é aplicado a sucesso e erro, contra as raízes efetivas do código e da fixture, com controle positivo. Os dois módulos novos também entram na varredura estática que impede outro corpo de erro serializando `message` cru.

A classificação conceitual continua a mesma: alcançar um módulo que importa `fs` não prova que a função de exportação toca disco. Os sucessos sob diretórios quebrados são evidência dessa distinção, não falhas de disco fabricadas.

## Verificação

- `node --check` dos dois arquivos: concluído sem erro.
- Após liberação explícita do PostgreSQL pelo ensaio de desempenho, execução focada serial dos dois arquivos: **33 testes aprovados, zero falhas, zero cancelados, zero ignorados, 36.224 ms**, exit code 0. TAP preservado em [fixtures-direitos-portoes.tap](fixtures-direitos-portoes.tap).
- Comando executado: `node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test --test-concurrency=1 --test-reporter=tap tests/multiassinante.test.mjs tests/vazamento-erro.test.mjs`.
- O novo inventário de seis caminhos foi também executado isoladamente sem PostgreSQL; retornou exatamente a lista nominal esperada. `git diff --check` dos dois testes: sem erro.

Nenhum fonte de produção, limite, skip, README, migração, credencial ou recurso externo foi alterado nesta correção.
