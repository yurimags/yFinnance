# Fechamento de 25/12/2026

## Fila de produção

O candidato `7af980614d7b9bd9391641e6820e7f3b169c51a9` substitui a homologação intermediária de `960d36f`. O primeiro pacote foi usado somente em HML. A alteração posterior `f930370` cobre apenas o teste de inventário de rotas e não muda o pacote.

- ZIP SHA-256 `a5a0a70988622c1d9fe26ee2b2906c9c79fdd8403e55ff0821bdbb23fc310496`, Node 22, 231 arquivos de origem conferidos. O pacote preserva as dependências e as migrações.
- [Aceite em HML](hml.json) no domínio yfinnance-hml.ytech.app.br, deploy `6b2e7e8fa2f0e89435c04484`. A saúde retornou HTTP 200. O catálogo sandbox apresentou oito ofertas. O instalador do outro ambiente retornou 404.
- O ensaio usou uma conta sintética removida ao final. As chamadas públicas atingiram a Netlify. O vínculo, consentimento, pergunta, prévia e reentrega usaram o adaptador local com Neon HML e transporte Telegram simulado. Uma prévia foi persistida, sem transação ou envio externo. Os tempos do adaptador não medem a entrega no aplicativo Telegram.
- O login sintético levou 6,014 s e a leitura da base 2,676 s nessa amostra. Ainda não há medição de distribuição de latência.
- HML com PostgreSQL 18.7 e PRD com 17.6. A diferença de versão permanece explícita. O ensaio local usou PostgreSQL 17.6, TLS, dados sintéticos e papel restrito nas provas de isolamento. A conferência dos dois destinos verificou registro 21, esquema dos titulares 13, RLS forçada e disponibilidade de conexões.
- A inspeção de planos confirmou Netlify Free sem recarga automática, Neon Free e Supabase Free. Sem nova assinatura, teste financeiro live ou compra.

## Revisão independente

| Frente | Evidência | Parecer |
| --- | --- | --- |
| Telegram | Correção de falsos positivos de valor e período nos dois idiomas, controles com compras válidas, prévia idempotente em HML | Aceita com transporte simulado |
| Cadastro e assinatura | Stripe confirmou três dias e cancelamento sem meio de pagamento. Aviso antes do fim do teste, sem alterar preços, sandbox ou troca de plano | Aceita |
| Interface | 12 cenários offline no Edge, cadastro e adesão em PT e EN a 320, 375 e 1280 px, com CSS real. Cores do botão Google preservadas em variáveis | Aceita |
| Banco | Documentação da migração 021 corrigida, sem executar migração remota | Aceita |
| Segurança | 86 rotas não GET, 51 varridas e 35 exceções identificadas. A criação do cadastro Google tem prova de contrato específica | Aceita |

A supervisão e o RH técnico trabalharam em instâncias separadas. O RH recomendou manter os responsáveis das duas rodadas. A supervisão localizou casos ambíguos que o especialista corrigiu e o QA reproduziu. Nenhum agente precisou ser substituído. Os perfis permanentes ficam em `.codex/agents` e as regras de atribuição em `AGENTS.md`.

## Pendências operacionais

- [Recuperação](../../OPERACAO-RECUPERACAO.md) ainda exige destino privado independente com capacidade comprovada e custo zero. A cópia medida de 78,8 MB excede o limite de 40 MiB do modelo. Permanecem sem comprovação a agenda recorrente, o recebimento dos alertas e a custódia externa.
- [Exclusões após restauração](../prd-google-windows-2026-12-16/recuperacao-privacidade.md) ainda exigem captura contínua e independente, retenção e metas de recuperação verificadas.
- A publicação usa a Netlify. O GitHub remoto não foi sincronizado. As integrações opcionais além da oferta Básico e Plus mantêm seu estado anterior.

## Regressão e promoção

A primeira execução em 960d36f teve 1.565 aprovações em 1.568. As três correções passaram nos testes focados. A suíte integral em f930370 passou 1.569 de 1.569, com zero falhas, cancelamentos ou testes ignorados em Node 22.24.0 e PostgreSQL 17.6. O TAP permaneceu local. Seu SHA-256 é `6a087714d10f532d409430c9fcc13878f950403d7f82a454709b65f9c2aa6b86`.

A fila registrada em `e1e5b2a` foi concluída. A [publicação em produção](publicacao.json) ativou o deploy `6b2e814d17caeefdf17b44dc` em yfinnance.ytech.app.br com o mesmo ZIP de HML e os mesmos quatro arquivos web alterados. A verificação posterior confirmou saúde HTTP 200, oito ofertas, Google disponível, isolamento dos instaladores e oito arquivos servidos. A publicação conferiu 79 arquivos em cada ambiente. O deploy anterior de PRD era `6b244a6fb92a6d75c5494e6f`. Os recibos locais de reversão estão no checkout `aviso-teste`, em `.vercel/release/7af980614d7b9bd9391641e6820e7f3b169c51a9/`.
