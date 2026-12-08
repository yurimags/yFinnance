/**
 * admin-dados.js — rótulos administrativos e regras da lista de operadores.
 *
 * Espelham as duas recusas de `dominio/admin.mjs#desativar`: ninguém desativa a
 * si mesmo e o último operador ativo fica. O servidor continua decidindo; aqui
 * só se evita oferecer um botão que ele vai recusar.
 *
 * `admin_id` é número na resposta, mas a comparação usa `Number()` dos dois
 * lados para não depender disso. `ativo` chega 0/1.
 */

import { idiomaAtual, t } from './idioma.js';
import { inteiro } from './formato.js';

const ESTADOS = new Map([
  ['pendente', 'Pending'],
  ['ativa', 'Active'],
  ['inadimplente', 'Past due'],
  ['cancelada', 'Canceled'],
]);

const PLANOS = {
  basico: ['Básico', 'Basic'],
  essencial: ['Essencial', 'Essential'],
  profissional: ['Profissional', 'Professional'],
  ilimitado: ['Ilimitado', 'Unlimited'],
};

const ACOES_AUDITORIA = {
  login: ['Entrada no painel', 'Console sign-in'],
  criar_operador: ['Criar operador', 'Create operator'],
  desativar_operador: ['Desativar operador', 'Deactivate operator'],
  plano: ['Trocar plano', 'Change plan'],
  'licenca:conceder': ['Conceder licença', 'Grant license'],
  'licenca:estender': ['Estender licença', 'Extend license'],
  'licenca:renovar': ['Renovar licença', 'Renew license'],
  'licenca:revogar': ['Revogar licença', 'Revoke license'],
  suspender: ['Suspender assinante', 'Suspend subscriber'],
  reativar: ['Reativar assinante', 'Reactivate subscriber'],
  estado: ['Definir estado da assinatura', 'Set subscription status'],
  excluir: ['Excluir assinante', 'Delete subscriber'],
  revisar_risco_cobranca: ['Revisar risco de cobrança', 'Review billing risk'],
  'direitos:autorizar': ['Autorizar pedido do titular', 'Authorize data subject request'],
  'direitos:recusar': ['Recusar pedido do titular', 'Decline data subject request'],
  'atendimento:responder': ['Responder conversa de suporte', 'Reply to support conversation'],
  'atendimento:encerrar': ['Encerrar conversa de suporte', 'Close support conversation'],
};

const ASSOCIACOES_RISCO = new Map([
  ['vínculo confirmado', 'Link confirmed'],
  ['assinatura sem vínculo local', 'Subscription with no linked local account'],
  ['assinatura Stripe confirmada', 'Stripe subscription confirmed'],
  ['cobrança sem fatura de assinatura', 'Charge without a subscription invoice'],
  ['cliente da fatura diverge da cobrança', 'Invoice customer differs from the charge customer'],
  ['cliente da assinatura diverge da cobrança', 'Subscription customer differs from the charge customer'],
]);

const MOTIVOS_USO = new Map([
  ['este servidor não resolve assinante por subdomínio', 'This server cannot look up subscribers by subdomain.'],
  ['identificador de assinante fora da forma', 'Invalid subscriber ID.'],
  ['o assinante ainda não abriu o app', 'The subscriber has not opened the app yet.'],
  ['não foi possível ler o banco deste assinante', 'Could not read the subscriber database.'],
]);

