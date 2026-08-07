-- 007-saldos-completos.sql — `v_saldos` passa a carregar a conta inteira.
--
-- DEFEITO QUE ESTA MIGRATION CORRIGE (achado ao ligar a tela de faturas):
--
-- `v_saldos` projetava apenas conta_id, nome, tipo, moeda, arquivada,
-- saldo_inicial_centavos, saldo_centavos e qtd_transacoes. Mas ela é a ÚNICA
-- fonte de `estado.contas` no frontend — `contas.listar()` lê daqui.
--
-- Consequências medidas:
--   * o cabeçalho da tela de faturas escrevia "fecha dia undefined";
--   * o formulário de edição de conta lia `c.instituicao` e `c.dia_fechamento`
--     de um objeto que não os tem: editar um cartão perdia o ciclo da fatura
--     (e era recusado pelo validador), e editar qualquer conta apagava a
--     instituição e jogava `data_saldo_inicial` para hoje.
--
-- A correção é `c.*`: a view deixa de ser uma projeção parcial e passa a ser
-- "a conta, mais o saldo calculado". Nenhuma coluna some, então nada que já
-- consumia a view quebra.
--
-- O saldo continua CALCULADO, nunca guardado — é a regra 4.5, e é o motivo de
-- a view existir.

DROP VIEW v_saldos;

CREATE VIEW v_saldos AS
SELECT
  c.*,
  c.saldo_inicial_centavos + ifnull((
    SELECT sum(t.valor_centavos) FROM transacoes t WHERE t.conta_id = c.conta_id
  ), 0) AS saldo_centavos,
  (SELECT count(*) FROM transacoes t WHERE t.conta_id = c.conta_id) AS qtd_transacoes,
  -- Quanto do limite do cartão a dívida atual consome. NULL para quem não é
  -- cartão, e NULL também para cartão sem limite informado: dividir por zero
  -- ou por nada devolveria um número que não significa nada.
  CASE
    WHEN c.tipo = 'cartao_credito' AND ifnull(c.limite_total_centavos, 0) > 0
      THEN abs(c.saldo_inicial_centavos + ifnull((
             SELECT sum(t.valor_centavos) FROM transacoes t WHERE t.conta_id = c.conta_id
           ), 0))
    ELSE NULL
  END AS usado_do_limite_centavos
FROM contas c;
