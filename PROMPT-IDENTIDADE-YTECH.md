# Prompt — trazer a identidade yTech para o yFinnance

> Cole este documento inteiro como primeira mensagem numa sessão do Claude Code
> aberta em `C:\financas`.

---

## 0. O que eu quero

Quero que o **yFinnance** deixe de parecer um painel de produto competente e
passe a ser, sem ambiguidade, **o mesmo organismo** que a página institucional da
yTech.

A página yTech (`C:\yTech`) ficou exatamente como eu queria: a interação com o
mouse, os sons, a página que **se automonta** em vez de carregar, o substrato de
grafeno em WebGL, o acento do módulo que **sangra para a empresa**, o retículo que
se prende no que está sob ele, o texto que resolve a partir de ruído, as trilhas
ortogonais ligando as seções, o corte de canto a 45°, o rodapé com telemetria
verificável. Tudo. Quero **tudo isso** aqui.

E quero em **todos os módulos** — não só no painel e no login. Movimento,
lançamentos, contas, categorias, importação, assistente, auditoria, cartões e
faturas, parcelamentos, orçamentos, renda, assinaturas, projeção, os oito
relatórios, ajustes: **todas as telas, todos os formulários, todas as tabelas,
todos os modais, todos os estados vazios, todos os avisos**.

E quero que você seja **criativo**: acrescente o que fizer sentido para um app
financeiro que a página institucional não precisou ter. A lista da `§7` é piso,
não teto.

---

## 1. Antes de escrever qualquer linha: leia a fonte

A fonte da verdade é `C:\yTech`. **Leia estes arquivos** — eles carregam o
raciocínio, não só o resultado, e os comentários dizem *por que* cada decisão foi
tomada e qual defeito ela evita:

| Arquivo | O que aprender ali |
|---|---|
| `README.md` | as sete decisões não óbvias e a divisão de trabalho entre as 4 bibliotecas |
| `src/styles/tokens.css` | a paleta inteira, a tipografia, o ritmo, o `--bevel` |
| `src/styles/global.css` | as primitivas `.bevel`, `.hud-label`, `.sr-only`, o gate de boot |
| `src/three/substrate.ts` | a classe do substrato: ciclo de vida, adaptação de qualidade, parallax |
| `src/three/shaders.ts` | o GLSL — montagem, bolha sob o ponteiro, anéis de corrente |
| `src/three/lattice.ts` | a geração do favo hexagonal |
| `src/components/Substrate.tsx` | como o canvas é ligado a ponteiro, scroll e visibilidade |
| `src/components/BootSequence.tsx` | a automontagem, e as três coisas que a impedem de ser obstáculo |
| `src/components/Reticle.tsx` | o cursor-retículo com duas rigidezes de mola |
| `src/components/HudFrame.tsx` | cantoneiras, régua de escala, leitura de coordenada |
| `src/components/DecodeText.tsx` | o texto que resolve a partir de ruído |
| `src/components/TraceConnector.tsx` | as trilhas ortogonais entre seções |
| `src/components/YMark.tsx` | o Y molecular desenhado com `svg.createDrawable` |
| `src/components/ModuleCard.tsx` | o card como *die* de silício, e o padrão de acessibilidade do "card clicável" |
| `src/components/ProductPanel.tsx` | o diálogo com confinamento de foco e restauração |
| `src/lib/audio.ts` | a síntese de UI por WebAudio, sem um arquivo de áudio |
| `src/lib/accent.ts` + `src/lib/color.ts` | como o acento sangra e por que o hex tem um dono só |
| `src/styles/hud.css`, `modules.css`, `hero.css`, `sections.css` | como tudo isso vira CSS |

**Não copie por cima.** O yTech é React + TypeScript + Vite; este app é **ES
modules puros, sem build, sem framework**. Leia, entenda a regra, e a reimplante
no idioma daqui.

---

## 2. Onde este projeto já está pronto — e onde ele vai te trair

Medido em 13/08/2026 neste repositório:

**A favor, e é mais do que parece.** O padrão de biblioteca **já existe e já está
certo**:

- `src/web/vendor/` tem `motion.js`, `gsap.js` e `anime.js` como builds **UMD**
  servidos localmente, com `LICENCAS.md` ao lado, carregados por `<script defer>`
  no `index.html`;
- `src/web/anim.js` é a **única porta** para essas bibliotecas (ADR-0030). Nada
  no app toca `Motion`, `gsap` ou `anime` direto: tudo passa por `surgir`,
  `contar`, `crescer`, `preencher`, `destacar`, `abrirModal`, `entrarAviso`;
- ele **já degrada**: se um arquivo do `vendor/` faltar, o app funciona sem
  animação. E `prefers-reduced-motion` é verificado num lugar só, relido a cada
  chamada.

