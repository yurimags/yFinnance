/**
 * rotas.mjs — roteamento HTTP.
 *
 * Os arquivos do frontend são servidos por um MAPA EXPLÍCITO de caminho para
 * arquivo, não por resolução de caminho a partir da URL. Isso elimina por
 * construção a classe inteira de path traversal (secao 3.2): não existe
 * caminho arbitrário a percorrer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  avaliar, identificar, segredoConfere, tokenDeAdmin,
  cabecalhosDeDados, cabecalhosDeDocumento, METODOS_DE_MUTACAO,
} from './seguranca.mjs';
import { ROTAS, compilarRotas } from './api.mjs';
import { habilitado as telegramVinculado } from '../dominio/telegram-vinculo.mjs';
import { quantosUsuarios, verificarAccess, sessaoDeAccessAtiva } from '../dominio/auth.mjs';
import { RETORNO_GOOGLE } from '../integracoes/google-oidc.mjs';
import { INICIO_GOOGLE_DESKTOP, destinoGoogleDesktopValido } from './google.mjs';
import { verificarSessao } from '../dominio/admin.mjs';
import { temAcesso, retencaoVencida, RETENCAO_DIAS, limitesDoPlano, porTenant } from '../core/assinantes.mjs';
import { ErroDeAssinante } from './tenants.mjs';
import * as log from '../core/log.mjs';
import { FORMA_TENANT } from '../core/tenant.mjs';

compilarRotas();

const DIR_WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const ESTATICOS = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/index.html', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/privacidade.html', { arquivo: 'privacidade.html', tipo: 'text/html; charset=utf-8' }],
  /**
   * O painel de administração é um DOCUMENTO PRÓPRIO, e não uma tela do app.
   *
   * Duas razões, e nenhuma é organização de arquivos. A primeira é que ele não
   * compartilha sessão nenhuma com o app do titular — `app.js` renova access
   * token e fala de contas e lançamentos, e nada disso existe aqui. A segunda é
   * que servi-lo pelo mesmo `index.html` faria o código do painel viajar para o
   * navegador de todo cliente, em toda visita, para nunca ser usado.
   *
   * ⚠️ Ser servido não é ser autorizado: `admin.html` é um arquivo estático sem
   * dado nenhum dentro, e cada uma das rotas que ele chama exige a sessão de
   * admin. Esconder o HTML não protegeria nada e daria a impressão de que sim.
   */
  ['/admin', { arquivo: 'admin.html', tipo: 'text/html; charset=utf-8' }],
  ['/admin.html', { arquivo: 'admin.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
  ['/fontes.css', { arquivo: 'fontes.css', tipo: 'text/css; charset=utf-8' }],
  ['/favicon.svg', { arquivo: 'favicon.svg', tipo: 'image/svg+xml' }],
  ['/google-g.png', { arquivo: 'google-g.png', tipo: 'image/png' }],
  ['/manifest.webmanifest', { arquivo: 'manifest.webmanifest', tipo: 'application/manifest+json' }],
  ['/icone-192.png', { arquivo: 'icone-192.png', tipo: 'image/png' }],
  ['/icone-512.png', { arquivo: 'icone-512.png', tipo: 'image/png' }],
]);

for (const [nome, tipo] of [
  ['base.css', 'text/css; charset=utf-8'],
  ['privacidade.css', 'text/css; charset=utf-8'],
  ['periodo.js', 'text/javascript; charset=utf-8'],
  ['idioma.js', 'text/javascript; charset=utf-8'],
  ['diagnosticos-importacao.js', 'text/javascript; charset=utf-8'],
  ['auditoria-dados.js', 'text/javascript; charset=utf-8'],
  ['tema.js', 'text/javascript; charset=utf-8'],
  ['pecas.js', 'text/javascript; charset=utf-8'],
  ['pecas.css', 'text/css; charset=utf-8'],
  ['lancamentos-dados.js', 'text/javascript; charset=utf-8'],
  ['lancamentos.js', 'text/javascript; charset=utf-8'],
  ['lancamentos.css', 'text/css; charset=utf-8'],
  ['conferir.js', 'text/javascript; charset=utf-8'],
  ['planos.js', 'text/javascript; charset=utf-8'],
  ['planos-dados.js', 'text/javascript; charset=utf-8'],
  ['planos.css', 'text/css; charset=utf-8'],
  ['mais.js', 'text/javascript; charset=utf-8'],
  ['mais.css', 'text/css; charset=utf-8'],
  ['open-finance.js', 'text/javascript; charset=utf-8'],
  ['open-finance.css', 'text/css; charset=utf-8'],
  ['primeiro-acesso.js', 'text/javascript; charset=utf-8'],
  ['primeiro-acesso.css', 'text/css; charset=utf-8'],
  ['resumo-dados.js', 'text/javascript; charset=utf-8'],
  ['resumo.js', 'text/javascript; charset=utf-8'],
  ['desktop-windows.js', 'text/javascript; charset=utf-8'],
  ['resumo.css', 'text/css; charset=utf-8'],
  ['motion-interface.js', 'text/javascript; charset=utf-8'],
  ['motion-slider.js', 'text/javascript; charset=utf-8'],
  ['motion-cifras.js', 'text/javascript; charset=utf-8'],
  ['motion-cartoes.js', 'text/javascript; charset=utf-8'],
  ['motion-abas.js', 'text/javascript; charset=utf-8'],
  ['motion-periodo.js', 'text/javascript; charset=utf-8'],
  ['motion-interface.css', 'text/css; charset=utf-8'],
  ['motion-periodo.css', 'text/css; charset=utf-8'],
  ['lancamento-estado.js', 'text/javascript; charset=utf-8'],
  ['lancamentos-canal.js', 'text/javascript; charset=utf-8'],
  ['envio-idempotente.js', 'text/javascript; charset=utf-8'],
  ['renovacao-sessao.js', 'text/javascript; charset=utf-8'],
  ['lancamento.js', 'text/javascript; charset=utf-8'],
  ['lancamento.css', 'text/css; charset=utf-8'],
  ['casca.js', 'text/javascript; charset=utf-8'],
  ['casca.css', 'text/css; charset=utf-8'],
  ['ponte.css', 'text/css; charset=utf-8'],
  ['telas.js', 'text/javascript; charset=utf-8'],
  ['admin.js', 'text/javascript; charset=utf-8'],
  ['admin-dados.js', 'text/javascript; charset=utf-8'],
  ['admin-uso.js', 'text/javascript; charset=utf-8'],
  ['admin.css', 'text/css; charset=utf-8'],
  ['atendimento.js', 'text/javascript; charset=utf-8'],
  ['atendimento.css', 'text/css; charset=utf-8'],
  ['componentes.js', 'text/javascript; charset=utf-8'],
  ['formato.js', 'text/javascript; charset=utf-8'],
  ['agregar.js', 'text/javascript; charset=utf-8'],
]) {
  ESTATICOS.set(`/${nome}`, { arquivo: nome, tipo });
}

ESTATICOS.set('/vendor/motion-15.0.1.js', { arquivo: 'vendor/motion-15.0.1.js', tipo: 'text/javascript; charset=utf-8' });

/**
 * As fontes da identidade, hospedadas aqui (OFL 1.1 — ver `vendor/LICENCAS.md`).
 *
 * A lista é DERIVADA do diretório, e não escrita à mão, porque são 14 arquivos
 * gerados por `infra/baixar-fontes.mjs` — repetir os nomes aqui criaria a
 * segunda fonte que envelhece na primeira vez que um peso for acrescentado.
 *
 * Isso NÃO reabre o path traversal que o mapa explícito fecha: a leitura do
 * diretório acontece uma vez, na subida, e o que entra no mapa são as chaves
 * fixas resultantes. Nenhum caminho vem da URL. O filtro por extensão é a
 * segunda guarda — um arquivo solto ali não vira rota.
 */
for (const nome of fs.readdirSync(path.join(DIR_WEB, 'fontes')).filter((n) => n.endsWith('.woff2'))) {
  ESTATICOS.set(`/fontes/${nome}`, { arquivo: `fontes/${nome}`, tipo: 'font/woff2' });
}

/**
 * Rotas que dispensam token de inicialização.
 *
 * O healthcheck, que não revela nada, e as de autenticação — que não podem
 * exigir estar autenticado para autenticar. Elas têm proteção própria: senha,
 * refresh token e o freio de tentativas em `auth.mjs`.
 *
 * ⚠️ ACRESCENTAR UMA LINHA AQUI TORNA UMA ROTA PÚBLICA. O desenho nega por
 * default, então esta lista é a única superfície pública do app — e até a
 * `T-A.1` ela era privada, não exportada, e NENHUM teste afirmava quem estava
 * dentro. Era barreira sem portão: a suíte inteira ficava verde com uma rota de
 * dados acrescentada aqui.
 *
 * Por isso ela é exportada: `tests/allowlist.test.mjs` crava a pertinência
 * exata e prova o recíproco (toda rota de fora exige credencial). Mudar este
 * conjunto é decisão de segurança e exige ADR — o teste vai reprovar, e a
 * reprovação é o portão funcionando, não um teste a amansar.
 */
