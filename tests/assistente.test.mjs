/**
 * assistente.test.mjs — a caixa de entrada, a categorização e o dedupe.
 *
 * Tudo contra banco de verdade (em memória, com as migrations aplicadas). Um
 * repositório fingido aqui esconderia exatamente o que estes testes existem
 * para provar: que a mensagem vira lançamento pela MESMA porta de um
 * lançamento digitado à mão, com as mesmas validações e as mesmas UNIQUE.
 *
 * Nada aqui toca a rede. `telegram.mjs` e `ia.mjs` não são importados: o que
 * se testa é o domínio, e o domínio não sabe o que é Telegram.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao } from './ajuda.mjs';
import * as entrada from '../src/dominio/entrada.mjs';
import { categorizar, aprender, listarAprendido, esquecer } from '../src/dominio/categorizar.mjs';
import { redigirResposta, processarToque } from '../src/dominio/assistente.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { abrir as abrirBanco } from '../src/core/banco.mjs';

const HOJE = '2026-08-12';

test('A5-04: texto do titular não vira entidade Markdown na resposta do bot', () => {
  const r=redigirResposta({valor_centavos:-1250,descricao:'Loja_*[x]`\\',data_sugerida:HOJE,
    categoria_nome:'Casa_[*',conta_nome:'Conta_1',situacao:'pendente',conta_id:1,entrada_id:1});
  assert.ok(r.texto.includes('📄 Loja\\_\\*\\[x\\]\\`\\\\'));
  assert.ok(r.texto.includes('🏷️ Casa\\_\\[\\*'));
  assert.ok(r.texto.includes('🏦 Conta\\_1'));
  assert.ok(r.texto.includes('*Confere?*'),'a formatação escrita pelo app permanece');
});

/**
 * Roda o caso com um banco migrado e fecha no fim.
 *
 * ⚠️ O `await` antes do `finally` é load-bearing. Sem ele, `return fn(db)` com
 * uma função `async` devolve a PROMESSA e o `finally` fecha o banco no mesmo
 * instante — o corpo do teste continua rodando depois, contra um handle
 * fechado, e o erro que aparece é `database is not open`, que não tem nada a
 * ver com o que o teste afirma.
 */
async function comBanco(fn) {
  const db = await bancoMigrado();
  try {
    return await fn(db);
  } finally {
    await fecharBanco(db);
  }
}

const categoriaPorNome = async (db, nome) =>
  (await db.um('SELECT categoria_id FROM categorias WHERE nome = $1', [nome]))?.categoria_id ?? null;

// ---------------------------------------------------------------------------
// Recebimento
// ---------------------------------------------------------------------------

test('mensagem vira pendência com os campos interpretados', () => comBanco(async (db) => {
  const conta = await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:1', texto: 'mercado 145,90', hoje: HOJE });

  assert.equal(r.situacao, 'pendente');
  assert.equal(r.valor_centavos, -14590);
  assert.equal(r.data_sugerida, HOJE);
  assert.equal(r.conta_id, conta.conta_id, 'conta única é escolhida sozinha');
  assert.equal(r.transacao_id, null, 'pendente ainda não é lançamento');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
}));

test('a mensagem CRUA é guardada, não a interpretação dela', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:2', texto: 'gastei 45 no mercado', hoje: HOJE });
  assert.equal(r.texto, 'gastei 45 no mercado', 'o original tem de sobreviver ao parser');
  assert.equal(r.descricao, 'Mercado');
}));

test('reentrega da mesma mensagem NÃO cria uma segunda pendência', () => comBanco(async (db) => {
  await contaCorrente(db);
  const a = await entrada.receber(db, { origemMsgId: '1:9', texto: 'uber 23', hoje: HOJE });
  const b = await entrada.receber(db, { origemMsgId: '1:9', texto: 'uber 23', hoje: HOJE });

  assert.equal(b.duplicada, true, 'quem chama precisa saber para não responder duas vezes no chat');
  assert.equal(a.entrada_id, b.entrada_id);
  assert.equal((await db.um('SELECT count(*) n FROM entrada_mensagens')).n, 1);
}));

