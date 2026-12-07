// Uso explícito somente no lab: YF_QA_MUTACAO=timing|telegram|caminho.
// Não grava fontes: transforma o módulo somente no processo de teste.
import { registerHooks } from 'node:module';
const alvos = {
  timing: ['/src/http/seguranca.mjs', 'return crypto.timingSafeEqual(ba, bb);', 'return a === b;'],
  telegram: ['/src/http/api.mjs', 'if (!tokensIguais(apresentado, ctx.telegram.segredoWebhook))', 'if (apresentado !== ctx.telegram.segredoWebhook)'],
  caminho: ['/src/http/api.mjs', 'assistente.estado(db, { dirAnexos: null })', 'assistente.estado(db, { dirAnexos: ctx.dirAnexos })'],
};
const alvo = alvos[process.env.YF_QA_MUTACAO];
if (!alvo) throw new Error('Escolha uma mutação A12 explícita.');
const [arquivo, de, para] = alvo;
registerHooks({
  load(url, contexto, proximo) {
    const r = proximo(url, contexto);
    if (!url.endsWith(arquivo)) return r;
    const fonte = String(r.source);
    if (!fonte.includes(de)) throw new Error('mutação sem alvo');
    return { ...r, source: fonte.replace(de, para) };
  },
});
