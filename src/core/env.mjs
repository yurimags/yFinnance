/**
 * env.mjs — leitura do `.env`, sem dependência.
 *
 * Isto vivia dentro de `integracoes/pluggy-api.mjs`, e só era chamado de
 * dentro das funções da Pluggy. Funcionava enquanto a Pluggy era a única coisa
 * do app com credencial — e passou a ser um defeito no minuto em que o
 * assistente do Telegram apareceu: `telegram.credenciais()` lê
 * `process.env.TELEGRAM_BOT_TOKEN` na subida, antes de qualquer função da
 * Pluggy ter rodado, e por isso encontrava `undefined` mesmo com o `.env`
 * preenchido corretamente. O sintoma seria "configurei e ele diz que o token
 * está ausente" — e nada no log explicaria.
 *
 * Agora o carregamento é do BOOT, uma vez, para todo mundo.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Carrega o `.env` da raiz.
 *
 * `process.loadEnvFile` é nativo do Node 22 e **não sobrescreve** variável já
 * definida no ambiente — quem exporta a variável no shell continua mandando.
 * Devolve `false` quando não há arquivo, o que é o caso normal: o `.env` é
 * opcional e o app funciona inteiro sem ele.
 */
export function carregarEnv({ raiz = RAIZ } = {}) {
  const caminho = path.join(raiz, '.env');
  if (!fs.existsSync(caminho)) return false;
  try {
    process.loadEnvFile(caminho);
    return true;
  } catch {
    return false;
  }
}
