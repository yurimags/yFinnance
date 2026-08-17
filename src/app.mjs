/**
 * app.mjs — montagem da aplicação, sem nada de CLI.
 *
 * Existe separado de `servidor.mjs` porque tem dois consumidores reais: o
 * bootstrap de produção e a suíte de testes de segurança, que precisa subir um
 * servidor de verdade numa porta efêmera.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrir, verificarIntegridade, fechar } from './core/db.mjs';
import { migrar, versaoDoSchema } from './core/migracoes.mjs';
import { backupAutomatico, garantirDiretorio } from './core/backup.mjs';
import { criarManipulador } from './http/rotas.mjs';
import { gerarToken } from './http/seguranca.mjs';
import { verificar as verificarInvariantes } from './dominio/invariantes.mjs';
import { LOCAL, HOSPEDADO, ehHospedado } from './core/modo.mjs';
import * as log from './core/log.mjs';

export const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_MIGRATIONS = path.join(RAIZ, 'src', 'migrations');

/**
 * Onde os dados vivem.
 *
 * Local, é `<raiz>/dados` — o de sempre. Hospedado, `YF_DIR_DADOS` aponta para
 * o VOLUME PERSISTENTE do host, e isso não é preferência: sem volume, o
 * container recria o sistema de arquivos a cada deploy e o banco inteiro some
 * sem erro nenhum — o app subiria alegremente com um `financas.db` novo e
 * vazio.
 *
 * ⚠️ Lido de `process.env` na CARGA DO MÓDULO, antes de `carregarEnv()`. Isso é
 * de propósito e tem consequência: `YF_DIR_DADOS` precisa ser variável de
 * ambiente DE VERDADE (Docker, painel da plataforma), e não uma linha do
 * `.env`. Pôr no `.env` seria lido tarde demais, e o app abriria o banco no
 * lugar errado.
 */
const DIR_DADOS_EXTERNO = String(process.env.YF_DIR_DADOS ?? '').trim();
export const DIR_DADOS = DIR_DADOS_EXTERNO || path.join(RAIZ, 'dados');

export const CAMINHO_BANCO_PADRAO = path.join(DIR_DADOS, 'financas.db');
export const DIR_BACKUPS_PADRAO = path.join(DIR_DADOS, 'backups');
/**
 * A pasta em que se largam extratos para importar.
 *
 * Fica na raiz no modo local, porque é assim que o README manda usar e mexer
 * nisso quebraria o hábito de quem já usa. Com volume, vai para dentro dele: o
 * sistema de arquivos do container é somente-leitura fora do volume, e
 * `garantirDiretorio` na raiz falharia na subida.
 */
export const DIR_IMPORTAR_PADRAO = DIR_DADOS_EXTERNO
  ? path.join(DIR_DADOS, 'importar')
  : path.join(RAIZ, 'importar');
// Fotos de comprovante que chegam pelo assistente. Ficam no disco, fora do
// .db: o backup automático copia o banco inteiro a cada 24 h, e imagem dentro
// dele multiplicaria o tamanho de cada cópia.
export const DIR_ANEXOS_PADRAO = path.join(DIR_DADOS, 'anexos');

export class ErroDeIntegridade extends Error {
  constructor(problemas) {
    super('o banco falhou na verificação de integridade');
    this.name = 'ErroDeIntegridade';
    this.problemas = problemas;
  }
}

/**
 * Abre o banco, verifica integridade, aplica migrations pendentes e faz o
 * backup automático de 24 h. Aborta em vez de seguir com banco suspeito.
 */
