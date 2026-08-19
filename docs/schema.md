# Schema do banco

Arquivo: `dados/financas.db` · SQLite via `node:sqlite` · versão atual: **v14**

Este documento acompanha as migrations. Ao criar uma migration nova, atualize
aqui na mesma leva — schema e documentação divergentes é como um número errado
passa despercebido.

## Configuração da conexão (`src/core/db.mjs`)

Aplicada **e verificada** em toda abertura. Um `PRAGMA` silenciosamente
ignorado faria o app operar sem a garantia que ele acha que tem, então
`verificarPragmas()` relê cada um e lança se o valor não pegou.

| PRAGMA | Valor | Por quê |
|---|---|---|
| `journal_mode` | `WAL` | leitor concorrente durante escrita; permite backup com o app aberto |
| `foreign_keys` | `ON` | sem isso, `ON DELETE RESTRICT` é decoração |
| `synchronous` | `FULL` | durabilidade acima de throughput. Escolha consciente da secao 4.1 |
| `busy_timeout` | `5000` | disputa vira espera, não erro |

## Convenções obrigatórias

Valem para **toda** tabela criada daqui em diante.

| Convenção | Forma | Regra |
|---|---|---|
| Dinheiro | `INTEGER` de centavos, sufixo `_centavos` | 2.4 · nunca `REAL` |
| Sinal | negativo = saída, positivo = entrada | 5 · `transacoes` |
| Data | `TEXT` `YYYY-MM-DD` + `CHECK ... GLOB` | 4.2, 6.8 |
| Instante | `TEXT` ISO 8601 UTC + `CHECK ... GLOB` | auditoria |
| Mês de referência | `TEXT` `YYYY-MM` | `faturas.mes_referencia` |
| Enum | `TEXT` + `CHECK (col IN (...))` | 4.2 · o banco recusa, não só o código |
| Tipagem | `STRICT` em toda tabela | ADR-0006 |
| Exclusão | `FOREIGN KEY ... ON DELETE RESTRICT` | 4.2 · falha, não cascateia |

O `GLOB` de data é literal, e é assim de propósito — SQLite não tem tipo de
data:

```sql
CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
```

Ele garante o **formato**, não a existência da data no calendário: `2026-02-30`
passa no `GLOB`. A validação de calendário é de `datas.mjs` (`ehDataISO`), que
recusa 30/02 e 29/02 em ano não bissexto.

---

## Migrations aplicadas

| # | Arquivo | O que trouxe |
|---:|---|---|
| 001 | `inicial.sql` | `configuracoes`, `_saude` |
| 002 | `configuracoes-padrao.sql` | valores padrão |
| 003 | `nucleo.sql` | `contas`, `categorias`, `transacoes`, `tags`, `transacao_tags`, `audit_log`, FTS5, `v_transacoes`, `v_saldos` |
| 004 | `plano-de-contas.sql` | 62 categorias semeadas, 4 delas de sistema |
| 005 | `importacao.sql` | `lotes_importacao`, `perfis_importacao`, `transacoes.lote_importacao_id` |
| 006 | `cartao.sql` | `faturas`, `parcelamentos`, `reconciliacoes`, 5 colunas em `transacoes`, `v_faturas` |
| 007 | `saldos-completos.sql` | `v_saldos` passa a carregar a conta inteira (ADR-0018) |
| 008 | `recorrencia.sql` | `assinaturas`, `orcamentos`, `transacoes.assinatura_id`, `v_assinaturas` |
| 009 | `pluggy.sql` | `pluggy_contas`, `pluggy_sincronizacoes`, `pluggy_staging` |
| 010 | `assistente.sql` | `entrada_mensagens`, `categorizacao_aprendida`, 5 configurações do assistente |
| 011 | `entrada-lancamento-excluivel.sql` | remove o CHECK da 010 que impedia **excluir** lançamento vindo do assistente |
| 012 | `autenticacao.sql` | `usuarios` e `sessoes`: senha com scrypt, refresh token rotativo com detecção de reuso |
| 013 | `renda-recorrente.sql` | `assinaturas.tipo` (despesa/renda) e `lancar_automatico`: salário recorrente |
| 014 | `remover-pluggy.sql` | derruba as 3 tabelas da 009 e as 3 chaves de `configuracoes`: a Pluggy sai do produto |

