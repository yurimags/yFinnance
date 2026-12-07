import test from 'node:test';
import assert from 'node:assert/strict';
import { servidorDeTeste } from './ajuda.mjs';
import { montarMultipart } from '../infra/fixture-hospedado.mjs';
import { bancosSinteticos, amostrasDoBanco } from '../infra/amostras-bancarias-sinteticas.mjs';

async function enviar(s, caso) {
  const m = montarMultipart({ arquivos: [{ campo: 'arquivo', nome: caso.nome,
    tipo: caso.formato.startsWith('pdf') ? 'application/pdf' : 'text/plain', conteudo: caso.dados }] });
  const r = await s.pedir('/api/importar/upload', { metodo: 'POST', corpoCru: m.corpo, tipo: m.tipo });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.arquivo_id;
}
async function postar(s, rota, corpo, status = 200) {
  const r = await s.pedir('/api/importar/' + rota, { metodo: 'POST', corpo });
  assert.equal(r.status, status, JSON.stringify(r.corpo));
  return r.corpo;
}

for (const banco of bancosSinteticos) {
  test(`${banco.nome} sintético: oito formatos no ciclo completo e dedupe entre formatos`, async t => {
    const s = await servidorDeTeste();
    t.after(() => s.fechar());
    const destinos = {};
    for (const cartao of [false, true]) {
      const r = await s.pedir('/api/contas', { metodo: 'POST', corpo: {
        nome: `${banco.nome} sintético ${cartao ? 'cartão' : 'conta'}`, instituicao: banco.nome,
        tipo: cartao ? 'cartao_credito' : 'conta_corrente', data_saldo_inicial: '2026-12-01',
        ...(cartao ? { dia_fechamento: 20, dia_vencimento: 27 } : {}),
      } });
      assert.equal(r.status, 201, JSON.stringify(r.corpo));
      destinos[cartao] = r.corpo.conta_id;
    }
    const amostras = amostrasDoBanco(banco);
    for (const caso of amostras) {
      await t.test(caso.chave, async () => {
        const parametros = { arquivo_id: await enviar(s, caso), conta_id: destinos[caso.cartao],
          formato: caso.formato, ...caso.opcoes };
        const p = await postar(s, 'previa', parametros);
        const { documento, meta } = p.arquivos[0];
        assert.equal(documento.tipo, caso.tipo);
        assert.equal(documento.moeda, 'BRL');
        if (caso.formato.startsWith('csv')) {
          assert.equal(meta.encoding, banco.csv === 'iso' ? 'utf8-bom' : banco.csv === 'latino' ? 'latin1' : 'utf8');
        }
        if (caso.formato === 'ofx') assert.equal(meta.dialeto, ['caixa', 'santander'].includes(banco.id) ? 'xml' : 'sgml');
        assert.deepEqual(p.itens.map(i => i.valor_centavos), caso.valores);
        if (caso.cartao) {
          assert.equal(p.itens[1].parcela_numero, 1);
          assert.equal(p.itens[1].parcela_total, 3);
        }
        assert.ok(p.itens.every(i => i.data === '2026-12-02' && i.referencia.linha > 0));
        assert.ok(documento.conciliacao.every(c => c.coincide));
        if (caso.formato.startsWith('pdf')) {
          assert.equal(meta.leitura, caso.ocr ? 'ocr' : 'texto');
          assert.equal(documento.conciliacao.length, caso.cartao ? 1 : 3);
          assert.ok(p.itens.every(i => i.referencia.pagina === 1));
        }
        assert.equal((await s.pedir('/api/transacoes')).corpo.total, 0, 'prévia não grava');
        const hashes_aceitos = p.itens.map(i => i.hash_dedupe);
        if (caso.ocr) await postar(s, 'confirmar', { ...parametros, hashes_aceitos }, 409);
        const confirmada = await postar(s, 'confirmar', { ...parametros, hashes_aceitos, revisado: !!caso.ocr }, 201);
        assert.equal(confirmada.gravadas, 3);
        const reenvio = { ...parametros, arquivo_id: await enviar(s, caso) };
        const repetida = await postar(s, 'previa', reenvio);
        assert.equal(repetida.resumo.duplicadas, 3);
        await postar(s, 'confirmar', { ...reenvio, hashes_aceitos, revisado: !!caso.ocr }, 409);
        assert.equal((await s.pedir('/api/transacoes')).corpo.total, 3);
        assert.equal((await s.pedir('/api/integridade')).corpo.ok, true);
        const desfeita = await s.pedir('/api/importar/lotes/' + confirmada.lote_id, { metodo: 'DELETE' });
        assert.equal(desfeita.status, 200, JSON.stringify(desfeita.corpo));
        assert.equal(desfeita.corpo.removidas, 3);
        assert.equal((await s.pedir('/api/transacoes')).corpo.total, 0);
        assert.equal((await postar(s, 'previa', parametros)).resumo.novas, 3);
        assert.equal((await s.pedir('/api/integridade')).corpo.ok, true);
      });
    }
    for (const cartao of [false, true]) {
      await t.test(`dedupe ${cartao ? 'fatura' : 'extrato'} PDF → CSV/OFX`, async () => {
        const casos = amostras.filter(c => c.cartao === cartao && !c.ocr);
        const pdf = casos[0];
        const parametros = { arquivo_id: await enviar(s, pdf), conta_id: destinos[cartao], formato: pdf.formato, ...pdf.opcoes };
        const p = await postar(s, 'previa', parametros);
        const c = await postar(s, 'confirmar', { ...parametros, hashes_aceitos: p.itens.map(i => i.hash_dedupe) }, 201);
        for (const outro of casos.slice(1)) {
          const parametrosOutro = { arquivo_id: await enviar(s, outro), conta_id: destinos[cartao], formato: outro.formato, ...outro.opcoes };
          const r = await postar(s, 'previa', parametrosOutro);
          assert.equal(r.resumo.novas, 0, 'sobreposição não pode autorizar nova compra automaticamente');
          const ambiguas = r.itens.filter(i => i.duplicidade?.pendente);
          assert.ok(r.itens.every(i => i.situacao === 'duplicada' || i.duplicidade?.pendente), outro.chave);
          if (ambiguas.length) await postar(s, 'confirmar', { ...parametrosOutro, hashes_aceitos: ambiguas.map(i => i.hash_dedupe) }, 409);
          const escolhas = Object.fromEntries(ambiguas.map(i => [i.chave_revisao, { duplicidade: 'repetida' }]));
          const conferida = await postar(s, 'previa', { ...parametrosOutro, escolhas });
          assert.equal(conferida.resumo.duplicadas, 3, outro.chave);
          assert.equal((await s.pedir('/api/transacoes')).corpo.total, 3);
        }
        const d = await s.pedir('/api/importar/lotes/' + c.lote_id, { metodo: 'DELETE' });
        assert.equal(d.status, 200);
        assert.equal(d.corpo.removidas, 3);
      });
    }
  });
}
