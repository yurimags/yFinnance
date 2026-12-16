/**
 * api.mjs — tabela de rotas.
 *
 * Uma entrada por endpoint: método, caminho e manipulador. O roteador usa
 * esta tabela também para decidir 404 vs 405, então declarar aqui é o que
 * torna a rota existente para todos os efeitos.
 */
import path from 'node:path';
import fs from 'node:fs';
import { abrir, fechar, transacao, verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, schemaDoTenant } from '../core/banco.mjs';
import {
  versaoDoSchema, listarAplicadas, pendentes as migracoesPendentes, DIR_MIGRATIONS_TENANT,
} from '../core/migracoes.mjs';
import { exportarProtegido } from '../dominio/exportacao-protegida.mjs';
import { analisarMultipart, TETO_CORPO_UPLOAD } from './multipart.mjs';
import { hojeISO, carimbo, FUSO } from '../core/datas.mjs';
import * as contas from '../dominio/contas.mjs';
import * as categorias from '../dominio/categorias.mjs';
import * as transacoes from '../dominio/transacoes.mjs';
import * as auditoria from '../dominio/auditoria.mjs';
import * as direitos from '../dominio/direitos.mjs';
import * as atendimento from '../dominio/atendimento.mjs';
import * as riscoCobranca from '../dominio/cobranca-risco.mjs';
import * as importacao from '../dominio/importacao.mjs';
import * as faturas from '../dominio/faturas.mjs';
import * as parcelamentos from '../dominio/parcelamentos.mjs';
import * as reconciliacao from '../dominio/reconciliacao.mjs';
import * as assinaturas from '../dominio/assinaturas.mjs';
import * as orcamentos from '../dominio/orcamentos.mjs';
import * as fluxo from '../dominio/fluxo.mjs';
import * as relatorios from '../dominio/relatorios.mjs';

import * as entrada from '../dominio/entrada.mjs';
import * as assistente from '../dominio/assistente.mjs';
import * as telegramVinculo from '../dominio/telegram-vinculo.mjs';
import * as usoAdmin from '../dominio/uso-admin.mjs';
import * as metaVinculo from '../dominio/meta-vinculo.mjs';
import { CANAIS_META, traduzirWebhook as traduzirWebhookMeta, traduzirStatusWhatsApp } from '../integracoes/meta-mensagens.mjs';
import { createHmac } from 'node:crypto';
import * as auth from '../dominio/auth.mjs';
import { listarAprendido, esquecer, categorizar } from '../dominio/categorizar.mjs';
import { cookieDeRefresh, cookieApagado, lerCookie, tokenDeAdmin, tokensIguais } from './seguranca.mjs';
/**
 * ⚠️ De `core/exclusao.mjs`, e NÃO de `provisionar.mjs` — que a reexporta.
 * Importar `provisionar.mjs` aqui fecharia o ciclo `api → provisionar → app →
 * rotas → api`. O motivo inteiro está no cabeçalho de `core/exclusao.mjs`.
 */
import { excluirAssinante, CONFIRMACAO_EXCLUSAO, CONFIRMACAO_EXCLUSAO_OPERADOR } from '../core/exclusao.mjs';
/**
 * ⚠️ `core/assinantes.mjs` e `core/tenant.mjs` entram AQUI na fase de
 * administração, e a direção continua legal: `http/` já importava `core/` em
 * `db`, `backup`, `datas`, `modo` e `exclusao`. O que NÃO pode acontecer é o
 * inverso — `core/` importando `http/` —, e nada disto o faz.
 */
import * as assinantes from '../core/assinantes.mjs';
import { schemaExiste } from '../core/esquemas.mjs';
import * as admins from '../dominio/admin.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import * as cobranca from '../cobranca.mjs';
import * as cadastro from './cadastro.mjs';
import * as google from './google.mjs';
import * as adesao from './adesao.mjs';
import * as trocaPlano from './troca-plano.mjs';
import * as log from '../core/log.mjs';
import { comCicloTenant, lerComCicloTenant } from '../core/ciclo-tenant.mjs';
import { ambienteHospedado } from '../core/ambiente-hospedado.mjs';
import {
  criarServicoOpenFinance, FINALIDADE_OPEN_FINANCE, ESCOPO_OPEN_FINANCE,
  VALIDADE_DIAS_OPEN_FINANCE, TERMO_VERSAO_OPEN_FINANCE,
} from '../dominio/open-finance.mjs';

export const ROTAS = [];

function rota(metodo, caminho, manipular, opcoes = {}) {
  ROTAS.push({ metodo, caminho, manipular, ...opcoes });
}

const idDe = (params, nome = 'id') => {
  const n = Number(params[nome]);
  if (!Number.isInteger(n)) {
    const e = new Error('identificador inválido');
    e.status = 400;
    throw e;
  }
  return n;
};

function chaveDeParcelamento(corpo) {
  const chave = corpo?.chave_idempotencia;
  if (typeof chave !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(chave)) {
    throw new contas.ErroDeDominio('informe uma chave de idempotência válida para este pedido de parcelamento', { campo: 'chave_idempotencia' });
  }
  return chave;
}

// ---------------------------------------------------------------------------
// Open Finance local
// ---------------------------------------------------------------------------

const openFinance = criarServicoOpenFinance(); // await-ok: a fábrica é síncrona, os métodos retornam Promises.

function rotaOpenFinance(metodo, caminho, manipular, status = 200) {
  rota(metodo, '/api/open-finance' + caminho, ({ ctx, db, usuario, params, corpo, query }) => {
    if (!ctx.openFinanceFicticio) throw new contas.ErroDeDominio('Open Finance indisponível.', { status: 404 });
    if (!usuario?.sub) throw new contas.ErroDeDominio('Entre na sua conta para acessar o Open Finance.', { status: 401 });
    return manipular(db, usuario.sub, params, corpo, query);
  }, { status, caminhoNoLog: '/api/open-finance' + caminho, ocultarFalhasInternas: true });
}

rotaOpenFinance('GET', '', async (db, usuarioId) => ({
  modo: 'ficticio',
  instituicoes: openFinance.instituicoes(),
  conexoes: await openFinance.listar(db, usuarioId),
  finalidade: FINALIDADE_OPEN_FINANCE,
  escopo: ESCOPO_OPEN_FINANCE,
  validade_dias: VALIDADE_DIAS_OPEN_FINANCE,
  termo_versao: TERMO_VERSAO_OPEN_FINANCE,
}));

rotaOpenFinance('POST', '/conexoes', async (db, usuarioId, _params, corpo) => ({
  conexao: await openFinance.criar(db, usuarioId, { instituicao_id: corpo?.instituicao_id }),
}), 201);

rotaOpenFinance('POST', '/conexoes/:id/consentir', async (db, usuarioId, { id }, corpo) => ({
  conexao: await openFinance.consentir(db, usuarioId, id, {
    aceite: corpo?.aceite,
    termo_versao: corpo?.termo_versao,
  }),
}));

rotaOpenFinance('POST', '/conexoes/:id/sincronizar', (db, usuarioId, { id }) =>
  openFinance.sincronizar(db, usuarioId, id));

rotaOpenFinance('POST', '/conexoes/:id/revogar', async (db, usuarioId, { id }) => ({
  conexao: await openFinance.revogar(db, usuarioId, id),
}));

rotaOpenFinance('GET', '/conexoes/:id/transacoes', async (db, usuarioId, { id }, _corpo, query) => ({
  transacoes: await openFinance.extrato(db, usuarioId, id, {
    limite: query.limite === undefined ? undefined : Number(query.limite),
    antes_de: query.antes_de === undefined ? null : Number(query.antes_de),
  }),
}));

// ---------------------------------------------------------------------------
// Saúde e diagnóstico
// ---------------------------------------------------------------------------

rota('GET', '/api/saude', () => ({ ok: true }), { status: 200 });

async function lerConfiguracoes(db) {
  const linhas = await db.todos('select chave, valor from configuracoes order by chave');
  return Object.fromEntries(linhas.map(({ chave, valor }) => [chave, valor]));
}

async function contarTransacoes(db) {
  const { n } = await db.um('select count(*)::int as n from transacoes');
  return n;
}

rota('GET', '/api/base', ({ ctx, db }) => lerComCicloTenant(ctx.tenant, db, async (leitor) => {
  const opcoes = { incluirArquivadas: true };
  const listaDeContas = await contas.listar(leitor, opcoes);
  const listaDeCategorias = await categorias.listar(leitor, opcoes);
  return {
    contas: listaDeContas,
    consolidado: await contas.consolidado(leitor, opcoes, listaDeContas),
    categorias: listaDeCategorias,
    arvore: await categorias.arvore(leitor, opcoes, listaDeCategorias),
    configuracoes: await lerConfiguracoes(leitor),
    open_finance_disponivel: ctx.openFinanceFicticio,
    banco: { linhas: { transacoes: await contarTransacoes(leitor) } },
  };
}), { status: 200 });

rota('GET', '/api/estado', ({ ctx, db }) => lerComCicloTenant(ctx.tenant, db, async () => {
  const config = await lerConfiguracoes(db);
  return {
    app: { nome: 'yFinnance', fase: 7, iniciado_em: ctx.iniciadoEm },
    /**
     * ⛔ `sqlite` SAIU e NADA tomou o lugar dele.
     *
     * A tentação era trocar por `select version()` do Postgres. Ela seria uma
     * ampliação: `EXPOEM_INFRAESTRUTURA` é um portão de pertinência EXATA
     * (`tests/vazamento-infra.test.mjs`), e um campo novo com a versão do
     * banco daria ao assinante um dado de infraestrutura que ele não tinha —
     * justamente o tipo de coisa que o ADR-0055 existe para conter.
     *
     * O que substitui, e é o que o assinante de fato precisa saber, é a
     * versão do SCHEMA — que é informação do PRODUTO, e já está em `banco`.
     */
    ambiente: {
      node: process.version,
      plataforma: `${process.platform} ${process.arch}`,
      fuso: FUSO,
      hoje: hojeISO(),
    },
    // Hospedado é o único modo: a função do Vercel não escuta em porta
    // nenhuma, e o processo em container liga em todas as interfaces.
    rede: {
      endereco: 'todas as interfaces',
      porta: ctx.porta,
      somenteLoopback: false,
    },
    banco: {
      // ⛔ O caminho de disco nunca sai numa resposta (invariante 23). Agora
      // não existe caminho nenhum — o campo fica `null` cravado para que a
      // tela distinga "não é para você ver" de "servidor antigo".
      caminho: null,
      bytes: await tamanhoDoBancoBytes(db),
      versao_schema: await versaoDoSchema(db),
      tabelas: await tabelasDeUsuario(db),
      migracoes: (await listarAplicadas(db)).map((m) => ({ nome: m.nome, aplicada_em: m.aplicada_em, duracao_ms: m.duracao_ms })),
      linhas: {
        contas: (await db.um('select count(*)::int as n from contas')).n,
        transacoes: await contarTransacoes(db),
        categorias: (await db.um('select count(*)::int as n from categorias')).n,
      },
    },
    integridade: await verificarIntegridade(db, { pendentes: await migracoesPendentes(db, DIR_MIGRATIONS_TENANT) }),
    /**
     * ⛔ O BACKUP NÃO É MAIS OPERAÇÃO DE ROTA, e este campo diz isso em vez de
     * mentir com uma lista vazia.
     *
     * Enquanto era `VACUUM INTO` num volume, o app podia se copiar sozinho e
     * listar as cópias. Em Postgres a cópia é `pg_dump --schema`, um processo
     * externo que uma função serverless não executa e que não teria onde
     * escrever se executasse. Quem faz backup é o operador, com
     * `npm run backup`.
     *
     * ⚠️ `disponivel: false` é resposta HONESTA, e é a razão de o campo ficar:
     * sumir com ele faria a tela não distinguir "este servidor não faz backup
     * por rota" de "servidor antigo que não responde isso".
     */
    backups: {
      diretorio: null,
      disponivel: false,
      motivo: 'o backup é operação de operador (pg_dump), não de rota',
      ultimo_automatico: ctx.ultimoBackupAutomatico,
    },
    configuracoes: config,
    open_finance_disponivel: ctx.openFinanceFicticio,
  };
}), { status: 200 });

rota('GET', '/api/integridade', async ({ db, ctx }) => {
  const r = await verificarIntegridade(db, { pendentes: await migracoesPendentes(db, DIR_MIGRATIONS_TENANT) });
  const inv = ctx.invariantes ? await ctx.invariantes(db) : { ok: true, problemas: [] };
  const tudo = { ok: r.ok && inv.ok, banco: r, invariantes: inv };
  return { ...tudo, __status: tudo.ok ? 200 : 409 };
}, { status: 200 });

/**
 * ⛔ ELA RECUSA, e recusar é o comportamento certo — não um buraco.
 *
 * O backup deixou de ser algo que o app faz em si mesmo: em Postgres ele é
 * `pg_dump --schema`, processo externo, e numa função serverless não há nem
 * como executá-lo nem onde escrever o arquivo. Uma rota que "funcionasse"
 * aqui gravaria num sistema de arquivos que some no fim da invocação, e o
 * titular clicaria em "fazer backup", receberia 200, e não teria backup
 * nenhum. **Isso é pior que a recusa.**
 *
 * ⚠️ A rota FICA, em vez de sumir: 501 com motivo diz "isto mudou de lugar";
 * um 404 diria "esta versão é velha", que é falso e manda procurar no lugar
 * errado. E `/api/exportar` logo abaixo continua entregando os dados — a
 * garantia contra lock-in não depende desta rota.
 */
rota('POST', '/api/backup', () => {
  const e = new Error('o backup passou a ser operação de operador (pg_dump --schema), e não de rota. Use `npm run backup`. Para levar os seus dados, use POST /api/exportar.');
  e.status = 501;
  throw e;
});