---

## Tabelas — v13

### `entrada_mensagens` — a caixa de entrada do assistente

O que chega pelo Telegram para em `entrada_mensagens`, **não** em `transacoes`.
É a mesma decisão da `pluggy_staging` (migration 009), pelo mesmo motivo: o que
vem de fora não escreve direto na tabela que eu confiro. A mensagem só vira
lançamento por `entrada.confirmar`, que chama `transacoes.criar` — a mesma porta,
as mesmas validações, o mesmo log de auditoria de um lançamento digitado à mão.

`UNIQUE (canal, origem_msg_id)` é o que impede duplicata: o Telegram reentrega o
mesmo `update` quando o `getUpdates` cai antes do ack, e sem esse índice cada
queda de conexão viraria um lançamento repetido.

`situacao = 'lancada'` com `transacao_id IS NULL` é estado **válido**: quer dizer
que a mensagem virou lançamento e o lançamento foi **excluído depois**. A 010
tinha um `CHECK` proibindo isso, e o efeito era impedir a exclusão de qualquer
lançamento vindo do assistente — corrigido pela 011.

A transação criada guarda `origem = 'manual'`, e não uma origem nova: mudar o
`CHECK` de `transacoes.origem` exigiria **recriar** a tabela central do app em
SQLite, o que é risco desproporcional a registrar por qual tela eu digitei. A
procedência fica em `entrada_mensagens.transacao_id` e no `contexto` do
`audit_log`.

### `categorizacao_aprendida` — a memória de categorização

Chave é o termo **normalizado** (minúsculo, sem acento, sem número), porque o
extrato escreve `UBER *TRIP 4471`, `Uber* Trip` e `uber trip help.uber` para a
mesma coisa. Trocar a categoria de um termo **zera** `acertos`: o histórico da
categoria antiga não é mérito da nova.

### `usuarios` e `sessoes` — migration 012

Senha guardada como `scrypt` com **sal por linha** e os parâmetros gravados
junto (`senha_params`), para que subir o custo no futuro não invalide as senhas
já cadastradas.

O refresh token é guardado como **hash sha256**, nunca em claro: vazar o `.db`
não pode virar sessão ativa. Cada renovação emite um token novo e marca o
anterior como usado; um token usado que reaparece significa **duas cópias no
mundo**, e a resposta é revogar a `familia` inteira (RFC 6819 §5.2.2.3).

⚠️ A revogação por reuso é escrita **fora** da transação de rotação. Ela estava
dentro, junto do `throw` — e `throw` dentro de `transacao` faz `ROLLBACK`: a
família era revogada e desmarcada no mesmo instante, então o ataque era
detectado e nada acontecia.

O access token **não tem tabela**: é HS256 curto (15 min), assinado com um
segredo que vive só em memória e é sorteado a cada boot. Gravá-lo no banco o
colocaria em todo backup e na exportação JSON.

⚠️ **Os dados ainda são de um dono.** Nenhuma tabela de domínio tem
`usuario_id`. Enquanto isso valer, `auth.registrar_` **recusa** a segunda conta
— a barreira é código, não anotação.

### `assinaturas.tipo` e `lancar_automatico` — migration 013

Renda mensal é mecanicamente igual a assinatura: valor esperado, periodicidade,
dia do mês, conta. Só o **sinal** muda — por isso `tipo` é uma coluna e não uma
tabela `rendas` paralela, que exigiria duplicar projeção, alertas, detecção de
não cadastradas e vinculação com a transação real.

O sinal vem do `tipo`, e **não** da categoria: `categoria_id` é opcional, e uma
renda sem categoria entraria negativa na projeção — o salário chegando e
diminuindo o saldo previsto.

