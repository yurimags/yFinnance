# Fixture B R7: DELETE HTTP real e isolamento da A

[JSON sanitizado](./api-hospedada-r7-exclusao-b.json). Execução autorizada pelo coordenador depois da conclusão da performance R7. Único alvo de exclusão: **`teste-http-r5-mxdq9yvm-950349-b`**. A, bench, Alfa e produção não foram excluídos. A exclusão Beta pela GUI tem [prova separada](./cobranca-hospedada-r7-exclusao.md).

Origem fixa `https://yfinnance-homologacao-20261207.netlify.app`, publicação R7 informada: SHA prefixo `68df4fa`, build `6b17234a155639665f1c7dd3`. O helper Node22 ignorado `.vercel/excluir-fixture-b-api-r7.mjs` validou projeto Neon `rapid-water-94447087`, store `store_VudXOn9Bhow5gb4G`, hosts/banco/roles fixos, os dois IDs exatos do manifesto privado, email sintético correspondente, plano essencial e **ausência de customer/subscription Stripe** antes da ação. Sem reset, credencial de owner ou operação financeira externa.

## Antes e exclusão

Baseline às **21:32:33.724 UTC**: B tinha registro/schema existentes, duas contas, zero transações, um usuário e duas linhas na tabela `sessoes`, antes do novo login do ensaio. Linhas de sessão podem representar rotações de refresh; não são contagem de famílias ou navegadores.

Foram feitos logins reais novos de A e B com as credenciais sintéticas já autorizadas no arquivo ignorado com ACL usuário/SYSTEM. Tokens/cookies ficaram apenas em memória; nenhum foi publicado. `GET /contas` de B respondeu200 antes da exclusão. A sessão de B em A foi recusada401, enquanto a sessão própria de A respondeu200.

**DELETE `/api/t/teste-http-r5-mxdq9yvm-950349-b/assinante`**, com a confirmação exata e o tenant B no corpo, respondeu **HTTP200** entre **21:32:49.949 e21:32:55.406 UTC**,5457ms, request `01M996RYMWXM5EQ8KNCYSGMFDQ`:

```json
{"excluido":true,"tenant":"teste-http-r5-mxdq9yvm-950349-b","dados_apagados":true,"registro_apagado":true,"reversivel":false}
```

A chamada foi feita uma vez, sem retry automático de exclusão. B não tinha Stripe; não houve cancelamento ou cobrança Stripe nesta operação.

## Depois: dados removidos e A preservada

As leituras de registro e catálogo confirmaram **B ausente e schema ausente**. A remoção do schema comprova a remoção estrutural de suas tabelas de dados, usuários e sessões; não se consultou uma tabela já inexistente para fabricar contagem zero.

- Access antigo de B em `/api/t/B/contas`: **404**, `não existe assinante para este endereço`.
- Refresh antigo de B em `/api/t/B/auth/refresh`: **404** pelo mesmo motivo.
- Access e cookie de B usados contra A: **401**, em ambas as portas correspondentes.
- Sessão própria de A em `/contas`: **200** depois, com dados financeiros idênticos aos anteriores.
- Nova leitura após essas requisições tardias: B continuava sem registro/schema; não foi recriada pelo resolvedor.

Não se rotula o404 do tenant removido como401 de sessão: são controles diferentes, e os dois resultados foram preservados no JSON.

| Conta de A | Antes, centavos BRL | Depois, centavos BRL |
|---|---:|---:|
|Corrente1|98500|98500|
|Cartão2|−25992|−25992|
|Reserva3|0|0|

O registro de A foi reconfirmado, sem alteração financeira. A única sessão de A encerrada no `finally` foi a criada por este helper; não foi lido ou usado cookie da UI, nem revogada uma família preexistente.

## Manifesto e encerramento

O item B no arquivo privado foi marcado `limpo=true`, com instante e origem `DELETE HTTP real R7`; campos de access/cookie antigos de B foram retirados desse arquivo. Os dados de referência e as evidências anteriores foram preservados. A segue não limpa e disponível para o ensaio móvel e cleanup final do coordenador.

Total desta prova: **12 chamadas HTTP reais**, sem interceptação, webhook fabricado, escrita direta de exclusão no banco, edição de fonte/teste, suíte integral, deploy ou commit. O DELETE e a remoção foram executados pela API genuína; as consultas SQL de validação foram somente leitura. Nenhum processo deste helper permaneceu ativo ao final.
