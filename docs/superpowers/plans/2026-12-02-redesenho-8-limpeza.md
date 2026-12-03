# Parte 8 · Plano de implementação (Limpeza)

> Executar com `superpowers:executing-plans`, seguindo as tarefas em ordem e registrando os resultados.

**Objetivo** — Fechar a etapa 10 do desenho: tirar do app o que a seção 8 lista e que ainda existe, reescrever para o estado novo os portões que exigiam o antigo e atualizar o README.

**Arquitetura** — O inventário em `20015d3` mostra que `hud.js`, `substrato.js`, `som.js`, os dois arquivos do Three, as fontes Chakra Petch, Space Grotesk e JetBrains Mono e o seletor de cor da marca em Ajustes já saíram nas Partes 1 e 2 (`e7dba51`, `ea7a147`, `688baab`), e os portões `CASCA`, `FONTES` e `MARCA` já foram reescritos. Restam: `motion.js`, `gsap.js`, `anime.js`, `anim.js` e `tests/anim.test.mjs`; as `<script>` de `index.html` e `admin.html`; as entradas de `vendor/LICENCAS.md`, inclusive as notas sobre o Three; o CSS morto do seletor de cor (`.cores`, `.cor`); os nomes das famílias antigas nas pilhas de `estilo.css`; os portões `VENDOR` de `tests/local.test.mjs`; o README. `componentes.js` e `app.js` deixam de importar `anim.js`: o valor aparece pronto, a barra recebe a largura final, e modal e aviso entram por animação de CSS curta, que `base.css` já anula com movimento reduzido.

**Tecnologia** — HTML, CSS e módulos ESM nativos. Node Test e galeria de desenvolvimento com Chromium.

**Desenho** — [Identidade e UX](../specs/2026-11-17-redesenho-identidade-e-ux-design.md), seções 3, 5.2, 5.3, 8, 9 e 10.

## Restrições

Base `20015d3`. Preservar as Partes 1 a 7, os atalhos legados (`N`, `/`, rotas antigas), schema, regras financeiras, CSP e a dependência única `pg`. O servidor só perde as entradas de estáticos de `anim.js` e das três bibliotecas. Sem `<style>`, atributo `style` ou script inline; estilo dinâmico só por classe ou CSSOM. Movimento só por transição ou animação de CSS de 150 a 200 ms, e nada com movimento reduzido. Os portões são reescritos, não apagados. Commits locais de arquivos nomeados. N-3/N-4, N-6, login real no preview, revogação no logout, foco após 401 em Desativar e D-7 ficam fora.

## Foco da revisão

- Modal sem biblioteca: abre, recebe o foco no primeiro campo, Esc e Cancelar fecham e devolvem o foco à origem, inclusive no painel do operador.
- Aviso sem biblioteca: aparece, é anunciado por `aria-live`, sai sozinho e não fica preso no DOM com movimento reduzido.
- Número monetário: `heroValor()` e `kpi({ centavos })` mostram o valor formatado final já no primeiro quadro, sem contagem.
- `barra()` continua com a largura final por CSSOM (`style.width`), não por atributo.
- Nenhuma requisição a `/vendor/*` e nenhum global `Motion`, `gsap` ou `anime` no app ou no painel.

## Tarefa 1 · As bibliotecas de animação saem

**Arquivos:** remover `src/web/anim.js`, `src/web/vendor/{motion,gsap,anime}.js`, `tests/anim.test.mjs`; modificar `src/web/componentes.js`, `src/web/app.js`, `src/web/index.html`, `src/web/admin.html`, `src/web/base.css`, `src/web/estilo.css` (aviso saindo), `src/http/rotas.mjs` (estáticos), `src/web/vendor/LICENCAS.md`, `tests/local.test.mjs`, `README.md`, `docs/decisoes.md` (nota de superação no ADR-0030); criar `infra/galeria/conferir-parte-8.mjs`.

**Produz:** `componentes.js` sem import de `anim.js`, com `movimentoReduzido(): boolean` local (lê `matchMedia('(prefers-reduced-motion: reduce)')` a cada chamada) para `decodificar()`. Classes de animação: `.modal`, `.modal__caixa` e `.aviso-flutuante` com `@keyframes` de 180 ms em `base.css`; `.aviso-flutuante.saindo` com transição de 180 ms, e `aviso()` remove o nó 180 ms depois de pôr `saindo`.

