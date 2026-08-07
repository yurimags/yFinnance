/**
 * `agregar.js` — as contas que a tela faz sozinha.
 *
 * Este arquivo existe porque as duas melhorias de interface que ele cobre têm,
 * cada uma, um jeito silencioso de dar errado:
 *
 *   1. o gráfico com "ponto certo" para o cursor. A leitura por coluna é um
 *      mapeamento de pixel → índice, e um mapeamento com vão, com sobreposição
 *      ou que estoure a última coluna não *parece* quebrado — só responde
 *      errado de vez em quando, que é exatamente o sintoma reclamado;
 *
 *   2. o detalhamento "quem recebeu este valor". Ele mostra uma lista ao lado
 *      de um total que veio de OUTRA consulta. Se os dois discordarem, a tela
 *      exibe uma lista plausível que não explica o número — o defeito mais
 *      caro que este projeto conhece. `conferir` é o que transforma isso em
 *      aviso visível, e por isso é testado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { indiceDaColuna, paraQuem, porContraparte, somaAbsoluta, conferir } from '../src/web/agregar.js';

// ---------------------------------------------------------------------------
// indiceDaColuna
// ---------------------------------------------------------------------------

test('cada pixel da largura pertence a exatamente uma coluna', () => {
  const largura = 1200;
  const n = 12;
  // A propriedade que interessa: varrendo a largura pixel a pixel, o índice
  // nunca falha, nunca repete fora de ordem e nunca sai da faixa.
  let anterior = 0;
  for (let x = 0; x < largura; x++) {
    const i = indiceDaColuna(x, largura, n);
    assert.ok(Number.isInteger(i), `x=${x} deu índice não inteiro`);
    assert.ok(i >= 0 && i < n, `x=${x} saiu da faixa: ${i}`);
    assert.ok(i === anterior || i === anterior + 1, `x=${x} pulou de ${anterior} para ${i}`);
    anterior = i;
  }
  assert.equal(anterior, n - 1, 'o último pixel tem de cair na última coluna');
});

test('as 12 fronteiras caem onde a coluna começa', () => {
  const largura = 1200; // 100px por coluna
  assert.equal(indiceDaColuna(0, largura, 12), 0);
  assert.equal(indiceDaColuna(99, largura, 12), 0);
  assert.equal(indiceDaColuna(100, largura, 12), 1);
  assert.equal(indiceDaColuna(1199, largura, 12), 11);
});

test('coordenada fora do gráfico grampeia em vez de estourar', () => {
  // `pointermove` no contêiner pode chegar com x negativo (margem/borda) ou
  // além da largura. Índice fora da faixa acessaria `colunas[-1]`.
  assert.equal(indiceDaColuna(-40, 1200, 12), 0);
  assert.equal(indiceDaColuna(1200, 1200, 12), 11, 'x === largura ainda é a última coluna');
  assert.equal(indiceDaColuna(99999, 1200, 12), 11);
});

test('largura zero não vira divisão por zero', () => {
  // Acontece de verdade: o gráfico dentro de uma seção ainda não medida.
  assert.equal(indiceDaColuna(10, 0, 12), 0);
  assert.equal(indiceDaColuna(10, 1200, 0), 0);
});

// ---------------------------------------------------------------------------
// paraQuem / porContraparte
// ---------------------------------------------------------------------------

test('paraQuem cai na descrição quando não há contraparte', () => {
  assert.equal(paraQuem({ contraparte: 'Padaria Aurora', descricao: 'PAG*AURORA' }), 'Padaria Aurora');
  assert.equal(paraQuem({ contraparte: null, descricao: 'PAG*AURORA' }), 'PAG*AURORA');
  assert.equal(paraQuem({ contraparte: '   ', descricao: 'PAG*AURORA' }), 'PAG*AURORA');
  assert.equal(paraQuem({ contraparte: null, descricao: null }), 'Sem identificação');
});

test('porContraparte soma, ordena e não perde ninguém', () => {
  const linhas = [
    { contraparte: 'Mercado X', valor_centavos: -5000 },
    { contraparte: 'Posto Y', valor_centavos: -12000 },
    { contraparte: 'Mercado X', valor_centavos: -3000 },
    { contraparte: 'Posto Y', valor_centavos: -1000 },
    { contraparte: 'Mercado X', valor_centavos: -1500 },
  ];
  const g = porContraparte(linhas);

  assert.deepEqual(g.map((x) => x.nome), ['Posto Y', 'Mercado X']);
  assert.deepEqual(g.map((x) => x.total), [13000, 9500]);
  assert.deepEqual(g.map((x) => x.quantidade), [2, 3]);
  // A soma dos grupos é o total: é isto que o cartão de prévia exibe como
  // percentual, e um grupo perdido faria as fatias somarem menos que 100%.
  assert.equal(g.reduce((s, x) => s + x.total, 0), somaAbsoluta(linhas));
  assert.equal(g.reduce((s, x) => s + x.quantidade, 0), linhas.length);
});

test('valor absoluto: um estorno não apaga a contraparte que ele estorna', () => {
  // Somando com sinal, estes dois se cancelariam e "Loja Z" sairia da lista
  // com total 0 — sumindo do detalhe de um gasto que existiu.
  const g = porContraparte([
    { contraparte: 'Loja Z', valor_centavos: -8000 },
    { contraparte: 'Loja Z', valor_centavos: 8000 },
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].total, 16000);
  assert.equal(g[0].quantidade, 2);
});

test('empate de valor desempata por nome, para a ordem não variar', () => {
  const g = porContraparte([
    { contraparte: 'Zebra', valor_centavos: -100 },
    { contraparte: 'Abacaxi', valor_centavos: -100 },
  ]);
  assert.deepEqual(g.map((x) => x.nome), ['Abacaxi', 'Zebra']);
});

// ---------------------------------------------------------------------------
// conferir
// ---------------------------------------------------------------------------

test('conferir aprova quando o detalhe explica o total', () => {
  const linhas = [{ valor_centavos: -3000 }, { valor_centavos: -1500 }];
  assert.deepEqual(conferir({ esperadoCentavos: -4500, esperadoQuantidade: 2 }, linhas), []);
  // O agregado pode vir com sinal invertido (o relatório de gasto devolve
  // positivo); a conferência é sobre a MAGNITUDE.
  assert.deepEqual(conferir({ esperadoCentavos: 4500 }, linhas), []);
});

test('conferir acusa valor e quantidade divergentes', () => {
  const linhas = [{ valor_centavos: -3000 }];
  const p = conferir({ esperadoCentavos: -4500, esperadoQuantidade: 2 }, linhas);
  assert.equal(p.length, 2);
  assert.match(p[0], /não bate com o total da linha/);
  assert.match(p[1], /1 lançamento\(s\) carregados, 2 esperados/);
});

test('conferir ignora o que não foi pedido', () => {
  // O painel passa os dois vazios de propósito (lista e total saem do mesmo
  // array); `por_categoria` passa só o valor. Nenhum dos dois pode gerar aviso.
  assert.deepEqual(conferir({}, [{ valor_centavos: -1 }]), []);
  assert.deepEqual(conferir({ esperadoCentavos: null, esperadoQuantidade: null }, []), []);
});

test('zero lançamentos contra total zero é conforme', () => {
  assert.deepEqual(conferir({ esperadoCentavos: 0, esperadoQuantidade: 0 }, []), []);
});
