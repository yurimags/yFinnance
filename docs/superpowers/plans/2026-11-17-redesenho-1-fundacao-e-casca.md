# Redesenho, parte 1 (fundação e casca): plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use
> superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa a tarefa. Os passos usam
> caixas (`- [x]`) para acompanhamento.

**Objetivo:** o app abre com a identidade nova (cores, letra, cartões), a casca
nova (lateral no computador, barra inferior no celular, quatro áreas) e o tema
claro como padrão, com as telas antigas ainda funcionando dentro dela.

**Arquitetura:** três folhas de estilo novas (`base.css` com os tokens,
`pecas.css` com os componentes, `casca.css` com a casca) e quatro módulos novos
(`periodo.js`, `tema.js`, `pecas.js`, `casca.js`). As telas antigas continuam
sendo as de `telas.js`, renderizadas dentro da casca nova; uma folha de
transição (`ponte.css`) redefine os tokens antigos com os valores novos para
elas não ficarem escuras até serem refeitas. Uma galeria de desenvolvimento
serve `src/web/` com uma API falsa, para ver cada tela sem login.

**Stack:** HTML, CSS e módulos ES sem build; `node --test`; nenhuma dependência
nova.

**Spec:** `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`.
Este plano cobre as etapas 1 e 2 da seção 10 do spec. As etapas 3 a 10 têm
plano próprio, escrito quando esta parte fechar, porque dependem dos nomes que
nascem aqui.

## Restrições globais

- Sem etapa de build, sem framework, sem biblioteca nova. Uma dependência (`pg`).
- CSP: `style-src 'self'`, `script-src 'self'`, `font-src 'self'`. Nenhum
  `<style>`, atributo `style` em HTML, `<script>` inline ou `on*=` em HTML.
  Estilo dinâmico só por classe ou por CSSOM.
- Todo arquivo `.js`, `.css`, `.html` ou `.svg` novo em `src/web/` entra no mapa
  de `src/http/rotas.mjs` (linhas 44 a 62); todo arquivo removido sai dele.
- Só `app.js` e `admin.js` chamam `fetch` (portão `CLIENTES_DO_FRONTEND`).
- Nenhuma URL externa em `src/web/`.
- Cores (claro): `noite #14213d`, `tomate #ff5a3c`, `sol #ffd23f`,
  `verde #1f8a5b`, `papel #fffdf7`, `areia #f1ede2`, `branco #ffffff`.
  Escuro: fundo `#0f1830`, cartão `#14213d`, texto `#fffdf7`.
- Letra: Fraunces 600 e 700 (destaque), Source Sans 3 400, 600 e 700 (texto).
- Cartão: contorno 2 px `noite`, canto 16 px, sombra seca `3px 3px 0`, sem
  desfoque. Nenhum degradê, vidro fosco, brilho ou emoji como ícone.
- Padrão **claro**. Ponto de quebra celular/computador: `900px`.
- Texto de interface em português, segunda pessoa, sem travessão.
- Rotas existentes da API, regra de negócio e schema não mudam nesta parte.
- Commits sem atribuição ao Claude; `docs/ANDAMENTO-FASE-T.md` não entra em
  `git add`; só arquivos nomeados.
- `npm test` inteiro só com o banco medido como saudável
  (`tests/conexao.test.mjs`), e em segundo plano.

## Foco de revisão

1. **Texto longo e valor grande:** um nome de categoria de 40 caracteres e um
   valor de R$ 1.250.000,00 não podem quebrar a casca nem o cartão principal em
   375 px. Conferido na galeria, Task 6 e Task 9.
2. **Favorito antigo:** `#/painel`, `#/transacoes`, `#/orcamentos`,
   `#/assinaturas`, `#/categorias`, `#/ajustes` e `#/relatorios` abrem a área
   nova certa, e uma rota desconhecida abre o Resumo. Teste na Task 8.
3. **Tema guardado de antes:** quem tinha `financas.tema = 'auto'` ou `'escuro'`
   no aparelho continua com o que escolheu; quem não tinha nada abre em claro.
   Teste na Task 4.
4. **Semana que cruza mês e ano:** a semana de 29/12/2025 a 04/01/2026, e a
   anterior a ela. Teste na Task 3.
5. **Movimento reduzido e teclado:** com `prefers-reduced-motion` nenhuma
   transição roda, e as quatro áreas e o **+** são alcançáveis por Tab, com foco
   visível. Conferido na galeria, Task 9.

---

### Task 1: tokens e base

**Files:**
- Create: `src/web/base.css`, `tests/identidade.test.mjs`
- Modify: `src/http/rotas.mjs:44-62` (entrada `base.css`), `README.md` (linha da suíte nova na tabela)

