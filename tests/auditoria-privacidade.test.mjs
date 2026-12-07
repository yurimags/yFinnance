import test from 'node:test';
import assert from 'node:assert/strict';
import { registroMigrado, fecharBanco } from './ajuda.mjs';
import { registrarAdmin, listarAdmin } from '../src/dominio/auditoria.mjs';

test('trilha do assinante conserva operação e operador sem perpetuar email do cliente',async t=>{
  const db=await registroMigrado();t.after(()=>fecharBanco(db));
  await registrarAdmin(db,{adminEmail:'operador@qa.invalid',acao:'excluir',alvoTenant:'teste-auditado',
    antes:{tenant:'teste-auditado',email:'cliente@qa.invalid',estado:'cancelada',detalhe:{email:'cliente@qa.invalid'}},depois:{estado:'excluida'}});
  const [r]=await listarAdmin(db);
  assert.equal(r.admin_email,'operador@qa.invalid');
  assert.equal(r.alvo_tenant,'teste-auditado');
  assert.equal(r.antes.estado,'cancelada');
  assert.equal(r.depois.estado,'excluida');
  assert.doesNotMatch(JSON.stringify(r.antes),/cliente@qa\.invalid|"email"/);
});
