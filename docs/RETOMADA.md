# Retomada: estado de 17/11/2026

## Estado

- Projeto 1, voltar a funcionar: fechado.
- Projeto 2, redesenho: parte 1 em `redesenho/parte-1`; parte 2 concluída em
  `redesenho/parte-2`, criada a partir da parte 1 em `d82c3e2`.
- A master não contém nenhuma das duas partes. A master local tem 38 commits
  ainda não enviados em relação a `origin/master`; as branches do redesenho são
  locais. Não houve push, deploy ou merge.
- `docs/ANDAMENTO-FASE-T.md` continua com as alterações não commitadas do dono.
  Não foi tocado nem entrou no índice. Os outros arquivos dele foram preservados.
- Banco de dev `qogpfhaeqlgznkrwanjl` ativo; smokes abaixo de 250 ms.

## O que a parte 2 entrega

Resumo nos quatro períodos (Dia, Semana, Mês, Ano), com selo de orçamento só
em Mês, saldo só quando o período contém hoje, gráfico com eixo legível,
"Para onde foi", últimos lançamentos, convite do WhatsApp e "Ver mais análises"
com o período levado para Relatórios.

Folha do + para criar e editar: valor grande, descrição, categoria sugerida por
`GET /api/categorias/sugerir` (rota nova, só leitura), "Mais opções" recolhido,
chave de idempotência por abertura e reenvio idêntico depois de resposta
incerta (N-5 do lançamento simples fechado no cliente).

Registro completo, evidências e decisões:
`docs/superpowers/execucoes/2026-11-17-redesenho-2.md`.

## Próximo passo

Parte 3 do redesenho: lista nova de Lançamentos, filtros, Faturas, Importar e a
aba Conferir, com `canal_entrada` na listagem. Plano escrito em
`docs/superpowers/plans/2026-11-17-redesenho-3-lancamentos.md`, ainda não
executado. Prompt de retomada em `PROMPT-REDESENHO-PARTE-3.md`; a execução
depende de pedido do dono e parte de `redesenho/parte-2`. Antes, o dono pode querer ver o
Resumo e a folha na galeria (`node infra/galeria/servidor.mjs`, depois
`http://127.0.0.1:8750/#/resumo`).

## Pendências que continuam

- **Parcelamento sem idempotência (N-3/N-4).** `/api/parcelamentos` não aceita
  chave; a folha pede conferência antes de lançar de novo, mas uma resposta
  perdida ainda pode duplicar parcelas. Correção é de servidor.
- Login real no preview `https://yfinnance-preview.vercel.app` continua pendente;
  a galeria não substitui essa conferência e não muda a exigência de HTTPS.
- D-7 e N-3, N-4, N-6 e N-7 da auditoria continuam pendentes até suas
  implementações. N-7 pertence ao painel do operador.
- Menores adiados da parte 2: erro de exclusão não anunciado dentro da folha;
  "Ver mais análises" usa o regime e a conta de Relatórios; o Resumo volta ao
  período atual depois de salvar; "Ver todas" inclui entradas; regressão sem
  medição automática de overflow; pílula sem `aria-controls`.
- Menores da parte 1 para a limpeza: inventário de `vendor/LICENCAS.md` ainda
  cita Three; a consulta do contador antigo de pendências continua sem indicador.
- A descrição digitada vai na URL do GET de sugestão (decisão da spec). Considerar
  na retenção de logs.
- Os achados Médios/Baixos e as observações da revisão anterior seguem em
  `docs/auditoria/13-triagem.md`. Plano pago do Supabase, Meta Business e produto
  de teste no Stripe continuam a cargo do dono. Projetos 3 a 5 não começaram.

## O que não tocar

- Não tocar em `docs/ANDAMENTO-FASE-T.md` nem incluir os arquivos do dono no índice.
- Não usar `git add -A`; commits só com arquivos nomeados e sem atribuição ao Claude.
- Não fazer push, deploy ou merge na master sem pedido.

## Resíduos locais

- No banco de dev permanece o assinante sintético `dev-conferencia-local`.
- A galeria é servida só em loopback, fica fora do output do Vercel e recusa
  toda mutação com 405.
- Capturas: parte 1 em `.superpowers/pecas-*.png`, `casca-*.png`,
  `entrada-*.png`; parte 2 em `.superpowers/resumo-*.png` e `folha-*.png`.
- Ledgers de execução em `.superpowers/sdd/` (ignorados pelo git). O da parte 1
  foi mantido porque a remoção recursiva foi bloqueada pela política automática.
