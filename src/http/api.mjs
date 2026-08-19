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
import {
  criarBackup, exportarJson, listarBackups, listarBackupsPreMigracao, montarExportacao, rotacionar,
} from '../core/backup.mjs';
import { hojeISO, carimbo, FUSO } from '../core/datas.mjs';
/**
 * ⛔ TODO caminho de disco que sai numa resposta passa por aqui (ADR-0049 §1).
 * O motivo inteiro está no cabeçalho de `caminhoVisivel`, em `core/modo.mjs`, e
 * o portão é `tests/vazamento-caminho.test.mjs`.
 */
import { caminhoVisivel, HOSPEDADO } from '../core/modo.mjs';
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

import * as entrada from '../dominio/entrada.mjs';
import * as assistente from '../dominio/assistente.mjs';
import * as auth from '../dominio/auth.mjs';
import { listarAprendido, esquecer } from '../dominio/categorizar.mjs';
import { cookieDeRefresh, cookieApagado, lerCookie } from './seguranca.mjs';
/**
 * ⚠️ De `core/exclusao.mjs`, e NÃO de `provisionar.mjs` — que a reexporta.
 * Importar `provisionar.mjs` aqui fecharia o ciclo `api → provisionar → app →
 * rotas → api`. O motivo inteiro está no cabeçalho de `core/exclusao.mjs`.
 */
import { excluirAssinante, CONFIRMACAO_EXCLUSAO } from '../core/exclusao.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import * as cobranca from '../cobranca.mjs';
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
    app: { nome: 'yFinnance', fase: 7, iniciado_em: ctx.iniciadoEm },
    ambiente: {
      node: process.version,
      sqlite: db.prepare('SELECT sqlite_version() AS v').get().v,
      plataforma: `${process.platform} ${process.arch}`,
      fuso: FUSO,
      hoje: hojeISO(),
    },
    /**
     * ⚠️ NÃO é a decisão de `caminhoVisivel` (ADR-0049 §1) — ali um campo certo
     * é escondido por DESTINATÁRIO; aqui o campo estava simplesmente ERRADO:
     * `somenteLoopback: true` cravado mentia sempre que `ctx.modo === HOSPEDADO`,
     * onde `enderecoDeEscuta` (app.mjs) liga em todas as interfaces. A correção
     * é dizer a verdade a partir de `ctx.modo` — a mesma fonte que decide o bind
     * em `escutar()` — e não embutir o literal aberto aqui: só `app.mjs` pode
     * conter `0.0.0.0` (`tests/local.test.mjs`, DoD do endereço de escuta).
     */
    rede: {
      endereco: ctx.modo === HOSPEDADO ? 'todas as interfaces' : '127.0.0.1',
      porta: ctx.porta,
      somenteLoopback: ctx.modo !== HOSPEDADO,
    },
    banco: {
      caminho: caminhoVisivel(ctx.modo, ctx.caminhoBanco),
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
      diretorio: caminhoVisivel(ctx.modo, ctx.dirBackups),
      rotina: backups.slice(0, 10).map((b) => ({ nome: b.nome, bytes: b.bytes })),
      total_rotina: backups.length,
      pre_migracao: listarBackupsPreMigracao(ctx.dirBackups).map((b) => b.nome),
      ultimo_automatico: ctx.ultimoBackupAutomatico,
    },
    configuracoes: config,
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
rota('GET', '/api/retencao/exportar', ({ db }) => montarExportacao(db), { status: 200 });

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

// Converte um lançamento à vista já registrado em parcelamento (regra 6.5).
// Fica aqui, e não em /api/parcelamentos, porque o recurso de entrada é o
// lançamento: é ele que deixa de existir.
rota('POST', '/api/transacoes/:id/parcelar', ({ db, params, corpo }) => parcelamentos.parcelar(db, idDe(params), {
  numero_parcelas: Number(corpo?.numero_parcelas),
}));

// ---------------------------------------------------------------------------
// Importação (Fase 2)
// ---------------------------------------------------------------------------

