/**
 * pluggy.mjs — sincronização Open Finance para a STAGING, e daí para o mesmo
 * fluxo de importação dos arquivos.
 *
 * O caminho é este, e não tem atalho:
 *
 *   Pluggy → `pluggy_staging` → pré-visualização + dedupe → EU confirmo →
 *   `transacoes`
 *
 * Nada escreve direto em `transacoes`. É a restrição 2.9 do briefing, e é
 * também o que torna a integração reversível: desfazer o lote remove os
 * lançamentos e a staging continua lá, para eu ver o que a Pluggy mandou.
 *
 * A integração é OPT-IN e nasce desligada. Toda função aqui começa exigindo
 * `pluggy_ativo = '1'` em `configuracoes` — ligar só pelo `.env` não basta,
 * de propósito.
 */
import { transacao } from '../core/db.mjs';
import { hojeISO, somarDias, ehDataISO } from '../core/datas.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio } from './contas.mjs';
import { classificar, confirmar as confirmarImportacao } from './importacao.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import {
  autenticar, listarContas, listarTransacoes, listarFaturas,
  credenciais, estadoDasCredenciais, carregarEnv, gravarCredenciais, ErroPluggy,
} from '../integracoes/pluggy-api.mjs';

export const AVISO_PRIVACIDADE =
  'Ao usar a Pluggy, seus dados financeiros transitam e ficam armazenados na infraestrutura da Pluggy. '
  + 'Isso contraria o requisito de "tudo local" deste app, e é exatamente por isso que a integração é '
  + 'opt-in e vem desligada.';

export const LIMITACOES = [
  'A Pluggy busca cerca de 12 meses de transações de cartão na conexão inicial e, depois disso, atualiza '
  + 'apenas os ÚLTIMOS 7 DIAS. Histórico mais antigo continua vindo por OFX, CSV ou PDF.',
  'Uma transação PENDING pode virar POSTED e mudar de valor — inclusive fora da janela de 7 dias. A staging '
  + 'guarda o valor anterior e a tela mostra o que mudou, em vez de sobrescrever em silêncio.',
  'NÃO está confirmado se a Pluggy devolve as parcelas FUTURAS de uma compra parcelada no Nubank. Por isso a '
  + 'projeção de fatura deste app NÃO usa /bills: ela sai de parcelamentos cadastrados e assinaturas.',
];

function config(db, chave) {
  return db.prepare('SELECT valor FROM configuracoes WHERE chave = ?').get(chave)?.valor ?? '';
}

export function ativa(db) {
  return config(db, 'pluggy_ativo') === '1';
}

/**
 * Porta de entrada de tudo. Duas travas independentes: o interruptor em
 * `configuracoes` e as credenciais no `.env`. Faltando qualquer uma, nada é
 * chamado — e a mensagem diz qual falta.
 */
function exigirAtiva(db, { env = process.env } = {}) {
  if (!ativa(db)) {
    throw new ErroDeDominio(
      'a integração com a Pluggy está DESLIGADA. Ligue em Ajustes, ciente de que os dados passam a transitar por um serviço externo.',
      { status: 409 },
    );
  }
  carregarEnv();
  const estado = estadoDasCredenciais({ env });
  if (!estado.completo) {
    const faltando = [
      !estado.client_id_presente && 'PLUGGY_CLIENT_ID',
      !estado.client_secret_presente && 'PLUGGY_CLIENT_SECRET',
      !estado.item_id_presente && 'PLUGGY_ITEM_ID',
    ].filter(Boolean);
    throw new ErroDeDominio(
      `faltam credenciais no arquivo .env: ${faltando.join(', ')}. Copie de .env.example e preencha.`,
      { status: 400 },
    );
  }
}

/**
 * Estado da integração para a tela. **Nunca** inclui valor de credencial —
 * só booleanos de presença (restrição 2.3).
 */