**Interfaces:**
- Produces: as propriedades CSS abaixo, em `:root` (claro) e redefinidas em
  `:root[data-tema='escuro']` e, dentro de
  `@media (prefers-color-scheme: dark)`, em `:root[data-tema='sistema']`.

  Cores: `--noite`, `--tomate`, `--tomate-texto` (o tomate usado em texto e em
  fundo de botão; nasce igual a `--tomate` e só muda se o contraste exigir),
  `--sol`, `--verde`, `--papel`, `--areia`, `--branco`.
  Papéis: `--fundo`, `--superficie`, `--superficie-2`, `--texto`,
  `--texto-suave`, `--contorno`, `--acao`, `--sobre-acao`, `--destaque-bom`,
  `--sobre-destaque-bom`, `--entrada`.
  Letra: `--letra-destaque`, `--letra-texto`.
  Forma: `--canto: 16px`, `--canto-pequeno: 10px`, `--traco: 2px`,
  `--sombra: 3px 3px 0 var(--contorno)`, `--toque: 44px`,
  `--passo: 4px` (unidade de espaçamento).
  Movimento: `--rapido: 160ms`.

- [x] **Step 1: escrever o teste que falha** em `tests/identidade.test.mjs`

```js
test('TOKENS: base.css declara as sete cores da identidade com os valores do desenho', () => {
  const claro = tokensDe(css, ':root');
  assert.deepEqual(
    Object.fromEntries(['noite', 'tomate', 'sol', 'verde', 'papel', 'areia', 'branco'].map((n) => [n, claro[`--${n}`]])),
    { noite: '#14213d', tomate: '#ff5a3c', sol: '#ffd23f', verde: '#1f8a5b', papel: '#fffdf7', areia: '#f1ede2', branco: '#ffffff' },
  );
});

test('CONTRASTE: todo par de texto passa AA (4,5:1), no claro e no escuro', () => {
  const PARES = [
    ['--texto', '--fundo'], ['--texto', '--superficie'], ['--texto', '--superficie-2'],
    ['--texto-suave', '--fundo'], ['--texto-suave', '--superficie'],
    ['--sobre-acao', '--acao'], ['--sobre-destaque-bom', '--destaque-bom'],
    ['--entrada', '--superficie'],
  ];
  for (const tema of ['claro', 'escuro']) {
    for (const [frente, fundo] of PARES) {
      const r = contraste(resolver(tema, frente), resolver(tema, fundo));
      assert.ok(r >= 4.5, `${tema}: ${frente} sobre ${fundo} mede ${r.toFixed(2)}`);
    }
  }
});

test('BASE: nenhuma cor literal fora dos tokens, e nenhum degradê', () => {
  const corpo = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  assert.equal((corpo.match(/#[0-9a-f]{3,8}\b/gi) ?? []).length, 0);
  assert.ok(!/gradient\(/.test(css));
});
```

`tokensDe(css, seletor)` lê as declarações `--nome: valor` do bloco;
`resolver(tema, nome)` segue `var(--x)` até um hex; `contraste(a, b)` é a
fórmula de luminância relativa da WCAG 2.1. As três ficam no próprio arquivo de
teste.

- [x] **Step 2: rodar e ver falhar**

Run: `node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/identidade.test.mjs`
Expected: FAIL, `ENOENT` em `src/web/base.css`.

- [x] **Step 3: escrever `src/web/base.css`**

Tokens acima; reset mínimo (`box-sizing`, margens); `body` com `--fundo`,
`--texto` e `--letra-texto`; `h1` a `h3` em `--letra-destaque`; foco visível
(`:focus-visible` com contorno de 3 px em `--acao`);
`@media (prefers-reduced-motion: reduce)` zerando `transition` e `animation`;
`font-variant-numeric: tabular-nums` na classe `.num`.
Se `--sobre-acao` branco sobre `--tomate` medir menos de 4,5, ajustar
`--tomate-texto` até passar, apontar `--acao` para ele e anotar o valor final
na seção 5.1 do spec.

- [x] **Step 4: rodar e ver passar**, junto de `tests/local.test.mjs`. Expected: `fail 0`.

- [x] **Step 5: commit**

```bash
git add src/web/base.css tests/identidade.test.mjs src/http/rotas.mjs README.md
git commit -m "feat(identidade): os tokens da identidade nova, com o contraste medido por teste"
```

---

### Task 2: as duas famílias de letra

