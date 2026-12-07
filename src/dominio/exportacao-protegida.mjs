import { montarExportacao } from '../core/backup.mjs';
import { comCicloTenant } from '../core/ciclo-tenant.mjs';
import { porTenant, retencaoVencida, temAcesso } from '../core/assinantes.mjs';
import { sessaoDeAccessAtiva } from './auth.mjs';
import * as direitos from './direitos.mjs';

const recusar = (mensagem, status) => { throw Object.assign(new Error(mensagem), { status }); };

/** A leitura em memória não autoriza a entrega depois de suspensão/logout. */
export async function exportarProtegido({ db, ctx, usuario, modo = 'normal', protocolo = null }) {
  const comAssinante = Boolean(ctx.registro && ctx.assinante && ctx.tenant);
  const conferir = async () => {
    const a = comAssinante ? await porTenant(ctx.registro, ctx.tenant) : null;
    if (comAssinante && !a) recusar('Conta não encontrada.', 404);
    if (modo === 'direitos') {
      if (!a) recusar('Conta não encontrada.', 404);
      return direitos.conferir(ctx.registro, a, usuario, 'exportar', protocolo);
    }
    // O protocolo de segurança só autoriza o endpoint de direitos. Os dois
    // endpoints legados continuam obedecendo à sua política original.
    if (a?.suspenso_em) recusar('Esta conta está sob revisão de segurança. Use Meus dados.', 403);
    if (a && modo === 'retencao') {
      if (a.estado !== 'cancelada') recusar('Esta exportação é só para conta cancelada durante a retenção.', 403);
      if (retencaoVencida(a)) recusar('O prazo de retenção dos dados terminou.', 410);
    } else if (a && !temAcesso(a)) recusar('O acesso a esta exportação não está disponível. Use Meus dados.', 402);
    return null;
  };
  const executar = async () => {
    await conferir();
    const dados = await montarExportacao(db);
    // Cada consulta libera o empréstimo do runtime antes de alcançar outro
    // schema. Não há conexão do registro retida enquanto o tenant é lido.
    const pedido = await conferir();
    if (!await sessaoDeAccessAtiva(db, usuario)) recusar('Sessão encerrada; entre de novo.', 401);
    if (modo === 'direitos') await direitos.registrarEntrega(ctx.registro, pedido);
    return dados;
  };
  // O modo de um tenant sem registro também pode coordenar seu schema, mas
  // não inventa uma linha de assinatura nem passa a exigir registro global.
  const tenant = ctx.tenant ?? (db.schema?.startsWith('tenant_') ? db.schema.slice(7) : null);
  return tenant ? comCicloTenant(tenant, executar) : executar();
}
