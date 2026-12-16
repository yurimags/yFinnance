/**
 * entrypoint-hospedado.test.mjs — o PROCESSO de verdade sobe, ou não sobe.
 *
 * ## Por que este arquivo existe, e por que ele é o mais importante da correção
 *
 * A suíte tinha 745 casos verdes enquanto o modo hospedado multi-assinante — o
 * modo do PRODUTO — não subia de jeito nenhum. Com `YF_DOMINIO_ASSINANTES`
 * declarada, `verificarSaude()` batia em `/api/saude` com `Host:
 * 127.0.0.1:<porta>`, o resolvedor de subdomínio não achava assinante e
 * respondia 400; o entrypoint gastava as 40 tentativas e morria com `exit 6`.
 *
 * Nenhum dos 745 casos podia pegar isso, e a razão não é descuido: eles montam
 * o servidor por `criarServidor()` e injetam o contexto à mão. Nunca existiu um
 * caso que rodasse `servidor-hospedado.mjs`. Quer dizer — o app era medido, e o
 * PRODUTO não. `tests/deploy.test.mjs` chega perto e para na porta: ele lê o
 * `Dockerfile` como TEXTO, e texto de Dockerfile não sobe processo nenhum.
 *
 * É a armadilha 4 na maior escala que este repo já registrou: a montagem certa,
 * e ninguém a alcançando pelo caminho de produção.
 *
 * ## O que este arquivo mede, e o que ele NÃO mede
 *
 * MEDE: `node servidor-hospedado.mjs`, como processo filho, com o ambiente que
 * um Fly/Railway/Render injeta, fica **de pé** e **responde ao healthcheck** —
 * em vez de sair com código != 0. Nas duas configurações que existem: com
 * multi-assinante ligado e com ele desligado.
 *
 * NÃO MEDE: TLS, `Origin` de navegador, Stripe de verdade. O processo sobe com
 * chave-stub, e é honesto dizer que a cobrança não é exercitada aqui —
 * `webhook.test.mjs` e `stripe.test.mjs` fazem isso pela pilha HTTP.
 *
 * ⚠️ O caso decisivo é o PRIMEIRO. Ele reprova com `exit 6` se `/api/saude`
 * sair de `PLATAFORMA` (ADR-0058 §1), e é isso que o torna um portão em vez de
 * uma cerimônia.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEGREDO_MINIMO, configHospedado } from '../src/core/modo.mjs';
import { dropSchema } from '../src/core/esquemas.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRYPOINT = path.join(RAIZ, 'servidor-hospedado.mjs');
const DOMINIO = 'yf.exemplo.test';

/**
 * ⛔ O slug do assinante único, e por que ele carrega a marca `teste-`.
 *
 * `YF_ASSINANTE` passou a ser OBRIGATÓRIA no modo de um assinante (achado E-2
 * da Fase S): sem ela o entrypoint recusa subir, porque não sabe de qual schema
 * servir. Este arquivo sobe o processo DE VERDADE, então o schema nasce de
 * verdade — e `criarSeFaltar` o cria na subida.
 *
 * A marca `teste-` não é cosmética: é por ela que `npm run banco:limpar-testes`
 * reconhece o que pode derrubar. Um slug de assinante real é `t` + 32 hex e
 * **não tem hífen** — ver o cabeçalho de `limpar-schemas-de-teste.mjs`. Sem a
 * marca, este schema ficaria para trás em toda rodada, e a limpeza não teria
 * como distinguí-lo de um cliente.
 */
const assinantesNascidos = new Set();
const slugDeTeste = () => {
  const slug = `teste-entry-${crypto.randomBytes(6).toString('hex')}`;
  assinantesNascidos.add(slug);
  return slug;
};

const temporarios = [];
const processos = [];