Ou seja: **adicionar o three.js é consistente com o que este projeto já decidiu.**
Baixe o build UMD, coloque em `src/web/vendor/three.js`, declare a licença (MIT)
no `LICENCAS.md`, adicione o `<script defer>`, e exponha o substrato **por
`anim.js`** — ou por um `substrato.js` irmão que siga a mesma disciplina. As
`dependencies` e `devDependencies` do `package.json` continuam **vazias**, e isso
é a arquitetura, não uma casualidade.

**⚠️ A armadilha nº 1 — `anim.js` NÃO pode virar a porta de tudo sem crescer.**
Ele hoje tem 191 linhas e cinco funções. O substrato tem ciclo de vida (criar,
redimensionar, pausar, destruir), estado contínuo e um laço de render — isso não
é "mais uma função de animação". Crie **`src/web/substrato.js`** ao lado, com a
mesma regra de ouro escrita no cabeçalho de `anim.js`: *nenhuma tela pode depender
de uma biblioteca para MOSTRAR o número*.

**⚠️ A armadilha nº 2 — este app é CLARO, e o yTech é escuro navy.** É a decisão
de maior alcance do trabalho, então ela está explícita aqui:

> **Decisão que eu quero:** o substrato navy do yTech vira o **tema padrão** do
> yFinnance — é a identidade da casa. O tema **claro continua existindo**, e é
> re-derivado: mesma geometria (bevel, ângulo reto, nó quadrado), mesma
> tipografia, mesma linguagem HUD, mesmo movimento — com a tinta invertida e o
> substrato desenhado em traço claro sobre papel, em intensidade baixa. Um app
> financeiro lido em sala clara **precisa** do claro; matá-lo seria perder
> usabilidade em nome de estética.
>
> O seletor `data-tema` (`auto`/`claro`/`escuro`) que já existe continua sendo o
> mecanismo. Muda o **default** e muda o que cada tema significa.

**⚠️ A armadilha nº 3 — as seis cores de marca (`data-cor`) foram conferidas
contra BRANCO.** O `estilo.css` diz isso na primeira tela: *"as seis foram
conferidas contra branco em contraste AA"*. Contra o navy `#06101d`, **essa
conferência não vale nada** — várias delas vão falhar. Ou você **re-mede as seis
contra o novo fundo** e ajusta cada uma, ou reduz o conjunto. Não presuma que
passa. E a cor padrão passa a ser o azul do próprio produto:
`--acc-yfinnance: #2e6bf2` / `--acc-yfinnance-hi: #7ba4ff`, que saiu da logo.

**⚠️ A armadilha nº 4 — cor de marca NUNCA diz "positivo" ou "negativo".** Isso
já é regra escrita aqui, e ela sobrevive intacta: positivo é verde, negativo é
vermelho, **sempre**, independente da marca e independente do tema. Não use
`--acc-yfinnance` para "entrada" só porque é azul e fica bonito.

**⚠️ A armadilha nº 5 — o app é local-first, e a estética não pode furar isso.**
O `index.html` declara `referrer: no-referrer` e `robots: noindex, nofollow`, e a
marca diz *"Seus dados, nesta máquina"*. O `estilo.css` registra a **restrição
2.1**: *nenhuma fonte de arquivo, nenhuma origem externa*. As três fontes do
yTech (Chakra Petch, Space Grotesk, JetBrains Mono) são todas **OFL** — hospede
os `.woff2` em `src/web/fontes/`, declare no `LICENCAS.md`, e sirva pelo próprio
servidor. **Zero `@import` de Google Fonts.** Isso não é preferência: é o
princípio do produto.

**⚠️ A armadilha nº 6 — `telas.js` tem 3.699 linhas e monta DOM por string/nó.**
Não existe componente reutilizável de verdade; existem ~60 funções que constroem
seções. Se você aplicar a identidade tela a tela, vai reescrever a mesma coisa 60
vezes e as telas vão divergir em silêncio. **Primeiro** extraia as primitivas em
`componentes.js` (`cartaoDie`, `rotuloHud`, `painelBevel`, `tabelaHud`,
`vazioNaoMontado`, `ledEstado`, `trilha`), **depois** converta. A ordem importa.

**⚠️ A armadilha nº 7 — o roteamento é por hash (`#/painel`) e a tela é
reconstruída inteira a cada navegação.** O substrato **não pode** ser recriado
junto: cada `WebGLRenderer` novo consome um contexto, o navegador limita quantos
ficam vivos, e ao estourar ele **para de renderizar sem lançar erro**. O canvas
nasce **uma vez**, no `app.js`, fora do container de conteúdo, e as telas só
empurram estado para dentro dele.