rota('GET', '/api/importar/arquivos', ({ ctx }) => ({
  // `null` no modo hospedado: a LISTA de arquivos continua saindo — ela é o que
  // a tela precisa —, e só o caminho do servidor some.
  diretorio: caminhoVisivel(ctx.modo, ctx.dirImportar),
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
 * A URL de retorno é derivada do próprio subdomínio, e não configurada: uma
 * variável a mais seria mais uma coisa a divergir do `Host` real.
 */
rota('POST', '/api/cobranca/portal', async ({ ctx }) => {
  if (!ctx.registro || !ctx.assinante) {
    // App local, ou hospedado de um dono só: não há assinatura a administrar.
    const e = new Error('este servidor não tem cobrança por assinatura');
    e.status = 404;
    throw e;
  }

  const customerId = ctx.assinante.stripe_customer_id;
  if (!customerId) {
    /**
     * Assinante criado no registro e ainda sem `customer` do Stripe. Acontece
     * na janela entre `checkout.session.completed` e o primeiro evento de
     * assinatura, e é 409 e não 500: não é defeito, é cedo demais.
     */
    const e = new Error('ainda não há cliente do Stripe associado a esta conta; tente em alguns instantes');
    e.status = 409;
    throw e;
  }

  const sessao = await stripe.criarSessaoDePortal({
    chave: ctx.stripe?.chaveSecreta ?? '',
    customerId,
    retornoUrl: `https://${ctx.tenant}.${ctx.resolvedor.dominio}/`,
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
rota('DELETE', '/api/assinante', ({ ctx, corpo }) => {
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
  ctx.resolvedor.fecharTenant(ctx.tenant);

  const r = excluirAssinante(ctx.resolvedor.dirDados, ctx.tenant, { forcar: true });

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
  stripe.verificarAssinatura(corpo, req.headers['stripe-signature'], segredo);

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

  const r = cobranca.aplicarEvento(ctx.registro, evento);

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

// Diz ao cliente o que ele deve mostrar: tela de criar conta, tela de login,
// ou nada (app local sem conta). É pública de propósito — não revela e-mail,
// nome, nem quantas contas existem além de "zero ou não".
rota('GET', '/api/auth/estado', ({ db }) => ({
  precisa_criar_conta: auth.quantosUsuarios(db) === 0,
  exige_login: auth.quantosUsuarios(db) > 0,
}), { status: 200 });

rota('POST', '/api/auth/registrar', ({ ctx, db, corpo, req }) => {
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

  const u = auth.registrar_(db, { email: corpo?.email, senha: corpo?.senha, nome: corpo?.nome ?? '' });
  const completo = auth.porEmail(db, u.email);
  const s = auth.abrirSessao(db, completo, deOnde(req, ctx));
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
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro }),
  };
});

rota('POST', '/api/auth/login', ({ ctx, db, corpo, req }) => {
  const u = auth.autenticar(db, { email: corpo?.email, senha: corpo?.senha });
  const s = auth.abrirSessao(db, u, deOnde(req, ctx));
  log.info('auth', `login: usuario #${s.usuario.usuario_id}${ctx.tenant ? ` (assinante ${ctx.tenant})` : ''}`);
  return {
    usuario: s.usuario, access: s.access.token, expira_em: s.access.expira_em,
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro }),
    __status: 200,
  };
}, { status: 200 });

rota('POST', '/api/auth/refresh', ({ ctx, db, req }) => {
  const token = lerCookie(req, 'yf_refresh');
  if (!token) {
    const e = new Error('sem sessão para renovar');
    e.status = 401;
    throw e;
  }
  const s = auth.renovar(db, token, deOnde(req, ctx));
  return {
    usuario: s.usuario, access: s.access.token, expira_em: s.access.expira_em,
    __cookie: cookieDeRefresh(s.refresh.token, { segundos: segundosDoRefresh, seguro: ctx.cookieSeguro }),
    __status: 200,
  };
}, { status: 200 });

rota('POST', '/api/auth/logout', ({ ctx, db, req }) => {
  const token = lerCookie(req, 'yf_refresh');
  const r = token ? auth.encerrarSessao(db, token) : { encerradas: 0 };
  // Apaga o cookie mesmo quando não havia sessão: sair tem de sair.
  return { ...r, __cookie: cookieApagado({ seguro: ctx.cookieSeguro }), __status: 200 };
}, { status: 200 });

rota('GET', '/api/auth/eu', ({ db, usuario }) => {
  if (!usuario) return { usuario: null, modo: 'local' };
  return { usuario: auth.publico(auth.porId(db, usuario.sub)), modo: 'sessao' };
}, { status: 200 });

rota('GET', '/api/auth/sessoes', ({ db, usuario }) => {
  if (!usuario) return { sessoes: [] };
  return { sessoes: auth.listarSessoes(db, usuario.sub) };
}, { status: 200 });

rota('POST', '/api/auth/senha', ({ ctx, db, corpo, usuario }) => {
  if (!usuario) {
    const e = new Error('faça login para trocar a senha');
    e.status = 401;
    throw e;
  }
  const r = auth.trocarSenha(db, usuario.sub, { atual: corpo?.atual, nova: corpo?.nova });
  // A troca derrubou todas as sessões, inclusive a atual — o cookie tem de ir
  // junto, senão o cliente tentaria renovar com um refresh já revogado e
  // levaria um 401 sem entender por quê.
  return { ...r, __cookie: cookieApagado({ seguro: ctx.cookieSeguro }), __status: 200 };
}, { status: 200 });

rota('POST', '/api/auth/revogar', ({ ctx, db, usuario }) => {
  if (!usuario) {
    const e = new Error('faça login primeiro');
    e.status = 401;
    throw e;
  }
  return { revogadas: auth.revogarTudo(db, usuario.sub, 'revogadas pelo usuário'), __cookie: cookieApagado({ seguro: ctx.cookieSeguro }), __status: 200 };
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
rota('GET', '/api/assistente', ({ db, ctx }) => ({
  ...assistente.estado(db, { dirAnexos: caminhoVisivel(ctx.modo, ctx.dirAnexos) }),
  // O laço vive no processo, não no banco: o estado real é o do `ctx`.
  laco: { rodando: Boolean(ctx.laco?.rodando), motivo: ctx.laco?.motivo ?? null },
}), { status: 200 });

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

rota('GET', '/api/entrada/aprendido', ({ db }) => ({ termos: listarAprendido(db) }), { status: 200 });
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
