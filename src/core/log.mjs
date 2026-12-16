/**
 * log.mjs — log de console legível. Sem emoji, sem cor, sem barra de progresso.
 * Formato: HH:mm:ss  modulo        mensagem
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { horaLocal } from './datas.mjs';

const LARGURA_MODULO = 12;
const correlacoes = new AsyncLocalStorage();
const SQLSTATE = /^(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}$/;

export function idCorrelacao() {
  return correlacoes.getStore();
}

export function comCorrelacao(executar) {
  if (idCorrelacao()) return executar();
  return correlacoes.run(randomUUID(), executar);
}

function escrever(fluxo, modulo, mensagem) {
  const id = idCorrelacao();
  const sufixo = id ? ` [id=${id}]` : '';
  const linha = `${horaLocal()}  ${String(modulo).padEnd(LARGURA_MODULO)}  ${mensagem}${sufixo}\n`;
  fluxo.write(linha);
}

export function info(modulo, mensagem) {
  escrever(process.stdout, modulo, mensagem);
}

export function aviso(modulo, mensagem) {
  escrever(process.stderr, modulo, `AVISO: ${mensagem}`);
}

export function erro(modulo, mensagem) {
  escrever(process.stderr, modulo, `ERRO: ${mensagem}`);
}

// A categoria e o contexto vêm do código. O erro externo só pode aportar um SQLSTATE.
export function falha(modulo, contexto, excecao) {
  const codigo = excecao?.code;
  const sqlstate = typeof codigo === 'string' && codigo.length === 5 && SQLSTATE.test(codigo)
    ? ` sqlstate=${codigo}` : '';
  comCorrelacao(() => erro(modulo, contexto + sqlstate));
}

/** Bloco de erro fatal: mensagem alta e clara, sem stack trace no console. */
export function fatal(titulo, linhas = []) {
  const barra = '='.repeat(72);
  process.stderr.write(`\n${barra}\n${titulo}\n${barra}\n`);
  for (const l of linhas) process.stderr.write(`  ${l}\n`);
  process.stderr.write(`${barra}\n\n`);
}
