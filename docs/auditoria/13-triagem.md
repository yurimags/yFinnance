# A.13: triagem consolidada

**Data:** 16/11/2026
**Fonte:** os doze relatórios `01` a `12` desta pasta.
**Estado:** decidida pelo dono em 16/11/2026: as quatro recomendações do §4 foram aceitas (D-3 (b), D-4 sim, D-5 sim, D-6 sim). Correções em `docs/superpowers/plans/2026-11-16-correcoes-da-auditoria.md`.

## 1. Contagem

| severidade | achados com ID | depois de deduplicar |
|---|---:|---:|
| Crítica | 0 | 0 (1 proposta de promoção, AUD-002) |
| Alta | 19 | 18 |
| Média | 42 | 41 |
| Baixa | 18 | 18 |
| **total** | **79** | **77** |

A contagem foi extraída da linha `Severidade` de cada achado com ID. Uma
divergência com o placar de `docs/ANDAMENTO-AUDITORIA-SKILLS.md` fica anotada, e
não acertada no olho: o placar do A.4 diz "2 Altas, 6 Médias, 1 Baixa" e o
relatório tem 2 Altas, 5 Médias e 1 Baixa com ID (o próprio placar avisa que
são "8 com ID").

**Duplicatas fundidas:**

- A4-01 é a mesma causa da A1-01 (o vínculo por e-mail em `src/cobranca.mjs:93-95`). Viram a AUD-004.
- A11-02 é a mesma causa da A5-01 (a primeira regex de `acharValor`). Viram a AUD-002.

## 2. Reconferência no código atual

`git log --since=2026-09-29 -- src/ api/` devolve zero commits, e
`git diff master -- src/ api/ package.json` é vazio: o código auditado em
30/09/2026 é o código de hoje. Nenhum achado foi corrigido por acaso no
intervalo. Quatro Altos foram reconferidos em 16/11/2026:

| achado | conferência | resultado |
|---|---|---|
| A5-01 | `interpretar('R$ 1234,56 mercado')` executado | devolve `-12300` (R$ 123,00); `R$ 25000,00` devolve R$ 250,00. **Confirmado** |
| A9-01 | busca por ouvinte de `error` em `src/core/conexao.mjs` e `src/core/banco.mjs` | nenhuma ocorrência. **Confirmado** |
| A3-01 | `src/core/banco.mjs:380-390` | sem commit desde o relatório. **Confirmado por inalteração** |
| A12-202 | `tests/npm-run.test.mjs:296-307` | sem commit desde o relatório. **Confirmado por inalteração** |

Os outros 14 Altos estão confirmados por inalteração do código, não por
reexecução. Nenhum dos 18 conflita com ADR: cada relatório responde "Conflita
com ADR?" por achado, e a resposta é "não" em todos.

## 3. Corrigir agora: os 18 Altos, na ordem proposta

