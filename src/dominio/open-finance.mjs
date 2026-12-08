import { randomUUID } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { ehDataISO } from '../core/datas.mjs';
import { ErroDeDominio } from './contas.mjs';
import { criarProvedorFicticio, VALIDADE_DIAS_OPEN_FINANCE } from '../integracoes/open-finance-ficticio.mjs';

export { VALIDADE_DIAS_OPEN_FINANCE };
export const FINALIDADE_OPEN_FINANCE = 'Consultar contas e transações bancárias nesta área do yFinnance.';
export const ESCOPO_OPEN_FINANCE = Object.freeze(['contas', 'transacoes']);
export const TERMO_VERSAO_OPEN_FINANCE = '1';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRAZO_CONSENTIMENTO_MS = VALIDADE_DIAS_OPEN_FINANCE * 24 * 60 * 60 * 1000;
const PRAZO_TENTATIVA_MS = 120_000;
const MAX_ITENS_IMPORTACAO = 5_000;

function exigirUsuario(usuarioId) {
  if (!Number.isSafeInteger(usuarioId) || usuarioId < 1) {
    throw new ErroDeDominio('Entre na sua conta para usar Open Finance.', { status: 401 });
  }
}

function exigirConexaoId(id) {
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new ErroDeDominio('Conexão não encontrada.', { status: 404 });
  }
}

function consentimentoEfetivo(conexao, instante) {
  if (conexao.consentimento_status === 'ativo' && !(instante < new Date(conexao.expira_em))) {
    return 'expirado';
  }
  return conexao.consentimento_status;
}

function tentativaVencida(conexao, instante) {
  return conexao.sincronizacao_status === 'em_andamento'
    && !(instante - new Date(conexao.sincronizacao_iniciada_em) < PRAZO_TENTATIVA_MS);
}

function conexaoPublica(c, instante) {
  const vencida = tentativaVencida(c, instante);
  return {
    id: c.id,
    instituicao_id: c.instituicao_id,
    instituicao_nome: c.instituicao_nome,
    provedor: c.provedor,
    finalidade: c.finalidade,
    escopo: c.escopo,
    termo_versao: c.termo_versao,
    consentimento_status: consentimentoEfetivo(c, instante),
    solicitado_em: c.solicitado_em,
    consentido_em: c.consentido_em,
    expira_em: c.expira_em,
    revogacao_solicitada_em: c.revogacao_solicitada_em,
    revogado_em: c.revogado_em,
    sincronizacao_status: vencida ? 'falhou' : c.sincronizacao_status,
    sincronizacao_iniciada_em: c.sincronizacao_iniciada_em,
    ultima_sincronizacao_em: c.ultima_sincronizacao_em,
    sincronizacao_erro: vencida ? 'tentativa_expirada' : c.sincronizacao_erro,
  };
}

// As consultas recebem o handle do schema do assinante e o sub da sessão.
async function bloquearConexao(db, usuarioId, id) {
  exigirUsuario(usuarioId);
  exigirConexaoId(id);
  const conexao = await db.um(
    'select * from open_finance_conexoes where id = $1 and usuario_id = $2 for update',
    [id, usuarioId],
  );
  if (!conexao) throw new ErroDeDominio('Conexão não encontrada.', { status: 404 });
  return conexao;
}

function exigirAtivo(conexao, instante) {
  if (consentimentoEfetivo(conexao, instante) !== 'ativo') {
    throw new ErroDeDominio('Esta conexão precisa de consentimento ativo.', { status: 409 });
  }
}

function textoValido(valor, maximo) {
  return typeof valor === 'string' && valor.trim() !== '' && valor.length <= maximo
    && !/[\u0000-\u001f\u007f]/u.test(valor);
}

function conferirConsentimento(conexao, resposta, instante) {
  const duracao = new Date(resposta?.expira_em) - instante;
  if (resposta?.item_externo_id !== conexao.id || resposta.consentimento_externo_id !== `ficticio:${conexao.id}`
      || new Date(resposta.consentido_em).getTime() !== instante.getTime()
      || !(duracao > 0 && duracao <= PRAZO_CONSENTIMENTO_MS)) {
    throw new Error('consentimento inválido');
  }
}

