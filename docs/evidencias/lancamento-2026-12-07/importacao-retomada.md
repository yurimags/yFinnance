# Importações e integridade financeira na retomada da R8

Ensaio de 07/12/2026 com Node 22.23.5 e PostgreSQL 17.6 isolado em
`127.0.0.1:55437/yf_lancamento_sintetico`. Os fluxos usaram anexos e
titulares sintéticos. Os leitores e o domínio financeiro da R8 foram exercitados novamente.

## Cobertura

| Fluxo | Teste automatizado | HTTP real e PostgreSQL local | Navegador com aplicação, API e banco reais |
|---|---|---|---|
| PDF texto, PDF OCR, CSV e OFX | Leitores, normalização, referências e valores em centavos | 32 amostras sintéticas de Bradesco, Caixa, C6 Bank e Santander. Extrato e fatura nos quatro formatos, com prévia, confirmação, reenvio e reversão. Mais oito sequências PDF → CSV/OFX | Quatro ciclos completos detalhados abaixo |
| Nubank | Sete amostras sintéticas | Fatura e extrato PDF texto, PDF OCR e CSV, além de extrato OFX | Evidência histórica da etapa de importação |
| Compras iguais e sobreposição | Identidade estável por ocorrência. FITID distinto preserva compras iguais. Duplicidade sem identificação forte depende de revisão | Confirmações simultâneas, recusa antes de revisar, escolha distinta/repetida, seleção parcial e replay | Reenvio com duplicatas bloqueadas nesta rodada. Revisão de igualdade já conferida em computador e celular na evidência D7 |
| Parcelamentos, faturas e pagamentos | Centavo residual, data de competência e proteção das parcelas vinculadas | Idempotência concorrente de criação e conversão, um único par de pagamento, estorno vinculado e reversão | Prévia confirma parcela e estorno nas duas faturas ensaiadas. Pagamento e reversão no ensaio local geral anterior |
| Orçamento, recorrências e relatórios | Estorno reduz gasto, pagamento permanece fora do resultado e recorrência mantém uma cobrança por competência após mudança do dia | Domínio com banco e endpoints exercitados pelas suítes focadas | Evidência local geral anterior e conferência do slider R8 |

| Banco sintético | Dialeto de CSV exercitado | OFX exercitado | Documento nesta rodada de navegador |
|---|---|---|---|
| Bradesco | Extrato com colunas separadas de crédito e débito e mapeamento explícito | SGML | Extrato CSV em 1280 × 900, claro |
| Caixa | Separado por tabulação | XML | Fatura OFX em 1280 × 900, escuro |
| C6 Bank | Vírgula, data ISO, BOM UTF-8 | SGML | Fatura PDF OCR em 375 × 900, claro |
| Santander | Latin1 e data com ano curto | XML | Extrato PDF texto em 375 × 900, escuro |

Cada perfil sintético inclui OFX `STMTRS` (extrato) e `CCSTMTRS` (fatura),
e PDFs de texto e rasterizados usando o contrato comum do leitor. Escanear
um PDF sintético comprova extração e revisão pelo OCR local. A cobertura de
fatura OFX do Nubank permanece pendente. O registro histórico de inspeção de
documentos autorizados do Nubank cobre extração em CSV de fatura, CSV de
extrato e OFX de extrato. Naquela inspeção, os PDFs de fatura e extrato
ficaram pendentes. Uma nova conferência com exportações bancárias reais depende de amostras anonimizadas com uso local autorizado.

A linha comum a arquivos sobrepostos pertence ao lote que a gravou. Ao
reverter esse lote, a linha é removida e um novo envio pode recuperá-la.
Quando mais de uma contrapartida é plausível, a transferência permanece
desvinculada.

## Ensaio no navegador

O Chromium usou o roteador e os controles reais por HTTPS, com
certificado sintético associado à chave local, sem interceptações.
Em quatro contextos, a interface enviou cada arquivo, conferiu os centavos,
confirmou o lote de três movimentos, reenviou os bytes com outro nome e
exibiu três duplicatas sem seleção. O desfazer pelo histórico removeu os três
movimentos. A API de integridade retornou `ok` e a contagem persistida voltou
a zero em cada ciclo. No C6, a confirmação ficou bloqueada até a revisão
explícita. O foco ficou no modal e a largura da página ficou igual à viewport
nos quatro contextos. **59 verificações**, zero exceções JavaScript
e exclusão comprovada do schema sintético usado no ensaio.

## Testes automatizados

A rodada pura de PDF e CSV aprovou 27 de 27 testes em 928,5 ms. As 12
suítes dirigidas aprovaram 256 de 256 testes em 444,55 s, com concorrência
de dois arquivos. Ambas terminaram com zero falhas, pulos, cancelamentos
ou TODOs.

## Reprodução

Pré-requisitos locais: Node 22, `.env` com as duas URLs de banco apontando
para o PostgreSQL sintético em loopback, Playwright/Chromium instalados e
certificado/chave sintéticos em `.vercel/postgres-local.crt` e
`.vercel/postgres-local.key`. Use `--cert` e `--chave` se estiverem em outros
caminhos. O valor de `--playwright` é o caminho de `index.mjs` do Playwright.
O JSON de saída lista revisão, hashes dos arquivos verificados, ciclos e
limpeza. A suíte dirigida cria seus próprios schemas de teste.

```powershell
node --disable-warning=ExperimentalWarning --test tests/pdf-fatura.test.mjs tests/csv-limites.test.mjs

node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test --test-concurrency=2 tests/importacao-bancos.test.mjs tests/importacao-normalizada.test.mjs tests/importacao-historica.test.mjs tests/importacao-ocorrencias.test.mjs tests/importacao-upload.test.mjs tests/importadores.test.mjs tests/confiabilidade-financeira.test.mjs tests/parcelamentos-idempotencia.test.mjs tests/parcelamentos-lock.test.mjs tests/cartao.test.mjs tests/recorrencia.test.mjs tests/relatorios.test.mjs

node --import=./tests/setup.mjs infra/validar-importacao-navegador-local.mjs "--playwright=$playwright" "--chromium=$chromium" "--resultado=$env:TEMP/yfinnance-importacao-browser.json"
```

[Ensaio no navegador](../../../infra/validar-importacao-navegador-local.mjs) ·
[Gerador das amostras](../../../infra/amostras-bancarias-sinteticas.mjs) ·
[Importação histórica e documentos autorizados](../../ETAPA-3-IMPORTACAO-HISTORICA.md) ·
[Ocorrências iguais e concorrência](importacao-ocorrencias.md) ·
[Conferência geral anterior](navegador/resultado.json) ·
[Conferência do slider R8](slider-r8-cua.md)

A repetição final em `275ed4ae2178fd7c7745fe115ede9a1d4497f91e` aprovou as mesmas 59 verificações. O laboratório também confirmou recusa de uma URL externa de provisionamento antes de abrir conexões. [Resultado da revisão final](navegador-importacao-r9.json)
