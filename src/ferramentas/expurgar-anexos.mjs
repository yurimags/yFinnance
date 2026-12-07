#!/usr/bin/env node
import { carregarEnv } from '../core/env.mjs';
import { abrir, fechar, schemaDoTenant } from '../core/banco.mjs';
import { schemaExiste } from '../core/esquemas.mjs';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { FORMA_TENANT } from '../core/tenant.mjs';
import { expurgarArquivosVencidos } from '../dominio/importacao.mjs';

// Expurgo de anexos é independente da exclusão da conta após 90 dias.
// Sem agendador interno; exige alvo explícito e aplicação explícita.
const argumentos = process.argv.slice(2);
const tenant = argumentos.find((arg) => !arg.startsWith('--'));
if (!tenant || !FORMA_TENANT.test(tenant)
    || argumentos.filter((arg) => !arg.startsWith('--')).length !== 1
    || argumentos.some((arg) => arg.startsWith('--') && !['--aplicar', '--json'].includes(arg))) {
  process.stderr.write('Uso: node src/ferramentas/expurgar-anexos.mjs <tenant> [--aplicar] [--json]; padrão SECO\n');
  process.exitCode = 2;
} else {
  const aplicar = argumentos.includes('--aplicar');
  process.stderr.write(aplicar ? 'APLICAR: anexos vencidos do assinante serão apagados\n' : 'SECO: anexos serão apenas contados\n');
  let db;
  try {
    carregarEnv();
    if (!(await schemaExiste(tenant))) throw new Error('Schema inexistente');
    // Abrir diretamente evita até a escrita de _saude do bootstrap do app.
    db = abrir(schemaDoTenant(tenant));
    const agora = new Date();
    const contagem = await db.um('select count(*)::integer as vencidos from arquivos_importados where expira_em <= $1', [agora.toISOString()]);
    const apagados = aplicar ? await expurgarArquivosVencidos(db, { agora }) : 0;
    process.stdout.write(JSON.stringify({ seco: !aplicar, verificadoEm: agora.toISOString(), vencidos: contagem.vencidos, apagados }) + '\n');
    if (!aplicar && contagem.vencidos > 0) process.exitCode = 2;
  } catch {
    process.stderr.write('Expurgo não concluído. Verifique alvo, configuração e permissões; nenhum conteúdo foi exibido.\n');
    process.exitCode = 1;
  } finally {
    if (db) await fechar(db);
    await fecharPool();
  }
}
