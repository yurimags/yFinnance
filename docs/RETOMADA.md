# Retomada: estado de 17/11/2026

## Estado

- Projeto 1, voltar a funcionar: fechado na sessão anterior.
- Projeto 2, redesenho: parte 1 concluída em `redesenho/parte-1`,
  com suíte final 994/994 depois das correções da revisão.
- Base da branch: `master` em `f20efa7`. A master local tem 38 commits ainda
  não enviados em relação a `origin/master`. A branch do redesenho também é local.
- Não houve push, deploy ou merge. A master não recebeu commits desta sessão.
- `docs/ANDAMENTO-FASE-T.md` continua com as alterações não commitadas do dono.
  Não foi tocado nem entrou no índice. Os outros arquivos dele foram preservados.
- As duas execuções completas passaram 994/994, sem skips. O banco de dev
  `qogpfhaeqlgznkrwanjl` está ativo; os smokes ficaram abaixo de um segundo.

## O que a parte 1 entrega

Identidade B1 aprovada: tokens, contraste AA, fontes locais Fraunces e Source
Sans 3, peças reutilizáveis e marca nova. Tema claro como padrão, com escuro e
seguir o sistema em Mais > Aparência, respeitando a preferência antiga.

Quatro áreas: Resumo, Lançamentos, Planos e Mais. Lateral em computador,
barra inferior no celular, botão + e atalhos de teclado. Favoritos antigos
continuam funcionando. O conteúdo das telas anteriores segue adaptado dentro
da casca nova; ele ainda será reconstruído nas próximas partes.

Login e cadastro foram redesenhados. HUD, malha 3D, som e os arquivos Three
saíram. A galeria usa componentes e telas reais com respostas inventadas,
sem banco nem gravação, em `http://127.0.0.1:8750/galeria/pecas.html`.
Subir com `node infra/galeria/servidor.mjs` ou a configuração `galeria`.

A revisão independente encontrou quatro problemas importantes, corrigidos:
acesso permanente a Relatórios/Assinaturas, ordenação no celular, navegação
com respostas atrasadas e link Pular para o conteúdo. A regressão de navegador
está em `infra/galeria/conferir-navegacao.mjs`, sem dependência nova no projeto.

Ajustes também passou a tratar a resposta real de backups indisponíveis,
que antes quebrava a tela. Nenhuma regra financeira ou schema foi alterado.

## Próximo passo

A casca e as telas de entrada já foram mostradas ao dono pela galeria e por
capturas, antes da escrita de:

`docs/superpowers/plans/2026-11-17-redesenho-2-resumo-e-lancamento.md`

Esse plano cobre o Resumo nos quatro períodos e a folha do +, incluindo a
sugestão de categoria por GET e a chave de idempotência do lançamento simples.
Ainda não foi implementado. A próxima branch precisa incluir os commits da
parte 1; não começar da master sem antes integrar essa base com autorização.
O método preservado é executing-plans, nesta sessão, sem reabrir o desenho.

Registro da execução e decisões:
`docs/superpowers/execucoes/2026-11-17-redesenho-1.md`.

## Menores deixados pela revisão

- 31 rótulos do gráfico de barras se sobrepõem no celular. A Task 1 da parte 2
resolve isso antes de usar o gráfico no Resumo novo.
- O inventário inicial de `src/web/vendor/LICENCAS.md` ainda menciona Three,
embora a seção de licença e os arquivos tenham saído. Corrigir na limpeza.
- A consulta do contador antigo de pendências ainda acontece, sem indicador
correspondente na casca. Retirar ou religar um indicador útil na limpeza.

## O que não tocar e pendências do dono

- Não tocar em `docs/ANDAMENTO-FASE-T.md` nem incluir seus arquivos no índice.
- Não usar `git add -A`; commits só com arquivos nomeados e sem atribuição ao Claude.
- Não fazer push, deploy ou merge na master sem pedido.
- Login real no preview `https://yfinnance-preview.vercel.app` continua pendente;
a galeria não substitui essa conferência e não muda a exigência de HTTPS.
- D-7 e N-3 a N-7 da auditoria continuam pendentes até suas implementações
específicas. N-5 simples está planejado na parte 2; N-7 pertence ao painel.
- Os59 achados Médios/Baixos e as oito observações da revisão anterior seguem
em `docs/auditoria/13-triagem.md` e no histórico. Não foram misturados ao redesenho.
- Plano pago do Supabase antes de vender; Meta Business e produto de teste
no Stripe continuam a cargo do dono. Projetos 3 a5 ainda não começaram.

## Resíduos locais

- No banco de dev permanece o assinante sintético `dev-conferencia-local`,
da sessão anterior. Não foi removido.
- A galeria é servida somente em loopback e fica fora do output do Vercel.
Mutações, inclusive refresh, retornam405; não há login real nela.
- Capturas da parte 1 estão em `.superpowers/pecas-*.png`, `casca-*.png` e
`entrada-*.png`. Logs finais ficam em `.superpowers/evidencias-parte-1/`.
- Os mockups aprovados continuam em `.superpowers/brainstorm/`, locais.

A remoção recursiva dos temporários da execução foi bloqueada pela revisão
automática de aprovação (blocked by policy). O workspace em
`.superpowers/sdd/2026-11-17-redesenho-1-fundacao-e-casca/` e os artefatos em
`.playwright-mcp/` foram mantidos; os logs finais também estão preservados.
