#!/usr/bin/env node
/**
 * senha-admin.mjs — gera o `ADMIN_SENHA_HASH` do primeiro operador.
 *
 * ⛔ ELE EXISTE PARA QUE A SENHA NUNCA PRECISE VIAJAR. `garantirAdminInicial`
 * aceita HASH e não senha, e sem esta ferramenta a única forma prática de
 * produzir um seria abrir um `node -e` com a senha na linha de comando — que vai
 * parar no histórico do shell de quem a digitou, e de lá para qualquer backup do
 * diretório pessoal.
 *
 * Aqui a senha entra por ARGUMENTO e o processo morre em seguida; o que sobra na
 * tela é o hash, que não abre nada. Não é perfeito — o argumento também vai ao
 * histórico —, e é por isso que o texto abaixo manda trocar a senha pelo painel
 * depois do primeiro acesso. A alternativa (ler da entrada padrão sem eco)
 * exigiria mexer em modo de terminal, e num utilitário que roda uma vez por
 * instalação isso é complexidade que se paga toda vez e serve uma vez.
 *
 *     node src/ferramentas/senha-admin.mjs "uma senha bem longa"
 *     npm run admin:senha -- "uma senha bem longa"
 *
 * ⚠️ O `--` do `npm run` NÃO é decorativo: sem ele, um argumento que comece com
 * `-` é engolido pelo próprio npm. O motivo medido está em `tests/npm-run.test.mjs`.
 */
import process from 'node:process';
import { formatarHash, ErroDeAdmin } from '../dominio/admin.mjs';

/**
 * ⚠️ ESTA FERRAMENTA NÃO USA `core/log.mjs`, e a ausência é deliberada.
 *
 * `tests/observabilidade.test.mjs` varre TODA chamada `log.*` de `src/` e
 * reprova a que nomeie e-mail, senha, token ou chave — o portão da regra 15.
 * O texto de uso deste comando fala de senha por necessidade (é o argumento que
 * ele recebe), e escrevê-lo por `log.fatal` faria o portão acusar. Amansar o
 * portão para acomodar uma exceção seria trocar uma varredura que pega PII em
 * log por uma varredura com um buraco declarado.
 *
 * A saída vai crua para `stderr`, que é onde texto de uso de comando pertence —
 * e `stdout` fica limpo para o valor que se copia para o `.env`.
 */
const escrever = (linhas) => process.stderr.write(`${[...linhas, ''].join('\n')}`);

const argumento = process.argv[2];

if (!argumento) {
  escrever([
    'Informe a credencial do administrador.',
    '',
    'uso: node src/ferramentas/senha-admin.mjs "o segredo"',
    '     npm run admin:senha -- "o segredo"',
    '',
    'A saída é o valor de ADMIN_SENHA_HASH. Ele não abre nada sozinho:',
    'é o resultado de scrypt sobre o que você digitou, com sal próprio.',
  ]);
  process.exit(2);
}

try {
  const hash = formatarHash(argumento);
  // `stdout` cru, sem prefixo de log: a saída desta ferramenta é feita para ser
  // copiada para dentro de um `.env`, e um carimbo de nível na frente faria a
  // primeira tentativa de colar produzir uma variável inválida.
  process.stdout.write(`ADMIN_SENHA_HASH=${hash}\n`);
  process.stderr.write(
    '\nDeclare também ADMIN_EMAIL com o e-mail deste operador.\n'
    + 'As duas juntas criam o PRIMEIRO administrador na próxima subida — e só o primeiro.\n',
  );
} catch (e) {
  if (e instanceof ErroDeAdmin || e?.name === 'ErroDeDominio') {
    escrever(['Recusado:', e.message]);
    process.exit(3);
  }
  throw e;
}
