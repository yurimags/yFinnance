# Projeto 2: nova identidade e nova experiência (desenho)

**Data:** 17/11/2026
**Estado:** aprovado pelo dono em 17/11/2026
**Mockups aprovados na conversa:** `.superpowers/brainstorm/1397-1794885464/content/`
(`b-com-letra-da-a.html`, opção B1, e `estrutura.html`). A pasta é local e não é
versionada; o que foi decidido neles está transcrito aqui.

## 1. Intenção

O yFinnance vai ser vendido para pessoa física comum, que chega por anúncio no
Instagram ou no TikTok, quase sempre pelo celular, e que hoje se vira com
planilha mas se perde nela. O que ela compra é **clareza**: bater o olho e
entender o dia, a semana, o mês e o ano.

O app de hoje não entrega isso. O tema é escuro e "futurístico" (cantoneiras de
HUD, ciano, fonte técnica), a navegação tem sete itens e as telas foram pensadas
para mesa. O dono não gosta dele e pediu uma identidade **amigável, sem cara de
IA**, para celular **e** para computador, sem abandonar a versão de mesa.

## 2. Objetivos, não-objetivos e o que seria um fracasso

**Objetivos**

1. Identidade nova aplicada em todas as telas do assinante, em claro e em escuro.
2. Navegação em quatro áreas: Resumo, Lançamentos, Planos e Mais.
3. Celular em primeiro lugar, e computador com o mesmo conteúdo em duas colunas.
4. A tela de Resumo responde "como estou?" com troca entre dia, semana, mês e ano.
5. Lançar um gasto pelo app em até três toques depois do **+**.
6. Primeiro acesso que mostra valor no primeiro minuto.
7. Pendências que a auditoria deixou para a tela: a chave de idempotência no
   lançamento manual (N-5) e o botão de desativar operador no painel (N-7).

**Não-objetivos (ficam para outros projetos)**

- Página de venda, tela de pagamento e teste grátis de 7 dias (projeto 4).
- Canal WhatsApp de verdade (projeto 3). Aqui só existe o **lugar** dele na
  interface: o cartão de convite e a área "Conectar o WhatsApp" em Mais,
  mostrando o estado do assistente que já existe (Telegram).
- Aplicativo instalável, `manifest` e loja (projeto 5).
- Redesenho da estrutura do painel do operador: ele só recebe a identidade nova.
- Mudança de regra de negócio, de rota existente ou de schema.

**Seria um fracasso mesmo funcionando**

- Parecer gerado por IA: degradê roxo, vidro fosco, brilho, emoji como ícone,
  cartões todos iguais com sombra difusa.
- Uma primeira tela com mais de uma ideia principal.
- Tabela de mesa espremida no celular, com rolagem horizontal.
- Quebrar qualquer uma das regras do projeto (seção 3) para ganhar tempo.

## 3. Restrições

- **Sem etapa de build e sem framework.** O front continua sendo HTML, CSS e
  módulos JS servidos como estão, construídos com `el()` de
  `src/web/componentes.js`.
- **Uma dependência (`pg`) e quatro saídas de rede.** Nenhuma biblioteca nova de
  front, nem por CDN.
- **CSP de `vercel.json`:** `default-src 'self'`, `style-src 'self'`,
  `script-src 'self'`, `font-src 'self'`, `img-src 'self' data:`. Logo: fontes
  hospedadas pelo próprio app, nenhum `<style>` ou atributo `style` em HTML
  (estilo dinâmico só por classe ou por CSSOM), nenhum script inline.
- **Os portões de `tests/local.test.mjs`** continuam valendo para `src/web/`
  (nenhuma URL externa, só `app.js` e `admin.js` chamam `fetch`, vendor sem
  primitiva de rede), assim como `tests/anim.test.mjs` e `tests/agregar.test.mjs`
  enquanto os módulos que eles medem existirem.
