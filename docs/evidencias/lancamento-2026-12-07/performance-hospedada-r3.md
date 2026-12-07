# Desempenho hospedado R3/R4 — baseline e otimização

07/12/2026. Ensaio remoto autorizado, com dados integralmente sintéticos.
Fonte candidata pós-fix: commit **1ae68f08a13a5b58586e2e68c503e95c8814b11c**.
Nenhum segredo, token ou payload de dados financeiros foi incluído nesta evidência.

## Isolamento e método

Somente Neon `rapid-water-94447087`, store `store_VudXOn9Bhow5gb4G`, endpoint
`ep-square-firefly-b6ramjn4`, banco `neondb`. O recurso foi reconferido pela
API do provedor antes do ensaio. Cada escrita do harness verifica os arquivos
privados, projeto/endpoint/banco, papel e escopo. A limpeza também exige prefixo,
identidade exata e ausência de customer/subscription Stripe.

Foram criados exclusivamente `teste-perf-r3-mxdm1zm7-a` e
`teste-perf-r3-mxdm1zm7-b`, com cortesia legítima de um dia, sem alterar o plano
Essencial, e **50.000 lançamentos por tenant**. A carga reproduz a fixture
canônica por lotes de unnest, com cifra e RLS da aplicação. Não é importação HTTP:
o plano permanece com teto de criação/importação de 20.000. O ensaio de leitura
não certifica importação universal de 50.000 nem aumenta limites do produto.
Alfa, Beta e os demais tenants não foram acessados pelo benchmark.

O HTTP usa login real e pares concorrentes de usuários distintos. As páginas
mantêm 400 linhas e total 50.000; a busca devolve total 6.250. Os nomes exclusivos
das contas comprovam o tenant da resposta. O profiler observa também o número de
linhas recebido do SQL antes de qualquer tratamento no domínio.

## Tetos e interpretação

Os tetos vigentes são extraídos, sem alteração, de `tests/desempenho.test.mjs`:
1.600 ms primeira página, 2.000 ms última, 3.600 ms busca/totais, 6.000 ms
relatórios/fluxo e 12.000 ms invariantes. Medem **operações do domínio SQL**.
O HTTP inclui resolução de conta, autenticação, sessão, rede e corpo completo;
a rota de transações inclui os totais. Seus tempos são uma comparação mais
ampla, não uma repetição do teste SQL.

**Não há teto HTTP preexistente para contas ou login.** Nos primeiros registros
brutos, 1.600 ms foi indevidamente emprestado da primeira página para contas.
O baseline original foi preservado para rastreabilidade; essa classificação não
é SLO nem falha de contrato. O harness e os registros posteriores usam teto null
para contas. Nenhum teto existente de teste foi aumentado.

## Baseline preservado

[Baseline original](performance-hospedada-r3.baseline.json), SHA-256
`7ef6b37dde901cd3f9b93e1f2306df6c7d68eeea3b6c1ea0da0d91948b876210`.
As 30 operações SQL ficaram nos tetos. Os dois provedores completaram 26 chamadas
HTTP cada, todas 200, com isolamento e paginação corretos, mas com latência alta.
A primeira resposta de saúde observada da Netlify levou 9.272 ms; ela não foi
subtraída das medidas nem rotulada automaticamente como cold start.

Controles posteriores distinguiram saúde sem consultas de dados e estado de
autenticação: Netlify saúde 164–191 ms e auth/estado 2.651–2.669 ms, três amostras
cada; Vercel saúde 39–172 ms e estado 73–135 ms.
[Controles](performance-hospedada-r3-controles.json). Isso comprova custo na rota
com banco nessa amostra, sem atribuir toda a diferença à inicialização.

## Causas e correção

- Contas lia os saldos duas vezes na mesma resposta; a view usava subconsultas
  correlacionadas para soma, contagem e limite. A nova consulta mantém todos os
  campos e expressões financeiras, mas agrega uma vez os movimentos das contas
  selecionadas. O consolidado reaproveita os saldos já carregados. Sem cache ou DDL.
- Página, contagem e totais agora leem o mesmo recorte SQL materializado. As somas
  permanecem independentes e a página vazia conserva totais. Nada envia 50.000
  lançamentos ao JavaScript para paginar ou somar.
- Receita/categoria, essencial/discricionário e contrapartes compartilhavam duas
  varreduras cifradas por relatório; agora compartilham uma leitura, preservando
  totais completos, detalhes mensais, filtros, médias e limite do detalhamento.
- Auth/estado contava usuários duas vezes na resposta. Agora usa uma contagem;
  a conferência obrigatória do router permanece. Autenticação, revogação e
  contadores de falhas não foram colocados numa transação externa.

RED real incluiu três leituras da tabela para saldos, duas consultas nos
relatórios e ausência de totais na página combinada. As regressões locais
passaram: 95 focadas, 9 complementares, teste específico de saldos sob yf_runtime
com escopo correto/incorreto, 27 de autenticação/revogação e oito de Promises.
[TAP focado](performance-hospedada-r3-focados-green.tap),
[complemento](performance-hospedada-r3-complemento-green.tap),
[RLS de saldos](performance-hospedada-r3-saldos-rls-green.tap),
[auth RED](performance-hospedada-r3-auth-red.tap),
[auth GREEN](performance-hospedada-r3-auth-green.tap).
Esses focos usaram o Node 24 do host; a suíte completa Node 22.23.5 1338/1338 foi
executada pelo root no candidato congelado, sem skips.

## Pós-deploy Vercel confirmado

