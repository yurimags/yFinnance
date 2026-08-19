# yFinnance — estado final

> Escrito ao fim da **Fase L**, contra o que foi **medido** em 19/08/2026, não
> contra o que os prompts previram. Três números que o `PROMPT-SAAS-FASE-L.md`
> afirmava não sobreviveram à verificação prévia, e estão corrigidos aqui com o
> comando ao lado.
>
> **Não há Fase M prevista.** A cadeia de prompts existia para carregar terreno
> entre sessões; a partir daqui o terreno mora neste arquivo e em
> `docs/promocao-live.md`. Se algo destes for feito depois, será por decisão
> nova, não por continuidade automática.

---

## 1. O estado, medido

```bash
npm test
```

```
ℹ tests 725
ℹ pass 724
ℹ fail 1
ℹ duration_ms ~8-12s
```

⚠️ **A única falha é ambiental**, e é a mesma desde a Fase A:
`tests/local.test.mjs:439` — `DoD — zero dependência de NPM` exige ausência de
`node_modules`, e existe um `node_modules` nesta máquina. **Apagá-lo está fora
de cogitação**, e a falha não é do código.

```bash
git log --oneline -12
```

```
dd7e789 test(importacao): a interrupção no meio da importação em massa, medida (L.5)
221bc59 fix(test): o portão de pendências passava verde com a linha removida (armadilha 27)
9f6f025 fix(docs): dedupe.mjs tinha suposição não confirmada e nenhuma linha no README (L.6)
b8dfb12 docs(adr): ADR-0055 e ADR-0056 — o que a Fase L mediu, e os três não-objetivos (L.4)
0071b9e feat(infra): o vazamento sob condição de ERRO passa de 1 rota a 10 (L.3)
3b8fe7f feat(infra): sete das 16 exclusões da varredura eram hipótese, não fato (L.2)
1884a59 feat(infra): varredura de dado de INFRAESTRUTURA nas respostas 2xx (L.1)
01b5c28 docs: o prompt da Fase L incorpora a L.0 — a Pluggy fora, e os números remedidos
3a394a2 docs(adr): ADR-0054 — a Pluggy sai do produto, e o portão que tinha virado refém
5a1afcf fix(test): a asserção de credencial no .env.example era duplicata (armadilha 33)
62da87e docs: a Pluggy sai do que o app PROMETE (L.0.3)
9f5575c feat(dominio): a Pluggy sai do domínio e ganha portão de não-retorno (L.0.2)
```

### Inventário

| | | comando |
|---|---:|---|
| suítes de teste | **48** | `ls tests/*.test.mjs \| wc -l` |
| migrations | **14** | `ls src/migrations \| wc -l` |
| migrations de assinante | **2** | `ls src/migrations-assinantes \| wc -l` |
| ferramentas | **7** | `ls src/ferramentas/*.mjs \| wc -l` |
| módulos de medição | **6** | `ls infra/*.mjs \| wc -l` |
| ADRs | **60** | `grep -c "^## ADR-" docs/decisoes.md` |
| rotas | **103** | `ROTAS.length` |
| regras do README | **11** | — |
| saídas de rede | **3** | `grep -rn "https://api\." src/ --include=*.mjs` |
| `TODO(validar)` | **3** | `grep -rn "TODO(validar)" src/ --include=*.mjs` |
| `dependencies` / `devDependencies` | `{}` / `{}` | — |

### Os sete conjuntos governados por portão

```
SEM_TOKEN: 7  PLATAFORMA: 1  SEM_ORIGEM: 1  SEM_ASSINATURA: 7  RETENCAO: 1
ERROS_DO_CLIENTE: 10  ERROS_DO_OPERADOR: 5
```

⚠️ **Nenhum dos sete mudou de tamanho na Fase L** — nono documento seguido para
os cinco de rota, sexto para os dois de erro. Duas varreduras novas, sete rotas
de mutação a mais, um teste de atomicidade e dois ADRs sem tocar em nenhum.

### As varreduras

