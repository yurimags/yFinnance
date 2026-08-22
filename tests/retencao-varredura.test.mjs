/**
 * Portão da RETENÇÃO QUE EXECUTA (Fase E, §5.1 — ADR-0046).
 *
 * ⛔ O defeito que este arquivo existe para fechar não é uma regra errada: é uma
 * promessa **sem executor**. O ADR-0041 §5 diz que os dados são apagados depois
 * de 90 dias, `excluirAssinante` sabia fazê-lo desde a Fase B, e ninguém a
 * chamava — medido na abertura da Fase E:
 *
 *     grep -rn "excluirAssinante" src/ servidor*.mjs
 *     src/provisionar.mjs:133:export function excluirAssinante(...)
 *
 * Uma ocorrência, e é a própria definição. É a armadilha 4 do prompt ("handler
 * correto não é handler alcançado") sobre a operação mais destrutiva do app.
 *
 * ## ⚠️ SÃO TRÊS ASSINANTES, e é por isso que este arquivo prova algo
 *
 * Com só o vencido na fixture, *"apagou o certo"* e *"apagou todos"* são a MESMA
 * medição — as duas dão `apagados: 1` e as duas deixam o banco como se estivesse
 * certo. Por isso a fixture tem:
 *
 *   1. um CANCELADO com a retenção VENCIDA        → tem de sair;
 *   2. um CANCELADO ainda DENTRO dos 90 dias      → tem de FICAR;
 *   3. um ATIVO, que está pagando                 → tem de FICAR.
 *
 * E o que os casos afirmam é o BANCO, não o relatório: um relatório pode dizer
 * `apagados: 1` enquanto o `drop schema` levou o schema do vizinho.
 *
 * ## ⛔ A FROTA É INJETADA, e antes da Fase Q este arquivo era INCOERENTE
 *
 * `montar()` provisionava no registro **real** (a chamada antiga tinha um
 * diretório como primeiro argumento posicional, que a assinatura nova lê como
 * o objeto de opções — e o e-mail chegava `undefined`) e depois procurava os
 * assinantes num registro **temporário**. Nunca achava.
 *
 * Agora tudo — provisionamento, varredura e contagem — passa pelo MESMO
 * registro temporário, e ele vai por parâmetro. Sem isso, `varrerRetencao()`
 * varreria o registro global e `contarAssinantes()` compararia com todo schema
 * `tenant_%` do banco de desenvolvimento, que é compartilhado por todas as
 * suítes.
 *
 * ⚠️ E cada fixture DERRUBA o que criou. Os tenants são sorteados, com forma de
 * assinante real: `npm run banco:limpar-testes` não os alcança pela marca, e a
 * Fase P os encontrou acumulados no banco compartilhado.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { varrerRetencao, contarAssinantes } from '../src/manutencao.mjs';
import { provisionarAssinante, excluirAssinante } from '../src/provisionar.mjs';
import { criarSchema, dropSchema, schemaExiste } from '../src/core/esquemas.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { fecharBanco, registroMigrado, slugDeTeste } from './ajuda.mjs';

const SENHA = 'uma senha bem longa 123';
const VENCIDO_EM = '2020-01-01T00:00:00.000Z';

let fixtura; // a do `before`, usada pelos casos NÃO destrutivos

/**
 * Cada caso destrutivo monta a SUA fixture, com registro próprio.
 *
 * ⚠️ Não é preferência de estilo: metade dos casos APAGA assinante, que é a
 * variável sob teste. Um `before` único faria o segundo caso medir o que o
 * primeiro deixou — a armadilha 18 — e aqui o sintoma seria o pior possível: um
 * caso verde porque o schema que ele procurava já não existia.
 */