export function estado(db, { env = process.env } = {}) {
  carregarEnv();
  return {
    ativa: ativa(db),
    credenciais: estadoDasCredenciais({ env }),
    ultima_sincronizacao: config(db, 'pluggy_ultima_sincronizacao') || null,
    dias_janela: Number(config(db, 'pluggy_dias_janela') || 30),
    contas: db.prepare(
      `SELECT p.*, c.nome AS conta_nome FROM pluggy_contas p
         LEFT JOIN contas c ON c.conta_id = p.conta_id
        ORDER BY p.nome_remoto`,
    ).all(),
    pendentes: db.prepare("SELECT count(*) AS n FROM pluggy_staging WHERE situacao = 'pendente'").get().n,
    sincronizacoes: db.prepare('SELECT * FROM pluggy_sincronizacoes ORDER BY sincronizacao_id DESC LIMIT 10').all(),
    aviso: AVISO_PRIVACIDADE,
    limitacoes: LIMITACOES,
  };
}

/** Liga ou desliga. Desligar não apaga nada — a staging fica. */
export function definirAtiva(db, ligada) {
  const valor = ligada ? '1' : '0';
  db.prepare("UPDATE configuracoes SET valor = ?, atualizado_em = ? WHERE chave = 'pluggy_ativo'")
    .run(valor, new Date().toISOString());
  registrar(db, {
    entidade: 'configuracao',
    acao: 'atualizar',
    depois: { pluggy_ativo: valor },
    contexto: ligada ? `LIGADA. ${AVISO_PRIVACIDADE}` : 'desligada',
  });
  return { ativa: !!ligada, aviso: AVISO_PRIVACIDADE };
}

/**
 * Salva as credenciais no `.env` e, opcionalmente, TESTA a conexão.
 *
 * O teste é o que faz a diferença entre "salvei, boa sorte" e "está
 * funcionando": ele autentica de verdade contra a Pluggy e devolve quantas
 * contas encontrou. Se a credencial estiver errada, o erro aparece na hora,
 * na tela, e não numa sincronização qualquer três dias depois.
 *
 * NADA do que entra aqui volta na resposta — nem eco, nem prefixo, nem
 * tamanho. Ver ADR-0032.
 */
export async function salvarCredenciais(db, entrada, { env = process.env, buscar = fetch, testar = true } = {}) {
  const valores = {};
  for (const [chave, campo] of [
    ['PLUGGY_CLIENT_ID', 'client_id'],
    ['PLUGGY_CLIENT_SECRET', 'client_secret'],
    ['PLUGGY_ITEM_ID', 'item_id'],
  ]) {
    const v = entrada[campo];
    if (v === undefined || v === null) continue;
    const limpo = String(v).trim();
    if (limpo === '') continue;
    if (/[\r\n]/.test(limpo)) {
      throw new ErroDeDominio(`${chave} não pode conter quebra de linha`, { campo });
    }
    valores[chave] = limpo;
  }

  if (Object.keys(valores).length === 0) {
    throw new ErroDeDominio('nenhuma credencial informada', { campo: 'client_id' });
  }

  gravarCredenciais(valores);
  registrar(db, {
    entidade: 'pluggy',
    acao: 'atualizar',
    depois: { chaves_gravadas: Object.keys(valores) },
    contexto: 'credenciais gravadas no .env (o VALOR não é registrado em lugar nenhum)',
  });

  const estadoAgora = estadoDasCredenciais({ env });
  if (!testar || !estadoAgora.completo) {
    return { salvo: true, credenciais: estadoAgora, testada: false };
  }

  const apiKey = await autenticar({ env, buscar });
  const contas = await listarContas(apiKey, credenciais({ env }).itemId, { buscar });
  return {
    salvo: true,
    credenciais: estadoAgora,
    testada: true,
    contas_encontradas: contas.length,
    contas: contas.map((c) => ({ id: String(c.id), nome: String(c.name ?? ''), tipo: String(c.type ?? '') })),
  };
}

/** Associa uma conta remota a uma conta local. Sem isso, nada é importado. */
export function mapearConta(db, accountId, contaId) {
  const remota = db.prepare('SELECT * FROM pluggy_contas WHERE account_id = ?').get(String(accountId));
  if (!remota) throw new ErroDeDominio('conta da Pluggy não encontrada; sincronize primeiro', { status: 404 });

  if (contaId !== null && contaId !== undefined && contaId !== '') {
    if (!db.prepare('SELECT 1 FROM contas WHERE conta_id = ?').get(Number(contaId))) {
      throw new ErroDeDominio('conta local não encontrada', { campo: 'conta_id' });
    }
  }
  const destino = contaId ? Number(contaId) : null;

  return transacao(db, () => {
    db.prepare('UPDATE pluggy_contas SET conta_id = ? WHERE account_id = ?').run(destino, String(accountId));
    // A staging pendente daquela conta acompanha o mapeamento novo.
    db.prepare("UPDATE pluggy_staging SET conta_id = ?, atualizado_em = ? WHERE account_id = ? AND situacao = 'pendente'")
      .run(destino, new Date().toISOString(), String(accountId));
    registrar(db, { entidade: 'pluggy', acao: 'atualizar', depois: { account_id: accountId, conta_id: destino } });
    return db.prepare('SELECT * FROM pluggy_contas WHERE account_id = ?').get(String(accountId));
  });
}

