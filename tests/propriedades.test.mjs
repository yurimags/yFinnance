/**
 * Propriedades — o domínio inteiro de entrada, e não cinco exemplos escolhidos.
 *
 * Nasceu no passo A.11 da auditoria das skills (`PROMPT-AUDITORIA-SKILLS.md`).
 * Um teste de exemplo afirma um ponto; uma propriedade afirma uma regra sobre
 * todas as entradas e deixa o gerador caçar o contraexemplo.
 *
 * ⛔ SEM BIBLIOTECA, por decisão do dono (D-1 da auditoria). fast-check seria
 * uma segunda dependência, e a regra é uma só: `pg`. O gerador abaixo é um
 * PRNG com SEMENTE FIXA, então toda rodada vê exatamente os mesmos casos e uma
 * falha se reproduz trocando nada. O preço é não ter encolhimento automático:
 * a mensagem de falha carrega o caso inteiro, e reduzi-lo é trabalho de quem lê.
 *
 * ⚠️ Só entra aqui propriedade que PASSA. Propriedade que achou contraexemplo
 * virou achado em `docs/auditoria/11-property-based-testing.md`, e o teste
 * vermelho dela nasce no A.14, junto com a correção.
 *
 * As puras não tocam o banco. A de importação toca, e roda poucos casos: cada
 * um custa dezenas de idas de rede até o Postgres de desenvolvimento.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as money from '../src/core/money.mjs';
import * as datas from '../src/core/datas.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import * as formato from '../src/web/formato.js';
import { interpretar } from '../src/dominio/interpretar.mjs';
import { valorOfx, dataOfx } from '../src/importadores/ofx.mjs';
import { lerData } from '../src/importadores/csv.mjs';
import { hashDedupe } from '../src/importadores/dedupe.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';

const SEMENTE = 20260930;

/** mulberry32: 32 bits de estado, período 2^32, e nenhuma dependência. */
function gerador(semente) {
  let a = semente;
  const proximo = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inteiro = (min, max) => min + Math.floor(proximo() * (max - min + 1));
  const um = (lista) => lista[inteiro(0, lista.length - 1)];
  return { proximo, inteiro, um };
}

/**
 * Centavos de UM lançamento, com as bordas pesando mais que o acaso sugeriria:
 * zero, um centavo, a virada de 999,99 para 1.000,00 e o teto do ADR-0058.
 * A magnitude é sorteada em ordem de grandeza — sorteio uniforme até 10^9
 * quase nunca produziria um valor abaixo de R$ 1.000,00.
 */
function centavos(g) {
  const k = g.proximo();
  if (k < 0.15) {
    return g.um([0, 1, -1, 99, 100, 99_999, 100_000, -100_000, money.TETO_CENTAVOS, -money.TETO_CENTAVOS]);
  }
  const magnitude = 10 ** g.inteiro(0, 9);
  const n = g.inteiro(-magnitude, magnitude);
  return Math.max(-money.TETO_CENTAVOS, Math.min(money.TETO_CENTAVOS, n));
}

function dataISO(g) {
  const ano = g.inteiro(datas.ANO_MINIMO, datas.ANO_MAXIMO);
  const mes = g.inteiro(1, 12);
  return datas.montar(ano, mes, g.inteiro(1, datas.ultimoDiaDoMes(ano, mes)));
}

/** Roda `n` casos e, na falha, diz qual caso quebrou — sem isso não há como reproduzir. */
function paraTodo(n, gerar, verificar) {
  const g = gerador(SEMENTE);
  for (let i = 0; i < n; i++) {
    const caso = gerar(g);
    try {
      verificar(caso);
    } catch (e) {
      e.message = `caso ${i} (semente ${SEMENTE}): ${JSON.stringify(caso)}\n${e.message}`;
      throw e;
    }
  }
}

const HOJE = '2026-09-30';

// ---------------------------------------------------------------------------
// 1. Dinheiro: nenhuma parcela e nenhum arredondamento cria ou destrói centavo
// ---------------------------------------------------------------------------