| # | origem | onde | o que acontece, em linguagem direta | decisão |
|---|---|---|---|---|
| **AUD-001** | A12-202 | `tests/npm-run.test.mjs:296-307` | Rodar a suíte de testes dispara a varredura de retenção **de verdade**, com `--aplicar`, no banco apontado pelo `.env`. Vem primeiro porque torna arriscado rodar `npm test`. | ✅ corrigido em 16/11/2026: a ferramenta anuncia o modo antes de abrir o banco, e o caso roda contra uma URL inalcançável |
| **AUD-002** | A5-01, A11-02 | `src/dominio/interpretar.mjs:84` | "R$ 1234,56" é lançado como R$ 123,00, com confiança 95. Qualquer valor de R$ 1.000 ou mais escrito com "R$" e sem ponto de milhar é gravado errado. É o caminho do bot. **Proponho promover a Crítica.** | ✅ corrigido em 16/11/2026: o grupo de milhar da regex passou de `*` para `+`; e o vizinho N-3 (milhar com ponto e sem centavos, "aluguel 1.250" virava R$ 1,00) corrigido junto |
| **AUD-003** | A3-01 | `src/core/banco.mjs:380-390` | Excluir um assinante com uma transação dele em andamento pode fazer outro assinante ler e gravar nos dados de um terceiro. | ✅ corrigido em 16/11/2026: cada transação solta só o próprio empréstimo, e `fechar()` deixou de tocar em cliente de transação em voo; `tests/banco-emprestimo.test.mjs` |
| **AUD-004** | A1-01, A4-01 | `src/cobranca.mjs:93-95` | Uma compra nova com o e-mail de um assinante existente religa a cobrança dele a outro cliente do Stripe, e a compra duplicada deixa o cliente pagando duas assinaturas. | ✅ corrigido em 16/11/2026: o casamento por e-mail é recusado quando o assinante já está vinculado a outro cliente e não cancelou; o evento fica registrado com o tenant e o motivo |
| **AUD-005** | A8-01 | `src/http/api.mjs:782` | O cliente exclui a conta e **continua sendo cobrado**; a renovação recria o cadastro dele. | ✅ corrigido em 16/11/2026: D-3 (b): `DELETE /api/assinante` cancela a assinatura no Stripe antes de apagar; se o Stripe falha, nada é apagado (502); 404 do Stripe não trava |
| **AUD-006** | A7-02 | `src/dominio/entrada.mjs:194-196` | Tocar duas vezes em "Lançar" numa pendência do bot grava o gasto duas vezes. | ✅ corrigido em 16/11/2026: a guarda "já lançada" passou para dentro da transação, com a linha travada por `for update` |
| **AUD-007** | A7-01 | `src/web/telas.js:1061-1063` e a rota de lançamento | O lançamento manual pode duplicar com Enter repetido ou com a rede caindo depois de gravar. | ✅ corrigido em 16/11/2026: metade do servidor (D-5): `chave_idempotencia` em `POST /api/transacoes`; reenvio devolve o existente, mesma chave com outro conteúdo leva 409. **Falta a tela mandar a chave (projeto 2)** |
| **AUD-008** | A11-01 | `src/dominio/importacao.mjs:429` | Um extrato com duas compras idênticas no mesmo dia não importa nada, e a mensagem diz que "já existe". | ✅ corrigido em 16/11/2026: `confirmar` grava no máximo um item por hash; o extrato entra. Na retomada de 07/12, D-7 foi autorizado e concluído: a prévia conserva ambas, exige revisão explícita e mantém replay idempotente (ADR-0071) |
| **AUD-009** | A9-01 | `src/core/conexao.mjs:70-74` | Uma queda de conexão ociosa com o banco derruba o processo inteiro. | ✅ corrigido em 16/11/2026: ouvinte de `error` no pool e em cada cliente, desde o `connect` |
| **AUD-010** | A9-02 | `src/importadores/ofx.mjs:53` | Um arquivo OFX de 160 KB segura o servidor por 15 segundos. | ✅ corrigido em 16/11/2026: a normalização do OFX e a extração de blocos passaram a ser lineares; 1 MiB hostil em menos de 1 s, e 200 mil entradas aleatórias com saída idêntica à do regex antigo |
| **AUD-011** | A9-03 | `src/importadores/pdf-fatura.mjs:38-44` | Um PDF pequeno e malicioso descomprime sem teto e pode esgotar a memória. | ✅ corrigido em 16/11/2026: teto de descompressão por stream (16 MiB) e por arquivo (50 MiB), e varredura de objetos linear, ancorada no `obj` |
| **AUD-012** | A8-02 | `src/core/backup.mjs:263` | A exportação dos dados (direito do titular pela LGPD) falha se houver uma única foto de cerca de 300 KB anexada. | ✅ corrigido em 16/11/2026: `bytea` sai em base64 com o tamanho; a foto de 300 KB deixou de virar 4,9 MiB. O filtro de arquivo vencido segue com o A8-04 (pendência) |
| **AUD-013** | A4-02 | `src/http/api.mjs:1035` | Não há como desativar um operador do painel nem derrubar a sessão dele. | ✅ corrigido em 16/11/2026: rota `POST /api/admin/admins/:id/desativar`: `ativo = 0`, sessões revogadas e trilha, na mesma transação. **Falta o botão no painel (projeto 2)** |
| **AUD-014** | A2-01 | `src/core/env.mjs:25-26` | Uma variável esquecida na janela do terminal faz a suíte e a limpeza rodarem contra o banco de produção. | ✅ corrigido em 16/11/2026: `exigirAlvoDoEnv`: a suíte (`tests/setup.mjs`) e `banco:limpar-testes` saem antes de conectar se a variável do terminal divergir do `.env` ou apontar para `YF_REF_PRODUCAO` |
| **AUD-015** | A12-101 | `tests/banco.test.mjs:226-257` | O teste que deveria pegar perda de escrita em transação passa mesmo com o defeito presente. | ✅ corrigido em 16/11/2026: o caso passou a sobrepor as duas transações; provado vermelho contra a sabotagem (cliente devolvido antes do commit) e verde no código certo |
| **AUD-016** | A12-201 | `tests/pg-schema.test.mjs:33` | Os portões de schema só leem a primeira migration; toda mudança futura de banco escapa deles. | ✅ corrigido em 16/11/2026: as regras 1, 18, 19 e 20 leem todas as migrations do assinante, e o teto do slug lê a última definição entre os arquivos de `bootstrap/`; provado vermelho com uma `005` e uma `002` de sabotagem |
| **AUD-017** | A12-203 | `tests/local.test.mjs:71-84` | Os portões de rede, credencial e corpo de erro nunca leem `api/proxy.mjs`, que é a função de produção. | ✅ corrigido em 16/11/2026: `api/` entrou nos portões de URL externa, rede, dependência, credencial e log, e ganhou portão próprio de corpo de erro com uma exceção nomeada (o 503 do A2-05); provado vermelho contra sabotagem em `api/proxy.mjs` |
| **AUD-018** | A12-204 | `tests/webhook.test.mjs:270-275` | O portão de segurança do `/api/saude` usa uma regex que nunca casa; está verde por acidente. | ✅ corrigido em 16/11/2026: o regex passou a usar `String.raw`, e um caso recíproco exige que ele acuse `() => db.x`; provado vermelho com o regex antigo de volta |

