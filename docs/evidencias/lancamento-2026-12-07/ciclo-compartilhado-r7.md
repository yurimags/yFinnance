# R7: validação concorrente, ciclo mutável exclusivo

Correção local derivada do [504 reproduzido no R6](inicio-hospedado-r6.md).
O fan-out real do Início recebeu Inactivity Timeout e o monitor registrou
fila na chave de ciclo do próprio tenant. O teste não tinha 50 mil linhas:
usou a fixture pequena autorizada do portão HTTP.

## Mudança

O resolvedor recebe uma operação explícita `verificarExistente`. No cache miss,
relê o registro e confere a existência do schema sob advisory **compartilhado**
da mesma chave `ciclo-tenant:` usada pela exclusão. A validação usa
`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`, com as configurações locais
de schema, escopo e cifra já existentes. Preserva as conferências de migrations,
checksums, versão e integridade. Nenhuma criação, migração ou correção é aplicada
nesse caminho. A validação não remove nem modifica proteções de views/RLS,
papéis ou TLS. Não há permissões ou migrations novas.

Se o schema faltar, a trava compartilhada é liberada. O caminho exclusivo
legítimo de provisionamento relê obrigatoriamente o registro antes de agir.
Se outra instância já criou, libera o exclusivo e volta à validação compartilhada;
não repete a preparação mutável. Se o registro foi excluído, recusa com 404 e não
recria o schema. Consumidores antigos sem `verificarExistente` mantêm o caminho
exclusivo conservador.

O modo padrão de `comCicloTenant` segue exclusivo. Compartilhado dentro de
exclusivo aproveita a proteção mais forte; promoção shared→exclusive é recusada.
O contexto ALS contém modo e estado ativo, invalidado em finally antes de soltar
o lock. Callbacks herdados depois do commit não reutilizam proteção encerrada.
Criação, exclusão e expurgo não receberam um caminho de escrita compartilhado.

**READ ONLY dura apenas a transação de validação.** O handle devolvido não guarda
esse modo; uma operação financeira posterior usa uma nova transação normal.
Pedir validação readonly dentro de transação de escrita já aberta falha fechado,
em vez de ignorar o modo. Estado de transação encerrada continua invalidado.

**Metadado aprovado:** `_saude.ultima_abertura` é atualizado pelo preparo mutável,
não por verificação somente leitura de um handle existente. Portanto, o campo
não representa cada nova instância que apenas verificou o tenant. Não foi removida
nenhuma verificação para evitar a escrita. Nenhuma credencial, licença ou sessão
ganhou cache entre requisições; o registro continua lido em toda resolução.

## Arquivos

- `src/core/ciclo-tenant.mjs`: modalidade compartilhada e reentrada segura.
- `src/core/banco.mjs`: READ ONLY por transação, preservando encerramento e pool.
- `src/app.mjs`: separa verificação existente e preparo mutável com as mesmas
  verificações e forma de retorno.
- `src/http/tenants.mjs`: cache miss compartilhado e fallback exclusivo com releitura.
- `api/proxy.mjs` e `servidor-hospedado.mjs`: ambos fornecem verificador readonly.
- `tests/ciclo-tenant.test.mjs`: cinco novas regressões e reforço dos casos de
  exclusão prévia e callback ALS tardio existentes.

## RED e GREEN

[RED inicial](ciclo-compartilhado-r7-red.tap): quatro casos falharam na fonte R6,
incluindo fan-out serializado, upgrade implícito e sete preparações exclusivas
para o mesmo nascimento. O INSERT de prova foi completado com todos os campos
obrigatórios, e o [RED definitivo readonly](ciclo-compartilhado-r7-readonly-red.tap)
contra snapshot ignorado de `HEAD:src/core/banco.mjs` confirmou que o SQL válido
era aceito indevidamente (Missing expected rejection). Não se reverteu a fonte
compartilhada para executar esse snapshot.

[GREEN principal](ciclo-compartilhado-r7-focados.tap): **59/59, zero skips**,
Node22.23.5, 57,5 s. Ciclo, multiassinante, migrations, exclusão e sessão-tenant.

- Sete processos Node22 reais, cada um com resolvedor e pools próprios de uma
  conexão, entram em sete ShareLocks antes de qualquer liberação da barreira.
- A exclusão exclusiva espera todos: soltar seis leitores não a libera; somente
  após o sétimo termina o DROP/delete atômico.
- Schema inicialmente ausente é preparado uma vez, com nove migrations e
  62 categorias. Os demais processos verificam o schema existente.
- Exclusão primeiro resulta em 404, sem preparação nem ressurreição.
- SQL válido de escrita dentro de READ ONLY falha **25006**, sem efeito.
- O handle verificado usando role **yf_runtime**, pool max1, depois cria uma
  conta financeira; não vê a conta-sentinela de outro tenant, existente e
  confirmada no controle positivo.
- Checksum alterado, migration pendente e schema ausente são recusados. A
  verificação não aplica a migration faltante nem cria um schema ausente.
- O callback ALS herdado após commit precisa adquirir uma trava nova.

[Complemento](ciclo-compartilhado-r7-borda.tap): **54/54, zero skips**,
Node22.23.5, 11,0 s. Banco, empréstimo de cliente, adaptadores Node/Web/Netlify,
diagnóstico restrito e portão await. `git diff --check` limpo.

## Estado de liberação

Fonte estável para revisão do root. Nenhum full, commit, deploy, alteração de
timeout, SLO, limite, `.env` ou limpeza das fixtures foi executado por esta frente.
O root executará a suíte completa e publicará o candidato aprovado.

**O 504 ainda não é declarado corrigido no hospedado.** Após confirmação do
próximo deploy, falta repetir o leitor real com as duas aberturas, observar
locks/Server-Timing e verificar exportação com nova sessão própria, correlacionando
os request IDs aos logs. A/B e os dois tenants de desempenho permanecem preservados.
