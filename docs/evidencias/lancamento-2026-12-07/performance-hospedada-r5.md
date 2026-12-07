# Desempenho R5: atribuição de tempo e correções mínimas

Fonte publicada observada: `c4043bea66c77be32e3ddd133e02c54d008927dd`.
Vercel homolog `dpl_687P1H3EQoF8Yhn2yQdKN6uuFXKn`; Netlify homolog
`6b1714a673c5ef64644c93ac`. A identidade do app.js foi comparada com SHA256
local antes dos controles. Node real retornado pelo estado: v22.23.5 nos dois.

Usaram-se somente os dois tenants `teste-perf-r3-mxdm1zm7-a/b`, 50.000 linhas
sintéticas cada, cortesia legítima no plano Essencial. Nenhum dado Alfa/Beta,
cobrança ou canal foi acessado. O volume é uma fixture de leitura SQL; não
representa importação permitida acima do teto real de 20.000. Nenhum teto mudou.

## Resultado hospedado antes das correções seguintes

[52/52 respostas corretas](performance-hospedada-r5-http.json), com dois
assinantes concorrentes por operação. Os quatro logins criados neste ensaio
tiveram logout individual; nenhuma revogação global. Tokens/cookies não constam
da evidência. Contas e auth continuam sem teto HTTP preexistente. Os tetos de
domínio SQL são referências distintas do custo HTTP com guards, rede e totais.

| Leitura | Vercel HTTP, ms | Netlify HTTP, ms |
| --- | ---: | ---: |
| Contas | 2628–2674 | 3852–10369 |
| Primeira página + totais | 2598–2729 | 5925–5991 |
| Última página + totais | 2697–2729 | 5994–6079 |
| Busca + totais | 3503–3534 | 5135–10771 |
| Totais | 2658–2681 | 5072–5274 |
| Receita por categoria | 4796–4811 | 7295–7370 |
| Essencial/discricionário | 4811–4818 | 7373–7429 |
| Contrapartes | 4712–4720 | 7205–7276 |
| Comparativo | 7180–7231 | 11398–11498 |

## O que Server-Timing demonstrou

Nos [controles](performance-hospedada-r5-controles.json), a primeira saúde
Netlify levou 7942 ms: **6765,6 ms aguardando contexto** e 5,7 ms na rota.
Na mesma instância, auth/estado inicial levou 7610 ms, dos quais 7434,7 ms
na rota e 0 no contexto. As duas repetições seguintes tiveram saúde 164/169 ms
(rota 1,0/1,3 ms) e auth/estado 2016/2014 ms (rota 1849,1/1849,1 ms).
Isso distingue o custo de montagem global do custo persistente das rotas.

Todos os pares financeiros medidos tiveram contexto 0. Na Vercel, os pares
usaram duas instâncias distintas; comparativo consumiu 7136–7191 ms dentro da
rota, com HTTP 7180–7231 ms. Na Netlify, comparativo consumiu 11105–11239 ms
na rota. Portanto, montagem global e transporte da resposta não explicam
a maior parte dessas leituras. `yf_reuso=1` indica promessa existente,
não garante tenant previamente preparado nem ausência de fila de pool.

O caminho quente auth/estado contém três leituras independentes: registro,
contagem do router e contagem do handler. Com cifra habilitada, cada operação
isolada faz BEGIN, configuração de escopo, configuração de chaves, consulta,
COMMIT. São 15 idas sequenciais pelo código atual. Isso identifica trabalho
evitável/latência de rede multiplicada, mas o diagnóstico publicado ainda não
separa espera no pool, cada consulta e preparação de tenant dentro da rota.
Não se atribui toda a variância ao provedor ou a uma localização não medida.

## Retomada com sessões próprias

[Fluxos completos](performance-hospedada-r5-sessao.json): login, eu, refresh,
eu com access novo, contas/categorias/estado paralelos, logout só da família
nova. Tudo 200 nos dois provedores. Carregamento paralelo levou **5196 ms**
Vercel e **12182 ms** Netlify; na Netlify categorias consumiu 11977,5 ms na
rota com contexto 0. Não reproduziu os dois minutos vistos no Beta, mas
comprovou a espera material nas APIs sem acessar aquela sessão.

## Correções locais autorizadas após fechar a baseline R5

1. GET categorias consultava `listar`, depois `arvore` chamava `listar` outra
   vez. Agora a mesma lista compõe os dois campos; opções de arquivadas,
   hierarquia, contagens e tipos mantidos. Nenhum cache entre requisições.
2. Comparativo chamava porCategoria duas vezes e decifrava duas bases. Agora
   uma CTE MATERIALIZED alimenta duas agregações independentes, incluindo
   períodos sobrepostos/idênticos. Só grupos agregados chegam ao Node.
   A hierarquia e os totais usam a mesma organização já usada porCategoria.

RED categorias: 2 consultas em vez de 1. RED comparativo no Neon próprio:
2 leituras da view em vez de 1. Sem setup de testes ou DDL remoto.

| Operação SQL sequencial, 50k | Antes, ms | Depois, ms | Leituras |
| --- | ---: | ---: | --- |
| Corpo equivalente a GET categorias | 2832 | 1379 | 2 → 1 |
| Comparativo completo | 3837 | 2630 | 2 → 1 da view; 2 → 1 de categorias |

Os hashes SHA256 dos dois corpos foram **exatamente iguais** antes/depois.
Comparativo devolveu 49 grupos, sem trazer o extrato bruto.
Foi uma medição SQL sequencial antes e uma depois, no mesmo tenant/cliente;
não são percentis de carga nem uma certificação de latência HTTP.
[SQL antes](performance-hospedada-r5-sql-antes.json),
[SQL depois](performance-hospedada-r5-sql-depois.json).
Estas medições não são um pós-deploy das novas correções nem certificam um
tempo de navegador já reduzido.

Após a operação liberar a CPU, a nova regressão real foi executada contra
snapshot ignorado do módulo R5 anterior (`git show HEAD`): falhou como esperado,
duas leituras em vez de uma. A fonte compartilhada não foi revertida para isso.
O teste da rota categorias também falhou antes, duas consultas em vez de uma.

GREEN local guardado `127.0.0.1:55437/yf_lancamento_sintetico`, Node22.23.5:
**79/79, zero skips**, domínio e relatórios, 59,8 s. A regressão cobre períodos
disjuntos/sobrepostos/idênticos/vazios/invertidos, caixa, conta, uma referência à
view e somente grupos retornados. O portão await passou **8/8**.
[Categorias RED](performance-hospedada-r5-categorias-red.tap),
[comparativo RED local](performance-hospedada-r5-comparativo-red.tap),
[GREEN focado](performance-hospedada-r5-focados-green.tap),
[await](performance-hospedada-r5-await.tap).

Suites amplas, novo deploy e limpeza das fixtures não foram executados nesta
etapa. A fonte está estável para revisão do root; permanece necessária medição
HTTP das novas correções publicadas. As consultas de segurança foram mantidas;
a demora quente de autenticação continua registrada, sem cache entre requests
ou flexibilização de validações para contorná-la.

O baseline R3 original permanece intacto, SHA256
`7ef6b37dde901cd3f9b93e1f2306df6c7d68eeea3b6c1ea0da0d91948b876210`.
