export const VALIDADE_DIAS_OPEN_FINANCE = 30;

const DIA_MS = 24 * 60 * 60 * 1000;
const CONTA = 'Conta corrente fictícia';
const INSTITUICOES = [
  {
    id: 'banco-horizonte',
    nome: 'Banco Horizonte (fictício)',
    movimentos: [
      ['Crédito de demonstração', 225000],
      ['Mercado de demonstração', -8470],
      ['Transporte de demonstração', -3200],
    ],
  },
  {
    id: 'banco-vereda',
    nome: 'Banco Vereda (fictício)',
    movimentos: [
      ['Depósito de demonstração', 135500],
      ['Farmácia de demonstração', -6500],
      ['Livraria de demonstração', -4790],
    ],
  },
];

function instituicaoDa(conexao) {
  const instituicao = INSTITUICOES.find(({ id }) => id === conexao.instituicao_id);
  if (!instituicao) throw new Error('instituição fictícia indisponível');
  return instituicao;
}

function conferirVinculo(conexao) {
  if (conexao.item_externo_id !== conexao.id
      || conexao.consentimento_externo_id !== `ficticio:${conexao.id}`) {
    throw new Error('consentimento fictício incompatível com a conexão');
  }
}

// Os dados são constantes e o relógio vem do serviço. Nenhum usuário real,
// credencial, rede, SDK, arquivo ou estado compartilhado é necessário.
export function criarProvedorFicticio() {
  return {
    id: 'ficticio',

    instituicoes() {
      return INSTITUICOES.map(({ id, nome }) => ({ id, nome }));
    },

    async consentir(conexao, instante) {
      instituicaoDa(conexao);
      return {
        item_externo_id: conexao.id,
        consentimento_externo_id: `ficticio:${conexao.id}`,
        consentido_em: instante.toISOString(),
        expira_em: new Date(instante.getTime() + VALIDADE_DIAS_OPEN_FINANCE * DIA_MS).toISOString(),
      };
    },

    async ler(conexao, instante) {
      conferirVinculo(conexao);
      const instituicao = instituicaoDa(conexao);
      if (instante >= new Date(conexao.expira_em)) return { estado: 'expirado' };

      const base = new Date(conexao.consentido_em).getTime();
      const movimentos = instituicao.movimentos.map(([descricao, valorCentavos], indice) => ({
        conta_externa_id: 'conta-corrente',
        transacao_externa_id: `lancamento-${indice + 1}`,
        conta: CONTA,
        data: new Date(base - (instituicao.movimentos.length - indice) * DIA_MS).toISOString().slice(0, 10),
        descricao,
        valor_centavos: valorCentavos,
        moeda: 'BRL',
      }));
      return { estado: 'ativo', movimentos };
    },

    // A autorização fictícia depende do estado persistido no serviço. A
    // revogação do provedor somente confirma que o vínculo era o esperado.
    async revogar(conexao) {
      instituicaoDa(conexao);
      conferirVinculo(conexao);
    },
  };
}
