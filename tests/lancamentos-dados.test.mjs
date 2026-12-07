import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FILTRO_PADRAO, filtroDosArgs, consultaDoFiltro, filtrosAtivos, rotuloDoDia,
  dataDoItem, agruparPorDia, origemDoItem, marcarRepetidas, podeMarcarImportacao,
} from '../src/web/lancamentos-dados.js';

const HOJE = '2026-11-17';

test('a prévia só permite marcar a compra igual depois da decisão explícita', () => {
  assert.equal(podeMarcarImportacao({ situacao: 'suspeita', duplicidade: { pendente: true } }), false);
  assert.equal(podeMarcarImportacao({ situacao: 'nova', duplicidade: { pendente: false, decisao: 'distinta' } }), true);
  assert.equal(podeMarcarImportacao({ situacao: 'duplicada', duplicidade: { pendente: false, decisao: 'repetida' } }), false);
  assert.equal(podeMarcarImportacao({ situacao: 'suspeita' }), true);
});

test('FILTRO_PADRAO tem o formato literal da tela', () => {
  assert.deepEqual(FILTRO_PADRAO, {
    conta_id: '', categoria_id: '', de: '', ate: '', busca: '', sentido: '', conciliado: '',
    sem_categoria: false, origem: '', ordenar_por: 'data', ordem: 'desc',
  });
  assert.ok(Object.isFrozen(FILTRO_PADRAO), 'ninguém altera o padrão por engano');
});

test('filtroDosArgs: atalho de categoria do Resumo descarta busca e conta e mantém a ordenação', () => {
  const atual = { ...FILTRO_PADRAO, busca: 'velha', conta_id: '7', origem: 'ofx', ordenar_por: 'valor', ordem: 'asc' };
  const f = filtroDosArgs(['categoria', '1', 'de', '2026-11-01', 'ate', '2026-11-30'], atual);
  assert.deepEqual(f, {
    ...FILTRO_PADRAO, categoria_id: '1', de: '2026-11-01', ate: '2026-11-30', sentido: 'saida',
    ordenar_por: 'valor', ordem: 'asc',
  });
  assert.equal(atual.busca, 'velha', 'não altera o filtro recebido');
});

test('filtroDosArgs: atalho de período começa limpo', () => {
  const f = filtroDosArgs(['periodo', '2026-11-09', '2026-11-15'], { ...FILTRO_PADRAO, busca: 'x', sentido: 'entrada' });
  assert.deepEqual(f, { ...FILTRO_PADRAO, de: '2026-11-09', ate: '2026-11-15' });
});

test('filtroDosArgs: formatos antigos continuam', () => {
  const base = { ...FILTRO_PADRAO, conta_id: '3', busca: 'antes' };
  assert.equal(filtroDosArgs(['busca', 'caf%C3%A9'], base).busca, 'café');
  assert.deepEqual(filtroDosArgs(['mes', '2026-11'], FILTRO_PADRAO), { ...FILTRO_PADRAO, de: '2026-11-01', ate: '2026-11-30' });
  assert.deepEqual(filtroDosArgs(['mes', '2028-02'], FILTRO_PADRAO), { ...FILTRO_PADRAO, de: '2028-02-01', ate: '2028-02-29' });
  assert.deepEqual(filtroDosArgs(['conta', '9'], base), { ...base, conta_id: '9' });
  assert.deepEqual(filtroDosArgs(['sem-categoria'], base), { ...base, conta_id: '', sem_categoria: true });
  assert.deepEqual(filtroDosArgs(['categoria', '4'], { ...base, sem_categoria: true }), { ...base, categoria_id: '4', sem_categoria: false });
});

test('filtroDosArgs: args vazios ou desconhecidos devolvem o atual', () => {
  const atual = { ...FILTRO_PADRAO, busca: 'mercado' };
  assert.equal(filtroDosArgs([], atual), atual);
  assert.equal(filtroDosArgs(undefined, atual), atual);
  assert.deepEqual(filtroDosArgs(['mes', 'xx'], atual), atual);
  assert.deepEqual(filtroDosArgs(['busca', '%E0%A4%A'], atual).busca, '%E0%A4%A', 'URI malformada não derruba a tela');
});

test('consultaDoFiltro: monta a query literal', () => {
  const f = { ...FILTRO_PADRAO, conta_id: '2', sem_categoria: true, busca: 'café' };
  assert.deepEqual(consultaDoFiltro(f, { regime: 'caixa', limite: 100, deslocamento: 200 }), {
    conta_id: '2', categoria_id: '', de: '', ate: '', busca: 'café', sentido: '', conciliado: '',
    sem_categoria: '1', origem: '', ordenar_por: 'data_caixa', ordem: 'desc',
    regime: 'caixa', limite: 100, deslocamento: 200,
  });
  assert.equal(consultaDoFiltro(FILTRO_PADRAO, { regime: 'competencia', limite: 100, deslocamento: 0 }).sem_categoria, '');
});

