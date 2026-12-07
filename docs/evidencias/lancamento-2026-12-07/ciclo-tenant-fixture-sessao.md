# Fixture de ciclo com sessão real — 07/12/2026

A execução integral inicial registrada em
`suite-2026-12-07T15-53-27-674Z.tap` foi interrompida pelo coordenador e não
representa uma suíte concluída. Antes da interrupção, o caso de cache miss e
exclusão com runtime de uma conexão falhou: o processo filho chamava diretamente
o manipulador `DELETE /api/assinante` sem a identidade que o middleware HTTP
fornece. A guarda nova de direitos recusou a ausência de `sub`/família. O erro
estava na fixture privilegiada, não foi corrigido afrouxando a guarda.

Alterado somente `tests/ciclo-tenant.test.mjs`:

- O processo filho cria o titular Beta no schema sintético real com
  `auth.registrar_`, confere a senha com `auth.autenticar` e cria uma sessão
  persistida por `auth.abrirSessao` com vínculo ao tenant Beta.
- Confere o token assinado por `verificarAccess`, compara `sub` com o usuário
  autenticado e `ten` com Beta, exige `sessaoDeAccessAtiva === true` e verifica
  que a mesma assinatura é recusada quando o tenant esperado é Alfa.
- Só essa identidade verificada é passada ao manipulador direto. Nenhuma claim
  ou família foi inventada para satisfazer a checagem.
- A barreira, o processo isolado, `YF_PG_POOL_MAX=1`, o deadline de 30 segundos,
  a coordenação por promessa/`waitingCount`, o teste de conexão livre e o JSON
  esperado foram preservados. A fixture não passou a ser um teste HTTP;
  sua finalidade continua sendo coordenação e ausência de empréstimo recursivo.

A busca por `.manipular` nos testes não encontrou outra chamada direta de DELETE
do assinante. As chamadas diretas de operador, logout e parcelamento têm outros
contratos e não foram alteradas. Cobertura HTTP e código de produção permaneceram
intactos.

Após a confirmação do coordenador de que a execução integral havia encerrado e
seus processos não estavam ativos, foi executado:

```powershell
node --import=./tests/setup.mjs --test --test-concurrency=1 tests/ciclo-tenant.test.mjs
```

Resultado: **5/5 passaram**, zero falhas/skips, **16,0 segundos**. O caso do
runtime de uma conexão passou em 2,0 segundos e conservou as asserções de Alfa
preservado, Beta removido e ausência de registro de Beta. Saída:
[ciclo-tenant-fixture-sessao.tap](ciclo-tenant-fixture-sessao.tap).
`git diff --check` do teste não encontrou erro. Nenhum dado de produção,
credencial real, serviço pago ou mensagem externa integrou esta validação.
