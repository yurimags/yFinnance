# Início R6: HTTP 504 reproduzido com dados mínimos

Fonte confirmada pelo root antes do ensaio:
`6933768d8d15dcc11c024a553b9e45c7f40b9750`.
Netlify `6b171ad1ac51723152a764b3`;
Vercel homolog `dpl_J5M8tiaXVWjokfDPZuGP8rheL1bs`.
Nenhuma alteração de fonte, prazo ou limite durante esta investigação.

## Método e isolamento

Somente a fixture autorizada **teste-http-r5-mxdq9yvm-950349-a**, usuário 1,
plano Essencial com cortesia e poucos lançamentos. Não é o tenant de 50 mil
linhas. Projeto/store/endpoint/banco/papel e identidade exata da fixture foram
conferidos; Stripe customer/subscription ausentes. Credenciais foram lidas do
arquivo ignorado com ACL, mas os tokens/cookies nele guardados não foram usados.
O ensaio fez login novo e logout somente dessa nova família em cada provedor.
Nenhum cookie do navegador, payload financeiro ou segredo foi persistido.

Foi usado **criarLeitorResumo real**, importado de resumo-dados.js: base
contas/categorias/estado paralelos; eu/assistente; período dezembro de 2026 com
receita, série diária, categorias dezembro/novembro, últimas três transações,
contas e orçamento em paralelo. Foram abertas duas instâncias independentes do
leitor para reproduzir abertura e nova tentativa sem cache entre telas.

O monitor SQL observou exclusivamente a chave advisory `ciclo-tenant:` da
fixture exata. Registrou PID, concessão/espera e wait_event, sem query texts,
parâmetros ou atividade de outros tenants.
O lock identifica o tenant, não a origem HTTP de cada PID: outras operações
autorizadas na mesma fixture podem compor a fila. A correlação individual depende
dos logs por request ID; não se atribuem todos os waiters apenas ao leitor.

## Netlify: falha reproduzida

[Trace completo](inicio-hospedado-r6-netlify.json).

Primeira abertura: **falhou após 30.413 ms**, com GET /contas recebendo
**HTTP 504**, content-type text/html, em **30.406 ms**.

- Início: **2026-12-07 20:51:10.707 UTC**.
- x-nf-request-id: **01M994CP0KPKN8J9KS4NMRS5RY**.
- Corpo: HTML com título **Inactivity Timeout** e descrição
  **Too much time has passed without sending any data for document.**
- Server-Timing ausente nessa resposta de erro.

Outros pedidos da mesma abertura chegaram com 200, mas demoraram:

| Pedido | HTTP, ms | Contexto, ms | Rota, ms | x-nf-request-id |
| --- | ---: | ---: | ---: | --- |
| Transações dezembro, limite 3 | 26453 | 6938,7 | 18143,6 | 01M994CP0KXVEAKS99XSVS8YRD |
| Orçamento dezembro | 21871 | 6881,3 | 13673,9 | 01M994CP0SE25YREMS03SKRADY |
| Categorias novembro | 16797 | 6770,1 | 8679,2 | 01M994CP0CEK5X1C57PJDJQRY7 |

Na preparação da base, estado também levou 23637 ms
(contexto 6792,5/rota 15496,0), ID **01M994BTMA39K2MPDCCB071R6D**.
Segunda abertura passou, mas levou **16725 ms**; houve outra instância nova
no relatório de receita (contexto 6701,3 ms). Logout próprio respondeu 200.

O monitor obteve **94 amostras com locks**, 77 ocorrências de espera,
**até quatro waiters simultâneos** na chave exata e **16762 ms de espera
advisory observada**. As esperas foram vistas de 20:51:20.922 a
20:51:51.151 UTC. Waiters tinham wait_event_type Lock / wait_event advisory.

Isso comprova a fila de ciclo de tenant durante a abertura e o timeout HTTP
real. Os logs do provedor devem ser correlacionados pelos IDs; a ausência de
erro no console do navegador ou no filtro de logs não torna o 504 inexistente.
O trace não permite atribuir a duração inteira à fila nem identificar o trecho
interno de cada preparação. Não se afirma uma falha intrínseca do provedor.

## Controle na Vercel

[Mesmo tenant, leitor e sessão própria](inicio-hospedado-r6-vercel.json).
Primeira abertura **1287 ms**, segunda **457 ms**, ambas corretas. Nenhum erro,
pedido individual acima de 1282 ms ou fila de ciclo observada nas amostras.
A amostragem pode não capturar locks muito breves; ausência de amostra não
significa ausência de uso do mecanismo de lock.

## Correção ainda não aplicada

Foi proposta ao root a distinção entre verificação somente leitura de schema
existente sob lock compartilhado e ciclo mutável sob lock exclusivo na mesma
chave. A proposta precisa preservar a releitura do registro, checksum/versão,
RLS/views/papéis/cifra e o bloqueio contra exclusão/recriação.
O caminho atual prepararBanco também atualiza _saude, portanto apenas trocar
o nome da função advisory não constitui uma separação correta de leitura.
Nenhum patch dessa proposta foi aplicado nesta evidência.

O root registrou também exportação R6: primeiro POST retornou 502 após
30158 ms, ID **01M994D07512YBYQ0MC3QMNJZ3**, aproximadamente 20:51:51 UTC;
tentativa posterior retornou 201 em 17673 ms, ID
**01M994HQYEY03QFQXJXEW437WN**. Esses dois registros são do ensaio do root,
não do leitor acima; a nova validação deve cobrir também exportação.