**⚠️ A armadilha nº 8 — os gráficos são desenhados à mão** (`graficoDeSaldo`,
`graficoDePreco`, `desenharRelatorio`, `tabelaDeProjecao`). Isso é **sorte**: eles
já são seus, então ganham a linguagem HUD de graça — eixo em `--line-soft`,
rótulo em `hud-label`, barra crescendo do eixo (nunca do centro), série no
acento, positivo/negativo nas cores de função. Nenhuma biblioteca de gráfico a
domar.

---

## 3. O sistema de design — o que é lei

### 3.1 Cor

Traga **`src/styles/tokens.css` inteiro** para o `estilo.css` e faça dele a fonte
única. E entenda o princípio antes de mexer:

> **A paleta não foi escolhida — foi extraída.** Todo navy, cyan e acento de
> produto saiu dos quatro masters de logo. As únicas cores inventadas são as três
> de **estado** (verde/âmbar/azul), porque estado é *função*, não marca.

Consequências que valem aqui:

- **O acento do yFinnance é `--acc-yfinnance: #2e6bf2` / `#7ba4ff`.** Este app é
  o azul da família. O `--accent` global **nasce azul**, não cyan.
- **Nenhum hex em JavaScript, nunca.** Os valores vivem só no CSS; o JS os **lê**
  com `getComputedStyle` antes de mandar para o WebGL (veja `lib/color.ts` do
  yTech). Isto **já é a regra deste projeto** — `app.js` comenta que a fonte de
  `data-cor` é a raiz e o CSS, e que duplicar o valor em dois lugares é defeito.
- **Contraste é portão, não gosto.** `--ink-faint: #5f7d9c` é para rótulo de 11px
  em caixa alta, **não** para corpo de texto, e **jamais** para um valor
  monetário. Num app de dinheiro, o número é o conteúdo.

### 3.2 Geometria

- **O corte de canto a 45° é a assinatura.** `--bevel: 14px` / `--bevel-sm: 8px`,
  aplicado pela classe `.bevel` (um `clip-path` de polígono). Ele **substitui**
  os `--raio: 14px` / `--raio-p: 9px` / `--raio-pp: 6px` atuais. **Toda**
  superfície o herda: cartão de saldo, modal, botão primário, chip de filtro,
  campo em foco, pílula de variação, aviso, célula destacada. Uma variável só,
  porque canto inconsistente lê-se como descuido, não como variedade.
- **Nada de curva onde a marca usa ângulo reto.** Conector, divisor, linha do
  tempo de fatura, indicador de progresso, seta de fluxo: **sempre ortogonais**,
  com vias quadradas. Nunca bézier.
- **O nó é um quadrado, não um círculo.** Marcador de lista, bullet, ponto de
  série no gráfico, LED de estado, handle: quadrado.

### 3.3 Tipografia

O princípio atual — *"duas vozes, e a mono é EXCLUSIVA de número, data e valor"* —
**está certo e sobrevive**. Ele só ganha uma terceira voz e fontes próprias:

- `--font-display` (**Chakra Petch**) — títulos, `letter-spacing: -0.02em`,
  `line-height: 1.02`, `text-wrap: balance`.
- `--font-body` (**Space Grotesk**) — corpo, `line-height: 1.6`, `text-wrap: pretty`.
- `--font-mono` (**JetBrains Mono**) — **todo número, data e valor**, como já é.
  E também a classe `.hud-label`: 11px, peso 500, `letter-spacing: 0.18em`, caixa
  alta. **É o tom de voz do site em texto pequeno**, e é onde vive metade da
  personalidade: rótulo de campo, cabeçalho de coluna, chave de metadado, nome de
  conta, código de categoria, período de competência, regime.
- Verifique que a JetBrains Mono tem **algarismos tabulares** ativos
  (`font-variant-numeric: tabular-nums`). Coluna de dinheiro que não alinha é
  regressão de leitura, não de estilo.

Hospede localmente (`§2`, armadilha nº 5).

### 3.4 Movimento

Os tokens `--ease-out: cubic-bezier(0.16, 1, 0.3, 1)`,
`--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)`, `--dur-fast: 160ms`,
`--dur: 320ms`, `--dur-slow: 620ms`. **Nenhuma transição fora destes valores.**

E a divisão de trabalho entre as bibliotecas é deliberada — nenhuma está ali para
constar. Respeite-a, senão o app fica com quatro sotaques:

| Biblioteca | Trabalho, e só ele |
|---|---|
| **three.js** *(a acrescentar)* | o substrato de grafeno: malha, montagem, deformação sob o ponteiro, anéis de corrente |
| **GSAP** | barras e gráficos crescendo do eixo, preenchimento, destaque — e agora também a montagem e o que é ligado à rolagem |
| **anime.js** | contagem de valores (é o que `contar` já faz) e traçado de SVG (`svg.createDrawable`) |
| **motion** | entrada de conteúdo, modal, aviso — e a física de mola do retículo |

**⚠️ E a regra de ouro deste app vence a estética, sempre**, exatamente como
`anim.js` já a escreve:

