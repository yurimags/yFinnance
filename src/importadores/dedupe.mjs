/**
 * dedupe.mjs — identidade de um lançamento (secao 7.3).
 *
 * Vou importar o mesmo período mais de uma vez. Duplicar é inaceitável, e
 * "quase duplicado" é pior que duplicado: some no meio de 5.000 linhas.
 *
 * Precedência:
 *   1. `FITID` do OFX — identificador que o próprio banco garante único.
 *      Quando existe, ele é a identidade. Nada mais entra no hash.
 *   2. Caso contrário: conta + data + valor + descrição normalizada.
 */
import crypto from 'node:crypto';

/**
 * Normaliza descrição para comparação: minúsculas, sem acento, espaços
 * colapsados, sem sufixo volátil.
 *
 * TODO(validar): a lista de sufixos voláteis abaixo foi montada a partir de
 * padrões genéricos de extrato brasileiro, NÃO a partir de um extrato real do
 * Nubank. Se o Nubank incluir na descrição algum identificador que muda entre
 * exportações do mesmo período (id de transação, hora, sufixo de terminal),
 * ele precisa entrar aqui — senão a mesma compra gera dois hashes e duplica.
 */
export function normalizarDescricao(texto) {
  let s = String(texto ?? '');

  s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); // tira acento
  s = s.toLowerCase();

  // Sufixos voláteis conhecidos.
  s = s.replace(/\s*-\s*parcela\s*\d+\s*\/\s*\d+\s*$/i, ''); // "- Parcela 3/10"
  s = s.replace(/\s+\d{1,2}\s*\/\s*\d{1,2}\s*$/, '');        // "... 3/10"
  s = s.replace(/\s*-\s*final\s+\d{4}\s*$/i, '');            // "- final 1234"
  s = s.replace(/\s*\d{2}:\d{2}(:\d{2})?\s*$/, '');          // hora no fim

  s = s.replace(/[^a-z0-9]+/g, ' ').trim(); // pontuação vira separador
  s = s.replace(/\s+/g, ' ');

  return s;
}

/**
 * Hash de deduplicação.
 *
 * `nonce` existe para lançamento MANUAL: duas compras idênticas no mesmo dia
 * (dois cafés de R$ 8,00) são eventos distintos e legítimos. Sem o nonce, a
 * constraint UNIQUE recusaria a segunda — o app estaria "protegendo" o usuário
 * de registrar a verdade. Na importação, nonces de ocorrência/arquivo são
 * determinísticos e só distinguem compras iguais conferidas pelo titular;
 * nunca são sorteados por tentativa, portanto o replay continua protegido.
 */
/**
 * ⛔ PARCELA ENTRA NO HASH (etapa 3).
 *
 * `normalizarDescricao` tira o "3/10" do fim, e muitas faturas repetem em toda
 * parcela a data da COMPRA. Sem o número da parcela, a 2/10 da fatura de
 * novembro teria o mesmo hash da 1/10 de outubro, e importar vários meses
 * declararia "duplicada" cada parcela depois da primeira. O número só entra
 * quando existe, então o hash de um lançamento sem parcela não mudou.
 */
export function hashDedupe({
  contaId, data, valorCentavos, descricaoOriginal, fitid = null, nonce = null,
  parcelaNumero = null, parcelaTotal = null,
}) {
  if (!Number.isInteger(contaId)) throw new TypeError('contaId precisa ser inteiro');
  if (!Number.isSafeInteger(valorCentavos)) throw new TypeError('valorCentavos precisa ser inteiro');

  const partes = fitid
    ? ['fitid', String(contaId), String(fitid)]
    : ['campos', String(contaId), String(data), String(valorCentavos), normalizarDescricao(descricaoOriginal)];
  if (!fitid && Number.isInteger(parcelaNumero) && Number.isInteger(parcelaTotal)) {
    partes.push('parcela', String(parcelaNumero), String(parcelaTotal));
  }

  if (nonce) partes.push('nonce', String(nonce));

  return crypto.createHash('sha256').update(partes.join('|'), 'utf8').digest('hex');
}

/**
 * Candidato a duplicata "provável, mas não idêntico": mesmo valor e mesma
 * conta, data até 3 dias de distância, descrição parecida. Estes NÃO são
 * bloqueados — vão para a coluna "você decide" da pré-visualização (7.3).
 */
export function semelhanca(a, b) {
  const na = normalizarDescricao(a);
  const nb = normalizarDescricao(b);
  if (na === nb) return 1;
  if (na.length === 0 || nb.length === 0) return 0;

  const tokensA = new Set(na.split(' '));
  const tokensB = new Set(nb.split(' '));
  let comuns = 0;
  for (const t of tokensA) if (tokensB.has(t)) comuns += 1;
  return (2 * comuns) / (tokensA.size + tokensB.size); // Dice
}
