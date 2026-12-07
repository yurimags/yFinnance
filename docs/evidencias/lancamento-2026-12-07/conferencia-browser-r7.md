# Conferência real pelo navegador — revisão R6, preparação R7

Ambiente financeiro: homologação isolada Neon `rapid-water-94447087`; aplicação Netlify `e8c6834e-5a66-4738-958b-e9a2ce9551c6`, revisão publicada `6933768d8d15dcc11c024a553b9e45c7f40b9750`. Dados sintéticos. Este registro não prova a revisão R7 ainda não publicada.

## Titular Beta

No navegador, a conta recém-provisionada mostrou primeiro acesso vazio. Foram criados uma conta sintética com saldo inicial de R$ 1.000,00 e um lançamento de R$ 25,90. Início e Extrato refletiram R$ 974,10 e uma saída. A edição real para R$ 35,90 persistiu: Extrato mostrou uma única linha, saída e resultado de R$ 35,90. Navegação por teclado e tema escuro foram exercitados.

## Sandbox Stripe e operação

Conta Stripe `acct_1U5DPz2MjwEX0arv`, modo sandbox. Nenhuma cobrança ou estorno live.

- Portal Beta: após renovação, inadimplência e recuperação anteriormente documentadas, o cancelamento foi realizado pela interface, com motivo de teste. Resultado visível: `Cancels Mar 21, 2027`, serviço até 21/03/2027 e ação `Don't cancel subscription`. A confirmação no registro local e o término efetivo ainda precisam ser conferidos.
- Workbench do destino Netlify `we_1Uk80x2MjwEX0arvPPI1i9LQ`: filtro pelo evento `evt_3Uk8HE2MjwEX0arv0h1vaGUG` mostrou `charge.refunded`, `Delivered`, HTTP 200, resposta `{"recebido":true}`, em 07/12/2026 às 20:40:02 UTC.
- Operador sintético entrou na aplicação real. A fila exibiu o mesmo evento pendente, sem vínculo local, com aviso explícito de consulta Stripe 403. O formulário exigiu nota e confirmação de conferência no Dashboard/Workbench. A conferência real acima foi feita e a revisão submetida. A seleção Revisados mostrou o mesmo evento com situação Revisada e a nota submetida. Registrar revisão não deve cancelar, reembolsar ou mudar acesso.
- O logout do operador aguardou a resposta e mostrou `sessão encerrada`. Na mesma instância Chrome, o titular Beta continuou autenticado e consultou seu Extrato com uma linha de R$ 35,90. Isso prova a separação visível dessas duas sessões; a invalidação dos tokens é coberta separadamente pelos testes de API.

## Limites e defeito observado

O Início da fixture HTTP A, em viewport móvel real do navegador interno, apresentou HTTP 504 na revisão R6. As medidas e request IDs estão em `inicio-hospedado-r6.md`. O erro não é considerado resolvido por uma recarga bem-sucedida. Na mesma janela havia gravações sintéticas do harness. A conferência posterior estável fez duas rodadas dia/semana/mês/ano com fingerprints inalterados antes/depois: as três fontes de totais mensais/anuais coincidiram em 14.156 centavos e a maior categoria ficou em 100%. A porcentagem superior a 100% observada durante as gravações não foi reproduzida; sua causa não foi afirmada.

As conferências de navegador não substituem a suíte completa, os layouts bancários reais, a prova de Telegram ou os ensaios operacionais pendentes.
