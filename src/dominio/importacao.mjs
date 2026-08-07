/**
 * importacao.mjs — pré-visualização, confirmação e reversão de lote.
 *
 * Secao 7.3, e é o coração da Fase 2:
 *   - NADA entra no banco sem eu confirmar na tela;
 *   - a importação de um lote é ATÔMICA: ou entra tudo o que eu marquei, ou nada;
 *   - todo lote é reversível com um clique.
 *
 * Acesso a arquivo: apenas `importar/`, por listagem controlada de nomes e
 * com verificação de prefixo do caminho resolvido (secao 3.2). Não existe
 * endpoint que aceite caminho arbitrário.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { transacao } from '../core/db.mjs';
import { hashDedupe, semelhanca, normalizarDescricao } from '../importadores/dedupe.mjs';
import { lerOfx } from '../importadores/ofx.mjs';
import { lerCsv, proporMapeamento, aplicar, assinatura as assinaturaCsv } from '../importadores/csv.mjs';
import { lerPdfFatura } from '../importadores/pdf-fatura.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { diffDias } from '../core/datas.mjs';

const EXTENSOES = new Set(['.ofx', '.qfx', '.csv', '.txt', '.pdf']);
const LIMITE_BYTES = 64 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Acesso controlado a `importar/`
// ---------------------------------------------------------------------------

export function listarArquivos(dirImportar) {
  if (!fs.existsSync(dirImportar)) return [];
  return fs
    .readdirSync(dirImportar, { withFileTypes: true })
    .filter((d) => d.isFile() && EXTENSOES.has(path.extname(d.name).toLowerCase()))
    .map((d) => {
      const st = fs.statSync(path.join(dirImportar, d.name));
      return {
        nome: d.name,
        extensao: path.extname(d.name).toLowerCase(),
        bytes: st.size,
        modificado_em: new Date(st.mtimeMs).toISOString(),
        formato_provavel: formatoProvavel(d.name),
      };
    })
    .sort((a, b) => (a.modificado_em < b.modificado_em ? 1 : -1));
}

function formatoProvavel(nome) {
  const ext = path.extname(nome).toLowerCase();
  if (ext === '.ofx' || ext === '.qfx') return 'ofx';
  if (ext === '.pdf') return 'pdf_fatura';
  if (/fatura|cartao|cartão|credit/i.test(nome)) return 'csv_fatura';
  return 'csv_conta';
}

/**
 * Resolve o caminho de um arquivo dentro de `importar/`.
 *
 * A verificação de prefixo é feita sobre o caminho RESOLVIDO, e o separador
 * é acrescentado de propósito: sem ele, `importar-secreto/` passaria pelo
 * teste de prefixo de `importar`.
 */
export function caminhoSeguro(dirImportar, nome) {
  if (typeof nome !== 'string' || !nome) throw new ErroDeDominio('nome de arquivo ausente', { campo: 'arquivo' });
  if (nome.includes('\0')) throw new ErroDeDominio('nome de arquivo inválido', { campo: 'arquivo' });
  if (path.basename(nome) !== nome) throw new ErroDeDominio('só é possível ler arquivos direto na pasta importar/', { campo: 'arquivo' });

  const base = path.resolve(dirImportar);
  const alvo = path.resolve(base, nome);
  if (alvo !== base && !alvo.startsWith(base + path.sep)) {
    throw new ErroDeDominio('caminho fora da pasta importar/', { status: 403, campo: 'arquivo' });
  }
  if (!fs.existsSync(alvo) || !fs.statSync(alvo).isFile()) {
    throw new ErroDeDominio(`arquivo "${nome}" não encontrado em importar/`, { status: 404, campo: 'arquivo' });
  }
  if (fs.statSync(alvo).size > LIMITE_BYTES) throw new ErroDeDominio('arquivo grande demais', { status: 413 });
  return alvo;
}

// ---------------------------------------------------------------------------
// Leitura e proposta de mapeamento
// ---------------------------------------------------------------------------

