# Exclusão com leituras concorrentes na retomada R9

Ensaio de 07/12/2026, horário de São Paulo. API HTTP real e PostgreSQL 17.6 local por TLS em `127.0.0.1:55437/yf_lancamento_sintetico`. Node 22.23.5, schemas sintéticos próprios e clientes autorizados das próprias contas. O `DELETE /api/assinante` usou a confirmação normal do titular.

## Resultado e causa

O primeiro ensaio reteve a transação de exclusão no registro e soltou as chamadas que ainda aguardavam resolução. O DELETE retornou 200 e elas retornaram 404. Esse ensaio não atravessou a janela em que a leitura já obteve o handle.

O segundo ensaio reteve três GETs **depois** de o resolvedor real ler o registro e entregar o handle, antes da consulta seguinte. A API deletou a conta e confirmou HTTP 200. Quando as leituras retomaram, PostgreSQL já havia removido `usuarios` do schema e retornou `42P01`. Na R9 publicada, as três respostas foram 500 genérico. A nova visita ao endereço retornou 404 e o segundo titular continuou consultando sua própria conta.

| Cenário | R9 publicada em homologação | Correção no laboratório |
| --- | --- | --- |
| DELETE do titular já confirmado | 200, registro e schema ausentes | 200, registro e schema ausentes |
| Estado de autenticação, contas e estado do painel já em andamento | 500 / 500 / 500 | 404 / 404 / 404 |
| Leitura de contas que já confirmou a sessão | — | 404 igual ao de uma visita posterior |
| Relação ausente com conta ativa e registrada | — | 500 genérico. Ao repor a view da fixture, volta a 200 |
| Segunda conta e nova visita à conta apagada | 200 do segundo titular. 404 para a conta apagada | Mesmo resultado |

A classificação consulta o registro novamente apenas para GET/HEAD que falham com relação ausente. Só usa o 404 neutro já empregado pelo resolvedor quando o registro confirma a ausência. O erro original segue para tratamento se o assinante ainda existir ou a consulta de confirmação falhar. A correção não acrescenta consulta ao caminho que dá certo. Os testes cobrem o erro antes da verificação de sessão e dentro do handler após autenticação. A carga das requisições em trânsito não é reiniciada.

## Verificação e reprodução

A rodada focada de exclusão, ciclo, direitos, revogação, isolamento e proteção de mensagens aprovou **57/57** antes de acrescentar o cenário pós-sessão. O vermelho inicial e o verde dirigido estão em `.vercel/retomada-r9-exclusao-red-validado.tap` e `.vercel/retomada-r9-exclusao-green.tap`. A rodada focada preservou o 500 do controle com a view de contas temporariamente indisponível. A repetição dos três cenários em uma extração imutável de `f088c26` confirmou dois vermelhos 500→404 e manteve verde o controle de 500. Os TAPs finais das campanhas estão em `.vercel/retomada-r9-exclusao-red-final.tap` e `.vercel/retomada-r9-exclusao-green-final.tap`. [Regressões HTTP](../../../tests/exclusao.test.mjs)

```powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
& $node '.vercel/retomada-r9-testar-isolado.mjs' 'tests/exclusao.test.mjs'
```

O lançador guarda URLs e identidade do banco antes do primeiro acesso. A barreira de teste controla a ordem no limite HTTP/PostgreSQL e delega ao resolvedor, às consultas e ao DELETE reais. HTTP, schema, registro e estado do outro titular são verificados. Os recursos criados pela suíte pertencem ao laboratório.

A repetição final focada aprovou os três cenários. A suíte integral da correção local `a93817a9ad5cc590cd0dac37df056e42310fee32` aprovou **1.395/1.395**, sem falhas, pulos, cancelamentos ou TODOs. [Manifesto da suíte](suite-local-retomada-r9.json)
