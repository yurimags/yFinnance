# Etapa 3: importação histórica por arquivo

## Estado em 03/12/2026

**A etapa 3 está em produção.** `yfinnance.vercel.app` serve o deploy
`dpl_46PjbxAFymkeCTHSzg4Wa18tJJ2K`, compilado da revisão `d773680` da branch
`codex/yfinnance-etapa-1`. A etapa não tem migration: todas as colunas usadas
(`fatura_id`, `parcela_numero`, `parcela_total`, `estorno_de_id`,
`pagamento_de_fatura_id`, `transferencia_par_id`) já existiam. Nenhum serviço
pago foi contratado. A etapa 4 aguarda o pedido do titular.

Verificação de produção com `yf_runtime` sem `BYPASSRLS`, antes e depois da
promoção:

| Item | Antes | Depois |
|---|---|---|
| Deploy de produção | `dpl_49N4k37o3aPen7HUzJm8dZGodQ3S` | `dpl_46PjbxAFymkeCTHSzg4Wa18tJJ2K` |
| Tabelas com RLS forçada | 483 de 483 | 483 de 483 |
| Views com `security_invoker` | 478 de 478 | 478 de 478 |
| Histórico do registro | migrations 1 a 5 | migrations 1 a 5 |
| Assinantes no registro | 4 | 4 |
| `/`, `/api/saude`, `/api/auth/estado` | 200 | 200 |
| `/api/contas`, `/api/importar/lotes` sem sessão | 401 | 401 |
| `POST /api/importar/previa` sem sessão | 401 | 401 |

## O que mudou