Critério da ordem: primeiro o que torna arriscado rodar a suíte (AUD-001),
depois dinheiro gravado errado, isolamento entre assinantes e cobrança, depois
duplicidade, estabilidade e LGPD, e por último os testes cegos.

## 4. Decisões do dono

| # | pergunta | recomendação |
|---|---|---|
| D-3 | **AUD-005:** quando o cliente pede a exclusão da conta com assinatura ativa, (a) recusar e mandar cancelar pelo portal antes, ou (b) o app cancelar a assinatura no Stripe e excluir? | **(b)**. Para quem vem de anúncio, "excluí e continuei pagando" vira reclamação e estorno. Usa a saída de rede ao Stripe que já existe. |
| D-4 | **AUD-002:** promover a Crítica? | **sim**. Grava dinheiro errado em silêncio, no canal que será o principal do produto. |
| D-5 | **AUD-007:** corrigir agora só a metade do servidor e deixar a metade da tela (`telas.js`) para o redesenho? | **sim**. A tela será reescrita no projeto 2; a proteção do servidor vale para qualquer tela. |
| D-6 | Os 41 Médios e 18 Baixos ficam como pendência, conforme o desenho aprovado? | **sim**, com três a puxar para o projeto 4 (cobrança): A6-01, A6-02 e A6-03, que são do Stripe e pesam quando a cobrança real ligar. |

## 5. Pendências: Médios e Baixos

Não são corrigidos neste projeto. A coluna `onde` é o primeiro local citado no
relatório de origem; o detalhe está lá. A11-02 não aparece: foi fundida na
AUD-002.

