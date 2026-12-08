/**
 * ajuda.mjs — utilitários das suítes. NÃO é um teste.
 *
 * Todas as fixtures aqui são 100% sintéticas (restrição 2.8). Nenhum valor,
 * descrição ou contraparte vem de extrato real.
 *
 * ## ⛔ O QUE MUDOU COM O POSTGRES, e o que isso exige de toda suíte
 *
 * Não existe mais `:memory:`. Cada suíte que toca banco cria um SCHEMA
 * temporário no Postgres de DESENVOLVIMENTO, aplica as migrations nele, e o
 * derruba no fim — **sempre**, inclusive quando o teste falha.
 *
 * ⛔ Um `drop schema` que não roda deixa lixo no banco compartilhado, e lixo
 * suficiente esgota o `max_connections` da conta antes de esgotar o disco. Use
 * `fecharBanco` em `after`/`finally`, nunca só no caminho feliz.
 *
 * ⚠️ E o schema temporário tem a FORMA DE ASSINANTE (`tenant_t<aleatório>`), de
 * propósito: ele passa por `util.schema_do_tenant`, por `util.slug_valido` e por
 * `validarSchema` — as mesmas três cintas do caminho de produção. A alternativa
 * (um prefixo próprio de teste) exigiria afrouxar `core/banco.mjs` para
 * acomodar a suíte, e está recusada no cabeçalho de `core/esquemas.mjs`.
 *
 * ## ⚠️ A suíte fala com a REDE agora
 *
 * Cada consulta é ida e volta até `sa-east-1`. Um laço de 500 inserções fora de
 * `transacao()` são 2000 viagens (armadilha 59). Se uma suíte que rodava em
 * milissegundos passar a levar dezenas de segundos, o defeito não é o Postgres:
 * é um laço que perdeu a transação em volta.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fechar, schemaDoTenant } from '../src/core/banco.mjs';
import { criarSchema, dropSchema } from '../src/core/esquemas.mjs';
import { migrar } from '../src/core/migracoes.mjs';
import { abrir } from '../src/core/banco.mjs';
import {
  DIR_MIGRATIONS, DIR_MIGRATIONS_REGISTRO, criarServidor, escutar, fecharTudo, ENDERECO,
  prepararTenant,
} from '../src/app.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { METODOS_DE_MUTACAO } from '../src/http/seguranca.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { paraCentavos } from '../src/core/money.mjs';
import { carregarEnv } from '../src/core/env.mjs';

/**
 * ⛔ O `.env` é carregado NA CARGA DESTE MÓDULO, e não em cada suíte.
 *
 * `DATABASE_URL` é o que decide se a suíte tem banco. Deixar cada arquivo
 * lembrar de chamar `carregarEnv()` faria o esquecimento de um deles virar
 * "essa suíte falha nesta máquina e passa na outra" — a classe de falha mais
 * cara de diagnosticar que existe numa suíte.
 */
carregarEnv();

export function tempDir(prefixo = 'financas-t-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
}

/**
 * A marca que torna um schema de teste RECONHECÍVEL sem chance de engano.
 *
 * ⛔ A primeira versão usava `t` + 16 hex, e ISSO ERA PERIGOSO. `novoIdDeTenant`
 * produz `t` + **32** hex (`crypto.randomBytes(16)`), então os dois começam com
 * `t` e a única diferença era o COMPRIMENTO — 17 contra 33. Uma limpeza de
 * schemas de teste que errasse essa conta por um caractere apagaria o banco de
 * um cliente pagante, e não haveria como desfazer.
 *
 * ⚠️ O HÍFEN é a distinção, e ela é ESTRUTURAL e não convencional:
 * `novoIdDeTenant` emite hexadecimal, e hexadecimal não tem hífen. Nenhum slug
 * de assinante real pode conter um, hoje ou depois — a menos que alguém mude
 * `novoIdDeTenant`, e aí o portão desta constante é o que denuncia.
 */