test('duas mensagens iguais de chats diferentes não colidem', () => comBanco(async (db) => {
  await contaCorrente(db);
  // O `message_id` do Telegram é único por CHAT, não globalmente. Se a chave
  // de dedupe fosse só ele, o segundo lançamento sumiria em silêncio.
  await entrada.receber(db, { origemMsgId: '111:7', texto: 'uber 23', hoje: HOJE });
  await entrada.receber(db, { origemMsgId: '222:7', texto: 'uber 23', hoje: HOJE });
  assert.equal((await db.um('SELECT count(*) n FROM entrada_mensagens')).n, 2);
}));

test('mensagem sem valor vira pendência, nunca lançamento de zero', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:3', texto: 'não esquecer do condomínio', hoje: HOJE });
  assert.equal(r.valor_centavos, null);
  assert.equal(r.situacao, 'pendente');
  await assert.rejects(() => entrada.confirmar(db, r.entrada_id), /sem valor/);
}));

// ---------------------------------------------------------------------------
// Escolha de conta
// ---------------------------------------------------------------------------

test('com várias contas e nenhuma pista, NÃO adivinha a conta', () => comBanco(async (db) => {
  await contaCorrente(db, 'Conta A');
  await contaCorrente(db, 'Conta B');
  const r = await entrada.receber(db, { origemMsgId: '1:4', texto: 'mercado 50', hoje: HOJE });
  assert.equal(r.conta_id, null, 'lançar na conta errada estraga o saldo das duas');
  assert.ok(r.confianca <= 40, 'e a confiança cai por causa do que falta');
}));

test('o nome da conta na mensagem escolhe a conta', () => comBanco(async (db) => {
  await contaCorrente(db, 'Conta A');
  const nubank = await contaCorrente(db, 'Nubank');
  const r = await entrada.receber(db, { origemMsgId: '1:5', texto: 'mercado 50 no nubank', hoje: HOJE });
  assert.equal(r.conta_id, nubank.conta_id);
}));

// ---------------------------------------------------------------------------
// Confirmação
// ---------------------------------------------------------------------------

test('confirmar cria o lançamento pela porta normal e liga os dois', () => comBanco(async (db) => {
  const conta = await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:6', texto: 'padaria 12,50', hoje: HOJE });
  const c = await entrada.confirmar(db, r.entrada_id);

  assert.equal(c.situacao, 'lancada');
  assert.ok(c.transacao_id, 'a mensagem passa a apontar para o lançamento');

  const t = await transacoes.porId(db, c.transacao_id);
  assert.equal(t.valor_centavos, -1250);
  assert.equal(t.conta_id, conta.conta_id);
  assert.equal(t.origem, 'manual');

  // O log de auditoria é onde a procedência fica registrada.
  const auditoria = await db.um(
    "select contexto from audit_log where entidade = 'transacao' and entidade_id = $1",
    [c.transacao_id],
  );
  assert.match(auditoria.contexto, /assistente/);
}));

test('a mensagem NÃO é apagada ao virar lançamento', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:7', texto: 'café 8', hoje: HOJE });
  await entrada.confirmar(db, r.entrada_id);
  const guardada = await entrada.porId(db, r.entrada_id);
  assert.equal(guardada.texto, 'café 8', 'ela é o extrato de onde o número veio');
}));

test('o que eu corrijo na tela manda sobre o que o parser entendeu', () => comBanco(async (db) => {
  const conta = await contaCorrente(db);
  const outra = await contaCorrente(db, 'Outra');
  const alimentacao = await categoriaPorNome(db, 'Mercado');

  const r = await entrada.receber(db, { origemMsgId: '1:8', texto: 'mercadinho 20', hoje: HOJE });
  const c = await entrada.confirmar(db, r.entrada_id, {
    valor_centavos: -2599,
    conta_id: outra.conta_id,
    categoria_id: alimentacao,
    descricao: 'Mercado da esquina',
    data: '2026-08-01',
  });

  const t = await transacoes.porId(db, c.transacao_id);
  assert.equal(t.valor_centavos, -2599);
  assert.equal(t.conta_id, outra.conta_id);
  assert.notEqual(t.conta_id, conta.conta_id);
  assert.equal(t.categoria_id, alimentacao);
  assert.equal(t.data, '2026-08-01');
}));

test('confirmar duas vezes não lança duas vezes', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:10', texto: 'uber 23', hoje: HOJE });
  await entrada.confirmar(db, r.entrada_id);
  await assert.rejects(() => entrada.confirmar(db, r.entrada_id), /já virou lançamento/);
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 1);
}));