/**
 * ⛔ A exportação de RETENÇÃO — a única rota deste app feita para quem NÃO tem
 * mais direito de uso.
 *
 * O ADR-0041 §5 promete 90 dias de retenção *"com exportação"*, e até a Fase D
 * a promessa estava cumprida no DISCO e não na PORTA: o dado existia e o titular
 * não o alcançava sozinho. `/api/exportar` está fora de `SEM_ASSINATURA` — e tem
 * de continuar —, então o cancelado levava 402 nela.
 *
 * Ela devolve os dados NO CORPO, e não um arquivo no diretório de backups, por
 * dois motivos: o titular não tem acesso ao disco do servidor, e escrever ali
 * deixaria mais uma cópia dos dados de um cliente cancelado no volume que a
 * exclusão de retenção existe para esvaziar.
 *
 * Quem pode chegar aqui é decidido em `rotas.mjs`, pelo conjunto `RETENCAO`, e
 * NÃO por afrouxamento de `SEM_ASSINATURA`: a regra é mais estreita que a de
 * qualquer outra rota — `estado === 'cancelada'` E dentro do prazo.
 */
rota('GET', '/api/retencao/exportar', ({ db, ctx, usuario }) =>
  exportarProtegido({ db, ctx, usuario, modo: 'retencao' }), { status: 200 });

/**
 * ⛔ ELA PASSA A DEVOLVER OS DADOS NO CORPO, e não um arquivo no volume.
 *
 * A promessa é a garantia contra lock-in, e ela é do TITULAR: ele tem de
 * conseguir levar os próprios dados embora. Escrever num diretório do
 * servidor nunca cumpriu isso sozinho — o titular não tem acesso ao disco —,
 * e agora nem diretório existe.
 *
 * ⚠️ É a mesma forma de `/api/retencao/exportar`, e a duplicação é
 * deliberada: as duas entregam o mesmo JSON, mas quem pode chamar cada uma é
 * decidido em `rotas.mjs` por conjuntos diferentes — esta exige assinatura em
 * dia, aquela é a única porta de quem já cancelou.
 */
rota('POST', '/api/exportar', async ({ db, ctx, usuario }) => {
  const saida = await exportarProtegido({ db, ctx, usuario });
  log.info('backup', `exportação JSON entregue no corpo: ${Object.keys(saida.tabelas).length} tabela(s)`);
  return saida;
});

rota('GET', '/api/auditoria', async ({ db, query }) => ({
  registros: await auditoria.listar(db, {
    entidade: query.entidade ?? null,
    entidadeId: query.entidade_id ? Number(query.entidade_id) : null,
    limite: Math.min(Number(query.limite ?? 100), 500),
  }),
}), { status: 200 });

rota('PUT', '/api/configuracoes/:chave', async ({ db, params, corpo }) => {
  const chave = String(params.chave);
  const atual = await db.um('select * from configuracoes where chave = $1', [chave]);
  if (!atual) {
    const e = new Error('configuração não encontrada');
    e.status = 404;
    throw e;
  }
  await db.executar('update configuracoes set valor = $1, atualizado_em = $2 where chave = $3',
    [String(corpo.valor), new Date().toISOString(), chave]);
  await auditoria.registrar(db, {
    entidade: 'configuracao',
    acao: 'atualizar',
    antes: { chave, valor: atual.valor },
    depois: { chave, valor: String(corpo.valor) },
  });
  return { chave, valor: String(corpo.valor) };
}, { status: 200 });

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

rota('GET', '/api/contas', async ({ db, query }) => {
  const opcoes = { incluirArquivadas: query.arquivadas === '1' };
  const lista = await contas.listar(db, opcoes);
  return { contas: lista, consolidado: await contas.consolidado(db, opcoes, lista), tipos: contas.TIPOS };
}, { status: 200 });

rota('POST', '/api/contas', ({ db, corpo }) => contas.criar(db, corpo));
/**
 * ⛔ O `await` DENTRO DO PARÊNTESES É O QUE FAZ ESTA ROTA DAR 404.
 *
 * As cinco rotas `GET /api/<coisa>/:id` estavam escritas assim:
 *
 *     ({ db, params }) => coisas.porId(db, idDe(params)) ?? naoEncontrado('coisa')
 *
 * `porId` é **async**. Uma Promise nunca é `null` nem `undefined`, então o
 * `??` NUNCA disparava: `naoEncontrado` era código morto nas cinco. O
 * framework resolvia a Promise e devolvia `null` com **status 200**.
 *
 * ⚠️ O sintoma é caro e não parece um erro: `GET /api/faturas/999` respondia
 * `200 null` para uma fatura que não existe. Um cliente que confere o status
 * — que é o que um cliente faz — trata isso como sucesso.
 *
 * É a mesma família do B-7 (Promise espalhada devolvendo 200 quase vazia) e do
 * B-9 (`await f().x` lendo a Promise): o `await` no lugar errado, ou ausente,
 * atravessa a fronteira HTTP em silêncio. Ver o ADR do R.8 e o portão
 * `await-esquecido`.
 */
