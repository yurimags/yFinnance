# Pacote Netlify — prova local Linux

**Estado final local:** pacote regenerado após o ajuste do adaptador que deriva
o contexto da plataforma em runtime e o último congelamento dos helpers de
ambiente/modo. Importação e OCR repetidos no ZIP final, sem novas edições de
produto nesta atualização.

Prova sem deploy, sem serviço pago e sem copiar dados reais. Docker local
`node:22-bookworm-slim`, imagem fixada em
`sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`,
Node **22.23.5**, Linux x64. Todos os contêineres receberam o label
`yf.execucao=lancamento-20261207-netlify-pacote` e foram removidos ao terminar.

## Ferramentas e escopo

`npm ci` instalou as dependências de produção em Linux. Tooling separado e
ignorado: **@netlify/config 25.8.1** e **@netlify/zip-it-and-ship-it 16.7.0**.
Não foram usados CLI autenticado, token, API Netlify ou conta paga. As versões
foram fixadas; não foi feito upgrade automático sugerido pelo npm.

O stage `.vercel/netlify-prova-linux/app` recebeu apenas `src/`, `api/`,
`netlify/`, `package.json`, `package-lock.json` e `netlify.toml`. Não recebeu
`.env`, chaves, certificados privados, backups, docs ou testes. O snapshot
de **166 arquivos** foi comparado por SHA-256 com as fontes atuais e coincide.
Dependências públicas npm foram instaladas dentro desse stage; o tooling não
faz parte do ZIP.

O carregador oficial valida a configuração com `offline:true`. A ferramenta de
ZIP oficial gera o manifesto com **API v2**, **nodejs22.x**, invocação stream e
rotas **/api** e **/api/***. Ela confirma `publish=src/web`, fora do diretório de
funções. Configuração e cabeçalhos completos estão no
[`netlify-pacote.json`](netlify-pacote.json). Essas são as interfaces documentadas
por [Netlify Config](https://github.com/netlify/build/tree/main/packages/config)
e [Zip it and ship it](https://github.com/netlify/build/tree/main/packages/zip-it-and-ship-it).

## Defeito encontrado e correção

O primeiro pacote usou o TOML com `node_bundler="zisi"`. Para API v2, a ferramenta
oficial escolheu **nft**, motivo `v2-nft`, e incorporou módulos da aplicação no
entrypoint `netlify/functions/yfinnance.mjs`. Isso mudou a base de
`import.meta.url`. O roteador, originalmente em `src/http/rotas.mjs`, passou a
procurar `netlify/web/fontes` e a importação abortou com **ENOENT**, antes do
handler.

Esse primeiro ZIP tinha 47.561.492 bytes e SHA-256
`2202544102e5796dd21ea4058d9c3532fc4b4aa2fbac92f9454b1a7b6a75f3f8`.
Foi preservado localmente como
`.vercel/netlify-prova-linux/nft-falhou.zip`; seu inventário está em
[`netlify-pacote-nft-falhou.json`](netlify-pacote-nft-falhou.json). A falha foi
reproduzida do ZIP preservado, com rede desligada:
[`netlify-pacote-import-red.log`](netlify-pacote-import-red.log).

Foi alterado somente o empacotamento em `netlify.toml`: **node_bundler="none"**,
override aceito pelo schema oficial e pela API v2, mais inclusão de `api/**`,
`src/**` e dependências Linux. Foram excluídos sourcemaps e diretórios duplicados
de UI/build/tipos do PDF.js. Os módulos e sua estrutura de diretórios permanecem
originais. **API, core e adaptador não foram alterados por esta frente.**

## Pacote final e execução sem rede

| Item | Resultado |
|---|---|
| Bundler efetivo | none, motivo none-override |
| ZIP | **50.347.368 bytes**, 765 arquivos |
| Extraído | **109.297.294 bytes** |
| SHA-256 ZIP | `4c38ee68f8cdb1896836b52c3ed15d06f596d2bb34f4d94d84a14723adf3a511` |
| Migrations pelos caminhos originais | tenant 9, registro 9 incluindo 009, bootstrap 4 |
| Conteúdo OCR | worker Node, WASM, por/4.0.0_best_int, PDF.js legacy e Canvas Linux x64 GNU presentes |
| Handler original do ZIP | importou intocado; Request respondeu **503** por configuração ausente, corpo genérico |
| PNG sintético | OCR: **PADARIA TESTE**, **TOTAL R$ 28,70**, 868 ms |
| PDF digitalizado sintético | OCR com os mesmos campos, 1.441 ms; confirmado sem texto embutido |
| Rede na fase de uso | **docker --network none** |

O PDF digitalizado exercitou a renderização PDF.js e a biblioteca nativa Canvas
Linux antes do reconhecimento Tesseract. Não houve reexportação instrumentada,
patch de módulos, mock do OCR ou download de modelo durante o uso. As chamadas
vieram dos módulos originais extraídos do ZIP. A configuração sintética do
contêiner informa somente `YF_AMBIENTE=homologacao` e `NODE_ENV=production`,
deixando as credenciais ausentes. **NETLIFY e CONTEXT não foram semeados**:
o handler recebeu `Context.deploy.context=deploy-preview` como segundo argumento
da plataforma e o harness confirmou que somente então o adaptador derivou os
marcadores. Isso não depende de variáveis reservadas do build no runtime;
veja as [variáveis disponíveis nas funções](https://docs.netlify.com/build/functions/environment-variables/).

O log final está em [`netlify-pacote-offline.log`](netlify-pacote-offline.log).
O ZIP permaneceu com o mesmo SHA antes/depois da execução. A extração é limpa,
sem aproveitar arquivos de um pacote anterior. Sintaxe do harness e
`git diff --check` passaram.

## Privacidade e limites da conclusão

A inspeção do inventário e do conteúdo textual não encontrou arquivos
`.env`, chaves privadas, backups ou credenciais Stripe/webhook. O pacote foi
construído sem acesso a esses arquivos. A CDN está configurada apenas para os
**44 arquivos de frontend** em `src/web`; o teste recusa diretórios de backend,
SQL, binários nativos, WASM e configurações privadas nessa publicação. Fontes de
backend e dependências pertencem somente ao pacote privado da função.

Não houve deploy e esta prova **não certifica a execução hospedada**, conexão
com banco, TLS remoto, autenticação real, webhook, limites de upload ou timeout
remoto. O tamanho do ZIP e o manifesto ficam medidos para a validação do provedor.
O TOML não fixa região nem exige plano superior: mantém a escolha gratuita
orientada pelo titular. Região efetiva e latência até o banco precisam ser
observadas em homologação real. Os defaults e opções de região/runtime constam
na [configuração oficial de funções](https://docs.netlify.com/build/functions/configuration/).

## Reprodução

Na raiz do repositório, com Docker local e a imagem fixada já disponível:

```powershell
node infra/provar-pacote-netlify-local.mjs --preparar
node infra/provar-pacote-netlify-local.mjs --empacotar
node infra/provar-pacote-netlify-local.mjs --importar
node infra/provar-pacote-netlify-local.mjs --usar-offline
```

`--preparar` acessa apenas npm para dependências; empacotamento, importação e
OCR usam rede desligada. `--tudo` executa essas fases em sequência. A reprodução
da falha antiga, quando o ZIP preservado está presente no stage, usa
`--reproduzir-falha`. O harness não lê `.env`, não transmite dados reais, não cria
recursos remotos e não faz deploy. O artefato final fica no stage ignorado;
inventário, hashes e resultados ficam nesta evidência.