const WEBHOOKS_META = ['/api/whatsapp/webhook', '/api/instagram/webhook'];

export const SEM_TOKEN = new Set([
  ...WEBHOOKS_META,
  '/api/saude',
  '/api/auth/estado',
  '/api/auth/registrar',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  /**
   * O webhook do Stripe (ADR-0042). Entra aqui porque nenhuma credencial deste
   * app pode chegar ao Stripe — o que ele apresenta é uma assinatura HMAC do
   * corpo, conferida na própria rota, com janela de replay de 300 s.
   *
   * ⚠️ Acrescentar esta linha FEZ `tests/allowlist.test.mjs` REPROVAR, e a
   * reprovação era o portão funcionando. A lista de lá foi atualizada JUNTO com
   * o ADR, nunca antes dele — é o §5.3 do prompt da Fase C.
   */
  '/api/stripe/webhook',
  /**
   * O webhook do Telegram (S.3 da Fase S). Entra aqui pela mesma razão do
   * anterior, e com o mesmo preço pago: quem chama é um servidor de terceiro,
   * que não tem sessão nossa, e o que ele apresenta é o `secret_token`
   * registrado no `setWebhook` — conferido na própria rota, em tempo constante.
   *
   * ⚠️ Acrescentar esta linha FAZ `tests/allowlist.test.mjs` REPROVAR até a
   * lista de lá ser atualizada, e a reprovação é o portão funcionando. A regra
   * é a mesma do webhook do Stripe: a lista muda JUNTO com o ADR, nunca antes.
   *
   * ⛔ Ela NÃO entra em `PLATAFORMA`. A diferença importa: o webhook do Stripe
   * não pertence a assinante nenhum e escreve no registro; este escreve na
   * CAIXA DE ENTRADA do dono, isto é, no banco de um assinante. Ele existe só
   * no modo de um assinante por processo, e a própria rota responde 404 quando
   * há resolvedor.
   */
  '/api/telegram/webhook',
]);

const ehRotaDeAuth = (caminho) => caminho.startsWith('/api/auth/');

/**
 * Os únicos caminhos que um servidor HOSPEDADO e sem dono cadastrado atende.
 *
 * Subconjunto estrito de `SEM_TOKEN`: `login`, `refresh` e `logout` ficam de
 * fora porque, sem conta, não há o que autenticar, renovar ou encerrar — e
 * mantê-los abertos daria superfície de graça.
 *
 * ⚠️ Exportado pelo mesmo motivo de `SEM_TOKEN`, e com o mesmo aviso: mudar
 * este conjunto é decisão de segurança e exige ADR. Ele governa a janela entre
 * o primeiro deploy e o cadastro do dono — a mais perigosa que este app tem.
 */
export const PROVISIONAMENTO = new Set(['/api/saude', '/api/auth/estado', '/api/auth/registrar']);

/**
 * Rotas da PLATAFORMA — servidas pelo servidor, não por um assinante.
 *
 * Hoje é uma só: o webhook do Stripe. Ela é diferente de toda outra rota deste
 * app em quatro coisas ao mesmo tempo, e cada uma tem de ser uma decisão:
 *
 *   1. não pede `Origin`      — é POST de servidor, não existe navegador;
 *   2. não tem tenant         — escreve no REGISTRO, não no banco de ninguém;
 *   3. não pede assinatura    — é ela que decide quem tem assinatura;
 *   4. não pede credencial    — o que autentica é o HMAC do corpo.
 *
 * ⚠️ Quatro exceções na mesma rota é muita exceção, e é por isso que ela é
 * nomeada num conjunto EXPORTADO em vez de espalhada em `if (caminho === …)`.
 * `tests/webhook.test.mjs` crava a pertinência exata dos quatro conjuntos e
 * prova o recíproco: nenhuma outra rota herdou nenhuma das quatro.
 */
export const PLATAFORMA = new Set([
  '/api/stripe/webhook',
  /**
   * ⛔ `/api/saude` — acrescentada na correção do achado 1 de QA (ADR-0058 §1).
   *
   * ## O defeito, e por que ele NUNCA apareceu na suíte
   *
   * Com `YF_DOMINIO_ASSINANTES` declarada, o modo hospedado — o modo do produto
   * SaaS — **não subia**. `verificarSaude()` (app.mjs) bate no próprio processo
   * com `Host: 127.0.0.1:<porta>`, que é o domínio RAIZ; sem esta linha a
   * requisição caía na resolução de tenant, não achava assinante nenhum e
   * levava **400**. O entrypoint então gastava as 40 tentativas e saía com
   * `exit 6`. O healthcheck do orquestrador (Fly/Railway/Render), que também
   * chega pelo IP e não pelo subdomínio de um cliente, falharia igual.
   *
   * ## Por que ela É de plataforma, e não uma exceção conveniente
   *
   * `PLATAFORMA` significa uma coisa só neste arquivo: *esta rota não pergunta
   * de quem é o banco*. `/api/saude` satisfaz isso por CONSTRUÇÃO, não por
   * acordo — o manipulador em `api.mjs` é `() => ({ ok: true })`, uma constante
   * literal. Ele não recebe `db`, não recebe `ctx`, não lê o registro. Não há
   * dado de assinante a expor porque não há leitura nenhuma.
   *
   * E ela é a rota do ORQUESTRADOR, não a de um cliente: quem a chama é a
   * plataforma, pelo IP do container, antes de qualquer subdomínio existir.
   * Servi-la de dentro de um assinante é que seria o acidente.
   *
   * ⚠️ Ela NÃO herdou as outras três exceções do webhook. `PLATAFORMA` é
   * consultada em UM sítio (`dePlataforma`, abaixo) e decide só a resolução de
   * tenant; `SEM_ORIGEM` continua com um caminho só, e `/api/saude` é GET, que
   * nem chega a exigir `Origin`. `tests/webhook.test.mjs` mede isso com o
   * denominador afirmado, e mede também a pureza do manipulador.
   *
   * ⚠️ Num SUBDOMÍNIO de assinante ela continua respondendo `{ok:true}` — a
   * diferença é que agora responde sem abrir o banco daquele assinante. Isso é
   * melhoria e não perda: o healthcheck deixa de ser um caminho que monta banco.
   */
  '/api/saude',
]);

/** As rotas dispensadas da EXIGÊNCIA de `Origin`. Ver `avaliar` em seguranca.mjs. */
export const SEM_ORIGEM = new Set(['/api/stripe/webhook', '/api/telegram/webhook', ...WEBHOOKS_META]);

/**
 * As rotas que um assinante SEM assinatura válida ainda alcança.
 *
 * ⛔ O default é NEGAR: tudo o que não está aqui exige `temAcesso`. É o §5.5 do
 * prompt da Fase C — *"falhe fechado: estado desconhecido ou ausente = sem
 * acesso"* —, e a lista existe para que a exceção seja uma decisão nomeada em
 * vez de um `if` que alguém acrescentou.
 *
 * Por que cada uma está aqui:
 *
 *   · `/api/saude`         — não revela nada, e o orquestrador precisa dela;
 *   · `/api/auth/estado`   — diz só "precisa criar conta" ou "precisa entrar";
 *   · `login`/`refresh`    — quem teve o cartão recusado precisa CONSEGUIR
 *                            entrar para ver o aviso e ir ao portal de
 *                            cobrança. Bloquear o login transformaria uma
 *                            fatura vencida em conta inacessível, e a pessoa
 *                            não teria como pagar;
 *   · `logout`             — nunca se recusa alguém a sair;
 *   · `/api/auth/eu`       — é ela que a interface usa para saber quem está
 *                            logado e desenhar o aviso.
 *   · `/api/auth/idioma`   — permite ajustar o idioma também na recuperação
 *                            da cobrança. Continua exigindo sessão ativa.
 *
 * ⚠️ **`/api/auth/registrar` fica de FORA de propósito.** Criar o dono de um
 * banco é o começo do uso, e assinatura vencida não começa uso novo.
 *
 * ⚠️ **`/api/exportar` e `/api/backup` continuam de FORA, e continuam certos
 * assim.** A promessa de exportação durante a retenção (ADR-0041 §5) foi
 * cumprida em `RETENCAO`, logo abaixo, com regra PRÓPRIA — e não afrouxando
 * esta lista. A diferença importa: afrouxar aqui entregaria as duas rotas a
 * `pendente` e a `inadimplente` fora da graça também.
 */
export const SEM_ASSINATURA = new Set([
  '/api/saude',
  '/api/auth/estado',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/eu',
  '/api/auth/idioma',
  /**
   * ⛔ O PORTAL DE COBRANÇA (Fase D, ADR-0045).
   *
   * Quem mais precisa dele é exatamente quem NÃO tem acesso: o cartão recusado
   * e a assinatura cancelada. Exigir `temAcesso` aqui fecharia a única porta de
   * volta — é o mesmo raciocínio que pôs `login` e `refresh` nesta lista.
   *
   * Ela NÃO é superfície de graça: continua exigindo access token (não está em
   * `SEM_TOKEN`), e o `customer` do Stripe sai da linha do registro, não do
   * cliente. O que ela devolve é uma URL do domínio do Stripe, e nada do banco.
   */
  '/api/cobranca/portal',
  '/api/cobranca/minha-assinatura',
  '/api/cobranca/adesao',
  '/api/cobranca/adesao/concluir',
  '/api/cobranca/adesao/encerrar',
]);

