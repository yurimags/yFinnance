# Início e exportação R7: repetição hospedada dirigida

Fonte `68df4fa0095c489898c09e752daea08d21df21c2`, suíte completa do root
**1372/1372, zero falhas/pulos, Node22**. Ensaios iniciados somente após a
confirmação dos deploys R7:

- Netlify **6b17234a155639665f1c7dd3**, Published confirmado pelo root.
- Vercel homolog **dpl_ApnL42oxDvipZWWhWkgbgPxxBwLF**; a API de aliases
  reconfirmou o host público apontando exatamente para esse deployment antes
  do ensaio, sem depender apenas da propagação visual do painel.

## Alvo e método

A API do store reconfirmou **store_VudXOn9Bhow5gb4G**, projeto Neon
**rapid-water-94447087**, nome yfinnance-homologacao-20261207. Cada POST voltou
a conferir os arquivos privados, project ID, endpoint pooler exato, banco neondb,
papel yf_runtime e a identidade da fixture. Apenas os dois hosts allowlisted de
homologação foram usados; o diagnóstico habilitado exige homologação explícita.
Nenhum `.env` padrão, projeto ou dado de produção foi usado.

Fixture **teste-http-r5-mxdq9yvm-950349-a**, nove transações fixas, três contas,
licença reativada pelo ensaio autorizado do root. A/B e os tenants de 50 mil
linhas foram preservados. Os tokens/cookies guardados pelo outro harness não
foram utilizados: houve login novo e logout somente dessa família em cada host.
Nenhuma credencial, token, payload financeiro ou cookie do navegador foi salvo
nas evidências. Não houve mutação financeira, Stripe ou de canal.

Usou-se **criarLeitorResumo real**, importado do código publicado, para DEZ/2026:
receita, série, categorias do mês e anterior, transações limite3, contas e
orçamento, sete pedidos paralelos, duas instâncias independentes do leitor.
Antes foram carregadas base3 e eu/assistente; houve uma leitura adicional de
contas para comparar o contrato da exportação, explicitamente registrada no
trace. Após as duas aberturas, POST/exportar com a mesma sessão nova.
O monitor PG filtra somente a chave ciclo-tenant da fixture, sem query texts.

## Resultado

| Operação | Netlify R7 | Vercel R7 |
| --- | ---: | ---: |
| Início, primeira abertura | 14842 ms, correto | 1276 ms, correto |
| Início, segunda abertura | 7390 ms, correto | 1135 ms, correto |
| Exportação | 201, 17610 ms | 201, 379 ms |
| Pedidos HTTP por host | 23 corretos | 23 corretos |
| 502/504 no ensaio | 0 | 0 |

Cada host teve 22 respostas 200 e exportação 201. O leitor validou período,
série, categorias e três recentes. A exportação validou formato v1,
**19 tabelas, nove transações e três contas**, nomes/IDs das contas iguais ao
controle e ausência do identificador do outro tenant. Logout próprio 200.

[Netlify: tempos, contratos e locks](inicio-hospedado-r7-netlify.json),
[Vercel: tempos, contratos e locks](inicio-hospedado-r7-vercel.json),
[saúde pós-ensaio](inicio-hospedado-r7-saude.json).

## Comparação causal com R6

No [R6](inicio-hospedado-r6.md), a primeira abertura Netlify falhou após
30413 ms: GET/contas recebeu HTML Inactivity Timeout/504 em 30406 ms.
Houve até quatro waiters na chave e espera advisory observada de 16762 ms.

No R7, o monitor observou **até três ShareLocks concedidos simultaneamente**
durante as validações, **zero waiters** nas amostras e ExclusiveLock na
exportação. A primeira rodada incluiu três contextos novos, com montagem
de aproximadamente 6,7–6,8 s. Portanto, o ensaio incluiu fan-out com instâncias
novas; não foi composto apenas por respostas em contexto quente.
Isso confirma no hospedado o comportamento concorrente implementado e a
ausência daquele timeout nesta repetição. Não garante ausência de falha em toda
condição futura nem prova que todos os sete pedidos começaram em instâncias novas.

O monitor só identifica tenant/PID, não a origem HTTP individual; os IDs
permitem correlação com os logs. Nenhum resultado negativo de busca no painel
foi usado como prova de inexistência do 504 anterior.

## IDs para correlação

Exportação Netlify R7:

- Início **2026-12-07 21:24:43.179 UTC**.
- x-nf-request-id **01M996A3A5FJSATCGBEED1P49E**.
- 201 em 17610 ms; contexto 0, rota 17389,3 ms, promessa reutilizada.

Exportação Vercel R7:

- Início **2026-12-07 21:25:55.615 UTC**.
- x-vercel-id **gru1::gru1::s5mx7-1796678756388-700b8be3087d**.
- 201 em 379 ms; contexto 0, rota 309,8 ms, promessa reutilizada.

As duas exportações foram atendidas por contextos já reutilizados. Não se
alega que este ensaio forçou uma exportação em instância fria.

## Limites e estado

A demora Netlify segue visível: base/estado teve uma leitura de 22257 ms
(contexto 7041/rota 13556,6), o Início demorou 14,8/7,4 s e exportar 17,6 s.
Isso não é descrito como navegação instantânea. Há intervalos HTTP fora dos
trechos instrumentados; não se atribui sua origem sem medição adicional.
Não há novo SLO ou aumento de prazo/limite. O portão de reprodução do 504 passou
neste candidato e neste ensaio, com a ressalva de latência documentada.

O painel Netlify consultado pelo root exibiu Last2h **16:19–18:19 GMT-3** e
No Results para os IDs R6 do Início/exportação. Esse resultado é registrado
como limite da correlação disponível, não como ausência do erro observado.

Nenhuma fonte foi editada, suíte ampla repetida, deploy executado ou fixture
limpa por esta frente depois desses checks. Evidências R6 foram preservadas.