test('PROP ratear: a soma das parcelas é o total, para qualquer total e qualquer número de parcelas', () => {
  paraTodo(20_000, (g) => ({ total: centavos(g), n: g.inteiro(1, 120) }), ({ total, n }) => {
    const partes = money.ratear(total, n);
    assert.equal(partes.length, n);
    assert.equal(money.somar(...partes), total);
    // Nenhuma parcela difere de outra em mais de um centavo: o resíduo é
    // espalhado, não despejado numa parcela só.
    assert.ok(Math.max(...partes) - Math.min(...partes) <= 1);
    // O resíduo mora nas ÚLTIMAS (ADR-0004), então em módulo a sequência não
    // diminui.
    for (let i = 1; i < n; i++) assert.ok(Math.abs(partes[i]) >= Math.abs(partes[i - 1]));
  });
});

test('PROP ratear: a prévia do navegador dá os MESMOS centavos que o servidor grava', () => {
  paraTodo(20_000, (g) => ({ total: centavos(g), n: g.inteiro(1, 120) }), ({ total, n }) => {
    assert.deepEqual(formato.ratear(total, n), money.ratear(total, n));
  });
});

test('PROP paraCentavos(formatarBRL(c)) === c em toda a faixa do teto', () => {
  paraTodo(20_000, centavos, (c) => {
    assert.equal(money.paraCentavos(money.formatarBRL(c)), c);
    assert.equal(money.paraCentavos(money.semSimbolo(c)), Math.abs(c));
  });
});

test('PROP navegador: paraCentavos(paraCampo(c)) === c — editar um lançamento não muda o valor', () => {
  paraTodo(20_000, centavos, (c) => {
    assert.equal(formato.paraCentavos(formato.paraCampo(c)), c);
  });
});