/**
 * ⛔ As rotas que SÓ um assinante CANCELADO, e dentro dos 90 dias, alcança.
 *
 * É a única regra deste app que é mais estreita que `temAcesso` em vez de mais
 * larga, e a inversão é o ponto: quem paga NÃO entra aqui — usa `/api/exportar`,
 * que grava no diretório de backups dele. Uma rota que servisse aos dois seria
 * uma segunda porta para o mesmo dado, com uma regra a mais para divergir.
 *
 * O ADR-0041 §5 promete 90 dias de retenção *"com exportação"*, e até a Fase D
 * a promessa estava cumprida **no disco** e não **na porta**: o dado existia e o
 * titular não o alcançava sozinho.
 *
 * ⚠️ Mudar este conjunto é decisão de segurança e exige ADR, como os outros
 * quatro. O portão de pertinência está em `tests/retencao.test.mjs`, e ele mede
 * as DUAS bordas — o ativo que não entra e o prazo vencido que fecha.
 */
export const RETENCAO = new Set(['/api/retencao/exportar']);

// Direitos usam sessão normal, sem abrir o financeiro. A rota confere a
// suspensão, a retenção e eventual protocolo da sessão antes do efeito.
export const DIREITOS = new Set(['GET /api/direitos', 'POST /api/direitos/solicitacoes',
  'GET /api/direitos/exportar', 'DELETE /api/assinante']);

/**
 * ⛔ AS ROTAS DE ADMINISTRAÇÃO — o SEXTO conjunto, e o único com autenticação
 * própria (ADR-0057).
 *
 * Ele é um PREFIXO e não uma lista, e essa é a diferença mais perigosa deste
 * arquivo: `SEM_TOKEN`, `PLATAFORMA` e `SEM_ORIGEM` são listas porque cada
 * membro é uma exceção que alguém teve de justificar. Aqui é o contrário —
 * `/api/admin/` não AFROUXA nada, ele TROCA a credencial exigida por uma mais
 * estreita. Uma rota nova sob o prefixo herda a exigência de sessão de admin em
 * silêncio, e herdar a barreira mais forte é seguro; herdar a dispensa não
 * seria (é o defeito que `tests/auth-http.test.mjs` cravou para `/api/auth/`).
 *
 * As quatro coisas que o prefixo decide, e nenhuma delas é afrouxamento:
 *
 *   1. não passa por `identificar()` — o access token do titular não vale aqui,
 *      e aceitá-lo "também" faria a sessão de cliente abrir o painel;
 *   2. não exige assinatura NEM tenant no domínio raiz — o painel administra os
 *      assinantes, então não pode ser servido de dentro de um deles;
 *   3. exige `Origin` como toda mutação (não entrou em `SEM_ORIGEM`);
 *   4. exige sessão de admin viva, conferida contra o registro em TODA
 *      requisição — a única exceção é o login, que é onde a sessão nasce.
 *
 * ⚠️ Num SUBDOMÍNIO de assinante o prefixo NÃO ganha passe livre: a resolução e
 * o entitlement rodam normalmente, e um assinante cancelado leva 402 antes de o
 * middleware existir. Isso é de propósito — o painel se abre no domínio raiz, e
 * a porta de um cliente não vira porta dos fundos da plataforma.
 */
export const ADMIN_PREFIXO = '/api/admin/';

export const ehRotaDeAdmin = (caminho) => caminho.startsWith(ADMIN_PREFIXO);

/**
 * A ÚNICA rota de admin que não exige sessão de admin: aquela que a cria.
 *
 * Ela não é pública — exige `Origin` e senha. O freio de cinco tentativas é de
 * `dominio/admin.mjs`, o mesmo de `auth.mjs`.
 */
export const ADMIN_SEM_SESSAO = new Set(['/api/admin/login']);

/**
 * ⛔ OS LIMITES DE PLANO, aplicados na ESCRITA do cliente.
 *
 * Sem esta tabela, "trocar de plano" seria mudar um rótulo: o painel mostraria
 * `Essencial`, a fatura cobraria `Essencial`, e o app entregaria `Ilimitado`. É
 * a armadilha de sempre — a regra que existe, tem teste, e nenhum consumidor.
 *
 * O mapa é ESTREITO de propósito, e a estreiteza é declarada em vez de
 * disfarçada: hoje ele guarda a criação de CONTAS, que é o recurso cujo limite
 * um plano de finanças pessoais realmente vende. O limite de `transacoes` existe
 * em `PLANOS` e **não é aplicado em nenhuma rota** — está publicado na ficha do
 * assinante e no painel, e aplicá-lo exigiria contar linhas a cada lançamento
 * importado, o que colocaria um `count(*)` no caminho de uma importação de
 * milhares de linhas. Ver `docs/admin.md`, seção "o que ficou de fora".
 *
 * ⚠️ Só vale onde há assinante (modo multi-assinante). No app local não existe
 * plano, e um limite ali seria uma restrição que ninguém comprou.
 */
export const LIMITES_POR_ROTA = new Map([
  ['POST /api/contas', {
    limite: 'contas',
    // ⚠️ `count(*)` volta STRING no Postgres (é `bigint`). O `::int` na
    // consulta é o que mantém a comparação numérica desta linha honesta —
    // sem ele, `'12' >= 10` seria comparação de string e daria falso.
    contar: async (db) => (await db.um('select count(*)::int as n from contas')).n,
    substantivo: 'contas',
  }],
]);

/**
 * ⛔ QUEM É O DESTINATÁRIO DA MENSAGEM DE ERRO (ADR-0048).
 *
 * O `catch` no fim deste arquivo é UM, e serve as 91 rotas. Até a Fase F ele
 * devolvia `e.message` cru, e erro de `fs` carimba o caminho ABSOLUTO dentro da
 * mensagem — então qualquer falha de disco respondia a estrutura do volume do
 * servidor a quem a provocasse. Medido: **15 das 91 rotas** alcançam `fs`
 * (`infra/medir-alcance-fs.mjs`, 17/08/2026).
 *
 * A divisão NÃO é "erro que o app escreveu × erro que veio de fora": essa foi a
 * primeira hipótese, e a medição a derrubou. `ErroDeBackup`, `ErroDeBanco` e
 * `ErroDeMigracao` são do app, têm mensagem escrita à mão, e interpolam caminho
 * absoluto nela. Classificar por autoria deixaria os três vazando por dentro da
 * allowlist — a correção que parece pronta e conserta metade.
 *
 * A divisão é de DESTINATÁRIO:
 *
 *   - CLIENTE  — a mensagem é a interface. Quem lê é o titular, e ela fala de
 *                dado dele. Vai inteira para o corpo.
 *   - OPERADOR — a mensagem fala de disco, banco, migration ou configuração.
 *                Vai inteira para o LOG, e genérica para o corpo.
 *
 * ⚠️ Os dois conjuntos são exportados porque `tests/vazamento-erro.test.mjs`
 * crava a pertinência EXATA contra as classes declaradas em `src/`: uma classe
 * de erro nova sem destinatário reprova a suíte. Sem isso a segunda lista
 * envelheceria calada, e o default silencioso decidiria por quem esqueceu.
 */
export const ERROS_DO_CLIENTE = new Set([
  // Fala do pedido que o OPERADOR acabou de fazer — plano inexistente, dias
  // fora da faixa, confirmação errada. Nenhuma mensagem dele cita disco,
  // banco ou configuração; as que citam são de outra classe e continuam
  // saindo genéricas. Ver o cabeçalho de `dominio/admin.mjs`.
  'ErroDeAdmin',
  'ErroDeAssinante',
  'ErroDeAssinatura',
  'ErroDeCsv',
  'ErroDeData',
  'ErroDeDominio',
  // Fala do FORMULÁRIO que o cliente montou — fronteira faltando, dois arquivos
  // onde cabe um, nome que não sobrou nada. ⚠️ Nenhuma mensagem dela cita
  // caminho, schema ou configuração: o nome do arquivo aparece entre aspas
  // porque é o que o titular reconhece na tela, e ele veio do próprio cliente.
  'ErroDeMultipart',
  'ErroDeOfx',
  'ErroDePdf',
  'ErroDeStripe',
  // Fala do IDENTIFICADOR que o cliente mandou, nunca do caminho: `tenant.mjs`
  // guarda o `id` numa propriedade à parte justamente para não ecoá-lo.
  'ErroDeTenant',
  'ErroMonetario',
]);