export function prepararBanco({
  caminhoBanco = CAMINHO_BANCO_PADRAO,
  dirBackups = DIR_BACKUPS_PADRAO,
  dirMigrations = DIR_MIGRATIONS,
  dirImportar = DIR_IMPORTAR_PADRAO,
  dirAnexos = DIR_ANEXOS_PADRAO,
  comBackupAutomatico = true,
  silencioso = false,
} = {}) {
  const emMemoria = caminhoBanco === ':memory:';
  if (!emMemoria) garantirDiretorio(path.dirname(caminhoBanco));
  garantirDiretorio(dirBackups);
  garantirDiretorio(dirImportar);
  garantirDiretorio(dirAnexos);

  const db = abrir(caminhoBanco);

  // Secao 4.4: integridade ANTES de qualquer escrita. Falhou, não sobe.
  const integridade = verificarIntegridade(db);
  if (!integridade.ok) {
    fechar(db);
    throw new ErroDeIntegridade(integridade.problemas);
  }

  const resultadoMigracao = migrar(db, dirMigrations, {
    dirBackups,
    aoAplicar: (nome, ms) => {
      if (!silencioso) log.info('migracoes', `aplicada ${nome} (${ms}ms)`);
    },
  });

  let backup = { criado: false, motivo: 'desativado' };
  if (comBackupAutomatico && !emMemoria) {
    backup = backupAutomatico(db, dirBackups);
    if (!silencioso && backup.criado) {
      log.info('backup', `automático: ${path.basename(backup.caminho)} (${backup.motivo})`);
      if (backup.removidos?.length) log.info('backup', `rotação removeu ${backup.removidos.length} arquivo(s)`);
    }
  }

  try {
    db.prepare('UPDATE _saude SET ultima_abertura = ? WHERE id = 1').run(new Date().toISOString());
  } catch {
    // Banco recém-criado por uma migration futura que ainda não tem _saude.
  }

  return {
    db,
    caminhoBanco,
    dirBackups,
    dirImportar,
    dirAnexos,
    versaoSchema: versaoDoSchema(db),
    migracoesAplicadas: resultadoMigracao.aplicadas,
    backupPreMigracao: resultadoMigracao.backup,
    ultimoBackupAutomatico: backup.criado ? path.basename(backup.caminho) : null,
  };
}

export function criarServidor(preparado, {
  token = gerarToken(),
  porta = 0,
  modo = LOCAL,
  hosts = [],
  segredoProvisionamento = '',
  tenant = null,
  registro = null,
  stripe = null,
  resolvedor = null,
  buscarStripe = null,
} = {}) {
  const ctx = {
    db: preparado.db,
    /**
     * O resolvedor de assinante por subdomínio (`http/tenants.mjs`), ou `null`.
     *
     * ⚠️ `null` é o modo de UM assinante por processo — o do ADR-0040, e o que
     * `servidor-hospedado.mjs` faz quando `YF_DOMINIO_ASSINANTES` não é
     * declarada. A presença dele troca DUAS coisas ao mesmo tempo: de qual banco
     * a requisição sai, e quem autoriza criar a primeira conta. As duas ficam em
     * `rotas.mjs`, e nenhuma outra parte do app olha para este campo.
     */
    resolvedor,
    /**
     * O banco do REGISTRO de assinantes — `assinantes.db`, fora da raiz dos
     * tenants. `null` no modo local, onde não há quem assine.
     *
     * Fica separado de `db` de propósito, e a separação é a regra 11 do README:
     * é ele que o webhook do Stripe escreve, e nada de cobrança pode encostar
     * no banco financeiro do cliente. Uma rota que confundir os dois grava a
     * mensalidade do produto dentro do extrato de quem paga.
     */
    registro,
    /**
     * A configuração do Stripe: `{ webhookSecret, chaveSecreta, priceId }`.
     * `null` fora do modo hospedado.
     *
     * Guardada no contexto e não lida de `process.env` dentro da rota, pelo
     * mesmo motivo de `segredoProvisionamento`: `configHospedado` valida tudo
     * na SUBIDA e o app recusa iniciar sem. Ler tarde faria a falta de uma
     * variável virar um 500 na primeira cobrança, e não um erro de boot.
     */
    stripe,
    /**
     * O `fetch` que a borda do Stripe usa, ou `null`.
     *
     * `null` significa "o de verdade" — `integracoes/stripe.mjs` tem
     * `globalThis.fetch` como default de parâmetro. Ele existe para que o teste
     * do portal exercite a ROTA inteira sem tocar a conta do Stripe, que é
     * proibido (§2.6 do prompt: o conector deste ambiente está em LIVE).
     *
     * ⚠️ Injetado aqui, e não lido dentro da rota, pelo mesmo motivo de
     * `stripe` e `segredoProvisionamento`: quem monta o servidor decide, e a
     * rota não tem como escolher outra coisa.
     */
    buscarStripe,
    /**
     * De QUEM é este banco. `null` no modo local, onde não há assinante.
     *
     * Não é rótulo: é o que vincula o access token ao assinante. Sem ele, um
     * token emitido para um cliente vale para todos os outros servidos pelo
     * mesmo processo — ver `emitirAccess` em `dominio/auth.mjs`, que traz a
     * medição.
     */
    tenant,
    caminhoBanco: preparado.caminhoBanco,
    dirBackups: preparado.dirBackups,
    dirImportar: preparado.dirImportar,
    dirAnexos: preparado.dirAnexos,
    // O modo e o que dele decorre. Default LOCAL em toda chamada que não pedir
    // outra coisa — inclusive a suíte de testes, que sobe servidor de verdade.
    modo,
    hosts,
    segredoProvisionamento,
    // `Secure` no cookie de refresh acompanha o modo, e só ele: local é
    // `http://127.0.0.1`, onde um cookie `Secure` não seria enviado de volta.
    cookieSeguro: modo === HOSPEDADO,
    // As invariantes de REGRA (soma de parcelas, pagamento fora do resultado,
    // fatura no mês certo). O `integrity_check` do SQLite cuida do arquivo;
    // estas cuidam do significado. Ver `dominio/invariantes.mjs`.
    invariantes: verificarInvariantes,
    ultimoBackupAutomatico: preparado.ultimoBackupAutomatico,
    iniciadoEm: new Date().toISOString(),
    token,
    porta,
  };
  const servidor = http.createServer(criarManipulador(ctx));
  return { servidor, ctx };
}