```bash
node infra/medir-caminhos-resposta.mjs
```

| | hospedado | local |
|---|---:|---:|
| GET sem parâmetro | 34 | 34 |
| GET com `:parâmetro` | 7 | 7 |
| **não-GET com mutação** | **41 de 50** | **40 de 50** |
| — dos quais `POST`/`PUT` | 31 de 40 | 31 de 40 |
| — dos quais `DELETE` | **10 de 10** | 9 de 10 |
| rótulos fantasma | 0 | 0 |
| rotas devolvendo o caminho do volume | **0** | 3 *(deliberado)* |

As 3 em modo local são `/api/estado`, `/api/importar/arquivos` e
`/api/assistente` — o caminho é informação legítima ao dono, que tem o disco na
mão (`ADR-0049 §1`).

```bash
node infra/medir-infra-resposta.mjs
```

83 respostas 2xx em cada modo; **uma** expõe infraestrutura: `GET /api/estado`
(`process.version`, `process.platform`, `process.arch`). Igualdade exata contra
`EXPOEM_INFRAESTRUTURA`.

```bash
node infra/medir-erro-resposta.mjs
```

16 rotas alcançam `fs`; 15 chamadas com o disco quebrado; **10 respostas de
erro**; **zero** corpos carregando caminho, código de `fs` ou estrutura.

```bash
node infra/medir-alcance-fs.mjs
```

16 das 103 rotas alcançam `fs`.

---

## 2. ⛔ O que o prompt da Fase L afirmava, e a medição desmentiu

Os três só apareceram porque a verificação prévia rodou **antes** de qualquer
implementação. É o mesmo padrão da Fase K, e a terceira fase seguida em que o
documento que define o escopo carrega contagem errada (armadilha 44).

### 2.1 `PLATAFORMA` não tem relação com expor plataforma

A §5.1 dizia: *"`PLATAFORMA` tem 1 rota justamente porque uma delas pode expor
plataforma de propósito."* Medido: `PLATAFORMA` é o conjunto de **rotas servidas
pela plataforma e não por um assinante** — hoje só `POST /api/stripe/webhook` —
e não tem nada a ver com `process.platform`. Duas palavras iguais, dois
sentidos. A rota que expõe plataforma é `GET /api/estado`, que não está em
`PLATAFORMA`.

### 2.2 O denominador do corpo de erro é 16, não 75

A §4.A item A2 dizia: *"74 das 75 chamadas nunca tiveram o lado 'e se o disco
falhar aqui' medido."* Medido com `infra/medir-alcance-fs.mjs`: **16 das 103**
rotas alcançam `fs`. As outras 87 não têm "e se o disco falhar aqui" — elas não
tocam o disco.

⚠️ **A diferença não é cosmética.** Varrer 75 rotas com o disco quebrado
devolveria "75 de 75, nenhuma vaza" — uma cobertura de aparência excelente
medindo o nada em 59 delas. Um denominador inflado faz uma varredura parecer
completa **enquanto ela não mede** (armadilha 52).

### 2.3 A lista de exclusões era hipótese, e sete motivos caíram

A §5.2 herdava da Fase I a lista de motivos pelos quais 16 rotas ficavam fora da
varredura de mutação, e o próprio prompt avisava que ela era hipótese. Testados
um a um: **sete não sobreviveram** (as 3 de `entrada/` e as 4 de `importar/`).
O motivo de `entrada/` era falso sobre o **próprio código** — dizia que só um
texto "que não casa com nada" cria entrada pendente, quando `lancarDireto` é
opt-in e vem desligado, e portanto **qualquer** texto cria.

---

## 3. A §4 do prompt, percorrida item a item

Nada abaixo fica sem destino.

### §4.A — Verificação fechável em software