const ERROS_ADMIN = new Map([
  ['e-mail inválido', 'Enter a valid email address.'],
  ['e-mail ou senha incorretos', 'Incorrect email or password.'],
  ['muitas tentativas; tente de novo em alguns minutos', 'Too many attempts. Try again in a few minutes.'],
  ['este administrador está desativado', 'This operator is deactivated.'],
  ['já existe administrador com este e-mail', 'An operator with this email address already exists.'],
  ['informe uma chave de idempotência válida para criar o operador', 'Could not identify the operator creation request. Reopen the form and try again.'],
  ['esta chave de idempotência já foi usada em outro cadastro; abra o formulário de novo', 'This request ID was already used for another operator. Reopen the form and try again.'],
  ['operador não encontrado', 'Operator not found.'],
  ['assinante não encontrado', 'Subscriber not found.'],
  ['não é possível desativar a própria conta; peça a outro operador', 'Ask another operator to deactivate your account.'],
  ['este é o último operador ativo; crie outro antes de desativá-lo', 'Create another active operator before deactivating this one.'],
  ['a suspensão exige um motivo', 'Enter a reason for the suspension.'],
  ['`dias` precisa ser inteiro entre 1 e 3650', 'Enter a whole number from 1 to 3,650 days.'],
  ['a assinatura foi atualizada; repita a exclusão', 'The subscription was updated. Retry the deletion.'],
  ['a retenção de 90 dias ainda não venceu; use a exclusão a pedido do titular', 'The 90-day retention period is still active. Use deletion at the account holder’s request.'],
  ['Situação de risco inválida.', 'Invalid risk status.'],
  ['Limite deve ser de 1 a 100.', 'The limit must be between 1 and 100.'],
  ['Cursor inválido.', 'Invalid page cursor.'],
  ['Identificador de risco inválido.', 'Invalid risk ID.'],
  ['Confirme a conferência no Stripe e informe a nota da revisão.', 'Confirm that you checked the event in Stripe and enter a review note.'],
  ['A nota deve ter de 10 a 500 caracteres.', 'The review note must be 10 to 500 characters long.'],
  ['Risco não encontrado.', 'Risk not found.'],
  ['Pedido inválido. Escolha uma das opções apresentadas.', 'Invalid request. Choose one of the available options.'],
  ['este servidor não tem diretório de assinantes a apagar', 'This server has no subscriber directory to delete.'],
  ['o `tenant` do corpo não é o da URL', 'The account ID in the request does not match the URL.'],
  ['Solicitação não encontrada.', 'Request not found.'],
  ['A situação da conta mudou. Atualize a lista.', 'The account status changed. Refresh the list.'],
  ['O prazo de retenção dos dados terminou.', 'The data retention period has ended.'],
  ['A solicitação já foi analisada.', 'This request has already been reviewed.'],
  ['cursor de contas inválido', 'Invalid account page cursor.'],
  ['Selecione 7, 14 ou 30 dias.', 'Choose 7, 14, or 30 days.'],
  ['Digite um e-mail ou parte dele.', 'Enter an email address or part of one.'],
  ['Confira os filtros do relatório.', 'Check the report filters.'],
  ['Página inválida.', 'Invalid page.'],
  ['Refine os filtros para exportar até 5.000 contas.', 'Refine the filters to export up to 5,000 accounts.'],
  ['Não foi possível consultar o uso agora.', 'Usage data is unavailable right now.'],
]);

export function rotuloEstado(estado) {
  const rotulo = estado ?? '—';
  return t(rotulo, ESTADOS.get(estado) ?? rotulo);
}

export function rotuloPlano(id, rotulo) {
  if (!Object.hasOwn(PLANOS, id)) return rotulo ?? id ?? '—';
  const [pt, en] = PLANOS[id];
  return rotulo == null || rotulo === pt ? t(pt, en) : rotulo;
}

export function rotuloAcaoAuditoria(id) {
  return Object.hasOwn(ACOES_AUDITORIA, id) ? t(...ACOES_AUDITORIA[id]) : id;
}

const CONTEXTOS_FIXOS = new Map([
  ['login', ['entrada no painel', 'Signed in to the admin console']],
  ['revisar_risco_cobranca', ['Revisão operacional; nenhuma ação financeira ou alteração de acesso automática.',
    'Operational review. No automatic financial action or access change.']],
]);

export function rotuloContextoAuditoria({ acao, contexto }) {
  if (!contexto) return '—';
  // A exclusão e outras ações aceitam motivo livre. Só leia textos gerados
  // em ações nas quais a origem do texto é conhecida, inclusive no histórico.
  const fixo = CONTEXTOS_FIXOS.get(acao);
  if (fixo?.[0] === contexto) return t(...fixo);

  if (acao === 'criar_operador') {
    const criado = /^operador #(\d+) criado pelo painel$/.exec(contexto);
    if (criado) return t(contexto, 'Operator #{id} created from the admin console', { id: criado[1] });
  }

  if (acao === 'desativar_operador') {
    const desativado = /^operador #(\d+) desativado pelo painel; (\d+) sessão\(ões\) revogada\(s\)$/.exec(contexto);
    if (desativado) return t(contexto, 'Operator #{id} deactivated from the admin console. {sessoes}', {
      id: desativado[1], sessoes: textoSessoesEncerradas(desativado[2]),
    });
  }

  if (acao === 'estado') {
    const destino = /^para (\w+)(?:: ([\s\S]+))?$/.exec(contexto);
    if (destino && ESTADOS.has(destino[1])) {
      const status = rotuloEstado(destino[1]);
      return destino[2] === undefined
        ? t('{contexto}', 'Set to {status}', { contexto, status })
        : t('{contexto}', 'Set to {status}: {motivo}', { contexto, status, motivo: destino[2] });
    }
  }

  return contexto;
}

