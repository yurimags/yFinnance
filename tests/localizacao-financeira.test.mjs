import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { definirIdioma, idiomaAtual } from '../src/web/idioma.js';
import { moeda } from '../src/web/formato.js';
import { criarLancamento } from '../src/web/lancamento-estado.js';
import { FILTRO_PADRAO, filtrosAtivos, rotuloDoDia, origemDoItem } from '../src/web/lancamentos-dados.js';
import { periodoDe, rotulo } from '../src/web/periodo.js';
import { completarSerie, seloDoPeriodo } from '../src/web/resumo-dados.js';
import { renderPlanos } from '../src/web/planos.js';

test('o extrato e o resumo mudam rótulos e datas, conservando IDs e nomes personalizados', (t) => {
  const idiomaOriginal = idiomaAtual();
  t.after(() => definirIdioma(idiomaOriginal));
  const semana = periodoDe('semana', '2026-11-17');
  const categorias = [{ categoria_id: 5, nome: 'Salário' }, { categoria_id: 77, nome: 'Café de João' }];
  const filtros = (categoria_id) => filtrosAtivos({ ...FILTRO_PADRAO, categoria_id, sentido: 'entrada' }, { categorias });
  const serie = () => completarSerie(semana, [{ periodo: '2026-11-17', saidas: -4250 }], '2026-11-17')[1];

  definirIdioma('pt-BR');
  assert.equal(filtros(5)[0].rotulo, 'Categoria: Salário');
  assert.equal(rotulo(semana, '2026-11-17'), '16 a 22 de novembro');
  assert.equal(rotuloDoDia('2026-11-16', '2026-11-18'), 'seg, 16 de nov');
  assert.deepEqual(serie(), { rotulo: 'ter', centavos: 4250, hoje: true });
  assert.equal(seloDoPeriodo({ periodo: semana, atual: 0, anterior: 0 }).texto, 'Mesmo gasto que na semana anterior');

  definirIdioma('en-US');
  assert.deepEqual(filtros(5), [{ chave: 'categoria_id', rotulo: 'Category: Salary' }, { chave: 'sentido', rotulo: 'Inflows only' }]);
  assert.equal(filtros(77)[0].rotulo, 'Category: Café de João');
  assert.equal(rotulo(semana, '2026-11-17'), 'November 16–22');
  assert.equal(rotuloDoDia('2026-11-16', '2026-11-18'), 'Mon, Nov 16');
  assert.equal(origemDoItem({ canal_entrada: 'telegram' }), 'via Telegram');
  assert.equal(origemDoItem({ canal_entrada: 'whatsapp' }), 'via WhatsApp');
  assert.deepEqual(serie(), { rotulo: 'Tue', centavos: 4250, hoje: true });
  assert.equal(seloDoPeriodo({ periodo: semana, atual: 0, anterior: 0 }).texto, 'Same spending as the previous week');
  assert.equal(filtrosAtivos({ ...FILTRO_PADRAO, de: '2026-11-17' })[0].rotulo, 'from Nov 17');
  assert.doesNotThrow(() => filtrosAtivos({ ...FILTRO_PADRAO, de: '2026-11-17', ate: '2026-11-10' }));
});

test('o formulário valida no idioma escolhido e envia o mesmo lançamento com centavos exatos', async (t) => {
  const idiomaOriginal = idiomaAtual();
  t.after(() => definirIdioma(idiomaOriginal));
  const pedidos = [];
  for (const [idioma, valor, erro] of [
    ['pt-BR', '1.234,56', 'Informe um valor maior que zero.'],
    ['en-US', '1,234.56', 'Enter an amount greater than zero.'],
  ]) {
    definirIdioma(idioma);
    const formulario = criarLancamento({
      api: async (url, opcoes) => { pedidos.push({ url, opcoes }); return {}; },
      uuid: () => 'id-localizacao', hojeISO: '2026-11-17', contas: [{ conta_id: 3, moeda: 'USD' }],
    });
    formulario.definir('valor', '0');
    assert.deepEqual(await formulario.enviar(), { ok: false, erro, campo: 'valor' });
    formulario.definir('valor', valor);
    formulario.definir('descricao', 'Café de João');
    formulario.escolherCategoria(5);
    assert.equal((await formulario.enviar()).ok, true);
  }
  assert.equal(pedidos.length, 2);
  assert.deepEqual(pedidos[0], pedidos[1]);
  assert.equal(pedidos[0].opcoes.corpo.valor_centavos, -123456);
  assert.equal(pedidos[0].opcoes.corpo.categoria_id, 5);
  assert.equal(pedidos[0].opcoes.corpo.descricao, 'Café de João');
});

