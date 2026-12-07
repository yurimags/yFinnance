import test from 'node:test';
import assert from 'node:assert/strict';
import { selarMaterial, abrirMaterial } from '../infra/operacao/recuperacao-portatil.mjs';
import { diretorioBackupsDoTenant } from '../src/core/diretorio-backup.mjs';
import { montarExportacao, rotacionar } from '../src/core/backup.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('CLI de backup recusa ausência das chaves antes de abrir conexão ou escrever cópia',()=>{
  const r=spawnSync(process.execPath,['src/ferramentas/backup-agora.mjs','teste-sem-chave'],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',timeout:10000,
    env:{...process.env,DATABASE_URL:'postgres://sintetico:sintetico@127.0.0.1:1/invalido',YF_CHAVES_DADOS:'',YF_VERSAO_CHAVE_DADOS:'',YF_CHAVE_INDICES:''},
  });
  assert.equal(r.status,1);
  assert.match(r.stdout+r.stderr,/YF_CHAVES_DADOS/);
  assert.doesNotMatch(r.stdout+r.stderr,/ECONNREFUSED|connect /);
});

test('recuperação portátil reabre sem DPAPI e recusa senha incorreta ou adulteração', () => {
  const senha = 'ensaio-sintetico-frase-com-32-caracteres';
  const material = { dados: 'segredo-sintetico', ca: 'certificado sintético' };
  const pacote = JSON.parse(JSON.stringify(selarMaterial(material, senha)));
  assert.ok(!JSON.stringify(pacote).includes(material.dados));
  assert.deepEqual(abrirMaterial(pacote, senha), material);
  assert.throws(() => abrirMaterial(pacote, 'outra-frase-sintetica-com-32-caracteres'));
  for (const campo of ['sal', 'nonce', 'tag', 'dados', 'formato', 'kdf']) {
    const alterado = { ...pacote, [campo]: (pacote[campo][0] === 'a' ? 'b' : 'a') + pacote[campo].slice(1) };
    assert.throws(() => abrirMaterial(alterado, senha), campo);
  }
});

test('rotação de um assinante preserva o único resguardo do outro e o legado', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-rotacao-isolada-'));
  // Diretório sintético novo e exclusivo; nenhuma operação alcança produção.
  try {
    const a = diretorioBackupsDoTenant(raiz, 'teste-a');
    const b = diretorioBackupsDoTenant(raiz, 'teste-b');
    fs.mkdirSync(a); fs.mkdirSync(b);
    const unicoA = path.join(a, 'financas-20260101-120000.sql');
    const legado = path.join(raiz, 'financas-20260101-120000.sql');
    fs.writeFileSync(unicoA, 'sintetico-a'); fs.writeFileSync(legado, 'legado-sintetico');
    for (const dia of ['01', '02', '03']) fs.writeFileSync(path.join(b, `financas-202601${dia}-120000.sql`), 'sintetico-b');
    const resultado = rotacionar(b, { manterRecentes: 1, manterMensais: 0 });
    assert.equal(resultado.removidos.length, 2);
    assert.equal(fs.readFileSync(unicoA, 'utf8'), 'sintetico-a');
    assert.equal(fs.readFileSync(legado, 'utf8'), 'legado-sintetico');
    for (const invalido of ['../outro', 'TESTE', '', 'a'.repeat(57)]) {
      assert.throws(() => diretorioBackupsDoTenant(raiz, invalido));
    }
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

test('portabilidade entrega financeiro e identidade sem sessão nem verificadores de senha', async () => {
  // A fronteira é o catálogo/driver: credenciais sintéticas nunca chegam a banco.
  const linhas = {
    usuarios: [{ usuario_id: 1, nome: 'Pessoa sintética', senha_hash: 'hash', senha_sal: 'sal', senha_params: 'scrypt', falhas_seguidas: 2, bloqueado_ate: null }],
    sessoes: [{ token_hash: 'credencial-sintetica' }], _saude: [{}], _migrations: [{}],
    telegram_updates: [{}], meta_entregas: [{}],
    transacoes: [{ id: 1, valor_centavos: 1234, descricao: 'Compra sintética' }],
  };
  const db = { schema: 'tenant_teste', async todos(sql) {
    if (sql.includes('information_schema')) return Object.keys(linhas).map((table_name) => ({ table_name }));
    return linhas[/from "([^"]+)"/.exec(sql)[1]];
  } };
  const exportado = await montarExportacao(db);
  assert.deepEqual(Object.keys(exportado.dados).sort(), ['transacoes', 'usuarios']);
  assert.deepEqual(exportado.dados.usuarios, [{ usuario_id: 1, nome: 'Pessoa sintética' }]);
  assert.deepEqual(exportado.dados.transacoes, linhas.transacoes);
  assert.deepEqual(exportado.tabelas, { usuarios: 1, transacoes: 1 });
});