**Files:**
- Modify: `infra/baixar-fontes.mjs` (famílias e cabeçalho), `src/web/fontes.css` (gerado), `src/web/vendor/LICENCAS.md`, `tests/local.test.mjs:780-800` (portão FONTES), `src/web/index.html` (comentário das "três vozes")
- Create: `src/web/fontes/fraunces-{600,700}-{latin,latin-ext}.woff2`, `src/web/fontes/source-sans-3-{400,600,700}-{latin,latin-ext}.woff2`
- Delete: os 14 `.woff2` de `chakra-petch`, `space-grotesk` e `jetbrains-mono`

**Interfaces:**
- Consumes: `--letra-destaque` e `--letra-texto` da Task 1.
- Produces: `font-family: 'Fraunces'` e `'Source Sans 3'` servidas de `/fontes/`.

- [x] **Step 1: reescrever o portão FONTES para o estado novo**

Em `tests/local.test.mjs`, o caso passa a se chamar
`FONTES — as duas vozes são servidas por este processo` e a exigir: ao menos 10
`.woff2`; para cada família de `['fraunces', 'source-sans-3']` e cada subset de
`['latin', 'latin-ext']`, um arquivo; **nenhum** arquivo começando por
`chakra-petch`, `space-grotesk` ou `jetbrains-mono`; `fontes.css` sem `http`, só
com `url('/fontes/…')`; e `LICENCAS.md` citando `Fraunces`, `Source Sans 3` e
`Open Font License`.

- [x] **Step 2: rodar e ver falhar** (`tests/local.test.mjs`). Expected: FAIL, "falta fraunces / latin".

- [x] **Step 3: trocar as famílias em `infra/baixar-fontes.mjs`**

`URL_CSS` passa a pedir
`family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Source+Sans+3:wght@400;600;700&display=swap`,
e `APELIDO` a `{ 'Fraunces': 'fraunces', 'Source Sans 3': 'source-sans-3' }`.
O cabeçalho gerado fala em "as duas vozes da identidade". Rodar
`node infra/baixar-fontes.mjs src/web/fontes` (é a única saída de rede desta
tarefa, em desenvolvimento, como na origem do arquivo) e apagar os 14 arquivos
antigos.

- [x] **Step 4: apontar os tokens**

Em `base.css`: `--letra-destaque: 'Fraunces', Georgia, serif;`
`--letra-texto: 'Source Sans 3', system-ui, sans-serif;`. Atualizar
`LICENCAS.md` (sai a seção das três famílias, entram as duas, ambas OFL 1.1).

- [x] **Step 5: rodar e ver passar** `tests/local.test.mjs tests/identidade.test.mjs`. Expected: `fail 0`.

- [x] **Step 6: commit** (`git add` de `infra/baixar-fontes.mjs`, `src/web/fontes.css`, `src/web/fontes/`, `src/web/vendor/LICENCAS.md`, `src/web/base.css`, `src/web/index.html`, `tests/local.test.mjs`; mensagem `feat(identidade): Fraunces e Source Sans 3 no lugar das três famílias do tema antigo`).

---

### Task 3: períodos (função pura)

**Files:**
- Create: `src/web/periodo.js`, `tests/periodo.test.mjs`
- Modify: `src/http/rotas.mjs` (entrada `periodo.js`), `README.md`

**Interfaces:**
- Produces:
  - `TIPOS = ['dia', 'semana', 'mes', 'ano']`
  - `periodoDe(tipo, dataISO) -> { tipo, de, ate }` (`de` e `ate` em `AAAA-MM-DD`, inclusivos; a semana vai de segunda a domingo)
  - `anterior(periodo) -> periodo` e `proximo(periodo) -> periodo` (o período vizinho do mesmo tipo)
  - `contem(periodo, dataISO) -> boolean`
  - `rotulo(periodo, hojeISO) -> string` ("hoje", "ontem", "9 de novembro", "9 a 15 de novembro", "29 de dez. a 4 de jan.", "novembro de 2026", "2026")
  - `granularidade(tipo) -> 'dia' | 'mes'` (`ano` é `mes`; os outros, `dia`)
  - `diasDe(periodo) -> string[]` (todas as datas do período, para preencher os dias sem movimento)

- [x] **Step 1: escrever os testes que falham**

