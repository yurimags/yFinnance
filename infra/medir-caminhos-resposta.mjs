/**
 * medir-caminhos-resposta.mjs — quantas respostas de SUCESSO carregam o caminho
 * absoluto do volume.
 *
 * Irmão de `medir-alcance-fs.mjs`, e com a mesma razão de existir: a Fase F
 * fechou o corpo de ERRO e declarou, no próprio texto de
 * `tests/vazamento-erro.test.mjs`, que não alcança resposta de sucesso. O
 * `PROMPT-SAAS-FASE-G.md §4.2` item 3 é explícito: *"não houve varredura
 * sistemática. Ausência de achado aqui é ausência de busca."*
 *
 * Isto é a busca.
 *
 * ## Como ele mede
 *
 * ## ⛔ QUAL MUNDO ELE AINDA MEDE, depois do Postgres (Fase Q, passo Q.3)
 *
 * A pergunta continua a mesma — *o caminho absoluto do servidor sai no corpo de
 * SUCESSO?* — e o mundo em que ela faz sentido ENCOLHEU. Dizer isto aqui é
 * obrigatório: um medidor que passasse por não ter mais o que medir seria pior
 * que medidor nenhum, porque continuaria imprimindo "0 vazam".
 *
 *   · numa função do Vercel **não há volume**, e essa metade da pergunta deixou
 *     de existir;
 *   · no caminho do **operador** ainda há disco: `DIR_IMPORTAR_PADRAO` e
 *     `DIR_ANEXOS_PADRAO` continuam em `src/app.mjs`, e é esse mundo que segue
 *     medido;
 *   · **o arquivo do banco não existe mais** — o banco é um SCHEMA, e schema não
 *     tem caminho. Sobrou `dirImportar` e `dirAnexos` por assinante.
 *
 * Sobe um servidor HOSPEDADO de verdade, com um assinante provisionado num
 * diretório temporário, cria o dono, e faz `GET` em toda rota de `ROTAS` que
 * seja `GET` e não tenha `:parâmetro`. Depois procura, no corpo de cada resposta
 * 2xx, a raiz do volume — o diretório temporário — em qualquer lugar do texto.
 *
 * Medir em RUNTIME, e não por `grep`, é deliberado: o caminho não precisa
 * aparecer no manipulador para sair na resposta. `GET /api/assistente` devolve
 * `dirAnexos` porque `assistente.estado` ECOA o que recebeu — um `grep` por
 * `ctx.dir` no corpo do objeto de resposta não o veria como vazamento, e a
 * varredura por `ctx.dir*` em `src/http/` acha 12 linhas das quais só algumas
 * chegam ao corpo. A resposta é a única testemunha honesta.
 *
 * ## ⚠️ O que ele NÃO alcança (armadilha 25)
 *
 *   - **rota com `:parâmetro`** — precisaria de um id válido por rota, e
 *     fabricá-lo mudaria a medição de "o que o app devolve" para "o que a minha
 *     fixture provocou". Elas são contadas e nomeadas na saída, não escondidas;
 *   - **`POST`, `PUT`, `DELETE`** — mutação. Uma varredura que escreve mede o
 *     efeito dela mesma, e três das rotas de mutação são destrutivas;
 *   - **rota que só vaza sob CONDIÇÃO** (disco cheio, arquivo ausente, um
 *     assinante com estado diferente). O que roda aqui é o caminho feliz;
 *   - **caminho absoluto que não seja o do volume** — `process.execPath`,
 *     `os.tmpdir()` fora da raiz, o diretório do próprio código. A raiz do
 *     volume é o que o ADR-0041 isola, e é o que esta medição procura.
 *
 * Uso: `node infra/medir-caminhos-resposta.mjs`
 * Saída 0 sempre — é MEDIÇÃO, não portão. O portão é
 * `tests/vazamento-caminho.test.mjs`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { ENDERECO } from '../src/app.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { CONFIRMACAO_EXCLUSAO } from '../src/core/exclusao.mjs';
import { montarHospedado, DOMINIO, montarMultipart } from './fixture-hospedado.mjs';

// ⛔ `DOMINIO`, `SEGREDO_PROV` e `SENHA` vivem em `fixture-hospedado.mjs`, que é
// quem sobe o app. Duas cópias do mesmo domínio sintético divergiriam no dia em
// que uma delas mudasse, e o sintoma seria um 403 de allowlist sem explicação.

/**
 * As rotas que esta varredura visita: `GET`, sem `:parâmetro`.
 *
 * Derivado de `ROTAS`, nunca escrito à mão — uma segunda lista para o mesmo
 * conjunto envelheceria calada (armadilha 24), e rota nova entraria na varredura
 * sem ninguém lembrar de acrescentá-la.
 *
 * ⚠️ `ROTAS` tem DUAS FORMAS, e qual delas você recebe depende de quem foi
 * importado antes. `rotas.mjs` chama `compilarRotas()` no topo (linha 22), e ela
 * TROCA `caminho` de string por `RegExp` nas rotas paramétricas, guardando o
 * texto em `padraoOriginal`. Importar `api.mjs` sozinho devolve strings;
 * importar qualquer coisa que puxe `app.mjs` — como este arquivo faz — devolve a
 * forma compilada. Um `caminho.includes(':')` cru quebra na segunda, e foi assim
 * que a primeira versão desta medição morreu. O discriminante é `parametrica`,
 * que só a forma compilada tem, com o `typeof` cobrindo a não compilada.
 */
/**
 * ⛔ AS ROTAS DE ADMINISTRAÇÃO FICAM FORA DESTA VARREDURA, e a exclusão é uma
 * decisão declarada — não um esquecimento e não uma conveniência de contagem.
 *
 * A fixture desta medição autentica um TITULAR: ela cria o dono de um assinante
 * e sai fazendo `GET` com o access token dele. Nenhuma credencial de operador
 * existe aqui, e por construção não pode existir — a sessão de admin nasce de um
 * hash de senha carregado por ambiente (`ADMIN_SENHA_HASH`), e embutir uma nesta
 * ferramenta seria pôr no repositório o material da conta que abre a base
 * inteira. Varrê-las assim mediria 401, não a resposta de sucesso, e um portão
 * que mede 401 e passa é exatamente o portão cego que este arquivo existe para
 * não ser.
 *
 * ⚠️ Elas NÃO ficam sem portão. `tests/admin.test.mjs` faz a varredura
 * equivalente com sessão de admin de verdade — inclusive a ficha de uso, que é o
 * único ponto do painel que abre o banco de um cliente e portanto o único que
 * teria caminho absoluto a vazar. A propriedade é a mesma; muda quem tem a
 * credencial para medi-la.
 */
const ehAdmin = (r) => {
  const texto = typeof r.caminho === 'string' ? r.caminho : (r.padraoOriginal ?? '');
  return texto.startsWith('/api/admin/');
};