| Tema | Comportamento |
|---|---|
| Vários arquivos | A prévia e a confirmação aceitam até 24 arquivos da mesma conta ou cartão. Cada arquivo vira o seu lote, todos na mesma transação. |
| Prévia | Mostra período coberto, meses ou faturas com novas, existentes e suspeitas, meses sem lançamento, totais do arquivo e das linhas marcadas, vínculos encontrados e arquivos já importados antes. |
| Natureza | Cada linha recebe um tipo: compra, parcela, estorno, Pix enviado, Pix recebido, transferência, pagamento de fatura, entrada ou saída. Pix grava o método `pix`. |
| Parcelas | A parcela entra no hash de dedupe. A parcela 2/3 repetindo a data da 1/3 não vira duplicata. A parcela k>1 é gravada no mês da fatura dela, e a prévia mostra a data da compra ao lado. |
| Fatura do cartão | Compra importada de fatura fica ligada à fatura do mês e tem `data_caixa` no vencimento. |
| Pagamento de fatura | Vira par de transferência ligado à fatura e fica fora de receitas e despesas. Se o pagamento já chegou pelo cartão, o extrato da conta completa o par em vez de criar outro. Se chegou pela conta, a linha do cartão sai como "já existe". A pessoa pode escolher a conta ou o cartão do par, ou recusar o vínculo. |
| Transferência própria | TED, DOC, transferência e Pix entre contas da pessoa são pareados com a outra perna quando há um candidato único em até 3 dias. Com dois candidatos igualmente próximos, nada é ligado e o motivo aparece na prévia. |
| Estorno | Fica ligado à compra original (no banco ou no mesmo lote) e herda a categoria dela. |
| Desfazer por lote | Remove o lote, solta as pernas de fora do lote, limpa `pagamento_de_fatura_id` e devolve a fatura a não paga. Lançamentos editados depois da importação são mantidos. |
| Revalidação | A confirmação classifica de novo dentro da transação. Hash que não confere ou linha que virou duplicata recusa o lote inteiro com 409. |
| Tela | Envio múltiplo, marcar arquivos e importar juntos, conta sugerida pelo formato (fatura no cartão, extrato na conta), colunas de tipo e vínculo, seletor do par do pagamento. |
| Telegram | A fatura confirmada pelo assistente mantém a chave própria por mensagem (`hashDoChamador`, opção interna que a rota HTTP não expõe). |

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/importadores/natureza.mjs` | Classificador puro da natureza de cada linha |
| `src/importadores/dedupe.mjs` | Parcela no hash quando não há FITID |
| `src/dominio/importacao.mjs` | Prévia multiarquivo, vínculos, confirmação e desfazer |
| `src/dominio/faturas.mjs` | `vincularCompras` respeita a fatura de compra importada de fatura |
| `src/dominio/entrada.mjs` | Telegram com chave própria ao confirmar fatura |
| `src/http/api.mjs` | `arquivo_ids`, `escolhas`, `meses_referencia` e `arquivos` |
| `src/web/telas.js`, `src/web/app.js`, `src/web/estilo.css` | Tela de importação e envio por `FormData` |
| `tests/importacao-historica.test.mjs` | Seis testes dos cenários da etapa |
| `tests/importadores.test.mjs` | Teste de atomicidade com hash real |
| `README.md` | Linhas das suítes `importacao-historica` e `vercel-pacote` |

## Testes

Suíte completa local (Postgres 17.12 isolado): 1.102 de 1.105 na primeira
rodada. As três falhas foram tratadas:

| Falha | Causa | Tratamento |
|---|---|---|
| Fatura confirmada pelo Telegram | A revalidação do hash recusava a chave própria do assistente | Opção interna `hashDoChamador` |
| Tabela de suítes do README | Faltavam `importacao-historica` e `vercel-pacote` (esta desde a etapa 2) | Linhas acrescentadas |
| Desempenho com 50.000 lançamentos | Limite de tempo sob concorrência, como na etapa 2 | Passou isolado em 65,7 s |

Depois das correções, as suítes afetadas passaram com 135 de 135 testes.

## Conferência da tela

No navegador local, com conta de teste criada na sessão:

- cinco arquivos enviados de uma vez;
- três faturas marcadas, com prévia por fatura, período, totais, vínculo do
  pagamento e seletor da conta pagadora;
- dois extratos sobrepostos, com a padaria repetida ignorada e o pagamento de
  janeiro já registrado pelo cartão marcado como "já existe";
- faturas de janeiro e fevereiro pagas, março fechada;
- desfazer do lote de fevereiro e março pela tela devolveu fevereiro a
  "fechada" e manteve janeiro.

A conferência levou a quatro ajustes, no commit `d773680`: conta sugerida
pelo formato, data gravada da parcela na prévia, período do lote pela data
gravada e o texto `null` que aparecia no assistente.

## Verificação no deploy real

Deploy de verificação sem domínio, com `YF_URL_CADASTRO` apontando para o
alias temporário multiassinante `yfinnance-etapa3-c048f3d921.vercel.app`.
Assinante sintético `prova…im`, criado com `yf_runtime`, com conta corrente,
cartão (fecha 20, vence 27) e poupança. Script:
`.vercel/etapa3-sintetico.mjs`, registro em `.vercel/etapa3-cenario.log`.

| Caso | Resultado |
|---|---|
| Três faturas em PDF numa prévia | 9 linhas, 0 duplicadas, 1 estorno ligado |
| Parcelas 1/3 a 3/3 com a data original | gravadas em 10/01, 10/02 e 10/03/2026 |
| Reenvio das três faturas | 9 de 9 "já existe", com os três lotes anteriores |
| Extrato de poupança | TED recebida gravada |
| Dois extratos sobrepostos da conta | 8 novas e 1 repetida |
| Pagamento de janeiro | completou o par já lançado pelo cartão |
| Pagamento de fevereiro | criou a perna do cartão e pagou a fatura |
| TED para a poupança | pareada com a perna da poupança |
| Faturas | janeiro R$ 550,00 paga, fevereiro R$ 400,00 paga, março R$ 380,00 fechada |
| Saldos | cartão −R$ 380,00, conta R$ 3.265,00, poupança R$ 1.000,00 |
| Resultado | 19 lançamentos, 6 fora do resultado, soma R$ 3.885,00 |
| Desfazer os dois lotes da conta | 9 removidos, 2 pagamentos desfeitos, 2 pares soltos, faturas de volta a "fechada" |
| Reimportar os extratos | os mesmos 2 pagamentos e 1 transferência ligados de novo |
| `/api/integridade` | `ok` após cada etapa |

Os arquivos servidos pelo deploy (`telas.js`, `app.js`, `estilo.css`) eram
idênticos aos do commit. A tela não foi aberta no deploy porque o alias não é
um host de teste nomeado pelo titular; ela foi conferida no navegador local.

### Limpeza

O schema e a linha do assinante sintético foram removidos, e o registro voltou
a 4 assinantes. O alias foi apagado e responde 404. O deploy de verificação
`yfinnance-f10s5jage` foi removido.

## Reversão

Sem mudança de banco, a reversão é só de código: promover
`dpl_49N4k37o3aPen7HUzJm8dZGodQ3S`. Os lançamentos importados pela versão nova
continuam válidos na anterior, que já lia as colunas de vínculo. Na versão
anterior, desfazer um lote mantém os lançamentos que têm par, porque o
critério antigo os trata como editados. Depois de reverter, um pagamento de
fatura importado sai com `DELETE /api/faturas/:id/pagamento` e a exclusão
dos lançamentos.

## Pendências

- A linha repetida entre dois extratos sobrepostos pertence a um lote só.
  Desfazer esse lote remove a linha, mesmo que o outro arquivo também a traga.
  Reimportar o arquivo desfeito a devolve.
- A transferência sem candidato único na outra conta entra sem vínculo. A
  prévia ainda não oferece escolher a outra perna, como já faz com o
  pagamento de fatura.

## Ajustes locais de 05/12/2026

- A prévia de várias faturas em PDF reúne os avisos em uma seção expansível,
  com o nome de cada arquivo e a mensagem completa. Com um só PDF, os
  avisos continuam diretamente visíveis.
- Os botões principais mantêm as cores do tema ao passar o mouse. Antes,
  uma regra antiga sobrepunha a cor de fundo e deixava o texto azul-marinho
  sobre um fundo da mesma cor.
- A galeria local foi conferida pela extensão do Chrome com um e dois PDFs
  sintéticos. A seção permaneceu aberta após alterar a seleção de lançamentos.
- Os 41 testes focados de importação histórica, upload, PDF e navegação
  passaram em um PostgreSQL local isolado. A alteração foi aplicada no
  checkout local.

## Importação de vários bancos com uma saída comum

O fluxo deve abastecer o yFinnance com extratos de conta e faturas fechadas,
atuais ou históricos, enviados pela própria pessoa em PDF, CSV ou OFX quando
disponíveis. A primeira rodada de cobertura inclui Nubank, Bradesco, Caixa,
C6 Bank e Santander. A validação é por tipo de documento e formato de
exportação de cada banco. A conexão bancária por Open Finance segue em pausa.

### Verificação local com exportações do Nubank

- Os leitores do repositório extraíram linhas do CSV de fatura e do CSV e do
  OFX do extrato. A tela sugere extrato para o CSV de fatura pelo nome e exige
  que a pessoa corrija o tipo antes de pré-visualizar.
- O PDF de fatura contém texto, mas o leitor atual não reconheceu os
  lançamentos nem com o mês informado. O PDF de extrato também contém texto e
  hoje é encaminhado indevidamente ao leitor de faturas.
- CSV e OFX do mesmo extrato coincidiram por data, valor e descrição
  normalizada. O CSV reutilizou um identificador em linhas com valores
  diferentes. A deduplicação atual usa o identificador como chave quando ele
  está presente. É necessário tratar colisões sem eliminar movimentos válidos.
- Os documentos foram inspecionados localmente. Os arquivos reais ficam fora
  do repositório e dos testes. Os demais bancos aguardam amostras sintéticas
  ou anonimizadas para confirmar cobertura.

### Desenho para o próximo incremento

1. Reaproveitar os leitores de OFX e CSV e extrair texto de PDFs localmente.
   Usar OCR para páginas digitalizadas. Quando a estrutura for ambígua, um
   modelo pode identificar o documento e propor linhas na mesma estrutura
   exigida dos leitores existentes, sem exigir um leitor dedicado por banco.
2. Estender a representação normalizada do importador com tipo de documento,
   período, moeda, totais e saldos quando declarados e referência de
   página ou linha. Cada movimento carrega data, descrição original, valor
   com sinal em centavos, identificador quando presente e informação de
   parcela quando disponível. Campo ilegível fica vazio e marcado para revisão.
3. Validar a saída estruturada e reconciliar saldos e totais do documento
   quando disponíveis. Mostrar valores divergentes e páginas ou linhas
   incompletas na prévia editável. A confirmação passa pelo fluxo atual de
   lote, deduplicação e reversão, com validação também entre formatos.
4. Usar as regras e o histórico de categorias do próprio assinante para
   sugerir categorias localmente. Preservar o tratamento de Pix, estornos,
   transferências, parcelas e pagamentos de fatura do domínio financeiro.
5. Ensaiar a leitura assistida com dados sintéticos e manter a extração local
   como padrão. Antes de usar um provedor externo com documentos reais,
   exigir autorização e aplicar a política de retenção zero da etapa 2.

Os próximos testes devem cobrir extrato e fatura em PDF com texto e com OCR,
CSV de cartão com nome genérico, OFX e CSV com o mesmo movimento, identificador
repetido com valores diferentes, uma linha ausente e saldo divergente. Cada
formato só entra na cobertura verificada depois de passar pela prévia,
confirmação, reenvio e reversão com dados sintéticos.

### Primeiro incremento local

A prévia mostra o tipo, a moeda e o período de cada arquivo. Quando o
documento declara entradas, saídas, valor da fatura ou saldos, a tela mostra
os valores declarados e calcula as diferenças quando houver dados para
conferência. Em OFX, o saldo final aparece com o valor declarado. A
reconciliação de saldo também precisa do saldo inicial do mesmo documento.

Cada movimento conserva a data, a descrição, o valor com sinal em centavos,
o identificador e a parcela quando disponíveis. A origem indica página e
linha do texto extraído no PDF, linha física no CSV ou número do bloco no
OFX. Campos ilegíveis aparecem em uma seção editável. A confirmação relê os
arquivos enviados, aplica as correções e exige aceite explícito quando
persistem divergências ou trechos ilegíveis. Leitura com OCR também exige
conferência. A confirmação revalida as duplicatas na transação e mantém
um lote reversível por arquivo.

A sugestão de categoria usa as regras e o histórico do assinante. A
deduplicação compara conta, data, valor, descrição normalizada e parcela
entre formatos. Dentro do mesmo formato, identificadores distintos ajudam
a distinguir movimentos iguais. Identificadores repetidos com valores
diferentes preservam os dois movimentos. A seleção atual aceita vários
arquivos do mesmo formato e destino. A comparação entre formatos funciona
em importações sucessivas na mesma conta ou cartão.

A extração de PDF e o OCR são locais. A interface de leitura assistida é
testada com respostas simuladas e valida o tipo, a moeda, os centavos
inteiros, as datas e as referências ao texto. Campos legíveis da extração
local são preservados. O fluxo HTTP usa os leitores locais. A política de
provedores e autorização continua em [Etapa 2](ETAPA-2-IA-TELEGRAM.md).

#### Cobertura por banco e formato

`Validado` indica que a amostra sintética passou pela prévia, confirmação,
reenvio e reversão. `Pendente` indica que o formato ainda aguarda uma amostra
representativa. A tabela registra validação do leiaute e não a
disponibilidade de exportação no banco.

| Banco | Extrato PDF texto | Extrato PDF OCR | Extrato CSV | Extrato OFX | Fatura PDF texto | Fatura PDF OCR | Fatura CSV | Fatura OFX |
|---|---|---|---|---|---|---|---|---|
| Nubank | Validado | Validado | Validado | Validado | Validado | Validado | Validado | Pendente |
| Bradesco | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente |
| Caixa | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente |
| C6 Bank | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente |
| Santander | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente | Pendente |

Os testes cobrem o CSV de fatura com nome genérico, o identificador
reutilizado com valores diferentes, a confirmação concorrente de OFX e
CSV, a linha ausente, o saldo divergente, a correção da prévia e as respostas
inválidas da leitura assistida. O ensaio usa somente anexos sintéticos.
As 11 suítes focadas passaram nos 117 casos no PostgreSQL isolado, incluindo
proteção, restauração, migrations e regressões do assistente. A conferência
visual desta versão ficou pendente porque a extensão do Chrome não tinha
abas acessíveis e não conseguiu abrir uma janela.

A migration de tenant `008-extrato-pdf.sql` permite registrar
`pdf_conta` nos lotes e lançamentos, nas funções que validam os dados antes
de cifrar. Sua aplicação nesta retomada foi local, no PostgreSQL isolado.
O domínio público segue vinculado ao deploy `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`.
Os canais Meta seguem desligados e Open Finance permanece em pausa.
A verificação de produção foi somente de leitura. A saúde retornou 200 e
os dois webhooks da Meta retornaram 404. O registro tinha quatro assinantes
com e-mails cifrados, 485 tabelas com RLS forçada e 479 views com
`security_invoker`. O papel `yf_runtime` seguia sem `BYPASSRLS` e os 26
resguardos do corte estavam presentes e com conteúdo.
