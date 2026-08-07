/**
 * ajuda.mjs — utilitários das suítes. NÃO é um teste.
 *
 * Todas as fixtures aqui são 100% sintéticas (restrição 2.8). Nenhum valor,
 * descrição ou contraparte vem de extrato real.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { abrir, fechar } from '../src/core/db.mjs';
import { migrar } from '../src/core/migracoes.mjs';
import {
  DIR_MIGRATIONS, prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO,
} from '../src/app.mjs';
import { METODOS_DE_MUTACAO } from '../src/http/seguranca.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { paraCentavos } from '../src/core/money.mjs';

export function tempDir(prefixo = 'financas-t-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
}

/** Banco em memória com todas as migrations aplicadas. */
export function bancoMigrado() {
  const dir = tempDir();
  const db = abrir(':memory:');
  migrar(db, DIR_MIGRATIONS, { dirBackups: dir });
  db.__dirTemp = dir;
  return db;
}

export function fecharBanco(db) {
  const dir = db.__dirTemp;
  fechar(db);
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

export function contaCorrente(db, nome = 'Conta Corrente', extra = {}) {
  return contas.criar(db, {
    nome,
    tipo: 'conta_corrente',
    instituicao: 'Banco Sintético',
    saldo_inicial_centavos: 0,
    data_saldo_inicial: '2026-01-01',
    ...extra,
  });
}

export function cartao(db, nome = 'Cartão', extra = {}) {
  return contas.criar(db, {
    nome,
    tipo: 'cartao_credito',
    instituicao: 'Banco Sintético',
    saldo_inicial_centavos: 0,
    data_saldo_inicial: '2026-01-01',
    dia_fechamento: 20,
    dia_vencimento: 27,
    limite_total_centavos: paraCentavos('5.000,00'),
    ...extra,
  });
}

export function categoriaPorNome(db, nome) {
  return db.prepare('SELECT * FROM categorias WHERE nome = ?').get(nome);
}

/** Lançamento sintético rápido. `valor` em texto pt-BR. */
export function lancar(db, contaId, data, descricao, valor, extra = {}) {
  return transacoes.criar(db, {
    conta_id: contaId,
    data,
    descricao,
    valor_centavos: typeof valor === 'string' ? paraCentavos(valor) : valor,
    origem: 'manual',
    ...extra,
  });
}

/**
 * Sobe o app de verdade numa porta efêmera e devolve um cliente que já manda
 * o token e o Host certos.
 *
 * Existe porque um módulo de domínio "ligado à API" só está provado ligado se
 * alguém bater na rota. É a lição da Fase 3: código correto que ninguém chama
 * nunca foi provado correto.
 */
export async function servidorDeTeste() {
  const dir = tempDir('financas-http-');
  const preparado = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dir, 'backups'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  const { servidor, ctx } = criarServidor(preparado);
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;

  const pedir = (caminho, { metodo = 'GET', corpo = null } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: `127.0.0.1:${porta}`, 'X-Token': ctx.token, Accept: 'application/json' };
    // Origin vai em TODA mutação, com ou sem corpo. Um DELETE sem corpo
    // também é mutação, e a camada 5 recusa com 403 se ele vier sem Origin —
    // como deve.
    if (METODOS_DE_MUTACAO.has(metodo)) headers.Origin = `http://127.0.0.1:${porta}`;
    let dados = null;
    if (corpo !== null) {
      dados = Buffer.from(JSON.stringify(corpo), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(dados.length);
    }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { json = { erro: texto }; }
        resolve({ status: res.statusCode, corpo: json });
      });
    });
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });

  return {
    db: preparado.db,
    ctx,
    porta,
    pedir,
    async fechar() {
      await fecharTudo(servidor, preparado.db);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
