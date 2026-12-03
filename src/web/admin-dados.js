/**
 * admin-dados.js — as regras puras da lista de operadores.
 *
 * Espelham as duas recusas de `dominio/admin.mjs#desativar`: ninguém desativa a
 * si mesmo e o último operador ativo fica. O servidor continua decidindo; aqui
 * só se evita oferecer um botão que ele vai recusar.
 *
 * `admin_id` é número na resposta, mas a comparação usa `Number()` dos dois
 * lados para não depender disso. `ativo` chega 0/1.
 */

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
  if (total === 0) return 'Nenhuma sessão estava aberta.';
  return total === 1 ? '1 sessão encerrada.' : `${total} sessões encerradas.`;
}

export function mensagemDesativar(operador) {
  return `${operador.email} não consegue mais entrar no painel, e as sessões abertas dele são encerradas agora.`
    + ' Não há como reativar: se precisar do acesso de volta, crie um operador novo.';
}