rota('GET', '/api/contas/:id', async ({ db, params }) => (await contas.porId(db, idDe(params))) ?? naoEncontrado('conta'), { status: 200 });
rota('PUT', '/api/contas/:id', ({ db, params, corpo }) => contas.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/contas/:id', ({ db, params }) => contas.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

rota('GET', '/api/categorias', async ({ db, query }) => {
  const opcoes = { incluirArquivadas: query.arquivadas === '1' };
  const lista = await categorias.listar(db, opcoes);
  return { categorias: lista, arvore: await categorias.arvore(db, opcoes, lista), tipos: categorias.TIPOS };
}, { status: 200 });

rota('POST', '/api/categorias', ({ db, corpo }) => categorias.criar(db, corpo));

/**
 * Sugestão de categoria para a folha do +. Leitura pura: usa o mesmo
 * `categorizar()` do assistente, mas não chama `aprender()` e não registra
 * nada. A categoria arquivada não é oferecida, e o nome vai junto para a tela
 * não depender da lista carregada.
 */
rota('GET', '/api/categorias/sugerir', async ({ db, query }) => {
  const sentido = query.sentido ?? 'saida';
  if (!['saida', 'entrada'].includes(sentido)) throw new contas.ErroDeDominio('sentido deve ser saida ou entrada', { campo: 'sentido' });
  const descricao = contas.limitarTexto(String(query.descricao ?? ''), 'descricao', { rotulo: 'descrição' }).trim();
  if (!descricao) return { sugestao: null };
  const escolha = await categorizar(db, { termo: descricao, sentido });
  if (!escolha) return { sugestao: null };
  const cat = await db.um('select categoria_id, nome from categorias where categoria_id = $1 and arquivada = 0', [escolha.categoriaId]);
  if (!cat) return { sugestao: null };
  return { sugestao: { categoria_id: Number(cat.categoria_id), nome: cat.nome, motivo: escolha.motivo, confianca: escolha.confianca } };
}, { status: 200 });
rota('PUT', '/api/categorias/:id', ({ db, params, corpo }) => categorias.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/categorias/:id', ({ db, params }) => categorias.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Transações
// ---------------------------------------------------------------------------

rota('GET', '/api/transacoes', ({ db, query }) =>
  transacoes.listar(db, query, { incluirTotais: true }), { status: 200 });

rota('GET', '/api/transacoes/totais', ({ db, query }) => transacoes.totais(db, query), { status: 200 });
rota('GET', '/api/transacoes/meses', async ({ db, query }) => ({ meses: await transacoes.mesesComMovimento(db, query.regime) }), { status: 200 });
rota('GET', '/api/transacoes/sugestoes', async ({ db, query }) => ({ sugestoes: await transacoes.sugestoes(db, query.termo) }), { status: 200 });
rota('GET', '/api/tags', async ({ db }) => ({ tags: await transacoes.listarTags(db) }), { status: 200 });

rota('POST', '/api/transacoes', ({ db, corpo }) => transacoes.criar(db, corpo, { contexto: 'lançamento manual' }));
rota('POST', '/api/transacoes/lote', ({ db, corpo }) => transacoes.emLote(db, corpo.ids, corpo.mudancas), { status: 200 });
rota('GET', '/api/transacoes/:id', async ({ db, params }) => (await transacoes.porId(db, idDe(params))) ?? naoEncontrado('lançamento'), { status: 200 });
rota('PUT', '/api/transacoes/:id', ({ db, params, corpo }) => transacoes.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/transacoes/:id', ({ db, params }) => transacoes.excluir(db, idDe(params)), { status: 200 });

// Converte um lançamento à vista já registrado em parcelamento (regra 6.5).
// Fica aqui, e não em /api/parcelamentos, porque o recurso de entrada é o
// lançamento: é ele que deixa de existir.
rota('POST', '/api/transacoes/:id/parcelar', ({ db, params, corpo, usuario }) => parcelamentos.parcelar(db, idDe(params), {
  numero_parcelas: Number(corpo?.numero_parcelas),
  chave_idempotencia: chaveDeParcelamento(corpo),
  usuarioId: usuario?.sub,
}));

// ---------------------------------------------------------------------------
// Importação (Fase 2)
// ---------------------------------------------------------------------------

/**
 * ⛔ A IMPORTAÇÃO VOLTOU, POR OUTRA PORTA (Fase R — revoga parte do ADR-0062).
 *
 * ## O que o ADR-0062 desligou, e por quê
 *
 * Três rotas liam o extrato de um diretório do servidor, POR NOME: o fluxo
 * nasceu de um app que rodava na máquina do dono, que largava o arquivo numa
 * pasta. Numa função Vercel não há disco entre invocações, e a pasta estaria
 * sempre vazia — respondendo com sucesso APARENTE: uma lista `[]` que parece
 * "nenhum extrato para importar", e um "não encontrado" para um arquivo que o
 * cliente acabou de enviar. Nenhuma das duas parece defeito do servidor.
 *
 * Desligar com **501 e motivo** foi a decisão certa, e continua sendo: das três
 * respostas possíveis, era a única verdadeira.
 *
 * ## O que mudou agora
 *
 * Os bytes passam a chegar por `POST /api/importar/upload` e a morar em
 * `arquivos_importados` — `bytea`, dentro do schema do assinante. Daí em
 * diante a importação é endereçada por **id**, nunca por nome.
 *
 * ⛔ `bytea` e não Blob/S3/Storage porque cabe na **regra 8** (uma dependência
 * de NPM, exatamente `pg`). E de quebra o isolamento do ADR-0041, o
 * `pg_dump --schema` do resguardo e o `drop schema … cascade` da retenção já
 * alcançam os bytes sem uma linha a mais — um bucket externo teria de repetir
 * as três coisas, e cada repetição é uma chance de esquecer uma.
 *
 * ⚠️ **`confirmar` não mudou uma linha**, porque sempre recebeu os itens no
 * CORPO. Isso não foi sorte: está escrito no ADR-0062 como a razão de ela ter
 * ficado de pé enquanto as outras três caíam.
 *
 * O prazo de vida dos bytes é de 30 dias e mora na COLUNA `expira_em`. Ver
 * `PRAZO_ARQUIVO_DIAS` e a migration `tenant/003`.
 */

/**
 * ⛔ A ÚNICA ROTA DESTE APP QUE RECEBE `multipart/form-data`.
 *
 * Ela é mutação, e por isso passa por tudo o que uma mutação passa: `Origin`,
 * método, sessão e entitlement — nada aqui é exceção a nada.
 *
 * ⚠️ `corpoCru: true` porque o corpo não é JSON. E `limiteCorpo` próprio
 * porque o teto do webhook (256 KiB) recusaria todo extrato de verdade; quem
 * corta em 11 MiB é `lerCorpoCru`, na socket, sem acumular o excedente.
 *
 * ⛔ Ela **não interpreta o arquivo**. Guarda os bytes e devolve o id. Quem
 * descobre se aquilo é OFX, CSV ou PDF é `inspecionar`/`previa`, olhando o
 * conteúdo — o `Content-Type` declarado vai para a coluna de diagnóstico e
 * nunca escolhe parser.
 */
rota('POST', '/api/importar/upload', async ({ db, corpo, req }) => {
  const { arquivos } = analisarMultipart(corpo, req.headers['content-type']);
  const [arquivo] = arquivos;
  return importacao.guardarArquivo(db, {
    nome: arquivo.nome,
    tipoDeclarado: arquivo.tipo,
    conteudo: arquivo.conteudo,
  });
}, { corpoCru: true, limiteCorpo: TETO_CORPO_UPLOAD });

rota('GET', '/api/importar/arquivos', async ({ db }) => ({ arquivos: await importacao.listarArquivos(db) }), { status: 200 });

rota('POST', '/api/importar/inspecionar', ({ db, corpo }) => importacao.inspecionar(db, corpo.arquivo_id, {
  delimitador: corpo.delimitador ?? null,
  temCabecalho: corpo.tem_cabecalho ?? null,
}), { status: 200 });

/**
 * `arquivo_ids` (vários meses da mesma conta ou do mesmo cartão) e `escolhas`
 * (o que a pessoa decidiu sobre pagamento de fatura, transferência e estorno)
 * entraram na etapa 3. `arquivo_id` sozinho continua valendo.
 */
const escolhasDoCorpo = (corpo) => (corpo.escolhas && typeof corpo.escolhas === 'object' && !Array.isArray(corpo.escolhas)
  ? corpo.escolhas : {});

const parametrosImportacao = (corpo) => ({
  arquivoId: corpo.arquivo_id ?? null,
  arquivoIds: Array.isArray(corpo.arquivo_ids) ? corpo.arquivo_ids : null,
  escolhas: escolhasDoCorpo(corpo),
  contaId: corpo.conta_id,
  formato: corpo.formato,
  mapeamento: corpo.mapeamento ?? null,
  temCabecalho: corpo.tem_cabecalho ?? null,
  delimitador: corpo.delimitador ?? null,
  formatoData: corpo.formato_data ?? 'auto',
  inverterSinal: corpo.inverter_sinal ?? null,
  mesReferencia: corpo.mes_referencia ?? null,
  mesesReferencia: corpo.meses_referencia && typeof corpo.meses_referencia === 'object' && !Array.isArray(corpo.meses_referencia)
    ? corpo.meses_referencia : {},
  revisoes: corpo.revisoes && typeof corpo.revisoes === 'object' && !Array.isArray(corpo.revisoes)
    ? corpo.revisoes : {},
});
rota('POST', '/api/importar/previa', ({ db, corpo }) => importacao.previsualizar(db, parametrosImportacao(corpo)), { status: 200 });
rota('GET', '/api/importar/lotes', async ({ db }) => ({ lotes: await importacao.listarLotes(db) }), { status: 200 });
rota('GET', '/api/importar/perfis', async ({ db }) => ({ perfis: await importacao.listarPerfis(db) }), { status: 200 });

rota('POST', '/api/importar/confirmar', ({ db, corpo }) => {
  const anteriores = Array.isArray(corpo.arquivos) ? corpo.arquivos : (Array.isArray(corpo.itens) ? corpo.itens : []);
  const parametros = parametrosImportacao({
    ...corpo, arquivo_ids: corpo.arquivo_ids ?? (corpo.arquivo_id != null
      ? null : [...new Set(anteriores.map((a) => a?.arquivo_id).filter(Boolean))]),
  });
  return importacao.confirmarArquivos(db, {
    parametros, hashesAceitos: Array.isArray(corpo.hashes_aceitos) ? corpo.hashes_aceitos : [],
    revisado: corpo.revisado, categoriaPadraoId: corpo.categoria_padrao_id ?? null,
    observacao: corpo.observacao ?? '',
  });
});

rota('POST', '/api/importar/perfis', ({ db, corpo }) => importacao.salvarPerfil(db, {
  nome: corpo.nome,
  formato: corpo.formato,
  delimitador: corpo.delimitador,
  mapeamento: corpo.mapeamento,
  temCabecalho: corpo.tem_cabecalho,
  formatoData: corpo.formato_data,
  encoding: corpo.encoding,
  assinatura: corpo.assinatura,
}));

rota('DELETE', '/api/importar/lotes/:id', ({ db, params }) => importacao.desfazer(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Faturas de cartão (Fase 3 — regras 6.3 e 6.4)
// ---------------------------------------------------------------------------

rota('GET', '/api/faturas', async ({ db, query }) => ({
  faturas: await faturas.listar(db, {
    contaId: query.conta_id ? Number(query.conta_id) : null,
    limite: Math.min(Number(query.limite ?? 36), 240),
  }),
}), { status: 200 });

rota('GET', '/api/faturas/projecao', ({ db, query }) => {
  if (!query.conta_id) {
    const e = new Error('informe conta_id: a projeção é de um cartão específico');
    e.status = 400;
    e.campo = 'conta_id';
    throw e;
  }
  return faturas.projetar(db, Number(query.conta_id), {
    meses: Math.min(Math.max(Number(query.meses ?? 12), 1), 36),
  });
}, { status: 200 });

rota('POST', '/api/faturas/vincular', ({ db, corpo }) => faturas.vincularCompras(db, corpo.conta_id), { status: 200 });

rota('GET', '/api/faturas/:id', async ({ db, params }) => (await faturas.porId(db, idDe(params))) ?? naoEncontrado('fatura'), { status: 200 });

rota('POST', '/api/faturas/:id/pagamento', ({ db, params, corpo }) => faturas.registrarPagamento(db, idDe(params), {
  contaOrigemId: corpo.conta_origem_id,
  data: corpo.data ?? null,
  valorCentavos: corpo.valor_centavos ?? null,
  metodo: corpo.metodo ?? 'boleto',
}));

rota('DELETE', '/api/faturas/:id/pagamento', ({ db, params }) => faturas.desfazerPagamento(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Parcelamentos (Fase 3 — regra 6.5)
// ---------------------------------------------------------------------------

rota('GET', '/api/parcelamentos', async ({ db, query }) => ({
  parcelamentos: await parcelamentos.listar(db, { contaId: query.conta_id ? Number(query.conta_id) : null }),
}), { status: 200 });

rota('GET', '/api/parcelamentos/nao-agrupados', ({ db, query }) => ({
  grupos: query.conta_id ? parcelamentos.detectarNaoAgrupadas(db, Number(query.conta_id)) : [],
}), { status: 200 });

rota('POST', '/api/parcelamentos', ({ db, corpo, usuario }) => parcelamentos.criar(db,
  { ...corpo, chave_idempotencia: chaveDeParcelamento(corpo) }, { usuarioId: usuario?.sub }));
rota('GET', '/api/parcelamentos/:id', async ({ db, params }) => (await parcelamentos.porId(db, idDe(params))) ?? naoEncontrado('parcelamento'), { status: 200 });
rota('PUT', '/api/parcelamentos/:id', ({ db, params, corpo }) => parcelamentos.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/parcelamentos/:id', ({ db, params }) => parcelamentos.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Reconciliação (Fase 3 — regra 6.10)
// ---------------------------------------------------------------------------

rota('GET', '/api/reconciliacoes', async ({ db, query }) => ({
  reconciliacoes: await reconciliacao.listar(db, { contaId: query.conta_id ? Number(query.conta_id) : null }),
}), { status: 200 });

// Só compara; não grava nada. É o que a tela chama enquanto eu digito.
rota('POST', '/api/reconciliacoes/analisar', ({ db, corpo }) => reconciliacao.analisar(db, {
  contaId: corpo.conta_id,
  data: corpo.data,
  saldoInformadoCentavos: corpo.saldo_informado_centavos,
}), { status: 200 });

rota('POST', '/api/reconciliacoes', ({ db, corpo }) => reconciliacao.conferir(db, {
  contaId: corpo.conta_id,
  data: corpo.data,
  saldoInformadoCentavos: corpo.saldo_informado_centavos,
  observacao: corpo.observacao ?? '',
  conciliarSeBater: corpo.conciliar_se_bater !== false,
}));

rota('GET', '/api/reconciliacoes/:id', async ({ db, params }) => (await reconciliacao.porId(db, idDe(params))) ?? naoEncontrado('reconciliação'), { status: 200 });

rota('POST', '/api/reconciliacoes/:id/resolver', ({ db, params, corpo }) => reconciliacao.resolver(db, idDe(params), {
  modo: corpo.modo,
  transacaoIds: corpo.transacao_ids ?? [],
  observacao: corpo.observacao ?? '',
}), { status: 200 });

// ---------------------------------------------------------------------------
// Assinaturas (Fase 4) — projetam cobrança; não criam lançamento
// ---------------------------------------------------------------------------

rota('GET', '/api/assinaturas', async ({ db, query }) => ({
  assinaturas: await assinaturas.listar(db, {
    contaId: query.conta_id ? Number(query.conta_id) : null,
    incluirInativas: query.inativas !== '0',
  }),
  periodicidades: assinaturas.PERIODICIDADES,
  alertas: await assinaturas.alertas(db),
}), { status: 200 });

rota('GET', '/api/assinaturas/projecao', ({ db, query }) => assinaturas.projetar(db, {
  meses: Math.min(Math.max(Number(query.meses ?? 12), 1), 36),
  contaId: query.conta_id ? Number(query.conta_id) : null,
}), { status: 200 });

rota('GET', '/api/assinaturas/nao-cadastradas', async ({ db, query }) => ({
  candidatas: await assinaturas.detectarNaoCadastradas(db, { minMeses: Number(query.min_meses ?? 3) }),
}), { status: 200 });

rota('POST', '/api/assinaturas', ({ db, corpo }) => assinaturas.criar(db, corpo));
rota('GET', '/api/assinaturas/:id', async ({ db, params }) => {
  const a = await assinaturas.porId(db, idDe(params)) ?? naoEncontrado('assinatura');
  return { ...a, historico: await assinaturas.historico(db, a.assinatura_id), candidatas: await assinaturas.candidatasAVincular(db, a.assinatura_id) };
}, { status: 200 });
rota('PUT', '/api/assinaturas/:id', ({ db, params, corpo }) => assinaturas.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/assinaturas/:id', ({ db, params }) => assinaturas.excluir(db, idDe(params)), { status: 200 });

rota('POST', '/api/assinaturas/:id/vincular', ({ db, params, corpo }) => assinaturas.vincular(db, corpo.transacao_id, idDe(params)), { status: 200 });
rota('POST', '/api/assinaturas/desvincular', ({ db, corpo }) => assinaturas.desvincular(db, corpo.transacao_id), { status: 200 });

// ---------------------------------------------------------------------------
// Orçamentos (Fase 4)
// ---------------------------------------------------------------------------

rota('GET', '/api/orcamentos', async ({ db, query }) => ({
  meses: await orcamentos.mesesComOrcamento(db),
  situacao: await orcamentos.situacao(db, query.mes ?? hojeISO().slice(0, 7), { regime: query.regime ?? 'competencia' }),
}), { status: 200 });

rota('GET', '/api/orcamentos/alertas', ({ db, query }) => orcamentos.alertas(db, { regime: query.regime ?? 'competencia' }), { status: 200 });

rota('PUT', '/api/orcamentos', ({ db, corpo }) => orcamentos.definir(db, corpo), { status: 200 });
rota('POST', '/api/orcamentos/copiar', ({ db, corpo }) => orcamentos.copiarMes(db, { de: corpo.de, para: corpo.para }), { status: 200 });
rota('DELETE', '/api/orcamentos/:id', ({ db, params }) => orcamentos.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Fluxo de caixa projetado (Fase 4)
// ---------------------------------------------------------------------------

rota('GET', '/api/fluxo', ({ db, query }) => fluxo.projetar(db, {
  meses: Math.min(Math.max(Number(query.meses ?? 12), 1), 36),
}), { status: 200 });

// ---------------------------------------------------------------------------
// Relatórios (Fase 5) — todos declaram o regime no que devolvem
// ---------------------------------------------------------------------------

rota('GET', '/api/relatorios', () => ({ relatorios: relatorios.RELATORIOS }), { status: 200 });

rota('GET', '/api/relatorios/:nome', ({ db, params, query }) => relatorios.gerar(db, String(params.nome), {
  de: query.de ?? null,
  ate: query.ate ?? null,
  regime: query.regime ?? 'competencia',
  contaId: query.conta_id ? Number(query.conta_id) : null,
  categoriaId: query.categoria_id ? Number(query.categoria_id) : null,
  granularidade: query.granularidade ?? 'mes',
  limite: query.limite ?? 25,
}), { status: 200 });


// Provisiona as recorrências marcadas para lançar sozinhas. Idempotente: só
// cria o que ainda não existe, então pode ser chamada à vontade.
rota('POST', '/api/assinaturas/provisionar', ({ db }) => assinaturas.provisionar(db), { status: 200 });

// ---------------------------------------------------------------------------
// Cobrança — a única rota da PLATAFORMA (Fase C, ADR-0042)
// ---------------------------------------------------------------------------

/**
 * O webhook do Stripe. É a ÚNICA fonte de verdade sobre quem pagou.
 *
 * ## ⛔ Por que ela responde 200 em quase tudo
 *
 * O contrato do Stripe é o oposto do intuitivo: **2xx significa "recebi e não
 * preciso de reentrega"**, e qualquer outra coisa agenda um reenvio com recuo
 * exponencial por até três dias. Isso decide o código de cada caminho:
 *
 *   · assinatura inválida    → **400**, e é para o Stripe DESISTIR. Um corpo
 *                              que não confere nunca vai conferir, e reenviar
 *                              seria martelar a rota para sempre;
 *   · evento já processado   → **200**. Reenvio é o caso normal;
 *   · tipo que não tratamos  → **200**, registrado. Devolver erro faria o
 *                              Stripe reenviar exatamente o que decidimos
 *                              ignorar, para sempre;
 *   · segredo não configurado→ **500**, e queremos a reentrega: o defeito é
 *                              nosso e tem conserto;
 *   · falha ao gravar        → **500**, mesmo motivo. É o único caminho em que
 *                              perder o evento perderia dinheiro.
 *
 * ## O que ela NÃO faz
 *
 * Não provisiona diretório nem banco, e não manda e-mail. Os dois seriam I/O
 * lento dentro do handler, e o §5.4 do prompt é explícito: responda rápido. O
 * disco do assinante nasce quando ele aparecer pelo subdomínio dele.
 */
/**
 * ⛔ O PORTAL DE COBRANÇA — trocar cartão, ver faturas, cancelar.
 *
 * Ela existe para que este app NUNCA tenha tela de cobrança própria: toda tela
 * de cobrança que não existe é uma superfície de PCI que não existe. O que sai
 * daqui é uma URL do domínio do Stripe.
 *
 * ⚠️ Está em `SEM_ASSINATURA`, e essa é a decisão inteira: quem mais precisa
 * dela é justamente quem **não** tem acesso — o cartão recusado, a assinatura
 * cancelada. Exigir `temAcesso` aqui transformaria fatura vencida em conta
 * inacessível sem caminho de volta, que é o mesmo motivo pelo qual `login` e
 * `refresh` estão lá desde a Fase C.
 *
 * ⚠️ Ela continua exigindo ACCESS TOKEN (não está em `SEM_TOKEN`): só o dono
 * daquele assinante abre o portal dele. O `customer` NUNCA vem do cliente — sai
 * da linha do registro, que só o webhook escreve.
 *
 * A URL volta para o domínio público configurado e para a conta autenticada.
 */
rota('GET', '/api/cobranca/minha-assinatura', adesao.consultarCobranca, { status: 200 });
rota('POST', '/api/cobranca/adesao', adesao.abrirAdesao, { status: 200 });
rota('POST', '/api/cobranca/adesao/concluir', adesao.confirmarAdesao, { status: 200 });
rota('POST', '/api/cobranca/adesao/encerrar', adesao.encerrarAdesao, { status: 200 });
rota('POST', '/api/cobranca/trocar-plano', args =>
  trocaPlano.abrirTroca(args, args.ctx.resolvedor ? adesao.retornoDoPortal(args.ctx) : null), { status: 200 });

rota('POST', '/api/cobranca/portal', async ({ ctx, db, req, usuario }) => {
  if (!ctx.registro || !ctx.assinante) {
    // App local, ou hospedado de um dono só: não há assinatura a administrar.
    const e = new Error('este servidor não tem cobrança por assinatura');
    e.status = 404;
    throw e;
  }

  const customerId = ctx.assinante.stripe_customer_id;
  if (!customerId || (ctx.stripe?.sandbox && !ctx.assinante.stripe_subscription_id)) {
    /**
     * Assinante criado no registro e ainda sem `customer` do Stripe. Acontece
     * na janela entre `checkout.session.completed` e o primeiro evento de
     * assinatura, e é 409 e não 500: não é defeito, é cedo demais.
     */
    const e = new Error('O Stripe ainda não confirmou a assinatura desta conta. Tente em alguns instantes.');
    e.status = 409;
    throw e;
  }

  const { configuracao, configuracaoUsd } = await stripe.configuracaoDoPortal(ctx.assinante, ctx.stripe, { buscar: ctx.buscarStripe ?? undefined });
  const locale = stripe.localeDoApp(req.headers['accept-language'])
    ?? stripe.localeDoApp((await auth.porId(db, usuario?.sub))?.idioma)
    ?? 'pt-BR';
  const sessao = await stripe.criarSessaoDePortal({
    chave: configuracao?.chaveSecreta ?? '',
    customerId, configuracaoUsd,
    locale,
    retornoUrl: adesao.retornoDoPortal(ctx),
    // `undefined` cai no default do módulo, que é o `fetch` de verdade. É por
    // aqui que o teste injeta um duplo e nenhuma conta real é tocada.
    buscar: ctx.buscarStripe ?? undefined,
  });

  if (!sessao?.url) {
    const e = new Error('o Stripe não devolveu URL de portal');
    e.status = 502;
    throw e;
  }
  return { url: sessao.url };
});

/**
 * ⛔ A EXCLUSÃO A PEDIDO DO TITULAR — a única rota deste app que destrói dado de
 * cliente por DESENHO.
 *
 * `excluirAssinante` existia desde a Fase B, com teste, e com **zero chamadores
 * em produção** — medido na abertura da Fase E:
 *
 *     grep -rn "excluirAssinante" src/ servidor*.mjs
 *     src/provisionar.mjs:133:export function excluirAssinante(...)
 *
 * Uma ocorrência, e era a própria definição. "Existe e ninguém chama" não é nem
 * atendimento automático nem atendimento manual: é uma lacuna de governança que
 * parece resolvida. O ADR-0047 §3 fecha os dois lados — esta rota atende quem tem
 * assinatura de pé, e o caminho humano atende o resto.
 *
 * ## As quatro barreiras, e por que nenhuma delas é o método `DELETE`
 *
 *   1. **access token**, vinculado a ESTE assinante (não está em `SEM_TOKEN`);
 *   2. **`temAcesso`** (não está em `SEM_ASSINATURA` nem em `RETENCAO`). Ver
 *      logo abaixo por que isso é decisão e não descuido;
 *   3. **`Origin`** — `DELETE` é método de mutação, então `avaliar` já o exige;
 *   4. **a frase de confirmação no CORPO**, mais o `tenant` ecoado.
 *
 * ⚠️ A quarta existe porque as três primeiras juntas ainda deixam esta rota
 * alcançável por acidente: um `DELETE` disparado por cliente de API a explorar
 * rotas, um `fetch` copiado com o método errado, um botão sem confirmação na
 * interface. `DELETE` é o método CERTO e é uma barreira FRACA — ele diz o que a
 * requisição faz, não que alguém quis fazê-la.
 *
 * ⚠️ E o `tenant` ecoado não é redundância do subdomínio: ele faz um `curl`
 * copiado de outra sessão falhar em vez de apagar a conta errada. O subdomínio
 * diz qual banco; o corpo prova que quem escreveu sabia qual.
 *
 * ## ⛔ Por que ela EXIGE assinatura, quando o que ela faz é ir embora
 *
 * Parece invertido, e a decisão está no ADR-0047 §3. Pôr esta rota em
 * `SEM_ASSINATURA` a entregaria a `pendente` e a `inadimplente` fora da graça
 * também, e afrouxar aquele conjunto para resolver um problema novo é
 * exatamente o que o §9 do prompt proíbe. Quem já cancelou tem os outros dois
 * caminhos, e eles cobrem o caso: `/api/retencao/exportar` para levar os dados, e
 * a varredura de retenção para apagá-los no prazo. A exclusão IMEDIATA de quem já
 * cancelou é atendida à mão, e o ADR diz isso em vez de deixar parecer automático.
 *
 * ## A ordem: apagar e ENTÃO responder — e não há terceira opção
 *
 * Responder antes de apagar exigiria apagar fora do ciclo da requisição, e uma
 * falha ali seria uma exclusão que respondeu 200 e não aconteceu — pior que um
 * erro honesto. Então apaga-se primeiro, e o corpo da resposta é a única prova
 * que o titular recebe. Se o `rmSync` falhar, o erro sobe e nada foi respondido
 * como sucesso.
 *
 * ⚠️ O REENVIO não é idempotente, e a resposta ao segundo `DELETE` vem de mais
 * acima: o subdomínio deixou de pertencer a alguém, então `rotas.mjs` responde
 * **400** ("este endereço não pertence a nenhum assinante") antes de esta função
 * existir. É honesto e é medido em `tests/exclusao.test.mjs` — o que não podia
 * acontecer era 500.
 */
rota('GET', '/api/atendimento', ({ ctx, usuario, query }) =>
  atendimento.listar(ctx.registro, atendimento.cliente(ctx, usuario), query), { status: 200 });
rota('POST', '/api/atendimento', ({ ctx, usuario, corpo }) =>
  atendimento.criar(ctx.registro, atendimento.cliente(ctx, usuario), corpo));
rota('GET', '/api/atendimento/:protocolo', ({ ctx, usuario, params, query }) =>
  atendimento.abrir(ctx.registro, params.protocolo, atendimento.cliente(ctx, usuario), query), { status: 200 });
rota('POST', '/api/atendimento/:protocolo', ({ ctx, usuario, params, corpo }) =>
  atendimento.responder(ctx.registro, params.protocolo, atendimento.cliente(ctx, usuario), null, corpo), { status: 200 });
rota('POST', '/api/atendimento/:protocolo/encerrar', ({ ctx, usuario, params }) =>
  atendimento.encerrar(ctx.registro, params.protocolo, atendimento.cliente(ctx, usuario), null), { status: 200 });
rota('POST', '/api/atendimento/:protocolo/avaliacao', ({ ctx, usuario, params, corpo }) =>
  atendimento.avaliar(ctx.registro, params.protocolo, atendimento.cliente(ctx, usuario), corpo), { status: 200 });

rota('GET', '/api/direitos', async ({ ctx, usuario }) => {
  const reg = exigirRegistro(ctx);
  const a = await assinantes.porTenant(reg, ctx.tenant);
  if (!a) naoEncontrado('assinante');
  return direitos.estado(reg, a, usuario);
}, { status: 200 });
rota('POST', '/api/direitos/solicitacoes', async ({ ctx, usuario, corpo }) => {
  const reg = exigirRegistro(ctx);
  const a = await assinantes.porTenant(reg, ctx.tenant);
  if (!a) naoEncontrado('assinante');
  return direitos.solicitar(reg, a, usuario, corpo);
}, { status: 200 });
rota('GET', '/api/direitos/exportar', async ({ db, ctx, usuario, query }) => {
  exigirRegistro(ctx);
  if (!ctx.tenant) naoEncontrado('assinante');
  return exportarProtegido({ db, ctx, usuario, modo: 'direitos', protocolo: query.protocolo });
}, { status: 200 });

rota('DELETE', '/api/assinante', async ({ ctx, corpo, usuario }) => {
  if (!ctx.registro || !ctx.assinante || !ctx.resolvedor) {
    // App local, ou hospedado de um dono só: não há assinante a excluir, e o
    // dono apaga o diretório dele à mão. Mesma resposta do portal de cobrança.
    const e = new Error('este servidor não tem assinantes a excluir');
    e.status = 404;
    throw e;
  }

  /**
   * ⛔ As duas provas de intenção, conferidas ANTES de qualquer efeito.
   *
   * 400 e não 403: não é falta de permissão — quem chegou aqui tem token válido
   * e assinatura de pé. É pedido malformado, e a mensagem diz exatamente o que
   * falta, porque um erro que não ensina transforma esta rota em folclore.
   */
  if (corpo?.confirmacao !== CONFIRMACAO_EXCLUSAO) {
    const e = new Error(`para excluir a conta, envie {"confirmacao": "${CONFIRMACAO_EXCLUSAO}"} e o seu tenant no corpo`);
    e.status = 400;
    e.campo = 'confirmacao';
    throw e;
  }
  if (String(corpo?.tenant ?? '') !== ctx.tenant) {
    const e = new Error('o `tenant` do corpo não é o desta conta');
    e.status = 400;
    e.campo = 'tenant';
    throw e;
  }

  /**
   * ⛔ O DESPEJO VEM ANTES DO `rmSync`, e a ordem é a garantia.
   *
   * O banco deste assinante está aberto no cache do resolvedor — aberto por ESTA
   * requisição. MEDIDO em 17/08/2026, removendo esta linha e rodando
   * `tests/exclusao.test.mjs`: 4 casos reprovam, e a falha é
   *
   *     DELETE /api/assinante -> 500: EPERM, Permission denied: …\tenants\t<id>
   *
   * — ou seja, o `rmSync` nem começa, e o titular recebe erro de servidor num
   * pedido que estava correto. Em Linux o `rmSync` PASSA e o defeito fica pior:
   * sobra uma conexão escrevendo num inode sem nome, sem erro e sem persistir
   * nada. A linha é a garantia, não uma limpeza de cortesia.
   *
   * ⚠️ Aquele 500 devolve o caminho ABSOLUTO do volume no corpo da resposta. É
   * comportamento geral de erro de `fs` subindo pelo roteador, não desta rota, e
   * está no backlog da Fase F — mas é bom saber que era assim que se descobria.
   */
  /**
   * ⛔ A ASSINATURA É CANCELADA NO STRIPE ANTES DE QUALQUER COISA SER APAGADA
   * (AUD-005, achado A8-01, decisão D-3 do dono em 16/11/2026).
   *
   * Sem isto o titular excluía a conta e continuava sendo cobrado; a renovação
   * seguinte trazia o e-mail dele e recriava o cadastro no registro.
   *
   * A ordem é a garantia: se o Stripe falha, NADA é apagado e a resposta diz
   * por quê. O contrário (apagar e depois tentar cancelar) deixaria, na falha,
   * uma cobrança viva sem conta nenhuma por onde o titular pudesse cancelá-la.
   *
   * O estado local não confirma cancelamento remoto: pode estar atrasado.
   */
  const r = await comCicloTenant(ctx.tenant, () => cobranca.comClienteStripeBloqueado(ctx.registro, ctx.assinante.stripe_customer_id, async (registroBloqueado) => {
  const atual = await assinantes.porTenant(registroBloqueado, ctx.tenant);
  if (!atual) naoEncontrado('assinante');
  if (atual.stripe_customer_id !== ctx.assinante.stripe_customer_id) {
    throw Object.assign(new Error('a assinatura foi atualizada; repita a exclusão'), { status: 409 });
  }
  await direitos.conferir(registroBloqueado, atual, usuario, 'excluir', corpo?.protocolo);
  await adesao.conferirExclusao(ctx, atual);
  if (atual.stripe_subscription_id) {
    try {
      await stripe.cancelarAntesDeExcluir({
        assinante: atual,
        stripe: ctx.stripe,
        buscar: ctx.buscarStripe ?? undefined,
      });
    } catch (causa) {
      // O texto do Stripe fica no LOG. Ao titular vai o que ele pode fazer.
      log.erro('assinante', `cancelamento no Stripe falhou na exclusão de ${ctx.tenant}: ${causa?.message ?? causa}`);
      const e = new Error(
        'Não foi possível cancelar a assinatura no Stripe, e por isso a conta NÃO foi excluída. '
        + 'Tente de novo em alguns minutos, ou cancele a assinatura pelo portal de cobrança e repita a exclusão.',
      );
      e.status = 502;
      throw e;
    }
  }

  await ctx.resolvedor.fecharTenant(ctx.tenant);

  return excluirAssinante(ctx.tenant, { forcar: true, registro: registroBloqueado });
  }));

  // ⚠️ O `tenant` sim, o e-mail NUNCA. O identificador é sorteado justamente
  // para poder aparecer em log (ver `core/tenant.mjs` e a regra 15); `r.email`
  // está no retorno da exclusão e para aqui.
  log.aviso('assinante', `EXCLUÍDO a pedido do titular: ${r.tenant}`);

  /**
   * O corpo é a única prova que o titular recebe, e por isso ele diz as três
   * coisas que a pessoa vai querer conferir depois: que era a conta dela, que os
   * dados saíram, e que não há mais nada a resgatar. Um `{ ok: true }` seco aqui
   * seria a resposta menos útil possível para a operação menos reversível do app.
   */
  return {
    excluido: true,
    tenant: r.tenant,
    dados_apagados: true,
    registro_apagado: true,
    reversivel: false,
  };
}, { status: 200 });

rota('GET', '/api/cadastro/oferta', cadastro.ofertaPublica);
rota('GET', '/api/cadastro/email', cadastro.estadoEmail, { status: 200 });
rota('POST', '/api/cadastro/email', cadastro.solicitarEmail, { status: 202 });
rota('POST', '/api/cadastro/email/confirmar', cadastro.confirmarEmail, { status: 200 });
rota('POST', '/api/cadastro/checkout', cadastro.abrirCheckout);
rota('POST', '/api/cadastro/concluir', cadastro.concluir);
rota('POST', '/api/cadastro/entrar', cadastro.entrar, { status: 200 });
rota('POST', '/api/cadastro/google/iniciar', google.iniciarEntrada, { status: 200, ocultarFalhasInternas: true });
rota('GET', '/api/cadastro/google/retorno', google.retorno, { redireciona: true, ocultarFalhasInternas: true });
rota('GET', google.INICIO_GOOGLE_DESKTOP, google.iniciarEntradaDesktop, { redireciona: true, ocultarFalhasInternas: true });
rota('POST', google.RESGATE_GOOGLE_DESKTOP, google.resgatarEntradaDesktop, { status: 200, ocultarFalhasInternas: true });

rota('POST', '/api/stripe/webhook', async ({ ctx, corpo, req }) => {
  // Fora do modo hospedado não existe registro de assinantes, e portanto esta
  // rota não existe. 404 é a resposta honesta: um app local não tem cobrança.
  if (!ctx.registro) {
    const e = new Error('rota não encontrada');
    e.status = 404;
    throw e;
  }

  /**
   * ⛔ A LISTA, e o singular só como último recurso.
   *
   * `configHospedado` sempre produz `webhookSecrets` (derivando `webhookSecret`
   * dela, e não o contrário). O `??` não é uma segunda fonte de verdade: é o que
   * mantém válida a fixture de teste que monta `{ webhookSecret: 'whsec_x' }` à
   * mão, e é por isso que a ordem é lista-primeiro. Ver ADR-0047 §4.
   */
  const segredo = ctx.stripe?.webhookSecrets ?? ctx.stripe?.webhookSecret ?? '';

  // `verificarAssinatura` lança 400 para corpo que não confere e 500 para
  // configuração faltando — a distinção é o que decide se o Stripe reenvia.
  let stripeDoEvento = ctx.stripe;
  try {
    stripe.verificarAssinatura(corpo, req.headers['stripe-signature'], segredo);
  } catch (erro) {
    if (!ctx.stripe?.sandbox || erro.status !== 400) throw erro;
    stripeDoEvento = ctx.stripe.sandbox;
    try {
      stripe.verificarAssinatura(corpo, req.headers['stripe-signature'], stripeDoEvento.webhookSecret);
    } catch {
      // O erro da segunda chave não deve ocultar a falha da validação live.
      log.aviso('cobranca', `assinatura recusada no webhook Stripe: ${erro.message}; corpo com codificação=${Boolean(req.headers['content-encoding'])}`);
      throw erro;
    }
  }

  let evento;
  try {
    evento = JSON.parse(corpo.toString('utf8'));
  } catch {
    // Corpo assinado por NÓS e ilegível é contradição; ainda assim, 400, para
    // o Stripe não reenviar para sempre algo que nunca vai ser lido.
    const e = new Error('corpo do webhook não é JSON válido');
    e.status = 400;
    throw e;
  }

  if (await adesao.tratarEventoAdesao(ctx, stripeDoEvento, evento)) {
    return { recebido: true, __status: 200 };
  }

  const origemCadastro = ctx.resolvedor?.origemCadastro;
  // O Stripe ainda pode entregar eventos dos Checkouts emitidos no host anterior.
  const configuracao = stripeDoEvento?.livemode === false || stripeDoEvento?.cadastroLive
    ? { ...stripeDoEvento, origem: origemCadastro,
      origensAlternativas: cadastro.origensAlternativasDoCadastro(ctx.resolvedor) } : stripeDoEvento;
  const permitirNovoCadastro = origemCadastro
    ? cadastro.permiteNovoCadastro(ctx.stripe, stripeDoEvento)
    : stripeDoEvento === ctx.stripe || !ctx.stripe.cadastroLive;
  let emailLegado = null;
  if (origemCadastro && ctx.resolvedor?.assinanteLegado
    && typeof evento?.type === 'string' && evento.type.startsWith('checkout.session.')) {
    const { email } = stripe.interpretarEvento(evento);
    if (await cadastro.resolverEmailLegado(ctx, email)) emailLegado = email.trim().toLowerCase();
  }
  const r = await cobranca.aplicarEvento(ctx.registro, evento, {
    cadastroVerificado: Boolean(origemCadastro), stripe: configuracao, buscarStripe: ctx.buscarStripe,
    preservarContaExistente: !permitirNovoCadastro || stripeDoEvento !== ctx.stripe || stripeDoEvento?.cadastroLive === true,
    emailLegado, permitirNovoCadastro,
  });

  /**
   * ⚠️ A resposta é DELIBERADAMENTE magra, e não é economia.
   *
   * Ela volta para a internet por uma rota pública. `tenant`, e-mail e estado
   * de assinatura não entram: quem consegue forjar assinatura já sabe o que
   * mandou, e quem não consegue não pode aprender nada aqui. O que sai é o que
   * o Stripe usa — nada — mais o mínimo para um log de entrega ser legível.
   */
  log.info('cobranca', `${r.tipo} ${r.id} -> ${r.novo ? (r.aplicado ? 'aplicado' : 'sem efeito') : 'repetido'}`);
  return { recebido: true, __status: 200 };
}, { status: 200, corpoCru: true });

// ---------------------------------------------------------------------------
// O WEBHOOK DO TELEGRAM — o assistente volta por aqui (S.3, Fase S)
// ---------------------------------------------------------------------------

// O secret_token autentica a entrega. No modo vinculado o chat privado
// identifica o assinante no registro, antes de abrir seu schema.
rota('POST', '/api/telegram/webhook', async ({ ctx, db, corpo, req }) => {
  const vinculado = telegramVinculo.habilitado(ctx);
  if (!ctx.telegram?.segredoWebhook || (!vinculado && (ctx.resolvedor || process.env.VERCEL === '1'
    || ambienteHospedado().plataforma === 'netlify'))) {
    const e = new Error('rota não encontrada');
    e.status = 404;
    throw e;
  }

  /**
   * ⛔ A COMPARAÇÃO É EM TEMPO CONSTANTE.
   *
   * `tokensIguais` (`http/seguranca.mjs`) é a mesma primitiva que o segredo de
   * provisionamento e o token de admin usam. Comparar com `===` sai no primeiro
   * byte diferente, e a diferença de tempo é mensurável pela rede — este
   * segredo não tem freio de tentativas próprio, então o único custo de um
   * ataque é a rede.
   *
   * ⚠️ O header é `X-Telegram-Bot-Api-Secret-Token`, e o valor é o mesmo que se
   * registra no `setWebhook`. Ele chega em toda entrega; ausente, é 401.
   */
  const apresentado = req.headers['x-telegram-bot-api-secret-token'] ?? '';
  if (!tokensIguais(apresentado, ctx.telegram.segredoWebhook)) {
    // ⚠️ O log NÃO leva o valor apresentado, nem um prefixo dele: seria escrever
    // uma tentativa de segredo num arquivo que muita gente lê.
    log.aviso('assistente', 'webhook recusado: `secret_token` ausente ou incorreto');
    const e = new Error('não autorizado');
    e.status = 401;
    throw e;
  }

  let update;
  try {
    update = JSON.parse(corpo.toString('utf8'));
  } catch {
    // ⚠️ 400 e não 200: um corpo ilegível não é uma mensagem que se perdeu, é
    // uma chamada malformada — e quem a mandou tem o `secret_token`, ou seja é
    // o Telegram com um contrato diferente do que este código espera. Vale
    // saber, e vale reentregar.
    const e = new Error('corpo do webhook não é JSON válido');
    e.status = 400;
    throw e;
  }

  if (vinculado) {
    await telegramVinculo.atenderVinculado(ctx, update, {
      host: req.headers.host, buscar: ctx.buscarTelegram ?? undefined, preparar: assistente.prepararMensagemVinculada,
    });
    return { ok: true };
  }
  const r = await assistente.atenderWebhook(db, update, { buscar: ctx.buscarTelegram ?? undefined });

  /**
   * ⚠️ A resposta é DELIBERADAMENTE magra, como a do Stripe.
   *
   * Ela volta para a internet por uma rota pública. Nada do conteúdo da
   * mensagem, nenhum id de entrada, nenhum motivo detalhado: quem tem o
   * `secret_token` já sabe o que mandou, e quem não tem não pode aprender nada
   * aqui — nem sequer se o remetente era o dono.
   */
  return { recebido: true, __status: 200 };
}, { status: 200, corpoCru: true });

// ---------------------------------------------------------------------------
// ADMINISTRAÇÃO da plataforma (ADR-0057)
// ---------------------------------------------------------------------------

/**
 * ⛔ AS ROTAS ABAIXO NÃO PERTENCEM A ASSINANTE NENHUM.
 *
 * Elas escrevem no REGISTRO (`assinantes.db`) e nunca no `financas.db` de um
 * cliente. Isso decide quatro coisas ao mesmo tempo, e cada uma tem de ser uma
 * decisão em vez de um efeito colateral:
 *
 *   1. `db` (o banco do assinante) NÃO é usado por nenhuma delas. Quem entra é
 *      `ctx.registro`, e o único ponto em que o banco de um cliente é aberto é
 *      a leitura de USO, que o abre em modo SOMENTE LEITURA e o fecha;
 *   2. a credencial é a de admin, conferida em `rotas.mjs` antes de chegar aqui.
 *      O access token do titular não vale, e a suíte prova o recíproco;
 *   3. a trilha é obrigatória, e escrita na MESMA transação do efeito;
 *   4. nada aqui fala com o Stripe. Trocar o plano no painel muda o que ESTE app
 *      aplica; a assinatura no Stripe continua exatamente como estava — ver o
 *      aviso de `/api/admin/assinantes/:tenant/plano`.
 */

rota('POST', '/api/admin/login', async ({ ctx, corpo, req }) => {
  const registro = exigirRegistro(ctx);
  const a = await admins.autenticar(registro, { email: corpo?.email, senha: corpo?.senha });
  const s = await admins.abrirSessao(registro, a, {
    userAgent: req.headers['user-agent'] ?? '',
    ip: req.socket?.remoteAddress ?? '',
  });
  // ⚠️ O e-mail do operador NÃO entra no log, pela mesma regra 15 que tirou o do
  // titular na D.7. O id identifica dentro deste servidor e não identifica
  // ninguém fora dele.
  log.aviso('admin', `sessão aberta: admin #${a.admin_id}`);
  await auditoria.registrarAdmin(registro, {
    adminId: a.admin_id, adminEmail: a.email, acao: 'login', contexto: 'entrada no painel',
  });
  return { admin: s.admin, token: s.token, expira_em: s.expira_em, __status: 200 };
}, { status: 200 });

rota('POST', '/api/admin/logout', async ({ ctx, req }) => {
  const registro = exigirRegistro(ctx);
  // ⛔ `await` antes do espalhamento. Sem ele, `{ ...promessa }` é `{}` — o
  // logout respondia 200 sem nenhum campo, e a rejeição de uma sessão inválida
  // saía como `unhandledRejection` longe daqui. Ver `await-esquecido`.
  return { ...await admins.encerrarSessao(registro, tokenDeAdmin(req)), __status: 200 };
}, { status: 200 });

rota('GET', '/api/admin/eu', ({ admin }) => ({ admin: admins.publico(admin) }), { status: 200 });

rota('GET', '/api/admin/uso', ({ ctx }) => usoAdmin.resumo(exigirRegistro(ctx)), { status: 200 });
rota('GET', '/api/admin/uso/contas', ({ ctx, query }) =>
  usoAdmin.contas(ctx, exigirRegistro(ctx), query.depois), { status: 200 });
rota('POST', '/api/admin/uso/consulta', ({ ctx, corpo }) =>
  usoAdmin.consultarPainel(ctx, exigirRegistro(ctx), corpo), { status: 200 });

rota('GET', '/api/admin/direitos', async ({ ctx }) => ({ solicitacoes: await direitos.listar(exigirRegistro(ctx)) }), { status: 200 });
rota('GET', '/api/admin/atendimento', ({ ctx, query }) =>
  atendimento.listar(exigirRegistro(ctx), null, query), { status: 200 });
rota('GET', '/api/admin/atendimento/:protocolo', ({ ctx, params, query }) =>
  atendimento.abrir(exigirRegistro(ctx), params.protocolo, null, query), { status: 200 });
rota('POST', '/api/admin/atendimento/:protocolo', ({ ctx, admin, params, corpo }) =>
  atendimento.responder(exigirRegistro(ctx), params.protocolo, null, admin, corpo), { status: 200 });
rota('POST', '/api/admin/atendimento/:protocolo/encerrar', ({ ctx, admin, params }) =>
  atendimento.encerrar(exigirRegistro(ctx), params.protocolo, null, admin), { status: 200 });
rota('POST', '/api/admin/direitos/:protocolo/resolver', async ({ ctx, admin, params, corpo }) =>
  direitos.resolver(exigirRegistro(ctx), admin, params.protocolo, corpo), { status: 200 });

// ---------------------------------------------------------------------------
// Operadores — quem tem a chave do painel
// ---------------------------------------------------------------------------

rota('GET', '/api/admin/admins', async ({ ctx }) => {
  const registro = exigirRegistro(ctx);
  return { admins: await admins.listar(registro) };
}, { status: 200 });

/**
 * ⛔ CRIAR OPERADOR — e a senha SAI UMA VEZ, no corpo desta resposta.
 *
 * Até aqui o único jeito de existir um segundo operador era um script com
 * `formatarHash` + `criar` rodado à mão contra o banco (foi como o
 * `admin@ytech.com` nasceu). Isso não escala e, pior, empurra quem precisa de um
 * acesso novo para editar o banco de produção direto.
 *
 * ## A senha é SORTEADA, não recebida
 *
 * Esta rota não aceita `senha` no corpo, de propósito. Um campo de senha aqui
 * poria a credencial de um operador dentro de um corpo JSON, no histórico do
 * teclado de quem digitou e — o desfecho real — numa senha curta que passa na
 * validação e não resiste a nada. `sortearSenha` devolve 144 bits, e o servidor
 * é quem decide.
 *
 * O hash continua no cadastro. O resultado deste pedido fica cifrado para
 * permitir replay pelo mesmo autor com a mesma chave se a resposta se perder.
 * A listagem não lê essa resposta e não há rota geral de consulta da senha.
 *
 * ⛔ E ela NÃO ENTRA EM LOG, nem o e-mail — regra 15, com portão automático em
 * `tests/observabilidade.test.mjs`. O `log.aviso` abaixo cita o id e mais nada,
 * exatamente como o do login.
 *
 * ⚠️ A trilha grava a CRIAÇÃO, não a senha. `antes: null` porque não havia nada,
 * e `depois` é o operador público — que por construção (`publico`) não tem hash.
 */
rota('POST', '/api/admin/admins', async ({ ctx, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  return admins.comPedidoCriacao(registro, admin.admin_id, corpo, async (b) => {
  const senhaInicial = admins.sortearSenha();
    const novo = await admins.criar(b, {
      email: corpo?.email,
      senhaHash: admins.formatarHash(senhaInicial),
      nome: corpo?.nome ?? '',
    });
    await auditoria.registrarAdmin(b, {
      adminId: admin.admin_id,
      adminEmail: admin.email,
      acao: 'criar_operador',
      antes: null,
      depois: novo,
      contexto: `operador #${novo.admin_id} criado pelo painel`,
    });
  log.aviso('admin', `operador criado: #${novo.admin_id} (por admin #${admin.admin_id})`);
  return { admin: novo, senha_inicial: senhaInicial, __status: 201 };
  });
}, { status: 201 });

/**
 * Desativar um operador (AUD-013, achado A4-02).
 *
 * É a reação que faltava para senha vazada e para operador desligado: fecha o
 * login, derruba as sessões abertas e registra quem fez. Ver `admins.desativar`.
 *
 * ⚠️ Não há "reativar" nem "trocar senha" aqui, de propósito: o caminho de
 * volta continua sendo criar um operador novo, que agora é um caminho inteiro,
 * porque o antigo deixa de valer.
 */
rota('POST', '/api/admin/admins/:id/desativar', async ({ ctx, params, admin }) => {
  const registro = exigirRegistro(ctx);

  const r = await transacao(registro, async (b) => {
    const feito = await admins.desativar(b, params.id, { por: admin.admin_id });
    await auditoria.registrarAdmin(b, {
      adminId: admin.admin_id,
      adminEmail: admin.email,
      acao: 'desativar_operador',
      antes: feito.antes,
      depois: feito.depois,
      contexto: `operador #${feito.depois.admin_id} desativado pelo painel; ${feito.sessoesRevogadas} sessão(ões) revogada(s)`,
    });
    return feito;
  });

  log.aviso('admin', `operador desativado: #${r.depois.admin_id} (por admin #${admin.admin_id})`);
  return { admin: r.depois, sessoes_revogadas: r.sessoesRevogadas };
}, { status: 200 });

/** Os planos que existem, para o painel não escrever a lista de novo. */
rota('GET', '/api/admin/planos', () => ({
  planos: Object.entries(assinantes.PLANOS).map(([nome, p]) => ({ nome, rotulo: p.rotulo, limites: p.limites })),
  estados: assinantes.ESTADOS,
  acoes_de_licenca: assinantes.ACOES_DE_LICENCA,
}), { status: 200 });

rota('GET', '/api/admin/assinantes', async ({ ctx, query }) => {
  const registro = exigirRegistro(ctx);
  const r = await assinantes.buscar(registro, {
    busca: query.busca ?? '',
    estado: query.estado || null,
    plano: query.plano || null,
    pagina: query.pagina ?? 1,
    tamanho: query.tamanho ?? 25,
  });
  return { ...r, itens: r.itens.map(fichaDoAssinante) };
}, { status: 200 });

rota('GET', '/api/admin/assinantes/:tenant', async ({ ctx, params }) => {
  const registro = exigirRegistro(ctx);
  const a = await assinantes.porTenant(registro, String(params.tenant));
  if (!a) naoEncontrado('assinante');
  return {
    assinante: fichaDoAssinante(a),
    uso: await usoDoAssinante(ctx, a.tenant),
    trilha: await auditoria.listarAdmin(registro, { alvoTenant: a.tenant, limite: 50 }),
  };
}, { status: 200 });

/**
 * ⛔ TROCA DE PLANO — efeito IMEDIATO, e só deste lado.
 *
 * Imediato porque não há cache: o limite é lido da linha do registro em toda
 * requisição de escrita do cliente (`LIMITES_POR_ROTA`, em `rotas.mjs`), então o
 * downgrade vale no próximo `POST` dele, sem reinício e sem invalidar sessão.
 *
 * ⚠️ **FORA DE ESCOPO NESTA ENTREGA: a assinatura no Stripe.** Esta rota não
 * cria, não troca e não cancela nada lá — nenhuma chamada de rede sai daqui.
 * Trocar o plano no painel e não trocar o preço no Stripe é uma DIVERGÊNCIA
 * real, e ela é declarada em vez de disfarçada: quem faz um upgrade por aqui
 * tem de ajustar a assinatura no Dashboard do Stripe também. O ponto de
 * integração é `integracoes/stripe.mjs`, e ligá-lo exige decidir prorrateio,
 * ciclo e nota fiscal — nada disso cabe num efeito colateral de um `PUT`.
 */
rota('PUT', '/api/admin/assinantes/:tenant/plano', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  const tenant = String(params.tenant);
  const r = await comTrilha(registro, admin, { acao: 'plano', tenant, contexto: String(corpo?.motivo ?? '') },
    (b) => assinantes.definirPlano(b, tenant, corpo?.plano));

  log.aviso('admin', `plano de ${r.depois.tenant}: ${r.antes.plano} -> ${r.depois.plano} (admin #${admin.admin_id})`);
  return {
    assinante: fichaDoAssinante(r.depois),
    mudou: auditoria.diferenca(fichaDoAssinante(r.antes), fichaDoAssinante(r.depois)),
    // A divergência com o Stripe, dita na resposta e não só no comentário: quem
    // opera pela API não lê o fonte, e um efeito parcial silencioso é pior que
    // um aviso repetido.
    stripe_nao_alterado: true,
    __status: 200,
  };
}, { status: 200 });

/**
 * LICENÇA — estender, renovar, revogar.
 *
 * Uma rota e não três: as três são a mesma escrita com aritmética diferente
 * (ver `definirLicenca`), e três rotas dariam três lugares para a regra do
 * início da vigência divergir.
 */
rota('PUT', '/api/admin/assinantes/:tenant/licenca', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  const tenant = String(params.tenant);
  const acao = String(corpo?.acao ?? '');
  const r = await comTrilha(registro, admin, { acao: `licenca:${acao}`, tenant, contexto: String(corpo?.motivo ?? '') },
    (b) => assinantes.definirLicenca(b, tenant, { acao, dias: corpo?.dias }));

  log.aviso('admin', `licença de ${r.depois.tenant}: ${acao} (admin #${admin.admin_id})`);
  return {
    assinante: fichaDoAssinante(r.depois),
    mudou: auditoria.diferenca(fichaDoAssinante(r.antes), fichaDoAssinante(r.depois)),
    __status: 200,
  };
}, { status: 200 });

rota('POST', '/api/admin/assinantes/:tenant/suspender', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  const tenant = String(params.tenant);
  const r = await comCicloTenant(tenant, () => comTrilha(registro, admin, { acao: 'suspender', tenant, contexto: String(corpo?.motivo ?? '') },
    (b) => assinantes.suspender(b, tenant, { motivo: corpo?.motivo })));

  log.aviso('admin', `SUSPENSO ${r.depois.tenant} (admin #${admin.admin_id})`);
  return { assinante: fichaDoAssinante(r.depois), __status: 200 };
}, { status: 200 });

rota('POST', '/api/admin/assinantes/:tenant/reativar', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  const tenant = String(params.tenant);
  const r = await comCicloTenant(tenant, () => comTrilha(registro, admin, { acao: 'reativar', tenant, contexto: String(corpo?.motivo ?? '') },
    (b) => assinantes.reativar(b, tenant)));

  log.aviso('admin', `reativado ${r.depois.tenant} (admin #${admin.admin_id})`);
  return { assinante: fichaDoAssinante(r.depois), __status: 200 };
}, { status: 200 });

/**
 * ⛔ ESTADO PELO OPERADOR — e esta rota ABRE UMA EXCEÇÃO DECLARADA.
 *
 * `core/assinantes.mjs` diz, em maiúsculas, que `estado`, `graca_ate` e
 * `retencao_ate` são escritas pelo WEBHOOK e só por ele (§5.5 da Fase C). O
 * motivo é bom e continua valendo: o entitlement deriva de *quem pagou*, não de
 * *quem mexeu por último*, e um operador marcando "ativa" o que o Stripe já
 * cancelou entrega o produto de graça sem nenhum erro aparecer.
 *
 * ⚠️ A exceção existe porque a regra pressupõe um Stripe DE PÉ, e neste deploy
 * ele está em placeholder. Sem esta rota, `pendente` é um beco sem saída: um
 * assinante recém-criado nunca teria acesso, e `reativar` não resolve — ela só
 * limpa `suspenso_em`, que é outra coluna e outra pergunta.
 *
 * ## O que contém o estrago, e é o ponto do desenho
 *
 * Ela NÃO passa `eventoEm` nem `stripe`. Isso é deliberado e é o que impede a
 * exceção de virar buraco: `ultimo_evento_em` fica como estava, então o próximo
 * evento REAL do Stripe não cai na guarda de idempotência e sobrescreve o que o
 * operador decidiu. Ou seja — a mão do operador vale ATÉ a cobrança falar, e
 * nunca contra ela. Passar `eventoEm` aqui inverteria isso e silenciaria o
 * Stripe para sempre; é a única linha desta rota que não se pode mexer.
 *
 * ⚠️ `definirEstado` abre a própria `transacao`, e ela é ANINHADA na de
 * `comTrilha` por savepoint (`core/banco.mjs`). O efeito e a trilha continuam
 * atômicos, que é a razão de `comTrilha` existir.
 */
rota('PUT', '/api/admin/assinantes/:tenant/estado', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  const tenant = String(params.tenant);
  const estado = String(corpo?.estado ?? '').trim();
  const motivo = String(corpo?.motivo ?? '').trim();

  const r = await comTrilha(
    registro, admin,
    { acao: 'estado', tenant, contexto: motivo ? `para ${estado}: ${motivo}` : `para ${estado}` },
    async (b) => {
      const antes = await assinantes.porTenant(b, tenant);
      if (!antes) throw Object.assign(new Error('assinante não encontrado'), { status: 404 });
      return { antes, depois: await assinantes.definirEstado(b, tenant, estado) };
    },
  );

  log.aviso('admin', `estado de ${r.depois.tenant} -> ${r.depois.estado} (admin #${admin.admin_id})`);
  return { assinante: fichaDoAssinante(r.depois), __status: 200 };
}, { status: 200 });

/**
 * ⛔ EXCLUSÃO PELO OPERADOR — a rota mais destrutiva que este app tem.
 *
 * Ela REUSA `excluirAssinante` de `core/exclusao.mjs`, a mesma que a exclusão a
 * pedido do titular e a mesma que `src/ferramentas/excluir-assinante.mjs` — não
 * há segunda implementação de "como um assinante desaparece", e é de propósito:
 * a ordem (diretório antes da linha do registro) e a regra dos 90 dias de
 * retenção têm UM dono.
 *
 * A frase de confirmação também é reusada, e é a do OPERADOR
 * (`CONFIRMACAO_EXCLUSAO_OPERADOR`), não a do titular. A diferença entre as duas
 * está no cabeçalho de `core/exclusao.mjs` e vale aqui inteira: um operador que
 * digita "APAGAR MINHA CONTA" está afirmando algo falso, e uma frase que se lê
 * falsa é uma frase que se cola sem ler.
 *
 * ⚠️ `forcar` é `false`, e isso é o ponto: o painel NÃO passa por cima da
 * retenção do ADR-0041 §5. Quem cancelou há três dias não pode ser apagado por
 * um clique — a rota responde 409 e diz que o prazo não venceu. A exclusão
 * dentro do prazo continua sendo do titular, pela rota dele, que é quem tem o
 * direito.
 */
rota('DELETE', '/api/admin/assinantes/:tenant', async ({ ctx, params, corpo, admin }) => {
  const registro = exigirRegistro(ctx);
  if (!ctx.resolvedor) {
    const e = new Error('este servidor não tem diretório de assinantes a apagar');
    e.status = 404;
    throw e;
  }

  const tenant = String(params.tenant);
  if (corpo?.confirmacao !== CONFIRMACAO_EXCLUSAO_OPERADOR) {
    const e = new Error(`para excluir, envie {"confirmacao": "${CONFIRMACAO_EXCLUSAO_OPERADOR}"} e o tenant no corpo`);
    e.status = 400;
    e.campo = 'confirmacao';
    throw e;
  }
  if (String(corpo?.tenant ?? '') !== tenant) {
    const e = new Error('o `tenant` do corpo não é o da URL');
    e.status = 400;
    e.campo = 'tenant';
    throw e;
  }

  const antes = await assinantes.porTenant(registro, tenant);
  if (!antes) naoEncontrado('assinante');

  const r = await comCicloTenant(tenant, () => cobranca.comClienteStripeBloqueado(registro, antes.stripe_customer_id, async (registroBloqueado) => {
  const atual = await assinantes.porTenant(registroBloqueado, tenant);
  if (!atual) naoEncontrado('assinante');
  if (atual.stripe_customer_id !== antes.stripe_customer_id) {
    throw Object.assign(new Error('a assinatura foi atualizada; repita a exclusão'), { status: 409 });
  }
  // Confere a retenção antes de qualquer efeito de cobrança ou trilha.
  if (!assinantes.retencaoVencida(atual)) {
    const e = new Error(`a retenção de ${assinantes.RETENCAO_DIAS} dias ainda não venceu; use a exclusão a pedido do titular`);
    e.status = 409;
    throw e;
  }
  await adesao.conferirExclusao(ctx, atual);
  await stripe.cancelarAntesDeExcluir({ assinante: atual, stripe: ctx.stripe, buscar: ctx.buscarStripe ?? undefined });

  /**
   * A trilha é gravada ANTES do efeito, e é a única inversão deste arquivo.
   *
   * `excluirAssinante` apaga a LINHA do registro, então gravar depois exigiria
   * reconstruir de memória o que acabou de deixar de existir. E se a exclusão
   * falhar no meio, o que fica é uma linha de trilha para uma exclusão que não
   * aconteceu — visível e corrigível. O contrário (dado de cliente apagado sem
   * registro de quem mandou) não tem conserto.
   */
  await auditoria.registrarAdmin(registroBloqueado, {
    adminId: admin.admin_id,
    adminEmail: admin.email,
    acao: 'excluir',
    alvoTenant: tenant,
    antes: fichaDoAssinante(atual),
    depois: null,
    contexto: String(corpo?.motivo ?? 'exclusão pelo painel de administração'),
  });

  // O despejo do cache vem antes do `rmSync` — em Windows o arquivo aberto
  // recusa a remoção, e em Linux ela passa deixando uma conexão viva apontando
  // para um inode sem nome. O motivo inteiro está em `http/tenants.mjs`.
  await ctx.resolvedor.fecharTenant(tenant);

  return excluirAssinante(tenant, { forcar: false, registro: registroBloqueado });
  }));
  log.aviso('assinante', `EXCLUÍDO pelo painel: ${r.tenant} (admin #${admin.admin_id})`);

  return {
    excluido: true,
    tenant: r.tenant,
    dados_apagados: true,
    registro_apagado: true,
    reversivel: false,
    __status: 200,
  };
}, { status: 200 });

rota('GET', '/api/admin/auditoria', async ({ ctx, query }) => {
  const registro = exigirRegistro(ctx);
  return {
    registros: await auditoria.listarAdmin(registro, {
      acao: query.acao || null,
      alvoTenant: query.tenant || null,
      adminId: query.admin_id ? Number(query.admin_id) : null,
      limite: query.limite ?? 200,
      desde: query.desde || null,
    }),
  };
}, { status: 200 });

/**
 * ⚠️ OS AUXILIARES DO PAINEL FICAM DEPOIS DAS ROTAS, e não antes.
 *
 * São `function` declaradas, então o içamento resolve a ordem — mas a razão não
 * é de linguagem, é de MEDIÇÃO. `infra/medir-alcance-fs.mjs` fatia este arquivo
 * por `rota(`: o "corpo" de uma rota vai dela até a próxima. Um bloco de
 * auxiliares que mencione `caminhosDoTenant` colocado ENTRE duas rotas é contado
 * como parte da rota anterior — e foi exatamente isso que aconteceu na primeira
 * versão desta seção: `POST /api/stripe/webhook` passou a constar como rota que
 * alcança `fs`, e `tests/vazamento-erro.test.mjs` reprovou com um denominador de
 * 17 em vez de 16.
 *
 * A reprovação estava certa e a causa não era o webhook. Pôr os auxiliares
 * depois da ÚLTIMA rota de admin faz o texto deles pertencer a uma rota de
 * admin, que aquela ferramenta já exclui pelo motivo declarado lá.
 */
/** O registro, ou 404. Um app local não tem plataforma para administrar. */
function exigirRegistro(ctx) {
  if (!ctx.registro) {
    const e = new Error('este servidor não administra assinantes');
    e.status = 404;
    throw e;
  }
  return ctx.registro;
}

/**
 * O uso REAL de um assinante: contas, lançamentos, bytes e último acesso.
 *
 * ⛔ Abre o banco do cliente em SOMENTE LEITURA, e a escolha não é cautela
 * genérica: uma abertura normal aplicaria as migrations pendentes e faria backup
 * automático — ou seja, ver a ficha de um cliente no painel escreveria no banco
 * dele. Somente leitura torna essa família inteira impossível.
 *
 * ⚠️ Não devolve caminho nenhum (ADR-0049 §1): o operador quer o TAMANHO, não a
 * estrutura do volume, e `tests/vazamento-caminho.test.mjs` guarda essa fronteira.
 *
 * ⚠️ `disponivel: false` é resposta normal, não erro. O banco de um assinante
 * nasce na primeira requisição DELE (ver `http/tenants.mjs`), então quem pagou e
 * nunca entrou não tem arquivo nenhum — e o painel precisa saber dizer isso em
 * vez de responder zero, que é indistinguível de "entrou e não usou".
 */
async function usoDoAssinante(ctx, tenant) {
  if (!ctx.resolvedor) {
    return { disponivel: false, motivo: 'este servidor não resolve assinante por subdomínio' };
  }

  let schema;
  try {
    schema = schemaDoTenant(tenant);
  } catch {
    return { disponivel: false, motivo: 'identificador de assinante fora da forma' };
  }

  // ⚠️ `disponivel: false` é resposta NORMAL, não erro. O schema de um
  // assinante nasce na primeira requisição DELE (ver `http/tenants.mjs`),
  // então quem pagou e nunca entrou não tem schema — e o painel precisa saber
  // dizer isso em vez de responder zero, que é indistinguível de "entrou e
  // não usou".
  if (!(await schemaExiste(tenant))) {
    return { disponivel: false, motivo: 'o assinante ainda não abriu o app' };
  }

  let banco = null;
  try {
    banco = abrir(schema);
    const um = async (sql) => Number((await banco.um(sql))?.n ?? 0);
    return {
      disponivel: true,
      contas: await um('select count(*)::int as n from contas'),
      transacoes: await um('select count(*)::int as n from transacoes'),
      categorias: await um('select count(*)::int as n from categorias'),
      usuarios: await um('select count(*)::int as n from usuarios'),
      bytes: await tamanhoDoBancoBytes(banco),
      /**
       * O último acesso sai da tabela `usuarios` do cliente, e não de uma
       * coluna nova no registro. Uma coluna `ultimo_acesso_em` em `assinantes`
       * teria de ser escrita a CADA requisição de CADA cliente — uma escrita
       * no registro no caminho mais quente do app, para responder uma pergunta
       * que já tem resposta exata do outro lado.
       */
      ultimo_acesso_em: (await banco.um('select max(ultimo_acesso_em) as m from usuarios'))?.m ?? null,
    };
  } catch {
    // ⛔ A mensagem do erro NÃO sobe: ela pode carregar nome de schema e
    // detalhe de driver, e esta resposta é 200. É o mesmo discriminante do
    // ADR-0048 §1, aplicado a um corpo de sucesso.
    return { disponivel: false, motivo: 'não foi possível ler o banco deste assinante' };
  } finally {
    if (banco) {
      try { await fechar(banco); } catch { /* já solto */ }
    }
  }
}

/** A ficha que a lista e o detalhe mostram. NUNCA a linha crua do registro. */
function fichaDoAssinante(a) {
  return {
    tenant: a.tenant,
    email: a.email,
    estado: a.estado,
    plano: a.plano,
    plano_rotulo: assinantes.PLANOS[a.plano]?.rotulo ?? a.plano,
    limites: assinantes.PLANOS[a.plano]?.limites ?? null,
    suspenso: Boolean(a.suspenso_em),
    suspenso_em: a.suspenso_em ?? null,
    suspensao_motivo: a.suspensao_motivo ?? null,
    licenca_inicio: a.licenca_inicio ?? null,
    licenca_fim: a.licenca_fim ?? null,
    cortesia_ate: a.cortesia_ate ?? null,
    graca_ate: a.graca_ate ?? null,
    retencao_ate: a.retencao_ate ?? null,
    criado_em: a.criado_em,
    atualizado_em: a.atualizado_em,
    // ⚠️ Derivado, e não guardado: é a MESMA função que o roteador usa para
    // decidir o acesso. Um campo `tem_acesso` calculado à parte no painel
    // divergiria da porta, e o operador leria "ativo" para quem está barrado.
    tem_acesso: assinantes.temAcesso(a),
    // Os identificadores do Stripe NÃO saem daqui. O painel não precisa deles
    // para nada que ele faça, e eles são a chave para agir na conta de cobrança
    // de um cliente a partir de qualquer tela onde a resposta apareça.
    tem_cobranca: Boolean(a.stripe_customer_id),
  };
}

/**
 * O efeito + a trilha, numa transação só.
 *
 * ⛔ É a única forma de escrever no registro por ação de admin, e é por isso que
 * ela é uma função e não um padrão a repetir: `registrarAdmin` chamado FORA da
 * transação do efeito abre a janela em que o plano mudou e a trilha não sabe.
 * Essa janela não se recupera — não existe segunda fonte da qual reconstruir
 * quem fez o quê.
 */
async function comTrilha(registro, admin, { acao, tenant, contexto = '' }, efeito) {
  return transacao(registro, async (b) => {
    // ⛔ O efeito e a trilha recebem `b`, o handle DENTRO da transação — nunca
    // `registro`, que é o de fora. Em SQLite os dois eram a mesma conexão e a
    // distinção não existia; em Postgres uma transação é uma CONEXÃO (regra 21),
    // e escrever pelo handle de fora sairia por outra conexão, fora da
    // transação. O efeito faria commit sozinho e a trilha poderia voltar atrás —
    // exatamente a janela que esta função existe para fechar.
    const r = await efeito(b);
    await auditoria.registrarAdmin(b, {
      adminId: admin.admin_id,
      adminEmail: admin.email,
      acao,
      alvoTenant: tenant,
      antes: r.antes ? fichaDoAssinante(r.antes) : null,
      depois: r.depois ? fichaDoAssinante(r.depois) : null,
      contexto,
    });
    return r;
  });
}

// ---------------------------------------------------------------------------
// Autenticação (Fase 8)
// ---------------------------------------------------------------------------

const segundosDoRefresh = auth.REFRESH_DIAS * 86400;
/**
 * O contexto de uma sessão nova: de onde veio, e DE QUEM é.
 *
 * O `tenant` entra aqui, e não no manipulador, para que os três lugares que
 * abrem sessão (registrar, login, refresh) não possam divergir — um deles
 * esquecer o vínculo emitiria um token válido em todos os assinantes, que é
 * exatamente o defeito que `emitirAccess` documenta.
 */
const deOnde = (req, ctx) => ({
  tenant: ctx?.tenant ?? null,
  userAgent: req.headers['user-agent'] ?? '',
  ip: req.socket?.remoteAddress ?? '',
});

rota('GET', '/api/admin/cobranca/riscos', ({ctx,query}) => riscoCobranca.listarRiscos(exigirRegistro(ctx),query));
rota('POST', '/api/admin/cobranca/riscos/:id/resolver', ({ctx,params,corpo,admin}) => riscoCobranca.revisarRisco(exigirRegistro(ctx),params.id,corpo,admin), {status:200});

// Diz ao cliente o que ele deve mostrar: tela de criar conta, tela de login,
// ou nada (app local sem conta). É pública de propósito — não revela e-mail,
// nome, nem quantas contas existem além de "zero ou não".
rota('GET', '/api/auth/estado', async ({ db, ctx, req }) => {
  const quantidade = await auth.quantosUsuarios(db);
  return { precisa_criar_conta: quantidade === 0, exige_login: quantidade > 0, ...google.dica({ ctx, req }) };
}, { status: 200 });

rota('POST', '/api/auth/registrar', async ({ ctx, db, corpo, req }) => {
  if (ctx.resolvedor?.origemCadastro) {
    throw Object.assign(new Error('Conclua o cadastro pelo Checkout do yFinnance.'), { status: 403 });
  }
  /**
   * ⛔ O SEGUNDO FATOR DO AUTOATENDIMENTO, e sem ele a Fase C teria trocado uma
   * barreira por nada.
   *
   * No modo multi-assinante, `X-Provisionamento` deixa de ser exigido — nenhum
   * cliente pode conhecer um segredo compartilhado. O que passa a autorizar é
   * ter pagado, e isso já foi conferido: o subdomínio resolveu contra o
   * registro e o entitlement aprovou.
   *
   * Faltava uma coisa. O identificador do tenant tem 128 bits e é
   * inadivinhável, mas ele viaja — vai por e-mail, fica no histórico do
   * navegador, aparece num print. Quem o obtivesse ANTES de o dono cadastrar a
   * senha viraria o dono, para sempre, porque `registrar_` aceita uma conta só.
   *
   * O e-mail do cadastro tem de ser o e-mail do ASSINANTE, que é o que a pessoa
   * deu ao Stripe. Comparado já normalizado dos dois lados (`assinantes.email`
   * tem `CHECK (email = lower(email))`, e `registrar_` normaliza igual), então
   * a comparação não introduz uma terceira regra de normalização.
   */
  if (ctx.assinante) {
    const pedido = String(corpo?.email ?? '').trim().toLowerCase();
    if (pedido !== ctx.assinante.email) {
      // Sem dizer QUAL é o e-mail certo: a rota é pública e responderia
      // "quem é o dono deste tenant?" a quem só tem o endereço.
      const e = new Error('esta conta pertence a outro e-mail; use o e-mail da assinatura');
      e.status = 403;
      e.campo = 'email';
      throw e;
    }
  }

  const u = await auth.registrar_(db, { email: corpo?.email, senha: corpo?.senha, nome: corpo?.nome ?? '' });
  const completo = await auth.porEmail(db, u.email);
  const s = await auth.abrirSessao(db, completo, deOnde(req, ctx));
  await usoAdmin.registrarLogin(ctx.registro, ctx.assinante);
  /**
   * ⛔ O E-MAIL NÃO ENTRA NO LOG, e a decisão já estava tomada em `core/tenant.mjs`:
   * o identificador de assinante é SORTEADO justamente para que o e-mail (ou o
   * nome da empresa) não vire caminho de arquivo, nome de backup nem linha de
   * log. Estas duas linhas de `auth` faziam exatamente o que aquele arquivo diz
   * que não se faz — num servidor multi-assinante, o log acumularia o e-mail do
   * dono de cada cliente pagante.
   *
   * O que fica é o que identifica a conta DENTRO deste servidor e não identifica
   * ninguém fora dele: o id do usuário e, quando existe, o tenant.
   */
  log.info('auth', `conta criada: usuario #${s.usuario.usuario_id}${ctx.tenant ? ` (assinante ${ctx.tenant})` : ''}`);
  return {
    usuario: s.usuario, access: s.access.token, expira_em: s.access.expira_em,
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }),
  };
});

rota('POST', '/api/auth/login', async ({ ctx, db, corpo, req }) => {
  const u = await auth.autenticar(db, { email: corpo?.email, senha: corpo?.senha });
  const s = await auth.abrirSessao(db, u, deOnde(req, ctx));
  await usoAdmin.registrarLogin(ctx.registro, ctx.assinante);
  log.info('auth', `login: usuario #${s.usuario.usuario_id}${ctx.tenant ? ` (assinante ${ctx.tenant})` : ''}`);
  return {
    usuario: s.usuario, access: s.access.token, expira_em: s.access.expira_em,
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }),
    __status: 200,
  };
}, { status: 200 });

rota('POST', '/api/auth/refresh', async ({ ctx, db, req }) => {
  const token = lerCookie(req, 'yf_refresh');
  if (!token) {
    const e = new Error('sem sessão para renovar');
    e.status = 401;
    throw e;
  }
  const s = await auth.renovar(db, token, deOnde(req, ctx));
  return {
    usuario: s.usuario, access: s.access.token, expira_em: s.access.expira_em,
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }),
    __status: 200,
  };
}, { status: 200 });