```js
test('semana vai de segunda a domingo', () => {
  assert.deepEqual(periodoDe('semana', '2026-11-17'), { tipo: 'semana', de: '2026-11-16', ate: '2026-11-22' });
  assert.deepEqual(periodoDe('semana', '2026-11-22'), { tipo: 'semana', de: '2026-11-16', ate: '2026-11-22' });
});
test('semana que cruza o ano, e a anterior a ela', () => {
  const s = periodoDe('semana', '2026-01-01');
  assert.deepEqual(s, { tipo: 'semana', de: '2025-12-29', ate: '2026-01-04' });
  assert.deepEqual(anterior(s), { tipo: 'semana', de: '2025-12-22', ate: '2025-12-28' });
  assert.equal(rotulo(s, '2026-01-10'), '29 de dez. a 4 de jan.');
});
test('mês e ano, com fevereiro bissexto', () => {
  assert.deepEqual(periodoDe('mes', '2028-02-10'), { tipo: 'mes', de: '2028-02-01', ate: '2028-02-29' });
  assert.deepEqual(anterior(periodoDe('mes', '2026-03-31')), { tipo: 'mes', de: '2026-02-01', ate: '2026-02-28' });
  assert.deepEqual(periodoDe('ano', '2026-11-17'), { tipo: 'ano', de: '2026-01-01', ate: '2026-12-31' });
});
test('anterior e proximo são inversos, nos quatro tipos', () => {
  for (const tipo of TIPOS) {
    const p = periodoDe(tipo, '2026-03-01');
    assert.deepEqual(proximo(anterior(p)), p);
  }
});
test('rótulos', () => {
  assert.equal(rotulo(periodoDe('dia', '2026-11-17'), '2026-11-17'), 'hoje');
  assert.equal(rotulo(periodoDe('dia', '2026-11-16'), '2026-11-17'), 'ontem');
  assert.equal(rotulo(periodoDe('semana', '2026-11-17'), '2026-11-17'), '16 a 22 de novembro');
  assert.equal(rotulo(periodoDe('mes', '2026-11-17'), '2026-11-17'), 'novembro de 2026');
  assert.equal(rotulo(periodoDe('ano', '2026-11-17'), '2026-11-17'), '2026');
});
test('diasDe devolve todas as datas, e tipo desconhecido lança', () => {
  assert.equal(diasDe(periodoDe('mes', '2026-11-17')).length, 30);
  assert.throws(() => periodoDe('quinzena', '2026-11-17'), /tipo de período/);
});
```

- [x] **Step 2: rodar e ver falhar** (módulo inexistente).
- [x] **Step 3: implementar `src/web/periodo.js`.** Aritmética em UTC sobre a data ISO, sem `new Date()` implícito: `hoje` sempre entra por parâmetro.
- [x] **Step 4: rodar e ver passar**, com `tests/local.test.mjs`.
- [x] **Step 5: commit** (`feat(resumo): dia, semana, mês e ano como função pura`).

---

### Task 4: tema claro, escuro e do sistema

**Files:**
- Create: `src/web/tema.js`, `tests/tema.test.mjs`
- Modify: `src/web/app.js:388-440` (o bloco de tema e de cor da marca), `src/http/rotas.mjs`, `README.md`

**Interfaces:**
- Produces:
  - `TEMAS = ['claro', 'escuro', 'sistema']`
  - `lerPreferencia(guardado) -> 'claro' | 'escuro' | 'sistema'` (`null`/`undefined`/desconhecido → `'claro'`; `'auto'` → `'sistema'`)
  - `aplicar(tema, raiz = document.documentElement)` (grava `data-tema`)
  - `CHAVE = 'financas.tema'`

- [x] **Step 1: testes que falham**

```js
test('quem nunca escolheu abre em claro', () => {
  assert.equal(lerPreferencia(null), 'claro');
  assert.equal(lerPreferencia(undefined), 'claro');
  assert.equal(lerPreferencia('roxo'), 'claro');
});
test('a escolha de antes é respeitada, e "auto" vira "sistema"', () => {
  assert.equal(lerPreferencia('escuro'), 'escuro');
  assert.equal(lerPreferencia('claro'), 'claro');
  assert.equal(lerPreferencia('auto'), 'sistema');
  assert.equal(lerPreferencia('sistema'), 'sistema');
});
test('aplicar grava data-tema', () => {
  const atributos = {};
  aplicar('escuro', { setAttribute: (n, v) => { atributos[n] = v; } });
  assert.deepEqual(atributos, { 'data-tema': 'escuro' });
});
```

- [x] **Step 2: rodar e ver falhar.**
- [x] **Step 3: implementar `tema.js` e trocar o bloco de `app.js`** para usá-lo. A escolha de "cor da marca" (`financas.cor`, seis cores) sai de `app.js`; a chave antiga no aparelho é ignorada, não apagada.
- [x] **Step 4: rodar e ver passar** (`tests/tema.test.mjs tests/local.test.mjs`).
- [x] **Step 5: commit** (`feat(identidade): claro como padrão, escuro e "seguir o sistema" como escolha`).

---

### Task 5: peças

