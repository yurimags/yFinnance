# Parte 7 · Plano de implementação

> Executar com `superpowers:executing-plans`, seguindo as tarefas em ordem e registrando os resultados.

**Objetivo** — Aplicar B1 ao painel do operador sem mudar a estrutura dele e entregar Desativar com confirmação na lista de operadores (N-7).

**Arquitetura** — `admin.html` passa a carregar os tokens (`base.css`), a ponte das classes antigas (`ponte.css`) e uma folha própria pequena (`admin.css`) para topo, entrada e lista de operadores. A regra de quem pode ser desativado fica num módulo puro (`admin-dados.js`), testável em Node e importado por `admin.js`. A ação chama a rota existente `POST /api/admin/admins/:id/desativar`.

**Tecnologia** — HTML, CSS e módulos ESM nativos. Node Test e galeria de desenvolvimento com Chromium, com as rotas `/api/admin/*` simuladas por interceptação.

**Desenho** — [Identidade e UX](../specs/2026-11-17-redesenho-identidade-e-ux-design.md), seções 3, 5, 7.9 e 9.

## Restrições

Base `c2a4685`. Preservar B1, Partes 1 a 6, atalhos legados, schema, regras financeiras, CSP e a dependência única `pg`. O servidor só recebe as entradas de estáticos de `admin.css` e `admin-dados.js`. Sem `<style>`, atributo `style` ou script inline. Só `admin.js` chama `fetch` no painel. A sessão do operador continua só em memória. O painel segue o tema do sistema (`data-tema="sistema"`), porque roda no domínio raiz e não tem tela de preferências. Commits locais de arquivos nomeados. N-3/N-4, N-6, login real no preview, revogação no logout, D-7 e limpeza ficam fora.

## Foco da revisão

- O operador logado não vê Desativar na própria linha e lê "Você". O servidor recusa com 409 de qualquer forma.
- O último operador ativo não oferece Desativar. Se a lista mudou em outra aba, o 409 do servidor aparece dentro da confirmação, sem fechá-la.
- Operador já desativado não oferece a ação.
- A confirmação nomeia o e-mail, diz que o login fecha, que as sessões abertas caem e que o caminho de volta é criar outro operador. Esc e Cancelar não chamam a rota. Um duplo clique não envia duas vezes.
- Os cabeçalhos das tabelas do painel aparecem. Hoje `admin.js` passa `rotulo` e `tabela()` lê `titulo`, então os cabeçalhos e os rótulos do celular saem vazios.

## Tarefa 1 · Regra de desativação e testes

**Arquivos:** criar `src/web/admin-dados.js`, `tests/admin-painel.test.mjs`; modificar `src/http/rotas.mjs` (estáticos).

**Produz:** `podeDesativar(operador, eu, operadores) -> { pode: boolean, motivo: 'voce' | 'ultimo' | 'inativo' | null }` e `mensagemDesativar(operador) -> string`. Ids comparados com `Number()`; `ativo` chega 0/1.

- [x] Escrever `tests/admin-painel.test.mjs`: com dois ativos `{admin_id:1}` e `{admin_id:2}` e `eu = {admin_id:1}`, o 2 pode e o 1 tem motivo `voce`; com `eu` sendo `"1"` (string) o resultado é o mesmo; com um só ativo e outro inativo, o ativo alheio tem `ultimo` só quando é o único ativo; o inativo tem `inativo`. `mensagemDesativar` contém o e-mail e as frases "não consegue mais entrar", "sessões abertas" e "crie um operador novo". Acrescentar portões de texto: `admin.html` carrega `/base.css`, `/ponte.css`, `/admin.css`, declara `data-tema="sistema"` e `theme-color` `#14213d`, sem `<style>`, `style=` ou script inline; `admin.js` não contém `rotulo:` em colunas de tabela, chama `/api/admin/admins/${…}/desativar` com `POST` e não usa `localStorage` nem `sessionStorage`.
- [x] Rodar `node --test tests/admin-painel.test.mjs` e ver a falha por módulo ausente.
- [x] Implementar `admin-dados.js` e registrar `admin-dados.js` e `admin.css` em `rotas.mjs`.
- [x] Rodar o teste focado. Os portões de `admin.html` e `admin.js` continuam vermelhos até a Tarefa 2.

## Tarefa 2 · B1 no painel e Desativar

**Arquivos:** criar `src/web/admin.css`; modificar `src/web/admin.html`, `src/web/admin.js`; criar `infra/galeria/conferir-parte-7.mjs`.

**Consome:** `podeDesativar`, `mensagemDesativar`.

- [x] Escrever `infra/galeria/conferir-parte-7.mjs` no formato das partes anteriores (`async (page, pastaCapturas, base) => resultados`), simulando login, `GET /api/admin/admins`, `/assinantes`, `/planos`, `/auditoria`, ficha e `POST …/desativar` (sucesso com `sessoes_revogadas: 2`, depois 409). Conferir: cabeçalhos das tabelas preenchidos; Desativar só na linha alheia ativa; "Você" na própria; Esc e Cancelar sem chamada; confirmação com o e-mail; sucesso atualiza a linha para Desativado e avisa as sessões revogadas; 409 fica dentro da confirmação com foco preservado; sem overflow horizontal em 375 e 1280 px, claro e escuro; foco visível de 3 px; alvos de 44 px; movimento reduzido. Rodar e ver a falha.
- [x] `admin.html`: `data-tema="sistema"`, `theme-color` `#14213d`, favicon `?v=3`, folhas `fontes`, `estilo`, `base`, `ponte`, `admin`. Manter `motion.js` até a limpeza.
- [x] `admin.css`: topo em `noite` com a marca, nome em Fraunces e ações que quebram linha no celular; entrada no desenho da casca (marca, título em Fraunces, cartão, fundo `papel`); botões e pílulas legíveis no escuro; coluna de ação da lista de operadores.
- [x] `admin.js`: colunas com `titulo`; entrada no mesmo desenho do app; coluna de ações em Operadores com `botao('Desativar', …, { classe: 'botao--perigo botao--mini' })` quando `podeDesativar` permite, texto "Você" na própria linha; confirmação por `modal()` com `mensagemDesativar`, erro em `.campo__erro` com `role="alert"` dentro do modal, sucesso fecha, redesenha a lista e avisa `Operador desativado. N sessão(ões) encerrada(s).`. Fluxos de assinantes, ficha, trilha e criação de operador não mudam.
- [x] Rodar o roteiro da galeria e `node --test tests/admin-painel.test.mjs tests/admin.test.mjs tests/local.test.mjs tests/identidade.test.mjs tests/galeria.test.mjs` até verde. Revisar as capturas.
- [x] Commit local com os arquivos nomeados.

## Tarefa 3 · Regressões, suíte e registro

- [x] Rodar as regressões de navegação e das Partes 2 a 6 na galeria e os testes focados das partes anteriores. Guardar logs e capturas em `.superpowers/evidencias-parte-7/`.
- [x] Revisar o diff desde `c2a4685`: servidor só com estáticos, sem dependência, CSP intacta, arquivos do dono intactos.
- [x] Em checkout isolado do código commitado, rodar `node --test tests/conexao.test.mjs` (restaurar `qogpfhaeqlgznkrwanjl` se pausado e repetir) e depois `npm test`. Registrar totais, duração, saída e commit.
- [x] Registrar em `docs/superpowers/execucoes/2026-12-02-redesenho-7.md`, atualizar `docs/RETOMADA.md`, marcar este plano e commitar só os arquivos nomeados.
