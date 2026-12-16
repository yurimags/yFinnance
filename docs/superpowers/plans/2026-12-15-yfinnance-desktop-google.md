# Implementação do yFinnance Desktop e da entrada com Google

A [especificação aprovada](../specs/2026-12-15-yfinnance-desktop-google-design.md) está no commit `f3e30fc`. A branch `codex/yfinnance-desktop-google` incorpora a base de produção documentada na [estabilização de 15/12](../../ESTABILIZACAO-2026-12-15.md), incluindo a leitura consolidada que reduziu a espera para abrir o painel.

| Frente | Entrega | Verificação |
| --- | --- | --- |
| PWA e interface | Manifesto, ícones da marca, instalação, retomada de sessão e navegação no mesmo site. Entrada Google e controles de vínculo no Perfil. | Chrome e Edge em janela de app no Windows. Abertura pelo sistema, teclado, redimensionamento, recarga, saída e URLs de retorno. |
| Autenticação Google | OIDC com PKCE S256, desafio com expiração compartilhado pelo servidor e vínculo associado ao assinante e usuário. Reaproveitamento da sessão existente. | Testes locais com provedor simulado, concorrência de vínculo, revogação, origem e isolamento de contas. O Google só habilita entrada após vínculo autenticado. |
| Homologação | Aplicar as migrações previstas no registro Neon HML e publicar o artefato verificado no mesmo projeto Netlify de HML, em etapas. Ativar a entrada com um cliente OAuth Web exclusivo. | Conta Google de teste autorizada, dois titulares sintéticos, domínio canônico, Google no navegador e na janela instalada, Stripe sandbox e proteção dos retornos. |
| Fila de produção | Registrar revisão, SHA-256 do pacote, deploy HML, evidências e decisões de aceite. | Comparar configurações, migrações e capacidade para a eventual promoção do mesmo pacote. |

## Desempenho e isolamento

O fluxo comum usa os dados da sessão e a leitura consolidada do painel. A instalação usa recursos nativos do navegador. O armazenamento do cliente para reabertura contém somente o identificador da rota. O uso online preserva a política de cache existente e a proteção dos cookies de sessão.

Medir a abertura da tela de entrada, a primeira abertura do painel, a reabertura com sessão e as requisições feitas pelo cliente. Separar amostras com processo frio das amostras aquecidas e registrar o estado de instalação e o navegador. Usar dados sintéticos e parâmetros comparáveis entre os ensaios.

## Ordem de execução

1. Implementar interface e servidor em paralelo. Integrar o contrato, conferir os assets nos adaptadores e rodar a suíte local com banco descartável.
2. Confirmar a jornada de instalação e as regressões locais. Conferir o deploy HML atual, gerar o pacote, aplicar a migração em HML e validar o rollout com senha e Stripe sandbox.
3. Validar a entrada Google, o vínculo e o desvínculo com as credenciais exclusivas de HML. Repetir o isolamento de contas e documentar os resultados e as medições sanitizadas.
4. Consolidar o registro para a fila de produção. A publicação em produção depende de autorização própria.
