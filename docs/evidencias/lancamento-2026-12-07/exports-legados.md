# Exportações legadas — corrida com suspensão e logout — 07/12/2026

Achado da revisão independente da frente de cobrança: o novo endpoint de
direitos revalidava autorização antes da entrega, porém `POST /api/exportar` e
`GET /api/retencao/exportar` ainda chamavam diretamente `montarExportacao`. Uma
requisição admitida antes da suspensão ou revogação da sessão podia responder
200/201 com os dados depois do commit da perda de autorização.

## Reprodução determinística antes do corretivo

Em `tests/direitos-assinante.test.mjs`, o caso “exportações legadas revalidam
suspensão e sessão após a leitura, antes de entregar dados” usa quatro variantes:
normal/retenção, cada uma com suspensão/logout.

Uma conexão PostgreSQL separada obtém `ACCESS EXCLUSIVE` somente na tabela
física de contas do tenant sintético. A exportação é iniciada pela API real. O
teste espera a leitura bloqueada aparecer em `pg_locks`, identificada pela
relação única daquele tenant; não usa estimativa de latência. Outra conexão
commita suspensão no registro ou revogação da família da sessão no schema do
titular. Só depois a barreira da leitura é liberada.

Os **quatro cenários falharam antes do corretivo**, porque a resposta continha os
dados e status de sucesso após a mutação. Saída: [exports-legados-red.tap](exports-legados-red.tap).
Todos os dados e contas são sintéticos do laboratório PostgreSQL 17.6 TLS local;
não houve mensagem, serviço pago ou acesso a dados de produção.

## Correção

`src/dominio/exportacao-protegida.mjs` centraliza o procedimento, usado pelas três
rotas de exportação. Adquire o coordenador de ciclo do tenant antes das consultas,
confere a política específica, monta o JSON em memória, relê a política e exige a
sessão ainda ativa antes de entregar qualquer conteúdo.

- **Normal:** continua exigindo entitlement. A via de direitos para quem perdeu
  uso financeiro não transforma o endpoint normal em uma exceção.
- **Retenção:** continua restrita a cancelado dentro do prazo; não aceita ativo,
  inadimplente ou prazo vencido.
- **Suspensão:** os dois endpoints legados não aceitam protocolo como atalho.
  Autorização excepcional de segurança pertence somente ao endpoint de direitos,
  vinculado à sessão e à suspensão.
- **Sem registro:** a instância de tenant simples não ganha exigência de uma
  linha global de assinante. Conserva a sessão normal e coordena o tenant do
  contexto/schema quando disponível.
- **Pool de uma conexão:** consultas do runtime ao registro e ao tenant são
  encerradas antes de acessar outro handle; a coordenação usa o pool separado
  existente. Não há conexão runtime do registro retida durante a leitura do
  tenant, nem nova inversão de locks com exclusão.

Não houve alteração em `admin.js`, novas migrations, permissões públicas,
entitlement financeiro, formato do download ou políticas de retenção. A
autorização administrativa não passou a valer nos endpoints legados.

## Provas após o corretivo

Os quatro cenários de barreira passaram: **5/5 casos contabilizados pelo runner**
(quatro subcasos e o agrupador), zero falhas/skips, 15,0 s. Suspensão resulta em
403 e logout em 401, sem `dados` ou nome da conta na resposta recusada.
[exports-legados-green.tap](exports-legados-green.tap).

A revisão independente de cobrança leu o helper, os três chamadores, a ordem de
aquisição e os resultados vermelho/verde e não identificou outro achado material.
Essa revisão foi somente leitura e não é apresentada como execução de testes
pelo revisor. As regressões integradas e os portões de fonte estão na saída
[exports-legados-integracao.tap](exports-legados-integracao.tap): **81/81 passaram**,
zero falhas/skips, 65,5 s. Comando:

```powershell
node --import=./tests/setup.mjs --test --test-concurrency=1 tests/direitos-assinante.test.mjs tests/retencao.test.mjs tests/seguranca.test.mjs tests/await-esquecido.test.mjs tests/local.test.mjs
```

O caminho feliz da instância sem registro em `seguranca.test.mjs` continua
retornando 201 e JSON completo; os testes de retenção mantêm as recusas de estado,
prazo e tenant alheio. Os portões de `await` e `local` incluíram o novo módulo.