test('PROP OFX: valorOfx do TRNAMT com ponto decimal devolve os centavos exatos', () => {
  paraTodo(20_000, centavos, (c) => {
    const sinal = c < 0 ? '-' : '';
    const abs = Math.abs(c);
    const trnamt = `${sinal}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
    assert.equal(valorOfx(trnamt), c);
  });
});

test('PROP assistente: interpretar(formatarBRL(x)) devolve x como saída', () => {
  paraTodo(20_000, (g) => Math.abs(centavos(g)) || 1, (c) => {
    const r = interpretar(`mercado ${money.formatarBRL(c)}`, { hoje: HOJE });
    assert.equal(r.valorCentavos, -c);
    assert.equal(r.sentido, 'saida');
  });
});

// ---------------------------------------------------------------------------
// 2. Datas
// ---------------------------------------------------------------------------

test('PROP datas: deBR(formatarBR(d)) === d, e o leitor de CSV lê a mesma data', () => {
  paraTodo(20_000, dataISO, (iso) => {
    assert.equal(datas.deBR(datas.formatarBR(iso)), iso);
    assert.equal(lerData(datas.formatarBR(iso)), iso);
  });
});

test('PROP datas: diffDias(d, somarDias(d, k)) === k', () => {
  paraTodo(20_000, (g) => ({ iso: dataISO(g), k: g.inteiro(-4000, 4000) }), ({ iso, k }) => {
    let mais;
    try {
      mais = datas.somarDias(iso, k);
    } catch (e) {
      // Sair da faixa 1900-2100 é recusa declarada (ADR-0059), não defeito.
      assert.ok(e instanceof datas.ErroDeData);
      return;
    }
    assert.equal(datas.diffDias(iso, mais), k);
  });
});

test('PROP OFX: dataOfx lê os oito primeiros dígitos e ignora hora e fuso', () => {
  paraTodo(20_000, dataISO, (iso) => {
    assert.equal(dataOfx(`${iso.replaceAll('-', '')}235959[-3:BRT]`), iso);
  });
});

test('PROP mês de referência: somar n e depois −n volta ao mesmo mês, e o navegador concorda', () => {
  paraTodo(20_000, (g) => ({ ref: dataISO(g).slice(0, 7), n: g.inteiro(-24, 24) }), ({ ref, n }) => {
    let ida;
    try {
      ida = datas.somarMesesNoMes(ref, n);
    } catch (e) {
      assert.ok(e instanceof datas.ErroDeData);
      return;
    }
    assert.equal(datas.somarMesesNoMes(ida, -n), ref);
    assert.equal(formato.somarMesesNoMes(ref, n), ida);
  });
});

// ---------------------------------------------------------------------------
// 3. Fechamento da fatura em meses de 28, 29, 30 e 31 dias
// ---------------------------------------------------------------------------

/**
 * Os anos cobrem os quatro tipos de fevereiro que o calendário gregoriano tem:
 * comum (2026), bissexto (2024), século não bissexto (1900, 2100) e século
 * bissexto (2000). Com os doze meses, isso dá todo mês de 28, 29, 30 e 31 dias.
 */
const ANOS_DE_BORDA = [1900, 2000, 2024, 2026, 2100];

// Oráculo independente: tabelas gregorianas explícitas, sem datas.* nem
// função de produção para descobrir duração, montar data ou avançar mês.
const DIAS_COMUNS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DIAS_BISSEXTOS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const CALENDARIOS = new Map([
  [1900, DIAS_COMUNS], [2000, DIAS_BISSEXTOS], [2024, DIAS_BISSEXTOS],
  [2026, DIAS_COMUNS], [2100, DIAS_COMUNS],
]);
function diasDoCalendario(ano, mes) {
  return Array.from({ length: CALENDARIOS.get(ano)[mes - 1] }, (_, i) =>
    `${ano}-${String(mes).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
}

function calendarioDeBorda() {
  const casos = [];
  for (const ano of ANOS_DE_BORDA) {
    for (let mes = 1; mes <= 12; mes++) {
      for (let dia = 1; dia <= 31; dia++) casos.push({ ano, mes, dia });
    }
  }
  return casos;
}

test('PROP fatura: o fechamento cai no próprio mês, no dia pedido ou no último dia quando o mês é curto', () => {
  for (const { ano, mes, dia } of calendarioDeBorda()) {
    const ref = `${ano}-${String(mes).padStart(2, '0')}`;
    const calendario = diasDoCalendario(ano, mes);
    const f = faturas.dataDeFechamento(ref, dia);
    assert.equal(f, calendario.slice(0, dia).at(-1), `${ref}, dia ${dia}`);
  }
});

test('PROP fatura: toda compra do mês cai na fatura do mês até o fechamento, e na seguinte depois dele', () => {
  for (const { ano, mes, dia: diaFechamento } of calendarioDeBorda()) {
    const ref = `${ano}-${String(mes).padStart(2, '0')}`;
    const calendario = diasDoCalendario(ano, mes);
    const dentro = calendario.slice(0, diaFechamento);
    const seguinte = mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, '0')}`;
    for (const compra of calendario) {
      // Depois do fechamento de dezembro de 2100 a fatura seria de 2101, fora
      // da faixa declarada (ADR-0059).
      if (ref === '2100-12' && !dentro.includes(compra)) continue;
      const esperado = dentro.includes(compra) ? ref : seguinte;
      assert.equal(faturas.faturaDaCompra(compra, diaFechamento), esperado,
        `compra em ${compra}, fechamento dia ${diaFechamento}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Importação: importar duas vezes é importar uma vez
// ---------------------------------------------------------------------------

test('PROP dedupe: caixa, acento e espaço não mudam a identidade de um lançamento', () => {
  const BASES = ['Padaria Pão Quente', 'UBER *TRIP', 'Mercado São João', 'Posto 24 Horas', 'iFood'];
  paraTodo(5_000, (g) => ({
    base: g.um(BASES), maiuscula: g.inteiro(0, 1) === 1, valor: centavos(g), data: dataISO(g), // await-ok: `g.um` é o sorteio síncrono do gerador, não o `um()` do banco
  }), ({ base, maiuscula, valor, data }) => {
    const variante = (maiuscula ? base.toUpperCase() : base.toLowerCase())
      .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ /g, '   ');
    const a = hashDedupe({ contaId: 1, data, valorCentavos: valor, descricaoOriginal: base });
    const b = hashDedupe({ contaId: 1, data, valorCentavos: valor, descricaoOriginal: variante });
    assert.equal(a, b);
    // E o valor, sim, muda a identidade: sem isto a propriedade acima passaria
    // com um hash constante.
    const c = hashDedupe({ contaId: 1, data, valorCentavos: valor + 1, descricaoOriginal: base });
    assert.notEqual(a, c);
  });
});

/**
 * Um extrato sintético. Nada vem de extrato real.
 *
 * ⚠️ SEM linha repetida dentro do mesmo arquivo, e de propósito: com ela a
 * PRIMEIRA importação já falha (409), porque `confirmar` filtra por hash e a
 * cópia marcada `duplicada` tem o mesmo hash da `nova`. É o achado A11-01 de
 * `docs/auditoria/11-property-based-testing.md`, com o caso mínimo lá. Quando
 * ele for corrigido (A.14), o `Set` abaixo sai e a repetição volta ao gerador.
 */
function extratoSintetico(g) {
  const linhas = new Set();
  const n = g.inteiro(1, 25);
  for (let i = 0; i < n; i++) {
    const d = datas.montar(2026, g.inteiro(1, 8), g.inteiro(1, 28));
    const valor = (Math.abs(centavos(g)) % 5_000_000 || 1) * (g.proximo() < 0.8 ? -1 : 1);
    linhas.add(`${datas.formatarBR(d)};LOJA SINTETICA ${g.inteiro(1, 40)};${valor < 0 ? '-' : ''}${money.semSimbolo(valor)}`);
  }
  return 'Data;Histórico;Valor (R$)\n' + [...linhas].join('\n') + '\n';
}

test('PROP importação: importar o mesmo extrato duas vezes deixa o banco como importar uma vez', async () => {
  const db = await bancoMigrado();
  try {
    const conta = await contaCorrente(db);
    const contaId = Number(conta.conta_id);
    const g = gerador(SEMENTE);
    const CASOS = 6;

    for (let i = 0; i < CASOS; i++) {
      const csv = extratoSintetico(g);
      const caso = `caso ${i} (semente ${SEMENTE}):\n${csv}`;
      const opcoes = { contaId, formato: 'csv_conta', temCabecalho: true };
      const antesDaPrimeira = Number((await db.um('select count(*) as n from transacoes where conta_id = $1', [contaId])).n);

      const arq1 = await importacao.guardarArquivo(db, { nome: `p${i}a.csv`, conteudo: Buffer.from(csv, 'utf8') });
      const p1 = await importacao.previsualizar(db, { arquivoId: arq1.arquivo_id, ...opcoes });
      // Tudo o que não é duplicada, como o "marcar todas" da tela: uma
      // `suspeita` recusada na primeira vez entraria legitimamente na segunda,
      // e a propriedade acusaria um defeito que não existe.
      const novas = p1.itens.filter((it) => it.situacao !== 'duplicada');
      assert.ok(novas.length > 0, `a primeira importação precisa exercer uma gravação; ${caso}`);
      await importacao.confirmar(db, {
        arquivo: p1.arquivo, formato: 'csv_conta', contaId, itens: p1.itens,
        hashesAceitos: novas.map((it) => it.hash_dedupe), hashArquivo: p1.hash_arquivo,
      });
      const depoisDaPrimeira = Number((await db.um('select count(*) as n from transacoes where conta_id = $1', [contaId])).n);
      assert.equal(depoisDaPrimeira - antesDaPrimeira, new Set(novas.map(it => it.hash_dedupe)).size,
        `a primeira importação não gravou os itens aceitos; ${caso}`);

      const arq2 = await importacao.guardarArquivo(db, { nome: `p${i}b.csv`, conteudo: Buffer.from(csv, 'utf8') });
      const p2 = await importacao.previsualizar(db, { arquivoId: arq2.arquivo_id, ...opcoes });
      assert.equal(p2.resumo.novas, 0, caso);
      assert.equal(p2.itens.length, p1.itens.length, caso);
      // Aceitar TUDO na segunda vez é o pior clique possível, e mesmo ele não
      // pode duplicar: `confirmar` só grava o que a prévia marcou como nova.
      const tudo = p2.itens.map((it) => it.hash_dedupe);
      await assert.rejects(
        importacao.confirmar(db, {
          arquivo: p2.arquivo, formato: 'csv_conta', contaId, itens: p2.itens,
          hashesAceitos: tudo, hashArquivo: p2.hash_arquivo,
        }),
        (e) => e.status === 409 || /nenhum lançamento/.test(e.message),
        caso,
      );
      const depoisDaSegunda = Number((await db.um('select count(*) as n from transacoes where conta_id = $1', [contaId])).n);
      assert.equal(depoisDaSegunda, depoisDaPrimeira, caso);
    }
  } finally {
    await fecharBanco(db);
  }
});
