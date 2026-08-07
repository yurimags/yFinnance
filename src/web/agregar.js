/**
 * agregar.js — as contas que a tela faz sozinha, sem DOM e sem rede.
 *
 * Existe separado por um motivo só: é o que dá para testar no `node --test`.
 * `componentes.js` e `telas.js` tocam `document` na primeira linha útil, então
 * a lógica que decide QUAL coluna o cursor está lendo e QUEM recebeu o dinheiro
 * ficaria fora de qualquer portão se morasse lá dentro.
 *
 * Nada aqui formata: quem formata é `formato.js` (regra 6.8 no navegador).
 */

/**
 * Coluna sob a coordenada `x` (pixels a partir da esquerda do gráfico).
 *
 * É aqui que mora a fluidez do gráfico. A versão anterior punha `title=` em
 * cada coluna e deixava o balão nativo do navegador resolver: ele só aparece
 * depois de ~1 s com o cursor PARADO, sair de uma coluna e entrar na vizinha
 * reinicia essa espera, e o `gap` entre colunas é faixa morta — não há
 * elemento a que o `title` pertença.
 *
 * Este mapeamento inverte a lógica: a largura inteira é dividida em `n` faixas
 * e TODO pixel — inclusive os do vão, e os muito acima ou abaixo das barras —
 * pertence a exatamente uma coluna. Não existe posição do cursor sobre o
 * gráfico que não responda.
 */
export function indiceDaColuna(x, largura, quantidade) {
  if (!(quantidade > 0) || !(largura > 0)) return 0;
  return Math.min(quantidade - 1, Math.max(0, Math.floor((x / largura) * quantidade)));
}

/**
 * "Para quem foi" um lançamento.
 *
 * `contraparte` é o campo próprio; quando o extrato não trouxe um, a descrição
 * é o que sobra de identificação real. Inventar "Diversos" apagaria a única
 * pista que existe.
 */
export function paraQuem(t) {
  const c = String(t.contraparte ?? '').trim();
  if (c) return c;
  const d = String(t.descricao ?? '').trim();
  return d || 'Sem identificação';
}

/**
 * Soma por contraparte, do maior para o menor.
 *
 * Trabalha em valor ABSOLUTO porque quem chama já separou o sentido (só saídas
 * ou só entradas); misturar os dois faria um estorno cancelar a despesa que ele
 * estorna e a contraparte sumiria da lista com total zero.
 */
export function porContraparte(linhas) {
  const mapa = new Map();
  for (const t of linhas) {
    const nome = paraQuem(t);
    const atual = mapa.get(nome) ?? { nome, total: 0, quantidade: 0 };
    atual.total += Math.abs(Number(t.valor_centavos) || 0);
    atual.quantidade += 1;
    mapa.set(nome, atual);
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Soma dos valores absolutos — o total que o detalhe tem de explicar. */
export function somaAbsoluta(linhas) {
  return linhas.reduce((s, t) => s + Math.abs(Number(t.valor_centavos) || 0), 0);
}

/**
 * Confere se o detalhe carregado explica o total exibido na linha.
 *
 * Uma tabela agregada e uma lista de lançamentos são DUAS consultas, com dois
 * filtros escritos à mão. Elas divergirem é questão de tempo — e divergir em
 * silêncio é o defeito que este projeto recusa. Quem chama mostra o aviso.
 */
export function conferir({ esperadoCentavos = null, esperadoQuantidade = null }, linhas) {
  const problemas = [];
  if (esperadoCentavos !== null && somaAbsoluta(linhas) !== Math.abs(esperadoCentavos)) {
    problemas.push(`a soma dos lançamentos (${somaAbsoluta(linhas)}) não bate com o total da linha (${Math.abs(esperadoCentavos)})`);
  }
  if (esperadoQuantidade !== null && linhas.length !== esperadoQuantidade) {
    problemas.push(`${linhas.length} lançamento(s) carregados, ${esperadoQuantidade} esperados`);
  }
  return problemas;
}