class No {
  constructor(texto = '') {
    this.texto = texto;
    this.filhos = [];
    this.atributos = new Map();
    this.dataset = {};
    this.style = {};
  }
  set textContent(texto) { this.texto = texto; this.filhos = []; }
  get textContent() { return this.texto + this.filhos.map((no) => no.textContent).join(' '); }
  setAttribute(chave, valor) { this.atributos.set(chave, valor); }
  removeAttribute(chave) { this.atributos.delete(chave); }
  addEventListener() {}
  appendChild(no) { this.filhos.push(no); }
  append(...nos) { this.filhos.push(...nos); }
  replaceChildren(...nos) { this.filhos = nos; }
}

test('Planejar renderiza as duas línguas e apresenta parcelas por moeda sem combinar valores', async (t) => {
  const idiomaOriginal = idiomaAtual();
  const documentoOriginal = globalThis.document;
  globalThis.document = {
    createElement() { return new No(); },
    createElementNS() { return new No(); },
    createTextNode(texto) { return new No(texto); },
  };
  t.after(() => {
    if (documentoOriginal === undefined) delete globalThis.document;
    else globalThis.document = documentoOriginal;
    definirIdioma(idiomaOriginal);
  });
  const dados = {
    '/api/orcamentos': { situacao: { itens: [] } },
    '/api/assinaturas': { assinaturas: [] },
    '/api/parcelamentos': { parcelamentos: [{ parcelamento_id: 1, parcelas_futuras: 1 }, { parcelamento_id: 2, parcelas_futuras: 1 }] },
  };
  for (const [id, centavos, descricao] of [[1, -1250, 'Café de João'], [2, -7125, 'Assinatura do clube']]) {
    dados[`/api/parcelamentos/${id}`] = {
      parcelamento_id: id, conta_id: id, descricao, parcelas: [
        { data: '2099-11-17', valor_centavos: centavos, parcela_numero: 2, parcela_total: 2 },
      ],
    };
  }
  for (const [idioma, secao, parcela, data] of [
    ['pt-BR', 'Parcelas a vencer', 'Parcela 2/2', '17/11/2099'],
    ['en-US', 'Upcoming installments', 'Installment 2/2', '11/17/2099'],
  ]) {
    definirIdioma(idioma);
    const painel = renderPlanos({
      api: async (url) => { assert.ok(Object.hasOwn(dados, url), url); return dados[url]; },
      regime: 'competencia', primeiraParcela: { rotulo: '', abrir() {} },
      moedaDaConta: (id) => id === 1 ? 'USD' : 'BRL',
    });
    await setImmediate();
    for (const texto of [secao, parcela, data, 'Café de João', 'Assinatura do clube', moeda(1250, 'USD'), moeda(7125, 'BRL')]) {
      assert.ok(painel.textContent.includes(texto), `${texto} não encontrado em ${painel.textContent}`);
    }
    assert.ok(!painel.textContent.includes(moeda(8375, 'BRL')));
  }
});

