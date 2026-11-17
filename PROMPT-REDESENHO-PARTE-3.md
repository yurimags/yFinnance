Retomar o redesenho do yFinnance, projeto 2, executando a parte 3: Lançamentos.

Antes de qualquer implementação, leia nesta ordem:
1. docs/RETOMADA.md
2. docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md
3. docs/superpowers/plans/2026-11-17-redesenho-3-lancamentos.md
4. docs/superpowers/execucoes/2026-11-17-redesenho-2.md

Estado atual:
- Partes 1 e 2 concluídas, cada uma na sua branch: redesenho/parte-1 e redesenho/parte-2.
- Suíte final da parte 2: 1047/1047, sem falhas ou skips. Galeria: conferir-parte-2.mjs 45/45 e conferir-navegacao.mjs 5/5.
- Resumo nos quatro períodos e a folha do + já foram mostrados.
- Plano da parte 3 escrito, ainda não executado.
- Nada foi enviado, publicado ou incorporado à master.

O que fazer agora:
- Usar superpowers:executing-plans e executar o plano da parte 3 nesta sessão, tarefa por tarefa.
- Começar pela Task 1, com o teste falhando antes da implementação.
- Criar redesenho/parte-3 a partir de redesenho/parte-2. A master ainda não contém as partes 1 e 2.
- Não refazer as partes 1 e 2 nem reabrir a identidade B1 ou o desenho aprovado.
- Editar lançamentos sempre pela folha da parte 2 (abrirLancamento). Não recriar formulário.
- A única mudança de servidor permitida é canal_entrada em GET /api/transacoes.
- Preservar os consertos de navegação e executar infra/galeria/conferir-navegacao.mjs e infra/galeria/conferir-parte-2.mjs, além da regressão nova da parte 3.
- Reiniciar a galeria depois de criar arquivos novos em src/web/ ou infra/galeria/: ela monta o mapa de arquivos ao subir.
- Antes de cada suíte completa, medir o banco com tests/conexao.test.mjs. Se estiver pausado, restaurar o Supabase de dev qogpfhaeqlgznkrwanjl.
- Conferir cada tela na galeria em 375 px e 1280 px, claro e escuro, com teclado e movimento reduzido.
- Ao concluir, mostrar as abas Tudo, Faturas, Importar e Conferir no celular e no computador. Não iniciar a parte 4.

Regras permanentes:
- Sem framework, build ou dependência nova. A única dependência continua sendo pg.
- Não tocar em docs/ANDAMENTO-FASE-T.md nem nos arquivos não rastreados do dono.
- Nada de git add -A. Adicionar somente arquivos nomeados.
- Commits sem atribuição ao Claude.
- Sem push, deploy ou merge na master sem meu pedido.
- Preservar as limitações de idempotência de parcelamentos (N-3/N-4) e não apresentá-las como resolvidas. A decisão D-7 da importação continua minha.
- Respostas em português, diretas e sem travessão.

Execute até concluir a parte 3, sem parar para pedir confirmação entre tarefas.
