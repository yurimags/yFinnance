# Slider R8 — aplicação e API reais

Conferência em 07/12/2026 pelo CUA, sem respostas interceptadas. Backend do
candidato em `127.0.0.1:8751`, PostgreSQL17.6 isolado em
`127.0.0.1:55437/yf_lancamento_sintetico`. Fixture exclusiva
`teste-slider-r8-8c88c51a-4b32-4a39-96c2-649085b43673`: três contas, sete
lançamentos, parcelamento, orçamento e recorrência sintéticos. Credencial não
incluída neste registro.

O launcher local ignorado serviu os estáticos pela allowlist fixa, como o CDN
da Netlify, com a CSP exata do produto. A API original continuou recusando
`Sec-Fetch-Site: cross-site` com403. Nenhuma proteção do produto foi alterada.
Login e carregamentos consumiram a API e o banco reais.

## Observações

- Computador Chrome1920px, claro: login, Início, Extrato/Tudo/Faturas,
  Planejar/Orçamentos. Visual recuperado, números finais e orçamento coerentes.
- Navegador integrado393×852 e375×812: login, Início, Extrato, Faturas,
  Importar, Tudo, Perfil, Aparência, Planejar e Orçamentos.
- Quadro real ao trocar Início→Extrato: entrada `translateY(852px)` e saída
  `translateY(0px)`. O conteúdo usa o eixo vertical também com menu inferior.
- Volta Importar→Tudo: entrada `translateX(-346px)`, saída `translateX(0px)`.
- Planejar→Orçamentos: amostras da saída `translateX(-29.6758px)` e
  `translateX(-78.9077px)`; entrada316.324px e267.092px. A cópia tinha
  `inert`, `aria-hidden=true` e zero IDs. Não ocupava o conteúdo ativo.
- Após concluir: zero janelas de cópia e zero transformações residuais de
  painel. Os indicadores de aba mantiveram sua própria transformação.
- Cliques rápidos Extrato→Perfil→Início: resultado final Início, sem cópias
  remanescentes. Leituras imediatas antes da resposta da API ainda exibiram
  a tela anterior; a conferência final aguardou o render real.
- Claro e escuro conferidos visualmente no celular; escuro também1280×900
  no computador. Conteúdo rolável das tabelas permanece contido no cartão.
- Sem transbordamento da página:393/393 ou378/393;360/375;1265/1280;
  1905/1920 (`scrollWidth/innerWidth`).
- Ocultar valores cancelou cifras animadas e cópias: ambos zero. Mostrar
  valores restaurou a visualização final.
- Teclado Enter nos links Planejar e Orçamentos abriu as telas corretas;
  foco final no link Orçamentos. Foco não entrou na cópia visual.
- Console do navegador integrado: zero mensagens de erro/aviso coletadas.
- Viewport temporário restaurado; abas locais fechadas; processos locais
  encerrados antes da suíte final.

## Limites

Essa rodada valida a apresentação com dados sintéticos e a API real. Não é
uma nova validação de layouts bancários reais nem dos canais externos.
Movimento reduzido dinâmico e falhas do motor têm regressões instrumentais;
não se alterou a preferência de acessibilidade do sistema do titular.
As evidências hospedadas e a suíte final são registradas separadamente.

Revisão final independente da integração: os três arquivos Motion integrados
conferiram byte a byte com os drafts revisados. Os blocos de autenticação,
capabilities, cache, assistente, retry e descarte de respostas antigas do Resumo
permaneceram iguais à revisão segura anterior. A comparação direta dos 135
originais e das 135 cópias de resguardo encontrou zero divergências de SHA/bytes.
Essa revisão não substitui a conferência de layout acima.