after(async () => {
  /**
   * ⛔ ESPERAR O PROCESSO MORRER, e não um número mágico de milissegundos.
   *
   * Aqui havia `kill('SIGKILL')` seguido de `setTimeout(400)`. O `kill` só
   * ENTREGA o sinal — ele não espera nada —, e no Windows os descritores que o
   * SQLite mantém abertos só são soltos quando o processo de fato sai. Com a
   * máquina ociosa, 400 ms sobravam; com a suíte inteira concorrendo, às vezes
   * não, e o `rmSync` batia num diretório ainda travado:
   *
   *   Error: EPERM, Permission denied: '…\financas-entry-XXXXXX'
   *
   * Medido em 3 de 8 rodadas completas sob carga (M-BL-04).
   *
   * A espera agora é pelo evento `exit`, que é o fato que interessa, e por isso
   * não tem número para calibrar: ela dura o que precisar durar. O teto de 5 s
   * existe só para que um filho travado reprove a suíte em vez de pendurá-la.
   */
  await Promise.all(processos.map((p) => new Promise((resolve) => {
    if (p.exitCode !== null || p.signalCode !== null) return resolve();
    const pronto = setTimeout(resolve, 5000);
    pronto.unref?.();
    p.once('exit', () => { clearTimeout(pronto); resolve(); });
    try { p.kill('SIGKILL'); } catch { clearTimeout(pronto); resolve(); }
  })));

  /**
   * ⚠️ E, mesmo com o processo morto, o antivírus e o indexador do Windows
   * abrem o arquivo por conta própria por alguns milissegundos depois do
   * fechamento. `maxRetries`/`retryDelay` existem no Node exatamente para isso
   * — é a segunda cinta, não a primeira: sem a espera acima ela mascararia a
   * corrida de verdade em vez de removê-la.
   */
  for (const d of temporarios) {
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }

  // ⛔ O schema do assinante único nasce numa SUBIDA de verdade, então ele fica
  // no banco depois que o processo morre. Limpar aqui é a regra 13 do prompt
  // aplicada ao que esta suíte cria — e não deixar para a limpeza global é o
  // que impede a instância de dev de engordar a cada rodada (achado C-1).
  for (const slug of assinantesNascidos) {
    try { await dropSchema(slug); } catch { /* nunca nasceu, ou já caiu */ }
  }
});

/** Uma porta livre de verdade: pede 0 ao SO, lê qual saiu, e devolve. */
function portaLivre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/**
 * Sobe o entrypoint DE VERDADE e devolve o desfecho.
 *
 * ⚠️ `env` é montado do zero (e não a partir de `process.env`) para que o
 * resultado não dependa do `.env` nem das variáveis de quem roda a suíte. O
 * `PATH` e o `SystemRoot` passam porque o Windows precisa deles para executar
 * o `node`.
 */
async function subir({ multiassinante }) {
  const dirDados = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-entry-'));
  temporarios.push(dirDados);
  const porta = await portaLivre();

  const env = {
    PATH: process.env.PATH,
    Path: process.env.Path,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    DATABASE_URL: process.env.DATABASE_URL,
    YF_PG_CA: process.env.YF_PG_CA,
    YF_CHAVES_DADOS: process.env.YF_CHAVES_DADOS,
    YF_VERSAO_CHAVE_DADOS: process.env.YF_VERSAO_CHAVE_DADOS,
    YF_CHAVE_INDICES: process.env.YF_CHAVE_INDICES,
    YF_MODO: 'hospedado',
    YF_HOSTS: DOMINIO,
    YF_DIR_DADOS: dirDados,
    YF_SEGREDO_PROVISIONAMENTO: 'p'.repeat(SEGREDO_MINIMO),
    PORT: String(porta),
    STRIPE_WEBHOOK_SECRET: 'whsec_stub_que_nunca_e_uma_chave_real',
    STRIPE_SECRET_KEY: 'sk_test_stub_que_nunca_e_uma_chave_real',
    STRIPE_PRICE_ID: 'price_stub',
  };
  // ⛔ Exatamente UM dos dois modos, e `configHospedado` recusa subir sem
  // escolha. Declarar os dois é erro de configuração, e tem caso próprio em
  // `tests/local.test.mjs`.
  if (multiassinante) env.YF_DOMINIO_ASSINANTES = DOMINIO;
  else env.YF_ASSINANTE = slugDeTeste();

  const filho = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ENTRYPOINT], {
    cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  processos.push(filho);

  let saida = '';
  filho.stdout.setEncoding('utf8');
  filho.stderr.setEncoding('utf8');
  filho.stdout.on('data', (c) => { saida += c; });
  filho.stderr.on('data', (c) => { saida += c; });

  const morreu = new Promise((resolve) => filho.once('exit', (codigo) => resolve({ codigo })));
  // Ou o processo morre, ou o healthcheck DO TESTE (independente do interno)
  // passa a responder. O que vier primeiro decide o caso.
  const desfecho = await Promise.race([morreu, esperarDePe(porta, filho)]);

  /**
   * Espera uma linha aparecer no log do processo.
   *
   * ⚠️ Existe porque a primeira versão deste arquivo tinha uma CORRIDA: o
   * healthcheck do teste chega ao servidor no mesmo milissegundo que o interno,
   * e `healthcheck ok` ainda não tinha sido escrito quando a asserção rodou. O
   * caso reprovava por temporização e apontava para o produto — armadilha 19.
   */
  const esperarLinha = async (regex, ms = 5000) => {
    const limite = Date.now() + ms;
    while (!regex.test(saida) && filho.exitCode === null && Date.now() < limite) {
      await new Promise((r) => setTimeout(r, 25));
    }
    return regex.test(saida);
  };

  return { ...desfecho, porta, filho, dirDados, esperarLinha, saida: () => saida };
}

