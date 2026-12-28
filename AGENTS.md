# yFinnance

## Desenvolvimento pelo Codex Cloud

Para tarefas de implementação na nuvem, siga [o fluxo pelo celular](docs/DESENVOLVIMENTO-PELO-CELULAR.md). Respeite pedidos de somente leitura ou de trabalho sem publicação.

- Confirme o remoto yurimags/yFinnance e a revisão. Comece uma tarefa nova em uma branch codex/ descritiva a partir da main atualizada. Na continuação, recupere a mesma branch e preserve alterações pendentes.
- Ao concluir cada pedido com mudanças validadas, revise o diff, faça commit apenas dos arquivos da tarefa e envie a branch ao GitHub. Confirme que o hash remoto coincide com HEAD e informe link, branch, testes e pendências. Se houver divergência ou bloqueio, preserve o trabalho e informe o último hash confirmado.
- Não force push nem envie diretamente à main em tarefas de desenvolvimento. A publicação é automática pelo GitHub Actions após integração. A branch homologacao atualiza somente HML. A main exige aceite em HML antes de promover o mesmo pacote. Inclua testes do fluxo alterado e amplie o aceite funcional em infra/entrega/publicar.mjs quando necessário. Nunca publique credenciais, dados reais, backups ou arquivos de ambiente. Mantenha custo adicional zero.

## Homologação e fila de produção

- Toda entrega do aplicativo passa primeiro por homologação (HML). Assim que o fluxo real passar nos testes e cumprir os critérios de aceite em HML, registre a entrega na fila de produção (PRD) com a revisão ou o hash do artefato, a evidência de aceite e as dependências de publicação. Se houver impedimento, mantenha o item na fila com o motivo e o próximo passo.
- Antes de promover, confira a paridade do código, das rotas, das migrações e do esquema, das versões do ambiente de execução e do banco, da capacidade e das configurações equivalentes. Registre as diferenças que possam afetar o resultado dos testes. Publique em PRD a revisão e o artefato validados em HML e confira a versão servida e os fluxos essenciais após a publicação.
- Mantenha projetos, bancos, credenciais, dados e webhooks isolados. Use dados sintéticos ou anonimizados e Stripe sandbox em HML. PRD usa seus dados e credenciais próprios e Stripe live, sem transações de teste.
- Use o domínio público do próprio ambiente na navegação e nos retornos de autenticação, cadastro, Checkout e portal de cobrança. HML usa `yfinnance-hml.ytech.app.br` e PRD usa `yfinnance.ytech.app.br`.

## Delegação por domínio

Para cada pedido de trabalho do yFinnance coberto abaixo, chame o subagente nativo responsável pelo objetivo principal. O especialista de domínio lidera quando houver um domínio aplicável. Em pedidos transversais, chame diretamente o especialista técnico responsável. Acrescente back-end, front-end, QA ou segurança só quando houver uma responsabilidade específica de apoio ou validação. Ao delegar, informe escopo, ambiente, referências, restrições e critério de aceite. O chat principal define prioridades, coordena dependências, evita edições concorrentes no mesmo arquivo e integra mudanças e evidências. Se a delegação nativa estiver indisponível, informe isso antes de seguir.

| Subagente | Quando chamar |
| --- | --- |
| `yfinnance_stripe` | Cadastro comercial, Checkout, webhooks Stripe, assinaturas, cobrança e reconciliação. |
| `yfinnance_telegram` | Bot Telegram, vinculação de contas, interpretação de mensagens e lançamentos financeiros. |
| `yfinnance_atendimento_admin` | Atendimento, jornada do cliente, painel admin, permissões e operações sobre assinantes. Para regras de cobrança ou cadastro comercial, chame o especialista Stripe. |
| `yfinnance_deploy` | GitHub, Vercel, deploy, domínio, DNS no Registro.br e verificação de configuração por ambiente. |
| `yfinnance_backend` | APIs, regras de aplicação, persistência, contratos de dados e migrações. |
| `yfinnance_frontend` | Interface web, interação, estados de tela, responsividade e acessibilidade. |
| `yfinnance_qa_paridade` | Validação independente de aceite, regressão, E2E, paridade funcional entre hml e produção e carga controlada em hml quando autorizada. |
| `yfinnance_seguranca` | Modelagem de ameaças e revisão defensiva de código, configuração, autorização, RLS, isolamento, segredos, dependências e correções. |

## Acordos de operação

- Confira as referências no checkout atual. Se um arquivo ainda não existir nessa revisão, rastreie o fluxo pelos pontos de entrada disponíveis e indique a diferença antes de agir.
- Produção usa Stripe live e homologação (hml) usa Stripe sandbox, com bancos separados e paridade funcional. Confirme o ambiente e o destino antes de agir. Use dados sintéticos em hml. É proibido fazer pagamento ou cobrança de teste no Stripe live.
- Mantenha segredos e credenciais fora do chat, dos diffs, dos logs e das evidências. Relate apenas estado, nomes de configuração e evidências sanitizadas.
- Quando precisar do Chrome, use a extensão do Chrome, inspecione a aba e o estado visível antes de agir e preserve o controle da tela com o usuário. Se a extensão não estiver disponível ao subagente, devolva essa etapa ao chat principal com o ponto exato de retomada.
- Respeite o escopo autorizado. Coordene escritas com o chat principal e preserve alterações simultâneas. Retorne o que foi verificado, as evidências, as pendências e o ponto de retomada.

## Graphify

Ao receber `/graphify`, use a skill instalada em `~/.Codex/skills/graphify/SKILL.md` antes de iniciar o trabalho.

## Encerramento de execuções

Ao concluir uma etapa, entregue um próximo prompt pronto para copiar com o estado verificado, os arquivos de referência, o escopo seguinte e as restrições em vigor. Se houver trabalho pendente na etapa atual, entregue o prompt para retomá-la. Aguarde um pedido do usuário para iniciar a próxima etapa.


## Supervisão e substituição

Em entregas com vários agentes, o coordenador informa a cada responsável a revisão, os arquivos, os critérios de aceite e o limite de custo. Mantenha custo adicional zero. Não ative serviços pagos, recargas ou operações com custo incerto.

- Acione `yfinnance_supervisor` para verificar as mudanças e evidências de cada frente antes de integrar. Reserve a execução independente dos testes ao QA.
- Encaminhe os resultados a `yfinnance_rh` para avaliar a atuação e recomendar manutenção, correção ou substituição. Se esses perfis ainda não estiverem carregados, atribua as funções a instâncias independentes com as instruções dos respectivos TOML.
- Diante de risco de segurança, suspenda a frente de imediato. Em caso de falha persistente após devolutiva, encerre a atribuição anterior, preserve o diff e passe o escopo a outra instância qualificada. Não permita escrita concorrente. Compare os resultados na mesma base com o supervisor e o QA. Integre a substituição somente após melhoria demonstrada sem regressão.
- Registre no relatório da entrega a revisão, a evidência de cada frente, o parecer, as pendências e o motivo de eventual troca. Preserve os critérios de HML e PRD.
