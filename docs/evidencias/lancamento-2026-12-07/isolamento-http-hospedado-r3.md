# Sessões e isolamento nas duas homologações

Em 07/12/2026, `node infra/validar-isolamento-http-homologacao.mjs --executar`
concluiu **50 verificações, zero falhas**, pela API real Vercel e Netlify.
Sem interceptação, banco Neon separado, duas contas inteiramente sintéticas
criadas para esta execução. O programa confere projeto, host, papel, banco,
IDs locais, prefixo das fixtures e ausência de vínculo Stripe antes de abrir
sessões. A evidência JSON contém somente cenários, status e tempos.

Foram comprovados:

- Login de dois assinantes e identidade correta em chamadas simultâneas.
- Cookies de renovação Secure, HttpOnly, SameSite=Strict, Path restrito ao
  tenant. Renovação real pela rota, com o cookie emitido pelo próprio servidor.
- Token de A recusado no financeiro de B e vice-versa, HTTP401.
- Titular recusado no painel e operador recusado no financeiro, HTTP401.
- Origem externa recusada ao renovar, HTTP403.
- Logout de titular aguardado; access e refresh deixam de abrir o financeiro
  ou renovar imediatamente. Sessão de B e sessão do operador permanecem ativas.
- Logout do operador aguardado; token administrativo passa a401, mantendo a
  sessão de B. Foram encerradas somente as sessões abertas por este programa;
  nenhum comando de revogação global foi usado.

Os arquivos `isolamento-http-hospedado-r3-harness*.json` preservam tentativas
anteriores do programa de medição, que tinham expectativas incompatíveis com
as rotas de autenticação: `/auth/eu` sem identidade devolve200/usuario=null,
e `/auth/sessoes` sem identidade devolve200/lista vazia, conforme o contrato
existente. Esses resultados não entregaram dados de outro assinante e não
foram corrigidos alterando o produto. O ensaio final usa `/contas`, uma rota
financeira protegida, para certificar recusa401 e revogação; preserva ainda
a conferência da resposta pública vazia de `/auth/eu`.

A comparação vale para a revisão hospedada anterior às novas otimizações e
à fila de riscos de cobrança. Não é prova antecipada dessas mudanças nem
substitui a repetição final pelo navegador, sobretudo da conta Beta cuja
interface ficou interrompida por outra extensão do Chrome. Latências de
autenticação Netlify de vários segundos permanecem registradas e investigadas
separadamente; nenhum limite foi ampliado para aprovar esta prova de segurança.
