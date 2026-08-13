-- 013-renda-recorrente.sql — Fase 9: salário e outras rendas recorrentes.
--
-- A DECISÃO PRINCIPAL É NÃO CRIAR TABELA NENHUMA.
--
-- Renda mensal é, mecanicamente, a mesma coisa que uma assinatura: um valor
-- esperado, uma periodicidade, um dia do mês, uma conta de destino, uma data de
-- início e talvez uma de fim. A única diferença é o SINAL.
--
-- E `assinaturas.valor_centavos` já aceita valor positivo — o `CHECK` é
-- `<> 0`, não `< 0`. A projeção de `fluxo.mjs` soma `item.valor_centavos` com o
-- sinal que vier, então uma renda cadastrada como assinatura positiva já entra
-- na projeção de 12 meses como ENTRADA, sem uma linha de código novo.
--
-- Criar uma tabela `rendas` paralela custaria: uma segunda projeção, um segundo
-- detector de "não cadastradas", um segundo alerta de valor divergente e um
-- segundo caminho de vinculação com a transação real — quatro máquinas
-- duplicadas para expressar um sinal de menos. E duas fontes para "o que se
-- repete todo mês" é a forma clássica de os dois números divergirem.
--
-- O que muda de verdade é o COMPORTAMENTO pedido: "o app já contabilizar
-- automaticamente essa entrada". Até aqui, assinatura PROJETA e nunca cria
-- lançamento (ADR-0021) — o gasto só existe quando aparece no extrato. Para
-- salário isso não serve: quem não importa extrato nunca veria o dinheiro
-- entrar.

-- O TIPO é explícito, e não inferido do sinal.
--
-- `assinaturas.validar` fazia `valor_centavos = -Math.abs(bruto)` com o
-- comentário "assinatura é despesa", e essa linha é o que impedia cadastrar
-- renda: o valor era normalizado para negativo antes de chegar ao banco. A
-- tabela sempre aceitou positivo (`CHECK (valor_centavos <> 0)`); o código é
-- que não deixava.
--
-- Poderia ser inferido da categoria (categoria de receita → entrada), mas
-- `categoria_id` é opcional — e uma renda sem categoria viraria despesa em
-- silêncio, com o salário entrando NEGATIVO na projeção. Uma coluna resolve.
ALTER TABLE assinaturas ADD COLUMN tipo TEXT NOT NULL DEFAULT 'despesa'
  CHECK (tipo IN ('despesa', 'renda'));

ALTER TABLE assinaturas ADD COLUMN lancar_automatico INTEGER NOT NULL DEFAULT 0
  CHECK (lancar_automatico IN (0, 1));

-- O default cobre as já cadastradas: toda assinatura existente é despesa, o
-- que é verdade — até agora não havia como cadastrar outra coisa.

-- ⚠️ NASCE DESLIGADO, e continua desligado para toda assinatura já cadastrada.
--
-- Ligar isto inverte a regra mais importante da recorrência: o app passa a
-- CRIAR lançamento sozinho, em vez de esperar o extrato. Para quem importa
-- extrato, ligar significa contar o salário duas vezes — uma pelo
-- provisionamento e outra pelo arquivo do banco.
--
-- A proteção contra isso é `assinatura_id` na transação (migration 008): o
-- provisionador só cria se ainda não houver lançamento daquela assinatura
-- naquela data, e a tela de importação mostra o lançamento provisionado como
-- candidato a duplicata. Mas a proteção é do MESMO app — ela não sabe que o
-- depósito que veio no OFX é o mesmo salário. Por isso a escolha é do usuário,
-- explicada na tela, e não um padrão.