- **Regra de negócio, rotas existentes e schema não mudam.** O campo
  `chave_idempotencia` de `POST /api/transacoes` já existe (AUD-007). O servidor
  recebe só três acréscimos, todos de leitura ou de entrega de arquivo, cada um
  com teste (decisão de quem escreveu este desenho, depois da leitura
  independente de 17/11/2026):
  1. `GET /api/categorias/sugerir?descricao=`: expõe o `categorizar()` que hoje
     só o assistente usa (`src/dominio/categorizar.mjs:216`). Sem efeito
     colateral. Sem ela, quem acabou de chegar não recebe sugestão nenhuma, e
     o objetivo dos três toques não fecha.
  2. A listagem de `GET /api/transacoes` passa a trazer `canal_entrada`
     (`telegram`, `whatsapp` ou nulo), por junção com
     `entrada_mensagens.transacao_id`. Sem mudança de schema: lançamento do
     assistente entra com `origem = 'manual'`, e sem isso a tela não sabe de
     onde ele veio.
  3. O mapa de estáticos de `src/http/rotas.mjs:50-62` acompanha os arquivos de
     `src/web/` que entram e saem (o portão de `tests/local.test.mjs:970` exige).
- **Acessibilidade:** contraste AA medido por teste nos pares de cor usados em
  texto, foco visível, alvos de toque de 44 px, `prefers-reduced-motion`
  respeitado, navegação inteira por teclado no computador.
- **Verificação de tela:** no modo hospedado não há login pelo navegador em
  `http://localhost` (a camada anti-CSRF só aceita `Origin` HTTPS, O-5 do
  andamento da auditoria). Isso não muda. Ver a seção 9.
- Commits sem atribuição ao Claude; `docs/ANDAMENTO-FASE-T.md` não é tocado.

## 4. Abordagens

| Abordagem | O que é | Troca | Decisão |
|---|---|---|---|
| Trocar a pintura | Manter as telas e trocar cores, letra e cantos | Rápida, mas as telas atuais são de mesa e de sete itens; a organização nova não cabe | Descartada |
| **Reconstruir as telas sobre a mesma base** | Camada nova de estilo e de componentes, telas refeitas uma a uma; API intocada | Mais trabalho que a pintura; cada etapa já é utilizável e os testes do servidor continuam valendo | **Escolhida pelo dono em 17/11/2026** |
| Reescrever com framework | Front novo com React ou similar | Quebra "sem build" e "uma dependência", e descarta código que funciona | Descartada |

## 5. Identidade

Escolha do dono: **as cores e os cartões da direção "Vivo" com a letra da
direção "Caderno"** (opção B1).

### 5.1 Cores

| Nome | Claro | Papel |
|---|---|---|
| `noite` | `#14213d` | Texto, contornos, lateral do computador, cartão principal |
| `tomate` | `#ff5a3c` | Ação principal (o **+**, botão primário), período selecionado, destaque |
| `sol` | `#ffd23f` | Notícia boa e selos ("sobram R$ 652,70") |
| `verde` | `#1f8a5b` | Entrada de dinheiro e confirmação |
| `papel` | `#fffdf7` | Fundo da tela |
| `areia` | `#f1ede2` | Superfície secundária, trilho de barra, separador |
| `branco` | `#ffffff` | Cartões |

Regras:

- **Gasto não é vermelho.** Saída aparece em `noite`; `tomate` é cor de marca e
  de ação, não de alarme. Alerta de verdade (orçamento estourado, fatura
  vencida) usa `tomate` com ícone e texto, nunca só a cor.
- Texto pequeno em cima de `tomate` é `noite` ou branco em peso 600 ou mais, e o
  par é medido. Se o branco sobre `#ff5a3c` não passar AA no tamanho usado, o
  builder escurece o tomate **de texto e de botão** até passar e registra o
  valor aqui; o tomate decorativo (barras, selos) fica como está.
- **Escuro:** `noite` vira o fundo (`#0f1830` na tela, `#14213d` nos cartões),
  `papel` vira a cor do texto, `tomate` e `sol` se mantêm, e os contornos passam
  a ser `papel` com 24% de opacidade. Padrão **claro**; o escuro é escolha em
  Mais, com a opção "seguir o sistema".

