# Segurança de ambiente Netlify

07/12/2026. Alteração local autorizada, sem criação de site, deploy, push,
produção, leitura de segredos ou cobrança.

## Contrato

`NETLIFY=true` ou `NETLIFY=1` identifica a plataforma. `CONTEXT` e
`YF_AMBIENTE` são obrigatórios; valores desconhecidos, ausência de ambiente ou
marcadores simultâneos Netlify/Vercel recusam a configuração. `CONTEXT` sem
identificação Netlify também é recusado. Não se infere o ambiente financeiro
pelo nome do site, domínio ou branch.

| CONTEXT | YF_AMBIENTE permitido | Stripe |
| --- | --- | --- |
| production | homologacao | test |
| production | producao | live |
| deploy-preview | homologacao | test |
| branch-deploy | homologacao | test |

Sites separados de homologação e produção podem publicar ambos no contexto
`production`. O site de homologação mantém `YF_AMBIENTE=homologacao` e chaves
Stripe test; um preview/branch não pode declarar produção financeira.

Em **todos** os contextos Netlify são obrigatórios:

- `YF_SEGREDO_ACCESS` compartilhado entre instâncias, com mínimo e separação
  do segredo de provisionamento já exigidos pelo app;
- `YF_PG_CA`, TLS com verificação de certificado e descarte dos parâmetros da
  URL que poderiam desativar ou substituir o TLS;
- `YF_CHAVES_DADOS`, `YF_VERSAO_CHAVE_DADOS` e `YF_CHAVE_INDICES` válidas;
- `YF_DATABASE_URL_PROVISIONAMENTO`, sem fallback para a conexão runtime;
- verificação no boot de `current_user=session_user=yf_runtime` na conexão de
  execução e `yf_provisionador` na conexão de DDL, sem superusuário,
  BYPASSRLS ou CREATEROLE, além dos privilégios mínimos de exclusão já conferidos.

`YF_DEV_LOOPBACK_HTTP=1` é recusado. As regras existentes de Host/Origin HTTPS,
segredos do Stripe e mínimo de acesso continuam. As exigências da Vercel em
produção e o contrato existente do Preview não foram relaxados.

O helper novo `src/core/ambiente-hospedado.mjs` centraliza a identificação e a
condição de proteção obrigatória. `modo.mjs`, `tls-pg.mjs`, `conexao.mjs` e o
bloco de proteção no `api/proxy.mjs` usam esse contrato. A função de nome
histórico `verificarPapeisDeProducao` também verifica a homologação Netlify.
Não há nova chave no objeto retornado por `configHospedado`.

## Provas sem banco

```powershell
node --test tests/netlify-seguranca.test.mjs
```

RED antes da implementação: **0/5 passaram**, cinco falhas que mostraram
aceitação de ambiente indefinido, Stripe trocado, segredos ausentes, exceção
HTTP e ausência da verificação dos papéis. [TAP RED](netlify-seguranca-red.tap).

```powershell
node --test tests/netlify-seguranca.test.mjs tests/segredo-access.test.mjs
```

GREEN: **14/14 passaram**, zero falhas/skips. O teste de papéis instrumenta o
pool sem abrir rede; comprova a execução das consultas, recusa de papel/sessão
incorretos e de BYPASSRLS/SUPERUSER/CREATEROLE, recusa de privilégio ausente e
recusa do fallback de provisionamento. As provas existentes de segredo entre
instâncias continuam passando. [TAP GREEN](netlify-seguranca-green.tap).

```powershell
node --test --test-name-pattern='URL não desliga TLS|PORTÃO: cada chave|exceção.*HTTP|loopback' tests/tls-pg.test.mjs tests/entrypoint-hospedado.test.mjs tests/local.test.mjs
node --test tests/await-esquecido.test.mjs
```

Compatibilidade: **4/4 passaram**, zero falhas/skips, incluindo repasse real da
configuração nos entrypoints e proteção TLS já existente. Portão de Promises:
**8/8 passaram**. [Compatibilidade](netlify-compatibilidade.tap),
[Promises](netlify-await.tap). Verificações sintáticas e `git diff --check` passaram.

Essas provas não conectam aos papéis de um projeto Netlify: os privilégios e a
CA reais serão conferidos pelo mesmo portão obrigatório no boot. A integração
com o adaptador Netlify e a suíte completa ficam sob o root após a consolidação.

## Adendo — Vercel com site isolado de homologação

A nova homologação Vercel pode usar o contexto de publicação `production` sem
usar produção financeira. `YF_AMBIENTE=homologacao` declara essa intenção;
`protecaoHospedadaObrigatoria` continua verdadeira por `VERCEL_ENV=production`,
independentemente da escolha financeira. Portanto CA, cifra e papéis mínimos
continuam obrigatórios no boot. Nenhuma proteção de Preview foi desligada.

| VERCEL_ENV | YF_AMBIENTE | Stripe |
| --- | --- | --- |
| production | ausente | live (padrão anterior) |
| production | producao | live |
| production | homologacao | test |
| preview | ausente ou homologacao | test |
| development | ausente ou homologacao | test |

Preview e development recusam `YF_AMBIENTE=producao`; contexto e ambiente
explicitamente inválidos são recusados. Uma declaração explícita exige
`VERCEL_ENV` conhecido. O caso legado `VERCEL=1` sem contexto nem ambiente
continua compatível, sem introduzir inferência financeira nova.

A conferência de Stripe usa o ambiente financeiro resolvido, tanto no modo de
cadastro quanto no modo de assinante único. Não se pode escapar do modo test
removendo `YF_URL_CADASTRO`. As exigências Netlify descritas acima permanecem.
Esta etapa alterou somente o helper de ambiente, `modo.mjs` e os testes; não
alterou adaptador, `api/proxy.mjs`, pacote, arquivos privados, configurações
remotas ou banco.

RED específico: três regressões novas falharam e seis checks passaram. A
configuração anterior exigia live no cadastro do contexto production, ignorava
ambiente explícito inválido e não resolvia Preview como homologação.
[TAP RED Vercel](vercel-homologacao-red.tap).

```powershell
node --test tests/netlify-seguranca.test.mjs tests/segredo-access.test.mjs tests/netlify-adaptador.test.mjs
```

GREEN: **21/21 passaram**, zero falhas/skips, 282 ms. Inclui homologação no
contexto production com e sem cadastro, recusa de live/test trocados, defaults
sem variável explícita, ambiente inválido, CA/cifra obrigatórias e execução do
preflight dos dois papéis com rejeição de BYPASSRLS. O pool foi instrumentado
sem rede, como no ensaio Netlify. [TAP GREEN Vercel](vercel-homologacao-green.tap).

Os quatro checks selecionados de compatibilidade de TLS, loopback e repasse do
entrypoint passaram novamente, assim como os oito checks do portão de Promises.
[Compatibilidade Vercel](vercel-homologacao-compatibilidade.tap),
[Promises Vercel](vercel-homologacao-await.tap). Nenhuma suíte ampla ou banco foi
executado nesta alteração. A confirmação remota dos papéis Neon está na
[evidência R3](neon-homologacao-r3.md), anterior a esta mudança de configuração.
