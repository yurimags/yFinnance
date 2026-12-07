# Monitoramento público — preparação e ensaio de 07/12/2026

Alvo fixo: `https://yfinnance.vercel.app`, projeto Vercel `yfinnance`,
conta `yurimags21`. Somente GET público de saúde e oferta; nenhuma credencial,
cookie, corpo financeiro, chave ou segredo é enviado ao runner ou ao log.

O monitor exige saúde `{ok:true}` e contrato da oferta vigente de BRL 19,90/mês,
uma competência por intervalo. HTTP 200 com HTML/corpo errado não é saudável.
Não segue redirecionamento, limita corpo a 16 KiB, cada requisição a 20 segundos,
e registra somente horário, caminho, status, duração e classificação fixa.

Quatro regressões passaram localmente, zero skips. Primeiro ensaio real:
`2026-12-07T15:31:24.041Z` (12h31 em Brasília): saúde 200 em 1806 ms;
oferta **401** em 1894 ms; monitor corretamente devolveu exit 1. Isso confirma
que a produção anterior está acessível e ainda não satisfaz cadastro público.
Não é uma falha na suíte do candidato.

Workflow `.github/workflows/disponibilidade.yml`: Ubuntu 24.04 padrão,
`permissions: {}`, sem secrets, sem instalação de dependências ou artifacts.
Consulta a cada 15 minutos nos minutos 7/22/37/52, quando estiver na branch padrão.
Usa somente o commit público exato do evento. Execução manual também disponível.
O push da branch candidata permite ensaio antes de integrar à main.

Conta GitHub `yurimags`, plano Free, repositório público `yurimags/yFinnance`.
Painel autenticado confirmou orçamento Actions **US$ 0, Usage blocked** para
excedentes; esse orçamento foi preservado. Runners padrão em repositórios
públicos são gratuitos conforme [documentação oficial](https://docs.github.com/en/actions/concepts/billing-and-usage).
Nenhum runner maior, plano, cartão ou armazenamento pago foi contratado.

Ainda é necessário comprovar execução hospedada e recebimento da notificação
de falha pelo titular. A configuração do workflow sozinha não comprova alerta.
Agendamento só opera na branch padrão e pode sofrer atraso/suspensão por
inatividade conforme regras do GitHub; não constitui SLA ou monitor com entrega
garantida. Este monitor não consulta webhooks privados ou backups; essas duas
rotinas exigem acompanhamento próprio e não estão cobertas por saúde pública.