**Medição na parte 1:** `--tomate-texto` permanece `#ff5a3c`; o botão usa
texto `#14213d`, com contraste AA medido em `tests/identidade.test.mjs`.

### 5.2 Letra

| Uso | Família | Onde |
|---|---|---|
| Destaque | **Fraunces** 600 e 700 | Número principal, títulos de tela e de cartão, valores em listas curtas |
| Texto | **Source Sans 3** 400, 600 e 700 | Todo o resto: rótulos, botões, listas longas, tabelas, formulários |

- A serifa **não** entra em tabela densa nem em valor abaixo de 15 px. Em lista
  longa de lançamentos e em relatório, o valor é Source Sans 3 com algarismos
  tabulares.
- As duas famílias são OFL, hospedadas em `src/web/fontes/` e geradas por
  `infra/baixar-fontes.mjs` (que hoje baixa as três famílias do tema antigo).
  Chakra Petch, Space Grotesk e JetBrains Mono saem, com os arquivos e as
  entradas em `src/web/vendor/LICENCAS.md` atualizados.

### 5.3 Forma

- Cartão: fundo branco, contorno de 2 px em `noite`, canto de 16 px, sombra
  **seca** de 3 px deslocada para baixo e à direita, sem desfoque.
- Cartão principal (o número do período): fundo `noite`, texto branco.
- Botão primário: `tomate`, contorno `noite`, mesmo desenho do cartão.
- Seleção em grupo (período, abas): pílulas; a ativa é `tomate`.
- Ícones: traço simples, desenhados em SVG no próprio código (como `icone()`
  hoje). Nenhum emoji como ícone. A marca é o "y" branco num quadrado `tomate`
  de canto arredondado; `marcaY()` continua sendo a fonte única.
- Movimento: só transições de CSS curtas (150 a 200 ms) em troca de período,
  abertura da folha do **+** e avisos. Nada de 3D, partícula ou som.

### 5.4 Voz

Segunda pessoa, frases curtas, sem jargão de contabilidade. "Você gastou este
mês", "Para onde foi", "Sobram R$ 652,70 do que você planejou". Erro diz o que
aconteceu e o que fazer. Nenhum texto de interface usa travessão.

## 6. Organização

### 6.1 As quatro áreas

| Área | Rota | Responde | Junta de hoje |
|---|---|---|---|
| Resumo | `#/resumo` | "Como estou?" | `painel` e `relatorios` |
| Lançamentos | `#/lancamentos` | "O que entrou e saiu?" | `transacoes` (lançamentos, faturas, importar) e as pendências do assistente |
| Planos | `#/planos` | "O que eu combinei comigo?" | `orcamentos` e `assinaturas` |
| Mais | `#/mais` | "Onde eu configuro?" | `categorias`, `ajustes`, contas |

As rotas antigas (`#/painel`, `#/relatorios`, `#/transacoes`, `#/orcamentos`,
`#/assinaturas`, `#/categorias`, `#/ajustes`) redirecionam para a área nova
correspondente, para não quebrar favorito de quem já usa.

### 6.2 Casca

```
CELULAR                                COMPUTADOR (a partir de 900 px)
┌──────────────────────────┐           ┌────────┬───────────────────────────┐
│ Oi, Marina!    novembro  │           │ marca  │ Oi, Marina!   Dia Sem Mês │
│                          │           │        │ < novembro de 2026 >   Ano│
│  (conteúdo, 1 coluna)    │           │ Resumo ├─────────────┬─────────────┤
│                          │           │ Lançam.│ cartão      │ gasto por   │
│                          │           │ Planos │ principal   │ dia         │
│                          │           │ Mais   ├─────────────┼─────────────┤
├──────────────────────────┤           │        │ para onde   │ últimos     │
│ Resumo Lanç. (+) Plan Mais│          │ [+ Novo│ foi         │ lançamentos │
└──────────────────────────┘           │ WhatsApp]                          │
                                       └────────┴───────────────────────────┘
```