/** Inspeciona um CSV e propõe o mapeamento, sem tocar no banco. */
export function inspecionar(dirImportar, nome, { delimitador = null, temCabecalho = null } = {}) {
  const caminho = caminhoSeguro(dirImportar, nome);
  const buffer = fs.readFileSync(caminho);
  const lido = lerCsv(buffer, { delimitador });
  const proposta = proporMapeamento(lido.linhas, { temCabecalho });
  return { arquivo: nome, ...lido, linhas: undefined, totalLinhas: lido.linhas.length, ...proposta };
}

// ---------------------------------------------------------------------------
// Pré-visualização
// ---------------------------------------------------------------------------

/**
 * Classifica cada lançamento em `nova`, `duplicada` ou `suspeita`.
 *
 *  - duplicada: hash idêntico já existe na conta. Bloqueada (o banco também
 *    recusaria, mas aqui o motivo fica legível).
 *  - suspeita: não é idêntica, mas tem mesmo valor, data a até 3 dias e
 *    descrição parecida. Vai para a coluna "você decide".
 */
/**
 * Classifica lançamentos LIDOS contra o que já existe na conta: `nova`,
 * `duplicada` ou `suspeita`.
 *
 * Vive separada porque tem DOIS consumidores reais: a importação por arquivo
 * (OFX, CSV, PDF) e a sincronização com a Pluggy. A restrição 2.9 do briefing
 * é explícita — o que vem da Pluggy passa pela MESMA pré-visualização e pelo
 * MESMO dedupe dos importadores de arquivo, e o jeito de garantir isso é ser
 * literalmente o mesmo código.
 *
 * `lidos` é a forma normalizada que todo importador produz:
 * `{ data, valor_centavos, descricao_original, fitid?, metodo?, ... }`.
 */
export function classificar(db, conta, lidos, origem) {
  // Índice do que já existe na conta, para comparar sem N consultas.
  const existentes = db
    .prepare('SELECT transacao_id, data, valor_centavos, descricao_original, hash_dedupe, fitid FROM transacoes WHERE conta_id = ?')
    .all(conta.conta_id);
  const porHash = new Map(existentes.map((t) => [t.hash_dedupe, t]));
  const porValor = new Map();
  for (const t of existentes) {
    const chave = String(t.valor_centavos);
    if (!porValor.has(chave)) porValor.set(chave, []);
    porValor.get(chave).push(t);
  }

  const vistosNoLote = new Map();

  return lidos.map((l, i) => {
    const hash = hashDedupe({
      contaId: conta.conta_id,
      data: l.data,
      valorCentavos: l.valor_centavos,
      descricaoOriginal: l.descricao_original,
      fitid: l.fitid ?? null,
    });

    let situacao = 'nova';
    let motivo = '';
    let conflito = null;

    if (porHash.has(hash)) {
      situacao = 'duplicada';
      const t = porHash.get(hash);
      motivo = l.fitid ? `FITID ${l.fitid} já importado` : 'mesma conta, data, valor e descrição já existem';
      conflito = { transacao_id: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos, descricao: t.descricao_original };
    } else if (vistosNoLote.has(hash)) {
      situacao = 'duplicada';
      motivo = `linha repetida dentro do próprio lote (igual à linha ${vistosNoLote.get(hash) + 1})`;
    } else {
      const candidatos = porValor.get(String(l.valor_centavos)) ?? [];
      for (const t of candidatos) {
        const dias = Math.abs(diffDias(t.data, l.data));
        if (dias > 3) continue;
        const sem = semelhanca(t.descricao_original, l.descricao_original);
        if (sem >= 0.55) {
          situacao = 'suspeita';
          motivo = `parecido com um lançamento de ${t.data} (${Math.round(sem * 100)}% de semelhança, ${dias} dia(s) de diferença)`;
          conflito = { transacao_id: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos, descricao: t.descricao_original };
          break;
        }
      }
    }

    vistosNoLote.set(hash, i);

    return {
      indice: i,
      situacao,
      motivo,
      conflito,
      hash_dedupe: hash,
      data: l.data,
      data_caixa: l.data_caixa ?? null,
      valor_centavos: l.valor_centavos,
      descricao_original: l.descricao_original,
      descricao_normalizada: normalizarDescricao(l.descricao_original),
      contraparte: l.contraparte ?? '',
      metodo: l.metodo ?? null,
      fitid: l.fitid ?? null,
      parcela_numero: l.parcela_numero ?? null,
      parcela_total: l.parcela_total ?? null,
      origem,
    };
  });
}

