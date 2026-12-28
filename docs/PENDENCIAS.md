# Fila de liberação do yFinnance

Os IDs, responsáveis e critérios completos estão no [plano mestre](PLANO-MESTRE-YFINNANCE.md). Consulte o [estado da entrega](STATUS-PROJETO.md) antes de integrar qualquer revisão.

## Capacidade externa e decisões do operador

* **P0-1 e P0-2.** A instalação privada do Agendador, Docker, kits cifrados e lacres DPAPI do perfil original não acompanharam o checkout Cloud. A cópia manual anterior no Drive não prova acesso recorrente, retenção, espaço ou recuperação fora da máquina. Confirmar destino e quota, bloqueio de excedente, identidade com escopo mínimo e custódia independente. Não trazer arquivos privados ao Git nem ao chat.
* **P0-3 e P0-4.** Validar bancos distintos, RLS, migrações, saldo de cota e recibo Netlify. Usar titular de QA, Checkout e webhook sandbox de HML. Confirmar que a sessão de PRD não funciona em HML. Não executar transação live. Após aceite, conferir revisão e SHA-256 do ZIP na promoção da main.
* **P1-1, P1-5 e P1-6.** Faltam dois chats privados exclusivos de QA, uma identidade Google de teste e exercício de ponta a ponta de suporte e cobrança. Não usar contas de clientes. A simulação de transporte não demonstra recebimento. Verificar perda de acesso sem sessão.
* **P1-7 a P1-9.** Registrar retenção aplicável e responsável pelo atendimento. Verificar consumo e bloqueio de recarga em todos os fornecedores. Definir um destino de alerta independente do executor, comprovar recebimento e simular ausência da rotina.

## Trabalho técnico a retomar

* Monitorar com `node infra/operacao/monitorar-publico.mjs --agenda`. Código 1 sinaliza atraso, falha, ausência de histórico, relógio inconsistente ou erro de consulta. Na execução normal do Actions, a anotação aparece na próxima rodada. Investigar atrasos recorrentes. A ativação agendada dessa mudança depende de integração na main.
* Ampliar o aceite automatizado do painel em tela estreita, os percursos não demonstrados de P1-2 a P1-4 e a cobertura de transferências pareadas. Conferir elegibilidade de recuperação de senha, metas e expurgo antes de implementar. Não prometer funções sem prova.
* Verificar a marcação de segredo no provedor para as variáveis do Telegram. O publicador atual checa presença no contexto correto. Confirmar compatibilidade antes de exigir a marcação.
* Repetir instalação e atualização no Windows e medir latências em HML com cenário autorizado. Não executar carga em produção.

## Recuperação segura

Manter as cópias durante a definição da política, sem executar expurgo por suposição. Como proposta sujeita à capacidade e à política de privacidade, reservar sete cópias diárias e quatro semanais mais diário, testes e margem de crescimento. A amostra histórica de 78,8 MB implica pelo menos 866,8 MB só para onze pacotes de mesmo tamanho. Medir novamente antes de ativar. As janelas atuais de alerta são 30 h para backup, oito dias para ensaio e 45 min para captura do diário de PRD. Não são garantias de recuperação.

Para exclusão acidental permitida, verificar titularidade, base legal e escopo. Restaurar somente em clone privado descartável, autenticar arquivos e manifesto, aplicar o diário até o corte final e conferir históricos, saldos, faturas e isolamento. Nunca recriar conta definitivamente excluída. Se faltar prova de corte ou houver divergência, manter o clone isolado. Seguir o [procedimento](OPERACAO-RECUPERACAO.md).
