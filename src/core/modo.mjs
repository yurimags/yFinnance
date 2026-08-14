/**
 * modo.mjs — local ou hospedado, decidido em UM lugar só.
 *
 * O app nasceu 100% local, e as cinco camadas de `seguranca.mjs` foram
 * desenhadas contra um modelo de ameaça específico: "qualquer página aberta no
 * meu navegador", não "qualquer pessoa na internet". Hospedar troca o modelo
 * inteiro, e três das cinco camadas deixam de fazer sentido literal:
 *
 *   1. bind em 127.0.0.1        → 0.0.0.0:$PORT, senão a plataforma não alcança
 *   2. guarda de loopback       → recusaria 100% do tráfego real
 *   3. allowlist do header Host → o host passa a ser o domínio de verdade
 *   4. token por inicialização  → é entregue abrindo o navegador com `#token=`,
 *                                 e não há navegador para abrir do outro lado
 *   5. Origin + método          → continua valendo, com a origem real
 *
 * ⚠️ ESTE ARQUIVO FALHA FECHADO. Qualquer coisa que não seja o opt-in explícito
 * `YF_MODO=hospedado` é lida como LOCAL. Um erro de digitação na variável, um
 * `.env` não carregado, uma plataforma que não propagou o ambiente — todos caem
 * no modo restrito, que recusa tráfego não-loopback. O contrário (assumir
 * hospedado por engano) abriria a API para a internet em silêncio.
 */

export const LOCAL = 'local';
export const HOSPEDADO = 'hospedado';

export class ErroDeConfiguracao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeConfiguracao';
  }
}

/** O opt-in é EXATO: só a palavra inteira liga o modo hospedado. */
export function lerModo(env = process.env) {
  return String(env.YF_MODO ?? '').trim().toLowerCase() === HOSPEDADO ? HOSPEDADO : LOCAL;
}

export function ehHospedado(env = process.env) {
  return lerModo(env) === HOSPEDADO;
}

/**
 * Tamanho mínimo do segredo de provisionamento.
 *
 * Ele é comparado em tempo constante e não tem freio de tentativas próprio (o
 * de `auth.mjs` protege senha, não isto), então o único custo de um ataque é a
 * rede. 32 caracteres hex são 128 bits — fora de alcance de força bruta.
 */
export const SEGREDO_MINIMO = 32;

/**
 * Lê e VALIDA a configuração do modo hospedado. Lança em vez de assumir default:
 * cada uma destas variáveis, ausente, vira um buraco de segurança silencioso.
 */
export function configHospedado(env = process.env) {
  const faltando = [];

  const hosts = String(env.YF_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.length === 0) faltando.push('YF_HOSTS (domínios que podem aparecer no header Host, separados por vírgula)');

  const dirDados = String(env.YF_DIR_DADOS ?? '').trim();
  if (!dirDados) faltando.push('YF_DIR_DADOS (caminho do volume persistente — sem ele o banco morre no próximo deploy)');

  const segredo = String(env.YF_SEGREDO_PROVISIONAMENTO ?? '').trim();
  if (!segredo) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO (mínimo ${SEGREDO_MINIMO} caracteres — libera a criação da PRIMEIRA conta)`);
  } else if (segredo.length < SEGREDO_MINIMO) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO tem ${segredo.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`);
  }

  const porta = Number(env.PORT ?? 0);
  if (!Number.isInteger(porta) || porta <= 0 || porta > 65535) {
    faltando.push(`PORT (a plataforma normalmente a injeta; veio "${env.PORT ?? '(ausente)'}")`);
  }

  if (faltando.length > 0) {
    throw new ErroDeConfiguracao(
      ['YF_MODO=hospedado exige variáveis que não estão definidas:', '', ...faltando.map((f) => `  · ${f}`)].join('\n'),
    );
  }

  return { hosts, dirDados, segredo, porta };
}

/**
 * Origens aceitas em mutação, no modo hospedado: HTTPS e nada mais.
 *
 * Sem `http://` na lista de propósito. Aceitá-lo permitiria que uma origem em
 * texto claro — um proxy mal configurado, um `Origin` forjado por cliente fora
 * do navegador — passasse pela camada 5.
 */
export function origensHospedadas(hosts) {
  return new Set(hosts.map((h) => `https://${h}`));
}
