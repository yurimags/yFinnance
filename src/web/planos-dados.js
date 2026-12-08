import { idiomaAtual } from './idioma.js';

export function progressoOrcamento(item) {
  const { disponivel_centavos: disponivel, gasto_centavos: gasto, restante_centavos: restante } = item;
  const fracao = disponivel > 0 ? gasto / disponivel : Number(gasto > 0);
  return { fracao: Math.max(0, Math.min(1, fracao)), estouro: Math.max(0, -restante) };
}

export function recorrenciasDoMes(assinaturas, projecoes, linhas, hoje) {
  const mes = hoje.slice(0, 7);
  const porId = new Map(assinaturas.filter((a) => a.tipo !== 'renda').map((assinatura) => [
    assinatura.assinatura_id,
    { assinatura, valorMes: 0, vinculado: false, vencimento: null, previsaoSemData: false, dataAgrupada: false },
  ]));

  for (const linha of linhas) {
    const item = porId.get(linha.assinatura_id);
    if (!item) continue;
    if (linha.data.startsWith(mes)) {
      item.valorMes -= linha.valor_centavos;
      item.vinculado = true;
    }
    if (linha.data > hoje && (!item.vencimento || linha.data < item.vencimento)) item.vencimento = linha.data;
  }

  for (const projecao of projecoes) {
    for (const previsao of projecao.itens) {
      const item = porId.get(previsao.assinatura_id);
      if (!item || item.assinatura.ativa !== 1) continue;
      const data = previsao.data_prevista;
      if (projecao.mes_referencia === mes) {
        item.valorMes -= previsao.valor_centavos;
        item.previsaoSemData ||= data < hoje;
      }
      if (data >= hoje && (!item.vencimento || data < item.vencimento)) {
        item.vencimento = data;
        item.dataAgrupada = item.assinatura.periodicidade === 'semanal' && previsao.vezes > 1;
      }
    }
  }

  const itens = [...porId.values()]
    .filter(({ assinatura, vinculado, valorMes }) => vinculado || valorMes !== 0
      || (assinatura.ativa === 1 && (!assinatura.data_fim || assinatura.data_fim >= hoje)))
    .sort((a, b) => (a.vencimento ?? '9999').localeCompare(b.vencimento ?? '9999')
      || a.assinatura.nome?.localeCompare(b.assinatura.nome, idiomaAtual()) || 0);
  return { itens, total: itens.reduce((soma, i) => soma + i.valorMes, 0) };
}

export function parcelasPorMes(detalhes, hoje) {
  const grupos = new Map();
  for (const { parcelamento_id: id, descricao, conta_id, parcelas } of detalhes) {
    for (const parcela of parcelas) {
      if (parcela.data <= hoje) continue;
      const mes = parcela.data.slice(0, 7);
      const grupo = grupos.get(mes) ?? { mes, total: 0, itens: [] };
      const valor = -parcela.valor_centavos;
      grupo.total += valor;
      grupo.itens.push({ ...parcela, id, descricao, valor, ...(conta_id == null ? {} : { conta_id }) });
      grupos.set(mes, grupo);
    }
  }
  return [...grupos.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((grupo) => {
    grupo.itens.sort((a, b) => a.data.localeCompare(b.data) || a.id - b.id);
    return grupo;
  });
}