function normalizarMovimentos(movimentos) {
  if (!Array.isArray(movimentos) || movimentos.length > MAX_ITENS_IMPORTACAO) {
    throw new Error('lote de movimentos inválido');
  }
  return movimentos.map((item) => {
    if (!textoValido(item?.conta_externa_id, 128) || !textoValido(item.transacao_externa_id, 128)
        || !textoValido(item.conta, 120) || !textoValido(item.descricao, 240)
        || item.moeda !== 'BRL' || !ehDataISO(item.data)
        || !Number.isSafeInteger(item.valor_centavos) || item.valor_centavos === 0) {
      throw new Error('movimento inválido');
    }
    return {
      conta_externa_id: item.conta_externa_id,
      transacao_externa_id: item.transacao_externa_id,
      payload: {
        conta: item.conta,
        descricao: item.descricao,
        moeda: item.moeda,
        data: item.data,
        valor_centavos: item.valor_centavos,
      },
    };
  });
}

async function importar(db, conexaoId, movimentos) {
  if (movimentos.length === 0) return 0;
  const r = await db.executar(
    `with origem as (
       select util.indice_cifrado(jsonb_build_array(conta_externa_id, transacao_externa_id),
                  jsonb_build_array(current_schema(), 'open_finance_transacoes', $1::uuid)) as chave, payload
         from jsonb_to_recordset($2::jsonb) as i(conta_externa_id text, transacao_externa_id text, payload jsonb)
     )
     insert into open_finance_transacoes (conexao_id, chave_externa, conteudo)
     select $1::uuid, chave, util.cifrar_dados(payload,
                jsonb_build_array(current_schema(), 'open_finance_transacoes', $1::uuid, encode(chave, 'hex')))
       from origem
     on conflict (conexao_id, chave_externa) do nothing`,
    [conexaoId, JSON.stringify(movimentos)],
  );
  return r.linhas;
}

async function apagarExtrato(db, usuarioId, id) {
  await db.executar(
    `delete from open_finance_transacoes t using open_finance_conexoes c
      where t.conexao_id = c.id and c.id = $1 and c.usuario_id = $2`,
    [id, usuarioId],
  );
}

