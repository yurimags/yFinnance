# A.4: offensive-business-logic

**Data:** 30/09/2026 · **Skill:** `offensive-business-logic` · **Alvo:** `src/dominio/transacoes.mjs`, `parcelamentos.mjs`, `faturas.mjs`, `orcamentos.mjs`, `reconciliacao.mjs`, `assinaturas.mjs`, `importacao.mjs`, `admin.mjs`, `src/cobranca.mjs` (com `src/core/assinantes.mjs`, que ele chama), e as rotas que os expõem em `src/http/api.mjs`
**Método:** o fluxo da skill: (1) cada fluxo de dinheiro virou uma máquina de estados (lançamento → fatura → pagamento; parcelamento; orçamento com rollover; reconciliação → resolução; recorrência → provisionamento; lote de importação; assinante `pendente/ativa/inadimplente/cancelada` + suspensão + licença; operador); (2) para cada transição, quem chama, em que estado, com que entrada, quantas vezes; (3) sondagem pelos quatro eixos (estado, identidade, entrada, frequência); (4) encadeamento. Adaptações: o "teste ofensivo" foi contra o CÓDIGO, nunca contra produção, preview ou API externa. As provas executadas usam as funções reais em `node`, sem rede e sem `DATABASE_URL`: funções puras direto, e as que tocam banco (`aplicarEvento`, `saldoAcumulado`) sobre um **pool falso em memória** injetado por `abrir(schema, { pool })` (`src/core/banco.mjs`), que responde só às consultas do caminho exercitado (scripts em scratchpad, fora do repositório). O eixo "frequência" (corrida) foi conferido e não é reportado aqui: é o A7-02/A7-03. As 11 regras do README e os ADRs 0004, 0013, 0015, 0016, 0019, 0022, 0023, 0033, 0036, 0057 e 0058 foram conferidos antes de cada acusação.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 2 |
| Média | 6 |
| Baixa | 1 |

O motor financeiro resiste ao ataque de fronteira: a regra 3 não se quebra por edição (a view decide por `pagamento_de_fatura_id`, não pela categoria), valores negativos são normalizados em todo ponto de entrada manual, e o pagamento sequencial de fatura, o `parcelar` e o desfazer de lote têm guarda de estado. Os achados estão em três outros lugares: **(a)** a cobrança, onde a compra duplicada deixa o próprio cliente pagando duas assinaturas sem conseguir cancelar a certa (variante do A1-01); **(b)** o painel, onde não existe como desativar um operador nem revogar a sessão dele, e o procedimento documentado para senha perdida acumula credenciais vivas; **(c)** caminhos laterais que furam decisões já tomadas: a importação reabre o "valor que tijolava a conta" do ADR-0058, a edição de lançamento aceita mexer nas pernas do pagamento de fatura, o rollover com mais de 36 meses lê a janela errada, o estorno não abate orçamento, e mudar o dia do salário automático o triplica.

## Mapa das máquinas de estado (resumo)
| fluxo | transições conferidas | onde fura |
|---|---|---|
| assinante | checkout → `ativa`; `invoice.*` → `ativa`/`inadimplente`; `subscription.*` → estado do Stripe; operador → qualquer estado | vínculo por e-mail sobrescreve o existente (A4-01, raiz A1-01); empate de segundo (A6-01) |
| operador | criar (`POST /api/admin/admins`), login, sessão 8 h | nenhuma transição de saída: sem desativar, sem revogar, sem trocar senha (A4-02) |
| lote de importação | upload → prévia → confirmar → desfazer | `confirmar` grava o corpo do cliente sem validação de domínio (A4-03) |
| pagamento de fatura | registrar (guarda sequencial) → desfazer | as pernas continuam editáveis e excluíveis pela rota genérica (A4-04) |
| orçamento | definir, copiar, rollover recalculado | janela de 36 meses ancorada no mês errado (A4-05); estorno não abate (A4-06) |
| recorrência automática | provisionar (guarda por data exata) | trocar o dia gera outra série (A4-07) |
| reconciliação | conferir → resolver (`conciliar`/`ajustar`/`ignorar`) | `conciliar` sem a guarda de delta zero; `ajustar` com delta gravado (A4-08) |

