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

## M-BL-02 — o portão do 413 é intermitente sob carga ✅ FECHADO (N.1, 19/08/2026)

**A causa, e ela não era "carga".** A carga só abria a janela; a corrida estava
no `lerCorpoCru`, e era de ORDEM, não de velocidade.

No estouro, a promessa era rejeitada **na hora**. A rejeição faz o `catch` do
roteador escrever o 413 com `Connection: close` — ou seja, a resposta sai e a
conexão fecha **enquanto o cliente ainda está escrevendo o corpo**. O resto do
corpo chega numa socket fechada, o sistema operacional devolve RST, e o
`ECONNRESET` atropela o 413 antes de o cliente tê-lo lido.

⚠️ **O comentário acima da função já descrevia o comportamento certo** — *"o que
continua é a leitura da socket … para que o cliente termine de escrever e possa
então LER a resposta"* — e o código o contradizia. Ele descrevia a intenção do
ADR-0059 §4, que consertou o `req.destroy()` explícito e não percebeu que o
`reject` imediato reabria o mesmo buraco pela outra ponta.

**A reprodução determinística**, que é o que faltava para tratá-la como defeito
em vez de suspeita (método, regra 1):

```bash
# 10 processos queimando CPU + a suíte completa
for j in $(seq 10); do node -e "const t=Date.now();while(Date.now()-t<300000){}" & done
npm test 2>&1 | grep -E "^ℹ (pass|fail)"
```

O caso novo `413 — o cliente que ainda está ESCREVENDO recebe o 413, não um RST`
escreve o corpo em pedaços de 1 MB com pausa entre eles, e por isso o estouro
cai com 7 MB ainda por enviar. Ele falhava em **5 de 6 rodadas sob carga**,
contra 2 de 6 do caso original — a mesma corrida, medida por um instrumento que
não depende de o agendador cooperar.

**O conserto.** O estouro passa a ser ANOTADO, não lançado: os pedaços seguintes
continuam descartados, e o 413 só é lançado no `end` — quando o cliente terminou
de falar. A drenagem ganha teto nas duas dimensões (mais um `limite` em bytes,
5 s em tempo), porque drenar sem teto seria o jeito educado de o limite deixar
de existir. Estourado o teto, a socket cai, e aí o `ECONNRESET` é a resposta
certa.

**A prova:**

```
18 rodadas completas sob carga (10 processos de CPU), depois do conserto:
  0 falhas do 413   (antes: 5 em 6)
```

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

---

## M-BL-04 — o teardown do entrypoint hospedado esperava 400 ms ✅ FECHADO (N.1, 19/08/2026)

**Achado durante o conserto do M-BL-02**, e pela mesma razão: com o portão do
413 estável, esta segunda intermitência ficou visível sozinha, em 3 de 8 rodadas
completas sob carga.

**Reproduz** (a mesma receita do M-BL-02):

```bash
for j in $(seq 10); do node -e "const t=Date.now();while(Date.now()-t<300000){}" & done
npm test 2>&1 | sed -n '/✖ failing tests/,$p' | head -5
```

```
test at tests\entrypoint-hospedado.test.mjs:54:1
  Error: EPERM, Permission denied: '…\AppData\Local\Temp\financas-entry-S2BJgq'
      at Object.rmSync (node:fs:1283:18)
```

**A causa.** O `after()` fazia `kill('SIGKILL')` e dormia 400 ms antes do
`rmSync`. `kill` só ENTREGA o sinal; no Windows os descritores que o SQLite
mantém abertos só são soltos quando o processo de fato SAI. Ocioso, 400 ms
sobravam; sob carga, não — e o `rmSync` batia num diretório ainda travado.

⚠️ **É a mesma classe do M-BL-02**: um número mágico no lugar do fato que
interessa. Lá era a ordem entre responder e fechar; aqui, entre matar e apagar.

**O conserto.** A espera passa a ser pelo evento `exit` de cada filho — dura o
que precisar durar, e não tem constante para calibrar. O teto de 5 s existe só
para um filho travado reprovar a suíte em vez de pendurá-la. `maxRetries`/
`retryDelay` no `rmSync` entram como SEGUNDA cinta, para o intervalo em que o
antivírus e o indexador do Windows abrem o arquivo por conta própria.

**A prova:**

```
12 rodadas completas sob carga (10 processos de CPU), depois do conserto:
  0 falhas   (antes: 3 em 8)
```