export function rotasVarridas(rotas = ROTAS) {
  const gets = rotas.filter((r) => r.metodo === 'GET' && !ehAdmin(r));
  const temParametro = (r) => (typeof r.caminho === 'string' ? r.caminho.includes(':') : true);
  const textoDe = (r) => (typeof r.caminho === 'string' ? r.caminho : r.padraoOriginal);
  return {
    visitadas: gets.filter((r) => !temParametro(r)).map(textoDe),
    comParametro: gets.filter(temParametro).map(textoDe),
    naoGet: rotas.filter((r) => r.metodo !== 'GET' && !ehAdmin(r)).length,
  };
}

/**
 * A cobertura da varredura de mutação, DERIVADA — nunca contada à mão.
 *
 * Existe porque a Fase K mediu que TODOS os números de mutação que circulavam
 * em prosa eram escritos à mão ao lado de um `Set` que os calculava, e dois
 * deles estavam errados ao mesmo tempo (ADR-0053 §1, armadilha 47):
 *
 *   - o cabeçalho de `varrerMutacoes` dizia que a Fase J acrescentou 14 rotas;
 *     acrescentou 13;
 *   - o `PROMPT-SAAS-FASE-K.md` §1.2 e §4.1 diziam "34 das 40 rotas
 *     `POST`/`PUT`, mais 8 das 10 `DELETE`" — o que somaria 42 cobertas num
 *     conjunto que tem 34. O 34 é o total NÃO-GET; a fatia `POST`/`PUT` é 26.
 *
 * O que salvava a aparência dos dois era o COMPLEMENTO estar certo: 14 `POST`/
 * `PUT` e 2 `DELETE` de fora, 16 no total, batendo com a saída da ferramenta.
 * Um complemento correto não valida a atribuição do total — e é por isso que
 * esta função devolve a fatia por método, não só o total.
 *
 * `fantasmas` é o recíproco da armadilha 46: um rótulo que não casa com
 * nenhuma rota real de `ROTAS` é exatamente a inflação que o piso `>=` não
 * acusa (duas strings diferentes para o mesmo método+caminho, ou um erro de
 * digitação). Zero é o único valor aceitável, e o portão afirma isso.
 */
export function coberturaMutacoes(visitadas, rotas = ROTAS) {
  const textoDe = (r) => (typeof r.caminho === 'string' ? r.caminho : r.padraoOriginal);
  // Mesma exclusão de `rotasVarridas`, e pelo mesmo motivo — ver `ehAdmin`. Sem
  // ela, o inventário cresceria e o complemento `fora` acusaria como "não
  // coberta" uma rota que esta ferramenta não tem credencial para alcançar.
  const inventario = rotas.filter((r) => r.metodo !== 'GET' && !ehAdmin(r)).map((r) => `${r.metodo} ${textoDe(r)}`);
  const rotulos = new Set(visitadas);
  const cobertas = inventario.filter((x) => rotulos.has(x));
  const fora = inventario.filter((x) => !rotulos.has(x));
  const fatia = (lista, metodos) => lista.filter((x) => metodos.includes(x.split(' ')[0])).length;
  return {
    chamadas: visitadas.length,
    distintos: rotulos.size,
    total: inventario.length,
    cobertas: cobertas.length,
    fora: fora.sort(),
    escritaTotal: fatia(inventario, ['POST', 'PUT']),
    escritaCobertas: fatia(cobertas, ['POST', 'PUT']),
    exclusaoTotal: fatia(inventario, ['DELETE']),
    exclusaoCobertas: fatia(cobertas, ['DELETE']),
    fantasmas: [...rotulos].filter((x) => !inventario.includes(x)).sort(),
  };
}

/**
 * Procura a raiz do volume no texto da resposta.
 *
 * ⚠️ Confere as DUAS formas da barra. No Windows um caminho nasce com `\`, e o
 * `JSON.stringify` o escapa para `\\` — procurar só a forma nativa acharia zero
 * num sistema e tudo no outro, e a medição passaria a depender do sistema
 * operacional de quem a roda.
 */
export function contemCaminho(texto, raiz) {
  if (!texto || !raiz) return false;
  const barra = String.fromCharCode(92);
  const formas = new Set([raiz, raiz.split(barra).join('/'), JSON.stringify(raiz).slice(1, -1)]);
  for (const f of formas) if (f && texto.includes(f)) return true;
  return false;
}

/**
 * O nome de relatório que a rota paramétrica precisa: qualquer um de
 * `relatorios.RELATORIOS` serve, porque o que se procura é vazamento de
 * CAMINHO, não conteúdo do relatório.
 */
const RELATORIO_VALIDO = 'por_categoria';

/**
 * ⚠️ `corpoCru` + `tipo` entraram na Fase R, para o upload de extrato — um
 * corpo `multipart/form-data` não é serializável em JSON.
 *
 * ⛔ E sim, este `pedir` é uma SEGUNDA cópia do de `fixture-hospedado.mjs`. A
 * duplicação é anterior a esta fase, e ela cobrou o preço exato que a armadilha
 * 24 promete: a primeira versão deste upload mandou o `tipo` para o `pedir`
 * errado e a rota respondeu 400 dizendo que o `Content-Type` "veio com outra
 * coisa" — quando ele simplesmente não tinha viajado. Fica anotado como
 * dívida; unificá-los é mudança de escopo próprio.
 */
