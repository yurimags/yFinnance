# Estado atual — execução de 07/12/2026

O registro único atual é [EXECUCAO-LANCAMENTO-2026-12-07.md](EXECUCAO-LANCAMENTO-2026-12-07.md).
O candidato consolida main e v2; produção não deve ser considerada atualizada
pelos relatos históricos abaixo. As evidências e pendências de liberação estão
no registro único. O conteúdo anterior foi preservado como histórico.

# Retomada em 06/12/2026

## Redesenho v2 (Azul meia-noite)

- Branch local `redesenho/v2`, criada a partir de `redesenho/parte-8`
  (`579dd2a`), no worktree `.worktrees/v2` dentro de `C:\financas`.
- Nova identidade de app de banco: azul meia-noite `#0c2279`, Plus Jakarta
  Sans, cartões de 24 px, pílulas, atalhos redondos, movimento com mola e o
  olho que esconde os valores. Áreas renomeadas para Início, Extrato,
  Planejar e Perfil (endereços antigos continuam valendo).
- Especificação: `docs/superpowers/specs/2026-12-06-redesenho-v2-azul-meia-noite.md`.
  Registro: `docs/superpowers/execucoes/2026-12-06-redesenho-v2.md`.
- Galeria: 440/440 nas oito conferências. Testes de front sem banco: 126/126.
  A suíte completa com banco precisa ser rodada no computador do dono.
- Sem push, deploy ou merge.

## Estado

- Projeto 1, voltar a funcionar: fechado.
- Projeto 2, redesenho: parte 1 em `redesenho/parte-1`; parte 2 concluída em
  `redesenho/parte-2`, criada a partir da parte 1 em `d82c3e2`.
- A Parte 3 foi concluída em `redesenho/parte-3`, criada a partir da Parte 2
  em `83023a6`. As correções finais estão em `5c8818e`. A suíte completa da
  branch, rodada em checkout isolado, passou 1.070/1.070, com zero falhas e
  zero skips.
- A Parte 4 foi concluída em `redesenho/parte-4`, criada a partir da Parte 3
  em `1c06106`. O código final está em `36084bd`. A suíte completa no
  checkout isolado passou 1.076/1.076, com zero falhas e zero skips.
- A Parte 5 foi concluída em `redesenho/parte-5`, criada a partir de
  `519c4d9` da Parte 4. O código validado está em `e0081b1`. A suíte
  completa em checkout isolado passou 1.080/1.080, com zero falhas
  e zero skips.
- A Parte 6 foi concluída em `redesenho/parte-6`, criada a partir de
  `3c748ee` da Parte 5. O código validado está em `1d40564`. A suíte
  completa em checkout isolado passou 1.083/1.083, com zero falhas
  e zero skips.
- A Parte 7 foi concluída em `redesenho/parte-7`, criada a partir de
  `c2a4685` da Parte 6. O código validado está em `4cc1c24`. A suíte
  completa em checkout isolado passou 1.091/1.091, com zero falhas
  e zero skips.
- A Parte 8 (Limpeza, etapa 10) foi concluída em `redesenho/parte-8`,
  criada a partir de `20015d3` da Parte 7. O código validado está em
  `d59df93`. A suíte completa em checkout isolado passou 1.083/1.083, com zero falhas e zero skips. O
  total cai em 8 porque `tests/anim.test.mjs` saiu.
- As branches do redesenho são locais. A master local tem 38 commits
  a mais que `origin/master`. Não houve push, deploy ou merge.
- `docs/ANDAMENTO-FASE-T.md` continua com as alterações não commitadas do dono.
  Não foi tocado nem entrou no índice. Os outros arquivos dele foram preservados.
- O banco de dev `qogpfhaeqlgznkrwanjl` respondeu na Parte 8 sem
  restauração. O teste de conexão passou 6/6, com smoke em 271,94 ms antes
  da suíte final. Não houve `ENOTFOUND` nesta parte.

## O que a parte 2 entrega

