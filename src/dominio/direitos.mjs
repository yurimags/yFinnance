import { createHash, randomBytes } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { porTenant, retencaoVencida } from '../core/assinantes.mjs';
import { registrarAdmin } from './auditoria.mjs';

const erro = (mensagem, status = 403) => Object.assign(new Error(mensagem), { status });
const publico = p => ({ protocolo: p.protocolo, tipo: p.tipo, estado: p.estado,
  criada_em: p.criada_em, resolvida_em: p.resolvida_em });
const familia = usuario => {
  if (!usuario?.sub || !usuario?.fam) throw erro('Entre novamente para exercer seus direitos.', 401);
  return createHash('sha256').update(usuario.fam).digest('hex');
};
export function exigirCorpo(corpo, campo, valores) {
  if (!corpo || Array.isArray(corpo) || Object.keys(corpo).length !== 1 || !valores.includes(corpo[campo])) {
    throw erro('Pedido inválido. Escolha uma das opções apresentadas.', 400);
  }
  return corpo[campo];
}
async function pedidosDaSessao(registro, a, usuario) {
  return registro.todos(`select * from solicitacoes_direitos
    where assinante_id=$1 and usuario_id=$2 and familia_hash=$3 and suspensao_em=$4
    order by solicitacao_id desc`, [a.assinante_id, usuario.sub, familia(usuario), a.suspenso_em ?? '']);
}
export async function estado(registro, a, usuario) {
  const pedidos = a.suspenso_em ? await pedidosDaSessao(registro, a, usuario) : [];
  return { atendimento_necessario: Boolean(a.suspenso_em), exportacao_disponivel: !retencaoVencida(a),
    solicitacoes: pedidos.map(publico) };
}
export async function solicitar(registro, a, usuario, corpo) {
  const tipo = exigirCorpo(corpo, 'tipo', ['exportar', 'excluir']);
  const hash = familia(usuario);
  return transacao(registro, async b => {
    await b.um('select pg_advisory_xact_lock(hashtextextended($1,0))', ['direitos:' + a.tenant]);
    const atual = await porTenant(b, a.tenant);
    if (!atual) throw erro('Conta não encontrada.', 404);
    if (!atual.suspenso_em) throw erro('Você pode exercer este direito diretamente em Meus dados.', 400);
    if (tipo === 'exportar' && retencaoVencida(atual)) throw erro('O prazo de retenção dos dados terminou.', 410);
    const existente = (await pedidosDaSessao(b, atual, usuario)).find(p => p.tipo === tipo && p.estado !== 'recusada');
    if (existente) return publico(existente);
    const p = await b.um(`insert into solicitacoes_direitos
      (protocolo,assinante_id,usuario_id,familia_hash,tipo,suspensao_em,criada_em)
      values($1,$2,$3,$4,$5,$6,$7) returning *`,
    ['YFD-' + randomBytes(16).toString('hex'), atual.assinante_id, usuario.sub, hash, tipo, atual.suspenso_em, new Date().toISOString()]);
    return publico(p);
  });
}

/** Não modifica plano, suspensão, licença ou sessão. A autorização vale só para esta sessão e suspensão. */
export async function conferir(registro, a, usuario, tipo, protocolo = null) {
  familia(usuario);
  if (tipo === 'exportar' && retencaoVencida(a)) throw erro('O prazo de retenção dos dados terminou.', 410);
  if (!a.suspenso_em && !protocolo) return null;
  if (typeof protocolo !== 'string' || !/^YFD-[a-f0-9]{32}$/.test(protocolo)) {
    throw erro('Esta conta está sob revisão de segurança. Abra uma solicitação em Meus dados.');
  }
  const p = (await pedidosDaSessao(registro, a, usuario)).find(p => p.protocolo === protocolo);
  if (!p || p.tipo !== tipo || !['autorizada', 'concluida'].includes(p.estado)) {
    throw erro('A solicitação não está autorizada para esta sessão.');
  }
  return p;
}
export async function registrarEntrega(registro, pedido) {
  if (pedido?.estado === 'autorizada') await registro.executar(
    "update solicitacoes_direitos set estado='concluida' where solicitacao_id=$1 and estado='autorizada'", [pedido.solicitacao_id]);
}
export async function listar(registro) {
  const linhas = await registro.todos(`select d.*,a.tenant from solicitacoes_direitos d
    join assinantes a on a.assinante_id=d.assinante_id order by d.solicitacao_id desc limit 100`);
  return linhas.map(p => ({ ...publico(p), tenant: p.tenant, usuario_id: Number(p.usuario_id) }));
}
export async function resolver(registro, admin, protocolo, corpo) {
  const decisao = exigirCorpo(corpo, 'decisao', ['autorizar', 'recusar']);
  if (!/^YFD-[a-f0-9]{32}$/.test(String(protocolo))) throw erro('Solicitação não encontrada.', 404);
  return transacao(registro, async b => {
    const referencia = await b.um('select assinante_id from solicitacoes_direitos where protocolo=$1', [protocolo]);
    if (!referencia) throw erro('Solicitação não encontrada.', 404);
    // Mesma ordem da exclusão: assinante antes dos pedidos alcançados pela
    // cascata. Segurar pedido antes do assinante criaria espera circular.
    const a = await b.um('select * from assinantes where assinante_id=$1 for update', [referencia.assinante_id]);
    const p = await b.um('select * from solicitacoes_direitos where protocolo=$1 for update', [protocolo]);
    if (!p) throw erro('Solicitação não encontrada.', 404);
    if (!a || a.suspenso_em !== p.suspensao_em) throw erro('A situação da conta mudou. Atualize a lista.', 409);
    if (p.tipo === 'exportar' && retencaoVencida(a)) throw erro('O prazo de retenção dos dados terminou.', 410);
    const destino = decisao === 'autorizar' ? 'autorizada' : 'recusada';
    if (p.estado !== 'aberta') {
      if (p.estado === destino || (p.estado === 'concluida' && destino === 'autorizada')) return publico(p);
      throw erro('A solicitação já foi analisada.', 409);
    }
    const atualizado = await b.um(`update solicitacoes_direitos set estado=$1,resolvida_em=$2,admin_id=$3
      where solicitacao_id=$4 returning *`, [destino, new Date().toISOString(), admin.admin_id, p.solicitacao_id]);
    await registrarAdmin(b, { adminId: admin.admin_id, adminEmail: admin.email, acao: 'direitos:' + decisao,
      alvoTenant: a.tenant, antes: publico(p), depois: publico(atualizado) });
    return publico(atualizado);
  });
}
