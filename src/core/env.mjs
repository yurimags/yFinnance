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
import { parseEnv } from 'node:util';
import { ErroDeConfiguracao } from './modo.mjs';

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

/**
 * ⛔ A SUÍTE E A LIMPEZA SÓ RODAM CONTRA O BANCO DO `.env` (AUD-014, A2-01).
 *
 * `process.loadEnvFile` NÃO sobrescreve variável já definida: a do shell vence.
 * O ADR-0061 §2 manda o operador passar a URL de produção "na invocação", e no
 * PowerShell `$env:DATABASE_URL = '…'` fica viva na JANELA inteira. Na mesma
 * janela, `npm test` e `npm run banco:limpar-testes` passavam a escrever, a
 * apagar schema e a rodar `vacuum full` na produção, sem nada avisar.
 *
 * As ferramentas que agem em produção de propósito NÃO chamam isto. A trava só
 * vale onde a produção nunca é alvo legítimo.
 *
 * ⚠️ As mensagens levam o NOME da variável e nunca o valor: a URL carrega a
 * senha do banco.
 *
 * O erro é `ErroDeConfiguracao`, e não uma classe nova: é o que ele é, e a
 * classe já está classificada em `ERROS_DO_OPERADOR`.
 */
const VARIAVEIS_DE_BANCO = [
  'DATABASE_URL', 'DATABASE_URL_SESSAO',
  'YF_DATABASE_URL_PROVISIONAMENTO', 'YF_DATABASE_URL_TESTE_EXECUCAO',
];

/** Os nomes das variáveis de banco cujo valor no ambiente não é o do `.env`. */
export function divergenciasDoEnv({ raiz = RAIZ, ambiente = process.env } = {}) {
  const caminho = path.join(raiz, '.env');
  if (!fs.existsSync(caminho)) return [];
  let doArquivo;
  try {
    doArquivo = parseEnv(fs.readFileSync(caminho, 'utf8'));
  } catch {
    return [];
  }
  return VARIAVEIS_DE_BANCO.filter((nome) => {
    const noAmbiente = ambiente[nome];
    if (noAmbiente === undefined || noAmbiente === '') return false;
    return noAmbiente !== doArquivo[nome];
  });
}

/** Lança `ErroDeConfiguracao` se o alvo não é o do `.env`, ou se é o projeto de produção. */
export function exigirAlvoDoEnv({ raiz = RAIZ, ambiente = process.env } = {}) {
  const divergentes = divergenciasDoEnv({ raiz, ambiente });
  if (divergentes.length > 0) {
    throw new ErroDeConfiguracao(
      `${divergentes.join(' e ')} está definida no ambiente com um valor DIFERENTE do \`.env\`. `
      + 'A variável do terminal vence o arquivo, e este comando só pode rodar contra o banco de desenvolvimento. '
      + 'Limpe a variável (ou abra outra janela) e rode de novo.',
    );
  }
  const refDeProducao = String(ambiente.YF_REF_PRODUCAO ?? '').trim();
  if (refDeProducao) {
    const apontam = VARIAVEIS_DE_BANCO.filter((nome) => String(ambiente[nome] ?? '').includes(refDeProducao));
    if (apontam.length > 0) {
      throw new ErroDeConfiguracao(
        `${apontam.join(' e ')} aponta para o projeto de produção (YF_REF_PRODUCAO). `
        + 'Este comando só pode rodar contra o banco de desenvolvimento.',
      );
    }
  }
}