Resumo nos quatro períodos (Dia, Semana, Mês, Ano), com selo de orçamento só
em Mês, saldo só quando o período contém hoje, gráfico com eixo legível,
"Para onde foi", últimos lançamentos, convite do WhatsApp e "Ver mais análises"
com o período levado para Relatórios.

Folha do + para criar e editar: valor grande, descrição, categoria sugerida por
`GET /api/categorias/sugerir` (rota nova, só leitura), "Mais opções" recolhido,
chave de idempotência por abertura e reenvio idêntico depois de resposta
incerta (N-5 do lançamento simples fechado no cliente).

Registro completo, evidências e decisões:
`docs/superpowers/execucoes/2026-11-17-redesenho-2.md`.

## O que a Parte 3 entrega

Lançamentos em quatro abas: Tudo, Faturas, Importar e Conferir. A lista tem
busca e filtros, agrupa por dia, mostra o canal do assistente e abre a folha de
edição da Parte 2. A seleção em lote fica no computador. Conferir permite
confirmar, revisar ou descartar pendências do assistente. O contador reaparece
na aba e no link de Lançamentos.

As três correções da revisão cobrem ordenação pela data de caixa, rótulos da
prévia de importação e retorno de foco no teclado. Galeria final com 73/73 na
Parte 3, 45/45 na Parte 2 e 5/5 na navegação. Resultados, capturas e achados
adiados estão em `docs/superpowers/execucoes/2026-11-17-redesenho-3.md`.

## O que a Parte 4 entrega

Planos mostra o orçamento do mês por categoria, com gasto, planejado, saldo
acumulado quando existe e estouro em tomate com texto. Contas fixas e
assinaturas mostram o total do mês e as próximas datas disponíveis.
Parcelas a vencer aparecem agrupadas por mês, com subtotais e acesso ao
detalhe. Os formulários e atalhos legados continuam disponíveis.

Testes focados 106/106. Regressões de navegador com 5/5 na navegação, 45/45 na
Parte 2, 73/73 na Parte 3 e 38/38 na Parte 4. A suíte completa passou
1.076/1.076 na versão isolada. O registro e as capturas estão em
`docs/superpowers/execucoes/2026-11-17-redesenho-4.md`.

## O que a Parte 5 entrega

Mais oferece Contas e cartões, Categorias, Conectar o WhatsApp, Minha
assinatura do yFinnance, Meus dados, Aparência e Sair. Reaproveita o estado
do assistente do Telegram, o portal de cobrança, as telas de Contas e
Categorias e a preferência de tema. Meus dados baixa o JSON, oferece a
exportação de retenção para contas canceladas e exige confirmação digitada
para a exclusão quando a API a permite. Sair encerra o acesso do navegador.

Os testes focados passaram 124/124. As regressões de navegador passaram 5/5
na navegação, 45/45 na Parte 2, 73/73 na Parte 3, 38/38 na Parte 4 e 48/48 na
Parte 5. As evidências estão em
`docs/superpowers/execucoes/2026-11-17-redesenho-5.md`.

## O que a Parte 6 entrega

O primeiro acesso guia a criação da primeira conta, abre a folha do + para
um gasto de hoje e apresenta o convite do WhatsApp. Cada passo pode ser
pulado. A jornada termina no Resumo, onde o gasto já aparece. O progresso
é guardado por assinante neste navegador. As telas vazias oferecem a ação
adequada aos dados e aos filtros disponíveis.

Os testes focados passaram 127/127. A galeria passou 5/5 na navegação,
45/45 na Parte 2, 73/73 na Parte 3, 38/38 na Parte 4, 48/48 na Parte 5 e
77/77 na Parte 6. Os resultados e as capturas estão no
[registro de execução da Parte 6](superpowers/execucoes/2026-12-02-redesenho-6.md).

## O que a Parte 7 entrega

