import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { lerCsv, analisar, proporMapeamento, aplicar, ErroDeCsv } from '../src/importadores/csv.mjs';

test('A9-04: CSV de 10MiB quase vazio é recusado antes de expandir milhões de células', () => {
  const csv = ';'.repeat(10 * 1024 * 1024);
  const inicio = performance.now();
  assert.throws(() => lerCsv(csv), (e) => e instanceof ErroDeCsv && /colunas|células/.test(e.message));
  assert.ok(performance.now() - inicio < 2000, 'o limite precisa interromper a leitura, não validar depois de montar tudo');
});

test('A9-05: 124mil linhas têm recusa explícita de CSV, sem estouro de pilha', () => {
  const csv = 'Data;Descrição;Valor\n' + '2026-12-07;Sintético;-1,00\n'.repeat(124000);
  assert.throws(() => {
    const lido = lerCsv(csv);
    proporMapeamento(lido.linhas);
  }, (e) => e instanceof ErroDeCsv && /linhas/.test(e.message));
});

test('orçamento de células acumula entre linhas mesmo sem exceder colunas por linha', () => {
  const csv = ('dado;' + ';'.repeat(99) + '\n').repeat(6000);
  assert.throws(() => analisar(csv, ';'), (e) => e instanceof ErroDeCsv && /células/.test(e.message));
});

test('50mil lançamentos válidos preservam detecção, mapeamento, linhas e centavos', () => {
  const lido = lerCsv('Data;Descrição;Valor\n' + '2026-12-07;Compra sintética;-1,23\n'.repeat(50000));
  const proposta = proporMapeamento(lido.linhas);
  assert.deepEqual(proposta.mapeamento, { data: 0, descricao: 1, valor: 2 });
  const r = aplicar(lido.linhas, { ...proposta, numerosLinhas: lido.numerosLinhas });
  assert.equal(r.lancamentos.length, 50000);
  assert.equal(r.lancamentos[49999].valor_centavos, -123);
  assert.equal(r.lancamentos[49999].linha, 50001);
});

test('aspas escapadas, CRLF e múltiplas linhas dentro da descrição mantêm conteúdo e linha física', () => {
  const numeros = [];
  assert.deepEqual(analisar('data;texto;valor\r\n2026-12-01;"Loja ""A""\r\ncompra";-1,00\r\n2026-12-02;outra;-2,00', ';', numeros), [
    ['data', 'texto', 'valor'], ['2026-12-01', 'Loja "A"\r\ncompra', '-1,00'], ['2026-12-02', 'outra', '-2,00'],
  ]);
  assert.deepEqual(numeros, [1, 2, 4]);
});