export const MARCA_DE_TESTE = 'teste-';

/**
 * Um slug de assinante para teste: `teste-` + 16 hex = 22 caracteres.
 *
 * Cabe em `FORMA_TENANT` (`^[a-z0-9][a-z0-9-]{2,55}$`) e em `util.slug_valido`,
 * então ele passa pelas mesmas três cintas do caminho de produção — que é a
 * razão de o schema temporário ter forma de assinante, e não prefixo próprio.
 */
export function slugDeTeste() {
  return `${MARCA_DE_TESTE}${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Os schemas que ESTE processo criou e ainda não derrubou.
 *
 * ## ⛔ Por que uma rede de segurança, se todo teste já tem `after`
 *
 * Porque `after` não roda quando o `before` estoura, quando o processo morre no
 * meio, ou quando o teardown é que falha. Medido em 21/08/2026: uma única
 * rodada da suíte inteira deixou **389 schemas** para trás.
 *
 * ⚠️ E o custo disso não é desarrumação. Cada schema são ~83 objetos de
 * catálogo; algumas rodadas levaram o Postgres de desenvolvimento a 1220 MB e o
 * plano gratuito o pôs em SOMENTE-LEITURA — que se manifesta como testes
 * falhando em massa, sem nenhuma pista apontando para disco. Duas medições
 * inteiras da suíte foram perdidas antes de a causa aparecer.
 *
 * ⛔ O gancho é `beforeExit` e não `exit`: `exit` é síncrono e não espera
 * Promise nenhuma, então um `drop schema` disparado ali simplesmente não
 * acontece. `beforeExit` roda com o laço de eventos ainda vivo.
 *
 * ⚠️ Isto NÃO substitui o `fecharBanco` de cada suíte, e a diferença importa:
 * o `after` derruba o schema NA HORA, e este gancho só no fim do processo. Uma
 * suíte que crie schema por teste e confie só nesta rede acumula todos eles
 * vivos ao mesmo tempo.
 */
const CRIADOS = new Set();
let ganchoPosto = false;

function vigiar(slug) {
  CRIADOS.add(slug);
  if (ganchoPosto) return;
  ganchoPosto = true;
  process.on('beforeExit', async () => {
    if (CRIADOS.size === 0) return;
    const sobraram = [...CRIADOS];
    CRIADOS.clear();
    for (const s of sobraram) {
      try {
        await dropSchema(s);
      } catch {
        // O processo está morrendo; um schema que resiste vira trabalho do
        // `npm run banco:limpar-testes`, e não motivo para mascarar a falha
        // que trouxe o teste até aqui.
      }
    }
  });
}

/**
 * Cria um schema temporário e aplica as migrations de ASSINANTE nele.
 *
 * Devolve o handle de `core/banco.mjs`, com o slug pendurado em `__slug` para
 * que `fecharBanco` saiba o que derrubar.
 */
export async function bancoMigrado() {
  const slug = slugDeTeste();
  await criarSchema(slug);
  vigiar(slug);
  const banco = abrir(schemaDoTenant(slug));
  try {
    await migrar(banco, DIR_MIGRATIONS);
  } catch (e) {
    // Schema criado e migration falhou: derruba antes de propagar, senão a
    // suíte deixa lixo justamente no caminho de erro.
    await fechar(banco).catch(() => {});
    await dropSchema(slug).catch(() => {});
    throw e;
  }
  banco.__slug = slug;
  return banco;
}

/**
 * O mesmo, com as migrations do REGISTRO (a plataforma) em vez das do
 * assinante.
 *
 * ⚠️ O schema continua tendo forma de assinante, e isso NÃO confunde os dois:
 * o que decide o que existe lá dentro é qual diretório de migration foi
 * aplicado. O schema `registro` de verdade tem nome fixo e é único por banco —
 * um por suíte tornaria as suítes dependentes umas das outras.
 */
export async function registroMigrado() {
  const slug = slugDeTeste();
  await criarSchema(slug);
  vigiar(slug);
  const banco = abrir(schemaDoTenant(slug));
  try {
    await migrar(banco, DIR_MIGRATIONS_REGISTRO);
  } catch (e) {
    await fechar(banco).catch(() => {});
    await dropSchema(slug).catch(() => {});
    throw e;
  }
  banco.__slug = slug;
  return banco;
}

/**
 * Solta o handle e DERRUBA o schema temporário.
 *
 * ⛔ Idempotente e tolerante: chamada duas vezes, ou sobre um handle cujo schema
 * já sumiu, não lança. Um teardown que lança mascara a falha real do teste.
 */
export async function fecharBanco(banco) {
  if (!banco) return;
  const slug = banco.__slug;
  const dir = banco.__dirTemp;
  try {
    await fechar(banco);
  } catch {
    // handle já solto
  }
  if (slug) {
    banco.__slug = null;
    CRIADOS.delete(slug);
    try {
      await dropSchema(slug);
    } catch {
      // schema já derrubado
    }
  }
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * O que `prepararBanco()` devolvia, agora sobre um schema temporário.
 *
 * ⛔ Existe porque 26 suítes montam o servidor à mão — elas precisam de `hosts`,
 * `segredoProvisionamento`, `tenant` ou `resolvedor` próprios, e
 * `servidorDeTeste` tem forma fixa. Sem este atalho, cada uma teria de saber
 * criar schema, migrar e derrubar; com ele, a troca é de UMA linha:
 *
 *     preparado = prepararBanco({ caminhoBanco: ':memory:', … });   // antes
 *     preparado = await prepararDeTeste();                          // agora
 *
 * ⚠️ O `dirTemp` fica pendurado no handle, e `fecharBanco` o remove junto com o
 * schema. Duas limpezas separadas seriam duas chances de esquecer uma.
 *
 * ⛔ `dirImportar` e `dirAnexos` continuam apontando para disco de verdade, e é
 * honesto: as features que os usam foram DESLIGADAS em produção (ADR-0062), mas
 * o contexto ainda os carrega, e um teste que os recebesse como `null` estaria
 * exercitando uma forma que o app não produz.
 */
export async function prepararDeTeste({ registro = false } = {}) {
  const banco = registro ? await registroMigrado() : await bancoMigrado();
  const dir = tempDir('financas-p-');
  banco.__dirTemp = dir;
  const preparado = {
    db: banco,
    schema: banco.schema,
    dirImportar: path.join(dir, 'importar'),
    dirAnexos: path.join(dir, 'anexos'),
    versaoSchema: 2,
    migracoesAplicadas: [],
    backupPreMigracao: null,
    ultimoBackupAutomatico: null,
  };
  fs.mkdirSync(preparado.dirImportar, { recursive: true });
  fs.mkdirSync(preparado.dirAnexos, { recursive: true });
  return preparado;
}

/**
 * O RESOLVEDOR multi-assinante, montado como o de produção — e limpando atrás.
 *
 * ## ⛔ Por que este atalho precisou existir (Fase Q)
 *
 * Seis suítes montavam o resolvedor à mão, e as seis o montavam com a assinatura
 * da era do SQLite:
 *
 *     criarResolvedor({ dirDados: dirTemp, dominio, registro,
 *                       preparar: (o) => prepararBanco({ ...o, comBackupAutomatico: false }) });
 *
 * Três coisas erradas de uma vez, e nenhuma delas dava erro na linha em que
 * estava:
 *
 *   1. `dirDados` não existe mais no resolvedor — era ignorado em silêncio;
 *   2. `preparar` recebe `{ tenant }`, e `prepararBanco` espera `{ schema }`.
 *      Sem `schema`, ele caía no DEFAULT — que é `registro` — e ia aplicar as
 *      migrations de ASSINANTE no schema do registro. O erro que saía era
 *      `a migration "001-inicial.sql" foi editada depois de aplicada`, a
 *      **maior distância possível** entre o sintoma e a causa;
 *   3. `comBackupAutomatico` deixou de existir com o volume.
 *
 * ## ⚠️ E o schema do assinante NÃO nasce mais na primeira requisição
 *
 * Em SQLite nascia: abrir um arquivo que não existe o cria. Em Postgres, quem
 * cria o schema é `provisionarAssinante`, e mais ninguém. Uma fixture que só
 * insere a linha no registro (`assinantes.criar`) deixa um assinante SEM
 * schema, e a primeira requisição dele estoura.
 *
 * Este helper faz o que o provisionamento faria — `criarSchema` antes de
 * `prepararTenant` — e é por isso que ele é fixture e não produção.
 *
 * ⛔ E ele VIGIA cada schema que criou. Os tenants aqui são sorteados por
 * `novoIdDeTenant`, com forma de assinante REAL: eles não carregam a marca
 * `teste-`, e portanto `npm run banco:limpar-testes` não os pega. Sem esta
 * vigilância, cada rodada da suíte deixava assinantes órfãos no banco
 * compartilhado — a fonte de inchaço invisível que o Q.0 da Fase Q teve de
 * limpar à mão.
 */
export function resolvedorDeTeste({ dominio, registro, antesDePreparar = null }) {
  /**
   * ⛔ Os tenants cujo schema NASCEU por este resolvedor.
   *
   * A contabilidade fica aqui, e não em cada suíte, porque `preparar` é o único
   * ponto por onde um schema de assinante nasce numa suíte — e uma lista que
   * cada arquivo mantivesse à mão erraria por omissão no primeiro caso novo que
   * alguém escrevesse. Foi assim que a Fase P encontrou assinantes órfãos com
   * forma real no banco compartilhado.
   */
  const nascidos = new Set();
  const resolvedor = criarResolvedor({
    dominio,
    registro,
    preparar: ({ tenant, silencioso = true }) => {
      // ⛔ O gancho existe para UM caso: `tests/status-erro.test.mjs` precisa de
      // uma falha de infraestrutura repetível em qualquer sistema, e `preparar`
      // é a fronteira por onde ela entraria de verdade. Injetar aqui é o mesmo
      // ponto que o resolvedor de produção já expõe por parâmetro — sabotar o
      // `fs` mediria o sistema de arquivos, não o app.
      if (antesDePreparar) antesDePreparar(tenant);
      // ⛔ `criarSeFaltar: true`, exatamente como `api/proxy.mjs` e
      // `servidor-hospedado.mjs`. Uma fixture que criasse o schema por conta
      // própria mediria um caminho que produção não tem — e foi assim que o
      // vazamento do achado B-4 sobreviveu a três fases de suíte verde.
      vigiar(tenant);
      nascidos.add(tenant);
      return prepararTenant(tenant, { silencioso, criarSeFaltar: true });
    },
  });
  resolvedor.nascidos = nascidos;
  return resolvedor;
}

/**
 * Solta os handles do resolvedor e DERRUBA os schemas que ele criou.
 *
 * ⛔ `fecharTudo()` é `async`, e as seis suítes o chamavam sem `await` — o
 * teardown seguia adiante enquanto os handles ainda se soltavam. Aqui ele vai
 * esperado, e é essa a razão de o helper existir em vez de uma linha solta.
 *
 * Tolerante por desenho: um teardown que lança mascara a falha real do teste.
 */
export async function fecharResolvedor(resolvedor, tenants = []) {
  if (!resolvedor) return;
  try { await resolvedor.fecharTudo(); } catch { /* já solto */ }
  for (const t of new Set([...(resolvedor.nascidos ?? []), ...tenants])) {
    if (!t) continue;
    CRIADOS.delete(t);
    try { await dropSchema(t); } catch { /* já derrubado */ }
  }
}

/**
 * ⛔ AS FIXTURES SÃO `async`, e a marca não é cosmética.
 *
 * Elas devolvem a promessa de `contas.criar`/`transacoes.criar`. Enquanto
 * eram declaradas SÍNCRONAS, `declaradosAsync` não as reconhecia, o portão da
 * armadilha 58 não exigia `await` de quem as chamasse, e o teste recebia uma
 * Promise onde esperava a linha.
 *
 * ⚠️ O sintoma não dizia nada disso:
 * `error: invalid input syntax for type bigint: "NaN"` — porque
 * `Number(promessa.conta_id)` é `NaN`, e o `NaN` só estourava lá no banco.
 */
export async function contaCorrente(db, nome = 'Conta Corrente', extra = {}) {
  return contas.criar(db, {
    nome,
    tipo: 'conta_corrente',
    instituicao: 'Banco Sintético',
    saldo_inicial_centavos: 0,
    data_saldo_inicial: '2026-01-01',
    ...extra,
  });
}

export async function cartao(db, nome = 'Cartão', extra = {}) {
  return contas.criar(db, {
    nome,
    tipo: 'cartao_credito',
    instituicao: 'Banco Sintético',
    saldo_inicial_centavos: 0,
    data_saldo_inicial: '2026-01-01',
    dia_fechamento: 20,
    dia_vencimento: 27,
    limite_total_centavos: paraCentavos('5.000,00'),
    ...extra,
  });
}

export async function categoriaPorNome(db, nome) {
  return db.um('select * from categorias where nome = $1', [nome]);
}

/** Lançamento sintético rápido. `valor` em texto pt-BR. */
export async function lancar(db, contaId, data, descricao, valor, extra = {}) {
  return transacoes.criar(db, {
    conta_id: contaId,
    data,
    descricao,
    valor_centavos: typeof valor === 'string' ? paraCentavos(valor) : valor,
    origem: 'manual',
    ...extra,
  });
}

/**
 * O domínio sintético que os testes usam como `Host`. Toda mutação exige
 * `Origin: https://<host da allowlist>`, mesmo a conexão real sendo HTTP puro
 * em loopback — o header é só texto, e o `http.request` cru não confere que ele
 * bate com o esquema da conexão.
 */
export const HOST_DE_TESTE = 'financas-teste.invalid';

const SEGREDO_PROV_PADRAO = 'p'.repeat(32);
const EMAIL_DE_TESTE = 'titular@financas-teste.invalid';
const SENHA_DE_TESTE = 'uma senha sintetica de teste 123';

/**
 * Sobe o app de verdade numa porta efêmera e devolve um cliente que já manda
 * o Host certo e, por padrão, a sessão de um titular recém-criado — toda rota
 * de dados exige conta (banco sem dono responde 401 fora de saúde/estado/
 * cadastro).
 *
 * Existe porque um módulo de domínio "ligado à API" só está provado ligado se
 * alguém bater na rota. É a lição da Fase 3: código correto que ninguém chama
 * nunca foi provado correto.
 *
 * ⛔ `fechar()` derruba o schema temporário. Chame-o em `after`/`finally`.
 */
export async function servidorDeTeste({
  comConta = true,
  comRegistro = false,
  openFinanceFicticio = false,
  telegram = null,
  buscarTelegram = null,
} = {}) {
  const dir = tempDir('financas-http-');
  const banco = await bancoMigrado();
  const registro = comRegistro ? await registroMigrado() : null;

  const preparado = {
    db: banco,
    schema: banco.schema,
    dirImportar: path.join(dir, 'importar'),
    dirAnexos: path.join(dir, 'anexos'),
    ultimoBackupAutomatico: null,
  };
  fs.mkdirSync(preparado.dirImportar, { recursive: true });
  fs.mkdirSync(preparado.dirAnexos, { recursive: true });

  const { servidor, ctx } = criarServidor(preparado, {
    hosts: [HOST_DE_TESTE],
    segredoProvisionamento: SEGREDO_PROV_PADRAO,
    registro,
    tenant: banco.__slug,
    openFinanceFicticio,
    /**
     * ⚠️ `telegram` e `buscarTelegram` são `null` por default, e é isso que
     * mantém `POST /api/telegram/webhook` respondendo 404 para toda suíte que
     * não pediu por ele. Quem os passa é `tests/telegram-webhook.test.mjs`, e a
     * injeção de `buscarTelegram` é o que garante que nenhum teste toca a Bot
     * API de verdade (restrição 2).
     */
    telegram,
    buscarTelegram,
  });
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;

  let access = null;

  const pedir = (caminho, {
    metodo = 'GET', corpo = null, corpoCru = null, tipo = null, semAuth = false, cabecalhos = null,
    incluirCabecalhos = false,
  } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: HOST_DE_TESTE, Accept: 'application/json' };
    // Origin vai em TODA mutação, com ou sem corpo. Um DELETE sem corpo
    // também é mutação, e a camada recusa com 403 se ele vier sem Origin —
    // como deve.
    if (METODOS_DE_MUTACAO.has(metodo)) headers.Origin = `https://${HOST_DE_TESTE}`;
    if (access && !semAuth) headers.Authorization = `Bearer ${access}`;
    let dados = null;
    // ⚠️ `corpoCru` + `tipo` entraram na Fase R: o upload de extrato manda
    // `multipart/form-data`, que não é serializável em JSON.
    if (corpoCru !== null) {
      dados = Buffer.isBuffer(corpoCru) ? corpoCru : Buffer.from(String(corpoCru), 'utf8');
      headers['Content-Type'] = tipo ?? 'application/octet-stream';
      headers['Content-Length'] = String(dados.length);
    } else if (corpo !== null) {
      dados = Buffer.from(JSON.stringify(corpo), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(dados.length);
    }
    // ⚠️ Depois do corpo, e não antes: um caso que precise mandar um
    // `Content-Type` próprio (ou omitir o `Authorization`) tem de conseguir
    // sobrescrever o que foi montado acima, senão o cabeçalho testado nunca é o
    // que sai na requisição.
    if (cabecalhos) Object.assign(headers, cabecalhos);

    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { json = { erro: texto }; }
        const resposta = { status: res.statusCode, corpo: json };
        if (incluirCabecalhos) resposta.cabecalhos = res.headers;
        resolve(resposta);
      });
    });
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });

  if (comConta) {
    const r = await new Promise((resolve, reject) => {
      const headers = {
        Host: HOST_DE_TESTE,
        Origin: `https://${HOST_DE_TESTE}`,
        'Content-Type': 'application/json',
        'X-Provisionamento': SEGREDO_PROV_PADRAO,
      };
      const dados = Buffer.from(JSON.stringify({ email: EMAIL_DE_TESTE, senha: SENHA_DE_TESTE, nome: 'Titular de Teste' }), 'utf8');
      headers['Content-Length'] = String(dados.length);
      const req = http.request({ host: ENDERECO, port: porta, path: '/api/auth/registrar', method: 'POST', headers }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { texto += c; });
        res.on('end', () => resolve({ status: res.statusCode, corpo: JSON.parse(texto) }));
      });
      req.on('error', reject);
      req.write(dados);
      req.end();
    });
    if (r.status !== 201) throw new Error(`servidorDeTeste: não consegui criar a conta padrão: ${r.status} ${JSON.stringify(r.corpo)}`);
    access = r.corpo.access;
  }

  return {
    db: banco,
    registro,
    ctx,
    porta,
    pedir,
    async fechar() {
      await fecharTudo(servidor, banco);
      await fecharBanco(banco);
      if (registro) await fecharBanco(registro);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