| ID | relatório | severidade | onde | causa |
|---|---|---|---|---|
| A1-02 | 01 | Média | `src/dominio/auth.mjs:43` | o segredo do access token é sorteado por instância da função, e um token de uma instância vale 401 na outra |
| A1-03 | 01 | Média | `src/web/app.js:66-76` | o cliente dispara renovações de refresh concorrentes com o mesmo cookie, e o detector de reuso derruba a sessão do próprio dono |
| A2-02 | 02 | Média | `src/core/conexao.mjs:70-74` | o TLS do Postgres nunca verifica a cadeia, e um parâmetro na `DATABASE_URL` desliga o TLS inteiro por cima da opção do código |
| A2-03 | 02 | Média | `src/http/seguranca.mjs:167-173` | a fronteira entre subdomínios irmãos depende só do `Sec-Fetch-Site`: o `Origin` aceita qualquer rótulo com forma de tenant, e o cookie de refresh p... |
| A2-04 | 02 | Média | `src/core/modo.mjs:133-146` | `STRIPE_WEBHOOK_SECRET` não tem piso de tamanho nem de forma, e o valor dele é a chave HMAC que autentica todo evento de cobrança |
| A4-03 | 04 | Média | `src/dominio/importacao.mjs:421-429` | `POST /api/importar/confirmar` grava valores acima do teto do ADR-0058 e reabre a conta tijolada |
| A4-04 | 04 | Média | `src/dominio/transacoes.mjs:528-558` | a edição e a exclusão genéricas de lançamento aceitam mexer nas pernas do pagamento de fatura e nas parcelas |
| A4-05 | 04 | Média | `src/dominio/orcamentos.mjs:193-212` | o rollover de um orçamento com mais de 36 meses de história soma a janela errada |
| A4-06 | 04 | Média | `src/dominio/orcamentos.mjs:176` | o estorno não abate o gasto do orçamento, e a regra 7 depende de uma coluna que nenhum código grava |
| A4-07 | 04 | Média | `src/dominio/assinaturas.mjs:234-238` | mudar o dia de uma recorrência automática lança de novo os meses já provisionados |
| A5-02 | 05 | Média | `src/integracoes/ia.mjs:147` | o `null` que o prompt exige para valor ilegível vira "R$ 0,00", e o parser pega o número do nome da loja como valor |
| A5-03 | 05 | Média | `src/integracoes/ia.mjs:146` | o texto livre da resposta do modelo é relido pelo parser e manda sobre os campos estruturados (valor, parcelas, data, sentido e conta) |
| A5-04 | 05 | Média | `src/dominio/assistente.mjs:175` | o texto lido (da imagem ou da mensagem) volta ao chat em Markdown sem escape; um `*` ou `_` avulso derruba a resposta, e o bot diz "Não consegui re... |
| A6-01 | 06 | Média | `src/core/assinantes.mjs:332` | a guarda de ordem descarta todo evento com o mesmo `created` do último aplicado, e o cancelamento que chega depois da falha no mesmo segundo nunca ... |
| A6-02 | 06 | Média | `src/integracoes/stripe.mjs:246-260` | o app não confere `livemode` do evento contra o modo da chave, e aceita `sk_test_` e `sk_live_` sem olhar o ambiente |
| A6-03 | 06 | Média | `src/core/modo.mjs:142` | nenhum evento confere o produto comprado; `STRIPE_PRICE_ID` é obrigatório e nunca lido, e uma fatura paga de qualquer produto da conta cria assinante |
| A6-04 | 06 | Média | `src/core/modo.mjs:149-153` | a configuração recusa a chave restrita (`rk_`), e o app é obrigado a guardar uma `sk_` com poder total sobre a conta para fazer uma única chamada |
| A7-03 | 07 | Média | `src/dominio/faturas.mjs:388-395` | as guardas de estado das operações de dinheiro são lidas fora da transação, e o efeito é gravado sem condição (pagamento de fatura, ajuste de recon... |
| A7-04 | 07 | Média | `src/dominio/assistente.mjs:362-371` | a reserva do `update_id` do Telegram é gravada fora e antes do efeito, e a função que morre no teto de 60 s perde a mensagem em silêncio |
| A8-03 | 08 | Média | `src/web/telas.js:1886-1888` | a interface não entrega a exportação nem oferece exclusão; o botão "Exportar JSON" descarta os dados e diz que eles foram gravados em `dados/backups` |
| A8-04 | 08 | Média | `src/dominio/importacao.mjs:197-203` | o expurgo de 30 dias dos bytes de extratos e comprovantes não tem chamador, e o ADR-0063 e o README afirmam que ele roda |
| A8-05 | 08 | Média | `src/http/api.mjs:1404-1407` | a trilha do operador guarda o e-mail do cliente em `antes`/`depois`, para sempre, inclusive na exclusão, contra o `docs/admin.md` §7 e o ADR-0048 §3 |
| A8-06 | 08 | Média | `src/core/exclusao.mjs:117-139` | os dumps em `backups/` do titular excluído nunca são purgados, e a restauração não tem como saber que ele foi excluído |
| A8-07 | 08 | Média | `src/core/backup.mjs:58-62` | a rotação de backups trata o diretório de todos os assinantes como um só, e o backup de um apaga o único backup de outro |
| A8-08 | 08 | Média | `src/core/backup.mjs:257-270` | a exportação ao titular inclui `senha_hash`, `senha_sal`, `senha_params` e os hashes dos refresh tokens (C-18) |
| A8-09 | 08 | Média | `src/core/assinantes.mjs:520-526` | titular suspenso pelo operador ou com licença vencida não consegue exportar nem excluir, e não tem prazo de retenção |
| A8-10 | 08 | Média | `src/web/telas.js:1979` | o consentimento que liga a leitura por IA não informa o destinatário nem a transferência internacional, e o texto ao titular é falso sobre o que sa... |
| A8-11 | 08 | Média | `api/proxy.mjs:339` | o IP do titular e do operador nunca é gravado; não há registro de acesso para atender ordem judicial nem para investigar incidente (C-11) |
| A9-04 | 09 | Média | `src/importadores/csv.mjs:62-87` | um CSV de 10 MiB vira 2,3 GB de memória e uma resposta que não cabe numa string |
| A10-01 | 10 | Média | `src/http/api.mjs:1569-1574` | o logout do titular não espera a revogação da sessão: responde 200 antes do `update`, e uma falha do banco vira `unhandledRejection` |
| A10-02 | 10 | Média | `src/dominio/auth.mjs:358` | o bloqueio após 5 senhas erradas é contornável com tentativas em paralelo, porque o contador virou ler-somar-escrever sem trava |
| A10-03 | 10 | Média | `src/core/assinantes.mjs:329` | dois eventos DIFERENTES do Stripe para o mesmo assinante, processados ao mesmo tempo, passam os dois pela guarda de ordem, e o mais antigo pode ser... |
| A12-102 | 12 | Média | `tests/backup.test.mjs:157-166` | nenhum teste prova que a restauração recompõe as sequências; o caso de backup faz o `setval` ele mesmo |
| A12-103 | 12 | Média | `tests/await-esquecido.test.mjs:97-109` | o portão da armadilha 58 (`await-esquecido`) é cego a três formas que já existem em `tests/` |
| A12-104 | 12 | Média | `tests/entrypoint-hospedado.test.mjs:351-384` | o portão "nenhuma chave de `configHospedado` fica sem leitor" aceita uma linha de log como leitura, e fica verde com a chave fora de `criarContexto` |
| A12-205 | 12 | Média | `tests/vazamento-caminho.test.mjs:120-122` | a varredura de caminho em resposta procura um marcador que o contexto do assinante nunca contém; a sabotagem que o cabeçalho do arquivo descreve pa... |
| A12-206 | 12 | Média | `tests/telegram-webhook.test.mjs:21-22` | das quatro condições do lançamento automático, a confiança ≥ 80 nunca é medida sozinha; removê-la deixa a suíte verde |
| A12-207 | 12 | Média | `tests/multiassinante.test.mjs:217-230` | o caso `TOKEN` do multi-assinante só prova o vínculo `ten` porque o caso anterior deu dono ao Bruno; sozinho, o 401 vem de outra guarda |
| A12-208 | 12 | Média | `tests/provisionar.test.mjs:177-205` | o caso "falha na última etapa desfaz TUDO" confere só o registro; tirar o `dropSchema` da compensação deixa um schema órfão e o caso verde |
| A12-209 | 12 | Média | `tests/propriedades.test.mjs:208-216` | as duas propriedades de fatura usam como oráculo a mesma expressão do código; um mês com a duração errada passa em 58 mil casos |
| A12-210 | 12 | Média | `tests/renda.test.mjs:178-186` | o único caso de renda com início anterior à janela afirma só um teto (`<= 4`); zero lançamentos também passa |
| A2-05 | 02 | Baixa | `api/proxy.mjs:463-465` | o 503 de configuração incompleta devolve a qualquer visitante anônimo a lista das variáveis, o tamanho dos segredos curtos e valores de configuração |
| A2-06 | 02 | Baixa | `src/http/seguranca.mjs:25-27` | `segredoConfere` devolve `true` para dois vazios, e `criarContexto` nasce com o segredo de provisionamento vazio |
| A2-07 | 02 | Baixa | `src/core/tenant.mjs:132` | a mensagem de `validarTenant` diz "3 a 63 caracteres", e a forma aceita 3 a 56 |
| A3-02 | 03 | Baixa | `src/core/exclusao.mjs:133-134` | a exclusão apaga o schema antes da linha do registro, e o `criarSeFaltar` do resolvedor recria o schema de um assinante que acabou de ser apagado |
| A4-08 | 04 | Baixa | `src/dominio/reconciliacao.mjs:249-250` | a resolução de reconciliação aceita "conciliar" com delta diferente de zero e "ajustar" com o delta gravado, não o atual |
| A5-05 | 05 | Baixa | `src/dominio/assistente.mjs:120-123` | a `confianca` que o prompt pede ao modelo é descartada, e o portão de 80 é satisfeito pelo formato da frase |
| A6-05 | 06 | Baixa | `src/integracoes/stripe.mjs:371-373` | o texto de erro do Stripe volta inteiro ao titular no portal de cobrança |
| A7-05 | 07 | Baixa | `src/http/api.mjs:1035-1058` | criar operador pelo painel não tem replay, e a resposta perdida deixa um operador ativo cuja senha ninguém conhece |
| A8-12 | 08 | Baixa | `src/http/rotas.mjs:656` | mensagens de erro 409 carregam nomes digitados pelo titular (conta, categoria, assinatura) e vão para o log da função |
| A9-05 | 09 | Baixa | `src/importadores/csv.mjs:201` | `Math.max(...linhas)` e `push(...linhas)` estouram a pilha a partir de ~124 mil linhas, e um extrato grande legítimo leva 500 |
| A9-06 | 09 | Baixa | `src/http/rotas.mjs:955-1025` | o despacho da rota é uma cadeia solta, então o roteador resolve antes de a resposta existir, e o teste do adaptador certifica isso contra um dublê |
| A9-07 | 09 | Baixa | `src/core/banco.mjs:323` | a mensagem crua de erro do banco sai para o cliente por `/api/integridade` e `/api/status`, fora do discriminante do ADR-0048 |
| A11-03 | 11 | Baixa | `src/dominio/faturas.mjs:119-124` | com vencimento maior que o fechamento num mês curto, a fatura vence no dia em que fecha |
| A12-105 | 12 | Baixa | `tests/isolamento.test.mjs:300-317` | o caso "IMPORTAR e ANEXOS também são por assinante" certifica o `mkdtemp` da fixture; em produção todo assinante recebe o MESMO diretório |
| A12-106 | 12 | Baixa | `tests/desempenho.test.mjs:197-208` | a asserção "a última página denuncia paginação feita em JS" é cega por construção |
| A12-211 | 12 | Baixa | `tests/propriedades.test.mjs:293-318` | a propriedade de importação idempotente não tem guarda de não-vacuidade |
| A12-212 | 12 | Baixa | `tests/telegram-webhook.test.mjs:17` | fora do Stripe, nenhum teste prende a comparação em tempo constante; o do Telegram "prova" com a igualdade de duas constantes do próprio teste |
| A12-213 | 12 | Baixa | `tests/manutencao.test.mjs:385-395` | "a rotação por assinante conta só os arquivos DELE" é tautológico e aceita zero arquivos |

## 6. Candidatos novos, vistos em 16/11/2026

| # | o que | de onde veio |
|---|---|---|
| N-1 | `GET /api/auth/eu` sem sessão responde `200 {"usuario":null,"modo":"local"}` no modo hospedado. Conferir se "local" é o rótulo certo para "não autenticado". | prova do login, O-5 |
| N-2 | A resposta de `api/proxy.mjs` com o banco pausado (pooler respondendo `tenant/user not found`) não tem caso de teste. Relacionado ao A2-05 e ao A12-203. | O-6 |
| N-3 | **Corrigido junto da AUD-002.** Milhar com ponto e sem centavos não tinha padrão: "aluguel 1.250" virava R$ 1,00 e "R$ 1.234" virava R$ 1,23. Fica aberto, como Baixa: "ifood 23.5" (um dígito depois do ponto) é lido como R$ 23,00. | sondagem dos vizinhos da AUD-002 |
| N-4 | A exclusão pelo PAINEL do operador (`CONFIRMACAO_EXCLUSAO_OPERADOR`) continua sem cancelar a assinatura no Stripe. A AUD-005 cobriu só a exclusão a pedido do titular, que era o achado. Decidir se o painel também cancela. | AUD-005 |
| N-5 | A chave de idempotência da AUD-007 cobre `POST /api/transacoes`. As rotas de parcelamento (`src/http/api.mjs:313` e `:475`, `nonce` em `parcelamentos.mjs:246`) continuam sem chave. A tela nova (projeto 2) tem de sortear a chave ao abrir o formulário e mandá-la. | AUD-007 |
| N-6 / D-7 | **Concluído em 07/12/2026, autorizado na retomada.** Ocorrências iguais ficam visíveis e exigem escolha explícita entre compra distinta e repetição. A identidade determinística conserva seleção parcial e replay; sobreposição sem identificador permanece em revisão conservadora. FITID continua preferido. ADR-0071 e regressões `importacao-ocorrencias.test.mjs`. | AUD-008 |
| N-7 | A rota de desativar operador (AUD-013) existe na API, mas `src/web/admin.js` ainda não tem o botão. Entra no redesenho do painel. | AUD-013 |
| N-8 | ✅ **Corrigido em 17/11/2026:** o estado da transação saiu do handle e passou a ser da requisição (`AsyncLocalStorage` em `src/core/banco.mjs`); `tests/banco-emprestimo.test.mjs` e o caso do toque duplo em `tests/assistente.test.mjs`. O texto original segue: **Prioritário antes de produção multi-assinante.** Revisão final, I2: na MESMA instância o `Banco` do assinante é um só (`src/http/tenants.mjs`), e uma segunda requisição que chega com a transação da primeira aberta entra como SAVEPOINT na mesma conexão. Medido em 16/11/2026 com dois toques em "Lançar": os dois falham (`current transaction is aborted` e `savepoint "sp_3" does not exist`), nada é gravado e a pendência continua `pendente`. Não duplica despesa, mas derruba as duas requisições. É a causa-raiz já registrada como qa-postgres A (`docs/qa-relatorio-estresse-postgres.md`): a correção é o contexto por transação (o cliente fora do handle compartilhado), e vale para toda rota, não só para esta. | revisão final da AUD-006 |