test('parcelas viram parcelamento, e a soma fecha exata', () => comBanco(async (db) => {
  const c = await cartao(db, 'Cartão');
  const r = await entrada.receber(db, {
    origemMsgId: '1:11', texto: 'tv 1000 em 3x no crédito no cartão', hoje: HOJE,
  });
  assert.equal(r.parcelas, 3);

  await entrada.confirmar(db, r.entrada_id, { conta_id: c.conta_id });

  const parcelas = await db.todos(
    'select valor_centavos from transacoes where parcelamento_id is not null',
  );
  assert.equal(parcelas.length, 3);
  assert.equal(parcelas.reduce((a, b) => a + b.valor_centavos, 0), -100000, 'regra 1: o rateio fecha exato');
}));

test('o lançamento vindo do assistente pode ser EXCLUÍDO depois', () => comBanco(async (db) => {
  // ⚠️ Regressão da migration 011. A 010 tinha
  // `CHECK (situacao <> 'lancada' OR transacao_id IS NOT NULL)`, e como a
  // coluna é `ON DELETE SET NULL`, excluir o lançamento reavaliava o CHECK e
  // reprovava — todo lançamento que entrasse pelo assistente ficava
  // PERMANENTE. Nenhum teste do caminho feliz pegaria: eles confirmam e
  // conferem o total, e nunca voltam atrás.
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:50', texto: 'uber 23', hoje: HOJE });
  const c = await entrada.confirmar(db, r.entrada_id);

  await transacoes.excluir(db, c.transacao_id);

  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
  const depois = await entrada.porId(db, r.entrada_id);
  assert.equal(depois.situacao, 'lancada', 'o fato histórico continua verdadeiro');
  assert.equal(depois.transacao_id, null, 'e o vínculo some, que é o registro de que foi excluído');
  assert.equal(depois.texto, 'uber 23', 'a mensagem original sobrevive à exclusão do lançamento');
}));

test('descartar tira da fila sem criar lançamento', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:12', texto: 'uber 23', hoje: HOJE });
  const d = await entrada.descartar(db, r.entrada_id);
  assert.equal(d.situacao, 'descartada');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
}));

test('mensagem já lançada não pode ser descartada', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:13', texto: 'uber 23', hoje: HOJE });
  await entrada.confirmar(db, r.entrada_id);
  await assert.rejects(() => entrada.descartar(db, r.entrada_id), /já virou lançamento/);
}));

// ---------------------------------------------------------------------------
// Categorização
// ---------------------------------------------------------------------------

test('palavra-chave acha a categoria pelo NOME, não por id cravado', () => comBanco(async (db) => {
  const r = await categorizar(db, { termo: 'uber trip', sentido: 'saida' });
  assert.equal(r.categoriaId, await categoriaPorNome(db, 'Aplicativo de transporte'));
  assert.equal(r.motivo, 'palavra-chave');
}));

test('categoria de receita não é usada em saída (nem o contrário)', () => comBanco(async (db) => {
  // "venda" existe nas receitas e aparece em texto de despesa. Casar pelo tipo
  // errado é mais caro de corrigir depois, dentro de um relatório.
  assert.equal(await categorizar(db, { termo: 'venda', sentido: 'saida' }), null);
  assert.ok(await categorizar(db, { termo: 'salario', sentido: 'entrada' }));
}));

test('o histórico casa PALAVRA, não pedaço de palavra', () => comBanco(async (db) => {
  // Caso observado em dado real: com casamento por substring, "mercado 45,90"
  // herdava a categoria de `MERCADOLIVRE*4PRODUTO` — plausível, e errada.
  const conta = await contaCorrente(db);
  const comprasOnline = await categoriaPorNome(db, 'Compras online');
  for (let i = 0; i < 3; i++) {
    await transacoes.criar(db, {
      conta_id: conta.conta_id,
      data: '2026-07-0' + (i + 1),
      descricao: 'MERCADOLIVRE*4PRODUTO',
      valor_centavos: -5000,
      categoria_id: comprasOnline,
    });
  }

  const r = await categorizar(db, { termo: 'mercado', sentido: 'saida' });
  assert.notEqual(r?.categoriaId, comprasOnline, 'mercadolivre não é o supermercado da esquina');
  assert.equal(r.categoriaId, await categoriaPorNome(db, 'Mercado'), 'cai na palavra-chave, que é a fonte certa aqui');

  // E a flexão continua casando: "mercados" ainda é o mesmo lugar.
  await transacoes.criar(db, {
    conta_id: conta.conta_id, data: '2026-07-10', descricao: 'PADARIAS UNIDAS',
    valor_centavos: -1000, categoria_id: await categoriaPorNome(db, 'Padaria / Feira'),
  });
  await transacoes.criar(db, {
    conta_id: conta.conta_id, data: '2026-07-11', descricao: 'PADARIAS UNIDAS',
    valor_centavos: -1000, categoria_id: await categoriaPorNome(db, 'Padaria / Feira'),
  });
  const p = await categorizar(db, { termo: 'padaria', sentido: 'saida' });
  assert.equal(p.categoriaId, await categoriaPorNome(db, 'Padaria / Feira'));
}));