`lancar_automatico` inverte a regra da recorrência (ADR-0021: "projeta, nunca
lança"). Nasce **desligado** e é escolha por linha: ligado, o app cria o
lançamento no dia; para quem importa extrato, isso conta o salário duas vezes.

---

## Tabelas — v9

### `_migrations` — criada pelo runner, não por migration

Controle de versão do schema (secao 4.3).

| Coluna | Tipo | Notas |
|---|---|---|
| `nome` | `TEXT` PK | ex.: `001-inicial.sql` |
| `numero` | `INTEGER` | prefixo numérico, usado para ordenar |
| `checksum` | `TEXT` | sha256 do conteúdo com `\r\n` → `\n` (ADR-0007) |
| `aplicada_em` | `TEXT` | ISO 8601 UTC |
| `duracao_ms` | `INTEGER` | quanto levou |

Invariantes verificadas a cada inicialização, **todas abortando o boot**:

1. o arquivo de uma migration aplicada ainda existe;
2. o checksum dele bate — migration aplicada é imutável;
3. as aplicadas formam um prefixo contíguo (sem lacuna);
4. a numeração dos arquivos é `001`, `002`, … sem pular.

### `configuracoes` — migration 001, semeada pela 002

| Coluna | Tipo | Notas |
|---|---|---|
| `chave` | `TEXT` PK | |
| `valor` | `TEXT` | sempre texto; o consumidor converte |
| `tipo` | `TEXT` | `texto` \| `inteiro` \| `booleano` \| `data` \| `json` |
| `descricao` | `TEXT` | para que serve — aparece no painel |
| `atualizado_em` | `TEXT` | ISO 8601 UTC, com `CHECK ... GLOB` |

Semeadas pela 002:

| Chave | Padrão | Significado |
|---|---|---|
| `regime_padrao` | `competencia` | regime exibido por padrão (regra 6.4) |
| `moeda_padrao` | `BRL` | moeda de contas novas |
| `fuso` | `America/Sao_Paulo` | referência de "hoje" (regra 6.8) |
| `backup_intervalo_horas` | `24` | idade máxima antes de gerar backup no boot |
| `backup_manter_recentes` | `30` | rotação |
| `backup_manter_mensais` | `12` | rotação |
| `pluggy_ativo` | `0` | **desligada** (secao 9) |

### `_saude` — migration 001

Linha única (`CHECK (id = 1)`). Marca quando o banco nasceu e quando foi aberto
pela última vez. Serve para responder "este banco é o mesmo de antes?" ao
investigar um número que mudou.

| Coluna | Tipo | Notas |
|---|---|---|
| `id` | `INTEGER` PK | sempre `1` |
| `criado_em` | `TEXT` | ISO 8601 UTC |
| `ultima_abertura` | `TEXT` | atualizada a cada boot |

---

## Fase 1 — núcleo (migration 003)

### `contas`

`nome` é `UNIQUE`. Dois `CHECK` cruzados garantem o que a Fase 3 depende:
cartão de crédito **tem de** ter `dia_fechamento` e `dia_vencimento`; conta que
não é cartão **não pode** tê-los. Sem isso não há como montar fatura nenhuma, e
o banco recusa em vez de deixar a Fase 3 descobrir tarde.

Excluir conta com lançamento **falha** (regra 4.2) — a sugestão é arquivar.

### `categorias`

Hierárquicas, **no máximo dois níveis** (`categoria_pai_id` de uma raiz é
`NULL`; a filha não pode ter filha). Dois níveis bastam e mantêm todo relatório
previsível.

`sistema = 1` marca as 4 de que o app depende. Elas não podem ser excluídas nem
mudar de `tipo` — as regras 6.2, 6.3 e 6.10 dependem do tipo. O **nome** é
editável, e por isso o código as referencia por ID guardado em `configuracoes`:

| Categoria | `tipo` | Chave em `configuracoes` | Regra |
|---|---|---|---|
| Transferência entre contas | `transferencia` | `categoria_transferencia_id` | 6.2 |
| Pagamento de fatura | `transferencia` | `categoria_pagamento_fatura_id` | 6.3 |
| Ajuste de saldo | `transferencia` | `categoria_ajuste_id` | 6.10 |
| Não categorizado | `despesa` | `categoria_nao_categorizado_id` | importação |

> "Ajuste de saldo" ser `transferencia` é deliberado: o ajuste move o saldo e
> fica **fora** de receita e despesa. Ver ADR-0016.

### `transacoes`

O coração. `valor_centavos` negativo é saída, positivo é entrada — **o sinal É o
tipo**, não há coluna de "tipo de movimento".

| Coluna | Para quê |
|---|---|
| `data` | **competência**: quando o gasto aconteceu |
| `data_caixa` | **caixa**: quando o dinheiro sai. `NULL` = igual a `data` |
| `descricao_original` | o que o banco mandou. **Imutável** — um trigger recusa `UPDATE` |
| `descricao` | a editável |
| `categoria_manual` | categorizado por mim; regra automática nunca sobrescreve |
| `hash_dedupe` | `UNIQUE (conta_id, hash_dedupe)` é a rede final da dedupe |
| `fitid` | identificador do OFX, quando há; tem precedência absoluta |
| `transferencia_par_id` | a outra perna (regras 6.2 e 6.3) |
| `estorno_de_id` | a saída que esta entrada anula (regra 6.7) |
| `valor_original`, `moeda_original`, `cotacao`, `iof_centavos` | compra internacional, guardados **separados** (regra 6.6) |
| `lote_importacao_id` | migration 005 — torna o lote reversível |
| `fatura_id`, `parcelamento_id`, `parcela_numero`, `parcela_total`, `pagamento_de_fatura_id` | migration 006 |

`transacoes_fts` é FTS5 com `content='transacoes'` e
`tokenize="unicode61 remove_diacritics 2"` — "acucar" acha "açúcar". Três
triggers mantêm o índice.

### `audit_log` — append-only

Dois triggers recusam `UPDATE` e `DELETE`. É o log que responde "por que esse
número mudou?"; se pudesse ser editado, não responderia nada.

---

## Fase 2 — ingestão (migration 005)

`lotes_importacao` dá a cada importação um `lote_id`, e é essa coluna que torna
a reversão possível sem adivinhação. `perfis_importacao` guarda o mapeamento de
colunas de CSV como perfil reutilizável — o layout do CSV do Nubank **não** está
cravado em código de propósito (pendência de validação nº 2).

---

## Fase 3 — cartão (migration 006)

### `faturas`

| Coluna | Notas |
|---|---|
| `mes_referencia` | `YYYY-MM`, `UNIQUE` junto com `conta_id` |
| `data_fechamento`, `data_vencimento` | derivadas do ciclo do cartão; `dia > último dia do mês` satura |
| `status` | `aberta` \| `fechada` \| `paga` \| `futura_projetada` |
| `total_pago_centavos` | quanto foi efetivamente pago |
| `pagamento_transacao_id` | a perna de **saída** do pagamento |
| `fonte` | `derivada` \| `csv_fatura` \| `pdf_fatura` \| `pluggy` \| `manual` |

> **`total_centavos` NÃO é coluna.** Seria saldo denormalizado, que a regra 4.5
> proíbe. O total vem da view `v_faturas`, somando as transações vinculadas.

O `status` é **derivado do calendário**, não guardado como verdade: a fatura
corrente é aquela em que cairia uma compra feita hoje; as anteriores estão
fechadas, as posteriores são projeção. `faturas.atualizarStatus()` reavalia na
leitura, porque o status envelhece sozinho e o app só roda quando está aberto.

### `parcelamentos`

`numero_parcelas` entre 2 e 99. As parcelas são transações de verdade, com
`parcelamento_id`, `parcela_numero` e `parcela_total`. A soma delas é
**exatamente** `valor_total_centavos` — `ratear` garante, o código confere ao
criar, e `invariantes.mjs` confere a cada "Verificar integridade".

### `reconciliacoes`

O saldo que eu li no extrato numa data, o que o app calculou, e o delta.
`ajuste_transacao_id` aponta para o lançamento de ajuste, quando eu peço um.

### Views

| View | O que faz |
|---|---|
| `v_transacoes` | classificação canônica. É aqui que as regras 6.2, 6.3, 6.4 e 6.7 viram SQL, e **todo** relatório parte dela |
| `v_saldos` | a conta inteira + `saldo_centavos` calculado + `usado_do_limite_centavos` |
| `v_faturas` | a fatura + `total_centavos`, `qtd_lancamentos` e `total_parcelas_centavos`, todos somados na hora |

`v_transacoes.conta_no_resultado` é a coluna que separa o que conta de receita e
despesa do que não conta. Vale `0` quando há par de transferência, quando há
`pagamento_de_fatura_id`, quando a categoria é do tipo `transferencia`, ou
quando o método é `transferencia_interna`.

`v_transacoes.data_efetiva_caixa` é `ifnull(data_caixa, data)` — a coluna que o
regime de caixa usa para filtrar e ordenar.

---

## Fase 4 — recorrência (migration 008)

### `assinaturas`

`valor_centavos` é o valor **esperado**. O valor real de cada cobrança está na
transação vinculada — e é a comparação entre os dois que dispara o alerta de
aumento.

| Coluna | Notas |
|---|---|
| `periodicidade` | `semanal` \| `mensal` \| `bimestral` \| `trimestral` \| `semestral` \| `anual` |
| `dia_cobranca` | satura no último dia do mês; vazio usa o dia de `data_inicio` |
| `data_fim` | `NULL` = sem previsão de término |
| `tolerancia_centavos` / `tolerancia_pct` | o alerta só dispara se estourar **as duas** (ADR-0020) |

> **`assinaturas` não gera transação.** Ver ADR-0019. O vínculo com a cobrança
> observada é `transacoes.assinatura_id`, e **não existe** tabela de histórico
> de preço: o histórico é essa coluna, consultada por data.

### `orcamentos`

`UNIQUE (categoria_id, mes)`. `valor_centavos` é positivo — é um teto de gasto,
e só existe em categoria do tipo `despesa`.

O saldo acumulado do `rollover` **não é coluna**: é recalculado desde o primeiro
mês orçado da categoria, a cada consulta (ADR-0023).

### `v_assinaturas`

A assinatura mais o que foi **observado**: `cobrancas_observadas`,
`ultima_cobranca`, `ultimo_valor_centavos`, `primeiro_valor_centavos`. Tudo
somado na hora.

---

## Fase 5 — Pluggy: REMOVIDA (migrations 009 e 014)

A migration 009 criou `pluggy_contas`, `pluggy_sincronizacoes` e
`pluggy_staging`, mais três chaves de `configuracoes`. **A migration 014
derrubou as três tabelas e apagou as três chaves.** Não há integração com a
Pluggy neste app, e não haverá — ver ADR-0054.

O cliente que falaria com `api.pluggy.ai` saiu antes, na Fase 7, junto com as
rotas e com o que `GET /api/estado` expunha. O que a 014 removeu era schema
sem leitor: zero linhas nas três tabelas e zero transações com
`origem = 'pluggy'`, medidos antes do DROP.

⚠️ **O CHECK de `transacoes.origem` ainda aceita `'pluggy'`**, porque mudar um
CHECK em SQLite exige recriar a tabela central do app — mesma decisão que a
migration 010 já tinha registrado. O piso do banco tem sete valores; o teto de
`ORIGENS` em `src/dominio/transacoes.mjs` tem seis, e é ele que `transacoes.criar`
consulta. O app recusa antes de o banco ter chance de aceitar.

---

## O REGISTRO de assinantes — outro arquivo, outra sequência

⛔ `<YF_DIR_DADOS>/assinantes.db` **não é o banco de ninguém**, e vive FORA da raiz
dos tenants. Ele tem sequência PRÓPRIA de migrations (`src/migrations-assinantes/`)
porque são dois bancos com ciclos de vida diferentes — um `_migrations` comum
faria a numeração de um bloquear a do outro.

A razão da separação é a **regra 11** do README: a assinatura do app não é
transação do usuário. Um `stripe_customer_id` ou um `plano` dentro do
`financas.db` do cliente entraria em todo backup e em toda exportação JSON dele,
e ficaria a um `JOIN` de virar linha de extrato.

| # | Migration | O que traz |
|---|---|---|
| 001 | `001-assinantes.sql` | `assinantes` — e-mail, tenant, estado, ids do Stripe, graça, retenção |
| 002 | `002-stripe-eventos.sql` | `stripe_eventos` — a idempotência do webhook, pela chave primária |
| 003 | `003-admin.sql` | plano, licença e suspensão em `assinantes`; `admins`, `admin_sessoes`, `admin_auditoria` |

### O que a 003 acrescenta em `assinantes`, e por que é coluna

| Coluna | Quem escreve | Nota |
|---|---|---|
| `plano` | só o painel | `DEFAULT 'essencial'`. **Sem `CHECK`** — `ADD COLUMN` do SQLite não aceita; a lista válida é `PLANOS`, em `core/assinantes.mjs`, e `definirPlano` recusa o resto |
| `licenca_inicio`, `licenca_fim` | só o painel | `NULL` em `licenca_fim` é **sem prazo**, nunca "vencida" |
| `suspenso_em`, `suspensao_motivo` | só o painel | ortogonal a `estado`: o webhook reescreve `estado` e **não pode** desfazer uma suspensão |

Só `ALTER TABLE ... ADD COLUMN`, nunca recriação: recriar `assinantes` para
acrescentar um `CHECK` custaria copiar linhas de clientes pagantes entre duas
tabelas dentro de uma migration, e o modo de falha disso é perder o vínculo entre
e-mail e tenant — a única informação deste banco que não se reconstrói.

### As três tabelas de administração

| Tabela | Guarda | Nota |
|---|---|---|
| `admins` | e-mail, `scrypt` (hash + sal + params), `ativo`, freio de tentativas | mesmo esquema de senha da migration 012, reusado por importação |
| `admin_sessoes` | HASH do token, expiração, revogação | com estado, para poder revogar **agora** — o oposto do access token do titular |
| `admin_auditoria` | quem, o quê, sobre quem, quando, antes → depois | **append-only por ausência de código**; sem FK para `assinantes`, para a exclusão não apagar o próprio registro dela |

⛔ Não há coluna ligando `admins` a `usuarios`. As duas identidades não se
encontram — ver ADR-0057 §1 e `docs/admin.md`.

---

## O que ainda NÃO existe

| Tabela | Situação |
|---|---|
| `metas`, `regras` de categorização automática | fora do escopo das fases 0–6 |

---

## Backups

- **Automático:** no boot, se o último tem mais de 24 h.
- **Pré-migração:** obrigatório antes de aplicar migration em banco que já tem
  histórico. Nome `pre-migracao-NNN-AAAAMMDD-HHMMSS.db`.
- **Manual:** `backup-agora.bat`, ou o botão no painel.
- **Método:** `VACUUM INTO`, sempre. Copiar o `.db` com o sistema de arquivos
  enquanto há páginas no WAL produz backup silenciosamente incompleto.
- **Rotação:** 30 mais recentes + o mais novo de cada um dos últimos 12 meses.
  O mais recente nunca é removido. `pre-migracao-*` fica fora (ADR-0008).
- **Restauração:** copiar o `.db` do backup por cima de `dados/financas.db`
  com o app fechado. Testado em `tests/backup.test.mjs`, não presumido.