- Celular: barra inferior fixa com as quatro áreas e o **+** no centro.
- Computador: lateral `noite` com a marca, as quatro áreas, o botão
  "+ Novo lançamento" e o cartão do WhatsApp; o conteúdo em duas colunas.
- A busca de lançamento sai da barra superior fixa e passa a morar no topo de
  Lançamentos. O atalho `/` continua levando a ela, e `N` continua abrindo o
  novo lançamento.

## 7. As telas

### 7.1 Resumo

Na ordem, de cima para baixo no celular:

1. Saudação e o nome do período, com setas para o anterior e o próximo.
2. Seletor **Dia · Semana · Mês · Ano**. Abre em Mês. A escolha fica guardada
   no aparelho.
3. Cartão principal: "Você gastou [neste período]", o valor grande, e um selo.
   O selo segue esta regra: em **Mês**, com orçamento cadastrado, "Sobram R$ X
   do planejado" (ou "Passou R$ X do planejado", em `tomate`), usando o
   `total_restante_centavos` que `GET /api/orcamentos?mes=` já devolve (é o
   número do servidor, com rollover; o front não refaz a conta). Em **Dia**,
   **Semana** e **Ano**, e em Mês sem orçamento, o selo é a comparação com o
   período anterior ("R$ X a menos que na semana passada"). O orçamento é
   mensal, e não é rateado por dia nem somado por ano.
4. Três números menores: Entrou, Saiu e **Saldo hoje**. O saldo é o atual das
   contas, não o do fim do período; por isso o rótulo diz "hoje", e ele some
   quando o período escolhido não contém o dia de hoje.
5. Gráfico do período: barras por hora no Dia não fazem sentido, então o Dia
   mostra só a lista; Semana, barras por dia; Mês, barras por dia; Ano, barras
   por mês.
6. "Para onde foi": as categorias do período, em barras, da maior para a menor,
   no máximo cinco e um "ver todas" que leva a Lançamentos já filtrado.
7. "Últimos lançamentos": três itens, com "ver todos".
8. Cartão do WhatsApp (ver 7.6).

De onde vem cada número (conferido no código em 17/11/2026), sempre no regime
de **competência**, que é o padrão das rotas:

| Na tela | Fonte |
|---|---|
| Gastou, Entrou | `GET /api/relatorios/receita_para_categoria?de=&ate=` (`total_gasto_centavos`, `total_receita_centavos`) |
| Barras por dia ou por mês | `GET /api/relatorios/serie_temporal?granularidade=dia|mes`. Só vêm os dias com movimento; o front preenche os vazios |
| Para onde foi | `GET /api/relatorios/por_categoria` (já ordenado) |
| Últimos lançamentos | `GET /api/transacoes?limite=3&ordem=desc` |
| Saldo hoje | `GET /api/contas` |
| Sobram do planejado | `GET /api/orcamentos?mes=` |
| Comparação com o anterior | **duas** chamadas a `por_categoria`, com as datas do período atual e do anterior calculadas pelo front |

⚠️ O relatório `comparativo` do servidor **não serve** para Dia e Semana: ele
calcula o período anterior sozinho, em meses (`relatorios.mjs:395-410`), e uma
semana viraria "um mês antes". Por isso a comparação do Resumo é feita no front,
e em "Ver mais análises" o comparativo só é oferecido em Mês e em Ano.

O cálculo de início e fim de cada período, e do período anterior, é uma função
pura no front, com teste (a semana começa na segunda). As respostas de um
período ficam em memória enquanto a tela está aberta, para a troca entre
períodos não repetir consulta.

O que hoje é a tela de Relatórios (comparativo, essencial e discricionário,
contrapartes, dia da semana) vira "Ver mais análises", no fim do Resumo: uma
tela secundária com os mesmos relatórios, na identidade nova e respeitando o
período escolhido.

### 7.2 Lançamentos

- Topo: busca e um botão de filtros (conta, categoria, tipo, origem, período).
- Abas em pílula: **Tudo**, **Faturas**, **Importar**, e **Conferir** quando há
  pendência do assistente (com o número).
