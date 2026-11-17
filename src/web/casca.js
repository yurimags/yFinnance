export const AREAS = [
  { id: 'resumo', rotulo: 'Resumo' },
  { id: 'lancamentos', rotulo: 'Lançamentos' },
  { id: 'planos', rotulo: 'Planos' },
  { id: 'mais', rotulo: 'Mais' },
];
export const ROTA_PADRAO = 'resumo';
const rotas = new Map([
  ['resumo', ['resumo', 'painel']], ['painel', ['resumo', 'painel']], ['relatorios', ['resumo', 'relatorios']],
  ['lancamentos', ['lancamentos', 'transacoes']], ['transacoes', ['lancamentos', 'transacoes']],
  ['faturas', ['lancamentos', 'faturas']], ['importar', ['lancamentos', 'importar']],
  ['planos', ['planos', 'orcamentos']], ['orcamentos', ['planos', 'orcamentos']],
  ['assinaturas', ['planos', 'assinaturas']], ['fluxo', ['planos', 'fluxo']],
  ['mais', ['mais', 'mais']], ['categorias', ['mais', 'categorias']], ['ajustes', ['mais', 'ajustes']], ['contas', ['mais', 'contas']],
]);
export function resolverRota(nome) {
  const [area, tela] = rotas.get(nome) ?? rotas.get(ROTA_PADRAO);
  return { area, tela };
}
