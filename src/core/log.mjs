/**
 * log.mjs — log de console legível. Sem emoji, sem cor, sem barra de progresso.
 * Formato: HH:mm:ss  modulo        mensagem
 */
import { horaLocal } from './datas.mjs';

const LARGURA_MODULO = 12;

function escrever(fluxo, modulo, mensagem) {
  const linha = `${horaLocal()}  ${String(modulo).padEnd(LARGURA_MODULO)}  ${mensagem}\n`;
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

/** Bloco de erro fatal: mensagem alta e clara, sem stack trace no console. */
export function fatal(titulo, linhas = []) {
  const barra = '='.repeat(72);
  process.stderr.write(`\n${barra}\n${titulo}\n${barra}\n`);
  for (const l of linhas) process.stderr.write(`  ${l}\n`);
  process.stderr.write(`${barra}\n\n`);
}
