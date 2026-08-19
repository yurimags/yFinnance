# Backlog da Fase M — achados que NÃO são a migração

Regra 6 do método: *um defeito = um commit; achado novo vira backlog, não
anexo*. Este arquivo existe para que os achados encontrados **durante** a Fase M
não sejam nem corrigidos de contrabando nem esquecidos.

Cada linha tem o comando que a reproduz. Sem comando reproduzível, não entra.

---

## M-BL-01 — `npm run assinantes:contar` quebra com migration pendente

**Reproduz:**

```bash
npm run assinantes:contar
# ErroDeMigracao: há migrations pendentes num banco já migrado, mas nenhum
# diretório de backup foi informado. A secao 4.3 exige backup antes de aplicar
# migration.
#   at migrar (src/core/migracoes.mjs:150)
#   at abrirRegistro (src/core/assinantes.mjs:153)
#   at contarAssinantes (src/manutencao.mjs:513)
```

**O estado que o provoca.** O `dados/assinantes.db` desta máquina está na
migration `002-stripe-eventos.sql`; a `003-admin.sql` existe no disco e está
pendente. `contar-assinantes.mjs` chama `abrirRegistro`, que chama `migrar`, que
aborta — **e aborta corretamente**, porque a §4.3 exige backup antes de migrar.

**Por que é defeito mesmo assim.** Uma ferramenta de **contagem** é somente
leitura por natureza, e ela é justamente a que o operador roda para responder
*"há assinante em produção?"* antes de qualquer operação perigosa. Uma
ferramenta de diagnóstico que exige uma escrita no banco para responder falha
exatamente quando mais se precisa dela: no banco em estado estranho.

**O conserto provável** é `abrirRegistro` aceitar um modo somente-leitura que
não migra, e `contar-assinantes` usá-lo — reportando a versão do schema junto
com a contagem, em vez de escondê-la atrás de um `throw`.

⚠️ **Não corrigido aqui**, e a razão importa: `abrirRegistro` é uma das peças
que a Fase M reescreve inteira (M.2/M.4). Consertá-lo em `node:sqlite` agora é
trabalho que a M.4 joga fora. **Recheque este item quando a M.4 fechar** — se o
executor novo já nascer com modo somente-leitura, este achado morre sozinho; se
não, ele vira um commit ali.

---

## M-BL-02 — o portão do 413 é intermitente sob carga

**Reproduz** (1 falha em 3 rodadas completas, 19/08/2026):

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

```
✖ 413: corpo acima do limite responde 413 ao CLIENTE, em vez de ECONNRESET
  tests/erro-do-cliente-http.test.mjs:277
  AssertionError: o cliente recebeu ECONNRESET em vez de uma resposta HTTP —
  a socket morreu antes do 413
```

**Isolada, ela não falha:**

```bash
for i in 1 2 3 4 5 6; do
  node --disable-warning=ExperimentalWarning --test tests/erro-do-cliente-http.test.mjs \
    2>&1 | grep -E "^ℹ (pass|fail)"
done
# 6 rodadas: pass 11, fail 0 em todas
```

**A leitura.** O caso do ADR-0059 §4 depende de o servidor conseguir **escrever**
o 413 antes de a socket ser resetada, e isso é uma corrida. Isolado, o processo
tem CPU sobrando e o servidor sempre ganha. Sob as 54 suítes concorrendo, ele às
vezes perde. Não é regressão: apareceu numa rodada de mudança **só de
documentação** (`docs/decisoes.md`), que não alcança `http/`.

**Por que não fica só como curiosidade.** A Fase M vai rodar esta suíte inteira
dezenas de vezes — uma vez por módulo convertido na M.3, no mínimo. Um portão
que falha 1 em 3 por carga é um portão que vai ser lido como "deve ser o flake
de sempre" na rodada em que ele estiver certo. ⛔ **Um portão intermitente é pior
que portão ausente**, porque ensina a ignorá-lo.

**Prioridade: consertar ANTES da M.3**, não depois — é a fase que mais vezes vai
reler esta saída.

---

## M-BL-03 — a suíte roda em Node 24, e nada afirma o teto

**Reproduz:**

```bash
node --version                                    # v24.19.0
node -e "console.log(require('./package.json').engines.node)"   # >=22.0.0
```

**O ponto.** O piso `>=22` está satisfeito e existe por causa de `node:sqlite`
(ADR-0001), mas **nenhum portão afirma um teto**, e `node:sqlite` mudou de
estatuto entre 22 e 24. Enquanto o produto dependia de `node:sqlite`, rodar a
suíte numa versão diferente da de produção era um risco silencioso.

⚠️ **Este achado provavelmente MORRE com a Fase M**: sem `node:sqlite`, a razão
original do piso deixa de existir, e o `engines.node` passa a ser sobre outra
coisa (o runtime do Vercel, que hoje é Node 24 LTS). **Revisar na M.8**, junto
com o resto da documentação — e a decisão certa ali é declarar a faixa que se
testa, não deixá-la aberta para cima por inércia.
