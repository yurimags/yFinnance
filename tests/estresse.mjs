/**
 * estresse.mjs — a CAMPANHA de estresse. NÃO é um teste, e não declara nenhum.
 *
 * ## Por que ela existe separada da suíte
 *
 * `docs/qa-relatorio-estresse.md` mediu o app de 19/08/2026 — e mediu **SQLite**.
 * Os dez defeitos daquele relatório viraram suíte (`limites-texto`,
 * `teto-monetario`, `faixas-de-entrada`, `status-erro`, ADR-0058/0059), então a
 * parte RETROATIVA do estresse já roda em `npm test` e não se repete aqui.
 *
 * O que NÃO foi medido nenhuma vez é o app depois do porte para Postgres
 * (ADR-0060). E o porte trocou a natureza de todo limite que aquele relatório
 * conhecia:
 *
 *   · `SQLITE_BUSY` não existe mais. O que trava agora é o **pool**, e o pool
 *     de produção tem `max: 3` (`core/conexao.mjs`). Concorrência acima disso
 *     não falha — ela ENFILEIRA, e o custo aparece na cauda da latência, não
 *     no status;
 *   · o arquivo local virou **ida de rede a `sa-east-1`**. Um laço que rodava
 *     em milissegundos agora custa a latência inteira, vezes N (armadilha 59);
 *   · o isolamento deixou de ser "um arquivo por assinante" e virou
 *     `search_path` por schema. Concorrência entre assinantes é uma pergunta
 *     nova, e ela não tem resposta medida.
 *
 * ## ⛔ O ORÇAMENTO, e por que ele é a primeira coisa deste arquivo
 *
 * A instância de desenvolvimento é a do plano GRÁTIS, e o crédito de burst dela
 * é finito e se gasta (achado C-1; foi ele que reprovou a rodada tripla da Fase
 * S com 23 falhas). Uma campanha de estresse sem teto queima o crédito e
 * REPROVA a rodada seguinte — o estresse passa a ser a causa da falha que ele
 * deveria estar medindo.
 *
 * Por isso cada cenário declara o próprio custo em IDAS DE REDE, o total é
 * somado e impresso no fim, e nenhum cenário faz carga de ordem de 10^4. O
 * número que interessa aqui é a FORMA da curva sob concorrência, e ela aparece
 * com centenas de operações tão bem quanto com dezenas de milhares.
 *
 * ⚠️ Rode SEMPRE depois das rodadas de regressão, nunca antes e nunca junto
 * (portão 11: a suíte não roda com outra rodada em curso).
 *
 * ## ⛔ O POOL, e por que o comando de uso traz `YF_PG_POOL_MAX=3`
 *
 * `tests/setup.mjs` fixa `YF_PG_POOL_MAX=1`, e está certo para a SUÍTE: lá são
 * 4 processos em paralelo contra um `max_connections` de 60, e um pool por
 * processo é o que impede a suíte de estrangular a si mesma (ADR-0064).
 *
 * Aqui isso mediria a coisa errada. O número de produção é **3**
 * (`poolMax()` em `core/conexao.mjs`), e a pergunta inteira do E1 e do E2 é o
 * que acontece na FILA desse pool. Com `max: 1` a fila seria três vezes mais
 * funda do que a real, e todo número sairia pessimista por um fator que não
 * existe em produção.
 *
 * ⚠️ `setup.mjs` só fixa 1 quando a variável está AUSENTE — declarar 3 no
 * ambiente antes de chamar basta, e é por isso que ela vem no comando.
 *
 * ## Uso
 *
 *     YF_PG_POOL_MAX=3 node --import=./tests/setup.mjs tests/estresse.mjs
 *     YF_PG_POOL_MAX=3 node --import=./tests/setup.mjs tests/estresse.mjs E1 E5
 *
 * ⚠️ No PowerShell: `$env:YF_PG_POOL_MAX=3` antes, numa linha própria.
 *
 * ⛔ Ele derruba os schemas que cria, inclusive quando um cenário estoura
 * (portão 13). O `finally` de cada cenário não é opcional.
 */
import process from 'node:process';
import http from 'node:http';
import {
  servidorDeTeste, registroMigrado, prepararDeTeste, resolvedorDeTeste,
  fecharResolvedor, fecharBanco, bancoMigrado,
} from './ajuda.mjs';
import { transacao } from '../src/core/banco.mjs';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import * as assinantes from '../src/core/assinantes.mjs';