test('o que eu corrijo vira regra, e ganha da palavra-chave', () => comBanco(async (db) => {
  const farmacia = await categoriaPorNome(db, 'Farmácia');
  await aprender(db, { termo: 'uber trip', categoriaId: farmacia });

  const r = await categorizar(db, { termo: 'uber trip', sentido: 'saida' });
  assert.equal(r.categoriaId, farmacia, 'a minha decisão vence o palpite genérico');
  assert.equal(r.motivo, 'aprendido');
}));

test('no casamento por contido, o termo mais longo ganha', () => comBanco(async (db) => {
  const bar = await categoriaPorNome(db, 'Bar');
  const cuidados = await categoriaPorNome(db, 'Cuidados pessoais');
  await aprender(db, { termo: 'bar', categoriaId: bar });
  await aprender(db, { termo: 'barbearia', categoriaId: cuidados });

  // Sem a preferência pelo mais longo, "bar" sequestraria "barbearia" — e a
  // memória ficaria PIOR quanto mais eu a usasse.
  assert.equal((await categorizar(db, { termo: 'barbearia do ze', sentido: 'saida' })).categoriaId, cuidados);
}));

test('trocar de categoria zera a contagem de acertos', () => comBanco(async (db) => {
  const mercado = await categoriaPorNome(db, 'Mercado');
  const padaria = await categoriaPorNome(db, 'Padaria / Feira');

  await aprender(db, { termo: 'quitanda', categoriaId: mercado });
  await aprender(db, { termo: 'quitanda', categoriaId: mercado });
  assert.equal((await listarAprendido(db)).find((t) => t.termo === 'quitanda').acertos, 2);

  await aprender(db, { termo: 'quitanda', categoriaId: padaria });
  const depois = (await listarAprendido(db)).find((t) => t.termo === 'quitanda');
  assert.equal(depois.categoria_id, padaria);
  assert.equal(depois.acertos, 1, 'o mérito da categoria antiga não passa para a nova');

  assert.equal((await esquecer(db, 'quitanda')).removidos, 1);
}));

test('confirmar com categoria ensina o assistente', () => comBanco(async (db) => {
  await contaCorrente(db);
  const alvo = await categoriaPorNome(db, 'Streaming');

  const a = await entrada.receber(db, { origemMsgId: '1:20', texto: 'assinatura xyzstream 29,90', hoje: HOJE });
  await entrada.confirmar(db, a.entrada_id, { categoria_id: alvo, descricao: 'Xyzstream' });

  const b = await entrada.receber(db, { origemMsgId: '1:21', texto: 'xyzstream 29,90', hoje: HOJE });
  assert.equal(b.categoria_id, alvo, 'a segunda mensagem igual já chega categorizada');
}));

// ---------------------------------------------------------------------------
// Lançamento automático
// ---------------------------------------------------------------------------

test('lançamento automático é opt-in e exige tudo resolvido', () => comBanco(async (db) => {
  await contaCorrente(db);
  await db.executar("UPDATE configuracoes SET valor = '1' WHERE chave = 'assistente_lancar_direto'");

  // Falta categoria: mesmo com a opção ligada, isto espera.
  const semCategoria = await entrada.receber(db, { origemMsgId: '1:30', texto: 'coisa aleatoria 15', hoje: HOJE });
  assert.equal(semCategoria.situacao, 'pendente');

  // Com valor, conta, categoria e confiança alta, vai direto.
  const completa = await entrada.receber(db, {
    origemMsgId: '1:31', texto: 'ontem 23,90 uber no crédito', hoje: HOJE,
  });
  assert.equal(completa.situacao, 'lancada');
  assert.ok(completa.transacao_id);
}));