function pedir({ porta, caminho, metodo = 'GET', host = DOMINIO, corpo, corpoCru, tipo, access, token, origin }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = origin ?? `https://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
    if (token) headers['X-Token'] = token;
    let dados;
    if (corpoCru !== undefined) {
      dados = Buffer.isBuffer(corpoCru) ? corpoCru : Buffer.from(String(corpoCru), 'utf8');
      headers['Content-Type'] = tipo ?? 'application/octet-stream';
      headers['Content-Length'] = dados.length;
    } else if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
    });
    req.on('error', reject);
    if (dados !== undefined) req.write(dados);
    req.end();
  });
}

/**
 * Fabrica um id válido por rota paramétrica, para a §5.2 da Fase H: a
 * varredura original visitava só as 34 GET sem `:parâmetro`, e dizia isso no
 * próprio texto (armadilha 25) — as 7 paramétricas e as 50 de mutação ficavam
 * de fora. As paramétricas são baratas: bastam ids fabricados pela própria
 * fixture — o risco da armadilha 19 (medir a fixture, não o app) é aceito
 * porque o teste que consome isto afirma o DENOMINADOR (quantas rotas foram
 * cobertas), não só a ausência de vazamento.
 *
 * Fabrica pela API pública — POST de verdade — e não por acesso direto ao
 * banco: é o que um cliente real faria, e não depende de uma forma interna
 * que pode divergir da rota HTTP.
 *
 * As 50 rotas de mutação continuam FORA da varredura: três são destrutivas, e
 * uma varredura que escreve mede o efeito dela mesma sobre o próprio estado.
 */
async function fabricarFixturasParametricas({ porta, host, modo, credenciais }) {
  const origin = modo === HOSPEDADO ? `https://${host}` : `http://${host}`;
  const postar = async (caminho, corpo) => {
    const r = await pedir({ porta, host, caminho, metodo: 'POST', origin, corpo, ...credenciais });
    if (r.status >= 300) throw new Error(`fixture: POST ${caminho} -> ${r.status} ${r.corpo}`);
    return JSON.parse(r.corpo);
  };
  const buscar = async (caminho) => {
    const r = await pedir({ porta, host, caminho, ...credenciais });
    if (r.status >= 300) throw new Error(`fixture: GET ${caminho} -> ${r.status} ${r.corpo}`);
    return JSON.parse(r.corpo);
  };

  const cartao = await postar('/api/contas', {
    nome: 'Cartão da varredura', tipo: 'cartao_credito', data_saldo_inicial: '2026-01-01',
    dia_fechamento: 20, dia_vencimento: 27,
  });
  const corrente = await postar('/api/contas', {
    nome: 'Conta da varredura', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01',
    saldo_inicial_centavos: 100000,
  });
  const transacao = await postar('/api/transacoes', {
    conta_id: cartao.conta_id, data: '2026-01-05', descricao: 'Compra da varredura', valor_centavos: -1000,
  });
  await postar('/api/faturas/vincular', { conta_id: cartao.conta_id });
  const { faturas } = await buscar(`/api/faturas?conta_id=${cartao.conta_id}`);
  const parcelamento = await postar('/api/parcelamentos', {
    descricao: 'Parcelamento da varredura', valor_total_centavos: 30000, numero_parcelas: 3,
    data_primeira_parcela: '2026-01-15', conta_id: cartao.conta_id,
    chave_idempotencia: 'varredura-fixture-001',
  });
  const reconciliacao = await postar('/api/reconciliacoes', {
    conta_id: corrente.conta_id, data: '2026-01-31', saldo_informado_centavos: 100000,
  });
  const assinatura = await postar('/api/assinaturas', {
    nome: 'Assinatura da varredura', conta_id: cartao.conta_id, valor_centavos: 3990,
    periodicidade: 'mensal', dia_cobranca: 15, data_inicio: '2026-01-15',
  });
  const atendimento = await postar('/api/atendimento', {
    categoria: 'duvida', texto: 'Conversa de teste da varredura.', chave_idempotencia: randomUUID(),
  });

  const openFinance = await buscar('/api/open-finance');
  const conexoesOpenFinance = '/api/open-finance/conexoes';
  const { conexao } = await postar(conexoesOpenFinance, { instituicao_id: openFinance.instituicoes[0].id });
  const caminhoOpenFinance = conexoesOpenFinance + '/' + conexao.id;
  await postar(caminhoOpenFinance + '/consentir', { aceite: true, termo_versao: conexao.termo_versao });
  await postar(caminhoOpenFinance + '/sincronizar', {});

  return {
    '/api/atendimento/:protocolo': `/api/atendimento/${atendimento.protocolo}`,
    '/api/open-finance/conexoes/:id/transacoes': caminhoOpenFinance + '/transacoes',
    '/api/contas/:id': `/api/contas/${corrente.conta_id}`,
    '/api/transacoes/:id': `/api/transacoes/${transacao.transacao_id}`,
    '/api/faturas/:id': faturas[0] ? `/api/faturas/${faturas[0].fatura_id}` : null,
    '/api/parcelamentos/:id': `/api/parcelamentos/${parcelamento.parcelamento_id}`,
    '/api/reconciliacoes/:id': `/api/reconciliacoes/${reconciliacao.reconciliacao_id}`,
    '/api/assinaturas/:id': `/api/assinaturas/${assinatura.assinatura_id}`,
    '/api/relatorios/:nome': `/api/relatorios/${RELATORIO_VALIDO}`,
  };
}

/**
 * Visita as rotas paramétricas com id fabricado, e devolve o mesmo formato
 * de achado que a varredura sem parâmetro — mais `semFixture`, para as
 * paramétricas que a fabricação não sabe cobrir (nenhuma hoje; existe para
 * que uma rota paramétrica nova não vire cobertura silenciosa).
 */
async function varrerParametricas({ porta, host, modo, credenciais, comParametro, raiz, sonda }) {
  const mapa = await fabricarFixturasParametricas({ porta, host, modo, credenciais });
  const visitadas = [];
  const semFixture = [];
  const vazam = [];
  const respostas = [];
  for (const padrao of comParametro) {
    const caminho = mapa[padrao];
    if (!caminho) { semFixture.push(padrao); continue; }
    visitadas.push(padrao);
    const r = await pedir({ porta, host, caminho, ...credenciais });
    respostas.push({ caminho: padrao, status: r.status });
    sonda?.({ rotulo: padrao, status: r.status, corpo: r.corpo });
    if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, raiz)) vazam.push(padrao);
  }
  return { visitadas, semFixture, vazam, respostas };
}