async function montar() {
  const registro = await registroMigrado();
  const mapa = {};
  for (const [chave, email] of [
    ['vencido', 'vencido@exemplo.com'],
    ['dentro', 'dentro@exemplo.com'],
    ['ativo', 'ativo@exemplo.com'],
  ]) {
    const r = await provisionarAssinante({ email, senha: SENHA, nome: 'Dono', registro });
    mapa[chave] = r.assinante.tenant;
  }

  await assinantes.definirEstado(registro, mapa.ativo, 'ativa');
  for (const t of [mapa.vencido, mapa.dentro]) await assinantes.definirEstado(registro, t, 'cancelada');

  // O vencido é envelhecido no registro, e não por relógio de teste: `agora`
  // entra por parâmetro em `varrerRetencao`, mas mover `agora` 91 dias à frente
  // moveria os DOIS cancelados junto e a fixture perderia o contraste.
  await registro.executar('update assinantes set retencao_ate = $1 where tenant = $2', [VENCIDO_EM, mapa.vencido]);

  return { registro, mapa, tenants: Object.values(mapa) };
}

/** Derruba tudo o que `montar` fez nascer. Tolerante: o caso pode ter apagado. */
async function desmontar({ registro, tenants }) {
  for (const t of tenants) {
    try { await dropSchema(t); } catch { /* já derrubado pelo caso */ }
  }
  await fecharBanco(registro);
}

/** A frota de UMA fixture, por parâmetro. Nenhuma chamada aqui descobre nada. */
const frotaDe = (f, extra = {}) => ({
  registro: f.registro, tenants: f.tenants, silencioso: true, ...extra,
});

before(async () => {
  fixtura = await montar();
});

after(async () => {
  if (fixtura) await desmontar(fixtura);
});

// ---------------------------------------------------------------------------
// 1. O modo SECO — o default, e ele não pode apagar nada
// ---------------------------------------------------------------------------

test('VARREDURA: o modo SECO é o DEFAULT e não apaga NADA, mas nomeia quem venceu', async () => {
  /**
   * ⛔ Sabotagem que este caso vê: trocar o default de `aplicar` para `true`, ou
   * deixar a chamada de exclusão fora do `if (aplicar)`. As duas deixariam a
   * função "funcionando" — e a primeira execução exploratória em produção
   * apagaria banco de cliente.
   */
  const r = await varrerRetencao(frotaDe(fixtura));

  assert.equal(r.seco, true, 'o default de `aplicar` deixou de ser seco');
  assert.equal(r.total, 3);
  assert.equal(r.vencidos, 1, 'a varredura não achou exatamente um vencido');
  assert.equal(r.apagados, 0, 'o modo SECO apagou de verdade');
  assert.equal(r.ok, true);
  assert.match(r.motivo ?? '', /--aplicar/, 'o seco não disse como aplicar de verdade');

  assert.deepEqual(r.assinantes.map((a) => a.tenant), [fixtura.mapa.vencido]);
  assert.equal(r.assinantes[0].apagado, false);

  for (const t of fixtura.tenants) {
    assert.ok(await schemaExiste(t), `o modo SECO apagou o schema de ${t}`);
  }
});

test('VARREDURA: o relatório não carrega e-mail nem nada de PII', async () => {
  // Ele é impresso em stdout de deploy e vai para agregador de log. O `tenant` é
  // sorteado justamente para poder aparecer lá — o e-mail não (regra 15).
  const texto = JSON.stringify(await varrerRetencao(frotaDe(fixtura)));
  for (const proibido of ['@exemplo.com', 'email', 'senha']) {
    assert.ok(!texto.includes(proibido), `o relatório da varredura carrega "${proibido}"`);
  }
});

// ---------------------------------------------------------------------------
// 2. As duas bordas que dão sentido ao número: quem FICA
// ---------------------------------------------------------------------------

