# Retomada: onde o trabalho parou

**Escrito em:** 17/11/2026, no encerramento da sessão de 16 e 17/11.

## Estado

- **`master` local está 37 commits à frente do GitHub. Nada foi enviado (sem push).**
- A branch `auditoria/skills` e a `fix/n8-contexto-por-transacao` já estão
  incorporadas à `master` e podem ser apagadas.
- `docs/ANDAMENTO-FASE-T.md` tem mudanças do dono não commitadas. Não foi tocado.
- Suíte inteira: **970 de 970**, medida em 17/11/2026 depois da correção do N-8.
- O banco Supabase de dev (`qogpfhaeqlgznkrwanjl`) foi reativado em 16/11. No
  plano grátis ele **pausa de novo** após uma semana sem uso, e o login volta a
  falhar. A reativação é `restore_project`.

## O que foi feito

| Projeto | Situação | Onde está |
|---|---|---|
| 1. Voltar a funcionar | **Fechado.** Login provado pela API; 18 achados Altos da auditoria corrigidos; revisão independente tratada; N-8 corrigido | `docs/auditoria/13-triagem.md`, `docs/ANDAMENTO-AUDITORIA-SKILLS.md` |
| 2. Redesenho | **Desenho aprovado e plano da parte 1 escrito. Nenhuma tela implementada.** | `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`, `docs/superpowers/plans/2026-11-17-redesenho-1-fundacao-e-casca.md` |
| 3. WhatsApp | Não iniciado | |
| 4. Cobrança e lançamento web | Não iniciado | |
| 5. Android | Não iniciado | |

## Próximo passo

Executar o plano `2026-11-17-redesenho-1-fundacao-e-casca.md` (11 tarefas). O
dono ainda **não escolheu** a forma de execução (nesta sessão ou com
subagentes); a recomendação foi nesta sessão. Começa pela Task 1 (tokens e
contraste). As partes 2 em diante do redesenho ainda não têm plano.

## Pendências que são decisão do dono

- **Push** dos 37 commits, e um deploy de preview para as correções irem ao ar.
- **Login pelo navegador** com a conta dele em
  `https://yfinnance-preview.vercel.app`: ainda não conferido.
- **D-7 e N-3 a N-7**, no fim de `docs/auditoria/13-triagem.md` (segunda compra
  idêntica no extrato; exclusão pelo painel sem cancelar no Stripe; chave de
  idempotência no parcelamento; botão de desativar operador).
- Os 59 achados Médios e Baixos da auditoria e as 8 observações menores da
  revisão final (listadas na mesma triagem e no histórico de commits).
- Texto da saudação e dos selos, e se o cartão do WhatsApp aparece como "em
  breve" (seção 12 do desenho do redesenho).
- Plano pago do Supabase antes de vender.
- Em paralelo, e demorados: verificação da conta Meta Business (WhatsApp) e a
  criação do produto no Stripe em modo de teste.

## Resíduos de desenvolvimento

- No banco de dev ficou o assinante de teste `dev-conferencia-local`, com uma
  conta de teste. Pode ser removido.
- `.claude/dev-hospedado.mjs` sobe o app hospedado em `localhost:8734`. Nesse
  modo não há login pelo navegador em `http` (a camada anti-CSRF exige HTTPS);
  por isso o plano do redesenho cria uma galeria de desenvolvimento.
- Os mockups aprovados estão em `.superpowers/brainstorm/` (pasta local, fora do
  controle de versão). O que foi decidido neles está transcrito no desenho.