/**
 * As rotas de MUTAÇÃO que esta varredura cobre — a extensão da Fase I
 * (`PROMPT-SAAS-FASE-I.md §5.1`), ela mesma estendida pela Fase J
 * (`PROMPT-SAAS-FASE-J.md §5.1`).
 *
 * ⚠️ O documento da Fase I chegou com uma contagem não medida: "as 47 não
 * destrutivas... 3 são destrutivas". Medido antes de escrever esta função —
 * `grep -oE "^rota\('[A-Z]+'" src/http/api.mjs | sort | uniq -c` — o real é
 * **10 `DELETE`, 40 `POST`/`PUT`** (50 no total, confirmado por
 * `rotasVarridas().naoGet`). "47 não destrutivas" e "3 destrutivas" nunca
 * foram verdade; ver ADR-0051 §1 e a armadilha 43.
 *
 * ## O que a Fase J acrescentou (13 rotas: 21 -> 34 hospedado, 33 local)
 *
 * ⚠️ Este cabeçalho dizia **14** até a Fase K, e era erro de contagem: o
 * bloco abaixo enumera 13 rotas (4 `PUT` + `POST /api/parcelamentos` + 6
 * `DELETE` de registro + o desfazimento de pagamento + `DELETE
 * /api/assinante`), e `git show d76a148` prova que a Fase I cobria 21 — 21 +
 * 13 = 34, não 35. O **14** foi contaminação do outro 14 que aparece poucas
 * linhas abaixo ("as 14 rotas restantes"): dois papéis diferentes, o mesmo
 * número, e nenhum dos dois derivado. Ver ADR-0053 §1 e a armadilha 47.
 *
 * A Fase I tinha excluído TODA rota `PUT` de registro comum
 * (`contas/:id`, `transacoes/:id`, `parcelamentos/:id`, `assinaturas/:id`),
 * `POST /api/parcelamentos` e as 10 `DELETE` inteiras — sem que o comentário
 * daquela versão desse um motivo específico para as quatro `PUT` nem para
 * `POST /api/parcelamentos`: elas simplesmente não tinham entrado. A Fase J
 * mediu isso rodando `varrerMutacoes` e contando por padrão contra a lista de
 * 40 (armadilha 44 aplicada à própria função, não só ao prompt) — e cobre
 * agora:
 *
 *   - as 4 `PUT` de registro comum, e `POST /api/parcelamentos`, com o mesmo
 *     padrão que as demais rotas de CRIAÇÃO já usavam;
 *   - 6 das 10 `DELETE` (`contas/:id`, `categorias/:id`, `transacoes/:id`,
 *     `parcelamentos/:id`, `assinaturas/:id`, `orcamentos/:id`) — cada uma
 *     sobre uma entidade DESCARTÁVEL, criada só para isto, nunca sobre as
 *     entidades que o resto da função reaproveita (armadilha 43: excluir a
 *     conta que `cartaoPagamento` ainda referencia quebraria tudo depois);
 *   - `DELETE /api/faturas/:id/pagamento`, desfazendo o mesmo pagamento que
 *     `POST /api/faturas/:id/pagamento` acabou de registrar — reaproveita a
 *     fixture existente, sem estado novo;
 *   - `DELETE /api/assinante`, só em modo HOSPEDADO, como a ÚLTIMA chamada
 *     da função: ela derruba o assinante inteiro (rule 7 — é uma das quatro
 *     operações irreversíveis), e só é segura aqui porque roda por último,
 *     sobre um assinante criado só para esta medição, dentro do mesmo
 *     diretório temporário que a varredura destrói ao final. O mecanismo
 *     (`ctx.resolvedor.fecharTenant` antes do `rmSync`) já está PROVADO por
 *     `tests/exclusao.test.mjs` neste SO — ver `ADR-0051` e o comentário da
 *     própria rota em `src/http/api.mjs`.
 *
 * ## O que a Fase L acrescentou (7 rotas: 34 -> 41 hospedado, 33 -> 40 local)
 *
 * ⚠️ A lista de exclusões abaixo era, até a Fase K, uma lista de HIPÓTESES com
 * cara de fato. A Fase L testou cada motivo em vez de herdá-lo (armadilha 45),
 * e **sete itens não sobreviveram**:
 *
 *   - as 3 de `entrada/` — o motivo herdado dizia que `confirmar/:id` e
 *     `descartar/:id` precisam de "uma ENTRADA PENDENTE que `POST
 *     /api/entrada/texto` só cria quando o texto não casa com nada". Medido:
 *     `entrada.receber` deixa a mensagem em `'pendente'` SEMPRE, exceto com
 *     `lancarDireto` ligado — que é opt-in e vem desligado. Qualquer texto
 *     serve. E `DELETE /api/entrada/aprendido/:termo`, dado por dependente de
 *     "um fluxo de aprendizado que a varredura não fabrica", só precisava de um
 *     `categoria_id` no confirmar: é ele que dispara o `aprender()`;
 *   - as 4 de `importar/` — o motivo herdado era "exigir bytes de arquivo
 *     reais". A regra 6 proíbe dado financeiro REAL, não fixture: um CSV
 *     sintético de três linhas escrito no `dirImportar` do servidor sob medição
 *     cobre `inspecionar`, `previa` e `confirmar`, e o `lote_id` que `confirmar`
 *     devolve destrava `DELETE /api/importar/lotes/:id` — que estava fora só
 *     por depender de outra rota que estava fora.
 *
 * As **9** rotas que restam (10 em LOCAL) são as que nenhum agente alcança sem
 * violar uma regra, e a lista de `coberturaMutacoes().fora` é que manda, não
 * esta prosa. Cada uma teve o corpo de sucesso examinado à mão na Fase L, e o
 * resultado está em ADR-0055 §2 — "a varredura não a visitou" e "ela não vaza"
 * são coisas diferentes, e vinham sendo lidas como a mesma desde a Fase I.
 * Ficam fora por TRÊS motivos:
 *
 *   - **chamar serviço externo de verdade** — `POST /api/stripe/webhook`
 *     (exige assinatura HMAC válida) e `POST /api/cobranca/portal` (chama
 *     `buscarStripe`; a regra 2.6 proíbe qualquer chamada real à conta LIVE).
 *     A Fase J conferiu se `criarServidor({ buscarStripe })` tornaria isto
 *     viável aqui: tornaria — mas `cobranca/portal` também exige
 *     `ctx.assinante.stripe_customer_id`, que só o webhook grava, e fabricar
 *     esse campo por fora seria medir a fixture, não a rota (armadilha 19);
 *     backlog, não implementado nesta fase;
 *   - **invalidar a própria sessão que a varredura usa** — `auth/login`,
 *     `auth/refresh`, `auth/logout`, `auth/senha`, `auth/revogar`, e também
 *     `auth/registrar` (cria um SEGUNDO dono, mudando o que está autenticado
 *     no meio da varredura); rodá-las mediria a ORDEM DE EXECUÇÃO, não a
 *     rota (armadilha 18);
 *   - **ser mantença interna que depende de estado que a varredura não pode
 *     criar** — `assinaturas/provisionar` roda pelo cron e precisa de uma
 *     assinatura VENCIDA. Fabricá-la exigiria escrever data no passado direto
 *     no banco, por fora da API: a rota passaria a medir o `UPDATE` da
 *     fixture, não a regra de provisionamento (armadilha 19).
 *
 * As **41** rotas distintas que ficam em modo hospedado (40 em LOCAL — ver
 * abaixo) são criadas e descartadas dentro do mesmo diretório temporário que
 * a varredura já destrói ao final — do mesmo jeito que
 * `fabricarFixturasParametricas` já descarta o que cria.
 */
/**
 * ⛔ As rotas que respondem `501` DE PROPÓSITO (ADR-0062), e por que elas não
 * podem derrubar a varredura nem sumir dela.
 *
 * O backup virou operação de operador (`pg_dump --schema`), e duas rotas de
 * importação liam arquivo de um diretório do servidor — que não existe entre
 * requisições numa função do Vercel. As três continuam declaradas, continuam
 * roteadas, e continuam devolvendo CORPO. Então:
 *
 *   · **derrubar a varredura** (o `throw` de `chamar` em status >= 300) faria
 *     este medidor parar de medir as ~40 mutações que vêm depois delas. Foi o
 *     que aconteceu na primeira rodada da Fase Q;
 *   · **tirá-las da lista** faria o corpo de erro delas deixar de ser
 *     escaneado, e é justamente um corpo de erro que costuma carregar caminho.
 *
 * Elas são chamadas, o corpo é escaneado, e o `501` é registrado como
 * DESLIGADA em vez de falha.
 *
 * ✅ **As três de `importar/` SAÍRAM daqui na Fase R** (R.3), quando a
 * importação voltou por `POST /api/importar/upload`. Elas responderam `501` da
 * Fase L à Fase Q; a partir de agora um `501` nelas é REGRESSÃO, e a varredura
 * derruba — que é exatamente o ponto de a lista ser fechada.
 *
 * ⛔ `POST /api/backup` FICA, e não é esquecimento: ela continua 501 por
 * decisão própria e permanente (o backup é operação de operador, `pg_dump`, e
 * não de rota). Ver o cabeçalho dela em `http/api.mjs`.
 */