test('VARREDURA: com --aplicar o VENCIDO sai, e o de DENTRO do prazo e o ATIVO ficam', async () => {
  const f = await montar();
  try {
    const r = await varrerRetencao(frotaDe(f, { aplicar: true }));

    assert.equal(r.seco, false);
    assert.equal(r.vencidos, 1);
    assert.equal(r.apagados, 1, JSON.stringify(r.assinantes, null, 2));
    assert.equal(r.falharam, 0);
    assert.equal(r.ok, true);

    // ⛔ O BANCO, e não o relatório. `apagados: 1` é compatível com ter levado o
    // schema errado embora.
    assert.equal(await schemaExiste(f.mapa.vencido), false, 'o vencido continua no banco');
    assert.ok(await schemaExiste(f.mapa.dentro), 'apagou um CANCELADO que ainda está nos 90 dias');
    assert.ok(await schemaExiste(f.mapa.ativo), 'apagou o banco de um assinante PAGANTE');

    // …e a linha do registro saiu junto. Schema sem linha é dado de cliente que
    // nenhuma listagem por assinante encontra (ver `esquemasOrfaos`).
    assert.equal(await assinantes.porTenant(f.registro, f.mapa.vencido), null);
    assert.ok(await assinantes.porTenant(f.registro, f.mapa.dentro));
    assert.ok(await assinantes.porTenant(f.registro, f.mapa.ativo));
  } finally {
    await desmontar(f);
  }
});

test('VARREDURA: rodar de novo depois de apagar não acha nada e continua verde', async () => {
  const f = await montar();
  try {
    await varrerRetencao(frotaDe(f, { aplicar: true }));
    /**
     * ⚠️ A segunda passada NÃO repassa `tenants`: o vencido já não existe, e a
     * lista teria de encolher junto. Passar o registro sozinho é o que se quer
     * medir — a frota é quem está no registro, e ele acabou de perder uma linha.
     */
    const r = await varrerRetencao({ registro: f.registro, silencioso: true, aplicar: true });

    assert.equal(r.total, 2, 'o registro não perdeu exatamente uma linha');
    assert.equal(r.vencidos, 0);
    assert.equal(r.apagados, 0);
    assert.equal(r.ok, true, 'zero vencidos se declarou falha — é o caso NORMAL');
    assert.equal(r.motivo, null);
  } finally {
    await desmontar(f);
  }
});

// ---------------------------------------------------------------------------
// 3. A SEGUNDA guarda, que existe porque a primeira é um `filter`
// ---------------------------------------------------------------------------

test('VARREDURA: `excluirAssinante` recusa sozinha quem não venceu — a varredura NÃO passa `forcar`', async () => {
  /**
   * ⛔ A armadilha 10 em forma pura: a redundância só é redundância enquanto a
   * guarda anterior estiver certa, e a anterior aqui é um `filter` a uma
   * refatoração de distância de mudar de sentido. Este caso prova que, se o
   * filtro da varredura passasse a incluir quem está dentro do prazo, a exclusão
   * ainda diria não.
   *
   * ⚠️ Ele afirma a AUSÊNCIA de `forcar` no caminho da varredura pelo efeito, e
   * não pelo texto do código: `forcar: true` faria esta chamada apagar em vez de
   * lançar, e é isso que se mede.
   *
   * ⛔ `assert.rejects`, e não `assert.throws`: `excluirAssinante` é `async`, e
   * uma função async **nunca lança** — ela devolve uma promessa rejeitada.
   * `assert.throws` sobre ela passa sempre, inclusive quando a guarda foi
   * removida. Era uma das 18 ocorrências da causa C-2 da Fase P.
   */
  const f = await montar();
  try {
    await assert.rejects(() => excluirAssinante(f.mapa.dentro, { registro: f.registro }), /reten/i);
    await assert.rejects(() => excluirAssinante(f.mapa.ativo, { registro: f.registro }), /reten/i);
    assert.ok(await schemaExiste(f.mapa.dentro));
    assert.ok(await schemaExiste(f.mapa.ativo));
  } finally {
    await desmontar(f);
  }
});