**Files:**
- Create: `src/web/pecas.js`, `src/web/pecas.css`, `tests/pecas.test.mjs`
- Modify: `src/http/rotas.mjs`, `README.md`

**Interfaces:**
- Consumes: `el`, `svg`, `icone` de `src/web/componentes.js`; os tokens da Task 1.
- Produces (todas devolvem um `Node`; `filhos` aceita `Node`, `string` ou lista):
  - `cartao(filhos, { titulo = null, principal = false, classe = '' } = {})`
  - `botaoAcao(rotulo, aoClicar, { secundario = false, largo = false } = {})` (envia uma vez só: desabilita enquanto `aoClicar` não resolve)
  - `pilulas(opcoes, valor, aoMudar, { aria })` (`opcoes: [{ valor, rotulo }]`; `role="tablist"`, setas do teclado trocam)
  - `selo(texto, { tom = 'bom' } = {})` (`tom`: `'bom'` em `--destaque-bom`, `'alerta'` em `--acao`)
  - `valorGrande(centavos, { rotulo })` (o número do cartão principal, com "R$" e centavos menores)
  - `linhaDeLista({ sigla, titulo, detalhe, valor, entrada = false, aoClicar = null })`
  - `barraDeGasto({ rotulo, valor, fracao, tom = 0 })` (`fracao` de 0 a 1; `tom` escolhe entre quatro cores de série)
  - `barrasDoPeriodo(pontos, { aria })` (`pontos: [{ rotulo, centavos, hoje = false }]`)
  - `folha(titulo, conteudo, { aoFechar })` (sobe de baixo abaixo de 900 px, modal acima; fecha com Esc e devolve o foco)
  - `vazio({ titulo, texto, acao = null })`
  - e as três puras, testáveis: `alturasDasBarras(centavos[]) -> number[]` (0 a 100, a maior é 100, tudo zero devolve zeros), `partirValor(centavos) -> { inteiro, centavos, negativo }` (`'2.847'`, `'30'`), `siglaDe(texto) -> string` (duas letras, primeira maiúscula)

- [x] **Step 1: testes que falham** (só as puras; as peças são vistas na galeria, Task 6)

```js
test('alturasDasBarras: a maior é 100 e as outras são proporcionais', () => {
  assert.deepEqual(alturasDasBarras([50, 100, 0, 25]), [50, 100, 0, 25]);
  assert.deepEqual(alturasDasBarras([0, 0]), [0, 0]);
  assert.deepEqual(alturasDasBarras([]), []);
  assert.deepEqual(alturasDasBarras([-300, 100]), [100, 33]);
});
test('partirValor separa inteiro e centavos, com milhar', () => {
  assert.deepEqual(partirValor(284730), { inteiro: '2.847', centavos: '30', negativo: false });
  assert.deepEqual(partirValor(-125000000), { inteiro: '1.250.000', centavos: '00', negativo: true });
  assert.deepEqual(partirValor(5), { inteiro: '0', centavos: '05', negativo: false });
});
test('siglaDe', () => {
  assert.equal(siglaDe('gasolina'), 'Ga');
  assert.equal(siglaDe('  Mercado do bairro'), 'Me');
  assert.equal(siglaDe(''), '··');
  assert.equal(siglaDe('Água'), 'Ág');
});
```

- [x] **Step 2: rodar e ver falhar.**
- [x] **Step 3: implementar `pecas.js` e `pecas.css`.** `pecas.css` só usa tokens (o teste da Task 1 de "nenhuma cor literal" passa a varrer também `pecas.css` e `casca.css`: acrescentar os dois arquivos à lista dele).
- [x] **Step 4: rodar e ver passar** (`tests/pecas.test.mjs tests/identidade.test.mjs tests/local.test.mjs`).
- [x] **Step 5: commit** (`feat(identidade): as peças da interface nova`).

---

### Task 6: galeria de desenvolvimento

**Files:**
- Create: `infra/galeria/servidor.mjs`, `infra/galeria/pecas.html`, `infra/galeria/pecas.js`, `infra/galeria/dados/*.json`, `tests/galeria.test.mjs`
- Modify: `.claude/launch.json` (configuração `galeria`, porta 8750), `README.md`