export const ERROS_DO_OPERADOR = new Set([
  'ErroDeBackup',
  'ErroDeBanco',
  'ErroDeConexao',
  'ErroDeConfiguracao',
  'ErroDeIntegridade',
  'ErroDeMigracao',
]);

/**
 * O corpo de um erro: o que o cliente lê, e o que fica só no log.
 *
 * Duas portas para o corpo, e nenhuma terceira:
 *
 *   1. classe de erro do app classificada como do CLIENTE;
 *   2. `Error` cru com `status` numérico explícito — a forma que ~20 pontos de
 *      `api.mjs` usam para dizer "escrevi esta frase para o titular ler"
 *      (inclusive um 502). Restringir a `name === 'Error'` impede que um erro
 *      do operador entre por aqui caso alguém lhe dê um `status` um dia.
 *
 * O resto sai genérico. O `tipo` também: o nome da classe real é reconhecimento
 * barato sobre o que quebrou por dentro.
 */
export function corpoDoErro(e) {
  const nome = e?.name;
  const doCliente = ERROS_DO_CLIENTE.has(nome);
  const adHocDeliberado = nome === 'Error' && Number.isInteger(e?.status);
  if (doCliente || adHocDeliberado) {
    return {
      erro: e.message, campo: e.campo ?? null, tipo: nome,
      ...(nome === 'ErroDeDominio' && e.diagnosticoImportacao
        ? { diagnostico_importacao: e.diagnosticoImportacao } : {}),
    };
  }
  return { erro: 'erro interno do servidor', campo: null, tipo: 'ErroInterno' };
}

/**
 * O STATUS de um erro — o mesmo discriminante do corpo, aplicado à outra metade
 * da resposta (ADR-0049 §2).
 *
 * ## O defeito que ele conserta
 *
 * A resolução de tenant respondia `e.status ?? 404`. Um erro de DISCO ali —
 * `prepararBanco` falhando ao abrir o banco do assinante, o volume não montado,
 * permissão negada — chega sem `status`, e virava **404**. Quer dizer: o
 * orquestrador, o painel e quem lê log agregado veem "assinante inexistente"
 * onde houve falha de infraestrutura. É o tipo de erro que some do painel,
 * porque 404 é ruído normal num serviço com subdomínio por cliente.
 *
 * ## Por que reusar o discriminante do ADR-0048 §1
 *
 * A `PROMPT-SAAS-FASE-G.md §5.2` avisa que a resposta não é "troque tudo para
 * 500": `ErroDeTenant` e `ErroDeAssinante` chegam ali legitimamente, e os dois
 * são do CLIENTE. A pergunta "de quem é a culpa deste erro" já foi respondida
 * uma vez, e a resposta virou dois conjuntos com portão de pertinência exata.
 * Inventar um segundo critério seria a armadilha 24 — a segunda lista que
 * envelhece calada — sobre a decisão mais cara do arquivo.
 *
 * Erro do cliente honra o `status` que ele traz, ou cai no `padrao` de quem
 * chamou. Qualquer outro é do operador ou é desconhecido, e vale **500** — a
 * menos que já declare um 5xx próprio, que é a única forma de um erro de
 * servidor dizer algo mais específico que "quebrou".
 *
 * ⚠️ Isto NÃO decide o CORPO. Corpo é de `corpoDoErro`, logo acima, e continua
 * genérico para tudo que não seja do cliente. Um 500 com corpo genérico é o
 * comportamento certo: o operador lê o log, o titular lê "erro interno".
 */
export function statusDoErro(e, padrao = 500) {
  const nome = e?.name;
  const doCliente = ERROS_DO_CLIENTE.has(nome);
  const adHocDeliberado = nome === 'Error' && Number.isInteger(e?.status);
  if (doCliente || adHocDeliberado) return Number.isInteger(e?.status) ? e.status : padrao;
  return Number.isInteger(e?.status) && e.status >= 500 ? e.status : 500;
}

const LIMITE_CORPO = 32 * 1024 * 1024; // 32 MB: um OFX de anos inteiros cabe

/**
 * O webhook tem limite PRÓPRIO, e muito menor.
 *
 * Os 32 MB acima foram dimensionados para um OFX de anos inteiros, chegando por
 * uma rota que exige credencial. O webhook é público — o que o protege é o HMAC,
 * e o HMAC só é conferido DEPOIS de o corpo inteiro estar na memória. Aceitar
 * 32 MB ali daria a quem descobrisse a URL um jeito barato de ocupar memória do
 * processo sem ter segredo nenhum.
 *
 * Um evento do Stripe tem dezenas de KB; 256 KB é folgado para o maior deles.
 */
export const LIMITE_CORPO_WEBHOOK = 256 * 1024;


/**
 * O motivo, por estado. Sai do ESTADO e nunca de um texto genérico: "assinatura
 * inativa" não diz à pessoa se ela precisa trocar o cartão ou reassinar.
 *
 * ⚠️ O `default` cobre estado que o código não conhece — que o `CHECK` do banco
 * já torna ingravável, e que ainda assim tem de ter resposta. Guarda sem
 * gatilho é guarda; guarda sem resposta é `undefined` no corpo do erro.
 */
const MOTIVO_SEM_ACESSO = Object.freeze({
  pendente: 'sua assinatura ainda não foi confirmada',
  inadimplente: 'não conseguimos cobrar sua assinatura; atualize o pagamento',
  cancelada: 'sua assinatura foi cancelada',
  default: 'sua assinatura não está ativa',
});

function casar(caminho) {
  const encontradas = [];
  for (const rota of ROTAS) {
    if (typeof rota.caminho === 'string') {
      if (rota.caminho === caminho) encontradas.push({ rota, params: {} });
      continue;
    }
    const m = rota.caminho.exec(caminho);
    if (m) encontradas.push({ rota, params: m.groups ?? {} });
  }
  return encontradas;
}

async function erroDeLeitura(erro, ativo, metodo) {
  if (erro?.code !== '42P01' || !ativo.tenant || !ativo.registro || (metodo !== 'GET' && metodo !== 'HEAD')) return erro;
  // O handle pode ter sido resolvido antes de a exclusão remover schema e
  // registro no mesmo commit. Confirme a ausência antes de classificar.
  try {
    if (await porTenant(ativo.registro, ativo.tenant) === null) return new ErroDeAssinante();
  } catch {
    // Sem uma confirmação do registro, preserve o erro PostgreSQL original.
  }
  return erro;
}

