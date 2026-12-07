# D7 — compras iguais preservadas na importação

Data: 07/12/2026. Escopo autorizado na retomada do lançamento, sem produção,
serviço externo ou custo. Banco dos testes: Docker sintético local com TLS,
`127.0.0.1:55437/yf_lancamento_sintetico`; schemas descartáveis sob o guard da suíte.

## Causa e correção

O hash por conta/data/valor/descrição tratava a segunda compra legítima como
repetição. A correção anterior da AUD-008 evitava abortar o lote, mas ainda a
omitía. Agora a prévia conserva a ocorrência adicional, com identidade
estável e revisão explícita. Pendências não entram em seleção individual,
marcar todas, totais ou confirmação. O titular escolhe compra distinta ou
repetição. O servidor relê essa decisão e a classificação sob a trava por
conta antes de gravar.

A identidade usa a ocorrência entre campos iguais no arquivo; uma compra
explicitamente distinta entre documentos também usa o hash dos bytes.
Reenvio dos mesmos bytes conserva a identidade, inclusive se só a segunda
ocorrência foi selecionada. FITID continua preferido; a mesma identidade
bancária não aceita override para multiplicar uma compra. A ambiguidade
entre formatos sem identificador suficiente continua conservadora: nenhuma
nova compra é autorizada automaticamente.

Os índices em memória conservam representantes para grupos de ocorrências
iguais, evitando percorrer uma lista crescente para cada repetição.
Permanecem limites, unicidade e trava transacional existentes. Sem migration.

## RED e GREEN

Regressões foram criadas antes da mudança de domínio. A primeira execução
mostrou 4 falhas e 1 sucesso: colisão de hashes entre duas compras iguais,
perda da primeira ao selecionar só a segunda e ausência de revisão nas duas
formas de sobreposição. O teste de FITID já passava. Depois foi acrescentada
uma regressão de confirmação concorrente e reforçado o teste que tenta
multiplicar FITID por escolha explícita.

```powershell
node --import=./tests/setup.mjs --test --test-concurrency=2 tests/importacao-ocorrencias.test.mjs tests/importadores.test.mjs tests/importacao-bancos.test.mjs tests/importacao-normalizada.test.mjs tests/lancamentos-dados.test.mjs
```

Resultado: **126/126 passaram, 0 falhas, 0 skips, 124.826 ms**.
[TAP da rodada](d7-importacao-green.tap). Inclui os oito formatos de cada um
dos quatro bancos sintéticos, replay, reversão, sobreposição entre formatos,
recusa HTTP 409 antes de decidir, total persistido, atomicidade, parcelas,
pagamento de fatura e seleção da prévia. As expectativas antigas de dedupe
entre formatos foram substituídas por provas mais conservadoras: nenhuma
linha nova automática, recusa da pendência e revisão explícita como repetição,
com total de lançamentos preservado.

```powershell
node --import=./tests/setup.mjs --test --test-concurrency=2 tests/importacao-ocorrencias.test.mjs tests/importacao-historica.test.mjs
```

Resultado: **12/12 passaram, 0 falhas, 0 skips, 19.574 ms**.
[TAP complementar](d7-complemento-green.tap). Esse comando inclui o reforço
final contra override de FITID. Verificação sintática dos módulos alterados e
`git diff --check` também passaram.

## Medição de volume

Um schema migrado vazio e conta sintética classificaram 50.000 linhas com
mesma data/descrição/valor e um hash de arquivo comum. Foram preservadas
**50.000 identidades**, com **49.999 pendências** de revisão, em **1.562 ms**;
RSS máximo do processo **152 MiB**. [Resultado medido](d7-50000.json).
Não houve mudança de teto de entrada, benchmark ou teste.

## Arquivos e limites da prova

Domínio: `src/dominio/importacao.mjs`, comentário de contrato em
`src/importadores/dedupe.mjs`. Interface: `src/web/telas.js` e
`src/web/lancamentos-dados.js`. Novo teste:
`tests/importacao-ocorrencias.test.mjs`; demais testes e README atualizados.
Decisão registrada no ADR-0071 e na linha D-7 da triagem.

A decisão de uma linha descartada não cria lançamento nem prova durável de
que outro documento representa a mesma compra. Assim, arquivos com bytes
diferentes e sem identificador suficiente podem exigir nova revisão; o
servidor não insere a ambiguidade sozinho. Não há dedupe semântico capaz de
provar duas compras iguais sem identificador. O replay de ocorrências já
importadas nos mesmos bytes é coberto. Navegador e suíte completa são a
integração final conduzida pelo root, além destas provas focadas.

## Integração de navegador

O circuito real de D7 expôs e corrigiu uma corrida de atualização que fechava
um novo formulário aberto durante a releitura da base. Regressão determinística
RED/GREEN com componente real, foco e texto preservados, descrita em
[Atualização e modal](atualizacao-modal.md). A navegação explícita continua
fechando o modal.
