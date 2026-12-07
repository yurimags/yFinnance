# Reconciliação e revisão independente — 07/12/2026

## Reconciliação A4-08/A7-03

Referência: regra 6.10 e ADR-0016. `conciliar`, `ajustar` e `ignorar` permanecem
disponíveis. Ajuste continua lançamento visível na categoria de transferência.

Antes da correção, quatro das cinco regressões PostgreSQL falharam: conciliar
aceitava diferença corrente; ajuste criava 10.000 centavos quando faltavam 3.000;
ajuste era aceito após correção manual do saldo; duas resoluções simultâneas
criavam dois ajustes. O teste de ignorar já passava.

`resolver` agora relê a reconciliação com `FOR UPDATE` dentro da transação e
confere novamente seu estado. Antes de ajustar ou conciliar, recalcula saldo e
delta. Conciliar exige diferença corrente zero; ajustar usa somente a diferença
corrente e recusa zero. Auditoria conserva análise anterior e delta efetivamente
usado. Ignorar conserva o delta registrado e não altera o extrato. `conferir`
também calcula sua análise dentro da transação.

`LOCK TABLE transacoes IN SHARE ROW EXCLUSIVE MODE` estabiliza o extrato antes da
análise, no schema do titular. O tradeoff aceito pelo coordenador é bloquear
brevemente outros escritores desse tenant durante a conferência explícita,
incluindo inserts que ainda não existiam na soma. Não bloqueia tabelas financeiras
de outro tenant. Não foi medida carga remota de 50 mil transações.

`lock_timeout` local de cinco segundos limita espera. Timeout faz rollback e
retorna 503. O teste existente de concorrência inclui um escritor normal que
insere depósito e mantém sua transação: a resolução recebe 503 sem resolver;
depois do commit do escritor, retry ajusta somente os 7.000 centavos restantes.

Verificação: cartão + regressões passaram em 56/56 antes do ajuste final do
timeout; as cinco regressões finais passaram em 5/5 com timeout e escritor real.
Exclusão + regressões finais passaram juntas em 16/16.

## Revisão dos diffs do coordenador

Somente leitura de faturas, transações, assinaturas, orçamentos, importação,
`src/web/app.js` e `renovacao-sessao.js`; não alterei esses módulos na revisão.

**P2 — inversão de locks ao parcelar e editar/excluir.**
`transacoes.atualizar`/`excluir` obtêm advisory lock antes do UPDATE/DELETE.
`parcelamentos.parcelar` obtém primeiro row lock, depois pede aquele advisory ao
chamar `excluirTransacao`. Edição segura advisory e espera row; conversão segura
row e espera advisory. Reprodução determinística PG retornou parcelar com sucesso
e edição rejeitada com `40P01`, `deadlock detected`. Sugestão enviada: ordem
uniforme, obtendo advisory da transação antes do `FOR UPDATE` de parcelar.

**P2 — reversão de importação ainda não reivindica o estado atomicamente.**
`importacao.desfazer` lê `desfeito_em` antes da transação. Duas chamadas simultâneas
na reprodução PG retornaram `fulfilled`, ambas com `removidas:1`, para uma única
linha importada. Sugestão enviada: row lock e releitura dentro da transação, ou
update condicional retornando o lote; repetição mantém o 409 sequencial.

As duas provas estão no script local ignorado `.vercel/revisao-locks.mjs`.
Não identifiquei outros defeitos concretos nos diffs de faturas, rollover/estornos,
recorrência e refresh. O voo único de refresh é por contexto JavaScript;
coordenação entre abas não foi incluída nem declarada comprovada.

Somente banco sintético local; sem mensagens, serviços pagos ou alterações live.