rota('POST', '/api/auth/logout', async ({ ctx, db, req }) => {
  const token = lerCookie(req, 'yf_refresh');
  const r = token ? await auth.encerrarSessao(db, token) : { encerradas: 0 };
  // Apaga o cookie mesmo quando não havia sessão: sair tem de sair.
  return { ...r, __cookie: cookieApagado({ seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }), __status: 200 };
}, { status: 200 });

rota('GET', '/api/auth/eu', async ({ db, usuario, ctx, req }) => {
  if (!usuario) return { usuario: null, modo: 'local' };
  return { usuario: auth.publico(await auth.porId(db, usuario.sub)), modo: 'sessao', ...google.dica({ ctx, req }) };
}, { status: 200 });

rota('GET', '/api/auth/google', google.estadoDoVinculo, { ocultarFalhasInternas: true });
rota('POST', '/api/auth/google', google.iniciarVinculo, { status: 200, ocultarFalhasInternas: true });
rota('DELETE', '/api/auth/google', google.desvincular, { ocultarFalhasInternas: true });

rota('PUT', '/api/auth/idioma', ({ db, corpo, usuario }) => {
  if (!usuario) throw new contas.ErroDeDominio('faça login para alterar o idioma', { status: 401 });
  return auth.definirIdioma(db, usuario.sub, corpo?.idioma);
}, { status: 200 });

