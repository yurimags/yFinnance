# Slider de navegação do yFinnance

Pedido explícito do titular em07/12: Carousel/Slider Transition vertical entre abas do menu principal e horizontal nas subabas dos menus, com subagentes. Reaproveitar Motion15.0.1 já recuperado. O titular dispensou confirmações rotineiras; esta especificação registra decisões técnicas sem criar uma rodada de aprovação.

O conteúdo entre Início, Extrato, Planejar e Perfil desliza no eixo vertical, inclusive no celular. Dentro de uma área, as subabas visíveis deslizam no eixo horizontal, seguindo sua ordem visual. Ir adiante e voltar usam sentidos opostos. O trilho/indicador do menu continua acompanhando a posição física de seus links; os eixos pedidos se aplicam ao conteúdo das telas. Primeiro carregamento, mesma seleção e rota sem posição conhecida não inventam direção.

Transição com painel anterior de saída e painel novo de entrada. O anterior pode ser uma cópia visual efêmera, inert/aria-hidden/pointer-events:none, sem IDs duplicados, nunca usado para executar ações ou guardar estado. Fica fora de#conteudo para não reativar seus observadores e deve ser removido em toda conclusão/cancelamento. Nenhuma transição cruza autenticação, exclusão ou troca de conta. O novo painel é a fonte real dos dados; não se atrasam requisições nem se automatizam mutações.

Manter rolagem natural; não capturar swipe vertical global. Navegação continua por links/teclado/histórico. Cliques rápidos cancelam trabalho anterior e deixam a última seleção. Com movimento reduzido, aba oculta, conteúdo desconectado ou motor ausente/falho, mostrar estado final imediatamente. Restaurar estilos e retirar cópias por finally/fallback; não esconder telas permanentemente. Zero overflow horizontal em375/393/1280, temas claro/escuro, foco preservado e números finais exatos.

Limites: nenhum pacote novo, CDN, gasto, relaxamento de CSP/TLS/RLS/sessão, migration, mudança financeira ou descarte de trabalho do dono. Produção permanece bloqueada pelos portões operacionais já registrados; publicar este refino somente na homologação após validação.