const ESTADOS_DIREITOS = {
  aberta: ['Aguardando análise', 'Awaiting review'],
  autorizada: ['Autorizada', 'Authorized'],
  recusada: ['Não autorizada', 'Declined'],
  concluida: ['Cópia disponibilizada', 'Export available'],
};
const ESTADOS_RISCO = {
  pendente: ['Pendente', 'Pending'],
  revisada: ['Revisada', 'Reviewed'],
};

export function rotuloEstadoDireitos(id) {
  return Object.hasOwn(ESTADOS_DIREITOS, id) ? t(...ESTADOS_DIREITOS[id]) : id;
}

export function rotuloEstadoRisco(id) {
  return Object.hasOwn(ESTADOS_RISCO, id) ? t(...ESTADOS_RISCO[id]) : id;
}

export function dia(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(idiomaAtual());
}

/** Os retratos incluem dados que não mudaram. Mostre só os campos operacionais. */
export function resumirMudancaAuditoria({ acao, antes, depois }) {
  if (!antes && !depois) return '—';
  if (!depois) return t('Conta removida', 'Account removed');
  if (!antes) return acao === 'criar_operador'
    ? t('Operador criado', 'Operator created')
    : t('Conta criada', 'Account created');

  const simNao = (valor) => valor ? t('Sim', 'Yes') : t('Não', 'No');
  const campos = {
    plano: [t('Plano', 'Plan'), rotuloPlano],
    licenca_fim: [t('Fim da licença', 'License end'), dia],
    cortesia_ate: [t('Cortesia até', 'Complimentary access until'), dia],
    suspenso: [t('Suspensão', 'Suspension'), simNao],
    estado: [t('Estado', 'Status'), rotuloEstado],
  };
  if (acao === 'revisar_risco_cobranca') campos.estado[1] = rotuloEstadoRisco;
  if (acao?.startsWith('direitos:')) campos.estado[1] = rotuloEstadoDireitos;
  if (acao === 'desativar_operador') campos.ativo = [t('Operador ativo', 'Active operator'), simNao];

  const exibicao = (formatar, valor) => valor == null || valor === '' ? '—' : formatar(valor);
  const mudancas = [];
  for (const [chave, [rotulo, formatar]] of Object.entries(campos)) {
    if (antes[chave] !== depois[chave]) {
      mudancas.push(`${rotulo}: ${exibicao(formatar, antes[chave])} → ${exibicao(formatar, depois[chave])}`);
    }
  }
  return mudancas.length ? mudancas.join(' · ') : '—';
}

export function rotuloAssociacaoRisco(valor) {
  const consulta = /^Consulta Stripe (403|404); conferir objeto no Workbench antes de revisar$/.exec(valor);
  if (consulta) return t(valor, 'Stripe lookup returned {codigo}. Check the object in Workbench before reviewing.', { codigo: consulta[1] });
  return t(valor ?? '—', ASSOCIACOES_RISCO.get(valor) ?? valor ?? '—');
}

export function motivoUsoIndisponivel(valor) {
  return t(valor ?? '—', MOTIVOS_USO.get(valor) ?? 'The usage details could not be loaded.');
}

export function mensagemErroAdmin(mensagem, status) {
  const ingles = ERROS_ADMIN.get(mensagem) ?? 'Could not complete the request (error {status}).';
  return t(typeof mensagem === 'string' ? mensagem : 'erro {status}', ingles, { status });
}

/** @returns {{ pode: boolean, motivo: 'voce' | 'ultimo' | 'inativo' | null }} */
export function podeDesativar(operador, eu, operadores) {
  if (!operador.ativo) return { pode: false, motivo: 'inativo' };
  if (eu && Number(operador.admin_id) === Number(eu.admin_id)) return { pode: false, motivo: 'voce' };
  const ativos = operadores.filter((o) => o.ativo).length;
  if (ativos <= 1) return { pode: false, motivo: 'ultimo' };
  return { pode: true, motivo: null };
}

/** A contagem de `sessoes_revogadas` da resposta, dita como frase. */
export function textoSessoesEncerradas(n) {
  const total = Number(n) || 0;
  if (total === 0) return t('Nenhuma sessão estava aberta.', 'No sessions were open.');
  if (total === 1) return t('1 sessão encerrada.', '1 session ended.');
  return t('{total} sessões encerradas.', '{total} sessions ended.', { total: inteiro(total) });
}

export function mensagemDesativar(operador) {
  return t(
    '{email} não consegue mais entrar no painel, e as sessões abertas dele são encerradas agora. Não há como reativar: se precisar do acesso de volta, crie um operador novo.',
    '{email} will lose access to the admin console immediately, and all open sessions will end. Create a new operator to restore access later.',
    { email: operador.email },
  );
}