test('VARREDURA: `forcar` não aparece no corpo de `varrerRetencao` — portão ESTÁTICO', () => {
  /**
   * ⛔ ARMADILHA 26, medida aqui. Esta é a única sabotagem da Fase E que passou
   * por 9 casos verdes:
   *
   *     const r = excluirAssinante(a.tenant, { agora, registro: reg, forcar: true });
   *
   * Ela é diferente das duas formas já conhecidas, e o discriminante das duas não
   * a classifica:
   *
   *   · armadilha 13 pergunta *"isto é defeito?"* — e a resposta HOJE é **não**:
   *     com o filtro intacto, `excluirAssinante` só recebe quem já venceu, e para
   *     esses `forcar` não muda comportamento nenhum. Zero casos mudam;
   *   · armadilha 22 pergunta *"o que isto passa a permitir?"* — e a resposta
   *     também é **nada**. Nenhum dado novo fica alcançável.
   *
   * A pergunta que a pega é uma terceira: ***o que isto impede a suíte de
   * pegar?*** Medido, com o filtro trocado por `const vencidos = todos`:
   *
   *     sem `forcar`  → ℹ pass 5 · ℹ fail 4   (a segunda guarda barrou, e o
   *                                            relatório acusou `falharam: 2`)
   *     com `forcar`  → apagaria os três, e o único caso que sobreviveria a isso
   *                     é este portão estático
   *
   * Ou seja: `forcar: true` é inofensivo sozinho e **desarma o detector** do
   * defeito grave. Um portão de comportamento não consegue ver isso, porque não
   * há comportamento a ver — só a composição de duas mudanças, e o teste mede uma
   * de cada vez.
   *
   * ## ⚠️ O QUE ESTE PORTÃO NÃO PEGA
   *
   * Ele lê TEXTO. `const opcoes = { agora, forcar: true }` numa linha e
   * `excluirAssinante(a.tenant, opcoes)` noutra passa por ele sem ruído se as
   * duas caírem fora da janela recortada — e um objeto montado em outra função
   * passa sempre. É a armadilha 25: portão parcial que se declara completo
   * mente, então este diz onde é cego.
   */
  const fonte = fs.readFileSync(new URL('../src/manutencao.mjs', import.meta.url), 'utf8');

  const inicio = fonte.indexOf('export async function varrerRetencao');
  assert.ok(inicio > 0, '`varrerRetencao` não está mais neste arquivo; se foi movida, mova este portão junto');
  const fim = fonte.indexOf('export async function contarAssinantes');
  assert.ok(fim > inicio, 'o corpo de `varrerRetencao` não foi delimitado — o portão mediria o arquivo inteiro');

  const corpo = fonte.slice(inicio, fim);
  // O denominador é conferido: um recorte que falhasse mediria zero ocorrências
  // num trecho vazio e pareceria aprovar.
  assert.ok(corpo.includes('excluirAssinante('), 'o recorte não contém a chamada que ele existe para auditar');
  assert.ok(!/\bforcar\b/.test(corpo), 'o caminho da varredura passou a usar `forcar` — a segunda guarda foi desarmada');
});

// ---------------------------------------------------------------------------
// 4. Registro vazio — e por que ele significa outra coisa aqui
// ---------------------------------------------------------------------------

test('VARREDURA: registro VAZIO falha fechado, como na frota', async () => {
  /**
   * ⚠️ Duas ausências diferentes, e confundi-las é o defeito:
   *
   *   · nenhum assinante NO REGISTRO  → suspeito de `DATABASE_URL` errada;
   *   · nenhum assinante VENCIDO      → caso NORMAL, e o caso acima o cobre.
   *
   * Tratar o segundo como erro treinaria quem opera a ignorar a saída, que é o
   * jeito mais rápido de perder um portão.
   *
   * ⛔ O registro vazio é INJETADO, e é a única forma honesta de medir isto
   * agora: enquanto a função abria o registro global, este caso dependia de o
   * banco de desenvolvimento não ter assinante nenhum — o que deixa de ser
   * verdade no dia em que houver o primeiro cliente.
   */
  const vazio = await registroMigrado();
  try {
    const r = await varrerRetencao({ registro: vazio, aplicar: true, silencioso: true });
    assert.equal(r.total, 0);
    assert.equal(r.vazio, true);
    assert.equal(r.ok, false, 'registro vazio se declarou sucesso');
    assert.match(r.motivo ?? '', /DATABASE_URL/);
  } finally {
    await fecharBanco(vazio);
  }
});

