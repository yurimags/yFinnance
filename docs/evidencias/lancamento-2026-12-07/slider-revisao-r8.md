# Slider R8 — revisão independente dos drafts

Escopo desta frente: somente `.vercel/slider-revisao-r8.mjs` e esta evidência.
Nenhum `src`, `tests`, arquivo do dono, commit ou deploy foi alterado. Sem banco,
rede externa, biblioteca nova ou execução de navegador/Playwright. A CUA real
continua reservada ao root, conforme coordenação explícita.

Referências: `docs/superpowers/specs/2026-12-07-slider-navegacao.md`, plano de
mesmo nome e drafts do agente carousel em `.vercel/carousel-r8-drafts/`.

## Resultado

**Nenhum bloqueador adicional concreto encontrado após a correção transform.**
Revisão independente **9/9 GREEN**, zero pulos, Node22.23.5.
Reexecução conjunta do validador do autor e do independente: **17/17 GREEN**,
zero falhas/pulos, 120,7 ms.

Comando executado com o Node22 portátil:

```powershell
.vercel/node22/node-v22.23.5-win-x64/node.exe --test .vercel/slider-revisao-r8.mjs .vercel/carousel-r8-drafts/validar-slider.mjs
```

O teste usa o **módulo draft real**. Injeta somente motor, agenda e uma fronteira
DOM instrumental de atributos, árvore, estilos e medidas fornecidas. Não
substitui `escolherTransicao`, controlador, captura ou preparação por respostas
prontas. Essa fronteira não calcula CSS/layout nem reproduz foco nativo.

## Provas independentes

- Quatro posições primárias usam eixo y nos dois sentidos; subabas usam x,
  incluindo volta. Primeiro estado, mesma posição e posições desconhecidas
  retornam null. O adaptador mantém whitelist explícita para que o fallback de
  resolverRota não transforme uma rota desconhecida em direção de Início.
- Cancelamento rápido invalida callbacks antigos: onUpdate/onComplete tardios
  não repintam a execução antiga nem limpam a nova. Conclusão síncrona, motor
  ausente/falho e fallback pausado encerram a execução. Bloqueio dinâmico pelo
  predicado interrompe a pintura e impede nova preparação.
- Clone real não conserva IDs, nomes de formulário, ação inline nem IDREF
  testada; controle clonado fica desativado. O ghost é inserido no body, fora
  do conteúdo, com inert/aria-hidden; limpeza é idempotente.
- Snapshot de contador em animação conserva **R$ 1.234,56** final e elimina
  **R$ 12,34** visual parcial. Remove wrappers de contador e estado parcial
  data-motion-cartao, com opacidade final/translate neutro.
- O conflito encontrado pelo root foi verificado diretamente: destino começa
  com translate12px e transform rotate(3deg)!important; Cards muda translate
  para none durante o slider; limpeza do slider **mantém none** e restaura
  transform e prioridade originais. Portanto, não ressuscita os12px antigos.
- No Extrato horizontal, topo/trilho não recebem transform; apenas o conteúdo
  desliza. Topo/trilho da cópia ficam invisíveis. Falha do motor ou desconexão
  do destino não deixam ghost/transform/recorte residual na fronteira exercitada.

## Integração observada na leitura do código

O `app.navegar` atual aguarda o render e substitui os filhos de #conteudo,
usando sequência para descartar respostas de navegação antigas. Porém, as
atualizações de abas e painéis descendentes do Extrato podem não alterar o
childList da raiz. Somente o observador antigo da raiz era insuficiente para
essa classe de atualização. O draft observa subtree/data-atual e filtra
mudanças de tela/posição, evitando remontagem por algarismos ou marcadores.

A URL #/transacoes/faturas ainda resolve a tela geral transacoes; a seleção
específica vem das abas/dataset. O draft leva isso em conta. Captura click/hash
antes do await de navegação, e limpa/cancela em reduced-motion, visibilitychange,
pagehide, entrada em campo editável, sem-casca, valores-ocultos e rota sair.
A validação desses listeners na revisão Node é estática; o comportamento real
de eventos e foco continua sendo um portão CUA, sem alegação de cobertura nativa.

## Portões que continuam com o root

Validar no app real, por CUA,375/393/1280 e ambos os temas: eixo/sentido percebido,
saída+entrada, foco/teclado/histórico, recorte e zero overflow horizontal, toggles
dinâmicos de movimento reduzido/valores ocultos, troca rápida e logout. Conferir
que não há cópia acessível/interativa ou resíduos após falha/cancelamento.
Não se declara layout, foco ou fluidez aprovados somente pelo teste Node.

Hashes SHA256 dos drafts revisados:

| Draft | SHA256 |
| --- | --- |
| motion-slider.js | 85d769077128a47b2759698dc5fa4f479cdc1c92f53483be554de3d8628a7f17 |
| motion-interface.js | a241baaf20bb236f6a59a07e6ff4e4418bd074f0677171218fac080415e73ff4 |
| motion-interface.css | 64bbe00482b0b5c0689bcd01a3c4c93c35b5aa8c061760f94ae4e0a6762a1adf |