const { PLANOS } = assinantes;

/** O domínio do cenário E8. `.invalid` nunca resolve — RFC 2606. */
const DOMINIO_E8 = 'estresse-e8.invalid';

/** Idas de rede ao Postgres, somadas por cenário. Ver o cabeçalho. */
const orcamento = [];

/** Estatística de uma amostra de latências, em ms. */
function estatisticas(ms) {
  const s = [...ms].sort((a, b) => a - b);
  const em = (p) => s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  return {
    n: s.length,
    min: s[0],
    p50: em(50),
    p95: em(95),
    p99: em(99),
    max: s[s.length - 1],
    media: Math.round(s.reduce((a, b) => a + b, 0) / s.length),
  };
}

function linha(rotulo, e) {
  return `${rotulo.padEnd(34)} n=${String(e.n).padStart(4)}  min=${String(e.min).padStart(5)}  `
    + `p50=${String(e.p50).padStart(5)}  p95=${String(e.p95).padStart(5)}  `
    + `p99=${String(e.p99).padStart(5)}  max=${String(e.max).padStart(6)}  média=${String(e.media).padStart(5)} ms`;
}

/** Roda `fn` cronometrada, e devolve `[ms, valor]` — inclusive quando ela falha. */
async function cronometrar(fn) {
  const t0 = Date.now();
  try {
    const v = await fn();
    return [Date.now() - t0, v, null];
  } catch (e) {
    return [Date.now() - t0, null, e];
  }
}

