# yFinnance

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
