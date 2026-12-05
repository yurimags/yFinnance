Retome o redesenho do yFinnance, Projeto 2, Parte 4 (Planos), no projeto `C:\financas`. Conclua a Parte 4 nesta sessão, sem pedir confirmação entre tarefas. A Parte 5 (Mais) fica para outra execução.

Antes de editar, leia nesta ordem:

1. `docs/RETOMADA.md`.
2. `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`, com atenção às seções 3, 5, 6.1, 7.4, 9 e 10.
3. `docs/superpowers/execucoes/2026-11-17-redesenho-3.md`.

Confira as branches, o HEAD, o status e os diffs locais. A base conhecida é `redesenho/parte-3` em `1c06106`, com a suíte isolada em 1.070/1.070, zero falhas e zero skips. A branch `redesenho/parte-4` parte da Parte 3. Preserve alterações locais e arquivos do dono. Use um checkout limpo para a Parte 4 se houver trabalho local no checkout principal. O worktree `validacao-parte-3` foi feito para testar o commit anterior.

Se ainda não houver plano da Parte 4 em `docs/superpowers/plans/`, use `superpowers:writing-plans` para escrevê-lo com base no desenho aprovado e nos contratos existentes. Depois, use `superpowers:executing-plans` para executar tarefa por tarefa até o fechamento.

Entregue a área `#/planos` com os três blocos da seção 7.4:

- **Orçamento do mês:** um cartão por categoria com gasto contra planejado e indicação de estouro em tomate com texto.
- **Contas fixas e assinaturas:** lista com próximo vencimento e total do mês.
- **Parcelas a vencer:** o que ainda cai nos próximos meses.

Reaproveite as APIs e os fluxos existentes. Preserve os atalhos legados de Orçamentos e Assinaturas, a identidade B1 e as Partes 1 a 3. Mantenha `abrirLancamento` para editar lançamentos. O servidor pode receber apenas registros dos novos arquivos estáticos. Preserve as rotas, regras financeiras, schema, CSP e a única dependência `pg`. Sem framework ou build.

Rode os testes focados, as regressões de navegação e das Partes 2 e 3 e a regressão de Planos. Reinicie a galeria se criar arquivos em `src/web/` ou `infra/galeria/`. Confira os três blocos em 375 e 1280 px, em claro e escuro, com teclado e movimento reduzido. Guarde capturas e confira estados vazios. Antes de cada suíte completa, execute `node --test tests/conexao.test.mjs`. Se o Supabase de dev `qogpfhaeqlgznkrwanjl` estiver pausado, restaure-o e repita o teste. Rode `npm test` sobre a versão da branch, separada de alterações locais de outros trabalhos, e registre totais, falhas e skips.

Documente a execução em `docs/superpowers/execucoes/` e atualize `docs/RETOMADA.md`. Faça commits locais com arquivos nomeados, sem `git add -A` e sem atribuição ao Claude. Preserve `docs/ANDAMENTO-FASE-T.md` e os arquivos do dono. Sem push, deploy ou merge na master. N-3/N-4 e a validação com login real no preview continuam pendentes. D-7 continua decisão do dono.

Na resposta final, em português direto e sem travessão, mostre Planos no celular e no computador, informe suítes, commits e pendências, e inclua o próximo prompt pronto para copiar. Se a execução estiver concluída, entregue o prompt da Parte 5 (Mais) e aguarde meu pedido para iniciá-la. Se houver um bloqueio, entregue o prompt para retomar a própria Parte 4.