/** Distribuição de status HTTP de uma leva, como `{201: 200, 500: 3}`. */
function contarStatus(respostas) {
  const c = {};
  for (const r of respostas) {
    const k = r?.erro ? `ERRO:${r.erro}` : String(r?.status ?? 'sem-status');
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
}

const cenarios = {};
function cenario(id, titulo, custo, fn) {
  cenarios[id] = { id, titulo, custo, fn };
}

/**
 * Cria a conta que os cenários de escrita precisam, e devolve o `conta_id`.
 *
 * ⛔ `servidorDeTeste` cria o TITULAR, e não uma conta — o banco de um assinante
 * novo nasce sem nenhuma. E a chave é `conta_id`, nunca `id`: as PKs deste
 * schema são nomeadas pela tabela (`conta_id`, `transacao_id`), e um `.id`
 * silenciosamente `undefined` vira `conta é obrigatória` quatro chamadas
 * adiante — que foi exatamente como esta campanha estourou na primeira execução.
 */
async function contaDeEstresse(s, nome = 'Conta de Estresse') {
  const r = await s.pedir('/api/contas', {
    metodo: 'POST',
    corpo: {
      nome, tipo: 'conta_corrente', instituicao: 'Banco Sintético',
      saldo_inicial_centavos: 0, data_saldo_inicial: '2026-01-01',
    },
  });
  if (r.status !== 201) throw new Error(`não consegui criar a conta: ${r.status} ${JSON.stringify(r.corpo)}`);
  const id = r.corpo.conta_id ?? r.corpo.conta?.conta_id;
  if (id === undefined) throw new Error(`a resposta não traz conta_id: ${JSON.stringify(r.corpo)}`);
  return id;
}

// ---------------------------------------------------------------------------

/**
 * E1 — escrita concorrente num assinante, contra o pool de PRODUÇÃO.
 *
 * O relatório de 19/08 mediu 200 escritas paralelas em SQLite: 200×201 e zero
 * `SQLITE_BUSY`. A pergunta equivalente em Postgres NÃO é sobre status — é
 * sobre a CAUDA: com `max: 3`, 120 requisições concorrentes disputam três
 * conexões, e as que perdem esperam. O que este cenário procura é o ponto em
 * que a espera deixa de ser linear.
 *
 * ⚠️ Ele não afirma um limite. Ele IMPRIME a curva, porque não existe medição
 * anterior contra a qual comparar — esta é a linha de base.
 */
cenario('E1', 'escrita concorrente num assinante (pool max 3)', 3 * 120 + 40, async () => {
  const s = await servidorDeTeste();
  try {
    const contaId = await contaDeEstresse(s);

    const achados = [];
    for (const concorrencia of [1, 10, 40, 120]) {
      const disparos = Array.from({ length: concorrencia }, (_, i) => cronometrar(() => s.pedir('/api/transacoes', {
        metodo: 'POST',
        corpo: {
          conta_id: contaId,
          data: '2026-03-15',
          descricao: `estresse concorrente ${concorrencia}/${i}`,
          valor_centavos: -1234,
          tipo: 'despesa',
        },
      })));
      const t0 = Date.now();
      const saidas = await Promise.all(disparos);
      const parede = Date.now() - t0;
      const status = contarStatus(saidas.map(([, v, e]) => (e ? { erro: e.code ?? e.message } : v)));
      achados.push({
        concorrencia,
        parede,
        status,
        latencia: estatisticas(saidas.map(([ms]) => ms)),
      });
      console.log(linha(`  ${String(concorrencia).padStart(3)} em paralelo`, achados.at(-1).latencia)
        + `   parede=${parede} ms   ${JSON.stringify(status)}`);
    }

    // A prova de que nada se perdeu: o banco tem exatamente o que foi aceito.
    const aceitos = achados.reduce((a, x) => a + (x.status['201'] ?? 0), 0);
    const lista = await s.pedir('/api/transacoes?limite=1');
    console.log(`  aceitos=${aceitos}  total no banco=${lista.corpo.total ?? '(sem total)'}`);
    return { achados, aceitos, totalNoBanco: lista.corpo.total ?? null };
  } finally {
    await s.fechar();
  }
});

/**
 * E2 — a fila do pool sob pressão sustentada, e o vazamento de conexão.
 *
 * O defeito que este cenário procura não é lentidão: é uma conexão que sai do
 * pool e não volta. Ele aparece como uma campanha que fica MAIS lenta a cada
 * onda até parar de responder — e é exatamente o sintoma que travou a suíte em
 * 21/08 (cabeçalho de `tests/setup.mjs`).
 *
 * Cinco ondas de 30, em sequência. Se a mediana da onda 5 for da ordem da onda
 * 1, o pool devolve. Se ela subir monotonicamente, não devolve.
 */
cenario('E2', 'ondas sucessivas — o pool devolve a conexão?', 5 * 30 + 40, async () => {
  const s = await servidorDeTeste();
  try {
    const contaId = await contaDeEstresse(s);
    const ondas = [];
    for (let onda = 1; onda <= 5; onda++) {
      const saidas = await Promise.all(Array.from({ length: 30 }, (_, i) => cronometrar(() => s.pedir('/api/transacoes', {
        metodo: 'POST',
        corpo: {
          conta_id: contaId, data: '2026-04-02', descricao: `onda ${onda}/${i}`,
          valor_centavos: -100, tipo: 'despesa',
        },
      }))));
      const e = estatisticas(saidas.map(([ms]) => ms));
      ondas.push(e);
      console.log(linha(`  onda ${onda}`, e) + `   ${JSON.stringify(contarStatus(saidas.map(([, v, err]) => (err ? { erro: err.code ?? err.message } : v))))}`);
    }
    const deriva = ondas.at(-1).p50 - ondas[0].p50;
    console.log(`  deriva de p50 da onda 1 -> 5: ${deriva >= 0 ? '+' : ''}${deriva} ms`);
    return { ondas, deriva };
  } finally {
    await s.fechar();
  }
});

/**
 * E3 — dois assinantes escrevendo ao mesmo tempo, e o `search_path`.
 *
 * A pergunta que o porte para Postgres criou e ninguém mediu: sob concorrência
 * REAL entre schemas, alguma linha atravessa? O achado C-7 mostrou que um
 * `await` faltando faz o Postgres mentir sobre o schema — se isso existir em
 * algum caminho de escrita, duas escritas simultâneas em schemas diferentes é o
 * jeito de fazer aparecer.
 *
 * ⛔ O critério aqui é BINÁRIO, e não uma curva: cada assinante tem de terminar
 * com exatamente as SUAS linhas, e nenhuma do vizinho.
 */
cenario('E3', 'dois assinantes escrevendo em paralelo (isolamento)', 2 * (60 + 40), async () => {
  const a = await servidorDeTeste();
  const b = await servidorDeTeste();
  try {
    const contaA = await contaDeEstresse(a, 'Conta de A');
    const contaB = await contaDeEstresse(b, 'Conta de B');
    const marca = (quem, i) => `MARCA-${quem}-${i}`;

    const disparos = [];
    for (let i = 0; i < 30; i++) {
      disparos.push(a.pedir('/api/transacoes', {
        metodo: 'POST',
        corpo: { conta_id: contaA, data: '2026-05-01', descricao: marca('A', i), valor_centavos: -11, tipo: 'despesa' },
      }));
      disparos.push(b.pedir('/api/transacoes', {
        metodo: 'POST',
        corpo: { conta_id: contaB, data: '2026-05-01', descricao: marca('B', i), valor_centavos: -22, tipo: 'despesa' },
      }));
    }
    const saidas = await Promise.all(disparos);
    console.log(`  status: ${JSON.stringify(contarStatus(saidas))}`);

    const listaA = (await a.pedir('/api/transacoes?limite=200')).corpo;
    const listaB = (await b.pedir('/api/transacoes?limite=200')).corpo;
    const descA = (listaA.linhas ?? []).map((t) => t.descricao);
    const descB = (listaB.linhas ?? []).map((t) => t.descricao);
    const vazouEmA = descA.filter((d) => d.startsWith('MARCA-B'));
    const vazouEmB = descB.filter((d) => d.startsWith('MARCA-A'));
    console.log(`  A tem ${descA.filter((d) => d.startsWith('MARCA-A')).length} suas, ${vazouEmA.length} do vizinho`);
    console.log(`  B tem ${descB.filter((d) => d.startsWith('MARCA-B')).length} suas, ${vazouEmB.length} do vizinho`);
    console.log(`  ISOLAMENTO: ${vazouEmA.length === 0 && vazouEmB.length === 0 ? 'INTACTO' : '*** VIOLADO ***'}`);
    return { vazouEmA, vazouEmB, schemaA: a.db.schema, schemaB: b.db.schema };
  } finally {
    await a.fechar();
    await b.fechar();
  }
});

/**
 * E4 — leitura sob volume: a paginação acontece no BANCO?
 *
 * `desempenho.test.mjs` já mede isto com 50.000 linhas e limites folgados. Aqui
 * o volume é MENOR de propósito (o orçamento manda), e a pergunta é outra: com
 * a página funda e a rasa custando o MESMO, o `OFFSET` está no SQL; se a funda
 * custar proporcionalmente mais, alguém trouxe tudo para a memória.
 *
 * A carga vai por `/api/transacoes/lote`? Não — ela vai por rota normal, em
 * levas de 25, porque o que se mede depois é a LEITURA e a escrita só precisa
 * chegar lá.
 */
cenario('E4', 'leitura sob volume — página rasa × página funda', 600 + 40, async () => {
  const s = await servidorDeTeste();
  try {
    const contaId = await contaDeEstresse(s);
    const N = 500;
    for (let base = 0; base < N; base += 25) {
      await Promise.all(Array.from({ length: 25 }, (_, i) => s.pedir('/api/transacoes', {
        metodo: 'POST',
        corpo: {
          conta_id: contaId,
          data: `2026-0${1 + ((base + i) % 9)}-15`,
          descricao: `volume ${base + i}`,
          valor_centavos: -(100 + base + i),
          tipo: 'despesa',
        },
      })));
    }
    console.log(`  carregadas ${N} linhas`);

    const medir = async (rotulo, caminho, vezes = 8) => {
      const ms = [];
      let ultimo = null;
      for (let i = 0; i < vezes; i++) {
        const [t, v] = await cronometrar(() => s.pedir(caminho));
        ms.push(t);
        ultimo = v;
      }
      const e = estatisticas(ms);
      console.log(linha(`  ${rotulo}`, e) + `   status=${ultimo?.status}`);
      return e;
    };

    const rasa = await medir('página 1 (limite 50)', '/api/transacoes?limite=50');
    const funda = await medir('última página (offset 450)', '/api/transacoes?limite=50&deslocamento=450');
    const totais = await medir('totais (agregação SQL)', '/api/transacoes/totais');
    const relatorio = await medir('relatório por categoria', '/api/relatorios/por_categoria');
    const fluxoCaixa = await medir('fluxo de caixa', '/api/fluxo');

    const razao = funda.p50 / Math.max(1, rasa.p50);
    console.log(`  razão funda/rasa: ${razao.toFixed(2)}× ${razao < 2 ? '(OFFSET no SQL)' : '(*** suspeito de fatiar em JS ***)'}`);
    return { rasa, funda, totais, relatorio, fluxo: fluxoCaixa, razao };
  } finally {
    await s.fechar();
  }
});

/**
 * E5 — a rota pública sem freio (melhoria 10 do relatório de 19/08).
 *
 * O freio de cinco tentativas de `auth.mjs` é POR CONTA. Uma enxurrada de login
 * com e-mails DIFERENTES nunca encosta nele — cada requisição é a primeira
 * tentativa de uma conta que não existe. E cada uma custa um hash de senha e
 * uma ida ao banco.
 *
 * ⛔ Este cenário não explora nada: ele MEDE o custo por requisição recusada,
 * que é o número que decide se a superfície é atacável. 60 requisições, e o
 * resultado esperado é 60 recusas — se alguma delas for 429, o freio por IP
 * existe e a melhoria 10 já foi feita.
 */
cenario('E5', 'enxurrada em rota pública — existe freio por IP?', 60 + 40, async () => {
  const s = await servidorDeTeste();
  try {
    const saidas = await Promise.all(Array.from({ length: 60 }, (_, i) => cronometrar(() => s.pedir('/api/auth/login', {
      metodo: 'POST',
      semAuth: true,
      corpo: { email: `inexistente-${i}@financas-teste.invalid`, senha: 'senha errada de proposito 123' },
    }))));
    const status = contarStatus(saidas.map(([, v, e]) => (e ? { erro: e.code ?? e.message } : v)));
    const e = estatisticas(saidas.map(([ms]) => ms));
    console.log(linha('  60 logins de contas distintas', e) + `   ${JSON.stringify(status)}`);
    const temFreio = Object.keys(status).includes('429');
    console.log(`  freio por IP: ${temFreio ? 'EXISTE (429 apareceu)' : 'NÃO EXISTE — 60/60 processadas'}`);
    return { status, latencia: e, temFreio };
  } finally {
    await s.fechar();
  }
});

/**
 * E6 — corpo acima do teto: 413 ou `ECONNRESET`?
 *
 * Bug 8 do relatório de 19/08, severidade baixa e **não** listado entre os
 * corrigidos pelos ADR-0058/0059. `lerCorpoCru` destrói o socket antes de
 * escrever a resposta, e o cliente vê queda de conexão em vez de um status.
 *
 * ⚠️ O corpo aqui é de 33 MB e vai por `corpoCru` para não passar por
 * `JSON.stringify` de 33 MB duas vezes. Custo de banco: zero — a requisição
 * morre antes de chegar lá.
 */
cenario('E6', 'corpo acima de 32 MB — 413 ou queda de conexão?', 40, async () => {
  const s = await servidorDeTeste();
  try {
    const gordo = Buffer.alloc(33 * 1024 * 1024, 0x78); // 'x'
    const [ms, v, erro] = await cronometrar(() => s.pedir('/api/transacoes', {
      metodo: 'POST', corpoCru: gordo, tipo: 'application/json',
    }));
    if (erro) {
      console.log(`  ${ms} ms — o cliente viu ERRO DE TRANSPORTE: ${erro.code ?? erro.message} (bug 8 de 19/08 SEGUE ABERTO)`);
      return { resultado: 'transporte', codigo: erro.code ?? erro.message, ms };
    }
    console.log(`  ${ms} ms — status ${v.status} ${v.status === 413 ? '(413: bug 8 CORRIGIDO)' : '(status inesperado)'}`);
    return { resultado: 'status', status: v.status, ms };
  } finally {
    await s.fechar();
  }
});

/**
 * E7 — o custo de uma requisição que NÃO toca o banco.
 *
 * A linha de base contra a qual todo número acima se lê. `/api/saude` é de
 * `PLATAFORMA` e não pergunta de quem é o banco (ver `rotas.mjs`), então o que
 * ela mede é o overhead de processo: parse, camadas de segurança, resposta.
 *
 * Se `/api/saude` custar dezenas de ms, o gargalo dos outros cenários não é o
 * Postgres — é o próprio servidor, e a leitura de tudo muda.
 */
cenario('E7', 'linha de base — rota que não toca o banco', 40, async () => {
  const s = await servidorDeTeste();
  try {
    const ms = [];
    for (let i = 0; i < 50; i++) {
      const [t] = await cronometrar(() => s.pedir('/api/saude', { semAuth: true }));
      ms.push(t);
    }
    const e = estatisticas(ms);
    console.log(linha('  GET /api/saude ×50', e));
    return e;
  } finally {
    await s.fechar();
  }
});


/**
 * E8 — a COTA DO PLANO sob concorrência: `count()` e depois `insert`.
 *
 * ⛔ Este é o cenário que motivou a campanha, e ele não mede desempenho.
 *
 * `rotas.mjs` confere o limite do plano assim, e nesta ordem:
 *
 *     const atual = await regraDeLimite.contar(ativo.db);   // SELECT count(*)
 *     if (atual >= teto) -> 402
 *     ...                                                   // e só DEPOIS a rota INSERE
 *
 * Entre o `count` e o `insert` não há trava, não há transação em volta dos dois
 * e não há `CHECK` no banco que segure o número. É a forma clássica do
 * time-of-check/time-of-use — e a janela dela, aqui, é uma ida de rede INTEIRA
 * até `sa-east-1`, porque as duas consultas são remotas. Em SQLite a janela era
 * de microssegundos e a corrida era teórica; em Postgres remoto ela tem dezenas
 * de milissegundos de largura, e cabe uma frota dentro.
 *
 * ## O que este cenário faz
 *
 * Leva o assinante a `teto - 1` contas por requisições SEQUENCIAIS (nenhuma
 * corrida aqui — é só chegar na borda), e então dispara N criações EM PARALELO.
 *
 *   · **cota íntegra** → 1 recebe 201 e as outras N-1 recebem 402;
 *   · **cota furada**  → mais de uma recebe 201, e o assinante termina com mais
 *     contas do que o plano vende.
 *
 * O número que o relatório precisa é `contas_no_fim - teto`: quantas o cliente
 * levou de graça numa única salva.
 *
 * ⚠️ O limite exercitado é `contas` (teto 10), e não `transacoes` (teto 20.000),
 * porque `LIMITES_POR_ROTA` só aplica UM — `POST /api/contas` — e porque 20.000
 * inserções estourariam o orçamento desta campanha vinte vezes.
 */
cenario('E8', 'cota do plano sob corrida (count-then-insert)', 10 + 12 + 60, async () => {
  const registro = await registroMigrado();
  const nascidos = new Set();
  let resolvedor = null;
  let servidor = null;
  let base = null;
  try {
    const assinante = await assinantes.criar(registro, { email: 'corrida@financas-teste.invalid' });
    nascidos.add(assinante.tenant);
    await assinantes.definirEstado(registro, assinante.tenant, 'ativa');

    resolvedor = resolvedorDeTeste({ dominio: DOMINIO_E8, registro });
    base = await prepararDeTeste();
    const criado = criarServidor(base, {
      modo: HOSPEDADO,
      hosts: [DOMINIO_E8],
      segredoProvisionamento: 'p'.repeat(32),
      registro,
      resolvedor,
    });
    servidor = criado.servidor;
    const porta = await escutar(servidor, 0);
    criado.ctx.porta = porta;

    const host = `${assinante.tenant}.${DOMINIO_E8}`;
    const pedir = ({ caminho, metodo = 'GET', corpo, access }) => new Promise((resolve, reject) => {
      const headers = { Host: host };
      if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${host}`;
      if (access) headers.Authorization = `Bearer ${access}`;
      let dados;
      if (corpo !== undefined) {
        dados = JSON.stringify(corpo);
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(dados);
      }
      const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { texto += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(texto); } catch { /* corpo não-JSON */ }
          resolve({ status: res.statusCode, json, corpo: texto });
        });
      });
      req.on('error', reject);
      if (dados !== undefined) req.write(dados);
      req.end();
    });

    const reg = await pedir({
      caminho: '/api/auth/registrar', metodo: 'POST',
      corpo: { email: assinante.email, senha: 'uma senha sintetica de teste 123', nome: 'Dono' },
    });
    if (reg.status !== 201) throw new Error(`não consegui criar o dono: ${reg.status} ${reg.corpo}`);
    const access = reg.json.access;

    const criarConta = (n) => pedir({
      caminho: '/api/contas', metodo: 'POST', access,
      corpo: {
        nome: `Conta ${n}`, tipo: 'conta_corrente', instituicao: 'Banco Sintético',
        saldo_inicial_centavos: 0, data_saldo_inicial: '2026-01-01',
      },
    });

    const teto = PLANOS.essencial.limites.contas;

    // A borda, sem corrida: `teto - 1` contas, uma de cada vez.
    for (let i = 0; i < teto - 1; i++) {
      const r = await criarConta(`seq-${i}`);
      if (r.status !== 201) throw new Error(`a criação sequencial ${i} falhou: ${r.status} ${r.corpo}`);
    }
    const antes = (await pedir({ caminho: '/api/contas', access })).json.contas.length;
    console.log(`  borda montada: ${antes} contas, teto do plano = ${teto} (falta 1)`);

    // A SALVA. 12 pedidos simultâneos para a única vaga que resta.
    const RAJADA = 12;
    const saidas = await Promise.all(Array.from({ length: RAJADA }, (_, i) => criarConta(`corrida-${i}`)));
    const status = contarStatus(saidas);
    const depois = (await pedir({ caminho: '/api/contas', access })).json.contas.length;

    const criadas = status['201'] ?? 0;
    const excedente = depois - teto;
    console.log(`  ${RAJADA} pedidos simultâneos para 1 vaga -> ${JSON.stringify(status)}`);
    console.log(`  contas no fim: ${depois}   teto: ${teto}   EXCEDENTE: ${excedente}`);
    console.log(`  COTA: ${excedente > 0
      ? `*** FURADA *** — o assinante levou ${excedente} conta(s) além do plano numa salva`
      : 'ÍNTEGRA — a corrida não passou'}`);

    return { teto, antes, depois, criadasNaSalva: criadas, excedente, status };
  } finally {
    if (servidor) await fecharTudo(servidor, base?.db);
    if (base?.db) await fecharBanco(base.db);
    await fecharResolvedor(resolvedor, nascidos);
    await fecharBanco(registro);
  }
});


/**
 * E9 — a CAUSA dos 500 do E1, E2, E3 e E8, isolada em `core/banco.mjs`.
 *
 * ⛔ Este cenário não usa HTTP, não usa domínio e não usa rota. Ele é a menor
 * reprodução possível do defeito, para que a correção tenha contra o que ser
 * medida.
 *
 * ## O mecanismo
 *
 * `Banco` guarda `#cliente` e `#profundidade` como estado de INSTÂNCIA, e o
 * resolvedor guarda UM `Banco` por assinante (`http/tenants.mjs`, o cache
 * `abertos`) — compartilhado por todas as requisições concorrentes daquele
 * assinante. Então, com A dentro de uma transação e B chegando no meio:
 *
 *   · A: `profundidade === 0` -> pega cliente do pool, `begin`, `set_config`,
 *     `entrar()` -> `profundidade = 1`;
 *   · B: lê `profundidade === 1`, conclui que está ANINHADA, e usa `i.cliente`
 *     — **o cliente de A**, no meio da transação de A;
 *   · daí em diante as duas emitem consultas no mesmo socket, e o `pg` avisa
 *     `Calling client.query() when the client is already executing a query`.
 *
 * ## Por que a suíte nunca viu
 *
 * Dentro de um arquivo de teste os casos rodam em SEQUÊNCIA, e `--test-concurrency`
 * paraleliza ARQUIVOS — cada um com o próprio processo, o próprio pool e o
 * próprio `Banco`. Duas requisições concorrentes contra o MESMO handle é uma
 * situação que a suíte inteira, com 899 casos verdes, nunca monta.
 *
 * ⚠️ E o relatório de 19/08 mediu o recíproco em SQLite — 200 escritas
 * paralelas, 200×201 — porque lá cada consulta era uma chamada síncrona a um
 * arquivo local, sem cliente emprestado e sem estado de transação no handle.
 * O defeito nasceu no porte, e nasceu invisível.
 *
 * ⛔ A JANELA IMPORTA: disparar A e B no mesmo tick NÃO reproduz. As duas leem
 * `profundidade === 0` antes de qualquer uma incrementar, e cada uma pega o
 * próprio cliente. É preciso B chegar com A JÁ DENTRO do `fn` — que é o caso
 * do HTTP real, e é o que o `setTimeout` abaixo monta.
 */
cenario('E9', 'a causa, isolada: duas transações no mesmo handle', 12, async () => {
  const banco = await bancoMigrado();
  try {
    const eventos = [];
    const marcar = (t) => eventos.push(t);

    const t = (quem) => transacao(banco, async (db) => {
      marcar(`${quem}: ENTROU`);
      await db.todos('select pg_sleep(0.4)');
      marcar(`${quem}: saiu do sleep`);
      return quem;
    });

    const pA = t('A');
    await new Promise((r) => { setTimeout(r, 150); });
    const pB = t('B');
    const [rA, rB] = await Promise.allSettled([pA, pB]);

    for (const e of eventos) console.log(`    ${e}`);
    const conta = (r, quem) => {
      const txt = r.status === 'fulfilled' ? `ok (${r.value})` : `REJEITADA -> ${r.reason?.message}`;
      console.log(`  ${quem}: ${txt}`);
      return r.status;
    };
    conta(rA, 'A (chegou primeiro)');
    conta(rB, 'B (chegou 150 ms depois)');

    const saudavel = rA.status === 'fulfilled' && rB.status === 'fulfilled';
    console.log(`  HANDLE COMPARTILHADO: ${saudavel
      ? 'as duas passaram — o defeito NÃO reproduziu nesta janela'
      : '*** QUEBRA CONFIRMADA — uma transação envenenou a outra ***'}`);

    // O handle sobrevive? Se não, o assinante inteiro para, e não só a requisição.
    let aindaServe = null;
    try {
      await banco.todos('select 1');
      aindaServe = true;
    } catch (e) {
      aindaServe = e.message;
    }
    console.log(`  o handle ainda responde depois: ${aindaServe === true ? 'sim' : `NÃO — ${aindaServe}`}`);

    return {
      a: rA.status,
      b: rB.status,
      motivoB: rB.status === 'rejected' ? rB.reason?.message : null,
      handleSobrevive: aindaServe === true,
    };
  } finally {
    await fecharBanco(banco);
  }
});

// ---------------------------------------------------------------------------

const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const aRodar = pedidos.length ? pedidos : Object.keys(cenarios);

const resultados = {};
const t0 = Date.now();
console.log(`\n=== CAMPANHA DE ESTRESSE — ${new Date().toISOString()} ===`);
console.log(`cenários: ${aRodar.join(', ')}`);
/**
 * ⛔ Impresso, e não assumido. Um relatório de estresse que não diz contra qual
 * pool ele mediu não é comparável com nada — nem com a rodada seguinte.
 */
const POOL = process.env.YF_PG_POOL_MAX ?? '(ausente -> 3, o default de produção)';
console.log(`YF_PG_POOL_MAX = ${POOL}${POOL === '1' ? '   *** ATENÇÃO: 1 é o valor da SUÍTE, não o de produção ***' : ''}\n`);

for (const id of aRodar) {
  const c = cenarios[id];
  if (!c) {
    console.log(`⚠ cenário desconhecido: ${id}`);
    continue;
  }
  orcamento.push([c.id, c.custo]);
  console.log(`--- ${c.id} — ${c.titulo}   (orçamento ~${c.custo} idas)`);
  const [ms, valor, erro] = await cronometrar(c.fn);
  if (erro) {
    console.log(`  *** ESTOUROU em ${ms} ms: ${erro.stack ?? erro.message}\n`);
    resultados[c.id] = { erro: erro.message };
  } else {
    console.log(`  (${(ms / 1000).toFixed(1)} s)\n`);
    resultados[c.id] = valor;
  }
}

const total = orcamento.reduce((a, [, n]) => a + n, 0);
console.log('=== FIM ===');
console.log(`parede total: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`orçamento gasto: ~${total} idas de rede (${orcamento.map(([id, n]) => `${id}:${n}`).join(' ')})`);
console.log(`\n--- JSON ---\n${JSON.stringify(resultados, null, 2)}`);