test('filtrosAtivos: pílulas removíveis, sem a busca', () => {
  const contas = [{ conta_id: 5, nome: 'Cartão' }];
  const categorias = [{ categoria_id: 1, nome: 'Mercado' }];
  const f = {
    ...FILTRO_PADRAO, conta_id: '5', categoria_id: '1', de: '2026-11-01', ate: '2026-11-30',
    busca: 'pão', sentido: 'saida', origem: 'ofx', conciliado: '0', sem_categoria: true,
  };
  assert.deepEqual(filtrosAtivos(f, { contas, categorias }), [
    { chave: 'conta_id', rotulo: 'Conta: Cartão' },
    { chave: 'categoria_id', rotulo: 'Categoria: Mercado' },
    { chave: 'periodo', rotulo: '1 a 30 de novembro' },
    { chave: 'sentido', rotulo: 'Só saídas' },
    { chave: 'origem', rotulo: 'Origem: arquivo OFX' },
    { chave: 'conciliado', rotulo: 'Não conferidos' },
    { chave: 'sem_categoria', rotulo: 'Sem categoria' },
  ]);
  assert.deepEqual(filtrosAtivos(FILTRO_PADRAO, { contas, categorias }), []);
});

test('filtrosAtivos: período parcial, entre meses e ids sem nome', () => {
  const r = (f) => filtrosAtivos({ ...FILTRO_PADRAO, ...f }, { contas: [], categorias: [] });
  assert.deepEqual(r({ de: '2026-11-09' }), [{ chave: 'periodo', rotulo: 'desde 9 de nov' }]);
  assert.deepEqual(r({ ate: '2026-11-09' }), [{ chave: 'periodo', rotulo: 'até 9 de nov' }]);
  assert.deepEqual(r({ de: '2026-11-09', ate: '2026-11-09' }), [{ chave: 'periodo', rotulo: '9 de novembro' }]);
  assert.deepEqual(r({ de: '2026-10-28', ate: '2026-11-03' }), [{ chave: 'periodo', rotulo: '28 de out a 3 de nov' }]);
  assert.deepEqual(r({ de: '2025-12-28', ate: '2026-01-03' }), [{ chave: 'periodo', rotulo: '28 de dez de 2025 a 3 de jan de 2026' }]);
  assert.deepEqual(r({ conta_id: '99', sentido: 'entrada', conciliado: '1' }), [
    { chave: 'conta_id', rotulo: 'Conta: #99' },
    { chave: 'sentido', rotulo: 'Só entradas' },
    { chave: 'conciliado', rotulo: 'Conferidos' },
  ]);
});

test('rotuloDoDia: hoje, ontem, dia da semana e virada de ano', () => {
  assert.equal(rotuloDoDia('2026-11-17', HOJE), 'hoje');
  assert.equal(rotuloDoDia('2026-11-16', HOJE), 'ontem');
  assert.equal(rotuloDoDia('2026-11-09', HOJE), 'seg, 9 de nov');
  assert.equal(rotuloDoDia('2026-11-14', HOJE), 'sáb, 14 de nov');
  assert.equal(rotuloDoDia('2025-12-31', '2026-01-01'), 'ontem');
  assert.equal(rotuloDoDia('2025-12-31', '2026-01-05'), 'qua, 31 de dez de 2025');
  assert.equal(rotuloDoDia('2026-11-18', HOJE), 'qua, 18 de nov', 'data futura não vira amanhã');
});

test('dataDoItem: caixa usa data_caixa quando existe', () => {
  const t = { data: '2026-11-03', data_caixa: '2026-12-10' };
  assert.equal(dataDoItem(t, 'competencia'), '2026-11-03');
  assert.equal(dataDoItem(t, 'caixa'), '2026-12-10');
  assert.equal(dataDoItem({ data: '2026-11-03', data_caixa: null }, 'caixa'), '2026-11-03');
  assert.equal(dataDoItem({ data: '2026-11-03' }, 'caixa'), '2026-11-03');
});

test('agruparPorDia: regime de caixa agrupa e rotula pela data de caixa', () => {
  const linhas = [
    { transacao_id: 1, data: '2026-11-03', data_caixa: '2026-11-17' },
    { transacao_id: 2, data: '2026-11-16', data_caixa: null },
    { transacao_id: 3, data: '2026-11-15', data_caixa: '2026-11-16' },
  ];
  const g = agruparPorDia(linhas, { regime: 'caixa', hojeISO: HOJE });
  assert.deepEqual(g.map((x) => [x.data, x.rotulo, x.itens.map((i) => i.transacao_id)]), [
    ['2026-11-17', 'hoje', [1]],
    ['2026-11-16', 'ontem', [2, 3]],
  ]);
  const c = agruparPorDia(linhas, { regime: 'competencia', hojeISO: HOJE });
  assert.deepEqual(c.map((x) => x.data), ['2026-11-03', '2026-11-16', '2026-11-15']);
});

