import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRenovacao } from '../src/web/renovacao-sessao.js';

test('requisições simultâneas compartilham uma renovação, inclusive erro, e permitem nova tentativa', async()=>{
  let concluir;
  let chamadas=0;
  const renovar=criarRenovacao(()=>{chamadas++;return new Promise((resolve,reject)=>{concluir={resolve,reject};});});
  const a=renovar(), b=renovar(), c=renovar();
  await Promise.resolve();
  assert.equal(chamadas,1);
  concluir.resolve({access:'sintetico'});
  assert.deepEqual(await Promise.all([a,b,c]),[{access:'sintetico'},{access:'sintetico'},{access:'sintetico'}]);
  const d=renovar(), e=renovar();
  await Promise.resolve();
  assert.equal(chamadas,2);
  concluir.reject(new Error('rede sintética'));
  const falhas=await Promise.allSettled([d,e]);
  assert.ok(falhas.every(r=>r.status==='rejected' && r.reason.message==='rede sintética'));
  const f=renovar(); await Promise.resolve(); concluir.resolve({access:'novo'});
  assert.equal((await f).access,'novo');
  assert.equal(chamadas,3);
});
