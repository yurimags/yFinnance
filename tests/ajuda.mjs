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
 * O domínio sintético que os testes usam como `Host`. Hospedado é o único
 * modo (ADR-0060 §1): toda mutação exige `Origin: https://<host da allowlist>`,
 * mesmo a conexão real sendo HTTP puro em loopback — o header é só texto, e o
 * `http.request` cru não confere que ele bate com o esquema da conexão.
 */
export const HOST_DE_TESTE = 'financas-teste.invalid';

const SEGREDO_PROV_PADRAO = 'p'.repeat(32);
const EMAIL_DE_TESTE = 'titular@financas-teste.invalid';
const SENHA_DE_TESTE = 'uma senha sintetica de teste 123';

/**
 * Sobe o app de verdade numa porta efêmera e devolve um cliente que já manda
 * o Host certo e, por padrão, a sessão de um titular recém-criado — hospedado
 * é o único modo, e toda rota de dados exige conta (§0.4 mina fechada em
 * `rotas.mjs`: banco sem dono responde 401 fora de saúde/estado/cadastro).
 *
 * Existe porque um módulo de domínio "ligado à API" só está provado ligado se
 * alguém bater na rota. É a lição da Fase 3: código correto que ninguém chama
 * nunca foi provado correto.
 */
export async function servidorDeTeste({ comConta = true } = {}) {
  const dir = tempDir('financas-http-');
  const preparado = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dir, 'backups'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  const { servidor, ctx } = criarServidor(preparado, {
    hosts: [HOST_DE_TESTE],
    segredoProvisionamento: SEGREDO_PROV_PADRAO,
  });
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;

  let access = null;

  const pedir = (caminho, { metodo = 'GET', corpo = null, semAuth = false } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: HOST_DE_TESTE, Accept: 'application/json' };
    // Origin vai em TODA mutação, com ou sem corpo. Um DELETE sem corpo
    // também é mutação, e a camada recusa com 403 se ele vier sem Origin —
    // como deve.
    if (METODOS_DE_MUTACAO.has(metodo)) headers.Origin = `https://${HOST_DE_TESTE}`;
    if (access && !semAuth) headers.Authorization = `Bearer ${access}`;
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

  if (comConta) {
    const r = await new Promise((resolve, reject) => {
      const headers = {
        Host: HOST_DE_TESTE,
        Origin: `https://${HOST_DE_TESTE}`,
        'Content-Type': 'application/json',
        'X-Provisionamento': SEGREDO_PROV_PADRAO,
      };
      const dados = Buffer.from(JSON.stringify({ email: EMAIL_DE_TESTE, senha: SENHA_DE_TESTE, nome: 'Titular de Teste' }), 'utf8');
      headers['Content-Length'] = String(dados.length);
      const req = http.request({ host: ENDERECO, port: porta, path: '/api/auth/registrar', method: 'POST', headers }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { texto += c; });
        res.on('end', () => resolve({ status: res.statusCode, corpo: JSON.parse(texto) }));
      });
      req.on('error', reject);
      req.write(dados);
      req.end();
    });
    if (r.status !== 201) throw new Error(`servidorDeTeste: não consegui criar a conta padrão: ${r.status} ${JSON.stringify(r.corpo)}`);
    access = r.corpo.access;
  }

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