// ---------------------------------------------------------------------------
// 5. A contagem (§5.3) — sobre a MESMA fixture, porque é a mesma pergunta
// ---------------------------------------------------------------------------

test('CONTAGEM: os números saem do registro, e o estado com zero aparece como 0', async () => {
  const r = await contarAssinantes(frotaDe(fixtura));

  assert.equal(r.total, 3);
  // A amostra vem de `ESTADOS`, não das linhas: um estado sem ninguém tem de
  // aparecer como 0 em vez de desaparecer da saída (armadilha 1).
  assert.deepEqual(Object.keys(r.porEstado).sort(), [...assinantes.ESTADOS].sort());
  assert.equal(r.porEstado.ativa, 1);
  assert.equal(r.porEstado.cancelada, 2);
  assert.equal(r.porEstado.inadimplente, 0, 'um estado sem assinantes desapareceu da contagem');

  assert.equal(r.comAcesso, 1, 'só o ativo tem acesso; cancelado retém dado e não tem permissão de uso');
  assert.equal(r.emGraca, 0);
  assert.equal(r.emRetencao, 1, 'só o cancelado DENTRO do prazo está em retenção');
  assert.equal(r.retencaoVencida, 1);

  // Os três nasceram pelo provisionamento, então há schema para todos e nenhum
  // órfão. ⚠️ Os nomes MUDARAM com o Postgres — `diretoriosOrfaos` virou
  // `esquemasOrfaos` e `semDiretorio` virou `semEsquema`, porque a coisa que
  // eles descrevem deixou de ser diretório.
  assert.deepEqual(r.esquemasOrfaos, [], 'há dado de cliente sem linha no registro');
  assert.deepEqual(r.semEsquema, []);
});

test('CONTAGEM: o número de `retencaoVencida` é o MESMO que a varredura apagaria', async () => {
  /**
   * ⛔ Duas contas escritas à mão para o mesmo conjunto: a segunda envelhece
   * calada (armadilha 24). Este caso amarra as duas ao mesmo predicado — se
   * `contarAssinantes` e `varrerRetencao` divergirem, o painel diria "3 para
   * apagar" e o comando apagaria 2, e ninguém saberia qual dos dois mente.
   */
  const contagem = await contarAssinantes(frotaDe(fixtura));
  const varredura = await varrerRetencao(frotaDe(fixtura));
  assert.equal(contagem.retencaoVencida, varredura.vencidos);
});

test('CONTAGEM: um SCHEMA órfão é acusado — é o único dado que nenhuma listagem acha', async () => {
  const f = await montar();
  const orfao = slugDeTeste();
  try {
    // O resíduo possível de uma exclusão interrompida entre o `drop schema` e o
    // `delete`. Aqui é fabricado ao contrário (schema sem linha), que é o mesmo
    // estado final.
    await criarSchema(orfao);

    const r = await contarAssinantes({
      registro: f.registro, tenants: [...f.tenants, orfao],
    });
    assert.deepEqual(r.esquemasOrfaos, [orfao], 'o órfão passou invisível');
    assert.equal(r.total, 3, 'o órfão foi contado como assinante — ele não está no registro');
  } finally {
    try { await dropSchema(orfao); } catch { /* já derrubado */ }
    await desmontar(f);
  }
});

