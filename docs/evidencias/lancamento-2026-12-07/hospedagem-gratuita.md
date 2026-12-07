# Hospedagem sem contratação — 07/12/2026

## Alvos conferidos

Vercel: projeto `yfinnance`, `prj_UA2xDMHH9AQQTQZsdPNOlt9Ybhvt`,
conta `Yuri's projects`/`yurimags21`, team `team_6IPOMnOcIYYkEDVqLlKCfocX`,
plano **Hobby**, domínio atual `yfinnance.vercel.app`. Nenhum upgrade ou trial
foi iniciado. Nenhum domínio foi adquirido.

O plano Hobby restringe uso comercial. O produto prevê assinatura BRL19,90/mês;
esse corte comercial precisa de hospedagem compatível. Não interpretar a
autorização de publicar como autorização de contratar Pro. Fontes oficiais:
[plano](https://vercel.com/docs/plans/hobby),
[uso comercial](https://vercel.com/docs/limits/fair-use-guidelines).

Netlify Free é uma alternativa documentada com uso comercial permitido e
300 créditos/mês. No limite Free, projetos pausam; não selecionar plano pago,
recarregamento de créditos, trial pago ou cartão. Fontes:
[uso comercial](https://www.netlify.com/solutions/web-applications/),
[teto gratuito](https://www.netlify.com/pricing/pro-vs-free/).
Isso ainda não comprova compatibilidade operacional nem hospedagem provisionada.

O painel Netlify mostrou tela de login, sem conta/plano acessíveis, e informou
que login implica aceite dos termos e política. Nenhum login, OAuth, cadastro
ou aceite foi enviado. O passo do titular é entrar/criar a conta Free por
[app.netlify.com](https://app.netlify.com/), sem contratar opção paga.
A busca específica por plugin Netlify não retornou conector disponível nesta
sessão; o catálogo não é exaustivo. Não foi solicitado colar credenciais no chat.

Compatibilidade a provar antes de migrar: o adaptador atual aceita Request e
Response, mas o Context de uma função Netlify não pode ser entregue como
ServerResponse Node. As guardas atuais que dependem de VERCEL/VERCEL_ENV devem
valer no destino novo: segredo compartilhado, papéis, chaves, CA, modo Stripe e
proibição de HTTP remoto. Empacotamento deve incluir migrations, modelo local
de OCR, worker/WASM do Tesseract e módulo nativo Canvas, sem publicar fontes no
diretório estático. Webhooks, cookie, origem de cadastro e monitor mudam somente
após homologação e URL confirmadas. Não foi feita essa adaptação nem declarada
compatibilidade antes de dispor do projeto e ambiente reais.

Limites documentados Netlify: 1024 MiB padrão, síncrono 60s, payload buffer6MB
(binário efetivamente cerca de4,5MB por base64). Provar importação/OCR e erros
de limite no runtime, sem aumentar memória, assinar plano ou reduzir cobertura
para fazê-los passar. [Configuração oficial](https://docs.netlify.com/build/functions/configuration/).

## PostgreSQL de homologação

Supabase da organização existente tem dois projetos Free ativos. A criação
gratuita da homologação foi recusada pelo limite; nenhum projeto foi alterado,
pausado, removido ou atualizado. O laboratório continua em PostgreSQL17.6 local,
dados apenas sintéticos e TLS, sem cópia de dados pessoais de produção.

Neon pelo Marketplace Vercel: `free_v3`, preço Free, sem cartão obrigatório,
região `gru1`, auth/realtime desligados, `--no-connect --no-env-pull --no-claim`.
O pedido não criou recurso: retornou `action_required`,
`integration_terms_acceptance_required`, `userActionRequired:true`.
O aceite é do titular em
[verificação](https://vercel.com/yurimags21/~/integrations/accept-terms/neon?source=cli).
Nenhum termo foi aceito pelo agente e nenhuma conta/infraestrutura paga existe
como resultado dessa tentativa. Console direto Neon também mostrou login.

Termos apontados pelo próprio CLI:
[Marketplace](https://vercel.com/legal/integration-marketplace-end-users-addendum),
[privacidade](https://neon.tech/privacy-policy),
[plataforma](https://neon.com/platform-terms).
O CLI `integration accept-terms` exige terminal interativo e confirmação humana;
não se emulou essa confirmação. A skill Marketplace determina: “If it needs
the user's account or a dashboard/browser step → STOP and ask them to complete
it, then continue.” O trabalho independente prosseguiu antes de solicitar esse
passo obrigatório; não é pedido de aprovação de tarefa rotineira.

Sem aceite/acesso não há banco remoto isolado confirmado, e sem ele não há
preview hospedado saudável nem Checkout com webhook real fim a fim. A prova
local completa e a tentativa de provisionamento não substituem esses portões.

## Redução da ação necessária do titular

A documentação atual também inclui Netlify Database no Free: até3bancos, uso
de compute/banda dentro dos créditos do plano e limite rígido sem recarga
automática. Portanto, o primeiro acesso a destravar é a conta **Netlify Free**;
verificar seu banco integrado pode evitar um segundo cadastro/aceite Neon.
Não se exige que o titular aceite dois fornecedores antes de saber se ambos
são necessários. Isso é uma alternativa a verificar após autenticação, não um
banco já criado ou uma compatibilidade provada.

Antes de usar o banco integrado: verificar papéis e privilégios, extensões,
RLS forçada/invoker, CA, SQL do bootstrap, cotas e cópia independente. Criar
homologação vazia só com dados sintéticos; nunca clonar os dados pessoais de
produção em uma branch de Preview. A documentação de limites do banco indica
3dias de retenção de backups no Free, enquanto a tabela geral de planos
menciona7dias; resolver a diferença no painel/contrato efetivo, sem anunciar
retenção não observada.

Fontes: [plano Free e limite sem cobrança](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/),
[limites do banco](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/).
O PostgreSQL de produção Supabase permanece intacto. A alternativa integrada
se destina primeiro à homologação isolada, não a copiar/migrar dados reais por
conveniência.
