# Parcelamentos e encerramento de sessão — candidato de lançamento

Data: 07/12/2026. Checkout: `C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas`, branch
`lancamento/validacao-2026-12-07`. Referências: `13-triagem.md` (AUD-007,
A10-01, A10-02), `07-api-idempotency-retry.md` e `10-node.md`.

## Causas confirmadas

- A criação de parcelamentos sorteava um nonce diferente para cada tentativa.
  A resposta perdida permitia criar novamente a mesma compra.
- A conversão de lançamento à vista lia o original antes da transação. Duas
  requisições podiam consumir o mesmo original e criar dois parcelamentos.
- O logout do titular espalhava uma Promise sem aguardar a revogação. A
  resposta era enviada antes da atualização e uma falha ficava sem tratador.
- O logout do operador já aguardava no servidor, mas sua tela descartava toda
  falha e apresentava a sessão como encerrada.

## Contrato do candidato

`POST /api/parcelamentos` e `POST /api/transacoes/:id/parcelar` aceitam
`chave_idempotencia` obrigatória no JSON: 8 a 100 letras ASCII, dígitos, hífen ou
sublinhado. A interface gera uma chave por abertura e reutiliza a chave e o
corpo congelado em toda tentativa de uma operação com resultado incerto.

A chave é separada por tenant, usuário e operação. O corpo completo participa
da impressão do pedido; a mesma chave com outro conteúdo responde 409 no campo
`chave_idempotencia`. Não há reenvio automático nem prazo de expiração: os
registros permanecem enquanto existir o schema do titular, incluindo após a
exclusão ou edição da compra. Uma repetição retorna a resposta original e não
recria parcelas apagadas. Chamadas internas do domínio preservam a opção sem
chave para os fluxos que já possuem a própria reivindicação atômica. HTTP sem
chave recebe 400 antes de tocar o banco. Compras idênticas legítimas usam chaves
distintas; nunca são deduplicadas pelo conteúdo.

A reivindicação, o efeito e a resposta persistida pertencem à mesma transação.
Repetições concorrentes aguardam a decisão da primeira transação no índice
único. Falha anterior ao commit desfaz também a reivindicação. A tabela usa a
cifra e a proteção RLS existentes; nenhuma resposta financeira fica em claro
na tabela física.

O logout só confirma e remove o cookie após a revogação terminar. Falha do
banco segue o fluxo de erro HTTP; a interface mantém o acesso local e informa
o erro. Sessões de titular e operador continuam em tabelas e credenciais
distintas.

O access token contém a família da sessão. A cada requisição, a fronteira HTTP
confere que essa família continua ativa no schema do titular. Logout revoga a
família inteira e invalida seu access imediatamente, sem afetar outro navegador.
Renovação e logout compartilham lock por tenant/família para impedir que uma
renovação em voo ressuscite a sessão. Tokens anteriores sem família exigem novo
login; não há compatibilidade que aceite access sem sessão persistida.

O contador de senha errada de titular e operador é serializado por schema e
e-mail. A recusa é lançada depois do commit da contagem; cinco tentativas
concorrentes alcançam o bloqueio, em vez de sobrescrever o contador.

## Verificação

- Regressão da folha principal observada vermelha sem chave e verde após o
  envio da chave: 24 testes passaram, sem banco.
- Regressão dos formulários legados observada vermelha para Enter/clique em
  paralelo e alteração do corpo após falha de rede; correção passou em dois
  testes sem banco.
- Regressões de parcelamento e logout observadas vermelhas: 6 falhas em 11
  casos antes do backend. Os casos de domínio/HTTP ficaram verdes após a
  migration 009 e a implementação.
- Root confirmou vermelho dos três casos novos de autenticação: contador
  concorrente do titular, contador concorrente do operador e access sobrevivendo
  ao logout. Confirmou verde de 83 testes em `auth-revogacao-concorrencia`,
  `auth`, `auth-http`, `admin` e `parcelamentos-idempotencia` após a correção.
- 30 testes sem banco passaram: estado da folha, envio idempotente dos
  formulários legados e ordem/falha da revogação. A exigência de chave no HTTP
  teve 2 testes vermelhos e depois 2 verdes; as fixtures antigas receberam uma
  chave por operação.