| # | item | destino |
|---|---|---|
| **A1** | 16 rotas não-GET fora da varredura | ✅ **feito** — 7 cobertas (41/50 hospedado, 40/50 local, **todas as 10 `DELETE`**), e as 9 restantes com o corpo de sucesso **examinado à mão**, tabela em `ADR-0055 §2`. `fora` cravado nominalmente |
| **A2** | vazamento sob condição de erro, sistemático | ✅ **feito** — de 1 para 10 corpos de erro conferidos, sobre o denominador honesto de 16. Zero vazamentos. `ADR-0055 §3` |
| **A3** | dado de infraestrutura na resposta | ✅ **feito** — `infra/medir-infra-resposta.mjs`, 83 respostas 2xx por modo, 1 rota declarada, portão exato. `ADR-0055 §1` |
| **A4** | nada verifica que o pipeline chama `migrar:frota` | ⛔ **não fazível aqui** — exige Docker, que não sobe nesta máquina (§4). Promovido ao checklist humano, `docs/promocao-live.md §3` e §7 |
| **A5** | interrupção no meio da importação em massa | ✅ **feito** — `tests/importadores.test.mjs`, falha real por `UNIQUE (conta_id, hash_dedupe)` depois de lote e primeiro lançamento já inseridos; zero lote e zero transação sobrando |

⚠️ **Um item de A1 fica nomeado e não feito:** `POST /api/auth/registrar` é
chamada de verdade no *bootstrap* da varredura hospedada e o corpo dela é lido
ali. Bastaria rotulá-la para virar a 42ª rota coberta. Não foi feito porque a
chamada mora fora de `varrerMutacoes`, e movê-la mudaria o significado de "o que
a varredura de mutação cobre". Está em `ADR-0055 §2`, medido — não num backlog.

### §4.B — Não-objetivos arquiteturais

| # | item | destino |
|---|---|---|
| **B1** | múltiplas réplicas | ✅ **decidido** — um processo por volume é **invariante do produto**. `ADR-0056 §1` lista os quatro lugares que quebram e a condição que reabre (trocar `node:sqlite` por servidor de banco) |
| **B2** | papéis e escopos dentro de um assinante | ✅ **decidido** — **não-objetivo**. `ADR-0056 §2`. A condição que reabre é um cliente que precise dar acesso ao contador — e o desenho certo aí é um segundo assinante somente-leitura, não uma tabela de permissões que destruiria o isolamento físico |
| **B3** | alarme de "o cron nunca foi configurado" | ✅ **decidido** — alarme é **não-objetivo**; um alarme de verdade É um agendador com outro nome. `ADR-0056 §3`. ⚠️ O **relato** (`assinantes:contar` dizendo há quanto tempo a retenção rodou) foi escolhido e **não implementado** nesta fase, e está dito assim no ADR. O controle que vale hoje é o item humano de `docs/promocao-live.md §5` |

### §4.C — Bloqueado por ambiente ausente

| # | item | destino |
|---|---|---|
| **C1** | descritores por assinante em Linux | ⛔ **fora de alcance** — **sexta fase seguida sem ambiente**. `docker ps` responde *"failed to connect to the docker API at npipe:…"*. Comando pronto em `docs/promocao-live.md §7` |
| **C2** | política de despejo de assinante ocioso | ⛔ **fora de alcance** — depende de C1, e criar a política sem o número de Linux está proibido |
| **C3** | a imagem construída e o container de pé | ⛔ **fora de alcance** — mesmo bloqueio. É o mesmo item que A4 |

### §4.D — Depende de dado do mundo real

| # | item | destino |
|---|---|---|
| **D1** | centavo residual do parcelamento | ⛔ **humano** — exige fatura real. `docs/promocao-live.md §8` |
| **D2** | layout do CSV de extrato e fatura | ⛔ **humano**, mitigado — o app não adivinha, pergunta e salva como perfil |
| **D3** | o PDF de fatura omite o ano? | ⛔ **humano**, mitigado — ano derivado do mês de referência, virada de ano testada |
| **D4** | promoção para LIVE | ⛔ **humano** — é `docs/promocao-live.md` inteiro |