## Achados

### A4-01: a compra duplicada deixa o cliente pagando duas assinaturas, e o cancelamento pelo portal derruba o acesso enquanto a outra continua cobrando
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/cobranca.mjs:93-95` (ramo do e-mail em `acharAssinante`), `src/core/assinantes.mjs:351-352` (sobrescrita dos ids), `src/http/api.mjs:647` (o portal abre o `stripe_customer_id` gravado)
- **Severidade:** Alta
- **Cenário de falha:** é a variante "compra duplicada" do A1-01, sem atacante nenhum. O cliente V conclui o Payment Link duas vezes (duplo clique, duas abas, ou "não chegou o e-mail, paguei de novo") com o mesmo e-mail. O Stripe cria `cus_1/sub_1` e `cus_2/sub_2`, e cobra as DUAS todo mês. No app: (1) o segundo checkout casa V pelo e-mail e troca os ids para `cus_2/sub_2`; (2) V vê a cobrança dupla e abre "Gerenciar assinatura", que leva ao portal de `cus_2`, o único que o app conhece; `sub_1` não aparece ali; (3) V cancela a que vê: `customer.subscription.deleted` de `sub_2` casa por assinatura e põe V em `cancelada`, com 402 no app e `retencao_ate` correndo, **enquanto `sub_1` continua ativa e cobrando**; (4) 30 dias depois, a renovação de `sub_1` traz `customer_email` e religa V por e-mail, com ids `cus_1/sub_1`. Resultado: V pagou o mês inteiro bloqueado, e o app nunca oferece o caminho para cancelar a cobrança excedente. Se V não cancela nada, cada fatura de cada assinatura alterna os ids gravados, e o portal mostra um cliente diferente a cada renovação. O A1-01 descreve a queda do vínculo; o que este caso acrescenta é que a vítima é o próprio pagante, que a cobrança dupla fica sem saída pelo produto, e que o vínculo **alterna** a cada fatura em vez de "voltar".
- **Prova:** o `aplicarEvento` real, sobre pool falso em memória (script `a4-cobranca.mjs` no scratchpad):
  ```
  == S1 compra duplicada: cancela a duplicada pelo portal e perde o acesso pagando a outra
  evt_s1a  checkout.session.completed     aplicado=true  -> estado=ativa cus=cus_1 sub=sub_1
  evt_s1b  checkout.session.completed     aplicado=true  -> estado=ativa cus=cus_2 sub=sub_2
  evt_s1c  customer.subscription.deleted  aplicado=true  -> estado=cancelada cus=cus_2 sub=sub_2
    +2d: temAcesso=false retencaoVencida=false graca_ate=null retencao_ate=2026-11-30T13:00:00.000Z
    +29d: temAcesso=false ...
  == S1b a renovação da sub_1 (invisível no portal de V) religa pelo e-mail
  evt_s1d  invoice.payment_succeeded      aplicado=true  -> estado=ativa cus=cus_1 sub=sub_1
    +31d: temAcesso=true retencaoVencida=false graca_ate=null retencao_ate=null
  ```
  ```js
  // src/http/api.mjs:647
  const customerId = ctx.assinante.stripe_customer_id;
  ```
- **Correção proposta:** a mesma do A1-01, com a extensão que este caso exige: no ramo do e-mail, se o assinante achado já tem `stripe_customer_id` diferente do evento, **não aplicar** e gravar em `stripe_eventos.motivo` "e-mail casou com assinante já vinculado a outro cliente (possível compra duplicada)", para o operador reembolsar e cancelar a excedente no Dashboard. Um teste em `tests/cobranca.test.mjs` com a sequência S1.
- **Conflita com ADR?** não. ADR-0042 fixa a ordem assinatura → cliente → e-mail; o comentário de `acharAssinante` (`src/cobranca.mjs:73-75`) diz que o e-mail "só serve ao PRIMEIRO evento de um cliente novo", e o código não aplica essa restrição.
- **Status:** aberto. ⚠️ **Mesma causa raiz do A1-01**: deduplicar no A.13.

### A4-02: não há como desativar um operador nem revogar a sessão dele, e o procedimento documentado de senha perdida acumula credenciais vivas
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/http/api.mjs:1035` (`POST /api/admin/admins`, a única transição de operador), `src/dominio/admin.mjs:436` (`revogarTudo`, sem chamador em rota), `src/dominio/admin.mjs:329` e `:420` (as checagens de `ativo`, que nada escreve), `docs/admin.md:325`, `src/http/api.mjs:1025`
- **Severidade:** Alta
- **Cenário de falha:** a senha do operador O vaza (ou O é desligado da empresa). Com a sessão de O, o invasor chama `POST /api/admin/admins` com um e-mail seu e recebe `senha_inicial` na resposta: um operador de reserva, com poder total (estado, plano, licença, suspensão, exclusão fora da retenção). O dono descobre e quer reagir pelo produto: **não há rota** que ponha `ativo = 0`, que apague operador, que revogue `admin_sessoes` ou que troque senha (`admins.mjs` não tem `trocarSenha`, admin.md §8). As checagens `if (!a.ativo)` existem em `autenticar` e `verificarSessao`, mas nenhum código de `src/` escreve `ativo`; `revogarTudo` só existe no módulo. A única saída é SQL manual no `registro` de produção, que é exatamente o que a Fase T quis eliminar ("empurra quem precisa de um acesso novo para editar o banco de produção direto", `src/http/api.mjs:1011-1013`). O mesmo buraco aparece sem invasor: o procedimento documentado para senha perdida é "recriado como operador novo" (`docs/admin.md:325`) e "o caminho é apagar e criar outro" (`src/http/api.mjs:1025`), mas "apagar" não existe; cada recuperação deixa a credencial antiga válida para sempre.
- **Prova:** por leitura e grep:
  ```
  $ grep -rn "revogarTudo" src --include=*.mjs | grep -v "export async function"
  src/dominio/auth.mjs:417   (é o revogarTudo do TITULAR, outro módulo)
  src/http/api.mjs:1605      (idem, auth.revogarTudo)
  $ grep -rn "ativo" src --include=*.mjs     → só leituras em src/dominio/admin.mjs:127, :329, :420
  ```
  A lista de rotas do painel (`src/http/api.mjs:971-1310`) tem `POST /api/admin/admins` e nenhum `PUT`/`DELETE` sobre operador.