- Alvo exclusivo: PostgreSQL 17.6 sintético Docker `yf-lancamento-20261207`,
  TLS em `127.0.0.1:55437/yf_lancamento_sintetico`, com schemas efêmeros e
  migrations reais. Nenhum banco remoto ou de produção foi utilizado.
- A suíte completa será registrada no relatório consolidado do responsável
  pela execução. Este relatório não afirma que os 83 casos substituem a suíte.

## Revisão de locks de conversão

A revisão encontrou inversão entre `parcelar` (linha, depois advisory ao
excluir original) e edição/exclusão genéricas (advisory, depois linha).
`parcelamentos-lock.test.mjs` controla a concorrência pelo estado de `pg_locks`:
o editor segura o advisory e só continua quando a conversão está esperando.
O root confirmou o teste vermelho com deadlock real. A correção toma o mesmo
advisory da transação antes do `for update`; a suíte consolidada registra o
resultado verde. Não depende de uma pausa arbitrária para formar a disputa.

## CSV — A9-04 e A9-05

O parser não limitava células/linhas/colunas e a proposta de mapeamento usava
`Math.max(...linhas)`. Foram adotados tetos de 10 MiB, 100.000 linhas lógicas,
256 colunas por linha e 500.000 células totais, incluindo células e linhas
vazias. A recusa é `ErroDeCsv`, status 400, com limite e orientação para dividir
o arquivo. A amostra do delimitador lê no máximo 64 KiB e oito linhas; o parser
constrói campos por fatias em uma passagem. O mapeamento calcula o máximo por
iteração, sem espalhar as linhas como argumentos.

Três regressões ficaram vermelhas antes da correção e depois cinco testes novos
passaram. Os 14 testes puros antigos de CSV também passaram, incluindo BOM,
latin1, aspas, CRLF, colunas fora de ordem, sinal e datas. Uma comparação de
20.000 textos sintéticos com o parser anterior preservou conteúdo, linhas
físicas e erros. O cenário de 50.000 lançamentos continuou válido, com
mapeamento e centavos conferidos, medido em 180 ms nesta execução.

Medição em processos separados com 10 MiB de separadores: parser anterior,
534 ms e pico RSS de 459 MiB; caminho corrigido, recusa em 15 ms e pico RSS de
82 MiB. São medições desta máquina, não uma promessa de latência/memória em
outro ambiente. As 124.000 linhas não estouraram a pilha neste Node 24; ainda
assim eram aceitas sem limite. Agora recebem recusa explícita por linhas antes
do mapeamento, e o spread perigoso foi removido. Não houve alteração de teto de
benchmark existente.

## Origin e cookie — A2-03

Sem `Sec-Fetch-Site`, a allowlist permitia que um subdomínio de titular
enviasse uma mutação a outro titular: verificava apenas a família de domínios.
`avaliar` agora exige que um Origin presente corresponda exatamente ao Host
de destino. HTTPS segue obrigatório; a porta HTTPS padrão é equivalente e a
exceção de HTTP em loopback continua dependendo da flag de desenvolvimento.
Webhooks continuam dispensados de Origin ausente, mas um Origin presente não
pode atravessar hosts. `origemPermitida` mantém seu contrato de allowlist; a
amarração ao destino acontece em `avaliar`.

`lerCookie` também deixava o primeiro cookie homônimo vencer. Cookies não
informam Domain/Path no header recebido, então agora mais de uma ocorrência do
nome solicitado é ambígua e retorna `null`, inclusive com valores iguais. Um
único cookie válido conserva decodificação e nomes distintos não interferem.

Quatro regressões novas ficaram vermelhas e os seis testes puros de
`seguranca-origem-cookie.test.mjs` passaram após a correção. Incluem os quatro
métodos de mutação, domínios de titulares e hosts fixos, ausência de
`Sec-Fetch-Site`, loopback e webhook. Sintaxe e `git diff --check` passaram.
O responsável pela execução registra o rerun HTTP integrado e a suíte completa.

## Exclusão e resolução do schema — A3-02