- Lista agrupada por dia ("hoje", "ontem", "seg, 9 de nov"), cada item com a
  inicial ou o ícone da categoria, a descrição, de onde veio (cartão,
  WhatsApp, importação) e o valor. No celular é sempre lista, nunca tabela. No
  computador, a mesma lista com mais colunas visíveis.
- Tocar no item abre a folha de edição (a mesma do **+**, preenchida).
- Seleção múltipla e edição em lote continuam, só no computador.
- Faturas e Importar mantêm o que fazem hoje, redesenhadas. A prévia de
  importação mostra a cópia repetida como "repetida no arquivo", com o texto
  que a AUD-008 pediu.

### 7.3 A folha do "+" (novo lançamento)

Folha que sobe de baixo no celular e modal no computador.

1. Campo de valor grande, com o teclado numérico aberto.
2. Descrição.
3. Categoria já sugerida a partir da descrição, em pílula tocável, pela rota
   nova `GET /api/categorias/sugerir` (seção 3); a conta padrão já escolhida.
   Sem sugestão, a pílula diz "Escolher categoria".
4. "Mais opções" recolhido: data, conta, método, parcelas, entrada ou saída,
   observação.
5. Botão "Lançar".

- O formulário sorteia uma `chave_idempotencia` (`crypto.randomUUID()`) **ao
  abrir** e a reenvia em toda tentativa daquela abertura (fecha a N-5 para o
  lançamento simples).
- Enter aciona o próprio botão, herdando a trava de envio único (a metade de
  cliente da AUD-007).

### 7.4 Planos

- **Orçamento do mês:** um cartão por categoria com barra de gasto contra o
  planejado; estouro em `tomate` com texto.
- **Contas fixas e assinaturas:** lista com o próximo vencimento e o total do
  mês.
- **Parcelas a vencer:** o que ainda cai nos próximos meses.

### 7.5 Mais

Lista de entradas, cada uma abre a sua tela: Contas e cartões; Categorias;
Conectar o WhatsApp; Minha assinatura do yFinnance (abre o portal de cobrança
que já existe); Meus dados (exportar e excluir a conta, com o texto que diz que
a exclusão cancela a assinatura); Aparência (claro, escuro, seguir o sistema);
Sair.

"Meus dados" passa a **entregar** a exportação (baixar o arquivo) e a oferecer
a exclusão, que é o achado A8-03 da auditoria.

### 7.6 O lugar do WhatsApp

- Cartão no Resumo e na lateral do computador. Enquanto o canal não existe, ele
  diz "Em breve: anote seus gastos pelo WhatsApp". Se o assistente do Telegram
  estiver ligado para a conta, mostra o estado dele.
- A área "Conectar o WhatsApp" em Mais existe desde já, com o mesmo texto. O
  projeto 3 troca o conteúdo, não o lugar.