export function previsualizar(db, {
  dirImportar, arquivo, contaId, formato, mapeamento = null, temCabecalho = true,
  delimitador = null, formatoData = 'auto', inverterSinal = false, mesReferencia = null,
}) {
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaId));
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });

  const caminho = caminhoSeguro(dirImportar, arquivo);
  const buffer = fs.readFileSync(caminho);
  const hashArquivo = crypto.createHash('sha256').update(buffer).digest('hex');

  let lidos;
  let meta = {};

  if (formato === 'ofx') {
    const r = lerOfx(buffer);
    lidos = r.lancamentos;
    meta = { dialeto: r.dialeto, encoding: r.encoding, conta_do_arquivo: r.conta, saldo: r.saldo, avisos: r.avisos, periodo: r.periodo };
  } else if (formato === 'csv_conta' || formato === 'csv_fatura') {
    const lido = lerCsv(buffer, { delimitador });
    const mapa = mapeamento ?? proporMapeamento(lido.linhas, { temCabecalho }).mapeamento;
    const r = aplicar(lido.linhas, { mapeamento: mapa, temCabecalho, formatoData, inverterSinal });
    lidos = r.lancamentos;
    meta = { encoding: lido.encoding, delimitador: lido.delimitador, rejeitadas: r.rejeitadas, periodo: r.periodo, assinatura: lido.assinatura, mapeamento: mapa };
  } else if (formato === 'pdf_fatura') {
    const r = lerPdfFatura(buffer, { mesReferencia });
    lidos = r.lancamentos;
    meta = { periodo: r.periodo, avisos: r.avisos, mesReferencia: r.mesReferencia, confianca: r.confianca };
  } else {
    throw new ErroDeDominio(`formato "${formato}" não suportado`, { campo: 'formato' });
  }

  const origem = formato === 'ofx' ? 'ofx' : formato;
  const itens = classificar(db, conta, lidos, origem);
  const resumo = {
    novas: itens.filter((i) => i.situacao === 'nova').length,
    duplicadas: itens.filter((i) => i.situacao === 'duplicada').length,
    suspeitas: itens.filter((i) => i.situacao === 'suspeita').length,
    total: itens.length,
  };

  const datas = itens.map((i) => i.data).sort();

  return {
    arquivo,
    formato,
    conta: { conta_id: conta.conta_id, nome: conta.nome, tipo: conta.tipo },
    hash_arquivo: hashArquivo,
    bytes: buffer.length,
    resumo,
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    itens,
    meta,
    // Se este arquivo exato já foi importado antes, é sinal e não erro.
    ja_importado: db.prepare('SELECT lote_id, importado_em, qtd_novas FROM lotes_importacao WHERE hash_arquivo = ? AND desfeito_em IS NULL').all(hashArquivo),
  };
}

// ---------------------------------------------------------------------------
// Confirmação — atômica
// ---------------------------------------------------------------------------

/**
 * Grava o lote. `hashes` é a lista de `hash_dedupe` que EU marquei na tela.
 * Nada que não esteja nessa lista entra.
 */