**Interfaces:**
- Produces: `node infra/galeria/servidor.mjs` escutando em `127.0.0.1:8750`, que serve (a) `src/web/` como está, (b) `/galeria/pecas.html`, com todas as peças da Task 5 no claro e no escuro, e (c) uma API falsa em `/api/*`, só de leitura, respondendo com os arquivos de `infra/galeria/dados/`. `criarGaleria({ porta }) -> { servidor, fechar() }` exportado para o teste.
- A API falsa responde, no mínimo: `/api/auth/estado` (`{ precisa_criar_conta: false, exige_login: false }`), `/api/estado`, `/api/contas`, `/api/categorias`, `/api/transacoes`, `/api/orcamentos`, `/api/orcamentos/alertas`, `/api/assinaturas`, `/api/assistente`, `/api/entrada/resumo` e `/api/relatorios/*`. As formas são copiadas das respostas reais do domínio (ler `src/http/api.mjs` e os testes de cada rota). Mutação responde `405`.
- Os dados de exemplo incluem, de propósito, uma categoria de 40 caracteres e um lançamento de R$ 1.250.000,00 (Foco de revisão 1).

- [x] **Step 1: teste que falha**

```js
test('a galeria só escuta em loopback e recusa mutação', async () => {
  const g = await criarGaleria({ porta: 0 });
  try {
    assert.equal(g.servidor.address().address, '127.0.0.1');
    const r = await fetch(`http://127.0.0.1:${g.servidor.address().port}/api/transacoes`, { method: 'POST' });
    assert.equal(r.status, 405);
    const estado = await fetch(`http://127.0.0.1:${g.servidor.address().port}/api/auth/estado`).then((x) => x.json());
    assert.equal(estado.exige_login, false);
  } finally { await g.fechar(); }
});
test('a galeria não vai para produção', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'));
  assert.equal(vercel.outputDirectory, 'src/web');
  assert.ok(!fs.existsSync(path.join(RAIZ, 'src', 'web', 'galeria')));
});
```

- [x] **Step 2: rodar e ver falhar.**
- [x] **Step 3: implementar o servidor, a página de peças e os dados.** O servidor é `node:http` puro, sem tocar `src/app.mjs` nem o banco.
- [x] **Step 4: rodar e ver passar.**
- [x] **Step 5: ver as peças.** Subir a galeria pela configuração `galeria` do `.claude/launch.json` e abrir `/galeria/pecas.html` em 375 px e em 1280 px, no claro e no escuro. Expected: nenhuma peça transborda, e o console não tem erro. Guardar um print de cada.
- [x] **Step 6: commit** (`chore(dev): galeria de desenvolvimento, com API falsa, para ver as telas sem login`).

---

### Task 7: a marca

**Files:**
- Modify: `src/web/componentes.js:147-178` (`marcaY`), `src/web/favicon.svg`, `tests/local.test.mjs:819-930` (portões MARCA), `src/web/index.html` (`theme-color`)

**Interfaces:**
- Produces: `marcaY({ tamanho = 30, classe = '' })` desenhando o "y" branco num quadrado `tomate` de canto arredondado, com contorno branco. Mesma assinatura de hoje.

- [x] **Step 1: reescrever os portões MARCA para o estado novo.** O caso de geometria continua exigindo que `favicon.svg` e `marcaY()` desenhem o **mesmo** caminho do "y" (os mesmos pontos nos dois arquivos); o caso de cor passa a exigir `#ff5a3c` no fundo e `#ffffff` no glifo, e a **proibir** `#3677f0`, `#1f54df` e `--logo-`.
- [x] **Step 2: rodar e ver falhar** (as cores antigas ainda estão lá).
- [x] **Step 3: redesenhar a marca** nos dois arquivos, e `theme-color` para `#14213d`.
- [x] **Step 4: rodar e ver passar** (`tests/local.test.mjs`).
- [x] **Step 5: commit** (`feat(identidade): a marca nova, o y branco no quadrado tomate`).

---

### Task 8: áreas e rotas

**Files:**
- Create: `src/web/casca.js`, `tests/casca.test.mjs`
- Modify: `src/web/app.js:214-300` (`rotaAtual`, `navegar`, o padrão `#/painel`), `src/web/telas.js:20-62` (`ORDEM_TELAS`, `GRUPOS_MENU`), `src/http/rotas.mjs`, `README.md`

**Interfaces:**
- Produces:
  - `AREAS = [{ id: 'resumo', rotulo: 'Resumo' }, { id: 'lancamentos', rotulo: 'Lançamentos' }, { id: 'planos', rotulo: 'Planos' }, { id: 'mais', rotulo: 'Mais' }]`
  - `resolverRota(nome) -> { area, tela }`: a área que fica marcada e a tela de `TELAS` a renderizar.
  - `ROTA_PADRAO = 'resumo'`

  Mapa, nesta parte (as telas antigas dentro das áreas novas):

  | rota | área | tela renderizada |
  |---|---|---|
  | `resumo`, `painel` | resumo | `painel` |
  | `relatorios` | resumo | `relatorios` |
  | `lancamentos`, `transacoes` | lancamentos | `transacoes` |
  | `faturas`, `importar` | lancamentos | a própria |
  | `planos`, `orcamentos` | planos | `orcamentos` |
  | `assinaturas`, `fluxo` | planos | a própria |
  | `mais` | mais | `mais` (tela nova: lista de entradas para Contas, Categorias e Ajustes) |
  | `categorias`, `ajustes`, `contas` | mais | a própria |
  | qualquer outra | resumo | `painel` |