rota('GET', '/api/auth/sessoes', async ({ db, usuario }) => {
  if (!usuario) return { sessoes: [] };
  return { sessoes: await auth.listarSessoes(db, usuario.sub) };
}, { status: 200 });

rota('POST', '/api/auth/senha', async ({ ctx, db, corpo, usuario }) => {
  if (!usuario) {
    const e = new Error('faça login para trocar a senha');
    e.status = 401;
    throw e;
  }
  const r = await auth.trocarSenha(db, usuario.sub, { atual: corpo?.atual, nova: corpo?.nova });
  // A troca derrubou todas as sessões, inclusive a atual — o cookie tem de ir
  // junto, senão o cliente tentaria renovar com um refresh já revogado e
  // levaria um 401 sem entender por quê.
  return { ...r, __cookie: cookieApagado({ seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }), __status: 200 };
}, { status: 200 });

rota('POST', '/api/auth/revogar', async ({ ctx, db, usuario }) => {
  if (!usuario) {
    const e = new Error('faça login primeiro');
    e.status = 401;
    throw e;
  }
  return { revogadas: await auth.revogarTudo(db, usuario.sub, 'revogadas pelo usuário'), __cookie: cookieApagado({ seguro: ctx.cookieSeguro, caminho: ctx.caminhoAuth }), __status: 200 };
}, { status: 200 });