/** Bate em `/api/saude` pelo loopback até responder 200 — ou desistir. */
function esperarDePe(porta, filho, { tentativas = 100, intervaloMs = 100 } = {}) {
  return new Promise((resolve) => {
    let restantes = tentativas;
    const repetir = () => {
      restantes -= 1;
      if (restantes <= 0) return resolve({ saude: null });
      setTimeout(tentar, intervaloMs).unref();
    };
    const tentar = () => {
      if (filho.exitCode !== null) return; // a promessa `morreu` resolve a corrida
      const req = http.request(
        { host: '127.0.0.1', port: porta, path: '/api/saude', method: 'GET', headers: { Host: `127.0.0.1:${porta}` } },
        (res) => {
          let corpo = '';
          res.setEncoding('utf8');
          res.on('data', (c) => { corpo += c; });
          res.on('end', () => {
            if (res.statusCode === 200) return resolve({ saude: { status: 200, corpo } });
            repetir();
          });
        },
      );
      req.on('error', repetir);
      req.end();
    };
    tentar();
  });
}

function pedir(porta, caminho, host) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: porta, path: caminho, method: 'GET', headers: { Host: host } },
      (res) => {
        let corpo = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { corpo += c; });
        res.on('end', () => resolve({ status: res.statusCode, corpo }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// 1. ⛔ O CASO DECISIVO
// ---------------------------------------------------------------------------

test('SUBIDA: com YF_DOMINIO_ASSINANTES, o entrypoint REAL fica de pé e responde ao healthcheck', async () => {
  const r = await subir({ multiassinante: true });

  assert.equal(
    r.codigo, undefined,
    `o processo MORREU com código ${r.codigo} em vez de ficar de pé.\n`
    + 'exit 6 é o healthcheck interno: /api/saude saiu de PLATAFORMA (ADR-0058 §1).\n'
    + `--- saída do processo ---\n${r.saida()}`,
  );
  assert.ok(r.saude, `o processo não morreu, mas nunca respondeu 200 em /api/saude.\n--- saída ---\n${r.saida()}`);
  assert.equal(JSON.parse(r.saude.corpo).ok, true);

  // O recíproco da fixture: o processo tem de ter LIGADO o multi-assinante, ou
  // este caso estaria medindo o modo de um assinante só com outro nome
  // (armadilha 19 — a fixture escolhendo o que é medido).
  assert.ok(await r.esperarLinha(/MULTI-ASSINANTE ligado/), `o processo subiu sem multi-assinante:\n${r.saida()}`);
  assert.ok(await r.esperarLinha(/healthcheck ok/), `o healthcheck INTERNO do entrypoint não passou:\n${r.saida()}`);

  // E o domínio raiz continua recusando quem pede dado de assinante: entrar em
  // `PLATAFORMA` valeu para `/api/saude` e para mais nada.
  const raiz = await pedir(r.porta, '/api/auth/estado', `127.0.0.1:${r.porta}`);
  assert.equal(raiz.status, 400, `o domínio raiz passou a servir dado de assinante: ${raiz.corpo}`);

  r.filho.kill('SIGTERM');
});

// ---------------------------------------------------------------------------
// 2. O recíproco: o outro modo não regrediu
// ---------------------------------------------------------------------------

test('SUBIDA: sem YF_DOMINIO_ASSINANTES, o entrypoint REAL continua subindo', async () => {
  const r = await subir({ multiassinante: false });

  assert.equal(r.codigo, undefined, `o processo morreu com código ${r.codigo}:\n${r.saida()}`);
  assert.ok(r.saude, `nunca respondeu 200 em /api/saude:\n${r.saida()}`);
  assert.ok(await r.esperarLinha(/multi-assinante DESLIGADO/), r.saida());
  assert.ok(await r.esperarLinha(/healthcheck ok/), r.saida());

  r.filho.kill('SIGTERM');
});

// ---------------------------------------------------------------------------
// 3. Os portões que impedem este arquivo de virar cerimônia
// ---------------------------------------------------------------------------

/**
 * ⛔ Sem este caso, os dois acima ficariam verdes contra um entrypoint que não
 * roda healthcheck nenhum — bastaria alguém remover `verificarSaude()` de
 * `servidor-hospedado.mjs` para "consertar" o bug, e a suíte aplaudiria.
 *
 * O healthcheck da subida é o que faz o container morrer cedo em vez de servir
 * quebrado, e o caminho dele é o mesmo do orquestrador. Ele NÃO pode sair.
 */
test('PORTÃO: o entrypoint ainda faz healthcheck na subida, e ainda morre se ele falhar', () => {
  const fonte = fs.readFileSync(ENTRYPOINT, 'utf8');
  assert.match(fonte, /await verificarSaude\(/, 'o healthcheck da subida sumiu do entrypoint');
  assert.match(fonte, /process\.exit\(6\)/, 'o entrypoint deixou de morrer quando o healthcheck falha');
});

test('PORTÃO: o healthcheck interno bate no domínio RAIZ, e é isso que exige /api/saude em PLATAFORMA', () => {
  // A outra metade da causa, e a que não muda: `verificarSaude` fixa
  // `Host: 127.0.0.1:<porta>` de propósito — não existe subdomínio de assinante
  // que um processo possa inventar para si, e o orquestrador também não tem um.
  const app = fs.readFileSync(path.join(RAIZ, 'src', 'app.mjs'), 'utf8');
  assert.match(app, /Host: `127\.0\.0\.1:\$\{porta\}`/, 'o `Host` do healthcheck mudou — reveja o ADR-0058 §1');
  assert.match(app, /path: '\/api\/saude'/, 'o healthcheck deixou de usar /api/saude');
});

/**
 * ⛔ TODA CHAVE QUE `configHospedado` DEVOLVE É LIDA PELOS DOIS ENTRYPOINTS.
 *
 * ## O defeito que este portão existe para não deixar repetir
 *
 * Na Fase S, `configHospedado` ganhou `telegram: { segredoWebhook }`. A
 * variável foi declarada, validada, documentada no `.env.example`, configurada
 * no preview — e **nenhum dos dois entrypoints a repassava para
 * `criarContexto`**. O contexto nascia com `telegram: null`, e a rota do webhook
 * respondia **404 em tudo**, que é exatamente o que ela responde quando o
 * assistente não está configurado.
 *
 * ⚠️ E a suíte inteira ficou VERDE. `tests/telegram-webhook.test.mjs` monta o
 * contexto pela fixture, passando `telegram` direto — ele mede a rota, e a rota
 * estava certa. O que ninguém media era o FIO entre a configuração e o
 * contexto, que é onde o valor se perdia. Só a entrega sintética contra o
 * preview de verdade acusou.
 *
 * ## Por que ele é textual, e o que isso custa
 *
 * Extrai os objetos de opções das chamadas reais e os avalia com sentinelas
 * distintas por chave, sem executar o entrypoint. Leitura em log não satisfaz
 * o destino e trocar telegram por stripe reprova. Não certifica que um destino
 * futuro usa corretamente o valor depois de recebê-lo.
 *
 * ⚠️ `porta` fica de fora, e é a única exceção: a função do Vercel não escuta
 * em porta nenhuma (`porta: 0`, cravado), então exigir que ela leia `cfg.porta`
 * seria cobrar dela a arquitetura do container.
 */
function conferirRepasse(fonte, variavel, chaves) {
  const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const cfg = Object.fromEntries(chaves.map((k) => [k, Object.freeze({ marcador: k })]));
  const objeto = (padrao) => {
    const trecho = codigo.match(padrao)?.[1];
    assert.ok(trecho, 'chamada de montagem não encontrada');
    // Avalia somente o objeto de opções presente na chamada real, sem executar
    // entrypoint, logs, migrações ou rede. Cada chave tem identidade diferente.
    return Function(variavel, 'registro', 'resolvedor', 'HOSPEDADO', 'porta', `return (${trecho});`)(cfg, {}, {}, 'hospedado', 0);
  };
  const contexto = objeto(/\bcriar(?:Contexto|Servidor)\(preparado,\s*({[\s\S]*?})\s*\);/);
  const resolver = objeto(/\bcriarResolvedor\(\s*({[\s\S]*?})\s*\);/);
  const destinos = {
    hosts: [contexto, 'hosts'], segredo: [contexto, 'segredoProvisionamento'],
    assinante: [contexto, 'tenant'], stripe: [contexto, 'stripe'],
    telegram: [contexto, 'telegram'], emailCadastro: [contexto, 'emailCadastro'],
    googleOAuth: [contexto, 'googleOAuth'],
    loopbackHttp: [contexto, 'loopbackHttp'], openFinanceFicticio: [contexto, 'openFinanceFicticio'],
    dominioAssinantes: [resolver, 'dominio'], origemCadastro: [resolver, 'origemCadastro'],
    hostsCadastroAlternativos: [resolver, 'hostsCadastroAlternativos'],
    assinanteLegado: [resolver, 'assinanteLegado'],
  };
  assert.deepEqual([...chaves].sort(), [...Object.keys(destinos), 'segredoAccess'].sort(),
    'chave nova exige destino explícito no contrato');
  for (const [chave, [destino, campo]] of Object.entries(destinos)) {
    assert.equal(destino[campo], cfg[chave], `${chave} não chegou ao destino ${campo}`);
  }
  const argumento = codigo.match(/\bdefinirSegredoDeAcesso\(([^)]+)\)/)?.[1];
  assert.ok(argumento, 'segredo de acesso não foi configurado');
  assert.equal(Function(variavel, `return (${argumento});`)(cfg), cfg.segredoAccess);
}

test('PORTÃO: cada chave de configHospedado chega ao destino real nos entrypoints', () => {
  const ambiente = {
    YF_HOSTS: 'exemplo.test',
    DATABASE_URL: 'postgresql://naoexiste:naoexiste@127.0.0.1:5432/naoexiste',
    YF_SEGREDO_PROVISIONAMENTO: 'q'.repeat(SEGREDO_MINIMO),
    YF_ASSINANTE: 'teste-portao-de-chaves',
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(32),
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_PRICE_ID: 'price_x',
  };

  const chaves = Object.keys(configHospedado(ambiente)).filter((k) => k !== 'porta');
  // O denominador: um `configHospedado` que devolvesse `{}` faria este caso
  // passar sem medir nada.
  assert.ok(chaves.length >= 5, `configHospedado devolveu só ${chaves.length} chaves — o portão está medindo o vazio`);

  const alvos = [
    { arquivo: 'api/proxy.mjs', variavel: 'cfg' },
    { arquivo: 'servidor-hospedado.mjs', variavel: 'config' },
  ];

  for (const { arquivo, variavel } of alvos) {
    const fonte = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
    conferirRepasse(fonte, variavel, chaves);
    // Leituras em log permanecem no texto dos mutantes: não podem salvar um
    // repasse removido nem um valor trocado por outra chave válida.
    for (const [de, para, motivo] of [
      [`hosts: ${variavel}.hosts,`, '', /hosts não chegou/],
      [`tenant: ${variavel}.assinante,`, '', /assinante não chegou/],
      [`telegram: ${variavel}.telegram,`, `telegram: ${variavel}.stripe,`, /telegram não chegou/],
      [`emailCadastro: ${variavel}.emailCadastro,`, '', /emailCadastro não chegou/],
      [`googleOAuth: ${variavel}.googleOAuth,`, '', /googleOAuth não chegou/],
      [`openFinanceFicticio: ${variavel}.openFinanceFicticio,`, '', /openFinanceFicticio não chegou/],
    ]) {
      assert.ok(fonte.includes(de), `${arquivo}: mutação sem alvo`);
      assert.throws(() => conferirRepasse(fonte.replace(de, para), variavel, chaves), motivo);
    }
  }
});