// ---------------------------------------------------------------------------
// Confirmação pelo chat
// ---------------------------------------------------------------------------

test('a proposta volta com botões de lançar, categoria e descartar', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:60', texto: 'uber 23', hoje: HOJE });
  const resposta = redigirResposta(r, { contas: [] });

  const rotulos = resposta.botoes.flat().map((b) => b.text);
  assert.ok(rotulos.some((t) => t.includes('Lançar')));
  assert.ok(rotulos.some((t) => t.includes('Categoria')));
  assert.ok(rotulos.some((t) => t.includes('Descartar')));
  assert.match(resposta.texto, /Confere\?/);
  // O valor tem de aparecer no texto: confirmar sem ver o número é assinar em
  // branco, e é justamente o que o assistente NÃO pode induzir.
  assert.match(resposta.texto, /23,00/);
}));

test('sem valor, não há o que confirmar — e nenhum botão aparece', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:61', texto: 'lembrar do condomínio', hoje: HOJE });
  const resposta = redigirResposta(r, { contas: [] });
  assert.equal(resposta.botoes, null);
}));

test('tocar em Lançar cria a transação e reescreve a mensagem', async () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:62', texto: 'padaria 12,50', hoje: HOJE });

  const out = await processarToque(db, { dados: `ok:${r.entrada_id}` });

  assert.match(out.texto, /Lançado/);
  assert.equal(out.botoes, null, 'os botões somem: a decisão já foi tomada');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 1);
}));

test('tocar em Lançar duas vezes não lança duas vezes', async () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:63', texto: 'padaria 12,50', hoje: HOJE });

  await processarToque(db, { dados: `ok:${r.entrada_id}` });
  // O botão fica numa conversa antiga; um toque tardio não pode duplicar.
  const segundo = await processarToque(db, { dados: `ok:${r.entrada_id}` });

  assert.match(segundo.texto, /Já estava lançado/);
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 1);
}));

test('tocar em Categoria oferece as mais usadas do tipo certo', async () => comBanco(async (db) => {
  const conta = await contaCorrente(db);
  const mercado = await categoriaPorNome(db, 'Mercado');
  for (let i = 0; i < 3; i++) {
    await transacoes.criar(db, {
      conta_id: conta.conta_id, data: `2026-07-0${i + 1}`, descricao: 'Compra',
      valor_centavos: -5000, categoria_id: mercado,
    });
  }

  const r = await entrada.receber(db, { origemMsgId: '1:64', texto: 'coisa 30', hoje: HOJE });
  const out = await processarToque(db, { dados: `cat:${r.entrada_id}` });

  const opcoes = out.botoes.flat().map((b) => b.text);
  assert.ok(opcoes.includes('Mercado'), 'a mais usada aparece');
  assert.ok(!opcoes.includes('Salário'), 'categoria de receita não entra numa saída');
}));

test('escolher a categoria pelo botão lança e ensina', async () => comBanco(async (db) => {
  await contaCorrente(db);
  const streaming = await categoriaPorNome(db, 'Streaming');
  const r = await entrada.receber(db, { origemMsgId: '1:65', texto: 'xyzstream 29,90', hoje: HOJE });

  const out = await processarToque(db, { dados: `set:${r.entrada_id}:${streaming}` });
  assert.match(out.texto, /Lançado/);

  const t = await transacoes.porId(db, (await entrada.porId(db, r.entrada_id)).transacao_id);
  assert.equal(t.categoria_id, streaming);

  // E a próxima mensagem igual já chega classificada.
  const proxima = await entrada.receber(db, { origemMsgId: '1:66', texto: 'xyzstream 29,90', hoje: HOJE });
  assert.equal(proxima.categoria_id, streaming);
}));