- [x] **Step 1: testes que falham**

```js
test('as rotas antigas abrem a área nova certa', () => {
  assert.deepEqual(resolverRota('painel'), { area: 'resumo', tela: 'painel' });
  assert.deepEqual(resolverRota('transacoes'), { area: 'lancamentos', tela: 'transacoes' });
  assert.deepEqual(resolverRota('orcamentos'), { area: 'planos', tela: 'orcamentos' });
  assert.deepEqual(resolverRota('assinaturas'), { area: 'planos', tela: 'assinaturas' });
  assert.deepEqual(resolverRota('categorias'), { area: 'mais', tela: 'categorias' });
  assert.deepEqual(resolverRota('ajustes'), { area: 'mais', tela: 'ajustes' });
  assert.deepEqual(resolverRota('relatorios'), { area: 'resumo', tela: 'relatorios' });
});
test('rota desconhecida, vazia ou hostil abre o Resumo', () => {
  for (const r of ['', 'nao-existe', '__proto__', 'constructor', undefined]) {
    assert.deepEqual(resolverRota(r), { area: 'resumo', tela: 'painel' });
  }
});
test('são quatro áreas, nesta ordem', () => {
  assert.deepEqual(AREAS.map((a) => a.id), ['resumo', 'lancamentos', 'planos', 'mais']);
});
```

- [x] **Step 2: rodar e ver falhar.**
- [x] **Step 3: implementar `casca.js`, a tela `mais` em `telas.js`, e ligar `app.js`** (`rotaAtual` usa `ROTA_PADRAO`; `navegar` usa `resolverRota` e marca a área).
- [x] **Step 4: rodar e ver passar** (`tests/casca.test.mjs tests/local.test.mjs tests/camadas.test.mjs`).
- [x] **Step 5: commit** (`feat(casca): quatro áreas, com as rotas antigas levando à área nova`).

---

### Task 9: a casca nova

**Files:**
- Create: `src/web/casca.css`, `src/web/ponte.css`
- Modify: `src/web/index.html` (casca inteira e as folhas de estilo), `src/web/casca.js` (montagem da lateral e da barra inferior), `src/web/app.js:660-700` (o menu), `src/http/rotas.mjs`
- Delete: `src/web/hud.js`, `src/web/substrato.js`, `src/web/som.js`, `src/web/vendor/three.core.min.js`, `src/web/vendor/three.module.min.js`
- Modify (portões): `tests/local.test.mjs` (`VENDOR` `:637` e `:739`, `SUBSTRATO` `:712`, `:732`, `:757`), `src/web/vendor/LICENCAS.md`

**Interfaces:**
- Consumes: `AREAS`, `resolverRota` (Task 8); `marcaY` (Task 7); `botaoAcao`, `cartao` (Task 5); os tokens.
- Produces:
  - `montarCasca({ aoNovoLancamento }) -> void`: preenche a lateral e a barra inferior a partir de `AREAS`.
  - `marcarArea(id) -> void`: `aria-current="page"` na área ativa, nos dois lugares.
  - No HTML: `<aside class="lateral">` (marca, quatro áreas, botão "+ Novo lançamento", cartão do WhatsApp com o texto "Em breve: anote seus gastos pelo WhatsApp"), `<main id="conteudo">`, `<nav class="barra-inferior">` (quatro áreas e o **+** no centro). A barra superior fixa de busca sai; a busca passa a ser aberta pelo atalho `/`, que leva a `#/lancamentos`.
  - `ponte.css`: redefine, com os valores novos, os tokens que `estilo.css` usa (`--void`, `--sub-*`, `--line*`, `--cyan*`, `--ink*`, `--marca*`, `--fonte-titulo`, `--fonte-ui`, `--fonte-mono`), carregada **depois** de `estilo.css`. É de transição: sai no plano de limpeza.

- [x] **Step 1: reescrever os portões para o estado novo**

`VENDOR`: a lista exata de arquivos de `src/web/vendor/` passa a ser
`['LICENCAS.md', 'anime.js', 'gsap.js', 'motion.js']`, e o caso exige que
nenhum arquivo `three*` exista. `SUBSTRATO`: os três casos viram um,
`CASCA — o tema antigo saiu`, que exige a ausência de `hud.js`, `substrato.js`
e `som.js` em disco, em `rotas.mjs` e em qualquer `import` de `src/web/*.js`, e
a ausência de `<canvas` em `index.html`. O caso de `index.html` (`:962`)
continua como está.