/**
 * ⛔ O RELATO ANTECIPADO (Fase G, §5.3 — ADR-0049 §4).
 *
 * ## A premissa da §5.3, e por que ela estava errada
 *
 * O `PROMPT-SAAS-FASE-G.md §4.2` item 4 afirmava que `varrerRetencao` e
 * `migrarTenants` *"seguem relatando só no fim"*, e a §5.3 pedia decidir onde o
 * relato incremental cai. Medindo antes de escrever:
 *
 *     grep -n "log\[" src/manutencao.mjs
 *
 * As DUAS já relatam linha a linha, dentro do laço, desde que existem — e no
 * destino que a §5.3 chutava ("stdout linha a linha, e o host que redirecione").
 * A decisão que três fases não tomaram já estava tomada no código. Um `grep` por
 * `log.info` não a via, porque a chamada é por acesso COMPUTADO — é a armadilha
 * 36.
 *
 * ## O que faltava de verdade
 *
 * A linha do assinante é escrita DEPOIS de `excluirAssinante` retornar. Entre o
 * apagar e o escrever há uma janela em que uma interrupção deixa o assinante
 * apagado e nenhum registro disso. E o ADR-0048 §3 decidiu que o app não guarda
 * registro de auditoria da exclusão — a saída do comando é tudo o que existe.
 *
 * ## ⚠️ O que estes casos NÃO pegam (armadilha 25)
 *
 *   - **a interrupção de verdade.** Matar o processo no meio e conferir o banco
 *     exigiria subprocesso e sinal, e no Windows `SIGKILL` não tem equivalente
 *     fiel. O que se afirma aqui é a ORDEM (o relato precede o ato) e o CANAL —
 *     que são as duas propriedades das quais a garantia depende;
 *   - **`migrarTenants`**, que não recebeu o par disto de propósito: ela é
 *     transacional e tira backup pré-migração.
 */
test('RELATO: a linha "APAGANDO" precede a exclusão no CÓDIGO, e não obedece `silencioso`', () => {
  const fonte = fs.readFileSync(new URL('../src/manutencao.mjs', import.meta.url), 'utf8');
  const corpo = fonte.slice(fonte.indexOf('export async function varrerRetencao'));

  const iAviso = corpo.indexOf("log.aviso('retencao', `APAGANDO");
  const iExcluir = corpo.indexOf('excluirAssinante(a.tenant');
  assert.ok(iAviso > 0, 'sumiu o relato antecipado da exclusão');
  assert.ok(iExcluir > 0, 'sumiu a chamada de exclusão — este portão parou de medir o que diz medir');
  assert.ok(iAviso < iExcluir, 'o relato passou a vir DEPOIS do ato: uma interrupção apaga sem registro');

  /**
   * E ele não pode estar dentro de um `if (!silencioso)`. `--json` passa
   * `silencioso: true`, e é a invocação em que o relato importa mais.
   *
   * ⚠️ O recorte tem de ser SEM COMENTÁRIO, e a primeira versão deste caso não
   * era: ela reprovou contra o código correto, porque o bloco de comentário que
   * explica *por que* o relato não pode obedecer `silencioso` contém a palavra
   * `silencioso` três vezes. É a armadilha 27 pela terceira vez — documentar uma
   * ausência cria o termo que polui a varredura que a prova —, e desta vez ela
   * disparou dentro do mesmo commit que escreveu a prosa. Releia ONDE o `grep`
   * casou, nunca só quantas vezes.
   */
  const semComentario = corpo
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const iAplicar = semComentario.indexOf('if (aplicar) {');
  const iAvisoLimpo = semComentario.indexOf("log.aviso('retencao', `APAGANDO");
  assert.ok(iAplicar > 0 && iAvisoLimpo > iAplicar, 'o recorte sem comentário não achou o trecho');
  const trecho = semComentario.slice(iAplicar, iAvisoLimpo);
  assert.ok(!/silencioso/.test(trecho), 'o relato antecipado ficou silenciável');
});

test('RELATO: a linha antecipada vai para o STDERR, para não quebrar o `--json`', () => {
  const fonte = fs.readFileSync(new URL('../src/manutencao.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /log\.aviso\('retencao', `APAGANDO/, 'o relato antecipado saiu de `log.aviso`');

  // `log.aviso` é stderr e `log.info` é stdout — afirmado aqui porque é disso
  // que a propriedade depende, e `core/log.mjs` pode mudar sem esta suíte saber.
  const logSrc = fs.readFileSync(new URL('../src/core/log.mjs', import.meta.url), 'utf8');
  const aviso = logSrc.slice(logSrc.indexOf('export function aviso'), logSrc.indexOf('export function erro'));
  assert.match(aviso, /process\.stderr/, '`log.aviso` deixou de escrever no stderr');
});