> **Nenhuma animação pode atrasar a leitura de um número.** O valor final é
> escrito no DOM **antes** de a animação começar, e o estado de repouso é sempre o
> estado correto. A rede de segurança do `contar` (temporizador + `visibilitychange`)
> existe porque um número **parcial** na tela é pior que nenhuma animação — e num
> app financeiro isso é defeito grave, não refinamento.

Toda peça nova herda essa disciplina. Sem exceção.

---

## 4. Os oito comportamentos-assinatura

São eles que fazem a página ser *sentida*. Reimplemente **os oito**, e cada um
com a mecânica exata — o detalhe é o efeito.

### 4.1 O substrato de grafeno (WebGL)

Malha hexagonal instanciada, com três materiais: **nós** (quadrados, aditivos),
**ligações** (`LineSegments`) e **motes** (partículas em suspensão à frente da
malha, que derivam sozinhas e **não** reagem ao ponteiro — se tudo reagisse, nada
pareceria material).

O que não pode ser perdido na porta:

- **Nós e ligações partilham os MESMOS atributos de buffer.** Se cada geometria
  tiver a sua cópia, um deslocamento aplicado a uma não aparece na outra e as
  ligações **descolam** dos nós. O mesmo vale no GLSL: uma função `latticePos`
  só, usada pelos dois vertex shaders.
- **A bolha sob o ponteiro é gaussiana**, não linear — queda linear produz um
  círculo de corte visível na borda.
- **O clique dispara um anel de corrente** que propaga pela malha (4 slots, o
  mais antigo é sobrescrito). É o que faz o clique ter consequência física.
- **A malha atenua onde há texto denso.** Medido no yTech: em intensidade cheia
  ela compete com o corpo de texto. Atenue por `uOpacity` no shader, **não** por
  vinheta — vinheta escurece as *bordas* e o texto vive no centro. **Neste app a
  regra é mais dura:** sobre tabela de lançamentos e sobre qualquer valor
  monetário, a malha cai para intensidade mínima. O número nunca disputa.
- **Adaptação de qualidade**: média móvel de frametime; acima de ~35 ms de média
  o DPR cai para 1. Custa menos perder nitidez que travar.
- **Aba escondida não renderiza** (`visibilitychange`), e o `dt` do laço tem teto
  de 50 ms — senão uma aba que volta do background teleporta todos os pulsos.
- **O tamanho vem do ELEMENTO, nunca de `window.innerWidth`.** Medido no yTech:
  1280 contra 1265 — a barra de rolagem clássica esticava a malha ~1,2% na
  horizontal, e hexágono esticado deixa de ser hexágono. Use `ResizeObserver` no
  host, com debounce.
- **Carregamento tardio.** O `three.js` é o maior arquivo do `vendor/`; carregue-o
  com `defer` (como os outros) e faça o substrato nascer **depois** da primeira
  tela pintar. O app tem de ser útil antes de ser bonito.

**Neste app, o substrato ganha um trabalho novo:** ele responde à **saúde
financeira do mês corrente**. Saldo confortável e orçamentos dentro do teto →
malha estável, respirando devagar. Orçamento estourando → mais motes, corrente
mais frequente. Fatura vencendo ou conta a descoberto → pulso na cor de função
(vermelho), local, uma vez, sem alarme. **Nunca** deixe o substrato ser o único
lugar onde uma informação financeira aparece — ele reforça, jamais informa
sozinho.

### 4.2 A automontagem (boot)

> A página não "carrega", ela **se automonta** — que é literalmente o que
> nanotecnologia faz.

Os nós entram espalhados e assentam na rede hexagonal; o conteúdo só aparece
quando a rede está estável (`uAssembly` 0→1 em ~2,5 s, com cada nó chegando num
instante próprio — sem isso a malha inteira translada como bloco, e lê-se como
câmera se movendo). Enquanto isso, uma lista de linhas técnicas e uma barra.

As **quatro** coisas que a impedem de ser obstáculo:

1. quem pediu menos movimento **nunca a vê**;
2. qualquer clique, tecla ou rolagem **acelera 8×** em vez de cortar seco —
   cortar perde a informação de que havia algo acontecendo;
3. na segunda visita da sessão ela dura **um terço** (`sessionStorage`);
4. o conteúdo **já está no DOM** por baixo, com `visibility: hidden` (não
   `display: none`, senão a medição de layout nasce errada e a animação dá um
   salto de um quadro).

**Neste app, a montagem tem conteúdo real, e ela já quase existe.** O `app.js` já
abre o banco, roda migrações e monta o menu. Em vez de linhas decorativas, as
linhas do boot são **essas etapas de verdade**: abrir base local, aplicar
migrações pendentes, conferir invariantes (`src/dominio/invariantes.mjs`),
reconciliar saldos, carregar período. A automontagem **é** a tela de
carregamento — e ela diz a verdade.

