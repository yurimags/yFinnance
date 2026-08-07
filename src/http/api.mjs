/**
 * api.mjs — tabela de rotas.
 *
 * Uma entrada por endpoint: método, caminho e manipulador. O roteador usa
 * esta tabela também para decidir 404 vs 405, então declarar aqui é o que
 * torna a rota existente para todos os efeitos.
 */
import path from 'node:path';
import fs from 'node:fs';
import { verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes } from '../core/db.mjs';
import { versaoDoSchema, listarAplicadas } from '../core/migracoes.mjs';
import { criarBackup, exportarJson, listarBackups, listarBackupsPreMigracao, rotacionar } from '../core/backup.mjs';
import { hojeISO, carimbo, FUSO } from '../core/datas.mjs';
import * as contas from '../dominio/contas.mjs';
import * as categorias from '../dominio/categorias.mjs';
import * as transacoes from '../dominio/transacoes.mjs';
import * as auditoria from '../dominio/auditoria.mjs';
import * as importacao from '../dominio/importacao.mjs';
import * as faturas from '../dominio/faturas.mjs';
import * as parcelamentos from '../dominio/parcelamentos.mjs';
import * as reconciliacao from '../dominio/reconciliacao.mjs';
import * as assinaturas from '../dominio/assinaturas.mjs';
import * as orcamentos from '../dominio/orcamentos.mjs';
import * as fluxo from '../dominio/fluxo.mjs';
import * as relatorios from '../dominio/relatorios.mjs';
import * as pluggy from '../dominio/pluggy.mjs';
import * as log from '../core/log.mjs';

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

// ---------------------------------------------------------------------------
// Saúde e diagnóstico
// ---------------------------------------------------------------------------

rota('GET', '/api/saude', () => ({ ok: true }), { status: 200 });

rota('GET', '/api/estado', ({ ctx, db }) => {
  const backups = listarBackups(ctx.dirBackups);
  const config = Object.fromEntries(
    db.prepare('SELECT chave, valor FROM configuracoes ORDER BY chave').all().map((r) => [r.chave, r.valor]),
  );
  return {
    app: { nome: 'Finanças', fase: 6, iniciado_em: ctx.iniciadoEm },
    ambiente: {
      node: process.version,
      sqlite: db.prepare('SELECT sqlite_version() AS v').get().v,
      plataforma: `${process.platform} ${process.arch}`,
      fuso: FUSO,
      hoje: hojeISO(),
    },
    rede: { endereco: '127.0.0.1', porta: ctx.porta, somenteLoopback: true },
    banco: {
      caminho: ctx.caminhoBanco,
      bytes: tamanhoDoBancoBytes(db),
      versao_schema: versaoDoSchema(db),
      tabelas: tabelasDeUsuario(db),
      migracoes: listarAplicadas(db).map((m) => ({ nome: m.nome, aplicada_em: m.aplicada_em, duracao_ms: m.duracao_ms })),
      linhas: {
        contas: db.prepare('SELECT count(*) n FROM contas').get().n,
        transacoes: db.prepare('SELECT count(*) n FROM transacoes').get().n,
        categorias: db.prepare('SELECT count(*) n FROM categorias').get().n,
      },
    },
    integridade: verificarIntegridade(db),
    backups: {
      diretorio: ctx.dirBackups,
      rotina: backups.slice(0, 10).map((b) => ({ nome: b.nome, bytes: b.bytes })),
      total_rotina: backups.length,
      pre_migracao: listarBackupsPreMigracao(ctx.dirBackups).map((b) => b.nome),
      ultimo_automatico: ctx.ultimoBackupAutomatico,
    },
    configuracoes: config,
    pluggy: { ativo: config.pluggy_ativo === '1', observacao: 'Desligada por padrão. Ver secao 9 do briefing.' },
  };
}, { status: 200 });

rota('GET', '/api/integridade', ({ db, ctx }) => {
  const r = verificarIntegridade(db);
  const inv = ctx.invariantes ? ctx.invariantes(db) : { ok: true, problemas: [] };
  const tudo = { ok: r.ok && inv.ok, banco: r, invariantes: inv };
  return { ...tudo, __status: tudo.ok ? 200 : 409 };
}, { status: 200 });

rota('POST', '/api/backup', ({ ctx, db }) => {
  const caminho = criarBackup(db, ctx.dirBackups);
  const rot = rotacionar(ctx.dirBackups);
  log.info('backup', `manual: ${path.basename(caminho)}`);
  return { criado: path.basename(caminho), bytes: fs.statSync(caminho).size, removidos: rot.removidos };
});

