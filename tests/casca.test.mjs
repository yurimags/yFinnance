import test from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, resolverRota } from '../src/web/casca.js';
test('as rotas antigas abrem a área nova certa', () => {
  assert.deepEqual(resolverRota('painel'), { area: 'resumo', tela: 'painel' });
  assert.deepEqual(resolverRota('transacoes'), { area: 'lancamentos', tela: 'transacoes' });
  assert.deepEqual(resolverRota('orcamentos'), { area: 'planos', tela: 'orcamentos' });
  assert.deepEqual(resolverRota('assinaturas'), { area: 'planos', tela: 'assinaturas' });
  assert.deepEqual(resolverRota('categorias'), { area: 'mais', tela: 'categorias' });
  assert.deepEqual(resolverRota('ajustes'), { area: 'mais', tela: 'ajustes' });
  assert.deepEqual(resolverRota('relatorios'), { area: 'resumo', tela: 'relatorios' });
});
test('rota desconhecida, vazia ou hostil abre o Resumo', () => {
  for (const r of ['', 'nao-existe', '__proto__', 'constructor', undefined]) {
    assert.deepEqual(resolverRota(r), { area: 'resumo', tela: 'painel' });
  }
});
test('são quatro áreas, nesta ordem', () => {
  assert.deepEqual(AREAS.map((a) => a.id), ['resumo', 'lancamentos', 'planos', 'mais']);
});

test('áreas novas e telas secundárias conservam o destino',()=>{ for (const [r,area,tela] of [['resumo','resumo','painel'],['lancamentos','lancamentos','transacoes'],['planos','planos','planos'],['mais','mais','mais'],['faturas','lancamentos','faturas'],['importar','lancamentos','importar'],['fluxo','planos','fluxo'],['contas','mais','contas']]) assert.deepEqual(resolverRota(r),{area,tela}); });

test('as telas de WhatsApp, Instagram e Aparência mantêm Mais selecionado', () => {
  for (const tela of ['whatsapp', 'instagram', 'aparencia']) {
    assert.deepEqual(resolverRota(tela), { area: 'mais', tela });
  }
});

test('as telas de assinatura, dados e saída mantêm Mais selecionado', () => {
  for (const tela of ['minha-assinatura', 'meus-dados', 'sair']) {
    assert.deepEqual(resolverRota(tela), { area: 'mais', tela });
  }
});

test('o endereço do Open Finance volta a Mais quando o ambiente não habilita a integração', () => {
  assert.deepEqual(resolverRota('open-finance'), { area: 'mais', tela: 'mais' });
});

test('o ambiente com Open Finance abre a tela de conexões dentro de Mais', () => {
  assert.deepEqual(resolverRota('open-finance', { openFinanceDisponivel: true }), {
    area: 'mais', tela: 'open-finance',
  });
});