/** Valor da Pluggy → centavos, com sinal do app (saída negativa). */
export function paraCentavosPluggy(valor) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ErroPluggy(`valor inesperado vindo da Pluggy: ${JSON.stringify(valor)}`);
  }
  // A Pluggy manda reais com decimais. Arredondar é obrigatório: 39.90 * 100
  // é 3989.9999... em ponto flutuante, e truncar daria 3989.
  const centavos = Math.round(valor * 100);
  if (!Number.isSafeInteger(centavos)) throw new ErroPluggy(`valor fora de faixa: ${valor}`);
  return centavos;
}

function dataDaTransacao(t) {
  const bruto = t.date ?? t.postDate ?? '';
  const iso = String(bruto).slice(0, 10);
  if (!ehDataISO(iso)) throw new ErroPluggy(`data inesperada vinda da Pluggy: ${JSON.stringify(bruto)}`);
  return iso;
}

/**
 * Sincroniza: busca na Pluggy e grava na STAGING. Não toca em `transacoes`.
 *
 * Reencontrar uma transação já vista **atualiza** a linha e guarda o que ela
 * era antes (`status_anterior`, `valor_anterior_centavos`). É assim que a
 * transição PENDING → POSTED fica visível em vez de sobrescrever em silêncio.
 */
export async function sincronizar(db, { env = process.env, buscar = fetch, hoje = hojeISO(), dias = null } = {}) {
  exigirAtiva(db, { env });

  const janelaDias = dias ?? Number(config(db, 'pluggy_dias_janela') || 30);
  const de = somarDias(hoje, -Math.abs(janelaDias));
  const agora = new Date().toISOString();

  const r = db.prepare(
    'INSERT INTO pluggy_sincronizacoes (iniciada_em, janela_inicio, janela_fim) VALUES (?, ?, ?)',
  ).run(agora, de, hoje);
  const sincronizacaoId = Number(r.lastInsertRowid);

  try {
    const apiKey = await autenticar({ env, buscar });
    const { itemId } = credenciais({ env });
    const contasRemotas = await listarContas(apiKey, itemId, { buscar });

    for (const c of contasRemotas) {
      db.prepare(
        `INSERT INTO pluggy_contas (account_id, nome_remoto, tipo_remoto, numero_mascarado, saldo_remoto_centavos, visto_em)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET
           nome_remoto = excluded.nome_remoto,
           tipo_remoto = excluded.tipo_remoto,
           numero_mascarado = excluded.numero_mascarado,
           saldo_remoto_centavos = excluded.saldo_remoto_centavos,
           visto_em = excluded.visto_em`,
      ).run(
        String(c.id), String(c.name ?? ''), String(c.type ?? ''), String(c.number ?? ''),
        typeof c.balance === 'number' ? paraCentavosPluggy(c.balance) : null, agora,
      );
    }

    let recebidos = 0;
    let novos = 0;
    let alterados = 0;

    for (const c of contasRemotas) {
      const mapeada = db.prepare('SELECT conta_id FROM pluggy_contas WHERE account_id = ?').get(String(c.id))?.conta_id ?? null;
      const transacoesRemotas = await listarTransacoes(apiKey, String(c.id), { de, ate: hoje, buscar });

      for (const t of transacoesRemotas) {
        recebidos += 1;
        const data = dataDaTransacao(t);
        const valor = paraCentavosPluggy(t.amount);
        const descricao = String(t.description ?? t.descriptionRaw ?? '(sem descrição)').trim();
        const status = String(t.status ?? 'POSTED').toUpperCase() === 'PENDING' ? 'PENDING' : 'POSTED';

        const existente = db.prepare('SELECT * FROM pluggy_staging WHERE pluggy_id = ?').get(String(t.id));

        // O hash é o MESMO dos importadores de arquivo: mesma conta, data,
        // valor e descrição. É o que faz a Pluggy e o OFX se deduplicarem
        // entre si, e não só cada um consigo mesmo.
        const hash = hashDedupe({
          contaId: mapeada ?? 0,
          data,
          valorCentavos: valor,
          descricaoOriginal: descricao,
          fitid: String(t.id),
        });

        if (!existente) {
          db.prepare(
            `INSERT INTO pluggy_staging (sincronizacao_id, pluggy_id, account_id, conta_id, data, descricao,
                                         valor_centavos, status, hash_dedupe, bruto, visto_em, atualizado_em)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(sincronizacaoId, String(t.id), String(c.id), mapeada, data, descricao,
            valor, status, hash, JSON.stringify(t), agora, agora);
          novos += 1;
          continue;
        }

        if (existente.valor_centavos === valor && existente.status === status && existente.data === data) continue;

        // Já importada e o valor mudou: NÃO reescrevo o lançamento. Registro a
        // divergência e deixo para eu decidir — reescrever por baixo um número
        // que eu já conferi é exatamente o que este app recusa.
        db.prepare(
          `UPDATE pluggy_staging SET data = ?, descricao = ?, valor_centavos = ?, status = ?,
                                     status_anterior = ?, valor_anterior_centavos = ?, hash_dedupe = ?,
                                     bruto = ?, sincronizacao_id = ?, atualizado_em = ?
            WHERE staging_id = ?`,
        ).run(data, descricao, valor, status, existente.status, existente.valor_centavos, hash,
          JSON.stringify(t), sincronizacaoId, agora, existente.staging_id);
        alterados += 1;
      }
    }

    db.prepare(
      `UPDATE pluggy_sincronizacoes SET concluida_em = ?, contas_vistas = ?, itens_recebidos = ?,
                                        itens_novos = ?, itens_alterados = ?
        WHERE sincronizacao_id = ?`,
    ).run(new Date().toISOString(), contasRemotas.length, recebidos, novos, alterados, sincronizacaoId);

    db.prepare("UPDATE configuracoes SET valor = ?, atualizado_em = ? WHERE chave = 'pluggy_ultima_sincronizacao'")
      .run(new Date().toISOString(), new Date().toISOString());

    registrar(db, {
      entidade: 'pluggy',
      entidadeId: sincronizacaoId,
      acao: 'importar',
      depois: { contas: contasRemotas.length, recebidos, novos, alterados },
      contexto: 'sincronização gravou na STAGING; nada entrou em transacoes',
    });

    return {
      sincronizacao_id: sincronizacaoId,
      janela: { inicio: de, fim: hoje },
      contas: contasRemotas.length,
      recebidos,
      novos,
      alterados,
      nao_mapeadas: db.prepare('SELECT count(*) AS n FROM pluggy_contas WHERE conta_id IS NULL').get().n,
      aviso: AVISO_PRIVACIDADE,
    };
  } catch (e) {
    db.prepare('UPDATE pluggy_sincronizacoes SET concluida_em = ?, erro = ? WHERE sincronizacao_id = ?')
      .run(new Date().toISOString(), String(e.message).slice(0, 500), sincronizacaoId);
    throw e;
  }
}

/**
 * Pré-visualização da staging de UMA conta local, com o mesmo dedupe dos
 * importadores de arquivo (`importacao.classificar`).
 */
export function previa(db, contaId) {
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaId));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });

  const linhas = db
    .prepare("SELECT * FROM pluggy_staging WHERE conta_id = ? AND situacao = 'pendente' ORDER BY data, staging_id")
    .all(conta.conta_id);

  const lidos = linhas.map((l) => ({
    data: l.data,
    valor_centavos: l.valor_centavos,
    descricao_original: l.descricao,
    fitid: l.pluggy_id,
    metodo: null,
  }));

  const itens = classificar(db, conta, lidos, 'pluggy').map((i, idx) => ({
    ...i,
    staging_id: linhas[idx].staging_id,
    status: linhas[idx].status,
    status_anterior: linhas[idx].status_anterior,
    valor_anterior_centavos: linhas[idx].valor_anterior_centavos,
    // Uma PENDING pode mudar de valor antes de virar POSTED. Importá-la é
    // legítimo, mas a tela tem de dizer que o número ainda pode mudar.
    provisoria: linhas[idx].status === 'PENDING',
  }));

  const datas = itens.map((i) => i.data).sort();
  return {
    formato: 'pluggy',
    conta: { conta_id: conta.conta_id, nome: conta.nome, tipo: conta.tipo },
    resumo: {
      novas: itens.filter((i) => i.situacao === 'nova').length,
      duplicadas: itens.filter((i) => i.situacao === 'duplicada').length,
      suspeitas: itens.filter((i) => i.situacao === 'suspeita').length,
      provisorias: itens.filter((i) => i.provisoria).length,
      alteradas: itens.filter((i) => i.status_anterior !== null).length,
      total: itens.length,
    },
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    itens,
    aviso: AVISO_PRIVACIDADE,
    limitacoes: LIMITACOES,
  };
}

/**
 * Confirma: grava o lote pelo MESMO caminho dos arquivos e marca a staging
 * como importada. `hashesAceitos` é o que eu marquei na tela — nada fora dessa
 * lista entra.
 */
export function confirmar(db, { contaId, itens, hashesAceitos, categoriaPadraoId = null, observacao = '' }) {
  const aceitos = new Set(hashesAceitos ?? []);

  return transacao(db, () => {
    const lote = confirmarImportacao(db, {
      arquivo: 'pluggy',
      formato: 'pluggy',
      contaId,
      bytes: 0,
      hashArquivo: '',
      itens,
      hashesAceitos: [...aceitos],
      categoriaPadraoId,
      observacao: observacao || 'sincronização Pluggy',
    });

    const agora = new Date().toISOString();
    for (const i of itens) {
      if (!aceitos.has(i.hash_dedupe) || !i.staging_id) continue;
      const t = db.prepare('SELECT transacao_id FROM transacoes WHERE conta_id = ? AND hash_dedupe = ?')
        .get(Number(contaId), i.hash_dedupe);
      db.prepare("UPDATE pluggy_staging SET situacao = 'importada', transacao_id = ?, atualizado_em = ? WHERE staging_id = ?")
        .run(t?.transacao_id ?? null, agora, i.staging_id);
    }

    return { ...lote, staging_importadas: [...aceitos].length };
  });
}

/** Marca linhas da staging como ignoradas. Elas somem da prévia e ficam no banco. */
export function ignorar(db, stagingIds) {
  const ids = (Array.isArray(stagingIds) ? stagingIds : [stagingIds]).map(Number).filter(Number.isInteger);
  if (ids.length === 0) throw new ErroDeDominio('nenhuma linha selecionada');
  const agora = new Date().toISOString();
  let n = 0;
  for (const id of ids) {
    n += Number(db.prepare("UPDATE pluggy_staging SET situacao = 'ignorada', atualizado_em = ? WHERE staging_id = ? AND situacao = 'pendente'").run(agora, id).changes);
  }
  return { ignoradas: n };
}

/**
 * Faturas de cartão vindas da Pluggy — apenas para CONFERÊNCIA.
 *
 * O resultado não alimenta a projeção do app: não está confirmado se ela traz
 * parcelas futuras do Nubank (pendência nº 4). Serve para eu comparar o total
 * que a Pluggy vê com o que este app calculou.
 */
export async function faturasRemotas(db, accountId, { env = process.env, buscar = fetch } = {}) {
  exigirAtiva(db, { env });
  const apiKey = await autenticar({ env, buscar });
  const brutas = await listarFaturas(apiKey, String(accountId), { buscar });
  return {
    account_id: String(accountId),
    faturas: brutas.map((b) => ({
      id: String(b.id ?? ''),
      vencimento: String(b.dueDate ?? '').slice(0, 10) || null,
      fechamento: String(b.closeDate ?? '').slice(0, 10) || null,
      total_centavos: typeof b.totalAmount === 'number' ? -paraCentavosPluggy(b.totalAmount) : null,
      minimo_centavos: typeof b.minimumPaymentAmount === 'number' ? -paraCentavosPluggy(b.minimumPaymentAmount) : null,
    })),
    observacao: 'Apenas para conferência. A projeção de fatura deste app não usa esta fonte — ver pendência nº 4.',
  };
}

export { ErroPluggy };