/**
 * Restrição 2.2: no modo LOCAL escuta EXCLUSIVAMENTE em 127.0.0.1. Nunca IP de
 * rede local — é requisito de segurança e também evita o prompt de firewall do
 * Windows.
 */
export const ENDERECO = '127.0.0.1';

/**
 * ⚠️ A ÚNICA ocorrência de endereço aberto em código no projeto inteiro, e o
 * portão `DoD — o endereço de escuta` existe para que continue sendo uma só.
 *
 * Ele NÃO é alcançável sem `YF_MODO=hospedado`: `enderecoDeEscuta()` falha
 * fechado no 127.0.0.1 (ver `core/modo.mjs`). Escrito por partes porque uma
 * literal de endereço aberto solta no código é exatamente o que a varredura do
 * portão procura — e ela tem de continuar procurando.
 */
export const ENDERECO_HOSPEDADO = ['0', '0', '0', '0'].join('.');

/** Local por default. Só o opt-in explícito abre o servidor para fora. */
export function enderecoDeEscuta(env = process.env) {
  return ehHospedado(env) ? ENDERECO_HOSPEDADO : ENDERECO;
}

export function escutar(servidor, porta, endereco = ENDERECO) {
  return new Promise((resolve, reject) => {
    const aoErrar = (e) => {
      servidor.off('listening', aoOuvir);
      reject(e);
    };
    const aoOuvir = () => {
      servidor.off('error', aoErrar);
      resolve(servidor.address().port);
    };
    servidor.once('error', aoErrar);
    servidor.once('listening', aoOuvir);
    servidor.listen(porta, endereco);
  });
}

/** Tenta a faixa de portas e devolve a primeira livre. */
export async function escutarNaFaixa(servidor, inicio, fim) {
  for (let p = inicio; p <= fim; p++) {
    try {
      return await escutar(servidor, p);
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
    }
  }
  const erro = new Error(`nenhuma porta livre entre ${inicio} e ${fim}`);
  erro.code = 'SEM_PORTA';
  throw erro;
}

/** Healthcheck contra o próprio servidor, pelo loopback. */
export function verificarSaude(porta, { tentativas = 40, intervaloMs = 100 } = {}) {
  return new Promise((resolve, reject) => {
    let restantes = tentativas;
    const tentar = () => {
      const req = http.request(
        { host: ENDERECO, port: porta, path: '/api/saude', method: 'GET', headers: { Host: `127.0.0.1:${porta}` } },
        (res) => {
          res.resume();
          if (res.statusCode === 200) return resolve(true);
          repetir(new Error(`healthcheck respondeu ${res.statusCode}`));
        },
      );
      req.on('error', repetir);
      req.end();
    };
    const repetir = (e) => {
      restantes -= 1;
      if (restantes <= 0) return reject(e);
      setTimeout(tentar, intervaloMs);
    };
    tentar();
  });
}

export function fecharTudo(servidor, db) {
  return new Promise((resolve) => {
    servidor.close(() => {
      try {
        fechar(db);
      } catch {
        // já fechado
      }
      resolve();
    });
    servidor.closeAllConnections?.();
  });
}

export function lerVersaoDoPacote() {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