test('diagnósticos de OCR são localizados sem traduzir nomes próprios nem expor erros do provedor', async (t) => {
  const { avisosDaImportacao, diagnosticoDeImportacao } = await import('../src/web/diagnosticos-importacao.js');
  const idiomaOriginal = idiomaAtual();
  t.after(() => definirIdioma(idiomaOriginal));
  const previa = {
    meta: { avisos: ['Revisão: meu extrato.pdf: Páginas sem texto legível: 2, 5.'] },
    arquivos: [
      { arquivo: 'Revisão: meu extrato.pdf', meta: { avisos: ['Páginas sem texto legível: 2, 5.'] } },
      { arquivo: 'Outro.pdf', meta: { avisos: [] } },
    ],
  };
  definirIdioma('pt-BR');
  assert.deepEqual(avisosDaImportacao(previa), previa.meta.avisos);
  definirIdioma('en-US');
  assert.deepEqual(avisosDaImportacao(previa), ['Revisão: meu extrato.pdf: Pages without readable text: 2, 5.']);
  assert.equal(diagnosticoDeImportacao('Confira e informe as compras no app.'),
    'Review and enter the purchases in the app.');
  assert.equal(diagnosticoDeImportacao('A leitura assistida falhou na validação. Confira a leitura local.'),
    'The assisted reading could not be validated. Review the locally extracted data.');
  assert.equal(diagnosticoDeImportacao('Resposta técnica não reconhecida do provedor'), 'Review the original document.');
});

test('importação traduz a inspeção, o motivo de duplicidade e o erro por arquivo, mantendo os dados originais', async (t) => {
  const { diagnosticoDeImportacao, erroDaImportacao, metodoDeMapeamento } = await import('../src/web/diagnosticos-importacao.js');
  const idiomaOriginal = idiomaAtual();
  t.after(() => definirIdioma(idiomaOriginal));
  const dados = {
    erro: 'Extrato: João.pdf: este PDF está protegido por senha ou criptografado',
    diagnostico_importacao: { arquivo: 'Extrato: João.pdf', erro: 'este PDF está protegido por senha ou criptografado' },
  };
  definirIdioma('pt-BR');
  assert.equal(erroDaImportacao(dados), dados.erro);
  assert.equal(metodoDeMapeamento('cabeçalho'), 'cabeçalho');
  definirIdioma('en-US');
  assert.equal(metodoDeMapeamento('cabeçalho'), 'column header');
  assert.equal(metodoDeMapeamento('conteúdo (85%)'), 'cell contents (85%)');
  assert.equal(diagnosticoDeImportacao('linha repetida dentro do próprio lote (igual à linha 18)'),
    'Repeated row in this batch (matches row 18).');
  assert.equal(diagnosticoDeImportacao('FITID Café-001 já importado'), 'FITID Café-001 was already imported.');
  assert.equal(erroDaImportacao(dados), 'Extrato: João.pdf: This PDF is password-protected or encrypted.');
  assert.equal(dados.diagnostico_importacao.arquivo, 'Extrato: João.pdf');
  const desconhecido = { ...dados, diagnostico_importacao: { arquivo: 'Extrato: João.pdf', erro: null } };
  assert.equal(erroDaImportacao(desconhecido), 'Extrato: João.pdf: Review this file before importing.');
});

test('a auditoria do titular localiza ação, campos e contexto gerado e preserva valores personalizados', async (t) => {
  const { acaoDaAuditoria, detalheDaAuditoria, entidadeDaAuditoria, descricaoDeInvariante } = await import('../src/web/auditoria-dados.js');
  const idiomaOriginal = idiomaAtual();
  t.after(() => definirIdioma(idiomaOriginal));
  const evento = { entidade: 'lote_importacao', acao: 'importar', contexto: 'importação de Fatura: Café.pdf' };
  const nomePersonalizado = { entidade: 'conta', acao: 'criar', depois: { nome: 'lançamento manual' } };
  const mudanca = { entidade: 'transacao', acao: 'atualizar', antes: { valor_centavos: 200, descricao: 'Revisão' } };
  definirIdioma('pt-BR');
  assert.equal(detalheDaAuditoria(evento), evento.contexto);
  assert.equal(detalheDaAuditoria(mudanca), 'valor_centavos, descricao');
  definirIdioma('en-US');
  assert.equal(acaoDaAuditoria(evento.acao), 'Imported');
  assert.equal(entidadeDaAuditoria(evento.entidade), 'Import batch');
  assert.equal(detalheDaAuditoria(evento), 'Imported Fatura: Café.pdf');
  assert.equal(detalheDaAuditoria(nomePersonalizado), 'lançamento manual');
  assert.equal(detalheDaAuditoria(mudanca), 'Amount, Description');
  assert.equal(descricaoDeInvariante({ nome: 'parcelamento_soma', descricao: 'O total diverge.' }),
    'The installments must add up to the plan total.');
});