// ---------------------------------------------------------------------------
// Assistente do Telegram (Fase 7)
// ---------------------------------------------------------------------------

/**
 * ⚠️ `assistente.estado` ECOA o `dirAnexos` que recebe — ele não lê disco nenhum
 * aqui. Por isso o caminho é sanitizado NA ENTRADA, e não depois: quem processa
 * mensagem de verdade (`assistente.processar`) continua recebendo o caminho
 * real, e este manipulador só monta uma resposta.
 *
 * Este é o sítio que nenhum `grep` no manipulador acharia, e foi a varredura de
 * runtime de `infra/medir-caminhos-resposta.mjs` que o achou.
 */
/**
 * ⛔ O ASSISTENTE VOLTOU, e por webhook (ADR-0063 §3).
 *
 * O que este bloco dizia até a Fase S: *"está desligado em produção (ADR-0062);
 * `iniciarLaco()` é polling de longa duração e `processar()` grava fotos com
 * `mkdirSync` num diretório que some"*. As duas metades eram verdade, e as duas
 * foram resolvidas:
 *
 *   · o polling deu lugar a `POST /api/telegram/webhook` — o Telegram entrega, a
 *     função responde, e nada precisa ficar de pé entre requisições;
 *   · `processar()` não toca disco: os bytes vão para `arquivos_importados`, o
 *     `bytea` dentro do schema do assinante, com o mesmo prazo de 30 dias do
 *     extrato.
 *
 * ⚠️ Esta rota de ESTADO continua sendo de estado, e continua respondendo mesmo
 * com o assistente desligado nas configurações. Ela diz o que falta ligar —
 * removê-la faria a tela pedir e receber 404, que é indistinguível de "servidor
 * antigo".
 *
 * ⚠️ `dirAnexos: null` é cravado, e não é resíduo: `estado` ECOA o valor que
 * recebe, e a resposta desta API não carrega caminho de disco nenhum
 * (invariante 23). Ele sobrevive à assinatura porque a tela ainda pergunta —
 * e a resposta honesta, desde que o disco sumiu, é `null`.
 */
