# Monitoramento e operação em 25/12/2026

## Disponibilidade pública

O monitor antigo usava o endereço da Vercel e um preço descontinuado. A revisão `fe2059a` passou a verificar os dois domínios canônicos. O monitor exige saúde HTTP 200, oito preços e ciclos em reais, três dias de teste, Google disponível e o modo correto da oferta em cada ambiente. Não segue redirecionamentos, envia credenciais ou registra os corpos HTTP. Falhas de contrato, resposta ou latência acima de 20 segundos resultam em erro.

A [execução manual do GitHub Actions](https://github.com/yurimags/yFinnance/actions/runs/51813628814) terminou com sucesso. O workflow solicita execução a cada 15 minutos. Esse intervalo não é garantia de pontualidade. As publicações anteriores da Netlify permaneceram ativas e o envio do código ao GitHub não gerou novos deploys nos projetos legados da Vercel.

## Agenda Windows

| Tarefa | Frequência no horário local | Resultado ao disparar pelo agendador |
| --- | --- | --- |
| yFinnance-Backup | Diariamente às 9h | Código 0, cópia cifrada com integridade conferida |
| yFinnance-Recuperacao | Sábados às 11h | Código 0, [recuperação isolada](backup.md) |
| yFinnance-Monitor | A cada 15 minutos | Código 1 durante falha de recuperação, código 0 após correção |

As tarefas rodam com a conta interativa sem elevação e tentam recuperar inícios perdidos. Backup e recuperação têm três novas tentativas a intervalos de 20 minutos. A trava exclusiva recusou uma verificação concorrente e a verificação seguinte foi concluída após a liberação. A pasta privada exige ACL isolada. Os modelos recusam a execução no checkout.

O monitor confere as respostas públicas, o resultado das tarefas, a idade dos recibos e os hashes da cópia. Os limites de alerta definidos nesta instalação são 30 horas para a cópia e oito dias para o ensaio semanal. Esses limites não constituem garantia de tempo de recuperação. O histórico local do Windows registrou as notificações de falha e normalização. A prova complementar usou uma etiqueta única para distinguir um novo alerta dos anteriores. Não há confirmação de leitura pela pessoa ou de entrega fora do computador.

Para diagnóstico local, leia `monitor.json` e o arquivo mensal `monitor-AAAA-MM.jsonl` na pasta privada da operação. Os testes de monitor, operação portátil, galeria e empacotamento passaram em 44 de 44 casos no Node 22.24.0.

## Avaliação das entregas

A supervisão identificou a falha de restauração e o risco de usar um executável do PowerShell que muda de pasta a cada atualização. A revisão de segurança conferiu a comparação das permissões e a separação dos arquivos privados. A execução validou um novo backup e uma cópia local do runtime. O RH técnico recomendou manter a equipe após a revalidação. O [Telegram](telegram.md) ficou com aceite parcial de transporte. Não há evidência de conversa privada completa.
