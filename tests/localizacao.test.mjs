import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_IDIOMA, definirIdioma, idiomaAtual, idiomaValido, erroDaApi, nomeCategoria, nomeDoCiclo, periodoDeCobranca, seletorIdioma, t } from '../src/web/idioma.js';
import { csvValor } from '../src/web/componentes.js';
import { brl, data, dataCurta, mesExtenso, moeda, paraCampo, paraCentavos, percentual } from '../src/web/formato.js';
import { comDocumento } from './apoio-dom.mjs';

test('aplica pt-BR por padrão e interpola conteúdo sem retraduzir dados pessoais', () => {
  assert.equal(idiomaAtual(), 'pt-BR');
  assert.equal(idiomaValido('en'), false);
  assert.equal(t('Olá, {name}!', 'Hello, {name}!', { name: 'Salário' }), 'Olá, Salário!');
  assert.equal(definirIdioma('fr-FR'), 'pt-BR');
});

test('o seletor apresenta os nomes no idioma de cada opção e remonta com a preferência escolhida', async () => {
  try {
    await comDocumento(({ memoria }) => {
      const radios = () => seletorIdioma(definirIdioma).querySelectorAll('input');
      const [portugues, ingles] = radios();
      assert.equal(portugues.checked, true);
      assert.equal(portugues.parentNode.textContent, 'Português (Brasil)');
      assert.equal(portugues.parentNode.querySelector('span').lang, 'pt-BR');
      assert.equal(ingles.parentNode.textContent, 'English (US)');
      assert.equal(ingles.parentNode.querySelector('span').lang, 'en-US');

      ingles.eventos.change();
      assert.equal(memoria.get(CHAVE_IDIOMA), 'en-US');
      assert.deepEqual(radios().filter(radio => radio.checked).map(radio => radio.value), ['en-US']);
    });
  } finally { definirIdioma('pt-BR'); }
});

test('en-US muda apresentação, preserva centavos e usa a moeda explícita', () => {
  definirIdioma('en-US');
  try {
    assert.equal(t('Olá, {name}!', 'Hello, {name}!', { name: 'Salário' }), 'Hello, Salário!');
    assert.equal(brl(123456), 'R$1,234.56');
    assert.equal(brl(Number.MAX_SAFE_INTEGER), 'R$90,071,992,547,409.91');
    assert.equal(paraCentavos(paraCampo(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
    assert.equal(moeda(123456, 'USD'), '$1,234.56');
    assert.equal(moeda(123456, 'JPY', { unidadeMenor: true }), '¥123,456');
    assert.equal(data('2026-03-17'), '03/17/2026');
    assert.equal(dataCurta('2026-03-17'), '03/17');
    assert.equal(mesExtenso('2026-03'), 'March 2026');
    assert.equal(percentual(1, 8, 1), '12.5%');
    assert.equal(csvValor(-123456), '-1234.56');
    assert.equal(paraCentavos(paraCampo(-123456)), -123456);
    assert.equal(paraCentavos('1,234'), 123400);
    assert.throws(() => paraCentavos('1.234'));
    assert.throws(() => paraCentavos('12,34'));
  } finally { definirIdioma('pt-BR'); }
  assert.equal(brl(123456), 'R$ 1.234,56');
  assert.equal(paraCentavos(paraCampo(-123456)), -123456);
  assert.equal(data('2026-03-17'), '17/03/2026');
  assert.equal(percentual(1, 8, 1), '12,5%');
  assert.equal(csvValor(-123456), '-1234,56');
});

test('a categoria padrão usa o ID e o nome original, preservando renomes e nomes personalizados', () => {
  definirIdioma('en-US');
  try {
    assert.equal(nomeCategoria('5', 'Salário'), 'Salary');
    assert.equal(nomeCategoria(5, 'Salário da Ana'), 'Salário da Ana');
    assert.equal(nomeCategoria(250, 'Salário'), 'Salário');
    assert.equal(nomeCategoria(null, 'Salário'), 'Salário');
  } finally { definirIdioma('pt-BR'); }
  assert.equal(nomeCategoria(5, 'Salário'), 'Salário');
});


test('o catálogo cobre toda a semente e conserva os identificadores comerciais e os rótulos próprios', () => {
  const sql = readFileSync(new URL('../src/migrations-pg/tenant/002-semear.sql', import.meta.url), 'utf-8');
  const semente = [...sql.matchAll(/^  \((\d+)(?:::bigint)?, '([^']+)'/gm)];
  assert.equal(semente.length, 62);
  const invariantes = new Set(['Internet', 'Streaming', 'Hobbies', 'Pets']);
  try {
    definirIdioma('en-US');
    for (const [, id, nome] of semente) {
      const traducao = nomeCategoria(id, nome);
      if (!invariantes.has(nome)) assert.notEqual(traducao, nome, 'categoria ' + id);
    }
    assert.equal(nomeDoCiclo('year', 1, 'Anual'), 'Annual');
    assert.equal(nomeDoCiclo('year', 1, 'Corporate'), 'Corporate');
    assert.equal(periodoDeCobranca('month', 3), 'every 3 months');
    assert.equal(erroDaApi('E-mail ou senha incorretos.', 401), 'Incorrect email or password.');
  } finally { definirIdioma('pt-BR'); }
  assert.equal(periodoDeCobranca('month', 3), 'a cada 3 meses');
  assert.equal(erroDaApi('E-mail ou senha incorretos.', 401), 'E-mail ou senha incorretos.');
});