O painel do operador usa os tokens e a forma de B1, com topo `noite`, entrada
no desenho do app e o tema do sistema. A estrutura e os fluxos não mudaram. As
tabelas do painel voltaram a ter cabeçalho e rótulos no celular. A lista de
operadores oferece Desativar com confirmação só para outro operador ativo,
pela rota existente, o que fecha o N-7. A confirmação trava a saída enquanto o
pedido está em voo e mostra a recusa do servidor dentro dela.

Os testes focados passaram 185/185. A galeria passou 5/5 na navegação,
45/45 na Parte 2, 73/73 na Parte 3, 38/38 na Parte 4, 48/48 na Parte 5,
77/77 na Parte 6 e 103/103 na Parte 7. Os resultados e as capturas estão no
[registro de execução da Parte 7](superpowers/execucoes/2026-12-02-redesenho-7.md).

## O que a Parte 8 entrega

A Limpeza fecha as dez etapas do desenho. `motion`, `gsap`, `anime`,
`anim.js` e `tests/anim.test.mjs` saíram; `index.html` e `admin.html`
carregam só o próprio módulo, e o mapa de estáticos não serve mais
`/vendor/` nem `anim.js`. O número aparece pronto, a barra recebe a largura
final, e modal e aviso entram por animação de CSS de 180 ms, anulada com
movimento reduzido. `LICENCAS.md` ficou só com as fontes, sem o Three. As
pilhas de fonte antigas e o CSS do seletor de cor saíram. Os portões
`VENDOR`, `FONTES` e `MARCA` exigem o estado novo, e o README e o ADR-0030
foram atualizados. HUD, substrato, som, Three, os arquivos das fontes antigas
e a escolha de cor já tinham saído nas Partes 1 e 2.

Os testes focados passaram 191/191. A galeria passou 5/5 na navegação,
45/45 na Parte 2, 73/73 na Parte 3, 38/38 na Parte 4, 48/48 na Parte 5,
77/77 na Parte 6, 103/103 na Parte 7 e 51/51 na Parte 8. Os resultados e as
capturas estão no
[registro de execução da Parte 8](superpowers/execucoes/2026-12-02-redesenho-8.md).

## Próximo passo

As dez etapas do [desenho aprovado](superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md)
estão feitas. Falta fechar o Projeto 2: a conferência com login real no
preview HTTPS (seção 9) e a decisão do dono sobre levar a ponta local de
`redesenho/parte-8` para a `master`. Ambos aguardam pedido do dono. A base é
o checkout isolado `C:/Users/yuri_/.codex/worktrees/redesenho-parte-8/financas`.

Em 03/12/2026 ficaram prontos, sem execução, o
[plano de integração e a lista priorizada dos menores](superpowers/execucoes/2026-12-03-fechamento-projeto-2.md)
e o [roteiro da conferência no preview](conferencia-preview-redesenho.md).
A `master` é ancestral da Parte 8, então o merge não tem conflito. O deploy
deve sair de um worktree novo, porque `.vercelignore` não exclui `.env` nem
`.superpowers/`.

Ainda em 03/12/2026, com o sim do dono, saiu o deploy de preview de `14a5e5d`,
a partir do worktree limpo `C:/Users/yuri_/.codex/worktrees/preview-redesenho`
(sem `.env` nem `.superpowers/`): `https://yfinnance-9inf27gv5-yurimags21.vercel.app`,
`dpl_7MGeSbJq68cNxn5SJUMZhfpmZAwx`, `READY`, `target` preview. Fumaça na URL
nova: `/`, `/admin`, `/app.js` e `/planos.js` 200; `/vendor/gsap.js` e
`/anim.js` 404; cada página carrega só o próprio módulo; CSP e HSTS presentes.
A API responde 403 "header Host não permitido" nesse endereço, porque
`YF_HOSTS` só aceita o alias; isso prova que a função sobe (10,5 s na partida
a frio), e a fumaça da API fica para depois do alias. O alias
`yfinnance-preview.vercel.app` **não foi mudado** e aponta para
`yfinnance-3f1abzouc-yurimags21.vercel.app` (25/08/2026), que é o ponto de
volta. O preview não tem `ADMIN_SENHA_HASH`; o painel depende de um operador
já existente no banco. O Vercel injeta o script da barra de comentários
(`vercel.live/.../feedback.js`) nos previews, e a CSP `script-src 'self'` o
recusa: espera-se esse erro de console só no preview.

