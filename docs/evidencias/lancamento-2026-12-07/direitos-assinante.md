# A8-09 — direitos autenticados — 07/12/2026

Implementação no candidato nativo compartilhado, com autorização do coordenador
e do titular para separar direitos de acesso financeiro. Sem alteração remota,
exclusão de conta real, chamada Stripe real, mensagem ou serviço pago nesta frente.
PostgreSQL 17.6 TLS em `127.0.0.1:55437`, banco novo sintético do laboratório.

## Reprodução vermelha

`tests/direitos-assinante.test.mjs` foi criado antes do corretivo. As tentativas de
exportação de inadimplente/licença vencida levavam 402. Suspenso não tinha protocolo
interno. Foi descoberto ainda que a exportação legada de uma conta cancelada e
suspensa retornava **200**, contornando o bloqueio de segurança; o teste exigiu
403 e falhou antes da mudança. Registro: [direitos-red.tap](direitos-red.tap).

## Comportamento implementado

- Rotas de direitos por método/caminho conservam sessão e tenant, sem tornar
  endpoints públicos ou liberar acesso financeiro. GET de estado e exportação,
  POST de solicitação e DELETE confirmado são separados das demais operações.
- Novo módulo `dominio/direitos.mjs` cria protocolos aleatórios, deduplica pedidos
  da mesma sessão e suspensão e não recebe identidade escolhida no corpo.
  A solicitação guarda somente tipo/estado/identificadores/hash da família/datas.
- Migration `009-solicitacoes-direitos.sql` cifra dados de atendimento; tabela
  física com RLS habilitada e forçada, view com `security_invoker`, FK de exclusão
  em cascata. Não foi modificada depois que o coordenador a aplicou no laboratório.
- Operador lista e decide na interface administrativa autenticada. Decisão e
  trilha são atômicas; replay da mesma decisão não duplica auditoria. Protocolo
  não funciona como token. Autorização vincula sessão, usuário, conta e suspensão.
- Download autorizado pode repetir na mesma sessão; nova sessão não o herda.
  Aprovação não modifica plano, licença, suspensão, acesso financeiro ou sessões.
- Exclusão aprovada ainda precisa de confirmação do titular e executa o fluxo
  existente Stripe GET → DELETE antes de remover registro/dados. Recusa não
  inicia efeito remoto. Pedidos saem por cascata na exclusão da conta.
- Locks seguem assinante → pedido na decisão administrativa, compatíveis com a
  cascata. Exportação/suspensão/reativação usam o coordenador de ciclo do tenant.
  Antes de devolver a cópia, a API revalida permissão e sessão; não retém conexão
  do runtime entre consultas ao registro e ao schema do titular.
- Meus dados funciona sem depender dos dados-base financeiros. Mostra download
  e exclusão diretos ou solicitação/protocolo/andamento de segurança. O painel
  tem Autorizar/Recusar com confirmação e aviso do alcance da autorização.

O coordenador aprovou também exclusão autenticada de cancelado, substituindo o
antigo contrato de atendimento manual. O teste de exclusão passou a exigir
sucesso confirmado e ausência do schema/registro; as outras guardas foram
preservadas. Política e rotina: [ADR-0072](../../decisoes.md) e
[Direitos do titular](../../DIREITOS-DO-TITULAR.md).

## Evidência verde

| Execução | Resultado |
|---|---|
| Direitos antes de acrescentar cenário de exclusão autorizada | 5/5 passaram, zero falhas/skips, 16,1 s |
| Direitos + portal + exclusão + retenção + Mais | **39/39 passaram**, zero falhas/skips, 89,3 s; [TAP](direitos-integracao.tap) |
| Direitos com detector de caminho efetivo + await-esquecido + local | 41 passaram e dois portões documentais falharam: faltavam linha da suíte no README e linha da migration em docs/schema.md; coordenador informado. Nenhuma falha de domínio/await nessa execução; [saída](direitos-portoes.tap) |
| Repetição após a inclusão das duas linhas documentais | 42/43 passaram; resta somente o cabeçalho do registro em `docs/schema.md`, ainda v8 apesar de nove migrations. README e a linha 009 já passam; [saída](direitos-portoes-final.tap). O coordenador recebeu o ponto exato para o ajuste e a execução final. |
| Repetição dos dois portões documentais após o ajuste de v9 | **2/2 passaram**, zero falhas/skips, 0,19 s, com o filtro `DoD — cada migration\|README — a tabela` em `local.test.mjs`. Fecha as duas falhas documentais anteriores; não houve alteração da migration já aplicada. |
| Perfil Meta adiado | Teste vermelho contra “Vincule um chat”; após o texto “Indisponível neste lançamento”, `mais.test.mjs` passou em 3/3. Canais e links preservados; Telegram conserva convite de vínculo. |

## Navegador real, executado pelo coordenador

O [resultado final lido](navegador-direitos/resultado.json), de
`2026-12-07T15:42:08.685Z`, registra **29 verificações, quatro capturas, zero
interceptações e zero erros JavaScript** em `https://localhost:3187`, somente com
dados sintéticos. Foram exercitados inadimplente/claro/1280, licença
vencida/escuro/375 e suspenso em claro/375 e escuro/1280.

Os quatro casos passaram por login real, Perfil e Meus dados apesar do 402
financeiro. O JSON realmente baixado contém a conta e não inclui sessões/hashes;
exclusão confirmada remove o registro. Nos suspensos, o fluxo inclui protocolo,
autorização pela UI do operador e prova de que outra sessão não herda a
autorização. As quatro configurações não apresentaram overflow. A primeira
falha do harness por consultar andamento antes de concluir o POST foi preservada
pela execução principal; a repetição final aguardou a resposta real 200.

O caso de privacidade da POST verifica exatamente as cinco chaves públicas,
obtém os diretórios do tenant pelo resolvedor real e usa `contemCaminho` com um
controle positivo para cada caminho efetivo. Também confere ausência de valores
legíveis na tabela física, RLS forçada e leitura vazia sob escopo alheio no
papel `yf_runtime`. O cenário de exclusão confirma assinatura ainda existente no
transporte Stripe dublado, recusa sem chamada remota e exclusão somente após GET
e DELETE válidos. Não é simulação de dado em memória.

Revisão de teste: sem mocks de domínio, persistência e HTTP reais, somente
transporte Stripe dublado. Não se reduziram limites ou se pularam testes.
A validação integrada final de todo o repositório continua coordenada pela
execução principal e deve ser lida em sua própria evidência; os resultados acima
são os cenários desta frente e a prova de navegador observada.

Esta implementação fecha o impedimento técnico autenticado descrito em A8-09;
não prova canal de acesso perdido, identidade jurídica, prazo humano de resposta,
responsável nomeado, notificação entregue, backup recorrente ou política de
retenção completa dos estados não cancelados. Essas obrigações e decisões não
foram inventadas para promover o código a prontidão operacional.

## Adendo — exportações legadas e revisão independente

A frente de cobrança identificou que os dois endpoints legados não tinham a
revalidação final do endpoint novo de direitos. A corrida foi reproduzida com
barreira real de leitura PostgreSQL e commit de suspensão/logout antes de
liberar a resposta. O helper `exportacao-protegida.mjs` agora é comum aos três
chamadores e conserva suas políticas distintas e o modo sem registro global.
Os quatro cenários determinísticos passaram após falhar no código anterior;
detalhes e saídas em [exports-legados.md](exports-legados.md). Não se alterou a
interface administrativa durante essa correção.