- **Correção proposta:** uma rota `POST /api/admin/admins/:id/desativar` que, na mesma transação, grave `ativo = 0`, chame `revogarTudo(b, id, 'desativado pelo painel')` e registre `desativar_operador` na trilha; recusar desativar o último operador ativo e a si mesmo. Corrigir `docs/admin.md:325` e `src/http/api.mjs:1025` para apontar essa rota.
- **Conflita com ADR?** não. ADR-0057 cria a segunda identidade e não declara a ausência de desativação; o não-objetivo "todo admin pode tudo" (admin.md §8, ADR-0056 §2) trata de níveis de permissão, não de revogar quem não deveria mais ter nenhuma. É o caminho C-09 do A.1.
- **Status:** aberto

### A4-03: `POST /api/importar/confirmar` grava valores acima do teto do ADR-0058 e reabre a conta tijolada
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/importacao.mjs:421-429` e `:472-476` (insere `i.valor_centavos`, `i.data` e `i.descricao_original` do corpo sem validar), `src/http/api.mjs:402-412` (repassa `corpo.itens`), `src/core/money.mjs:84` (`paraCentavos` só confere o inteiro seguro), `src/importadores/` (nenhuma chamada a `ehCentavosValidos`)
- **Severidade:** Média
- **Cenário de falha:** o titular importa um CSV (dele, ou encaminhado por alguém) com duas linhas de valor `90.071.992.547.409,91`. O leitor aceita, a prévia mostra "2 novas", o titular confirma, e as duas linhas entram com `9007199254740991` centavos cada (R$ 90 trilhões, 9 milhões de vezes o teto). A partir daí `transacoes.totais` e o saldo das contas somam acima de 2^53, e `paraInteiro` responde 500 (`src/dominio/transacoes.mjs:72-73`, `src/dominio/contas.mjs:224-241`): o painel, `/api/contas` e `/api/transacoes/totais` caem. É o defeito exato que o ADR-0058 §2 fechou para o lançamento manual, dizendo que o estado "já não pode nascer" e que o teto mora em `ehCentavosValidos` "que todos os módulos passam". A importação não passa. Pelo corpo da API a porta é mais larga ainda: `data` só precisa casar a regex do `CHECK`, então `2026-02-31` entra e depois faz `faturaDaCompra` lançar em `vincularCompras` para o cartão inteiro; e `descricao_original` entra sem o teto de texto do ADR-0058 §3. A recuperação existe (`/api/integridade` nomeia as linhas em `valor_acima_do_teto`, e o lote se desfaz), por isso Média.
- **Prova:** as funções reais do leitor e do teto:
  ```
  csv valores [ 9007199254740991, 9007199254740991 ] rejeitadas 0
  ehCentavosValidos [ false, false ] TETO 1000000000
  soma segura? false
  ofx 9007199254740991          (valorOfx aceita o mesmo valor)
  exigirDataISO recusa: data precisa ser "YYYY-MM-DD" válida (entrada: "2026-02-31")
  faturaDaCompra lança: data precisa ser "YYYY-MM-DD" válida (entrada: "2026-02-31")
  ```
  ```
  $ grep -rn "ehCentavosValidos\|TETO" src/importadores/ src/dominio/importacao.mjs   → nenhuma linha
  ```
- **Correção proposta:** em `confirmar`, antes de abrir a transação, validar cada item aceito como `transacoes.validar` valida: `ehCentavosValidos(valor) && valor !== 0`, `exigirDataISO(data)`, `limitarTexto(descricao_original)`; e recusar o lote inteiro com 400 nomeando a linha. Um caso em `tests/teto-monetario.test.mjs` pela porta da importação.
- **Conflita com ADR?** não. Cumpre o ADR-0058 §2 e §3, que prometem o teto em todo ponto de entrada.
- **Status:** aberto

### A4-04: a edição e a exclusão genéricas de lançamento aceitam mexer nas pernas do pagamento de fatura e nas parcelas
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/transacoes.mjs:528-558` (`atualizar`) e `:560-573` (`excluir`), expostos sem guarda em `src/http/api.mjs:307-308`; o formulário em `src/web/telas.js:944-949` e `:1045-1054`
- **Severidade:** Média
- **Cenário de falha:** o titular pagou a fatura de R$ 3.800,00 (duas pernas, `faturas.total_pago_centavos = 380000`, status `paga`). (1) Abre a perna de entrada no cartão pelo extrato e clica **Excluir**: a rota aceita, limpa o `transferencia_par_id` da outra perna e apaga. O cartão volta a mostrar a dívida inteira, a fatura continua `paga`, e a perna de saída fica órfã. (2) Ou edita a perna de saída de −3.800,00 para −380,00: o saldo da conta corrente "ganha" R$ 3.420,00 que não existem, e a fatura segue `paga` com `total_pago_centavos` antigo (`atualizarStatus` lê a coluna, não as pernas, `src/dominio/faturas.mjs:250-251`). (3) Na parcela 3/10, o formulário só **avisa** que "mudá-los aqui deixaria a soma das parcelas diferente do total" e salva mesmo assim. Nos três casos a regra 3 não se quebra (a view exclui pela coluna `pagamento_de_fatura_id`), mas as regras 6.3 e 6.5 sim: `/api/integridade` passa a acusar `pagamento_desbalanceado`, `pagamento_sem_par` ou a soma do parcelamento. E (4) excluir a perna de SAÍDA bate no `faturas.pagamento_transacao_id ... on delete restrict` e volta 500 (`23503` não tratado), não 409. O `parcelar` já recusa exatamente essas linhas (ADR-0033, `src/dominio/parcelamentos.mjs:299-301`); `atualizar` e `excluir` não.
- **Prova:** por leitura: `atualizar` valida só conta, data, valor, descrição, categoria e método (`src/dominio/transacoes.mjs:389-465`), sem olhar `pagamento_de_fatura_id`, `transferencia_par_id` ou `parcelamento_id`; `excluir` (`:566`) desfaz o par antes de apagar. As verificações que o detectam depois estão em `src/dominio/invariantes.mjs:80-107`.
- **Correção proposta:** em `atualizar`, recusar com 409 a mudança de `valor_centavos`, `data` ou `conta_id` quando `pagamento_de_fatura_id` ou `parcelamento_id` não é nulo (a correção é "desfazer pagamento" ou "editar o parcelamento", como o aviso da tela já diz); em `excluir`, recusar com 409 a perna de pagamento, apontando `DELETE /api/faturas/:id/pagamento`.
- **Conflita com ADR?** não. Estende ao `atualizar`/`excluir` a recusa que o ADR-0033 já fixou para o `parcelar`, e o ADR-0015 ("corrigir valor é desfazer e registrar de novo").
- **Status:** aberto

