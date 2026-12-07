# Fixture A: comparação estável e direitos sob suspensão

Adendo de07/12/2026 ao [harness HTTP](./api-hospedada-r5.md). [JSON sanitizado](./api-hospedada-estavel-direitos.json). Origem exclusivamente Netlify de homologação, tenant `teste-http-r5-mxdq9yvm-950349-a`, mesmos guardas de projeto/store/host/banco/roles e manifesto privado. O coordenador liberou temporariamente a A para este ensaio e proibiu excluir A/B, ainda necessárias à prova R7. Nenhuma fonte do app ou teste foi alterado; não foi executada suíte integral.

## Os114% não se reproduziram com os dados estáveis

A interface havia mostrado114% enquanto o harness importava e desfazia lotes. Esse relato não foi tratado como defeito de cálculo antes de comparar os dados sem escritas financeiras.

Foram feitas **duas rodadas HTTP reais** dos períodos dia, semana, mês e ano, usando o regime **competência**, os mesmos intervalos produzidos pelo módulo real `periodo.js` e os relatórios `receita_para_categoria`, `por_categoria`, `serie_temporal`. O primeiro fornece `gastou` ao Início e o segundo fornece a maior categoria. A série foi conferida pelo mesmo intervalo. A lista de contas da API foi comparada com `v_saldos` no Neon autorizado.

As fingerprints antes/depois foram idênticas para9 transações,3 contas e62 categorias. Ambas as rodadas tiveram os mesmos números:

| Período | Gasto receita→categoria | Gasto por categoria | Saídas da série, módulo | Maior categoria |
|---|---:|---:|---:|---:|
|07/dezembro|0|0|0|não há gasto|
|07–13/dezembro|0|0|0|não há gasto|
|Dezembro2026|14156 centavos|14156 centavos|14156 centavos|100%|
|Ano2026|14156 centavos|14156 centavos|14156 centavos|100%|

Contas: corrente1 **98500 centavos**, cartão2 **−25992 centavos**, reserva3 **0**, sempre BRL e iguais à projeção SQL. O saldo inclui os movimentos da conta, inclusive parcelas futuras, conforme contrato existente; não se comparou esse saldo com gasto do mês como se fossem a mesma medida.

**114% não reproduzido.** Não havia outro escritor financeiro conhecido durante a comparação, e as fingerprints e rodadas concordaram. Isso não demonstra a causa da captura anterior: leituras diferentes durante importações/reversões permanecem uma hipótese, sem classificação de defeito de código nesta frente.

O primeiro ensaio do harness falhou ao comparar estritamente `-0` com `0` para um período vazio. O harness passou a aplicar módulo à soma de saídas, exigindo separadamente que todos os valores de saída sejam negativos ou zero. O vermelho foi preservado; nenhuma fórmula do produto foi alterada.

## Suspensão e protocolo sem contaminar a sessão da UI

Após a comparação, foi criada uma sessão própria do harness e conferida a ausência prévia de suspensão. A rotina genuína `assinantes.suspender` foi aplicada somente à A, com motivo sintético identificado pela execução. Nenhum cookie da UI foi lido, usado ou revogado.

- Financeiro `GET /contas`:402.
- Exportação normal `POST /exportar`:402, antes de entregar payload. Isso não reexecuta a exportação de desempenho cuja retomada aguardaR7.
- `GET /direitos/exportar` sem aprovação:403.
- Pedido `POST /direitos/solicitacoes`:200, estado **`aberta`**, e replay com o mesmo protocolo.
- A própria sessão viu exatamente uma ocorrência daquele protocolo; download ainda sem decisão de operador continuou403.
- Uma segunda família de login criada pelo harness não herdou a ocorrência na listagem nem conseguiu usar o protocolo:403.

O `finally` encerrou a segunda família criada para o ensaio, reativou a A, conferiu `suspenso_em=null` e confirmou `GET /contas`200. A primeira família do harness também foi encerrada. Não foram usados endpoints de revogação geral, troca de senha ou qualquer credencial de operador.

O primeiro ensaio de direitos esperava o rótulo `pendente` indevidamente; a API retornou `aberta`, conforme migration009 e domínio atual. O erro do harness foi preservado e corrigido para o contrato real. **O `finally` reativou A tanto nessa falha quanto no ensaio completo posterior.** Por isso há duas solicitações sintéticas abertas, uma de cada suspensão/família; não são replay duplicado da mesma solicitação. Não foi fabricada aprovação administrativa nem apagada a trilha.

Consulta Neon somente leitura às **21:18:17.593 UTC** confirmou A sem suspensão, plano/estado de provisionamento preservado (`pendente` com cortesia até08/dezembro20:33:43.120 UTC), sem customer/subscription Stripe, e as duas solicitações sintéticas abertas. O acesso foi restaurado pela cortesia vigente, sem inventar assinatura paga.

## Estado para o coordenador

A/B continuam preservadas; Beta não foi alterada. Nenhuma exclusão, cleanup ou exportação de payload foi executada nesta retomada. O502 de exportação anteriormente observado permanece aberto e foi atribuído ao R6 pelo coordenador; o reensaio aguardaR7. O nome deste adendo não atesta um SHA por resposta de uma origem mutável.
