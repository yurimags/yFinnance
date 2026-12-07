import path from 'node:path';
import { FORMA_TENANT } from './tenant.mjs';

/** Uma rotação nunca pode alcançar o resguardo de outro assinante (A8-07). */
export function diretorioBackupsDoTenant(raiz, tenant) {
  if (typeof tenant !== 'string' || !FORMA_TENANT.test(tenant)) {
    throw new Error('Identificador de assinante inválido para resguardo');
  }
  return path.resolve(raiz, `tenant_${tenant}`);
}