⚠️ **A §4.D ganhou um item que o prompt não listava.** `dedupe.mjs` tinha
`TODO(validar)` e **nenhuma linha** na tabela do README, enquanto a pendência do
layout do CSV tinha linha e nenhum marcador — 3 marcadores e 3 linhas batendo
**por coincidência**. É a pendência de **maior impacto** das quatro: se o Nubank
puser na descrição um identificador que muda entre exportações, a mesma compra
vira duas. Entrou na tabela, e um portão passou a exigir que todo
`TODO(validar)` tenha linha (L.6).

---

## 4. O que abriria uma fase nova

Só isto. Não é lista de desejos — são as três condições concretas que destravam
trabalho hoje impossível.

1. **Aparecer ambiente Linux com Docker de pé.** Destrava, na ordem:
   `medir-frota.mjs` no container contra o `ulimit -n` de lá (C1), a política de
   despejo que depende desse número (C2), e o portão que constrói a imagem e sobe
   o container (A4/C3). É o único bloqueio que impede trabalho **de software**.
2. **Aparecer cliente real, com extrato e fatura reais do Nubank.** Destrava as
   três validações de D1–D3, e principalmente a de `dedupe.mjs`, que é a única
   com potencial de duplicar lançamento.
3. **Aparecer leitor de dinheiro do Stripe em modo de teste.** O conector desta
   máquina é **live e só live**. Um contexto de test mode destravaria as 2 rotas
   de cobrança que ficam fora da varredura de mutação (`stripe/webhook` e
   `cobranca/portal`) — as únicas 2 das 9 restantes que não são bloqueadas por
   desenho.

**O que NÃO abre fase nova:** os três não-objetivos do `ADR-0056`. Cada um tem
uma condição de reabertura escrita, e nenhuma delas é "sobrou tempo".

---

## 5. As armadilhas, 1 a 54

Depois desta fase elas não têm outro lar. As 49 primeiras vieram das Fases A–K;
as cinco últimas foram medidas na Fase L.

### Fases A–K (1 a 49), em forma curta

1. **Portão cujo denominador vem daquilo que ele audita é cego.** Ancore a
   amostra na política pretendida.
2. **Fixture simétrica não distingue exclusão de cancelamento.**
3. **Teste de domínio não vê defeito de pipeline.**
4. **Handler correto não é handler alcançado.**
5. **Afirmação de ausência precisa do comando ao lado.**
6. **Um defeito pode nascer pronto e ficar DORMENTE** esperando outra tarefa.
7. **Duas propriedades corretas somam um defeito.**
8. **O portão pode estar acusando a SUA classificação, não o código.**
9. **Validar e SANEAR parecem idênticos em revisão e produzem opostos.** Em
   identificador que vira caminho de arquivo, **recuse; nunca normalize**.