export function criarManipulador(ctx) {
  /**
   * ⛔ O MANIPULADOR VIROU `async` NA FASE O, e a razão é uma só: a resolução de
   * assinante passou a ir ao banco (`resolvedor.resolver`), porque um assinante
   * deixou de ser um diretório e virou uma linha em `registro.assinantes` mais
   * um schema.
   *
   * ⚠️ Ele é embrulhado logo abaixo por uma função SÍNCRONA com `catch`. Isso
   * não é cerimônia: `http.createServer` ignora o valor devolvido pelo
   * manipulador, então uma rejeição aqui viraria `unhandledRejection` — o
   * processo morre e o cliente fica sem resposta nenhuma. A cadeia
   * `.then/.catch/.finally` do fim deste arquivo cobre o DESPACHO da rota; o
   * embrulho cobre tudo o que acontece antes dela.
   */
  const interno = async function manipular(req, res) {
    const inicio = process.hrtime.bigint();
    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${ctx.porta}`);
    } catch {
      return responder(res, 400, cabecalhosDeDados(), JSON.stringify({ erro: 'URL inválida' }));
    }

    const origemCadastro = ctx.resolvedor?.origemCadastro;
    const rotaComTenant = origemCadastro && /^\/api\/t\/([^/]+)(\/.+)$/.exec(url.pathname);
    const tenantNaRota = rotaComTenant ? rotaComTenant[1] : null;
    const caminho = rotaComTenant ? '/api' + rotaComTenant[2] : url.pathname;
    const deCadastro = Boolean(origemCadastro && !tenantNaRota && caminho.startsWith('/api/cadastro/'));
    if (tenantNaRota && (!FORMA_TENANT.test(tenantNaRota) || PLATAFORMA.has(caminho)
      || ehRotaDeAdmin(caminho) || SEM_ORIGEM.has(caminho) || caminho.startsWith('/api/cadastro/'))) {
      return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'rota não encontrada' }));
    }
    const metodo = (req.method ?? 'GET').toUpperCase();
    const ehApi = caminho.startsWith('/api/');
    const candidatas = ehApi ? casar(caminho) : [];
    const caminhoNoLog = candidatas[0]?.rota.caminhoNoLog ?? caminho;

    // GET num caminho que só existe como mutação tem de dar 405, não 404.
    const mutacaoConhecida =
      candidatas.length > 0
      && !METODOS_DE_MUTACAO.has(metodo)
      && candidatas.every((c) => METODOS_DE_MUTACAO.has(c.rota.metodo));

    // Existe conta cadastrada? A resposta troca QUAL credencial vale.
    //
    // ⚠️ Esta pergunta precisa vir ANTES de `avaliar`, e foi um defeito real
    // não vir: com conta criada, `avaliar` ainda exigia o token de
    // inicialização e respondia 401 antes de o access token sequer ser olhado.
    // O sintoma era perverso — a pessoa fazia login com sucesso e levava
    // "token de sessão ausente" em toda tela seguinte. Não aparecia em quem
    // abriu o app pelo atalho (o token vem na URL e fica no sessionStorage),
    // só em quem abriu pelo favorito ou noutro navegador.
    // Rota da plataforma: não pertence a assinante nenhum, e por isso não
    // pergunta pelo banco de ninguém. Ver `PLATAFORMA`.
    const dePlataforma = ehApi && (PLATAFORMA.has(caminho)
      || (caminho === '/api/telegram/webhook' && telegramVinculado(ctx))
      || WEBHOOKS_META.includes(caminho));
    /**
     * A rota é de administração? Calculado AQUI, uma vez, e passado adiante.
     *
     * ⚠️ Não entra em `PLATAFORMA`, e a tentação de o fazer é real — as duas
     * escrevem no registro e nenhuma pertence a assinante. Mas `PLATAFORMA` traz
     * junto as outras três exceções do webhook (sem `Origin`, sem credencial,
     * sem assinatura), e o painel não pode herdar nenhuma delas. Além disso a
     * pertinência exata daquele conjunto tem portão em `tests/webhook.test.mjs`,
     * e afrouxá-lo para acomodar um caso novo é justamente o que aquele portão
     * existe para impedir.
     */
    const deAdmin = ehApi && ehRotaDeAdmin(caminho);

    /**
     * ⚠️ Com resolvedor, `temUsuarios` NÃO pode ser lido antes de saber de quem
     * é o banco — `ctx.db` é o banco base, e a resposta viria do lugar errado.
     * A pergunta de verdade é feita mais abaixo, contra o banco JÁ RESOLVIDO.
     */
    const temUsuarios = ehApi && !dePlataforma && !ctx.resolvedor
      ? (await quantosUsuarios(ctx.db)) > 0
      : false;

    const recusa = avaliar(req, {
      porta: ctx.porta,
      mutacaoConhecida,
      hosts: ctx.hosts,
      exigeOrigem: !SEM_ORIGEM.has(caminho),
      dominioAssinantes: ctx.resolvedor?.dominio ?? null,
      loopbackHttp: ctx.loopbackHttp === true,
      retornoExterno: Boolean(deCadastro && ctx.googleOidc && (caminho === RETORNO_GOOGLE || caminho === INICIO_GOOGLE_DESKTOP)
        && req.headers.host === new URL(origemCadastro).host),
    });

    if (recusa) {
      log.aviso('http', `${metodo} ${caminhoNoLog} -> ${recusa.status} (${recusa.motivo})`);
      return responder(res, recusa.status, cabecalhosDeDados(), JSON.stringify({ erro: recusa.motivo }));
    }

    if (!ehApi) return servirEstatico(res, caminho, metodo);

    /**
     * ⛔ DE QUEM É ESTA REQUISIÇÃO — resolvido aqui, em UM lugar só.
     *
     * A partir daqui, `ativo` substitui `ctx` para tudo o que vier depois. Cada
     * assinante tem o próprio banco, os próprios backups e o próprio diretório
     * de importação, e nenhum manipulador precisa saber disso — é o que torna
     * o ADR-0041 barato: `prepararBanco` já recebia os quatro por parâmetro.
     *
     * ⚠️ Um manipulador que use `ctx` importado em vez do recebido leria o
     * banco base, e o sintoma seria dado de outro assinante com 200. É por isso
     * que os manipuladores recebem `ctx` por argumento e este módulo não expõe
     * o contexto de outro jeito.
     */
    let ativo = ctx;
    if (ctx.resolvedor && !dePlataforma && !deCadastro) {
      let resolvido;
      try {
        resolvido = await ctx.resolvedor.resolver(req.headers.host ?? '', tenantNaRota);
      } catch (e) {
        /**
         * ⛔ 404 é o PADRÃO do erro do cliente, e não o padrão de tudo.
         *
         * Um `Host` de assinante que não existe é 404, e continua sendo. Um erro
         * de disco ao abrir o banco daquele assinante é 500, e até a Fase G era
         * 404 também — falha de infraestrutura disfarçada de assinante
         * inexistente, na resposta que TODA requisição do modo hospedado
         * atravessa. Ver `statusDoErro` e o ADR-0049 §2.
         */
        const status = statusDoErro(e, 404);
        // O log leva a mensagem INTEIRA; o corpo leva o que `corpoDoErro`
        // deixar passar. Este sítio é atravessado por TODA requisição do modo
        // hospedado — mais largo que as 15 rotas que alcançam `fs` —, e ele
        // vazava por não estar no `catch` do fim do arquivo. Quem o achou foi o
        // portão estático de `tests/vazamento-erro.test.mjs`, não a leitura.
        // ⚠️ E o NÍVEL acompanha o status, como no `catch` do fim do arquivo.
        // Um 500 saindo como `aviso` some do painel pelo outro lado: o status
        // ficaria certo e o log continuaria dizendo que não é nada.
        if (status >= 500) {
          const detalhe = candidatas[0]?.rota.ocultarFalhasInternas ? '' : ': ' + e.message;
          log.erro('http', `${metodo} ${caminhoNoLog} -> ${status}${detalhe}`);
        } else log.aviso('http', `${metodo} ${caminhoNoLog} -> ${status} (requisição recusada)`);
        return responder(res, status, cabecalhosDeDados(), JSON.stringify(corpoDoErro(e)));
      }

      if (!resolvido && deAdmin) {
        /**
         * ⛔ O PAINEL VIVE NO DOMÍNIO RAIZ, e é o único caminho não-webhook que
         * pode ser servido de lá.
         *
         * `ativo` continua sendo `ctx` — o contexto BASE, que carrega
         * `registro` e `resolvedor` e cujo `db` é o banco base, de ninguém.
         * Nenhuma rota de `/api/admin/` usa `db`, e é por isso que isso é
         * seguro: o que elas leem e escrevem é `ctx.registro`.
         *
         * ⚠️ E `ativo.tenant` permanece `null`, o que faz `verificarAccess`
         * recusar qualquer access token de titular aqui — a simetria do vínculo
         * documentada em `emitirAccess`. Não é o que protege o painel (o
         * middleware abaixo é), mas fecha o caminho por baixo também.
         */
      } else if (!resolvido) {
        /**
         * O domínio raiz. Ele existe (o webhook chega nele), mas não é o banco
         * de ninguém — e responder o banco base aqui seria exatamente o
         * vazamento que o ADR-0041 existe para impedir.
         */
        const motivo = 'este endereço não pertence a nenhum assinante; use o subdomínio da sua conta';
        log.aviso('http', `${metodo} ${caminhoNoLog} -> 400 (${motivo})`);
        return responder(res, 400, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      } else {
      ativo = {
        ...ctx,
        caminhoAuth: tenantNaRota ? '/api/t/' + tenantNaRota + '/auth' : undefined,
        tenant: resolvido.tenant,
        assinante: resolvido.assinante,
        db: resolvido.preparado.db,
        caminhoBanco: resolvido.preparado.caminhoBanco,
        dirBackups: resolvido.preparado.dirBackups,
        dirImportar: resolvido.preparado.dirImportar,
        dirAnexos: resolvido.preparado.dirAnexos,
      };

      /**
       * ⛔ O ENTITLEMENT. É aqui — e em nenhum outro lugar — que o direito de
       * acesso vira permissão.
       *
       * `temAcesso` é função PURA e já falhava fechado desde a Fase B; o que
       * faltava era **chamá-la**. Ela viveu uma fase inteira com teste verde e
       * zero consumidores em produção, que é a armadilha 4 do prompt em estado
       * conhecido e declarado (§4.3 item 4).
       *
       * O que ele deriva do cliente: NADA. Nem parâmetro, nem cabeçalho, nem
       * "o checkout redirecionou com sucesso". Só a linha do registro, que só o
       * webhook escreve.
       *
       * **402** e não 403: o significado é "pague", não "você não é você". A
       * interface precisa distinguir para mostrar o portal de cobrança em vez
       * da tela de login. E `motivo` sai do ESTADO, para que a pessoa saiba se
       * é cartão recusado (recuperável) ou cancelamento (não é).
       */
      /**
       * ⛔ A EXPORTAÇÃO DE RETENÇÃO, decidida ANTES do entitlement e por regra
       * própria — nunca por `temAcesso`, que responderia `false` para todo
       * cancelado e fecharia a porta que este bloco existe para abrir.
       *
       * As três respostas, e cada uma diz uma coisa diferente de propósito:
       *
       *   · cancelada e dentro do prazo → passa;
       *   · qualquer outro estado       → 403, e o texto manda usar
       *                                   `/api/exportar`. Não é 402: quem paga
       *                                   não está sem acesso, está na porta
       *                                   errada;
       *   · retenção vencida            → 410. O recurso existiu e o prazo
       *                                   acabou, que é exatamente o que 410
       *                                   significa — e é a única resposta que
       *                                   distingue "acabou o prazo" de "você
       *                                   não devia estar aqui".
       */
      if (RETENCAO.has(caminho)) {
        const a = resolvido.assinante;
        if (a.suspenso_em) return responder(res, 403, cabecalhosDeDados(), JSON.stringify({
          erro: 'Esta conta está sob revisão de segurança. Abra uma solicitação em Meus dados.', assinatura: a.estado,
        }));
        if (a.estado !== 'cancelada') {
          const motivo = 'esta exportação é só para conta cancelada, durante a retenção; use /api/exportar';
          log.aviso('http', `${metodo} ${caminhoNoLog} -> 403 (assinatura ${a.estado})`);
          return responder(res, 403, cabecalhosDeDados(), JSON.stringify({ erro: motivo, assinatura: a.estado }));
        }
        if (retencaoVencida(a)) {
          const motivo = `a retenção de ${RETENCAO_DIAS} dias venceu; os dados não estão mais disponíveis para exportação`;
          log.aviso('http', `${metodo} ${caminhoNoLog} -> 410 (retenção vencida)`);
          return responder(res, 410, cabecalhosDeDados(), JSON.stringify({ erro: motivo, assinatura: a.estado }));
        }
      } else if (!SEM_ASSINATURA.has(caminho) && !DIREITOS.has(`${metodo} ${caminho}`) && !temAcesso(resolvido.assinante)) {
        const motivo = MOTIVO_SEM_ACESSO[resolvido.assinante.estado] ?? MOTIVO_SEM_ACESSO.default;
        log.aviso('http', `${metodo} ${caminhoNoLog} -> 402 (assinatura ${resolvido.assinante.estado})`);
        return responder(res, 402, cabecalhosDeDados(), JSON.stringify({
          erro: motivo,
          assinatura: resolvido.assinante.estado,
        }));
      }

      /**
       * ⛔ O LIMITE DO PLANO, conferido DEPOIS do entitlement e antes da rota.
       *
       * A ordem importa: quem não tem assinatura já levou 402 acima, e contar
       * linhas do banco de alguém que não pode entrar seria trabalho para
       * responder o erro errado.
       *
       * **402 é o status, e não 403.** É a mesma distinção do entitlement: não é
       * "você não é você", é "o seu plano não cobre isto" — e a interface precisa
       * poder oferecer o upgrade em vez da tela de login. `limite` e `atual` vão
       * no corpo porque um erro que não diz o número obriga a pessoa a adivinhar
       * quanto falta.
       *
       * ⚠️ O efeito é IMEDIATO por construção: o plano é lido da linha do
       * registro que `resolver()` acabou de trazer, e não de um cache. Um
       * downgrade feito no painel vale na próxima requisição do cliente, sem
       * reinício e sem derrubar a sessão dele.
       *
       * ⚠️ `limitesDoPlano` LANÇA em plano desconhecido, e o `catch` do fim do
       * arquivo transforma isso em 500 — o que é certo. Um plano ilegível é
       * defeito nosso, e responder "sem limite" seria entregar o produto inteiro
       * a quem tem uma string corrompida na linha.
       */
      const regraDeLimite = LIMITES_POR_ROTA.get(`${metodo} ${caminho}`);
      if (regraDeLimite && resolvido.assinante) {
        const teto = limitesDoPlano(resolvido.assinante.plano)[regraDeLimite.limite];
        if (teto !== null && teto !== undefined) {
          const atual = await regraDeLimite.contar(ativo.db);
          if (atual >= teto) {
            const motivo = `o plano ${resolvido.assinante.plano} permite ${teto} ${regraDeLimite.substantivo}`;
            log.aviso('http', `${metodo} ${caminhoNoLog} -> 402 (limite de plano: ${atual}/${teto})`);
            return responder(res, 402, cabecalhosDeDados(), JSON.stringify({
              erro: motivo,
              plano: resolvido.assinante.plano,
              limite: teto,
              atual,
            }));
          }
        }
      }
      }
    }

    const relancarErroDeLeitura = async (e) => { throw await erroDeLeitura(e, ativo, metodo); };
    // Agora sim, contra o banco de QUEM É. Ver o comentário lá em cima.
    const temUsuariosDoTenant = ctx.resolvedor && !dePlataforma && !deCadastro && !deAdmin
      ? (await quantosUsuarios(ativo.db).catch(relancarErroDeLeitura)) > 0
      : temUsuarios;

    /**
     * ⛔ A JANELA DE EXPOSIÇÃO DO MODO HOSPEDADO, fechada aqui.
     *
     * `identificar()` libera tudo enquanto `temUsuarios` é falso — é o que
     * permite abrir o app local e usar antes de criar login, e em 127.0.0.1
     * isso é seguro. Público, é o contrário: entre o primeiro deploy e o
     * cadastro do dono, a API inteira ficaria aberta a quem descobrisse a URL,
     * e `registrar_` só aceita UMA conta — ou seja, um estranho que chegasse
     * primeiro viraria o dono, para sempre.
     *
     * Hospedado, portanto, banco sem conta atende exatamente três caminhos:
     * o healthcheck, o estado (que só diz "precisa criar conta") e o cadastro.
     */
    // ⚠️ `!deAdmin`: o painel administra assinantes, e um servidor sem dono
    // cadastrado no banco BASE é o estado normal do modo multi-assinante — o
    // banco base não é de ninguém e nunca terá conta. Sem esta condição o
    // painel responderia 401 "este servidor ainda não tem dono cadastrado"
    // para sempre, que é a mesma armadilha do aviso de subida em
    // `servidor-hospedado.mjs`.
    if (!dePlataforma && !deCadastro && !deAdmin && !temUsuariosDoTenant && !PROVISIONAMENTO.has(caminho)) {
      const motivo = 'este servidor ainda não tem dono cadastrado';
      log.aviso('http', `${metodo} ${caminhoNoLog} -> 401 (${motivo})`);
      return responder(res, 401, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
    }

    /**
     * E o cadastro do dono exige o segredo de provisionamento.
     *
     * Sem isto, o parágrafo acima só troca "roubam seus dados" por "roubam sua
     * vaga": qualquer um poderia registrar a única conta que o app aceita. O
     * segredo é comparado em tempo constante e vive só no ambiente do host —
     * nunca no repositório, nunca em log.
     */
    /**
     * ⛔ OS DOIS CAMINHOS DE PROVISIONAMENTO NAO FICAM ABERTOS AO MESMO TEMPO.
     *
     * `!ctx.resolvedor` e a condicao inteira, e e o §4.3 do prompt da Fase C:
     * *"quem autoriza criar conta ainda e o X-Provisionamento do ADR-0040 (...)
     * e e isso que a Fase C troca"*.
     *
     *   · sem resolvedor (instancia unica, ADR-0040) → o segredo compartilhado
     *     e a unica barreira, e continua valendo;
     *   · com resolvedor (multi-assinante) → quem autoriza e ter PAGADO. O
     *     subdominio ja foi resolvido contra o registro, a assinatura ja foi
     *     conferida pelo entitlement, e `auth.mjs` ainda exige que o e-mail do
     *     cadastro seja o do assinante. Exigir o segredo AQUI tambem tornaria o
     *     autoatendimento impossivel: nenhum cliente pode conhece-lo.
     */
    if (!ctx.resolvedor && caminho === '/api/auth/registrar') {
      if (!segredoConfere(req.headers['x-provisionamento'], ctx.segredoProvisionamento)) {
        const motivo = 'segredo de provisionamento ausente ou inválido';
        log.aviso('http', `${metodo} ${caminhoNoLog} -> 403 (${motivo})`);
        return responder(res, 403, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }
    }

    // Identidade. Enquanto não houver conta cadastrada, o app é o local de
    // sempre; a partir da primeira, só o access token abre as rotas de dados.
    let identidade = { ok: true, usuario: null, modo: 'local' };
    if (!SEM_TOKEN.has(caminho) && !deAdmin && !deCadastro) {
      identidade = identificar(req, {
        temUsuarios: temUsuariosDoTenant,
        ehRotaDeAuth: ehRotaDeAuth(caminho),
        /**
         * ⛔ O verificador vai AMARRADO ao assinante deste contexto.
         *
         * Passar `verificarAccess` cru — como estava — aceita qualquer token
         * assinado por este processo, e o processo assina com UM segredo só
         * para todos os assinantes. Como cada banco de assinante tem o próprio
         * `usuario_id = 1`, o `sub` não distingue ninguém: o token do cliente A
         * seria reconhecido como o dono do cliente B.
         *
         * O vínculo é conferido aqui, e não dentro do manipulador, porque um
         * manipulador que esquecesse a conferência não teria sintoma nenhum.
         */
        verificarAccess: (t) => verificarAccess(t, { tenant: ativo.tenant ?? null }),
      });
      if (identidade.usuario && !await sessaoDeAccessAtiva(ativo.db, identidade.usuario).catch(relancarErroDeLeitura)) {
        identidade = ehRotaDeAuth(caminho)
          ? { ok: true, usuario: null, modo: 'auth' }
          : { status: 401, motivo: 'sessão encerrada; entre de novo' };
      }
      if (!identidade.ok) {
        log.aviso('http', `${metodo} ${caminhoNoLog} -> ${identidade.status} (${identidade.motivo})`);
        return responder(res, identidade.status, cabecalhosDeDados(), JSON.stringify({ erro: identidade.motivo }));
      }
    }

    /**
     * ⛔ O MIDDLEWARE DE ADMIN. É aqui — e em nenhum manipulador — que a sessão
     * de operador vira permissão.
     *
     * Está fora de `api.mjs` pela mesma razão que o entitlement está: um
     * manipulador que esquecesse a conferência não teria sintoma nenhum. Ele
     * responderia 200 com a lista de todos os clientes pagantes, e o defeito
     * seria invisível a qualquer teste que só exercitasse o caminho autenticado.
     * Aqui, esquecer é impossível: o portão é o PREFIXO, e uma rota nova sob
     * `/api/admin/` nasce protegida.
     *
     * ⚠️ **401 e nunca 403.** A distinção do resto do app vale invertida aqui:
     * 403 diria "você existe e não pode", e isso confirmaria a quem sondar que
     * ele apresentou uma credencial reconhecida. Para a porta que abre a base
     * inteira, a resposta certa é a que não distingue nada.
     *
     * A sessão do operador é conferida contra o REGISTRO em toda requisição.
     * O access token do titular verifica a família ativa no schema dele.
     * Cada identidade conserva a própria credencial e a própria tabela; ambas
     * permitem revogação imediata. Ver `dominio/admin.mjs` e `dominio/auth.mjs`.
     */
    let admin = null;
    if (deAdmin && !ADMIN_SEM_SESSAO.has(caminho)) {
      if (!ativo.registro) {
        // Sem registro não há administração — é um app local, ou um processo de
        // um assinante só. 404 é honesto e não revela que o painel existe.
        const motivo = 'rota não encontrada';
        log.aviso('http', `${metodo} ${caminhoNoLog} -> 404 (sem registro de assinantes)`);
        return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }

      const sessao = await verificarSessao(ativo.registro, tokenDeAdmin(req));
      if (!sessao) {
        const motivo = 'sessão de administrador ausente ou expirada';
        log.aviso('http', `${metodo} ${caminhoNoLog} -> 401 (${motivo})`);
        return responder(res, 401, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }
      admin = sessao.admin;
    }

    const escolhida = candidatas.find((c) => c.rota.metodo === metodo);
    if (!escolhida) {
      const status = candidatas.length > 0 ? 405 : 404;
      const erro = candidatas.length > 0
        ? `use ${[...new Set(candidatas.map((c) => c.rota.metodo))].join(' ou ')}`
        : 'rota não encontrada';
      return responder(res, status, cabecalhosDeDados(), JSON.stringify({ erro }));
    }

    /**
     * ⛔ Corpo CRU para quem verifica assinatura, e limite próprio para quem é
     * público. Ver `LIMITE_CORPO_WEBHOOK` e o cabeçalho de `integracoes/stripe.mjs`.
     *
     * `lerCorpo` faz `JSON.parse` e DESCARTA o buffer. Reserializar depois muda
     * espaço em branco e ordem de chave, e a assinatura deixa de casar — com um
     * sintoma que aponta para o lugar errado ("o Stripe mandou assinatura
     * errada"). Por isso a rota declara `corpoCru: true` e recebe o Buffer.
     */
    /**
     * ⚠️ O teto do corpo cru é DA ROTA, e não mais um só para todas.
     *
     * Ele nasceu como `LIMITE_CORPO_WEBHOOK` porque o webhook do Stripe era o
     * único que pedia o Buffer. O upload de extrato pede o Buffer pelo mesmo
     * motivo estrutural (o corpo não é JSON) e precisa de 11 MiB — e um teto
     * único obrigaria a escolher entre deixar o webhook público aceitar 11 MiB
     * ou recusar todo extrato acima de 256 KiB.
     */
    const lido = escolhida.rota.corpoCru
      ? lerCorpoCru(req, escolhida.rota.limiteCorpo ?? LIMITE_CORPO_WEBHOOK)
      : lerCorpo(req);

    return lido
      // `await` no resultado: um manipulador `async` (a sincronização com a
      // Pluggy é o primeiro) devolve uma Promise, e serializá-la direto
      // responderia `{}` com HTTP 200 — sucesso falso — enquanto a rejeição
      // virava unhandledRejection. Ver ADR-0026.
      .then(async (corpo) => {
        const resultado = await escolhida.rota.manipular({
          ctx: ativo,
          db: ativo.db,
          params: escolhida.params,
          query: Object.fromEntries(paramsMultivalorados(url.searchParams)),
          corpo,
          req,
          usuario: identidade.usuario,
          // `null` em toda rota que não é de admin, e é `null` de propósito: um
          // manipulador comum que lesse este campo por engano encontraria a
          // ausência, nunca um operador de outra requisição.
          admin,
        });
        const status = escolhida.rota.status ?? (metodo === 'POST' ? 201 : 200);
        if (escolhida.rota.respostaTexto) {
          return responder(res, status, cabecalhosDeDocumento('text/plain; charset=utf-8'), resultado);
        }
        // `__cookie` e `__status` saem do corpo antes de serializar: são
        // instruções para o transporte, não dados da resposta. Sem removê-los,
        // o refresh token voltaria TAMBÉM no JSON — e aí o `HttpOnly` do
        // cookie não protegeria nada, porque a cópia legível estaria no corpo.
        const { __cookie, __status, __redirecionar, ...dados } = resultado ?? {};
        const cabecalhos = cabecalhosDeDados();
        if (__cookie?.length) cabecalhos['Set-Cookie'] = __cookie;
        if (escolhida.rota.redireciona) {
          // Apenas a rota de início Desktop pode abrir o provedor e apenas o
          // retorno OIDC pode entregar o código ao listener local registrado.
          const permitido = typeof __redirecionar === 'string' && (
            __redirecionar.startsWith('/?')
            || (caminho === INICIO_GOOGLE_DESKTOP && __redirecionar.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'))
            || (caminho === RETORNO_GOOGLE && destinoGoogleDesktopValido(__redirecionar))
          );
          if (!permitido) {
            throw new Error('Destino de redirecionamento inválido.');
          }
          return responder(res, 303, { ...cabecalhos, Location: __redirecionar }, '');
        }
        responder(res, __status ?? status, cabecalhos, JSON.stringify(dados, null, 2));
      })
      .catch(async (erro) => {
        const e = await erroDeLeitura(erro, ativo, metodo);
        /**
         * ⛔ O STATUS SAI DO MESMO DISCRIMINANTE DO CORPO (ADR-0058 §4).
         *
         * Era `e.status ?? 500`, e o `??` é o defeito: ele trata "o erro não
         * declarou status" como "o servidor quebrou". Cinco classes de erro do
         * CLIENTE não declaram status — `ErroDeData`, `ErroDeCsv`, `ErroDeOfx`,
         * `ErroDePdf` e `ErroMonetario` —, então data em `DD/MM/AAAA`, 29/02 em
         * ano não bissexto, mês 13 e CSV vazio respondiam **500** com a
         * mensagem certa no corpo. Erro de digitação carimbado como falha de
         * servidor: polui o painel de erro por onde se descobre incidente de
         * verdade, e faz a interface tratar o conserto como indisponibilidade.
         *
         * `statusDoErro` já existia neste arquivo, escrita para exatamente isto
         * (ADR-0049 §2), e era usada em UM sítio só — o da resolução de tenant.
         *
         * ⚠️ A classificação é EXPLÍCITA, e é isso que impede o erro simétrico.
         * O padrão 400 só alcança quem está em `ERROS_DO_CLIENTE`, conjunto com
         * portão de pertinência exata contra as classes declaradas em `src/`
         * (`tests/vazamento-erro.test.mjs`): uma classe de erro NOVA não cai em
         * 400 por omissão — ela reprova a suíte até alguém dizer de quem ela é.
         * Erro do operador, erro sem nome e erro nulo continuam 500.
         *
         * ⚠️ E o NÍVEL do log acompanha o status, como no `catch` da resolução
         * de tenant: um 400 saindo como `erro` esconderia os 500 no meio do
         * ruído de digitação, que é o mesmo defeito pelo outro lado.
         */
        const status = statusDoErro(e, 400);
        if (status >= 500) {
          const detalhe = escolhida.rota.ocultarFalhasInternas ? '' : ': ' + e.message;
          log.erro('http', `${metodo} ${caminhoNoLog} -> ${status}${detalhe}`);
        } else log.aviso('http', `${metodo} ${caminhoNoLog} -> ${status} (requisição recusada)`);
        const cabecalhos = cabecalhosDeDados();
        // ⛔ `Connection: close` só onde o corpo da requisição ficou pela
        // metade (o 413 de `lerCorpoCru`). A conexão precisa morrer — o que
        // sobrou de corpo não é começo de requisição nenhuma —, mas DEPOIS de
        // a resposta sair, e é o `close` que dá essa ordem. Ver ADR-0059 §4.
        if (e?.encerrarConexao) cabecalhos.Connection = 'close';
        responder(res, status, cabecalhos, JSON.stringify(corpoDoErro(e)));
      })
      .finally(() => {
        const ms = Number((process.hrtime.bigint() - inicio) / 1000000n);
        log.info('http', `${metodo} ${caminhoNoLog} -> ${res.statusCode} (${ms}ms)`);
      });
  };

  return function manipular(req, res) {
    return interno(req, res).catch((e) => {
      if (e instanceof ErroDeAssinante && e.status === 404) {
        log.aviso('http', 'leitura de assinante -> 404 (requisição recusada)');
        return responder(res, 404, cabecalhosDeDados(), JSON.stringify(corpoDoErro(e)));
      }
      // ⛔ A mensagem vai para o LOG e não para o corpo. Este catch pega o que
      // escapou de todos os outros, e o que escapa é justamente o erro que
      // ninguém classificou — o mais provável de carregar caminho, host ou
      // detalhe de driver. Ver `tests/vazamento-erro.test.mjs`.
      log.erro('http', `exceção não tratada no roteador: ${e?.stack ?? e}`);
      responder(res, 500, cabecalhosDeDados(), JSON.stringify({ erro: 'erro interno' }));
    });
  };
}

/** `?conta_id=1&conta_id=2` vira `{conta_id: [1,2]}`; valor único fica escalar. */
function paramsMultivalorados(sp) {
  const mapa = new Map();
  for (const chave of new Set(sp.keys())) {
    const todos = sp.getAll(chave);
    mapa.set(chave, todos.length > 1 ? todos : todos[0]);
  }
  return mapa;
}

function servirEstatico(res, caminho, metodo) {
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    return responder(res, 405, cabecalhosDeDados(), JSON.stringify({ erro: 'método não permitido' }));
  }
  const estatico = ESTATICOS.get(caminho);
  if (!estatico) return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));

  // Uma entrada do mapa apontando para arquivo inexistente derrubaria o
  // PROCESSO: `readFileSync` lança de dentro do listener de `http`, e um throw
  // síncrono ali é `uncaughtException`. O mapa tinha `graficos.js`, que nunca
  // existiu — bastava um GET nele para o app morrer (ADR-0018).
  let conteudo;
  try {
    conteudo = fs.readFileSync(path.join(DIR_WEB, estatico.arquivo));
  } catch (e) {
    log.erro('http', `estático ausente: ${estatico.arquivo} (${e.code})`);
    return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));
  }
  return responder(res, 200, cabecalhosDeDocumento(estatico.tipo), conteudo);
}

/**
 * Junta os bytes do corpo, com um teto. Não interpreta nada.
 *
 * Extraído de `lerCorpo` em vez de duplicado: o teto é a proteção contra corpo
 * infinito, e uma segunda cópia dele divergiria na primeira vez que fosse
 * ajustado.
 *
 * ⛔ O 413 TEM DE CHEGAR AO CLIENTE (ADR-0059 §4).
 *
 * Havia um `req.destroy()` aqui, antes do `reject`. O servidor calculava o 413
 * certo e o registrava no log — e o cliente nunca o via: destruir a socket com
 * o corpo ainda subindo aborta a conexão, e quem estava do outro lado recebia
 * `ECONNRESET`. Um erro de tamanho, que é do CLIENTE e tem conserto óbvio
 * ("mande menos"), chegava como falha de rede, que não tem conserto nenhum. O
 * mesmo valia para o webhook acima de 256 KB — e ali o custo é maior, porque o
 * Stripe reentrega o que parece falha de transporte.
 *
 * A correção NÃO é deixar de proteger a memória: os pedaços já lidos são
 * LIBERADOS no estouro e nada mais é acumulado. O que continua é a leitura da
 * socket, descartando cada pedaço — sem custo de memória — para que o cliente
 * termine de escrever e possa então LER a resposta que já está no caminho. O
 * `Connection: close` do `catch` fecha a conexão depois disso, não antes.
 *
 * ⚠️ E era isso que o código NÃO fazia: o parágrafo acima descrevia a intenção,
 * e o `reject` no instante do estouro a contradizia — a resposta saía junto com
 * o fechamento, ainda com o cliente escrevendo. Ver abaixo (M-BL-02).
 *
 * ⛔ O PRAZO DE DRENAGEM, e por que ele não é generosidade (M-BL-02).
 *
 * Quando o corpo estoura, o servidor tem de responder 413 **e** fechar a
 * conexão: o que sobrou de corpo não é começo de requisição nenhuma. A ordem
 * entre as duas é que era o defeito, e ela é sutil.
 *
 * Rejeitar no instante do estouro faz a resposta sair e a socket fechar
 * enquanto o cliente AINDA ESTÁ ESCREVENDO. O resto do corpo chega numa socket
 * fechada, o sistema operacional devolve RST, e o `ECONNRESET` atropela o 413
 * antes de o cliente tê-lo lido. O status foi calculado certo, escrito certo, e
 * morreu no fio — que é exatamente o defeito que o ADR-0059 §4 fechou pela
 * outra ponta (o `req.destroy()` explícito), e que voltou por esta.
 *
 * Então o estouro passa a ser anotado, não lançado: os pedaços seguintes
 * continuam sendo descartados, e o 413 só é lançado quando o cliente termina de
 * falar. Aí a resposta sai numa socket que os dois lados sabem que está viva.
 *
 * ⚠️ E a drenagem tem TETO, nas duas dimensões, porque sem teto ela seria um
 * jeito de o limite deixar de existir — bastaria mandar 10 GB para o servidor
 * aceitar 10 GB, educadamente, antes de dizer que o limite é 32 MB:
 *
 *   - em BYTES: aceita-se drenar mais um `limite` além do limite. O pior caso
 *     é o dobro do que já se aceitava, e não uma ordem de grandeza nova;
 *   - em TEMPO: um cliente que estoura e depois emudece prenderia a conexão
 *     pelo timeout do servidor. Passado o prazo, a socket morre.
 *
 * Estourado o teto, a socket cai — e aí o `ECONNRESET` do cliente é a resposta
 * CERTA, não o defeito. A diferença entre os dois casos é quem passou do ponto.
 */
const PRAZO_DRENAGEM_MS = 5000;

function lerCorpoCru(req, limite) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(Buffer.alloc(0));

  return new Promise((resolve, reject) => {
    let pedacos = [];
    let tamanho = 0;
    let estourou = false;
    let excedente = 0;
    let relogio = null;

    const erroDeLimite = () => {
      const e = new Error('corpo da requisição excede o limite');
      e.status = 413;
      e.encerrarConexao = true;
      return e;
    };

    const pararRelogio = () => { if (relogio) { clearTimeout(relogio); relogio = null; } };

    // Passou do teto (bytes ou tempo): a conexão morre AGORA, e o 413 vai ser
    // escrito numa socket que talvez já não exista. Isso é aceitável aqui e não
    // era no caso de cima: este cliente já ignorou o limite duas vezes.
    const cortar = () => {
      pararRelogio();
      req.destroy();
      reject(erroDeLimite());
    };

    req.on('data', (c) => {
      if (estourou) {
        // Depois do estouro cada pedaço é DESCARTADO, não guardado: a memória
        // fica presa no teto, e a socket continua drenando para que o cliente
        // termine de escrever antes de a resposta sair.
        excedente += c.length;
        if (excedente > limite) cortar();
        return;
      }
      tamanho += c.length;
      if (tamanho > limite) {
        estourou = true;
        pedacos = []; // nada do que veio será usado; solta agora
        relogio = setTimeout(cortar, PRAZO_DRENAGEM_MS);
        // Sem `unref`, um cliente que estourou e emudeceu segura o processo
        // inteiro de pé pelos 5 segundos — inclusive o encerramento do teste.
        relogio.unref?.();
        return;
      }
      pedacos.push(c);
    });

    req.on('end', () => {
      pararRelogio();
      if (estourou) reject(erroDeLimite());
      else resolve(Buffer.concat(pedacos));
    });

    req.on('error', (e) => {
      pararRelogio();
      // Se já havia estourado, o erro de socket é CONSEQUÊNCIA do estouro, e o
      // 413 é o diagnóstico honesto — reportar a falha de rede aqui esconderia
      // a causa atrás do sintoma.
      reject(estourou ? erroDeLimite() : e);
    });
  });
}

function lerCorpo(req) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(null);

  return lerCorpoCru(req, LIMITE_CORPO).then((bytes) => {
    const texto = bytes.toString('utf8');
    if (!texto.trim()) return {};
    try {
      return JSON.parse(texto);
    } catch {
      const e = new Error('corpo não é JSON válido');
      e.status = 400;
      throw e;
    }
  });
}

function responder(res, status, cabecalhos, corpo) {
  if (res.headersSent) return;
  res.writeHead(status, cabecalhos);
  res.end(corpo);
}