- [x] **Step 2: rodar e ver falhar** (`tests/local.test.mjs`). Expected: FAIL nos casos `VENDOR` e `CASCA`.
- [x] **Step 3: escrever a casca.** `index.html`, `casca.css` (lateral fixa a partir de 900 px; abaixo disso, barra inferior fixa com `padding-bottom` de segurança e o conteúdo com margem para ela), `ponte.css`, `montarCasca`. Remover de `app.js` todo uso de `hud`, `substrato` e `som`, e apagar os cinco arquivos e as entradas deles em `rotas.mjs` e em `LICENCAS.md`.
- [x] **Step 4: rodar e ver passar** (`tests/local.test.mjs tests/identidade.test.mjs tests/casca.test.mjs tests/anim.test.mjs tests/agregar.test.mjs`). Expected: `fail 0`.
- [x] **Step 5: ver a casca na galeria**, em 375 px e 1280 px, claro e escuro, nas quatro áreas. Expected, e conferir um a um:
  - nenhuma rolagem horizontal em 375 px, com a categoria de 40 caracteres e o valor de R$ 1.250.000,00 na tela;
  - a área ativa marcada na lateral e na barra inferior;
  - Tab percorre as quatro áreas e o **+**, com foco visível;
  - com `prefers-reduced-motion`, nenhuma transição;
  - console sem erro.
- [x] **Step 6: commit** (`feat(casca): lateral no computador, barra inferior no celular, e o tema futurístico fora`).

---

### Task 10: entrar e criar conta

**Files:**
- Modify: `src/web/app.js:741-800` (`telaDeEntrada`), `src/web/casca.css` (a tela de entrada)
- Create: `infra/galeria/dados/auth-estado-login.json`, `infra/galeria/dados/auth-estado-cadastro.json`

**Interfaces:**
- Consumes: `cartao`, `botaoAcao` (Task 5); `marcaY` (Task 7).
- Produces: a mesma `telaDeEntrada({ criar })`, redesenhada. Textos: título "Entre na sua conta" ou "Crie a sua conta"; botão "Entrar" ou "Criar conta e entrar"; a frase "Esta é a conta dona do app. A senha protege os seus dados nesta máquina." sai. Os nomes dos campos (`email`, `nome`, `senha`), o `autocomplete` e o envio para `/api/auth/login` e `/api/auth/registrar` não mudam.

- [x] **Step 1: teste que falha**, em `tests/local.test.mjs`

```js
test('ENTRADA — a tela de login não fala mais do app local', () => {
  const app = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'app.js'), 'utf8');
  assert.ok(!/nesta máquina/.test(app), 'o texto do tempo do app local continua na tela de entrada');
  assert.match(app, /Entre na sua conta/);
  assert.match(app, /Crie a sua conta/);
});
```

- [x] **Step 2: rodar e ver falhar.**
- [x] **Step 3: redesenhar a tela de entrada.** A galeria ganha o parâmetro `?auth=login` e `?auth=cadastro`, que troca a resposta de `/api/auth/estado`.
- [x] **Step 4: rodar e ver passar**, e ver as duas telas na galeria em 375 px e 1280 px.
- [x] **Step 5: commit** (`feat(casca): entrar e criar conta na identidade nova`).

---

### Task 11: fechar a parte 1

**Files:**
- Modify: `README.md` (a seção que descreve o front e as fontes), `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md` (o valor final de `--tomate-texto`, se mudou)

- [x] **Step 1: medir o banco.** Run: `node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/conexao.test.mjs`. Expected: `fail 0`, smoke abaixo de 3 s.
- [x] **Step 2: suíte inteira, em segundo plano.** Run: `npm test`. Expected: `fail 0`.
- [x] **Step 3: conferir os portões.** `git diff master -- package.json` vazio; `git status` sem `docs/ANDAMENTO-FASE-T.md` no índice; nenhum arquivo em `src/web/` fora do mapa de `rotas.mjs`.
- [x] **Step 4: atualizar o README e commitar.**
- [x] **Step 5: mostrar ao dono** a casca e as telas de entrada pela galeria, e só então escrever o plano da parte 2 (Resumo e a folha do "+").

**Execução concluída em17/11/2026**, na branch `redesenho/parte-1`.
Suíte final994/994; evidências, revisão e decisões em
`docs/superpowers/execucoes/2026-11-17-redesenho-1.md`.
