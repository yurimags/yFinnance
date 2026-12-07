# Regressões dos portões A12

Escopo: A12-103/104/105/106/205/212 de `docs/auditoria/12-test-guard.md` e da
reavaliação. Apenas testes e esta evidência foram alterados por esta frente.
Nenhuma mudança de fonte da aplicação, README, serviço externo ou cobrança.

## Resultado por achado

| Achado | Mudança verificável | Limite preservado |
|---|---|---|
| A12-103 | O portão acompanha a cauda de chamada multilinha, instrução no corpo de for/if/while e wrappers declarados sem async que retornam transacao ou métodos do banco. Reproduziu as três ocorrências vivas da auditoria antes das correções. | Continua sendo detector estático conservador, sem análise geral de fluxo de Promises. Inferência de wrappers cobre transacao e receptores db/b/banco; não se afirma completude para wrappers arbitrários ou reexports. |
| A12-104 | Avalia os objetos de opções das chamadas reais com identidade distinta por chave. Nos dois entrypoints, remover hosts/tenant ou passar stripe como telegram reprova apesar de leituras em log. Todas as chaves atuais têm destino explícito. | Não executa callbacks de provisionamento nessa verificação. O processo real continua coberto pelos casos SUBIDA. Porta mantém a exceção Vercel documentada. |
| A12-105 | Substituiu o teste de mkdtemp por dois prepararTenant reais, sem diretórios injetados. Afirma os defaults efetivamente compartilhados e prova bytes de extrato/anexo separados nos schemas, com mesmo nome e marcadores diferentes. | Diretórios legados continuam compartilhados; não se afirma isolamento de disco inexistente. O caminho persistente de bytes é o banco. Nenhuma fonte foi mudada para inventar outra política. |
| A12-106 | Observa as linhas reais devolvidas pelo Postgres antes do map/slice do domínio. Cada página de 400 recebe no máximo 400 lançamentos. Controle positivo carrega 50.000 e tenta slice: o portão rejeita. | Mantidos 50.000 registros e todos os tetos originais. Razão de tempos fica como sinal de latência, sem alegação de provar paginação. Ensaio local não certifica latência remota. |
| A12-205 | Sonda da varredura cobre raiz do código e defaults efetivos. Caso HTTP adicional insere marcador em doTenant.dirAnexos, confirma pelo resolvedor que é o contexto do assinante e exige null na resposta do assistente. Retiradas exceção por nome igual e busca de null em comentários. | A varredura mantém o escopo explícito; não certifica todas as condições de erro. POST de direitos fica nomeado fora dela e tem teste próprio. |
| A12-212 | Observa chamada a crypto.timingSafeEqual tanto na primitiva/segredo de provisionamento quanto na requisição HTTP Telegram de segredo errado e tamanho correto, exigindo 401 e zero mensagens gravadas. | Não mede nanossegundos pela rede nem afirma ausência geral de canais laterais; prende a escolha da primitiva e seu uso no manipulador. |

Os três awaits corrigidos estão em `tests/admin.test.mjs`,
`tests/cobranca.test.mjs` e `tests/limites-texto.test.mjs`. A Promise da exclusão
concorrente fica deliberadamente em variável e tem anotação `await-ok` com a
razão; o teste continua aguardando-a depois de observar o lock.

## Provas de reprovação

O primeiro portão ampliado acusou exatamente as três formas auditadas nas
ocorrências reais: admins.criar solto, dez aplicarEvento sem await e membro de
Promise na criação de cartão multilinha. Depois das correções, passou 8/8.

Três mutações foram aplicadas apenas em memória por um carregador ESM
(`registerHooks`), sem editar `src/`. O carregador reproduzível está preservado
em `a12-carregador-mutacao.mjs`; a cópia temporária foi removida. Cada comando saiu com código 1 pela
asserção esperada:

| Mutação | Prova preservada | Falha observada |
|---|---|---|
| tokensIguais devolve a === b | `a12-mutacao-timing.tap` | primitiva substituída por igualdade comum, zero chamadas em vez de duas |
| webhook Telegram compara diretamente o segredo | `a12-mutacao-telegram.tap` | manipulador contornou a primitiva de tempo constante |
| assistente recebe ctx.dirAnexos | `a12-mutacao-caminho.tap` | marcador efetivo do tenant devolvido em vez de null |

A12-104 e A12-106 incluem suas implementações sabotadas como controles positivos
no próprio teste: ausência/troca de repasse e carregamento integral seguido de
slice, respectivamente. A12-105 corrige uma afirmação falsa da fixture; não
houve defeito de fonte novo nem mutação de banco compartilhado para demonstrá-lo.

## Validação no laboratório

Alvo único confirmado, sem senha na evidência: `127.0.0.1:55437`, banco
`yf_lancamento_sintetico`, PG com TLS preparado pelo coordenador. Schemas de
teste isolados e descartados pelas fixtures. Nenhum banco remoto foi usado.

A rodada inicial dos nove arquivos encontrou duas condições simultâneas ao
trabalho das outras frentes: registro fixo do laboratório ainda com migration
pendente e inventário não-GET recém-ampliado de 64 para 65. O coordenador aplicou
a migration do registro local para v9 após backup. O inventário foi atualizado
de forma exata: 42 cobertas preservadas, POST /api/direitos/solicitacoes nomeado
fora da varredura. Seu fluxo 200/replay é exercitado no caso A8-09 de
`tests/direitos-assinante.test.mjs`; metadados não liberam finanças suspensas.

`tests/entrypoint-hospedado.test.mjs` + `tests/vazamento-caminho.test.mjs`:
**11/11 passaram, zero falhas e zero skips**, incluindo a sonda de marcador real.
Relatório: `a12-entrypoint-caminho-verde.tap`.

`tests/desempenho.test.mjs`: **2/2 passaram**. Medidas observadas na rodada
agrupada: carga de 50.000 em 17.800 ms; primeira página em 1.157 ms; última em
990 ms; fluxo de 12 meses em 4.964 ms; invariantes em 5.014 ms. Tetos não foram
alterados. O controle positivo rejeitou 50.000 linhas antes do slice.

Demais seis arquivos tocados (`await-esquecido`, `isolamento`,
`telegram-webhook`, `admin`, `cobranca`, `limites-texto`): **97/97 passaram,
zero falhas e zero skips**, em 58.764 ms. Relatório `a12-regressoes-verde.tap`.
No total dos nove arquivos, **110 testes passaram** nas execuções descritas.
`git diff --check` não apontou erros. A suíte completa final continua sob
coordenação da frente principal, após estabilizar todas as fontes.

Esta entrega reforça os seis portões no escopo descrito; não declara lançamento
pronto nem substitui o ensaio hospedado Stripe ainda dependente da homologação.