O DROP tinha commit separado da exclusão do registro. Uma falha no DELETE
deixava o cadastro sem schema; um cache miss concorrente podia ler o cadastro
ainda presente e recriar o schema já apagado. A regressão controlou essa janela
com um trigger sintético no DELETE e espera observada em `pg_locks`.

`comCicloTenant` agora mantém advisory transacional em um pool runtime próprio,
de no máximo uma conexão, durante a preparação em cache miss e a exclusão. O
resolver relê o registro dentro da trava antes de preparar. A exclusão executa
DROP e DELETE na mesma transação do provisionador. A ordem das duas rotas de
exclusão é ciclo → cliente Stripe/runtime → provisionador. O helper reentra
somente para o mesmo tenant na mesma cadeia ativa; um callback que herde um
contexto já encerrado precisa adquirir outra trava.

As quatro regressões iniciais (rollback, ressurreição, privilégios e contexto
ALS encerrado) foram observadas vermelhas. Os cinco casos de ciclo passaram,
incluindo cache miss do titular A concorrendo com exclusão do B usando runtime
e coordenação com uma conexão cada; o runtime permaneceu disponível enquanto a
exclusão aguardava o ciclo. O cenário de dois titulares terminou em 1,47 s.

A migration de registro `007-exclusao-atomica.sql` concede ao provisionador
apenas USAGE no schema e SELECT/DELETE na view `assinantes` e sua base cifrada
`_yf_assinantes`. Não concede INSERT, UPDATE, sequência nem outras tabelas. Os
helpers de cifra já têm EXECUTE pelo bootstrap 003; triggers e cascatas não
exigiram novos grants. O teste executou como `yf_provisionador`, conservou RLS
forçada e confirmou ausência de leitura sem escopo ou em outro schema, recusa
de INSERT/UPDATE e exclusão das cascatas Telegram/Meta. O preflight de produção
recusa iniciar enquanto esses privilégios mínimos não existirem.

O custo adicional é um pool de coordenação com uma conexão por processo, criado
sob demanda. O teto total passa de runtime + 1 provisionador para runtime + 1
provisionador + 1 coordenação. Cache hits não tomam essa conexão; cache misses e
exclusões são serializados por ela dentro do processo e pelo advisory entre
instâncias. Migração e grants foram exercitados apenas no banco sintético;
nenhuma alteração foi aplicada em produção.

## Criação de operador — A7-05

O painel criava o operador e só entregava a senha aleatória na resposta. Se a
conexão caísse após o commit, o reenvio encontrava o e-mail existente e não
entregava a credencial daquela criação. A rota agora exige chave de
idempotência por abertura do formulário. A intenção é separada por autor,
operação e chave; fingerprint do corpo diferente recebe 409. Repetições
concorrentes aguardam a reivindicação única e repetem a resposta original.

A migration de registro `008-pedidos-operador.sql` cifra o fingerprint e a
resposta, incluindo `senha_inicial`, pelo mecanismo autenticado existente e
aplica RLS forçada. A senha continua sendo sorteada pelo servidor, com os
mesmos 144 bits, e o cadastro do operador continua contendo só o hash. A
resposta cifrada é uma exceção restrita para replay da intenção pelo autor;
não existe rota GET de recuperação nem retorno da senha na listagem, ficha ou
trilha. Não foi inventado TTL: esses registros não expiram automaticamente.

O formulário usa o envio idempotente existente: uma chave por abertura, trava
de envio concorrente e corpo congelado enquanto a resposta é incerta. Uma
falha de rede conserva o formulário e orienta tentar novamente ali. A criação,
a auditoria e a resposta cifrada fazem parte do mesmo commit; validação
recusada libera a chave para corrigir o cadastro.

As regressões de concorrência/replay, conflito de corpo e HTTP sem chave foram
observadas vermelhas. Os cinco casos novos passaram após a correção, incluindo
autenticação com a senha repetida, um único operador e evento de auditoria,
ausência da senha no armazenamento físico, isolamento entre autores e rollback
da reivindicação. O grupo com `admin.test`, envio da interface, portão de await
e schema terminou com 67/67 testes verdes, sem skips, em 33,92 s. As fixtures
antigas receberam chaves por operação; nenhum teste foi removido.