- Lançamento vindo do assistente aparece marcado ("pelo WhatsApp" ou "pelo
  Telegram") na lista, a partir do `canal_entrada` da listagem (seção 3).
- O estado do assistente e as pendências já são legíveis: `GET /api/assistente`,
  `GET /api/entrada`, `GET /api/entrada/resumo`, e `confirmar/:id` e
  `descartar/:id` para a aba Conferir.

### 7.7 Primeiro acesso

Depois de criar a conta, três passos em tela cheia, cada um com "pular":

1. "Onde está o seu dinheiro?": criar a primeira conta (nome e saldo atual).
2. "Lance um gasto de hoje": a folha do **+**, já aberta.
3. O convite do WhatsApp.

Termina no Resumo, que já mostra o que foi lançado. Tela vazia nunca é só
vazia: cada área sem dados diz o que ela mostra e oferece a primeira ação.

### 7.8 Entrada e cadastro

A tela de login e a de criar conta recebem a identidade nova: a marca, um título
em Fraunces, o formulário em um cartão, e fundo `papel`. O texto "Esta é a conta
dona do app. A senha protege os seus dados nesta máquina" é do tempo do app
local e sai.

### 7.9 Painel do operador

`admin.html` e `admin.js` passam a usar os mesmos tokens e componentes. A
estrutura não muda. Entra o botão **Desativar** na lista de operadores, com
confirmação, chamando `POST /api/admin/admins/:id/desativar` (N-7).

## 8. O que sai

- `src/web/hud.js`, `src/web/substrato.js` e `src/web/som.js`.
- `src/web/vendor/three.core.min.js` e `three.module.min.js`.
- `gsap.js`, `anime.js`, `motion.js`, `src/web/anim.js` e
  `tests/anim.test.mjs`. O que esse teste protege é uma coisa só, a contagem
  animada de número (`contar`), e ela sai: o valor aparece pronto. As entradas
  de `vendor/LICENCAS.md` e as três `<script>` do `index.html` acompanham.
- Os portões de `tests/local.test.mjs` que hoje **exigem** o estado antigo são
  reescritos para o novo na mesma etapa em que o arquivo sai, e não apagados:
  `VENDOR` (`:637`, `:739`), `SUBSTRATO` (`:712`, `:732`, `:757`), `FONTES`
  (`:780`, passa a exigir Fraunces e Source Sans 3) e `MARCA` (`:819`, `:894`,
  passa a travar o "y" branco no quadrado `tomate`).
- As três famílias de fonte do tema antigo.
- A escolha de "cor da marca" em Ajustes (seis cores): a identidade passa a ter
  uma cor só.

## 9. Como se confere

- **Lógica:** toda função pura do front (períodos, agrupamento por dia, formato,
  sugestão de selo) tem teste em `node --test`, como `agregar.js` e
  `formato.js` já têm.
- **Cor:** um teste mede o contraste dos pares de texto declarados nos tokens,
  no claro e no escuro.
- **Tela:** como não há login em `http://localhost`, o builder monta uma
  **galeria de desenvolvimento**, fora de `src/web/` (em `infra/galeria/`),
  servida só em desenvolvimento, que renderiza as telas e os componentes de
  verdade com uma `api()` falsa alimentada por dados de exemplo. É nela que
  cada tela é vista em 375 px e em 1280 px, no claro e no escuro, a cada etapa.
  Ela nunca vai para o Vercel (`outputDirectory` é `src/web`).
- **De ponta a ponta:** a conferência com login real é no preview do Vercel,
  depois de um deploy de preview, feita pelo dono ou com a senha de uma conta de
  teste criada para isso.

## 10. Ordem de construção

Cada etapa termina com o app utilizável e a suíte verde.

1. **Fundação:** tokens, fontes novas, componentes base (cartão, botão, pílula,
   lista, folha, barra, gráfico de barras), a galeria e o teste de contraste.
2. **Casca:** lateral, barra inferior, rotas novas com redirecionamento das
   antigas, login e cadastro.
3. **Resumo**, com os quatro períodos.
4. **Folha do "+"** e a edição de lançamento.
5. **Lançamentos** (lista, filtros, faturas, importar, conferir).
6. **Planos.**
7. **Mais** e as telas dela, incluindo Meus dados e Aparência com o escuro.
8. **Primeiro acesso** e os estados vazios.
9. **Painel do operador.**
10. **Limpeza:** o que a seção 8 lista, o README e os testes que mediam o que
    saiu.

## 11. Deixado para quem constrói

- A divisão de `telas.js` (3.800 linhas hoje) em um arquivo por área.
- Os nomes das classes e a organização do CSS.
- O desenho exato dos ícones e dos estados vazios.
- O ponto de quebra entre celular e computador, em torno de 900 px.
- Quanto do `componentes.js` atual é reaproveitado ou reescrito.

## 12. Em aberto para o dono

Nada bloqueia o início. Duas coisas que o dono pode querer decidir no caminho:

- O texto exato da saudação e dos selos (a voz da seção 5.4 é a proposta).
- Se o cartão do WhatsApp aparece desde já como "em breve" ou só quando o canal
  existir.
