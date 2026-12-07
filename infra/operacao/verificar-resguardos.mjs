import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { abrirBackup } from '../../src/core/chaves-dados.mjs';

// Uso: node infra/operacao/verificar-resguardos.mjs <diretorio>
// stdin JSON { chaves: { "1": "..." } }. Não carrega .env nem abre banco.
try {
  const [diretorio, ...extras] = process.argv.slice(2);
  if (!diretorio || extras.length) throw new Error('argumentos');
  let entrada = '';
  for await (const parte of process.stdin) {
    entrada += parte;
    if (Buffer.byteLength(entrada) > 1024 * 1024) throw new Error('limite');
  }
  const { chaves } = JSON.parse(entrada);
  entrada = '';
  const arquivos = fs.readdirSync(diretorio).filter((nome) => nome.endsWith('.yfbackup')).sort();
  if (!arquivos.length) throw new Error('vazio');
  const resultados = [];
  for (const nome of arquivos) {
    const arquivo = path.join(diretorio, nome);
    const conteudo = fs.readFileSync(arquivo);
    const envelope = JSON.parse(conteudo.toString('utf8'));
    // abrirBackup autentica formato, schema, versão, nonce, tag e conteúdo.
    const aberto = abrirBackup(conteudo.toString('utf8'), envelope.schema, { chaves });
    if (!aberto.length) throw new Error('conteudo-vazio');
    resultados.push({ arquivo: nome, bytes: conteudo.length, versao: envelope.versao,
      sha256: createHash('sha256').update(conteudo).digest('hex'), autenticado: true });
  }
  process.stdout.write(JSON.stringify({ ok: true, verificadoEm: new Date().toISOString(), total: resultados.length, arquivos: resultados }, null, 2) + '\n');
} catch {
  process.stderr.write('Resguardos não verificados: entrada, chave ou arquivo inválido. Nenhum conteúdo foi exibido.\n');
  process.exitCode = 1;
}