const DESLIGADAS_ADR_0062 = new Set([
  'POST /api/backup',
]);

async function varrerMutacoes({ porta, host, modo, credenciais, raiz, sonda, dirImportar }) {
  const origin = modo === HOSPEDADO ? `https://${host}` : `http://${host}`;
  const visitadas = [];
  const vazam = [];
  const respostas = [];
  const desligadas = [];

  /**
   * Chama a rota e MEDE a mesma resposta que ela devolveria a um cliente —
   * fabricar e escanear em passos separados criaria dupla-execução (a
   * primeira versão desta função tinha esse defeito: `POST /api/categorias`
   * rodava uma vez para "preparar a fixture" e de novo para "escanear",
   * colidindo com a restrição de nome único na segunda chamada). Aqui a
   * chamada única É a fixture E a medição.
   */
  const chamar = async (padrao, caminho, corpo, metodo = 'POST') => {
    const r = await pedir({ porta, host, caminho, metodo, origin, corpo, ...credenciais });
    visitadas.push(padrao);
    respostas.push({ padrao, status: r.status });
    sonda?.({ rotulo: padrao, status: r.status, corpo: r.corpo });
    if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, raiz)) vazam.push(padrao);
    // ⛔ O corpo da DESLIGADA é escaneado como o de qualquer outra — ver
    // `DESLIGADAS_ADR_0062`. O que muda é que ela não derruba a varredura.
    if (r.status === 501 && DESLIGADAS_ADR_0062.has(padrao)) {
      if (contemCaminho(r.corpo, raiz)) vazam.push(padrao);
      desligadas.push(padrao);
      return null;
    }
    if (r.status >= 300) throw new Error(`varredura de mutação: ${metodo} ${caminho} -> ${r.status} ${r.corpo}`);
    return r.corpo ? JSON.parse(r.corpo) : null;
  };

  /**
   * O mesmo que `chamar`, para corpo que não é JSON.
   *
   * ⚠️ Só o upload precisa dele, e ele existe separado em vez de `chamar` ganhar
   * um `if`: a medição do corpo da RESPOSTA é idêntica nos dois, e o que muda é
   * só como o corpo da REQUISIÇÃO viaja.
   */
  const chamarCru = async (padrao, caminho, { corpo, tipo }) => {
    const r = await pedir({ porta, host, caminho, metodo: 'POST', origin, corpoCru: corpo, tipo, ...credenciais });
    visitadas.push(padrao);
    respostas.push({ padrao, status: r.status });
    sonda?.({ rotulo: padrao, status: r.status, corpo: r.corpo });
    if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, raiz)) vazam.push(padrao);
    if (r.status >= 300) throw new Error(`varredura de mutação: POST ${caminho} -> ${r.status} ${r.corpo}`);
    return r.corpo ? JSON.parse(r.corpo) : null;
  };
  const buscar = async (caminho) => {
    const r = await pedir({ porta, host, caminho, ...credenciais });
    if (r.status >= 300) throw new Error(`varredura de mutação: GET ${caminho} -> ${r.status} ${r.corpo}`);
    return JSON.parse(r.corpo);
  };

  await chamar('PUT /api/auth/idioma', '/api/auth/idioma', { idioma: 'en-US' }, 'PUT');
  const atendimento = await chamar('POST /api/atendimento', '/api/atendimento', {
    categoria: 'duvida', texto: 'Conversa de teste da varredura.', chave_idempotencia: randomUUID(),
  });
  const conversa = `/api/atendimento/${atendimento.protocolo}`;
  await chamar('POST /api/atendimento/:protocolo', conversa, {
    texto: 'Complemento de teste.', chave_idempotencia: randomUUID(),
  });
  await chamar('POST /api/atendimento/:protocolo/encerrar', `${conversa}/encerrar`, {});
  await chamar('POST /api/atendimento/:protocolo/avaliacao', `${conversa}/avaliacao`, { nota: 5 });

  const openFinance = await buscar('/api/open-finance');
  const conexoesOpenFinance = '/api/open-finance/conexoes';
  const { conexao } = await chamar('POST ' + conexoesOpenFinance, conexoesOpenFinance,
    { instituicao_id: openFinance.instituicoes[0].id });
  const caminhoOpenFinance = conexoesOpenFinance + '/' + conexao.id;
  await chamar('POST ' + conexoesOpenFinance + '/:id/consentir', caminhoOpenFinance + '/consentir',
    { aceite: true, termo_versao: conexao.termo_versao });
  await chamar('POST ' + conexoesOpenFinance + '/:id/sincronizar', caminhoOpenFinance + '/sincronizar', {});
  await chamar('POST ' + conexoesOpenFinance + '/:id/revogar', caminhoOpenFinance + '/revogar', {});

  const categoria = await chamar('POST /api/categorias', '/api/categorias',
    { nome: 'Categoria da varredura', tipo: 'despesa' });
  await chamar('PUT /api/categorias/:id', `/api/categorias/${categoria.categoria_id}`,
    { nome: 'Categoria da varredura (editada)', tipo: 'despesa' }, 'PUT');
  await chamar('PUT /api/configuracoes/:chave', '/api/configuracoes/moeda_padrao', { valor: 'BRL' }, 'PUT');
  await chamar('PUT /api/orcamentos', '/api/orcamentos',
    { mes: '2026-01', categoria_id: categoria.categoria_id, valor_centavos: 50000 }, 'PUT');
  await chamar('POST /api/orcamentos/copiar', '/api/orcamentos/copiar', { de: '2026-01', para: '2026-02' });

  const contaCorrente = await chamar('POST /api/contas', '/api/contas', {
    nome: 'Conta da varredura de mutação', tipo: 'conta_corrente',
    data_saldo_inicial: '2026-01-01', saldo_inicial_centavos: 200000,
  });
  const cartaoPagamento = await chamar('POST /api/contas', '/api/contas', {
    nome: 'Cartão da varredura de pagamento', tipo: 'cartao_credito',
    data_saldo_inicial: '2026-01-01', dia_fechamento: 20, dia_vencimento: 27,
  });
  const cartaoParcelar = await chamar('POST /api/contas', '/api/contas', {
    nome: 'Cartão da varredura de parcelamento', tipo: 'cartao_credito',
    data_saldo_inicial: '2026-01-01', dia_fechamento: 20, dia_vencimento: 27,
  });

  await chamar('POST /api/transacoes', '/api/transacoes', {
    conta_id: cartaoPagamento.conta_id, data: '2026-01-05', descricao: 'Compra a pagar', valor_centavos: -5000,
  });
  await chamar('POST /api/faturas/vincular', '/api/faturas/vincular', { conta_id: cartaoPagamento.conta_id });
  const { faturas } = await buscar(`/api/faturas?conta_id=${cartaoPagamento.conta_id}`);
  await chamar('POST /api/faturas/:id/pagamento', `/api/faturas/${faturas[0].fatura_id}/pagamento`, {
    conta_origem_id: contaCorrente.conta_id, data: '2026-01-27', metodo: 'boleto',
  });
  // Desfaz o mesmo pagamento — reaproveita a fixture, sem estado novo (Fase J).
  await chamar('DELETE /api/faturas/:id/pagamento', `/api/faturas/${faturas[0].fatura_id}/pagamento`, undefined, 'DELETE');

  const compraParcelavel = await chamar('POST /api/transacoes', '/api/transacoes', {
    conta_id: cartaoParcelar.conta_id, data: '2026-01-05', descricao: 'Compra parcelável', valor_centavos: -3000,
  });
  await chamar('POST /api/transacoes/:id/parcelar', `/api/transacoes/${compraParcelavel.transacao_id}/parcelar`,
    { numero_parcelas: 3, chave_idempotencia: 'varredura-conversao-001' });

  const transacaoLote = await chamar('POST /api/transacoes', '/api/transacoes', {
    conta_id: contaCorrente.conta_id, data: '2026-01-06', descricao: 'Lote', valor_centavos: -500,
  });
  await chamar('POST /api/transacoes/lote', '/api/transacoes/lote',
    { ids: [transacaoLote.transacao_id], mudancas: { descricao: 'Lote editado' } });

  await chamar('POST /api/reconciliacoes/analisar', '/api/reconciliacoes/analisar',
    { conta_id: contaCorrente.conta_id, data: '2026-01-31', saldo_informado_centavos: 200000 });
  const reconciliacao = await chamar('POST /api/reconciliacoes', '/api/reconciliacoes', {
    conta_id: contaCorrente.conta_id, data: '2026-01-31', saldo_informado_centavos: 200000,
  });
  await chamar('POST /api/reconciliacoes/:id/resolver', `/api/reconciliacoes/${reconciliacao.reconciliacao_id}/resolver`,
    { modo: 'ignorar' });

  const assinatura = await chamar('POST /api/assinaturas', '/api/assinaturas', {
    nome: 'Assinatura da varredura de mutação', conta_id: contaCorrente.conta_id, valor_centavos: 1990,
    periodicidade: 'mensal', dia_cobranca: 10, data_inicio: '2026-01-10',
  });
  const transacaoAssinatura = await chamar('POST /api/transacoes', '/api/transacoes', {
    conta_id: contaCorrente.conta_id, data: '2026-01-10', descricao: 'Assinatura mensal', valor_centavos: -1990,
  });
  await chamar('POST /api/assinaturas/:id/vincular', `/api/assinaturas/${assinatura.assinatura_id}/vincular`,
    { transacao_id: transacaoAssinatura.transacao_id });
  await chamar('POST /api/assinaturas/desvincular', '/api/assinaturas/desvincular',
    { transacao_id: transacaoAssinatura.transacao_id });

  await chamar('POST /api/entrada/texto', '/api/entrada/texto',
    { origem_msg_id: 'varredura-1', canal: 'telegram', texto: 'compra de 20 no mercado' });

  await chamar('POST /api/importar/perfis', '/api/importar/perfis', {
    nome: 'Perfil da varredura', formato: 'csv_conta', delimitador: ',', mapeamento: {},
    tem_cabecalho: true, formato_data: 'DD/MM/YYYY', encoding: 'utf-8', assinatura: 'assinatura-scan',
  });

  await chamar('POST /api/backup', '/api/backup');
  await chamar('POST /api/exportar', '/api/exportar');

  /**
   * ⛔ Extensão da Fase J (`PROMPT-SAAS-FASE-J.md §5.1`): as 4 `PUT` de
   * registro comum, `POST /api/parcelamentos`, e 6 das 10 `DELETE` — todas
   * sobre entidades DESCARTÁVEIS, criadas só para isto. Nunca sobre
   * `contaCorrente`, `cartaoPagamento`, `cartaoParcelar` ou `categoria`: essas
   * são reaproveitadas por chamadas ANTERIORES nesta mesma função, e excluí-
   * -las agora quebraria a varredura, não mediria ela (armadilha 43).
   */
  const contaDescartavel = await chamar('POST /api/contas', '/api/contas', {
    nome: 'Conta descartável da varredura', tipo: 'conta_corrente',
    data_saldo_inicial: '2026-01-01', saldo_inicial_centavos: 500,
  });
  await chamar('PUT /api/contas/:id', `/api/contas/${contaDescartavel.conta_id}`, {
    nome: 'Conta descartável da varredura (editada)', tipo: 'conta_corrente',
    data_saldo_inicial: '2026-01-01', saldo_inicial_centavos: 500,
  }, 'PUT');

  const transacaoDescartavel = await chamar('POST /api/transacoes', '/api/transacoes', {
    conta_id: contaDescartavel.conta_id, data: '2026-01-08', descricao: 'Lançamento descartável', valor_centavos: -200,
  });
  await chamar('PUT /api/transacoes/:id', `/api/transacoes/${transacaoDescartavel.transacao_id}`, {
    conta_id: contaDescartavel.conta_id, data: '2026-01-08', descricao: 'Lançamento descartável (editado)', valor_centavos: -200,
  }, 'PUT');
  // Excluída ANTES da conta: `contas.excluir` recusa conta com lançamento.
  await chamar('DELETE /api/transacoes/:id', `/api/transacoes/${transacaoDescartavel.transacao_id}`, undefined, 'DELETE');

  const assinaturaDescartavel = await chamar('POST /api/assinaturas', '/api/assinaturas', {
    nome: 'Assinatura descartável da varredura', conta_id: contaDescartavel.conta_id, valor_centavos: 500,
    periodicidade: 'mensal', dia_cobranca: 5, data_inicio: '2026-01-05',
  });
  await chamar('PUT /api/assinaturas/:id', `/api/assinaturas/${assinaturaDescartavel.assinatura_id}`, {
    nome: 'Assinatura descartável da varredura (editada)', conta_id: contaDescartavel.conta_id, valor_centavos: 500,
    periodicidade: 'mensal', dia_cobranca: 5, data_inicio: '2026-01-05',
  }, 'PUT');
  await chamar('DELETE /api/assinaturas/:id', `/api/assinaturas/${assinaturaDescartavel.assinatura_id}`, undefined, 'DELETE');

  const parcelamentoDescartavel = await chamar('POST /api/parcelamentos', '/api/parcelamentos', {
    descricao: 'Parcelamento descartável da varredura', valor_total_centavos: 9000, numero_parcelas: 3,
    data_primeira_parcela: '2026-01-20', conta_id: contaDescartavel.conta_id,
    chave_idempotencia: 'varredura-descartavel-001',
  });
  await chamar('PUT /api/parcelamentos/:id', `/api/parcelamentos/${parcelamentoDescartavel.parcelamento_id}`,
    { descricao: 'Parcelamento descartável da varredura (editado)' }, 'PUT');
  // `parcelamentos.excluir` também apaga as transações das parcelas — a conta
  // fica de novo sem lançamento nenhum, e pode ser excluída ao final.
  await chamar('DELETE /api/parcelamentos/:id', `/api/parcelamentos/${parcelamentoDescartavel.parcelamento_id}`, undefined, 'DELETE');

  // Conta descartável sem lançamento nenhum: agora sim pode ser excluída.
  await chamar('DELETE /api/contas/:id', `/api/contas/${contaDescartavel.conta_id}`, undefined, 'DELETE');

  const categoriaDescartavel = await chamar('POST /api/categorias', '/api/categorias', {
    nome: 'Categoria descartável da varredura', tipo: 'despesa',
  });
  // Reaproveita o padrão de `PUT /api/orcamentos` (já contado) para conseguir
  // o `orcamento_id` a excluir — `orcamentos.excluir` exige categoria de
  // despesa VÁLIDA, então o orçamento tem de sair ANTES da categoria.
  const orcamentoDescartavel = await chamar('PUT /api/orcamentos', '/api/orcamentos',
    { mes: '2026-03', categoria_id: categoriaDescartavel.categoria_id, valor_centavos: 10000 }, 'PUT');
  await chamar('DELETE /api/orcamentos/:id', `/api/orcamentos/${orcamentoDescartavel.orcamento_id}`, undefined, 'DELETE');
  await chamar('DELETE /api/categorias/:id', `/api/categorias/${categoriaDescartavel.categoria_id}`, undefined, 'DELETE');

  // -------------------------------------------------------------------------
  // Fase L: as sete rotas que a lista de exclusões herdada dava por inviáveis.
  //
  // ⚠️ A lista de motivos das Fases I/J era HIPÓTESE, não medição (armadilha
  // 45), e sete dos itens dela não sobreviveram ao teste. As três de
  // `entrada/` e as quatro de `importar/` têm, sim, fixture honesta — e ela é
  // construída aqui pelo MESMO caminho que um usuário percorreria na tela.
  // -------------------------------------------------------------------------

  /**
   * As três rotas de `entrada/`.
   *
   * A exclusão herdada dizia que `confirmar/:id` e `descartar/:id` precisam de
   * "uma ENTRADA PENDENTE que `POST /api/entrada/texto` só cria quando o texto
   * não casa com nada". Medido em 19/08/2026: `entrada.receber` deixa a
   * mensagem em `'pendente'` SEMPRE, a menos que `lancarDireto` esteja ligado
   * — e ele é opt-in, desligado por default (`src/dominio/entrada.mjs`, o bloco
   * `podeLancarSozinho`). Não é preciso texto que "não case com nada": qualquer
   * texto serve, e a fixture é uma chamada à rota que a varredura JÁ faz.
   *
   * ⚠️ O rótulo de `POST /api/entrada/texto` é reaproveitado, não inventado: a
   * chamada é nova, a rota já estava contada, e um rótulo novo para ela infla o
   * denominador sem cobrir nada (armadilha 46).
   */
  const paraConfirmar = await chamar('POST /api/entrada/texto', '/api/entrada/texto',
    { texto: 'mercado da varredura 89,90' });
  const paraDescartar = await chamar('POST /api/entrada/texto', '/api/entrada/texto',
    { texto: 'padaria da varredura 12,30' });

  /**
   * Confirmar com `categoria_id` é o que APRENDE o termo
   * (`entrada.confirmar` -> `aprender(db, { termo: normalizar(descricao) })`),
   * e é por isso que esta chamada tem de vir antes da exclusão do aprendido.
   * A exclusão herdada dizia que `DELETE /api/entrada/aprendido/:termo`
   * "precisa do fluxo de aprendizado do assistente, que a varredura não
   * fabrica" — fabrica: é este `categoria_id`.
   */
  await chamar('POST /api/entrada/confirmar/:id', `/api/entrada/confirmar/${paraConfirmar.entrada_id}`, {
    valor_centavos: -8990, conta_id: contaCorrente.conta_id, categoria_id: categoria.categoria_id,
    data: '2026-01-09', descricao: 'Mercado da varredura',
  });
  await chamar('POST /api/entrada/descartar/:id', `/api/entrada/descartar/${paraDescartar.entrada_id}`, undefined);

  /**
   * O termo a esquecer é LIDO do app, nunca adivinhado: `normalizar()` é
   * detalhe interno de `categorizar.mjs`, e reimplementá-lo aqui seria uma
   * segunda cópia dele, errada na primeira vez que a original mudasse
   * (armadilha 24).
   */
  const { termos } = await buscar('/api/entrada/aprendido');
  if (termos.length > 0) {
    await chamar('DELETE /api/entrada/aprendido/:termo',
      `/api/entrada/aprendido/${encodeURIComponent(termos[0].termo)}`, undefined, 'DELETE');
  }

  /**
   * O CICLO INTEIRO DE IMPORTAÇÃO — agora com cinco rotas, e sem disco.
   *
   * ⛔ O que mudou na Fase R: o arquivo era escrito no `dirImportar` do servidor
   * sob medição e endereçado por NOME. Não há mais diretório — os bytes sobem
   * por `POST /api/importar/upload`, em `multipart/form-data` de verdade, e daí
   * em diante o ciclo é endereçado por **id**.
   *
   * ⚠️ Isso não é só uma rota a mais na conta: é a única rota deste app que
   * recebe multipart, e ela roda ANTES de o conteúdo ser interpretado. Uma
   * varredura que a pulasse deixaria sem medir justamente o corpo mais fácil de
   * vazar caminho.
   *
   * A fixture continua sintética (regra 6 proíbe dado financeiro REAL, não
   * fixture), e `confirmar` continua alimentado pelo que `previa` devolveu —
   * montar `hash_arquivo` e `hash_dedupe` à mão aqui seria reimplementar o
   * dedupe e medir a fixture, não a rota (armadilha 19).
   */
  {
    const ARQUIVO = 'extrato-da-varredura.csv';
    const CSV = 'Data;Histórico;Valor (R$)\n'
      + '03/08/2026;MERCADO SINTETICO;-89,90\n'
      + '05/08/2026;SALARIO SINTETICO;5.000,00\n'
      + '10/08/2026;PIX SINTETICO;-150,55\n';

    const enviado = await chamarCru(
      'POST /api/importar/upload', '/api/importar/upload',
      montarMultipart({ arquivos: [{ campo: 'arquivo', nome: ARQUIVO, tipo: 'text/csv', conteudo: CSV }] }),
    );

    const inspecao = await chamar('POST /api/importar/inspecionar', '/api/importar/inspecionar',
      { arquivo_id: enviado.arquivo_id, delimitador: ';', tem_cabecalho: true });

    const previa = await chamar('POST /api/importar/previa', '/api/importar/previa', {
      arquivo_id: enviado.arquivo_id, conta_id: contaCorrente.conta_id, formato: 'csv_conta',
      mapeamento: inspecao.mapeamento, tem_cabecalho: true, delimitador: ';',
    });

    const lote = await chamar('POST /api/importar/confirmar', '/api/importar/confirmar', {
      arquivo: ARQUIVO, formato: 'csv_conta', conta_id: contaCorrente.conta_id,
      bytes: previa.bytes, hash_arquivo: previa.hash_arquivo,
      itens: previa.itens,
      hashes_aceitos: previa.itens.filter((i) => i.situacao === 'nova').map((i) => i.hash_dedupe),
      observacao: 'lote da varredura de vazamento',
    });

    // Desfaz o mesmo lote que acabou de entrar — reaproveita a fixture, e
    // deixa o banco da medição como estava (Fase L).
    await chamar('DELETE /api/importar/lotes/:id', `/api/importar/lotes/${lote.lote_id}`, undefined, 'DELETE');
  }

  /**
   * `DELETE /api/assinante` — só em modo HOSPEDADO (a rota exige
   * `ctx.registro`/`ctx.assinante`, que não existem em LOCAL), e por ÚLTIMO:
   * ela derruba o assinante inteiro, e nenhuma chamada depois dela usaria um
   * token ainda válido. É uma das quatro operações irreversíveis da regra 7,
   * seguro aqui só porque o assinante inteiro é descartável — criado só para
   * esta medição, dentro do `dirTemp` que a varredura já destrói ao final.
   */
  if (modo === HOSPEDADO) {
    await chamar('DELETE /api/assinante', '/api/assinante',
      { confirmacao: CONFIRMACAO_EXCLUSAO, tenant: host.split('.')[0] }, 'DELETE');
  }

  return { visitadas, vazam, respostas, desligadas };
}