### A4-05: o rollover de um orçamento com mais de 36 meses de história soma a janela errada
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/orcamentos.mjs:193-212` (`saldoAcumulado`), com o teto em `:48`
- **Severidade:** Média
- **Cenário de falha:** o laço começa no **primeiro** mês orçado e para depois de 36 voltas, mesmo sem ter chegado ao mês pedido. O comentário do teto diz "quantos meses o rollover **retrocede**", ou seja, a janela deveria terminar no mês anterior ao pedido. Três casos, com R$ 100,00/mês e rollover ligado desde 01/2023: (A) sem gasto, 09/2026 recebe a soma de 01/2023 a 12/2025 e ignora 2026; (B) basta **um** orçamento esquecido em 01/2020 para a janela virar 2020-2022, os meses vazios zerarem a cadeia, e o rollover de 09/2026 dar **zero**; (C) um estouro de R$ 500,00 em 03/2026 não reduz o disponível de 09/2026, o que contradiz o ADR-0023 ("o estouro também rola"). A tela mostra `disponivel_centavos` e o alerta de ritmo calculados sobre esse número.
- **Prova:** o `saldoAcumulado` real, sobre pool falso (script `a4-rollover.mjs` no scratchpad):
  ```
  A: 45 meses contínuos, gasto 0 -> esperado 440000; obtido 360000 | meses lidos: 2023-01 .. 2025-12 (36)
  B: + orçamento solto em 01/2020 -> esperado 440000; obtido 0     | meses lidos: 2020-01 .. 2022-12 (36)
  C: estouro de R$ 500 em 03/2026 -> esperado 310000; obtido 360000 | meses lidos: 2023-01 .. 2025-12
  ```
  (Em A e C, "esperado" com o teto aplicado para trás é 36 × 10000 − estouros = 360000 e 310000; B deveria dar 360000.)
- **Correção proposta:** começar em `max(primeiro, mes − 36)` (`somarMesesNoMes(mes, -MAX_MESES_ROLLOVER)`) e iterar até `mes`, exclusivo. Um teste com orçamento a mais de 36 meses e um estouro recente.
- **Conflita com ADR?** não. Cumpre o ADR-0023 (recalculado, e o estouro rola).
- **Status:** aberto

### A4-06: o estorno não abate o gasto do orçamento, e a regra 7 depende de uma coluna que nenhum código grava
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/orcamentos.mjs:176` (`gastoDaCategoria`) e `:342` (`gastoForaDoOrcamento`), ambos com `valor_centavos < 0`; `README.md:125` (regra 7, "onde é garantida: `estorno_de_id`"); o painel em `src/web/telas.js:197` e `:228`
- **Severidade:** Média
- **Cenário de falha:** orçamento de Eletrônicos R$ 1.000,00 em setembro. O titular compra um fone de R$ 800,00 no cartão, devolve, e a fatura traz o estorno de +R$ 800,00 na mesma categoria. O relatório por categoria mostra gasto líquido zero (é o que `tests/dominio.test.mjs:358` prova), mas o orçamento soma só os valores negativos: gasto R$ 800,00, 80%, alerta "acelerado". Com uma segunda compra de R$ 300,00, o orçamento acusa "estourado" (R$ 1.100,00 de R$ 1.000,00) com R$ 300,00 gastos de fato, e com rollover o falso estouro rola para outubro. No painel, o mesmo estorno entra em "Entradas do mês" e não reduz a barra de despesas (`despesas: Math.abs(s.saidas)`). A regra 7 diz "estorno reduz a despesa, não é receita", e aponta `estorno_de_id` como garantia; nenhum código de `src/` grava essa coluna (o único teste a preenche com `UPDATE` cru, `tests/dominio.test.mjs:365`), e nenhuma agregação a lê.
- **Prova:**
  ```
  $ grep -rn "estorno_de_id" src/dominio src/importadores src/http | grep -v COLUNAS
  src/dominio/transacoes.mjs:567:    await db.executar('update transacoes set estorno_de_id = null where estorno_de_id = $1', [id]);
  ```
  ```sql
  -- src/dominio/orcamentos.mjs:175-179
  select coalesce(sum(valor_centavos), 0)::bigint as s from v_transacoes
   where conta_no_resultado = 1 and valor_centavos < 0 and left(data, 7) = $1 and (categoria_id = $2 or ...)
  ```