for (const canal of CANAIS_META) {
  const webhook = '/api/' + canal + '/webhook';
  function configWebhook(ctx) {
    const config = metaVinculo.canalDisponivel(ctx, canal);
    if (!config) throw Object.assign(new Error('rota não encontrada'), { status: 404 });
    return config;
  }
  rota('GET', webhook, ({ ctx, query }) => {
    const config = configWebhook(ctx);
    const desafio = query['hub.challenge'];
    if (query['hub.mode'] !== 'subscribe' || typeof desafio !== 'string' || !/^\d{1,64}$/.test(desafio)
      || !tokensIguais(query['hub.verify_token'], config.verificacao)) {
      throw Object.assign(new Error('verificação recusada'), { status: 403 });
    }
    return desafio;
  }, { status: 200, respostaTexto: true });

  rota('POST', webhook, async ({ ctx, corpo, req }) => {
    const config = configWebhook(ctx);
    const assinatura = 'sha256=' + createHmac('sha256', config.segredo).update(corpo).digest('hex');
    if (!tokensIguais(req.headers['x-hub-signature-256'], assinatura)) {
      throw Object.assign(new Error('não autorizado'), { status: 401 });
    }
    let evento;
    try {
      evento = JSON.parse(corpo.toString('utf8'));
    } catch {
      throw Object.assign(new Error('corpo do webhook não é JSON válido'), { status: 400 });
    }
    if (canal === 'whatsapp') {
      await metaVinculo.atenderStatusWhatsApp(ctx, config, traduzirStatusWhatsApp(config, evento));
    }
    await metaVinculo.atenderMeta(ctx, config, traduzirWebhookMeta(config, evento), {
      host: req.headers.host, buscar: ctx.buscarMeta,
    });
    return { ok: true };
  }, { status: 200, corpoCru: true });

  const assistenteCanal = '/api/assistente/' + canal;
  rota('POST', assistenteCanal + '/vincular', ({ ctx, usuario }) =>
    metaVinculo.convidar(ctx, usuario, canal), { status: 200 });
  rota('DELETE', assistenteCanal + '/vinculo', ({ ctx, usuario }) =>
    metaVinculo.desvincular(ctx, usuario, canal), { status: 200 });
}