Com novo sim do dono, o alias passou a apontar para o deploy novo
("Success! https://yfinnance-preview.vercel.app now points to
yfinnance-9inf27gv5-yurimags21.vercel.app"). Fumaça pelo alias: `/api/saude`
200 `{ok:true}` (10,3 s, partida a frio); `/api/auth/estado` 200
`{precisa_criar_conta:false, exige_login:true}`; `/api/auth/eu` 200 sem
usuário; `/api/admin/eu` 401 sem sessão; `GET /api/categorias/sugerir` 401
sem login; `/`, `/admin`, `/resumo.js`, `/mais.js`, `/primeiro-acesso.js` e
`/admin.css` 200; `/vendor/gsap.js` e `/anim.js` 404. Falta a conferência com
login real, pelo [roteiro](conferencia-preview-redesenho.md).

A conferência com login real começou em 03/12/2026 e parou num bloqueador.
O preview serve o assinante `preview` (schema `tenant_preview` no banco de dev
`qogpfhaeqlgznkrwanjl`), que tinha só um usuário de exemplo de 25/08/2026. A
conta do dono existia em `tenant_dev-login-local`. Com o sim do dono, o
usuário dele foi inserido em `tenant_preview.usuarios` (`usuario_id` 2),
copiando e-mail e hash da conta local, sem manusear a senha. O assinante está
vazio, e o primeiro acesso abriu. A entrada ficou ok (E-01).

**Bloqueador P0:** o segredo do token de acesso é sorteado por instância
(`src/dominio/auth.mjs:43`), e uma instância nova recusa o token da outra com
401 "sessão expirada". Medição, causa e saída estão no
[fechamento](superpowers/execucoes/2026-12-03-fechamento-projeto-2.md).
Nada além do usuário foi gravado no preview. A conferência retoma depois da
correção, de um deploy novo e do alias.

A correção foi feita em 03/12/2026 (`094935d`): o segredo vem de
`YF_SEGREDO_ACCESS`, obrigatória no Vercel, e a suíte completa passou
1.092/1.092. A variável foi criada no Preview e na Production, e o alias
aponta para `yfinnance-fmer68ofi-yurimags21.vercel.app`.

A primeira rodada da conferência cobriu entrada, primeiro acesso, Resumo,
Lançamentos, Planos e Mais, em 1280 e 375 px, claro e escuro, sem erro de
sessão. Ficaram três achados novos (lentidão de 13 a 14 s por tela com a
função em `iad1`, troca de tela sem carregamento e Importar sem envio de
arquivo) e o painel do operador, que espera a senha do operador. Detalhes na
seção 9 do [roteiro](conferencia-preview-redesenho.md). No assinante
`preview` ficaram a "Conta teste" e o gasto de R$ 1,00.

A lentidão foi corrigida em seguida (`e8ff22d`): a função passou a rodar em
`gru1`, ao lado do banco, e as telas caíram de cerca de 14 s para 0,4 a
1,1 s. O alias aponta para `yfinnance-c2cu7bfdw-yurimags21.vercel.app`, e o
ponto de volta anterior é `yfinnance-fmer68ofi-yurimags21.vercel.app`.

## Pendências que continuam

- **Parcelamento sem idempotência (N-3/N-4).** `/api/parcelamentos` não aceita
  chave; a folha pede conferência antes de lançar de novo, mas uma resposta
  perdida ainda pode duplicar parcelas. Correção é de servidor.
- Login real no preview `https://yfinnance-preview.vercel.app` continua pendente;
  a galeria não substitui essa conferência e não muda a exigência de HTTPS.
- D-7 continua decisão do dono. N-6 da auditoria continua pendente. N-7 foi
  fechado na Parte 7.
- Menor adiado da Parte 7: depois de um 401 durante a confirmação de
  Desativar, o foco vai para o conteúdo e não para o campo de e-mail.
- O logout encerra o acesso do navegador. A rota existente limpa o cookie
  antes de aguardar a revogação no banco. A revisão da Parte 5 registrou essa
  pendência de servidor.
- Sete achados menores da Parte 3 ficaram adiados. Os detalhes estão no
  registro de execução da Parte 3.
- Menores adiados da parte 2: erro de exclusão não anunciado dentro da folha;
  "Ver mais análises" usa o regime e a conta de Relatórios; o Resumo volta ao
  período atual depois de salvar; "Ver todas" inclui entradas; regressão sem
  medição automática de overflow; pílula sem `aria-controls`.
- D-4: o GSAP saiu do código na Parte 8. Fechar ou não a decisão da licença
  comercial continua com o dono.
- Menores achados na Parte 8, anteriores a ela: Esc no modal Nova conta não
  devolve o foco ao botão (`botao()` se desabilita antes de `modal()` guardar
  a origem); o modal Nova conta mostra "null" no fim (`formularioConta` passa
  `null` a `corpo.append`); a 375 px o aviso fica sobre a barra inferior.
- Menores da revisão da Parte 8: `heroValor()` sem chamador e com R$ 0,00
  para valor ausente; a folha do + sem a transição curta da seção 5.3; o
  roteiro não abre modal do painel nem empilha avisos; `infra/galeria/servidor.mjs`
  ainda percorre `vendor/`; a parte JS do portão `MARCA` não pega `class` em
  template literal.
- A descrição digitada vai na URL do GET de sugestão (decisão da spec). Considerar
  na retenção de logs.
- Os achados Médios/Baixos e as observações da revisão anterior seguem em
  `docs/auditoria/13-triagem.md`. Plano pago do Supabase, Meta Business e produto
  de teste no Stripe continuam a cargo do dono. Projetos 3 a 5 não começaram.

## O que não tocar

- Não tocar em `docs/ANDAMENTO-FASE-T.md` nem incluir os arquivos do dono no índice.
- Não usar `git add -A`; commits só com arquivos nomeados e sem atribuição ao Claude.
- Não fazer push, deploy ou merge na master sem pedido.

## Resíduos locais

- No banco de dev permanece o assinante sintético `dev-conferencia-local`.
- A galeria é servida só em loopback, fica fora do output do Vercel e recusa
  toda mutação com 405.
- Capturas: parte 1 em `.superpowers/pecas-*.png`, `casca-*.png`,
  `entrada-*.png`; parte 2 em `.superpowers/resumo-*.png` e `folha-*.png`.
- Capturas da Parte 3 em `.superpowers/lancamentos-*.png` e pranchas nas
  evidências em `.superpowers/evidencias-parte-3/abas-*.png`.
- Capturas e logs da Parte 4 em `C:/financas/.superpowers/evidencias-parte-4/`.
- Capturas e logs da Parte 5 em `C:/financas/.superpowers/evidencias-parte-5/`.
- Capturas e logs da Parte 6 em
  `C:/Users/yuri_/.codex/worktrees/redesenho-parte-6/financas/.superpowers/evidencias-parte-6/`.
- Capturas e logs da Parte 7 em
  `C:/Users/yuri_/.codex/worktrees/redesenho-parte-7/financas/.superpowers/evidencias-parte-7/`.
  O checkout de validação `C:/Users/yuri_/.codex/worktrees/validacao-parte-7/financas`
  ficou em `4cc1c24`.
- Capturas e logs da Parte 8 em
  `C:/Users/yuri_/.codex/worktrees/redesenho-parte-8/financas/.superpowers/evidencias-parte-8/`.
  O checkout de validação `C:/Users/yuri_/.codex/worktrees/validacao-parte-8/financas`
  ficou em `d59df93`.
- Ledgers de execução em `.superpowers/sdd/` (ignorados pelo git). O da parte 1
  foi mantido porque a remoção recursiva foi bloqueada pela política automática.