10. **Redundância só é redundância enquanto a guarda anterior estiver certa.**
11. **O fornecedor REENVIA, e reenviar é o caso normal.**
12. **Este ambiente converte `\\` em `\` mesmo em heredoc citado.** Construa a
    barra com `String.fromCharCode(92)`; heredoc com crase e acento aborta o
    shell; `Add-Content -Encoding utf8` duplica a codificação.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** Discriminante: ver 22, 26 e 37.
14. **Uma guarda pode ser INERTE** porque a outra metade da condição já é falsa.
15. **Alargar uma camada de segurança sem alargar a irmã dela.**
16. **Teste de comportamento não vê canal lateral de tempo.**
17. **O portão de URL externa audita COMENTÁRIO**, e às vezes quem cede é a prosa.
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.**
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
21. **Um erro pode escapar sem a palavra que o identifica.**
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
23. **Uma decisão escrita num arquivo pode ser contrariada noutro.**
24. **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.**
25. **Um portão parcial que não diz o que não pega é lido como completo.**
26. **Uma sabotagem pode não permitir NADA e ainda assim DESARMAR o detector**
    de outra que permite tudo.
27. **Documentar uma ausência cria o termo que polui a varredura que a prova.**
28. **`filter(Boolean)` não filtra espaço.** `trim` ANTES de `filter`.
29. **Quem responde pode ser uma camada acima da que você está testando.**
30. **A allowlist de "erro deliberado" não é a de "mensagem segura".**
    Classifique por DESTINATÁRIO.
31. **O `grep` que acha o sítio de um vazamento não é o `grep` do mecanismo.**
32. **Sabotar arquivo NÃO VERSIONADO empilha as sabotagens em silêncio.**
    Commite antes.
33. **Uma segunda afirmação da mesma propriedade nasce errada.**
34. **`ROTAS` tem DUAS FORMAS**, e qual você recebe depende de quem importou
    antes. Trate `typeof` como parte do contrato.
35. **`-m @'…'@` é here-string do PowerShell, e a ferramenta pode ser o Bash.**
    Mensagem multi-linha vai por `-F <arquivo>`.
36. **Um `grep` pelo nome do método não vê chamada por ACESSO COMPUTADO.**
37. **Uma sabotagem pode não ter sido APLICADA**, e o verde é lido como cegueira.
38. **Um número herdado COM comando ao lado pode não ser reproduzível.** Em
    português, varra com `-w` quando o termo for curto.
39. **Uma hipótese sobre o que o `npm run` engole pode estar certa na METADE
    ERRADA.** Meça posicional × flag separadamente.
40. **Explicar uma armadilha em prosa não imuniza contra cometê-la na frase
    seguinte.**
41. **A busca por conteúdo desta sessão pode renderizar `/` como `\`.**
42. **`execFileSync('npm.cmd', args)` sem `shell` falha com `EINVAL` no Windows.**
43. **Fabricar-e-medir em dois passos quebra quando o segundo REPETE o efeito do
    primeiro.** Para rota que cria ou muta, fixture e medição são a MESMA chamada.
44. **Uma contagem em prosa dentro do PRÓPRIO documento que define o escopo da
    fase pode estar errada.**
45. **Uma lista de exclusões com motivo por CATEGORIA ainda pode deixar itens de
    fora sem categoria nenhuma.**
46. **Um rótulo novo para uma chamada que reaproveita rota JÁ contada infla o
    denominador — e o piso não acusa.**
47. **Um complemento correto faz uma decomposição errada parecer verificada.**
    Recalcule cada fatia a partir do inventário; não feche a subtração.
48. **Decorar a chave de identidade destrói a verificabilidade que a lista
    existia para ter** — e a decoração costuma ser a "correção" da anterior.
49. **Um portão de contagem escrito como PISO é cego por desenho**, e "o achado
    já foi corrigido à mão" não fecha a classe.

### Fase L (50 a 54)

50. 🆕 **Um portão que varre uma SEÇÃO precisa de fim, não só de começo — e a
    prosa que explica a lacuna mora logo depois da tabela que a prova.** O
    portão da L.6 fatiava o README do título `## Pendências de validação` até o
    **fim do arquivo** e procurava o nome do arquivo em qualquer lugar do texto.
    Visto reprovando depois de commitado, ele passou **verde** com a linha 4
    removida à mão — porque o parágrafo que eu mesmo escrevi logo abaixo da
    tabela, para **explicar** que a `dedupe.mjs` tinha ficado de fora, menciona
    `dedupe.mjs`. *Revelado por:* rodar a sabotagem, que era o único passo capaz
    de revelá-la. **É a armadilha 27 cometida dentro do próprio portão escrito
    para corrigir a lacuna que ela descreve — e o agravante é que a prosa
    poluidora não é acidental: ela é a documentação da correção, e vai sempre
    existir. Delimite a região varrida nos DOIS lados, e varra a estrutura (as
    linhas da tabela), não o texto.**

51. 🆕 **O motivo de uma exclusão é uma afirmação sobre o CÓDIGO, e se verifica
    lendo o código — não repetindo o motivo.** A lista de exclusões da varredura
    de mutação sobreviveu a três fases porque cada motivo era individualmente
    plausível. O de `entrada/` dizia que a rota precisa de "uma entrada pendente
    que `POST /api/entrada/texto` só cria quando o texto não casa com nada" —
    uma afirmação **falsificável em dez linhas de `entrada.mjs`**, e falsa:
    `lancarDireto` é opt-in e vem desligado, logo qualquer texto cria pendente.
    *Revelado por:* abrir `entrada.mjs` em vez de reler a lista. **Plausibilidade
    é o que faz um motivo errado durar; a defesa não é reler a lista com mais
    atenção, é ir ao código que o motivo descreve. Sete dos dezesseis caíram
    assim.**

