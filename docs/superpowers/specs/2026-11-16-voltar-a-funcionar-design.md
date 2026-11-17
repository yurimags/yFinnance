# Projeto 1: voltar a funcionar (desenho)

**Data:** 16/11/2026
**Aprovado pelo dono em:** 16/11/2026
**Branch:** `auditoria/skills`

## Contexto

O yFinnance ficou parado de 30/09/2026 a 16/11/2026. O dono relatou que não
conseguia fazer login. A causa medida em 16/11: o projeto Supabase de dev
(`qogpfhaeqlgznkrwanjl`) estava `INACTIVE`, pausado por inatividade do plano
grátis. Foi reativado no mesmo dia e está `ACTIVE_HEALTHY`.

Este é o primeiro de cinco projetos acordados com o dono, nesta ordem:
voltar a funcionar, redesenho (celular e computador), WhatsApp, cobrança e
lançamento web, Android.

## Intenção

Antes de redesenhar e vender, o app precisa subir, autenticar e estar com o
código limpo. O dono vai colocar cartão de cliente e tráfego de anúncio em cima
dele, então falhas de severidade alta em dinheiro e dados pessoais são
corrigidas agora, não depois do redesenho.

## Objetivos

1. Login provado de ponta a ponta (criar conta, entrar, renovar sessão, sair).
2. Os achados da auditoria de 30/09 triados numa lista única (passo A.13).
3. Todo achado Crítico ou Alto corrigido com teste, ou levado ao dono como
   decisão quando a correção contraria um ADR (passo A.14).
4. Suíte em `fail 0` e `auditoria/skills` incorporada à `master` (passo A.15).

## Fora do escopo

- Qualquer mudança visual ou de experiência (é o projeto 2).
- Produção: nenhum `vercel --prod`, nenhuma escrita no Stripe, nenhum acesso ao
  banco de produção.
- Achados Médios e Baixos: viram lista de pendências, não são corrigidos aqui.

## O que tornaria isto um fracasso

- Declarar o login consertado sem ter entrado de fato.
- Corrigir um achado sem teste que falhe antes e passe depois.
- Esgotar o crédito do banco grátis rodando a suíte em sequência e medir ruído.

## Abordagens

| Abordagem | Troca | Escolha |
|---|---|---|
| Provar o login, triar e corrigir os Altos, depois redesenhar | Atrasa o visual em alguns dias; o redesenho nasce sobre base segura | **Escolhida** |
| Provar o login e ir direto ao redesenho, auditoria depois | Visual mais cedo; correções em cobrança e isolamento seriam feitas com telas novas por cima, mais caro e arriscado | Descartada |
| Corrigir todos os achados, inclusive Médios e Baixos | Base mais limpa; semanas a mais sem nada visível para o dono | Descartada |

## Como

1. **Provar o login.** Medir a saúde do banco com `tests/conexao.test.mjs`
   (2 a 3 s por caso é saudável). Subir o app, criar conta e entrar pelo
   navegador. Se falhar por motivo diferente do banco pausado, investigar a
   causa raiz antes de propor correção.
2. **Triar (A.13).** Consolidar os doze relatórios de `docs/auditoria/` em um
   arquivo único, deduplicando achados de mesma causa (ex.: A4-01 e A1-01), e
   apresentar ao dono antes de corrigir.
3. **Corrigir (A.14).** Um achado por vez, teste primeiro. Os ADRs de
   `docs/decisoes.md` são lei: conflito vira decisão pendente do dono.
4. **Fechar (A.15).** Suíte inteira, atualização de
   `docs/ANDAMENTO-AUDITORIA-SKILLS.md`, incorporação à `master`.

## Restrições

- Uma dependência (`pg`) e quatro saídas de rede; nenhuma correção muda isso.
- `docs/ANDAMENTO-FASE-T.md` tem mudança não commitada do dono e não é tocado.
  Nenhum `git add -A`, só arquivos nomeados.
- Commits sem atribuição ao Claude.
- Rodada longa da suíte só com o banco medido como saudável, e pelo
  `run_in_background` da ferramenta, nunca `nohup`.

## Deixado para quem executa

- A ordem das correções dentro do A.14 (sugestão: cobrança e isolamento entre
  assinantes primeiro).
- O formato do arquivo consolidado da triagem.