export function criarServicoOpenFinance({ provedor = criarProvedorFicticio(), agora = () => new Date() } = {}) {
  // O serviço desta etapa recebe somente o provedor fictício. A validação do
  // vínculo e os erros públicos são independentes dos dados da simulação.
  if (provedor.id !== 'ficticio') throw new Error('provedor Open Finance indisponível');

  return {
    instituicoes() {
      return provedor.instituicoes();
    },

    async listar(db, usuarioId) {
      exigirUsuario(usuarioId);
      const linhas = await db.todos(
        'select * from open_finance_conexoes where usuario_id = $1 order by solicitado_em desc, id desc',
        [usuarioId],
      );
      const instante = agora();
      return linhas.map((c) => conexaoPublica(c, instante));
    },

    async criar(db, usuarioId, entrada = {}) {
      exigirUsuario(usuarioId);
      const instituicao = provedor.instituicoes().find(({ id }) => id === entrada?.instituicao_id);
      if (!instituicao) throw new ErroDeDominio('Escolha uma instituição fictícia da lista.', { status: 400 });

      const instante = agora();
      const criada = await db.um(
        `insert into open_finance_conexoes
          (id, usuario_id, instituicao_id, instituicao_nome, provedor, finalidade, escopo, termo_versao, solicitado_em)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
        [randomUUID(), usuarioId, instituicao.id, instituicao.nome, provedor.id,
          FINALIDADE_OPEN_FINANCE, ESCOPO_OPEN_FINANCE, TERMO_VERSAO_OPEN_FINANCE, instante],
      );
      return conexaoPublica(criada, instante);
    },

    async consentir(db, usuarioId, id, entrada = {}) {
      if (entrada?.aceite !== true || typeof entrada.termo_versao !== 'string') {
        throw new ErroDeDominio('Confirme o aceite da versão apresentada antes de continuar.', { status: 400 });
      }
      return transacao(db, async () => {
        const conexao = await bloquearConexao(db, usuarioId, id);
        if (entrada.termo_versao !== conexao.termo_versao || entrada.termo_versao !== TERMO_VERSAO_OPEN_FINANCE) {
          throw new ErroDeDominio('A versão do consentimento mudou. Crie outra conexão.', { status: 409 });
        }

        const instante = agora();
        const estado = consentimentoEfetivo(conexao, instante);
        if (estado === 'ativo') return conexaoPublica(conexao, instante);
        if (estado !== 'pendente') throw new ErroDeDominio('Crie outra conexão para autorizar o acesso.', { status: 409 });

        let resposta;
        try {
          resposta = await provedor.consentir(conexao, instante);
          conferirConsentimento(conexao, resposta, instante);
        } catch {
          throw new ErroDeDominio('A autorização fictícia está indisponível. Tente novamente.', { status: 503 });
        }
        const ativada = await db.um(
          `update open_finance_conexoes
              set consentimento_status = 'ativo', item_externo_id = $3, consentimento_externo_id = $4,
                  consentido_em = $5, expira_em = $6
            where id = $1 and usuario_id = $2 returning *`,
          [id, usuarioId, resposta.item_externo_id, resposta.consentimento_externo_id,
            resposta.consentido_em, resposta.expira_em],
        );
        return conexaoPublica(ativada, instante);
      });
    },

    async sincronizar(db, usuarioId, id) {
      const tentativa = randomUUID();
      const conexao = await transacao(db, async () => {
        const atual = await bloquearConexao(db, usuarioId, id);
        const instante = agora();
        exigirAtivo(atual, instante);
        if (atual.sincronizacao_status === 'em_andamento' && !tentativaVencida(atual, instante)) {
          throw new ErroDeDominio('A sincronização já está em andamento.', { status: 409 });
        }

        await db.executar(
          `update open_finance_conexoes set sincronizacao_status = 'em_andamento',
                  sincronizacao_tentativa = $3, sincronizacao_iniciada_em = $4, sincronizacao_erro = null
            where id = $1 and usuario_id = $2`,
          [id, usuarioId, tentativa, instante],
        );
        return atual;
      });

      let estado;
      let movimentos;
      try {
        const resposta = await provedor.ler(conexao, agora());
        estado = resposta.estado;
        if (estado === 'ativo') movimentos = normalizarMovimentos(resposta.movimentos);
        else if (estado !== 'expirado') throw new Error('estado inválido');
      } catch {
        estado = 'falha_provedor';
      }

      const resultado = await transacao(db, async () => {
        const atual = await bloquearConexao(db, usuarioId, id);
        const instante = agora();
        if (atual.sincronizacao_tentativa !== tentativa) {
          return { erro: new ErroDeDominio('A tentativa de sincronização foi encerrada.', { status: 409 }) };
        }
        if (estado === 'expirado' || consentimentoEfetivo(atual, instante) === 'expirado') {
          await db.executar(
            `update open_finance_conexoes
                set consentimento_status = 'expirado', sincronizacao_status = 'falhou',
                    sincronizacao_tentativa = null, sincronizacao_erro = 'consentimento_inativo'
              where id = $1 and usuario_id = $2`,
            [id, usuarioId],
          );
          return { erro: new ErroDeDominio('O consentimento da conexão expirou.', { status: 409 }) };
        }
        exigirAtivo(atual, instante);
        const vencida = tentativaVencida(atual, instante);
        if (estado === 'falha_provedor' || vencida) {
          await db.executar(
            `update open_finance_conexoes set sincronizacao_status = 'falhou',
                    sincronizacao_tentativa = null, sincronizacao_erro = $3
              where id = $1 and usuario_id = $2`,
            [id, usuarioId, vencida ? 'tentativa_expirada' : 'falha_provedor'],
          );
          if (vencida) return { erro: new ErroDeDominio('O prazo da tentativa expirou. Sincronize novamente.', { status: 409 }) };
          return { erro: new ErroDeDominio('A sincronização fictícia falhou. Tente novamente.', { status: 503 }) };
        }

        // A trava sobre a conexão impede que a revogação concorra com o
        // commit. Ou os dados são descartados pela revogação, ou a tentativa
        // perde a permissão de publicar o lote.
        const importadas = await importar(db, atual.id, movimentos);
        const origem = await db.um(
          `update open_finance_conexoes set sincronizacao_status = 'concluida',
                  sincronizacao_tentativa = null, ultima_sincronizacao_em = $3
            where id = $1 and usuario_id = $2 returning *`,
          [id, usuarioId, instante],
        );
        return { conexao: conexaoPublica(origem, instante), importadas };
      }).catch(async (erro) => {
        // A transação do lote já foi revertida. Se o banco voltou a responder,
        // libere a nossa tentativa agora; o prazo da reivindicação cobre uma
        // indisponibilidade persistente.
        await db.executar(
          `update open_finance_conexoes set sincronizacao_status = 'falhou',
                  sincronizacao_tentativa = null, sincronizacao_erro = 'falha_armazenamento'
            where id = $1 and usuario_id = $2 and sincronizacao_tentativa = $3`,
          [id, usuarioId, tentativa],
        ).catch(() => {});
        throw erro;
      });
      if (resultado.erro) throw resultado.erro;
      return resultado;
    },

    async revogar(db, usuarioId, id) {
      const emRevogacao = await transacao(db, async () => {
        const conexao = await bloquearConexao(db, usuarioId, id);
        if (['revogado', 'revogacao_pendente'].includes(conexao.consentimento_status)) return conexao;

        const instante = agora();
        await apagarExtrato(db, usuarioId, id);
        return db.um(
          `update open_finance_conexoes
              set consentimento_status = case when item_externo_id is null then 'revogado' else 'revogacao_pendente' end,
                  revogacao_solicitada_em = $3::timestamptz,
                  revogado_em = case when item_externo_id is null then $3::timestamptz end,
                  sincronizacao_status = case when sincronizacao_status = 'em_andamento' then 'falhou' else sincronizacao_status end,
                  sincronizacao_erro = case when sincronizacao_status = 'em_andamento' then 'consentimento_inativo' else sincronizacao_erro end,
                  sincronizacao_tentativa = null
            where id = $1 and usuario_id = $2 returning *`,
          [id, usuarioId, instante],
        );
      });

      if (emRevogacao.consentimento_status === 'revogado') return conexaoPublica(emRevogacao, agora());
      try {
        await provedor.revogar(emRevogacao);
      } catch {
        throw new ErroDeDominio('A leitura foi bloqueada. Tente confirmar a revogação novamente.', { status: 503 });
      }

      return transacao(db, async () => {
        const conexao = await bloquearConexao(db, usuarioId, id);
        const instante = agora();
        if (conexao.consentimento_status === 'revogado') return conexaoPublica(conexao, instante);
        const revogada = await db.um(
          `update open_finance_conexoes
              set consentimento_status = 'revogado', revogado_em = $3,
                  item_externo_id = null, consentimento_externo_id = null
            where id = $1 and usuario_id = $2 returning *`,
          [id, usuarioId, instante],
        );
        return conexaoPublica(revogada, instante);
      });
    },

    async extrato(db, usuarioId, id, { limite = 50, antes_de = null } = {}) {
      if (!Number.isSafeInteger(limite) || limite < 1 || limite > 100
          || (antes_de !== null && (!Number.isSafeInteger(antes_de) || antes_de < 1))) {
        throw new ErroDeDominio('Paginação do extrato inválida.', { status: 400 });
      }

      return transacao(db, async () => {
        const conexao = await bloquearConexao(db, usuarioId, id);
        exigirAtivo(conexao, agora());
        const linhas = await db.todos(
          `select t.id, util.decifrar_dados(t.conteudo,
                    jsonb_build_array(current_schema(), 'open_finance_transacoes', t.conexao_id, encode(t.chave_externa, 'hex'))) as dados
             from open_finance_transacoes t inner join open_finance_conexoes c on c.id = t.conexao_id
            where c.id = $1 and c.usuario_id = $2 and ($3::bigint is null or t.id < $3)
            order by t.id desc limit $4`,
          [id, usuarioId, antes_de, limite],
        );
        return linhas.map(({ id: idMovimento, dados }) => ({
          id: idMovimento, conta: dados.conta, descricao: dados.descricao, moeda: dados.moeda,
          data: dados.data, valor_centavos: dados.valor_centavos,
        }));
      });
    },
  };
}