- [ ] Reescrever os portões `VENDOR` de `tests/local.test.mjs` para o estado novo: (a) `VENDOR — nenhuma biblioteca de terceiro em JavaScript`: `src/web/vendor/` não tem `.js`, `LICENCAS.md` não cita `motion`, `gsap`, `anime` nem `three`, e continua declarando Fraunces, Source Sans 3 e a OFL; (b) `VENDOR — o app e o painel só carregam os próprios módulos`: em `index.html` e `admin.html` a única `<script>` é `type="module"` com `src` `/app.js` ou `/admin.js`, nenhum `src`/`href` aponta para fora, `rotas.mjs` não registra `/vendor/` nem `anim.js`, nenhum módulo de `src/web` importa `./anim.js` nem lê `globalThis.Motion|gsap|anime`. Manter `PRIMITIVAS_DE_REDE` só se ainda tiver consumidor; tirar o comentário órfão sobre o Three acima de `CASCA`.
- [ ] Escrever `infra/galeria/conferir-parte-8.mjs` no formato `async (page, pastaCapturas, base) => resultados`. Em 375 × 900 e 1280 × 900, claro e escuro, com movimento reduzido: nenhuma requisição a `/vendor/`, `typeof Motion/gsap/anime === 'undefined'`, nenhum erro de console; Resumo com o valor do cartão principal igual ao formatado no primeiro quadro; `N` abre a folha do + com foco no valor, Esc fecha e devolve o foco; o modal de uma tela legada (Nova conta em Contas e cartões) abre, Tab circula dentro, Esc fecha; um aviso aparece em `.avisos` e some sozinho; sem overflow horizontal. Capturas `NN-passo-LARGURA-TEMA.png`.
- [ ] Rodar `node --test tests/local.test.mjs` e o roteiro e ver as falhas esperadas (vendor com `.js`, `<script src="/vendor/…">`, requisições a `/vendor/`).
- [ ] Remover os arquivos; tirar as `<script>` de vendor e o comentário de `admin.html`; tirar `anim.js` e o laço de vendor de `rotas.mjs`; em `componentes.js`, `heroValor` e `kpi` escrevem `formatar(centavos)` direto, `barra` usa `preenchida.style.width`, `modal` e `aviso` sem `anim.*`, `decodificar` usa `movimentoReduzido()`, comentários que citam `anim.contar` corrigidos; em `app.js`, sair `surgir` e `crescer`. `LICENCAS.md` fica só com a seção de fontes. README: linha de `anim.test.mjs` sai da tabela de suítes; a seção de bibliotecas de front diz que não há nenhuma; a árvore mostra `vendor/` só com `LICENCAS.md`.
- [ ] Rodar `node --test tests/local.test.mjs tests/identidade.test.mjs tests/galeria.test.mjs tests/pecas.test.mjs tests/casca.test.mjs` e o roteiro da Parte 8 até verde.
- [ ] Commit local com os arquivos nomeados (`git rm` nos removidos).

## Tarefa 2 · Resíduos do tema antigo

**Arquivos:** modificar `src/web/estilo.css`, `src/web/admin.js` (comentário do cabeçalho), `tests/local.test.mjs`.

- [ ] Estender os portões: `FONTES` passa a reprovar `Chakra Petch`, `Space Grotesk` e `JetBrains Mono` em qualquer `.css`, `.html` ou `.js` de `src/web` (fora `vendor/`) e corrige as mensagens ("10 .woff2", "duas fontes"); `MARCA` passa a reprovar os seletores `.cores` e `.cor` em `src/web/*.css` (a identidade tem uma cor só). Ver falhar.
- [ ] Em `estilo.css`, as pilhas `--fonte-titulo`, `--fonte-ui` e `--fonte-mono` apontam para `var(--letra-destaque)` e `var(--letra-texto)`; sai o bloco "Seletor de cor da marca". Em `admin.js`, o cabeçalho deixa de falar do substrato animado.
- [ ] Rodar os testes focados da Tarefa 1 até verde e o roteiro da Parte 8.
- [ ] Commit local com os arquivos nomeados.

## Tarefa 3 · Regressões, suíte e registro

- [ ] Rodar as regressões de navegação e das Partes 2 a 8 na galeria e os testes focados de front-end e administração. Guardar logs, capturas e pranchas em `.superpowers/evidencias-parte-8/`.
- [ ] Revisar o diff desde `20015d3`: servidor só com estáticos, sem dependência nova, CSP intacta, arquivos do dono intactos.
- [ ] Em checkout isolado do código commitado, rodar `node --test tests/conexao.test.mjs` (restaurar `qogpfhaeqlgznkrwanjl` se pausado e repetir; se `ENOTFOUND`, conferir a resolução do nome e repetir) e depois `npm test`. Registrar totais, duração, saída e commit.
- [ ] Registrar em `docs/superpowers/execucoes/2026-12-02-redesenho-8.md`, atualizar `docs/RETOMADA.md`, marcar este plano e commitar só os arquivos nomeados.