⚠️ **E ela tem um teto rígido:** se as etapas terminarem antes do tempo da
animação, a animação **acelera para acompanhar**, não o contrário. Ninguém espera
2,5 s de enfeite para ver o próprio saldo.

### 4.3 O retículo (cursor próprio)

Um retículo quadrado — a mesma forma dos terminais do logo — que **se prende
(`latch`) ao elemento sob ele**, assumindo o tamanho dele + 14px e mostrando um
rótulo.

- **Duas rigidezes de mola**: posição persegue rápido (`stiffness: 1500`,
  `damping: 62`) para não parecer atrasada; tamanho acomoda devagar
  (`stiffness: 420`, `damping: 34`) para o latch ter peso.
- **Enquanto preso, a posição vem do ELEMENTO**, não do ponteiro. É isso que faz
  grudar em vez de flutuar por cima. E reamarre por `requestAnimationFrame`: o
  elemento preso se move (hover levanta o cartão, scroll desloca).
- **Não substitui o cursor** quando `(hover: hover) and (pointer: fine)` é falso
  ou quando há `prefers-reduced-motion`. Num tablet ele seria invisível e sem
  função — isso é defeito de acessibilidade, não elegância.
- Alvo declarado por `data-cursor` e `data-cursor-label`.

**Neste app o rótulo carrega dado**, e é aqui que ele fica melhor que no yTech:
sobre uma linha de lançamento, o rótulo mostra a **contraparte** e a categoria;
sobre uma barra do gráfico, o **valor exato** daquele mês; sobre uma fatia de
categoria, o **percentual**. O retículo vira *tooltip com física* — e substitui
o tooltip comum, não convive com ele.

⚠️ **Cuidado com campo de texto.** Sobre `input`/`textarea` o cursor **volta a
ser o nativo** (`cursor: text`). Um retículo sobre um campo de valor esconde o
caret e quebra digitação — e digitar valor é a ação mais frequente deste app.

### 4.4 O acento que sangra

Ao apontar um card de módulo, `--accent` global passa a apontar para o acento
daquele produto **e o WebGL recebe o mesmo RGB**. A relação mãe/filho é
*sentida*, não afirmada.

Escreva `--accent` como `var(--acc-x)`, nunca como hex: assim o hex continua com
um dono único e a indireção fica visível no inspetor.

**Neste app, isto é o mecanismo mais reaproveitável que existe.** Aplique-o a
tudo que tem identidade própria:

- apontar uma **conta** (corrente, poupança, cartão) tinge o substrato com a cor
  daquela conta;
- apontar uma **categoria** puxa a cor dela — e todas as ocorrências daquela
  categoria acendem na tela inteira, no gráfico junto;
- apontar um **cartão** acende as parcelas e a fatura ligadas a ele;
- trocar de **tela** interpola o acento em vez de cortar.

⚠️ **Mas o acento nunca sobrescreve verde/vermelho.** Se uma categoria tem cor
azul e o valor dela é negativo, o **valor** continua vermelho. Cor de identidade e
cor de função vivem em camadas diferentes, e confundi-las num app de dinheiro é o
defeito mais caro possível.

### 4.5 O texto que resolve a partir de ruído

`DecodeText`: o texto se resolve caractere a caractere de uma sopa de glifos
técnicos (`01234567890ABCDEF<>/\|+·—ΞΔΣΩ#%`) — a leitura de um sensor achando
sinal. A frente de resolução avança 1,18× mais rápido que o tempo, para o fim não
ter cauda de um único caractere tremendo.

**Acessibilidade, e é obrigatório:** o texto embaralhado é `aria-hidden`, e o
texto real vai junto num `.sr-only`. Sem isso o leitor de tela anuncia a sopa de
glifos, que é pior que não ter efeito nenhum.

⚠️ **E aqui vem a restrição mais importante deste app inteiro:**

> **NUNCA aplique `DecodeText` a um valor monetário, a uma data, a um saldo ou a
> qualquer número.** Um número que se embaralha antes de assentar é um número em
> que ninguém confia, e por um instante ele mostra **um valor que não existe** —
> exatamente o defeito que a rede de segurança do `contar` foi escrita para
> impedir. Para número, a ferramenta é `contar`, que **interpola em centavos
> inteiros** e escreve o valor final antes de animar.

Use `DecodeText` em: título de tela, nome de relatório, nome de conta ou
categoria ao abrir a ficha, rótulo de período, cabeçalho do assistente. Texto,
nunca cifra.

### 4.6 As trilhas ortogonais

`TraceConnector`: uma trilha em ângulo reto com vias quadradas ligando uma seção
à seguinte, **desenhada conforme a rolagem** (`scrub`, não animação por gatilho —
`scrub` amarra o traço à rolagem, e lê-se como condução, não como enfeite).
`pathLength="1"` deixa o dash independente do comprimento real do caminho.