rota('POST', '/api/exportar', ({ ctx, db }) => {
  const destino = path.join(ctx.dirBackups, `export-${carimbo()}.json`);
  const r = exportarJson(db, destino);
  log.info('backup', `exportação JSON: ${path.basename(destino)}`);
  return { criado: path.basename(destino), tabelas: r.tabelas };
});

rota('GET', '/api/auditoria', ({ db, query }) => ({
  registros: auditoria.listar(db, {
    entidade: query.entidade ?? null,
    entidadeId: query.entidade_id ? Number(query.entidade_id) : null,
    limite: Math.min(Number(query.limite ?? 100), 500),
  }),
}), { status: 200 });

rota('PUT', '/api/configuracoes/:chave', ({ db, params, corpo }) => {
  const chave = String(params.chave);
  const atual = db.prepare('SELECT * FROM configuracoes WHERE chave = ?').get(chave);
  if (!atual) {
    const e = new Error('configuração não encontrada');
    e.status = 404;
    throw e;
  }
  db.prepare('UPDATE configuracoes SET valor = ?, atualizado_em = ? WHERE chave = ?')
    .run(String(corpo.valor), new Date().toISOString(), chave);
  auditoria.registrar(db, {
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

rota('GET', '/api/contas', ({ db, query }) => ({
  contas: contas.listar(db, { incluirArquivadas: query.arquivadas === '1' }),
  consolidado: contas.consolidado(db, { incluirArquivadas: query.arquivadas === '1' }),
  tipos: contas.TIPOS,
}), { status: 200 });

rota('POST', '/api/contas', ({ db, corpo }) => contas.criar(db, corpo));
rota('GET', '/api/contas/:id', ({ db, params }) => contas.porId(db, idDe(params)) ?? naoEncontrado('conta'), { status: 200 });
rota('PUT', '/api/contas/:id', ({ db, params, corpo }) => contas.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/contas/:id', ({ db, params }) => contas.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

rota('GET', '/api/categorias', ({ db, query }) => ({
  categorias: categorias.listar(db, { incluirArquivadas: query.arquivadas === '1' }),
  arvore: categorias.arvore(db, { incluirArquivadas: query.arquivadas === '1' }),
  tipos: categorias.TIPOS,
}), { status: 200 });

rota('POST', '/api/categorias', ({ db, corpo }) => categorias.criar(db, corpo));
rota('PUT', '/api/categorias/:id', ({ db, params, corpo }) => categorias.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/categorias/:id', ({ db, params }) => categorias.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Transações
// ---------------------------------------------------------------------------

rota('GET', '/api/transacoes', ({ db, query }) => {
  const r = transacoes.listar(db, query);
  return { ...r, totais: transacoes.totais(db, query) };
}, { status: 200 });

rota('GET', '/api/transacoes/totais', ({ db, query }) => transacoes.totais(db, query), { status: 200 });
rota('GET', '/api/transacoes/meses', ({ db, query }) => ({ meses: transacoes.mesesComMovimento(db, query.regime) }), { status: 200 });
rota('GET', '/api/transacoes/sugestoes', ({ db, query }) => ({ sugestoes: transacoes.sugestoes(db, query.termo) }), { status: 200 });
rota('GET', '/api/tags', ({ db }) => ({ tags: transacoes.listarTags(db) }), { status: 200 });

rota('POST', '/api/transacoes', ({ db, corpo }) => transacoes.criar(db, corpo, { contexto: 'lançamento manual' }));
rota('POST', '/api/transacoes/lote', ({ db, corpo }) => transacoes.emLote(db, corpo.ids, corpo.mudancas), { status: 200 });
rota('GET', '/api/transacoes/:id', ({ db, params }) => transacoes.porId(db, idDe(params)) ?? naoEncontrado('lançamento'), { status: 200 });
rota('PUT', '/api/transacoes/:id', ({ db, params, corpo }) => transacoes.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/transacoes/:id', ({ db, params }) => transacoes.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Importação (Fase 2)
// ---------------------------------------------------------------------------

rota('GET', '/api/importar/arquivos', ({ ctx }) => ({
  diretorio: ctx.dirImportar,
  arquivos: importacao.listarArquivos(ctx.dirImportar),
}), { status: 200 });

rota('GET', '/api/importar/lotes', ({ db }) => ({ lotes: importacao.listarLotes(db) }), { status: 200 });
rota('GET', '/api/importar/perfis', ({ db }) => ({ perfis: importacao.listarPerfis(db) }), { status: 200 });

rota('POST', '/api/importar/inspecionar', ({ ctx, db, corpo }) => {
  const r = importacao.inspecionar(ctx.dirImportar, corpo.arquivo, {
    delimitador: corpo.delimitador ?? null,
    temCabecalho: corpo.tem_cabecalho ?? null,
  });
  return { ...r, perfil_sugerido: importacao.perfilPorAssinatura(db, r.assinatura) };
}, { status: 200 });

rota('POST', '/api/importar/previa', ({ ctx, db, corpo }) => importacao.previsualizar(db, {
  dirImportar: ctx.dirImportar,
  arquivo: corpo.arquivo,
  contaId: corpo.conta_id,
  formato: corpo.formato,
  mapeamento: corpo.mapeamento ?? null,
  temCabecalho: corpo.tem_cabecalho ?? true,
  delimitador: corpo.delimitador ?? null,
  formatoData: corpo.formato_data ?? 'auto',
  inverterSinal: !!corpo.inverter_sinal,
  mesReferencia: corpo.mes_referencia ?? null,
}), { status: 200 });

rota('POST', '/api/importar/confirmar', ({ db, corpo }) => importacao.confirmar(db, {
  arquivo: corpo.arquivo,
  formato: corpo.formato,
  contaId: corpo.conta_id,
  bytes: corpo.bytes ?? 0,
  hashArquivo: corpo.hash_arquivo ?? '',
  itens: corpo.itens ?? [],
  hashesAceitos: corpo.hashes_aceitos ?? [],
  categoriaPadraoId: corpo.categoria_padrao_id ?? null,
  observacao: corpo.observacao ?? '',
}));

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

rota('GET', '/api/faturas', ({ db, query }) => ({
  faturas: faturas.listar(db, {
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

rota('GET', '/api/faturas/:id', ({ db, params }) => faturas.porId(db, idDe(params)) ?? naoEncontrado('fatura'), { status: 200 });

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

rota('GET', '/api/parcelamentos', ({ db, query }) => ({
  parcelamentos: parcelamentos.listar(db, { contaId: query.conta_id ? Number(query.conta_id) : null }),
}), { status: 200 });

rota('GET', '/api/parcelamentos/nao-agrupados', ({ db, query }) => ({
  grupos: query.conta_id ? parcelamentos.detectarNaoAgrupadas(db, Number(query.conta_id)) : [],
}), { status: 200 });

rota('POST', '/api/parcelamentos', ({ db, corpo }) => parcelamentos.criar(db, corpo));
rota('GET', '/api/parcelamentos/:id', ({ db, params }) => parcelamentos.porId(db, idDe(params)) ?? naoEncontrado('parcelamento'), { status: 200 });
rota('PUT', '/api/parcelamentos/:id', ({ db, params, corpo }) => parcelamentos.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/parcelamentos/:id', ({ db, params }) => parcelamentos.excluir(db, idDe(params)), { status: 200 });

// ---------------------------------------------------------------------------
// Reconciliação (Fase 3 — regra 6.10)
// ---------------------------------------------------------------------------

rota('GET', '/api/reconciliacoes', ({ db, query }) => ({
  reconciliacoes: reconciliacao.listar(db, { contaId: query.conta_id ? Number(query.conta_id) : null }),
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

rota('GET', '/api/reconciliacoes/:id', ({ db, params }) => reconciliacao.porId(db, idDe(params)) ?? naoEncontrado('reconciliação'), { status: 200 });

rota('POST', '/api/reconciliacoes/:id/resolver', ({ db, params, corpo }) => reconciliacao.resolver(db, idDe(params), {
  modo: corpo.modo,
  transacaoIds: corpo.transacao_ids ?? [],
  observacao: corpo.observacao ?? '',
}), { status: 200 });

// ---------------------------------------------------------------------------
// Assinaturas (Fase 4) — projetam cobrança; não criam lançamento
// ---------------------------------------------------------------------------

rota('GET', '/api/assinaturas', ({ db, query }) => ({
  assinaturas: assinaturas.listar(db, {
    contaId: query.conta_id ? Number(query.conta_id) : null,
    incluirInativas: query.inativas !== '0',
  }),
  periodicidades: assinaturas.PERIODICIDADES,
  alertas: assinaturas.alertas(db),
}), { status: 200 });

rota('GET', '/api/assinaturas/projecao', ({ db, query }) => assinaturas.projetar(db, {
  meses: Math.min(Math.max(Number(query.meses ?? 12), 1), 36),
  contaId: query.conta_id ? Number(query.conta_id) : null,
}), { status: 200 });

rota('GET', '/api/assinaturas/nao-cadastradas', ({ db, query }) => ({
  candidatas: assinaturas.detectarNaoCadastradas(db, { minMeses: Number(query.min_meses ?? 3) }),
}), { status: 200 });

rota('POST', '/api/assinaturas', ({ db, corpo }) => assinaturas.criar(db, corpo));
rota('GET', '/api/assinaturas/:id', ({ db, params }) => {
  const a = assinaturas.porId(db, idDe(params)) ?? naoEncontrado('assinatura');
  return { ...a, historico: assinaturas.historico(db, a.assinatura_id), candidatas: assinaturas.candidatasAVincular(db, a.assinatura_id) };
}, { status: 200 });
rota('PUT', '/api/assinaturas/:id', ({ db, params, corpo }) => assinaturas.atualizar(db, idDe(params), corpo), { status: 200 });
rota('DELETE', '/api/assinaturas/:id', ({ db, params }) => assinaturas.excluir(db, idDe(params)), { status: 200 });

rota('POST', '/api/assinaturas/:id/vincular', ({ db, params, corpo }) => assinaturas.vincular(db, corpo.transacao_id, idDe(params)), { status: 200 });
rota('POST', '/api/assinaturas/desvincular', ({ db, corpo }) => assinaturas.desvincular(db, corpo.transacao_id), { status: 200 });

// ---------------------------------------------------------------------------
// Orçamentos (Fase 4)
// ---------------------------------------------------------------------------

rota('GET', '/api/orcamentos', ({ db, query }) => ({
  meses: orcamentos.mesesComOrcamento(db),
  situacao: orcamentos.situacao(db, query.mes ?? hojeISO().slice(0, 7), { regime: query.regime ?? 'competencia' }),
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

// ---------------------------------------------------------------------------
// Pluggy (Fase 5) — OPT-IN, desligada por padrão
//
// Nenhuma rota daqui é chamada sozinha, e nenhuma delas devolve credencial:
// `estado` traz apenas booleanos de presença (restrição 2.3).
// ---------------------------------------------------------------------------

rota('GET', '/api/pluggy', ({ db }) => pluggy.estado(db), { status: 200 });

rota('PUT', '/api/pluggy/ativa', ({ db, corpo }) => pluggy.definirAtiva(db, !!corpo.ativa), { status: 200 });

// Grava as credenciais no `.env` e testa a conexão. A resposta NUNCA devolve
// valor de credencial — só booleanos de presença. Ver ADR-0032.
rota('PUT', '/api/pluggy/credenciais', ({ db, corpo }) => pluggy.salvarCredenciais(db, {
  client_id: corpo.client_id,
  client_secret: corpo.client_secret,
  item_id: corpo.item_id,
}, { testar: corpo.testar !== false }), { status: 200 });

rota('POST', '/api/pluggy/sincronizar', ({ db, corpo }) => pluggy.sincronizar(db, {
  dias: corpo?.dias ? Number(corpo.dias) : null,
}), { status: 200 });

rota('PUT', '/api/pluggy/contas/:accountId', ({ db, params, corpo }) => pluggy.mapearConta(db, params.accountId, corpo.conta_id ?? null), { status: 200 });

rota('GET', '/api/pluggy/previa', ({ db, query }) => {
  if (!query.conta_id) {
    const e = new Error('informe conta_id: a prévia é de uma conta local específica');
    e.status = 400;
    e.campo = 'conta_id';
    throw e;
  }
  return pluggy.previa(db, Number(query.conta_id));
}, { status: 200 });

rota('POST', '/api/pluggy/confirmar', ({ db, corpo }) => pluggy.confirmar(db, {
  contaId: corpo.conta_id,
  itens: corpo.itens ?? [],
  hashesAceitos: corpo.hashes_aceitos ?? [],
  categoriaPadraoId: corpo.categoria_padrao_id ?? null,
  observacao: corpo.observacao ?? '',
}));

rota('POST', '/api/pluggy/ignorar', ({ db, corpo }) => pluggy.ignorar(db, corpo.staging_ids ?? []), { status: 200 });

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