test('com duas contas, o bot PERGUNTA qual em vez de escolher', async () => comBanco(async (db) => {
  const a = await contaCorrente(db, 'Conta A');
  await contaCorrente(db, 'Conta B');
  const r = await entrada.receber(db, { origemMsgId: '1:67', texto: 'mercado 50', hoje: HOJE });
  assert.equal(r.conta_id, null);

  const resposta = redigirResposta(r, { contas: [{ conta_id: a.conta_id, nome: 'Conta A' }] });
  assert.match(resposta.texto, /De qual conta/);
  assert.ok(resposta.botoes.flat().some((b) => b.callback_data === `cta:${r.entrada_id}:${a.conta_id}`));

  // Escolher a conta NÃO lança: devolve a proposta para conferir.
  const out = await processarToque(db, { dados: `cta:${r.entrada_id}:${a.conta_id}` });
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
  assert.ok(out.botoes.flat().some((b) => b.callback_data === `ok:${r.entrada_id}`));
}));

test('tocar em Descartar não cria lançamento', async () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:68', texto: 'uber 23', hoje: HOJE });
  const out = await processarToque(db, { dados: `no:${r.entrada_id}` });

  assert.match(out.texto, /Descartado/);
  assert.equal((await entrada.porId(db, r.entrada_id)).situacao, 'descartada');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
}));

test('resumo conta o que espera decisão', () => comBanco(async (db) => {
  await contaCorrente(db);
  await entrada.receber(db, { origemMsgId: '1:40', texto: 'uber 10', hoje: HOJE });
  const b = await entrada.receber(db, { origemMsgId: '1:41', texto: 'uber 20', hoje: HOJE });
  await entrada.confirmar(db, b.entrada_id);

  const r = await entrada.resumo(db);
  assert.equal(r.pendentes, 1);
  assert.equal(r.lancadas, 1);
}));

// ---------------------------------------------------------------------------
// AUD-006 (A7-02): dois toques em "Lançar" gravam UM lançamento
// ---------------------------------------------------------------------------

test('AUD-006: duas confirmações simultâneas da mesma pendência gravam um lançamento, e a outra leva 409', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:606', texto: 'padaria 18,50', hoje: HOJE });
  assert.equal(r.situacao, 'pendente', 'o cenário exige uma pendência');

  // Dois handles do MESMO schema: são duas requisições, cada uma com a sua
  // conexão. Num handle só as duas dividiriam a transação e o caso mediria
  // outra coisa.
  const outro = abrirBanco(db.schema);
  const resultados = await Promise.allSettled([
    entrada.confirmar(db, r.entrada_id),
    entrada.confirmar(outro, r.entrada_id),
  ]);

  const deramCerto = resultados.filter((x) => x.status === 'fulfilled');
  const recusadas = resultados.filter((x) => x.status === 'rejected');
  assert.equal(deramCerto.length, 1, 'as duas confirmações gravaram');
  assert.equal(recusadas.length, 1);
  assert.match(recusadas[0].reason.message, /já virou lançamento/);
  assert.equal(recusadas[0].reason.status, 409);

  const n = await db.um("select count(*)::int as n from transacoes where descricao ilike '%padaria%'");
  assert.equal(n.n, 1, 'o toque duplo virou duas despesas');
}));

test('N-8: dois toques na MESMA instância (um handle só, como no cache de assinantes) gravam um lançamento, e o outro leva 409', () => comBanco(async (db) => {
  await contaCorrente(db);
  const r = await entrada.receber(db, { origemMsgId: '1:607', texto: 'farmacia 31,90', hoje: HOJE });
  assert.equal(r.situacao, 'pendente', 'o cenário exige uma pendência');

  // `http/tenants.mjs` guarda UM `Banco` por assinante. O segundo toque chega
  // com a transação do primeiro já aberta, no MESMO handle. Antes da N-8 ele
  // entrava nela como SAVEPOINT, e os dois falhavam (medido em 16/11/2026:
  // "current transaction is aborted" e "savepoint sp_3 does not exist").
  const primeiro = entrada.confirmar(db, r.entrada_id); // await-ok: fica em voo de propósito; é esperada mais abaixo
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  const resultados = await Promise.allSettled([primeiro, entrada.confirmar(db, r.entrada_id)]);

  const recusadas = resultados.filter((x) => x.status === 'rejected');
  assert.equal(resultados.filter((x) => x.status === 'fulfilled').length, 1, `esperava uma confirmação aceita: ${recusadas.map((x) => x.reason.message).join(' | ')}`);
  assert.equal(recusadas.length, 1);
  assert.equal(recusadas[0].reason.status, 409, recusadas[0].reason.message);

  const n = await db.um("select count(*)::int as n from transacoes where descricao ilike '%farmacia%'");
  assert.equal(n.n, 1);
}));