**Neste app as trilhas viram a estrutura do dinheiro**, e é o uso mais natural de
todos:

- **fluxo de caixa** como circuito: entrada → conta → categoria → saída, com a
  corrente correndo no sentido real do movimento;
- **parcelamento**: a trilha liga a compra às N parcelas, e as vias já pagas estão
  acesas;
- **fatura**: liga os lançamentos ao fechamento e ao pagamento;
- **reconciliação**: liga o lançamento importado ao lançamento existente, e a
  trilha se **completa** quando o par é confirmado;
- **importação**: as quatro etapas do assistente ligadas por trilha, com a via de
  cada etapa acendendo ao ser vencida.

### 4.7 O som

Síntese por WebAudio, **zero arquivo de áudio** — o que também respeita a
restrição de origem externa deste projeto.

Seis vozes — `hover`, `click`, `latch`, `open`, `close`, `boot` — cada uma um
oscilador com envelope e filtro passa-baixa.

- **Desligado por default**, e isso não é timidez: som que toca sem ser pedido é
  defeito, e o navegador bloqueia o `AudioContext` antes do primeiro gesto de
  qualquer forma. O contexto só nasce quando o usuário liga o interruptor — que
  já é o gesto. O interruptor vai em **Ajustes**, ao lado de tema e cor.
- **Ataque de 4 ms**: instantâneo ao ouvido, sem o estalo do degrau em zero.
- **Piso de intervalo** entre sons (30–45 ms), senão varrer uma tabela metralha.
- **`disconnect` no `onended`**, senão cada som deixa um nó vivo no grafo.
- Volume de **instrumento**, não de notificação (`master.gain = 0.055`).
- O clique que **liga** o som precisa soar; o que desliga, não.

**Neste app, acrescente vozes com significado**, e mantenha o mesmo vocabulário
tímbrico: `lancar` (transação gravada), `conciliar` (par confirmado na
importação — um encaixe, o som mais satisfatório do conjunto), `estourar`
(orçamento passou do teto — o único timbre dissonante do app), `quitar` (fatura
paga, parcelamento encerrado), `importar` (lote concluído). Som que carrega
informação vale a pena; som que só confirma clique, não.

### 4.8 O enquadramento de instrumento (HUD)

Cantoneiras nos quatro cantos, régua de escala com marcadores, leitura de
coordenada do ponteiro, pontos de seção, leitura inferior. **A viewport é o palco
de um microscópio, não uma página** — é este componente que sustenta a leitura.

Duas regras que o yTech aprendeu apanhando:

- **Escreva a leitura DIRETO no DOM**, nunca por estado/re-render. Passar
  coordenada por re-render redesenha a árvore a cada `pointermove` — 60+ vezes
  por segundo para atualizar dois números. O custo aparece como travada no
  scroll, longe da causa.
- **O curso do marcador é medido do DOM, em pixels.** `translateY(100%)` resolve
  contra o *próprio* elemento: 100% de um marcador de 2px são 2px. No yTech o
  indicador de profundidade ficou parado no topo por isso, no site publicado.
- **Todo número técnico exibido tem de ser verdadeiro.** A cota `1,42 Å` do
  `YMark` é o comprimento real da ligação C–C no grafeno. **Não invente métrica
  de vaidade** — e num app financeiro isso é ainda mais grave: um número
  decorativo ao lado de um número real contamina os dois.

**Neste app, o HUD substitui a `barra-estado` atual e mostra o que importa:**
regime (caixa/competência), competência corrente, saldo consolidado, pendências
de conciliação, última importação, último backup. A `topo` (buscar / pendências /
tema) vira a barra de instrumento, com as cantoneiras. E o rodapé leva telemetria
**verificável**: versão do schema, número da última migração aplicada, contagem de
lançamentos, data do último backup — tudo lido do banco, nada estimado.

---

## 5. Onde aplicar — TODAS as telas

Enumere as telas antes de começar (elas mudam):

```bash
grep -nE "^(export )?(async )?function " src/web/telas.js
```

Medido em 13/08/2026: `telas.js` tem **3.699 linhas** e ~60 funções de montagem,
`componentes.js` tem **1.097**, `estilo.css` tem **1.171**. Nenhuma tela pode
ficar de fora, e nenhuma pode ficar "meio convertida" — uma tela no idioma antigo
ao lado de uma no idioma novo é pior que nenhuma das duas.

**Faça a `§2` armadilha nº 6 primeiro**: extraia as primitivas, depois converta.

