/**
 * Portão do LOG que não vaza (Fase D, §5.7).
 *
 * ⛔ A decisão já estava tomada, num arquivo, e duas linhas noutro faziam o
 * contrário. `core/tenant.mjs` diz, no cabeçalho, que o identificador de
 * assinante é SORTEADO justamente para não pôr o e-mail (ou o nome da empresa)
 * "no caminho do sistema de arquivos, o que é PII em lugar de log, em nome de
 * backup e em mensagem de erro". E `http/api.mjs` registrava
 * `conta criada: ${u.email}` e `login: ${u.email}`.
 *
 * Num app local isso é inofensivo — um dono, uma máquina. Hospedado, o log do
 * servidor passa a acumular o e-mail do dono de **cada cliente pagante**, num
 * arquivo que costuma ser o mais copiado, encaminhado e enviado a fornecedor de
 * observabilidade de todo o sistema.
 *
 * ## ⚠️ O QUE ESTE PORTÃO NÃO PEGA — leia antes de confiar nele
 *
 * Ele varre o TEXTO da chamada de log e procura NOMES. Um valor sensível atrás
 * de uma variável de nome inocente é invisível para ele. Há um caso assim, e
 * ele é legítimo e conhecido:
 *
 *     servidor.mjs:  log.info('app', `abra manualmente: ${url}`)
 *
 * e `url` contém o token de inicialização. É de propósito: no modo LOCAL o
 * token é entregue exatamente assim, o servidor só escuta em 127.0.0.1, e o
 * token vai no FRAGMENTO da URL, que não é enviado ao servidor nem entra em log
 * de acesso. Um portão que se declara completo aqui estaria mentindo — este diz
 * qual defeito não pega, que é a única forma honesta de um portão parcial
 * existir.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Os nomes que não podem aparecer no texto de uma chamada de log.
 *
 * Declarados AQUI, e não derivados do código: um portão cuja amostra vem
 * daquilo que ele audita é cego à mudança que existe para pegar (armadilha 1).
 */
const PROIBIDOS = [
  'email', 'senha', 'token', 'secret', 'whsec', 'sk_live', 'sk_test',
  'authorization', 'chaveSecreta', 'customerId', 'corpoCru',
];

function arquivosDeCodigo() {
  const achados = [];
  (function varrer(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) varrer(p);
      else if (e.name.endsWith('.mjs')) achados.push(p);
    }
  }(path.join(RAIZ, 'src')));
  for (const nome of ['servidor.mjs', 'servidor-hospedado.mjs']) achados.push(path.join(RAIZ, nome));
  return achados;
}

/** Toda chamada `log.<nível>(…)` do código de produção, com o arquivo de origem. */
function chamadasDeLog() {
  const todas = [];
  for (const arquivo of arquivosDeCodigo()) {
    const texto = fs.readFileSync(arquivo, 'utf8');
    for (const m of texto.matchAll(/log\.(info|aviso|erro|fatal|debug)\(([\s\S]{0,400}?)\);/g)) {
      todas.push({ arquivo: path.relative(RAIZ, arquivo), nivel: m[1], texto: m[2] });
    }
  }
  return todas;
}

test('LOG: nenhuma chamada de log nomeia e-mail, senha, token ou chave', () => {
  const chamadas = chamadasDeLog();

  // ⚠️ O denominador é conferido: um regex que deixasse de casar mediria ZERO
  // violações num arquivo inteiro e imprimiria um número plausível.
  assert.ok(chamadas.length > 80, `esperava dezenas de chamadas de log, achei ${chamadas.length}`);

  const vazando = chamadas
    .filter((c) => PROIBIDOS.some((p) => new RegExp(`\\b${p}\\b`, 'i').test(c.texto)))
    .map((c) => `${c.arquivo}: log.${c.nivel}(${c.texto.replace(/\s+/g, ' ').slice(0, 90)})`);

  assert.deepEqual(vazando, [], `log com dado sensível:\n${vazando.join('\n')}`);
});

test('LOG: o portão VÊ o defeito que ele existe para pegar', () => {
  /**
   * ⛔ A verificação nas DUAS direções (armadilha 85 da Fase C): uma varredura
   * pode passar por não achar nada E por não estar procurando. Este caso injeta
   * a linha exata que existia em `http/api.mjs` antes da Fase D e exige que a
   * varredura a acuse.
   */
  const defeito = 'log.info(\'auth\', `conta criada: ${u.email}`);';
  const capturadas = [...defeito.matchAll(/log\.(info|aviso|erro|fatal|debug)\(([\s\S]{0,400}?)\);/g)];
  assert.equal(capturadas.length, 1, 'a expressão nem sequer reconhece uma chamada de log');
  assert.ok(
    PROIBIDOS.some((p) => new RegExp(`\\b${p}\\b`, 'i').test(capturadas[0][2])),
    'a varredura leu a chamada e NÃO viu o e-mail dentro dela',
  );
});

test('LOG: o webhook registra o evento e o tipo, e NADA do corpo', () => {
  /**
   * §5.7 pede que se confira isto antes de acrescentar campo. O que a linha
   * imprime é `evt_…` e o tipo — identificadores do Stripe, não dados do
   * titular. O corpo cru NUNCA entra: ele traz e-mail, `customer` e valores.
   */
  const api = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'api.mjs'), 'utf8');
  const linha = api.split('\n').find((l) => l.includes("log.info('cobranca'"));
  assert.ok(linha, 'a linha de log da cobrança sumiu; se foi movida, mova este portão junto');
  for (const proibido of ['corpo', 'evento.data', 'email']) {
    assert.ok(!linha.includes(proibido), `o log da cobrança passou a imprimir "${proibido}"`);
  }
});