rota('GET', '/api/assistente', async ({ db, ctx, usuario }) => ({
  // ⛔ `await` antes do espalhamento. Sem ele esta rota respondia **200 com o
  // campo `laco` e mais NADA** — `{ ...promessa }` é `{}` —, e a consulta solta
  // ia estourar depois, noutro lugar, como `relation … does not exist` quando o
  // schema já tinha sido derrubado. Medido na Fase Q.
  ...await assistente.estado(db, { dirAnexos: null }),
  telegram: await telegramVinculo.estadoDoVinculo(ctx, usuario),
  whatsapp: await metaVinculo.estadoDoVinculo(ctx, usuario, 'whatsapp'),
  instagram: await metaVinculo.estadoDoVinculo(ctx, usuario, 'instagram'),
  // O laço vive no processo, não no banco: o estado real é o do `ctx`.
  laco: { rodando: Boolean(ctx.laco?.rodando), motivo: ctx.laco?.motivo ?? null },
}), { status: 200 });

rota('POST', '/api/assistente/telegram/vincular', ({ ctx, usuario }) =>
  telegramVinculo.convidar(ctx, usuario), { status: 200 });
for (const canal of ['telegram', 'whatsapp']) {
  rota('GET', '/api/assistente/' + canal + '/lancamentos', ({ db, query }) =>
    entrada.lancamentosDoCanal(db, canal, query), { status: 200 });
}
rota('DELETE', '/api/assistente/telegram/vinculo', ({ ctx, usuario }) =>
  telegramVinculo.desvincular(ctx, usuario), { status: 200 });
rota('PUT', '/api/assistente/telegram/ia', ({ ctx, usuario, corpo }) =>
  telegramVinculo.mudarIA(ctx, usuario, corpo?.ativa === true), { status: 200 });
rota('PUT', '/api/assistente/telegram/estado', ({ ctx, usuario, corpo }) =>
  telegramVinculo.mudarEstadoDoAssistente(ctx, usuario, corpo?.ativo), { status: 200 });

rota('GET', '/api/entrada', ({ db, query }) => entrada.listar(db, {
  situacao: query.situacao ?? null,
  limite: query.limite,
}), { status: 200 });

// Rota própria só para o contador do sino da barra superior. Separada da
// listagem porque ela é chamada a cada navegação, e trazer 100 mensagens para
// mostrar um número seria desperdício por navegação.
rota('GET', '/api/entrada/resumo', ({ db }) => entrada.resumo(db), { status: 200 });

rota('POST', '/api/entrada/confirmar/:id', ({ db, params, corpo }) =>
  entrada.confirmar(db, idDe(params), corpo ?? {}), { status: 200 });

rota('POST', '/api/entrada/descartar/:id', ({ db, params }) =>
  entrada.descartar(db, idDe(params)), { status: 200 });

// Entrada manual pelo mesmo caminho do bot. Existe por dois motivos: dá para
// testar o parser inteiro sem token nenhum, e é o campo de "lançamento rápido"
// da tela — a mesma frase que eu mandaria no chat.
rota('POST', '/api/entrada/texto', ({ db, corpo }) => entrada.receber(db, {
  canal: 'manual',
  origemMsgId: `manual:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`,
  remetente: 'app',
  tipo: 'texto',
  texto: String(corpo?.texto ?? ''),
}));

rota('GET', '/api/entrada/aprendido', async ({ db }) => ({ termos: await listarAprendido(db) }), { status: 200 });
rota('DELETE', '/api/entrada/aprendido/:termo', ({ db, params }) =>
  esquecer(db, decodeURIComponent(params.termo)), { status: 200 });

function naoEncontrado(oque) {
  const e = new Error(`${oque} não encontrado`);
  e.status = 404;
  throw e;
}

/**
 * Converte `:param` em regex nomeada e empurra as rotas paramétricas para o
 * fim da tabela.
 *
 * A ordem importa de verdade: `/api/transacoes/:id` também casa com
 * `/api/transacoes/totais`. Sem a ordenação, pedir os totais tentaria carregar
 * o lançamento de id "totais" e responderia 400 — o tipo de bug que só
 * aparece depois que a tela já foi escrita.
 */
export function compilarRotas() {
  for (const r of ROTAS) {
    if (typeof r.caminho === 'string' && r.caminho.includes(':')) {
      r.parametrica = true;
      r.padraoOriginal = r.caminho;
      r.caminho = new RegExp(`^${r.caminho.replace(/:([a-z_]+)/g, '(?<$1>[^/]+)')}$`);
    }
  }
  ROTAS.sort((a, b) => Number(a.parametrica ?? false) - Number(b.parametrica ?? false));
}

export { rota };