| Tela | O que a identidade acrescenta, especificamente |
|---|---|
| **Painel / vista** | cartões como *die* de silício (pinos DIP, LED de estado, marcação a laser com o código real). Saldo grande em mono, `contar` do zero. Pílula de variação com nó quadrado. Alertas de recorrência como pulsos, não como caixas amarelas |
| **Movimento / lançamentos** | **a tela mais usada, e a mais delicada.** Tabela HUD: cabeçalho mono caixa alta, zebra por `--realce`, valor à direita em mono tabular. Linha em hover acende a ligação no substrato e o retículo mostra contraparte + categoria. **Malha em intensidade mínima aqui** |
| **Formulário de transação** | rótulo `hud-label`, campo com bevel, foco acendendo o acento **e** o nó atrás dele. Campo de valor mantém cursor nativo (`§4.3`) |
| **Contas** | cada conta com acento próprio que sangra (`§4.4`). Saldo em `contar`. Tipo de conta como marcação técnica |
| **Categorias** | ficha com cor própria; ao apontar, todas as ocorrências acendem no app inteiro |
| **Importação / assistente** | **a tela-assinatura.** As etapas ligadas por trilha ortogonal (`§4.6`); a prévia como malha **não montada** que assenta conforme as linhas são validadas; a reconciliação como duas trilhas que se encontram e fecham, com a voz `conciliar` |
| **Auditoria** | **é aqui que a estética é literal**: log técnico em mono, `DecodeText` na entrada de cada linha nova, timestamp em `hud-label`, leitura de coordenada. A tela que já era um instrumento passa a parecer um |
| **Cartões / faturas** | linha do tempo em trilha ortogonal, vias marcando fechamento e vencimento; a fatura aberta pulsando devagar; `quitar` ao pagar |
| **Parcelamentos** | trilha da compra às N parcelas, vias pagas acesas |
| **Relatórios (8)** | eixo em `--line-soft`, rótulo em `hud-label`, barra crescendo **do eixo**, série no acento, positivo/negativo nas cores de função. Exportação em caminho próprio, sem substrato |
| **Orçamentos** | barra de preenchimento com bevel; ao passar do teto, a barra **não fica vermelha e pronto** — ela satura, a via estoura e toca `estourar`, uma vez |
| **Renda / assinaturas** | custo mensalizado em mono contando; gráfico de preço na linguagem HUD; assinatura inativa com LED apagado |
| **Projeção** | a tabela de projeção como malha **em formação**: o passado montado, o futuro ainda espalhado. É a metáfora mais direta que este app tem |
| **Ajustes** | tema (com o novo default), cor de marca (re-medida, `§2` nº 3), **som**, **movimento**, e a lista de bibliotecas disponíveis que `anim.js` já expõe — agora com o `three` junto |

**E os elementos transversais:**

- **modal** — bevel, entrada por mola do `motion` (sem quicar: diálogo não quica,
  e isso já está escrito em `anim.js`), `Escape`, confinamento de foco,
  restauração do foco anterior, trava de scroll;
- **aviso / toast** — já entra por mola pela direita; ganha bevel, LED de estado
  e mono;
- **estados vazios** — não um desenho fofo: uma malha **não montada**, com a
  linha técnica dizendo o que falta e o caminho para resolver;
- **estados de carregamento** — **não use spinner**. Use a montagem parcial;
- **erro** — a malha **desmontando**, com a linha técnica e o caminho de volta;
- **`::selection`** — `background: var(--accent); color: var(--sub-950)`.

---

## 6. Regras não negociáveis

1. **Nenhuma animação atrasa a leitura de um número, e o repouso é sempre o
   estado correto.** Esta é a regra da casa, e ela vence a estética. Valor final
   escrito antes de animar; rede de segurança por temporizador e
   `visibilitychange`; interpolação em **centavos inteiros**, nunca em reais
   fracionários — nenhum quadro pode mostrar um valor que não existe em dinheiro.
2. **Cor de marca nunca diz positivo ou negativo.** Verde e vermelho, sempre.
3. **Degradação é caminho de primeira classe, não fallback.** Sem WebGL, sem o
   `vendor/`, com JS parcial ou com `prefers-reduced-motion`, **o app fica
   inteiro**. Nenhum dado vive só no canvas. Movimento reduzido mostra tudo
   **montado**, não meio-animado. `anim.js` já garante isso — não fure.
4. **Zero origem externa.** Nenhuma fonte remota, nenhum CDN, nenhuma telemetria,
   nenhuma imagem de fora. É o produto, não uma preferência.
5. **Zero dependência npm.** `dependencies` e `devDependencies` continuam vazias;
   o `three.js` entra vendorizado, com licença declarada, como os outros três.
6. **Uma fonte por cor.** Os hex vivem só no CSS. O JS lê com `getComputedStyle`.
7. **Acessibilidade não cede à estética.** Foco visível sempre. Contraste AA
   sempre — **medido**, não estimado, e re-medido contra o novo fundo. `aria-live`
   no que muda sozinho. O padrão do "card clicável" do `ModuleCard.tsx` é lei:
   **um alvo por ação, sem aninhar**.