test('agruparPorDia: ordenação por valor devolve um grupo só, na ordem recebida', () => {
  const linhas = [{ transacao_id: 9, data: '2026-11-01' }, { transacao_id: 2, data: '2026-11-17' }];
  assert.deepEqual(agruparPorDia(linhas, { regime: 'competencia', hojeISO: HOJE, porData: false }), [
    { data: null, rotulo: null, itens: linhas },
  ]);
  assert.deepEqual(agruparPorDia([], { regime: 'competencia', hojeISO: HOJE }), []);
});

test('agruparPorDia: duas páginas com o mesmo dia na fronteira formam um grupo só', () => {
  const p1 = [{ transacao_id: 5, data: '2026-11-17' }, { transacao_id: 4, data: '2026-11-16' }];
  const p2 = [{ transacao_id: 3, data: '2026-11-16' }, { transacao_id: 2, data: '2026-11-10' }];
  const g = agruparPorDia([...p1, ...p2], { regime: 'competencia', hojeISO: HOJE });
  assert.deepEqual(g.map((x) => [x.rotulo, x.itens.map((i) => i.transacao_id)]), [
    ['hoje', [5]], ['ontem', [4, 3]], ['ter, 10 de nov', [2]],
  ]);
});

test('origemDoItem: canal vence origem, importado, recorrente e cartão', () => {
  const corrente = { tipo: 'conta_corrente' };
  const cartao = { tipo: 'cartao_credito' };
  assert.equal(origemDoItem({ origem: 'ofx', canal_entrada: 'whatsapp' }, corrente), 'pelo WhatsApp');
  assert.equal(origemDoItem({ origem: 'manual', canal_entrada: 'telegram' }, cartao), 'pelo Telegram');
  for (const o of ['ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura']) {
    assert.equal(origemDoItem({ origem: o, canal_entrada: null }, cartao), 'importado', o);
  }
  assert.equal(origemDoItem({ origem: 'recorrencia' }, corrente), 'recorrente');
  assert.equal(origemDoItem({ origem: 'manual', canal_entrada: null }, cartao), 'no cartão');
  assert.equal(origemDoItem({ origem: 'manual', canal_entrada: null }, corrente), '');
  assert.equal(origemDoItem({ origem: 'manual' }, undefined), '');
});

test('marcarRepetidas: só a cópia dentro do arquivo é repetida, pelo hash', () => {
  const itens = [
    { linha: 1, situacao: 'nova', hash_dedupe: 'h1' },
    { linha: 2, situacao: 'duplicada', hash_dedupe: 'h1', motivo: 'qualquer texto' },
    { linha: 3, situacao: 'duplicada', hash_dedupe: 'h1' },
    { linha: 4, situacao: 'duplicada', hash_dedupe: 'h9', motivo: 'repetida no arquivo' },
  ];
  const r = marcarRepetidas(itens);
  assert.deepEqual(r.map((i) => [i.linha, i.repetidaNoArquivo]), [[1, false], [2, true], [3, true], [4, false]]);
  assert.equal(itens[1].repetidaNoArquivo, undefined, 'não altera os itens recebidos');
  assert.deepEqual(marcarRepetidas(undefined), []);
});

test('consultaDoFiltro: em caixa, ordenar por data usa a data de caixa (mesma do agrupamento)', () => {
  const caixa = consultaDoFiltro(FILTRO_PADRAO, { regime: 'caixa', limite: 100, deslocamento: 0 });
  assert.equal(caixa.ordenar_por, 'data_caixa');
  assert.equal(consultaDoFiltro(FILTRO_PADRAO, { regime: 'competencia', limite: 100, deslocamento: 0 }).ordenar_por, 'data');
  assert.equal(consultaDoFiltro({ ...FILTRO_PADRAO, ordenar_por: 'valor' }, { regime: 'caixa', limite: 100, deslocamento: 0 }).ordenar_por, 'valor');
  assert.equal(FILTRO_PADRAO.ordenar_por, 'data', 'o filtro da tela continua dizendo Data');
});

test('marcarRepetidas: cópia de um lançamento que já existe no banco não é "repetida no arquivo"', () => {
  // O servidor marca as duas cópias como existentes quando o hash já está no banco:
  // nenhuma entra, e a tela não pode mandar lançar a outra à mão.
  const conflito = { transacao_id: 9, data: '2026-11-10', valor_centavos: -4290, descricao: 'COMPRA' };
  const itens = [
    { linha: 1, situacao: 'duplicada', hash_dedupe: 'h5', conflito },
    { linha: 2, situacao: 'duplicada', hash_dedupe: 'h5', conflito },
  ];
  assert.deepEqual(marcarRepetidas(itens).map((i) => i.repetidaNoArquivo), [false, false]);
});