/**
 * Sobe um servidor no modo pedido, varre, e devolve o achado.
 *
 * O `modo` é parâmetro porque a resposta certa NÃO é a mesma nos dois: em modo
 * local o caminho é informação legítima ao dono, que tem o disco na mão
 * (ADR-0049 §1). Uma medição que só olhasse o modo hospedado não conseguiria
 * distinguir "foi corrigido" de "foi removido de todo mundo".
 */
export async function varrer({ sonda } = {}) {
  return varrerHospedado(sonda);
}

async function varrerHospedado(sonda) {
  const app = await montarHospedado({ prefixo: 'financas-caminhos-', openFinanceFicticio: true });
  try {
    const { visitadas, comParametro, naoGet } = rotasVarridas();
    const vazam = [];
    const respostas = [];
    for (const caminho of visitadas) {
      const r = await pedir({ porta: app.porta, caminho, host: app.host, access: app.access });
      respostas.push({ caminho, status: r.status });
      sonda?.({ rotulo: `GET ${caminho}`, status: r.status, corpo: r.corpo });
      if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, app.dirTemp)) vazam.push(caminho);
    }
    const parametricas = await varrerParametricas({
      porta: app.porta, host: app.host, modo: app.modo, credenciais: { access: app.access },
      comParametro, raiz: app.dirTemp, sonda,
    });
    const mutacoes = await varrerMutacoes({
      porta: app.porta, host: app.host, modo: app.modo, credenciais: { access: app.access },
      raiz: app.dirTemp, sonda,
      // O `dirImportar` do ASSINANTE, não o do servidor de plataforma: em modo
      // hospedado quem responde é o banco resolvido pelo `Host`, e escrever no
      // `base-importar` faria a rota não achar o arquivo.
      dirImportar: app.doTenant.dirImportar,
    });
    return {
      modo: app.modo,
      raiz: app.dirTemp,
      visitadas,
      comParametro,
      naoGet,
      respostas,
      vazam,
      parametricas,
      mutacoes,
    };
  } finally {
    await app.derrubar();
  }
}