52. 🆕 **Um denominador inflado faz uma varredura parecer completa enquanto ela
    não mede nada.** O prompt pedia a varredura de erro sobre "as 75 chamadas".
    Medido: **16 das 103** rotas alcançam `fs`. Varrer as 75 teria devolvido "75
    de 75, nenhuma vaza" — cobertura de aparência excelente, medindo o nada em
    59 delas, e **impossível de distinguir de uma varredura boa pelo número**.
    *Revelado por:* perguntar quantas rotas *podem* falhar do jeito que se está
    testando, antes de escolher quantas testar. **O denominador de uma varredura
    é o conjunto que pode exibir o defeito, nunca o universo. Um denominador
    grande demais é mais perigoso que um pequeno: ele infla a cobertura de graça
    e ninguém confere para baixo.**

53. 🆕 **Um marcador que é PAI de um valor já cravado reafirma o outro portão
    sem parecer que reafirma.** A varredura de infraestrutura ia procurar
    `os.tmpdir()` no corpo das respostas. Medido antes de escrever o portão: ele
    acende exatamente `/api/estado`, `/api/assistente` e
    `/api/importar/arquivos` em modo LOCAL — que são, uma a uma, as três rotas
    que `vazamento-caminho.test.mjs` **já crava**. Sob um diretório temporário,
    "contém `os.tmpdir()`" é uma forma **mais fraca** de "contém a raiz".
    *Revelado por:* olhar QUAIS rotas acenderam, e não quantas. **A armadilha 33
    na sua forma difícil: a segunda asserção não se parece com a primeira, usa
    outro termo, e mora noutro arquivo — o parentesco só aparece no conjunto de
    rotas que ela acende. Antes de aceitar um marcador novo, compare a lista que
    ele produz com a lista dos portões que já existem.**

54. 🆕 **Um marcador que é palavra comum casa com a PROSA da resposta, não com o
    dado.** A varredura de erro procurava os nomes das subpastas do volume
    (`backups`, `anexos`) como sinal de vazamento de estrutura — critério
    herdado do caso único da Fase F, onde ele era certo porque olhava **um corpo
    de erro**. Aplicado a todo corpo, acendeu `GET /api/retencao/exportar`, cujo
    JSON contém a frase *"Quantos backups recentes a rotação preserva"* — o
    **rótulo humano** de uma configuração. *Revelado por:* imprimir o corpo em
    vez de confiar no booleano. **Um critério correto num escopo não é correto no
    escopo maior: ao ampliar uma varredura, os marcadores herdados têm de ser
    reavaliados contra o novo universo de corpos, e um marcador que é substantivo
    comum precisa de contexto (aqui: só corpos de erro) para significar alguma
    coisa.**

---

## 6. O que este projeto NÃO tem, de propósito

Para que ninguém leia como lacuna:

- **nenhuma dependência NPM** — `{}` e `{}`, com quatro portões substituindo a
  garantia;
- **nenhum agendador dentro do processo** — a retenção depende de cron do host,
  e o alarme para isso é não-objetivo (`ADR-0056 §3`);
- **nenhuma quarta saída de rede** — três, e uma quarta exige ADR e dois portões
  atualizados juntos;
- **nenhum papel dentro de um assinante** — um usuário por banco
  (`ADR-0056 §2`);
- **nenhuma réplica** — um processo por volume (`ADR-0056 §1`);
- **nenhuma integração com a Pluggy**, e há portão de não-retorno
  (`ADR-0054`);
- **nenhuma tabela de auditoria da exclusão** — o relato no stderr é o registro,
  e é deliberado (`ADR-0048 §3`).