- **Correção proposta:** no orçamento, somar o líquido da categoria (`sum(valor_centavos)` sem o filtro de sinal, limitado a zero por baixo, igual ao `despesas_categorizadas` de `transacoes.totais`); no README, trocar a "garantia" da regra 7 para o que de fato a sustenta (o sinal dentro de categoria de despesa) ou passar a gravar `estorno_de_id` na importação. Um teste de orçamento com compra e estorno na mesma categoria.
- **Conflita com ADR?** não. Nenhum ADR trata de estorno; o README (regra 7) é o que o código contraria.
- **Status:** aberto

### A4-07: mudar o dia de uma recorrência automática lança de novo os meses já provisionados
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/assinaturas.mjs:234-238` (guarda "uma por data", por `assinatura_id` + data exata); disparado ao salvar em `src/web/telas.js:3736-3738`
- **Severidade:** Média
- **Cenário de falha:** o titular tem "Salário" de R$ 5.000,00, dia 5, com lançamento automático desde 05/07/2026; o app já provisionou 05/07, 05/08 e 05/09. Em 20/09 o salário passa a cair dia 8, e ele edita a recorrência para `dia_cobranca = 8`. O salvar chama `provisionar`, que para cada mês da janela procura um lançamento da recorrência **na data 08**, não acha, e cria 08/07, 08/08 e 08/09. São R$ 15.000,00 de receita que não existiu, somados aos três salários originais; a tela até avisa "Salvo. 3 lançamento(s) já provisionado(s)". O mesmo acontece se ele corrigir a data de um lançamento provisionado para o dia real do crédito (o original some da data procurada e volta no próximo salvar) ou excluir um mês sem salário.
- **Prova:** a função pura das datas, e a guarda por leitura:
  ```
  2026-07 antes 2026-07-05 depois 2026-07-08 true
  2026-08 antes 2026-08-05 depois 2026-08-08 true
  2026-09 antes 2026-09-05 depois 2026-09-08 true
  ```
  ```js
  // src/dominio/assinaturas.mjs:235-238
  const jaTem = await db.um('select 1 from transacoes where assinatura_id = $1 and data = $2', [a.assinatura_id, data]);
  ```
  `tests/renda.test.mjs` cobre "provisionar duas vezes não duplica" com a recorrência intacta; nenhum caso muda o dia.
- **Correção proposta:** a guarda passa a ser por mês de competência (`assinatura_id = $1 and left(data, 7) = $2`, para as periodicidades mensais ou maiores) e, para lançamento excluído pelo titular, registrar a supressão (ou não reprovisionar mês que já teve lançamento da recorrência). Um teste que provisiona, muda o dia e provisiona de novo.
- **Conflita com ADR?** não. É a guarda 2 do próprio cabeçalho da função ("uma por data ... segura de chamar quantas vezes for").
- **Status:** aberto

### A4-08: a resolução de reconciliação aceita "conciliar" com delta diferente de zero e "ajustar" com o delta gravado, não o atual
- **Skill de origem:** offensive-business-logic
- **Onde:** `src/dominio/reconciliacao.mjs:249-250` (a promessa) contra `:272-283` (o ramo `conciliar`, sem a guarda), e `:285-309` (o `ajustar` usa `rec.delta_centavos`)
- **Severidade:** Baixa
- **Cenário de falha:** (1) a conferência de 30/09 diverge em −R$ 500,00; `POST /api/reconciliacoes/:id/resolver` com `{modo: 'conciliar', transacao_ids: [qualquer]}` marca a reconciliação como resolvida e os lançamentos como conciliados, com o delta ainda lá. O comentário diz que esse modo "só é aceito se o delta for zero, senão seria varrer para debaixo do tapete", e o código não confere. (2) A conferência diverge em +R$ 100,00 porque faltou lançar um depósito; o titular lança o depósito à mão (o delta real agora é zero), e depois resolve a pendência antiga com `ajustar`: o app cria um ajuste de +R$ 100,00 a partir do delta gravado, e o saldo passa a divergir do extrato em R$ 100,00, com `conciliarAte` carimbando tudo até a data como conferido. Baixa porque a tela de Conferência saiu da interface (ADR-0036) e só a API alcança o fluxo.
- **Prova:** por leitura: no ramo `conciliar` não há referência a `rec.delta_centavos`; no `ajustar`, o valor inserido é `rec.delta_centavos` (`:296`), sem `saldoCalculado` novo. Nenhum teste exercita `modo: 'conciliar'` (`grep` em `tests/`: só `ignorar` e `ajustar`).
- **Correção proposta:** em `resolver`, recalcular `saldoCalculado(conta, rec.data)` e o delta atual; recusar `conciliar` com delta ≠ 0 e recusar `ajustar` quando o delta atual difere do gravado (devolvendo o atual, para uma conferência nova).
- **Conflita com ADR?** não. Cumpre o ADR-0016 ("o app não corrige nada por conta própria"). A corrida no mesmo `resolver` é o A7-03 e não entra aqui.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **A1-01** (vínculo por e-mail sobrescreve cobrança existente): ponto de partida do A4-01, que é variante da mesma causa.
- **A6-01** (empate de `created` na guarda `eventoEm <= ultimo_evento_em`, `src/core/assinantes.mjs:332`): reproduzido aqui com o `aplicarEvento` real, sobre pool falso, no caso "última tentativa falha e o Stripe cancela no mesmo segundo": o `customer.subscription.deleted` sai `IGNORADO-POR-ORDEM`, o assinante fica `inadimplente` com `retencao_ate = null`, e em +400 d `temAcesso=false retencaoVencida=false`. Consequência a somar ao A6-01: sem `cancelada`, o titular não alcança `/api/retencao/exportar` (`src/http/rotas.mjs:734`) e a varredura de retenção nunca o apaga.
- **A6-03** (nenhum evento confere produto/`STRIPE_PRICE_ID`): o mesmo vale para o nascimento de assinante por `invoice.payment_succeeded`, que também cria linha (`src/cobranca.mjs:161`, guarda `estado === 'ativa' && email`), apesar do comentário das linhas 150-153 falar só em checkout.
- **A7-02/A7-03** (guardas de estado lidas fora da transação): pagamento de fatura duas vezes em paralelo (`src/dominio/faturas.mjs:388-395`), ajuste de reconciliação duplo (`src/dominio/reconciliacao.mjs:263`), `parcelar` e desfazer lote. O eixo "frequência" da skill foi conferido e cai todo aí.
- **qa-postgres A** (`Banco` compartilhado por assinante entre requisições): torna indefinido o desfecho de qualquer corrida do A7 no mesmo assinante.
- **qa-postgres C** (cota por `count()` sem trava, caminho C-22): não reprovado.
- **Não-objetivos:** o operador marcando `ativa` à mão (C-10) é a exceção declarada da rota (`src/http/api.mjs:1165-1190`) e "todo admin pode tudo". Registro só que a contenção que o comentário promete ("a mão do operador vale ATÉ a cobrança falar") não existe para uma assinatura já `deleted` no Stripe, que nunca mais emite evento: ali o `ativa` do operador é permanente. A trilha registra o ato; não virou achado.
- **Reembolso e disputa** (variantes pedidas do C-01): `charge.refunded` e `charge.dispute.*` não estão em `TIPOS_TRATADOS` (`src/integracoes/stripe.mjs:226-233`), e o acesso segue o estado da assinatura no Stripe. É a decisão do ADR-0043 §4 ("o Stripe é autoridade sobre pagamento"): reembolsar sem cancelar é ato do operador no Dashboard. Não virou achado.

## Verificado e correto
- Regra 3 não se quebra por edição de categoria: `conta_no_resultado` decide por `pagamento_de_fatura_id`/`transferencia_par_id` antes da categoria: `src/migrations-pg/tenant/001-inicial.sql:731-737`.
- Fatura aceita um pagamento em sequência (409 no segundo) e recusa fatura vazia, cartão pagando cartão e o próprio cartão: `src/dominio/faturas.mjs:390-407`.
- Valor do pagamento normalizado por `Math.abs` e limitado por `ehCentavosValidos`: `src/dominio/faturas.mjs:412-416`.
- Parcelamento: `n` entre 2 e 99, parcela de zero recusada, soma conferida contra o total dentro da transação: `src/dominio/parcelamentos.mjs:144-178`, `:257-261`.
- `parcelar` recusa parcela, conciliado, transferência e pagamento de fatura, e remove o original no mesmo `SAVEPOINT`: `src/dominio/parcelamentos.mjs:290-325`.
- Edição de parcelamento propaga só para futuras não conciliadas: `src/dominio/parcelamentos.mjs:389-402`.
- Orçamento só em categoria de despesa e só com valor positivo: `src/dominio/orcamentos.mjs:84-94`.
- Assinatura: sinal decidido pelo `tipo`, não pelo usuário; tolerâncias com piso: `src/dominio/assinaturas.mjs:306-352`.
- Lançamento manual: valor zero recusado, teto aplicado, `descricao_original` imutável: `src/dominio/transacoes.mjs:407-415`, `:535-538`.
- Desfazer lote preserva o que o titular editou e recusa lote já desfeito: `src/dominio/importacao.mjs:537`, `:546-558`.
- Licença: `dias` entre 1 e 3650, `estender` soma ao fim só se ele ainda não venceu: `src/core/assinantes.mjs:438-454`.
- Suspensão vence a assinatura paga e a licença vencida fecha o acesso, antes do `switch` de estado: `src/core/assinantes.mjs:520-526`.
- Estado pelo operador não passa `eventoEm`, e `cancelada` preserva `retencao_ate` já existente, então o painel não encurta a retenção para excluir: `src/core/assinantes.mjs:343`, `src/http/api.mjs:1192-1210`, `:1282`.
- Criar operador: senha sorteada, nunca recebida, trilha na mesma transação: `src/http/api.mjs:1035-1058`.

## Não verificado
- **Comportamento real do Payment Link com duplo clique** (se o Stripe cria dois clientes, ou reaproveita o cliente pelo e-mail com a opção de "customer creation" configurada): o A4-01 assume dois clientes, que é o padrão documentado do checkout hospedado em modo assinatura; não medido, o conector do Stripe é somente-leitura e não há Stripe nesta máquina (E-1).
- **As rotas de assistente e entrada** (`/api/entrada/*`, confirmação de pendência): fora do alvo deste passo; a guarda de confirmação é o A7-02 e a interpretação é o A.5.
- **`src/dominio/fluxo.mjs` e `relatorios.mjs`** sob estorno: só conferido que o painel usa `entradas`/`saidas`; o efeito do estorno em cada relatório não foi medido.
- **Execução contra banco real**: proibida pelo briefing; as provas de banco usam pool falso que responde só às consultas do caminho exercitado, então não cobrem `CHECK`, `FK` nem concorrência do Postgres.