Deployment `dpl_8jtVdgMUeHu9sB86nhgKqSVtEaDy`. **26/26 respostas HTTP 200** e
**30/30 operações SQL nos tetos**, com o cliente portátil Node 22.23.5.
[HTTP Vercel e SQL](performance-hospedada-r4-vercel.json),
[consultas combinadas e EXPLAIN](performance-hospedada-r4-sql.json).

Tempos HTTP concorrentes em milissegundos, faixa dos dois tenants:

| Operação | Baseline Vercel | Pós-fix Vercel |
| --- | ---: | ---: |
| Contas e consolidado | 9483–9594 | 2490–2581 |
| Primeira página + totais | 5002–5112 | 2668–2738 |
| Última página + totais | 5169–5177 | 1485–2743 |
| Busca + totais | 6589–6632 | 3461–3481 |
| Totais | 2591–2734 | 2497–2613 |
| Receita por categoria | 7286–7303 | 4770–4779 |
| Essencial/discricionário | 9626–9646 | 4803–4809 |
| Contrapartes | 9343–9396 | 4708–4716 |
| Comparativo | 7277–7345 | 7193–7222 |

O ganho material não elimina todo custo: primeira página ficou em cerca de
2,7 s e comparativo em 7,2 s. Comparativo continua fazendo duas agregações de
períodos independentes. Esses números não são apresentados como fluidez já
certificada de navegador nem como falha do teto SQL, que passou.

A consulta autenticada de estado confirmou **v22.23.5, linux x64,
America/Sao_Paulo**, tenant na versão 9 com nove migrations. Foi usada uma sessão
nova e feito logout somente dela. Persistiram apenas os campos permitidos:
[runtime observado](performance-hospedada-r4-runtime.json). O registro global
010 foi preparado e verificado separadamente pelo root.

## Netlify R4 e retomada de sessão

O healthcheck 200 inicialmente não identificava a versão publicada: a Netlify
ainda servia o código anterior. O processo foi interrompido; um login dessa
versão ficou registrado e foi excluído do pós-fix. Nenhuma leitura financeira
Netlify desse trecho é apresentada como resultado do candidato R4.

O build `6b170efe530f86d8289afd9a`, SHA `1ae68f08a13a5b58586e2e68c503e95c8814b11c`,
foi então confirmado: `/admin.js` coincidiu com o SHA256 local
`6d163477eb886e8e6fd49111c0e19987f9688ee49e6a264476db05a400793329`.
A repetição teve **26/26 respostas corretas**, dois tenants concorrentes,
com o cliente Node 22.23.5. [Resultados Netlify](performance-hospedada-r4-netlify.json).

| Operação | Netlify R4 HTTP, ms |
| --- | ---: |
| Contas e consolidado | 3927–17789 |
| Primeira página + totais | 6000–6045 |
| Última página + totais | 6118–6282 |
| Busca + totais | 5344–10793 |
| Totais | 3934–9571 |
| Receita por categoria | 5172–9940 |
| Essencial/discricionário | 7424–7455 |
| Contrapartes | 7405–7432 |
| Comparativo | 11764–11823 |

A latência HTTP ainda é material, variável e superior à medição SQL direta.
Isso não demonstra sozinho a causa: montagem de instância, resolução de tenant,
fila de conexão e execução da rota ainda não foram separados no HTTP.
Os controles quentes anteriores tiveram saúde em 164–191 ms e auth/estado
em 2651–2669 ms na Netlify; portanto, não se atribui tudo a inicialização fria.

Uma sessão própria adicional verificou login, eu, refresh, eu com access novo,
carregamento paralelo de contas/categorias/estado e logout apenas dessa família.
Todos responderam 200; o carregamento paralelo levou **13,09 s**
(contas 3,98 s, categorias/estado 13,09 s). O estado confirmou Node **v22.23.5**,
linux x64 e schema tenant 9. Não reproduziu os dois minutos observados no Beta,
mas confirmou espera material nas APIs sem usar os cookies do navegador.
[Tempos sem tokens nem payloads](performance-hospedada-r4-sessao.json).

## Diagnóstico restrito, ainda sem medição publicada

A fonte acrescenta `Server-Timing` somente quando **YF_AMBIENTE=homologacao**
é explícito, o ambiente hospedado é válido e **YF_DIAGNOSTICO_HTTP=1**.
Produção, ausência da flag, valor diferente de 1 e configuração conflitante não
recebem esse cabeçalho. Nenhum header do visitante habilita a função.

`yf_ctx` mede a espera pela promessa de contexto; `yf_rota` mede o atendimento
até o envio dos headers Node ou a conclusão Web. `yf_reuso` indica que uma
promessa já existia (ela pode ainda estar pendente; não prova contexto quente).
`yf_instancia` é um UUID aleatório por carregamento do módulo, sem vínculo com
usuário, tenant, SQL, host de banco ou segredo. Cookies, CSP, status e corpo são
preservados. A flag não muda autenticação, cifra, RLS ou validação de papéis.

RED: quatro regressões falharam antes da implementação, incluindo o caminho
real de falha de montagem sem banco. GREEN: **23/23** testes de diagnóstico e
adaptadores, incluindo login real no laboratório guardado 127.0.0.1:55437,
Node 22.23.5. Clock controlado prova a separação contexto 20 ms/rota 25 ms.
[RED](diagnostico-http-r4-red.tap), [GREEN](diagnostico-http-r4-adaptadores.tap).
A instrumentação precisa ser publicada e habilitada nos projetos de homologação
para atribuir a latência restante; não se afirma diagnóstico remoto já concluído.

## Limpeza pendente

Os dois tenants de ensaio permanecem preservados a pedido do root para as
medições pós-deploy. A limpeza está pendente de autorização explícita de
liberação dessas fixtures; não foi executada nem descrita como concluída.
