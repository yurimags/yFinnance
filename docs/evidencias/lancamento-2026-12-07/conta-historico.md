# Conta com histórico após desfazer importação

07/12/2026. Defeito encontrado pelo circuito real de navegador do D7: depois
de desfazer um lote, a conta ficava com zero transações, mas a exclusão devolvia
500 por `lotes_importacao_conta_id_fkey`.

## Causa e correção

`contas.excluir` verificava apenas a contagem de transações. Lotes desfeitos,
faturas vazias, grupos de parcelamento, recorrências e reconciliações podem
continuar vinculados à conta sem transações. As FKs `ON DELETE RESTRICT`
protegem esse histórico e devem continuar protegendo-o.

`src/dominio/contas.mjs` agora traduz SQLSTATE `23503` para erro de domínio 409
com orientação de arquivar. O catch fica fora de `await transacao(...)`, após
rollback completo; não há tratamento de erro por texto, remoção de histórico
ou mudança de FK. A conferência inicial de transações permanece. Uma referência
criada depois dessa conferência também é protegida pela FK e recebe o conflito.

## RED e GREEN

Regressões acrescentadas em `tests/dominio.test.mjs`, arquivo existente que
cobre o domínio de contas.

```powershell
node --import=./tests/setup.mjs --test --test-name-pattern='conta: lote desfeito|conta: referências sem' tests/dominio.test.mjs
```

Antes da correção: **0 passaram, 6 falharam**, 13.058 ms. A API devolveu 500
no caso real de importar/desfazer; as quatro FKs equivalentes escaparam como
23503. A contagem inclui o teste agregador e seus quatro subtestes.
[TAP RED](conta-historico-red.tap).

```powershell
node --import=./tests/setup.mjs --test tests/dominio.test.mjs
```

Depois da correção: **46/46 passaram**, 0 falhas/skips, 59.648 ms.
[TAP GREEN](conta-historico-green.tap). A regressão HTTP comprova DELETE 409
com orientação legível e sem nome SQL/constraint, seguido de PUT para arquivar
200. O lote desfeito conserva todos os campos. As referências equivalentes
ficam intactas e não surge auditoria falsa de exclusão.

```powershell
node --import=./tests/setup.mjs --test --test-name-pattern='conta: referência gravada|conta: sem histórico' tests/dominio.test.mjs
node --test tests/await-esquecido.test.mjs
```

Complemento: **2/2 passaram**, 0 falhas/skips, 11.857 ms, e o portão de Promises
passou **8/8**. [TAP da corrida](conta-historico-corrida-green.tap). O teste
retém a entrega de um count real que já retornou zero, grava outro vínculo em
uma cadeia concorrente e só então libera a exclusão. Resultado 409, vínculo
preservado e conta arquivável. Sem sleeps para forçar a ordem. O teste positivo
confirma que uma conta sem histórico continua podendo ser excluída.

Somente o domínio de contas, seu teste existente e esta evidência foram
alterados nesta correção. Sem migrations, limites alterados, produção ou custo.
Banco usado: Docker sintético local TLS `127.0.0.1:55437/yf_lancamento_sintetico`,
com schemas descartáveis e guard da suíte. `git diff --check` passou.