export function confirmar(db, {
  arquivo, formato, contaId, bytes = 0, hashArquivo = '', itens, hashesAceitos,
  categoriaPadraoId = null, observacao = '',
}) {
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaId));
  if (!conta) throw new ErroDeDominio('conta de destino não encontrada', { campo: 'conta_id' });

  const aceitos = new Set(hashesAceitos ?? []);
  const paraGravar = itens.filter((i) => aceitos.has(i.hash_dedupe));
  if (paraGravar.length === 0) throw new ErroDeDominio('nenhum lançamento selecionado para importar');

  const catPadrao = categoriaPadraoId ?? idDeSistema(db, 'categoria_nao_categorizado_id');
  const agora = new Date().toISOString();

  // Uma transação para o lote inteiro. Falhou no meio, não sobra nada.
  return transacao(db, () => {
    const datas = paraGravar.map((i) => i.data).sort();
    const r = db
      .prepare(
        `INSERT INTO lotes_importacao (conta_id, arquivo, formato, bytes, hash_arquivo, importado_em,
                                       qtd_novas, qtd_duplicadas, qtd_suspeitas, periodo_inicio, periodo_fim, observacao)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        conta.conta_id, arquivo, formato === 'ofx' ? 'ofx' : formato, bytes, hashArquivo, agora,
        paraGravar.length,
        itens.filter((i) => i.situacao === 'duplicada').length,
        itens.filter((i) => i.situacao === 'suspeita').length,
        datas[0] ?? null, datas.at(-1) ?? null, observacao,
      );
    const loteId = Number(r.lastInsertRowid);

    const inserir = db.prepare(
      `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                               categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                               fitid, conciliado, observacao, lote_importacao_id, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)`,
    );

    let gravadas = 0;
    for (const i of paraGravar) {
      try {
        inserir.run(
          conta.conta_id, i.data, i.data_caixa ?? null, i.descricao_original, i.descricao_original,
          i.valor_centavos, catPadrao, i.contraparte ?? '', i.metodo ?? null, i.origem,
          i.hash_dedupe, i.fitid ?? null, loteId, agora, agora,
        );
        gravadas += 1;
      } catch (e) {
        if (/UNIQUE/i.test(e.message)) {
          // Corrida com outra importação, ou marcação de suspeita que era
          // duplicata mesmo. Abortar o lote inteiro é o comportamento certo:
          // meia importação é pior que nenhuma.
          throw new ErroDeDominio(
            `o lançamento de ${i.data} (${i.descricao_original}) já existe nesta conta. Nada foi importado.`,
            { status: 409 },
          );
        }
        throw e;
      }
    }

    db.prepare('UPDATE lotes_importacao SET qtd_novas = ? WHERE lote_id = ?').run(gravadas, loteId);

    registrar(db, {
      entidade: 'lote_importacao',
      entidadeId: loteId,
      acao: 'importar',
      depois: { arquivo, formato, conta: conta.nome, gravadas, periodo: { inicio: datas[0], fim: datas.at(-1) } },
      contexto: `importação de ${arquivo}`,
    });

    return { lote_id: loteId, gravadas, arquivo, conta: conta.nome };
  });
}

// ---------------------------------------------------------------------------
// Reversão
// ---------------------------------------------------------------------------

export function listarLotes(db, { limite = 50 } = {}) {
  return db
    .prepare(
      `SELECT l.*, c.nome AS conta_nome,
              (SELECT count(*) FROM transacoes t WHERE t.lote_importacao_id = l.lote_id) AS transacoes_atuais
         FROM lotes_importacao l
         JOIN contas c ON c.conta_id = l.conta_id
        ORDER BY l.lote_id DESC LIMIT ?`,
    )
    .all(limite);
}

/**
 * Desfaz um lote inteiro (secao 7.3: "reversível com um clique").
 *
 * Lançamentos EDITADOS por mim depois da importação são preservados de
 * propósito: apagá-los descartaria trabalho manual que a importação não fez.
 * A resposta diz quantos foram mantidos e por quê.
 */
/** A staging nasce na migration 009. Banco anterior a ela é caso normal. */
function temStagingPluggy(db) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pluggy_staging'").get();
}

export function desfazer(db, loteId) {
  const lote = db.prepare('SELECT * FROM lotes_importacao WHERE lote_id = ?').get(Number(loteId));
  if (!lote) throw new ErroDeDominio('lote não encontrado', { status: 404 });
  if (lote.desfeito_em) throw new ErroDeDominio('este lote já foi desfeito', { status: 409 });

  return transacao(db, () => {
    const transacoes = db
      .prepare('SELECT * FROM transacoes WHERE lote_importacao_id = ?')
      .all(lote.lote_id);

    const preservadas = [];
    const removidas = [];

    for (const t of transacoes) {
      const foiEditada = t.categoria_manual === 1
        || t.conciliado === 1
        || t.descricao !== t.descricao_original
        || t.observacao !== ''
        || t.transferencia_par_id !== null;

      if (foiEditada) {
        preservadas.push({ transacao_id: t.transacao_id, descricao: t.descricao });
        db.prepare('UPDATE transacoes SET lote_importacao_id = NULL, atualizado_em = ? WHERE transacao_id = ?')
          .run(new Date().toISOString(), t.transacao_id);
        continue;
      }
      // A staging da Pluggy aponta para a transação, e o vínculo é RESTRICT:
      // sem soltar aqui, desfazer um lote vindo da Pluggy falhava inteiro com
      // `FOREIGN KEY constraint failed`. Voltar a linha para `pendente` é
      // também o que faz sentido — desfeita a importação, ela pode ser
      // importada de novo (ADR-0025).
      if (temStagingPluggy(db)) {
        db.prepare("UPDATE pluggy_staging SET situacao = 'pendente', transacao_id = NULL, atualizado_em = ? WHERE transacao_id = ?")
          .run(new Date().toISOString(), t.transacao_id);
      }
      db.prepare('DELETE FROM transacao_tags WHERE transacao_id = ?').run(t.transacao_id);
      db.prepare('DELETE FROM transacoes WHERE transacao_id = ?').run(t.transacao_id);
      removidas.push(t.transacao_id);
    }

    db.prepare('UPDATE lotes_importacao SET desfeito_em = ? WHERE lote_id = ?').run(new Date().toISOString(), lote.lote_id);

    registrar(db, {
      entidade: 'lote_importacao',
      entidadeId: lote.lote_id,
      acao: 'desfazer',
      antes: { arquivo: lote.arquivo, qtd_novas: lote.qtd_novas },
      depois: { removidas: removidas.length, preservadas: preservadas.length },
      contexto: `desfazer importação de ${lote.arquivo}`,
    });

    return {
      lote_id: lote.lote_id,
      removidas: removidas.length,
      preservadas,
      aviso: preservadas.length
        ? `${preservadas.length} lançamento(s) foram mantidos porque você os editou depois de importar. Eles perderam o vínculo com o lote.`
        : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Perfis de mapeamento
// ---------------------------------------------------------------------------

export function listarPerfis(db) {
  return db.prepare('SELECT * FROM perfis_importacao ORDER BY nome').all()
    .map((p) => ({ ...p, mapeamento: JSON.parse(p.mapeamento) }));
}

export function salvarPerfil(db, { nome, formato, delimitador, mapeamento, temCabecalho, formatoData, encoding, assinatura }) {
  const n = String(nome ?? '').trim();
  if (!n) throw new ErroDeDominio('nome do perfil é obrigatório', { campo: 'nome' });

  const existente = db.prepare('SELECT perfil_id FROM perfis_importacao WHERE nome = ?').get(n);
  const args = [formato, delimitador ?? ',', JSON.stringify(mapeamento ?? {}), temCabecalho ? 1 : 0,
    formatoData ?? 'auto', encoding ?? 'auto', assinatura ?? ''];

  if (existente) {
    db.prepare(
      `UPDATE perfis_importacao SET formato = ?, delimitador = ?, mapeamento = ?, tem_cabecalho = ?,
                                    formato_data = ?, encoding = ?, assinatura = ?, usado_em = ?
        WHERE perfil_id = ?`,
    ).run(...args, new Date().toISOString(), existente.perfil_id);
    return { perfil_id: existente.perfil_id, atualizado: true };
  }

  const r = db.prepare(
    `INSERT INTO perfis_importacao (nome, formato, delimitador, mapeamento, tem_cabecalho, formato_data, encoding, assinatura, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(n, ...args, new Date().toISOString());
  return { perfil_id: Number(r.lastInsertRowid), atualizado: false };
}

export function perfilPorAssinatura(db, assinatura) {
  if (!assinatura) return null;
  const p = db.prepare('SELECT * FROM perfis_importacao WHERE assinatura = ? ORDER BY usado_em DESC LIMIT 1').get(assinatura);
  return p ? { ...p, mapeamento: JSON.parse(p.mapeamento) } : null;
}

export { assinaturaCsv };