8. **Toda preferência persiste** e o `prefers-reduced-motion` do sistema **vence
   por padrão**, com override explícito do usuário por cima.
9. **Os testes continuam passando.** `npm test` roda o `node --test` nativo; a
   camada visual não pode quebrar o domínio. E se você mexer em `formato.js` ou
   `agregar.js`, há teste ali.

---

## 7. Seja criativo — o que eu quero que você invente

A lista acima é o **piso**. Acrescente o que fizer sentido para um app financeiro
local-first, desde que fale o mesmo idioma. Algumas direções, e vá além delas:

- **o fluxo de caixa como circuito navegável** — clicar num nó filtra o app
  inteiro por ele;
- **o substrato lendo o mês**: densidade da malha proporcional ao volume de
  lançamentos, temperatura ao resultado — sem sair da paleta, sem inventar cor,
  e **nunca** como única fonte da informação;
- **`⌘K` como instrumento**: busca com `DecodeText` nos resultados, e lançamento
  rápido por linguagem natural (o app já tem `interpretar.mjs` e
  `categorizar.mjs` — a superfície é que falta);
- **o assistente do Telegram** ganhando a mesma voz nas mensagens que envia;
- **modo foco / mês fechado**: a tela em intensidade alta, sem HUD, só o número;
- **um "diff" de reconciliação** — o que mudou entre o extrato e o livro, com nós
  que acendem e ligações que se rompem;
- **impressão / exportação** com a linguagem traduzida para tinta: bevel vira
  corte real, HUD vira cabeçalho técnico, substrato **sai** (não desperdice toner
  e não prejudique leitura);
- **a experiência mobile** repensada, não espremida — sem retículo, substrato mais
  leve, toque produzindo pulso no ponto tocado, e a lateral como painel que
  desliza;
- **PWA offline-first** com splash que **é** a automontagem — coerente com
  *"Seus dados, nesta máquina"*;
- **micro-estados que ninguém pede e todo mundo nota**: o LED piscando enquanto
  grava, a marcação a laser do cartão carregando o ID real do registro, o rodapé
  mostrando o número da última migração aplicada.

Se você tiver uma ideia melhor que qualquer uma destas: **faça a sua**. O
critério é um só — *isto faz o app parecer o mesmo organismo que a yTech, e
serve a quem precisa saber quanto tem?*

---

## 8. Como eu vou saber que ficou pronto

- [ ] `npm test` verde. `npm run iniciar` sobe e o app funciona.
- [ ] `dependencies` e `devDependencies` **ainda vazias**. `three.js` em
      `vendor/`, licença em `LICENCAS.md`.
- [ ] **Todas** as telas convertidas. Nenhuma no idioma antigo.
- [ ] As primitivas foram extraídas **antes** da conversão (`§2` nº 6) — não há
      bevel escrito à mão em 60 lugares.
- [ ] O substrato é **único**, nasce uma vez, sobrevive à navegação por hash, e
      não vaza contexto WebGL (navegue por 30 telas e confira o console).
- [ ] Com `prefers-reduced-motion: reduce`: **tudo montado, nada animando, nada
      faltando**.
- [ ] Removendo `vendor/three.js` do disco: o app fica **inteiro**, só sem malha.
      Removendo o `vendor/` todo: idem, sem animação. **Teste isso de verdade.**
- [ ] **Nenhum valor monetário passou por `DecodeText`.** `grep` para confirmar.
- [ ] Nenhum quadro de `contar` mostra valor fracionário inválido; a rede de
      segurança continua no lugar (esconda a aba no meio de uma contagem e
      confira o número).
- [ ] As seis cores de `data-cor` **re-medidas** contra o navy, com o resultado
      registrado. Contraste AA em todo valor monetário, nos dois temas.
- [ ] Tema claro **funciona e é bonito**, não é um resto.
- [ ] Navegação inteira por teclado, com foco sempre visível.
- [ ] Leitor de tela: nenhum `DecodeText` anunciando sopa de glifos, nenhum
      canvas anunciado, todo diálogo com `role`/`aria-modal`/`aria-labelledby`.
- [ ] Digitar um valor num campo funciona com o retículo ligado (`§4.3`).
- [ ] Som desligado por default; ligando, as vozes soam e nenhuma metralha.
- [ ] 60 fps no painel e na tela de movimento, medido.
- [ ] Um `ADR` registrando: a vendorização do three, a mudança de tema padrão, a
      re-medição das seis cores, e qualquer ponto em que você divergiu deste
      documento.

**Trabalhe em commits pequenos**, um por camada (tokens → fontes → primitivas →
substrato → HUD → retículo → som → tela a tela). Não abra um PR de 4.000 linhas.

E se algo aqui estiver errado — se uma premissa minha não bater com o que você
medir no código —, **me diga e corrija no mesmo passo**. Este documento é vivo.