async function principal() {
  {
    const r = await varrer();
    const ok2xx = r.respostas.filter((x) => x.status >= 200 && x.status < 300).length;
    console.log(`rotas declaradas em api.mjs: ${ROTAS.length}`);
    console.log(`  GET sem parâmetro (VARRIDAS): ${r.visitadas.length}`);
    console.log(`  GET com :parâmetro (VARRIDAS com id fabricado): ${r.parametricas.visitadas.length}`);
    if (r.parametricas.semFixture.length > 0) {
      console.log(`  GET com :parâmetro SEM fixture (NÃO varridas): ${r.parametricas.semFixture.join(', ')}`);
    }
    const cob = coberturaMutacoes(r.mutacoes.visitadas);
    console.log(`  não-GET com mutação sintética (VARRIDAS, ${cob.chamadas} chamadas): ${cob.cobertas} de ${cob.total}`);
    console.log(`      dos quais POST/PUT: ${cob.escritaCobertas} de ${cob.escritaTotal}`);
    console.log(`      dos quais DELETE:   ${cob.exclusaoCobertas} de ${cob.exclusaoTotal}`);
    console.log(`  não-GET restantes (NÃO varridas, ver varrerMutacoes): ${cob.fora.length}`);
    for (const c of cob.fora) console.log(`      fora: ${c}`);
    if (cob.fantasmas.length > 0) {
      console.log(`  ⚠️ RÓTULOS que não casam com rota real (armadilha 46): ${cob.fantasmas.join(', ')}`);
    }
    if (r.mutacoes.desligadas.length > 0) {
      console.log(`  DESLIGADAS por decisão (501, ADR-0062): ${r.mutacoes.desligadas.join(', ')}`);
    }
    console.log(`respostas 2xx entre as varridas: ${ok2xx}`);
    const totalVazam = r.vazam.length + r.parametricas.vazam.length + r.mutacoes.vazam.length;
    console.log(`rotas que devolvem o CAMINHO ABSOLUTO do volume: ${totalVazam}`);
    for (const c of r.vazam) console.log(`  - ${c}`);
    for (const c of r.parametricas.vazam) console.log(`  - ${c} (paramétrica)`);
    for (const c of r.mutacoes.vazam) console.log(`  - ${c} (mutação)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-caminhos-resposta.mjs')) {
  principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
