/**
 * exclusao.mjs — apagar um assinante: o diretório e a linha do registro.
 *
 * ## Por que ela saiu de `provisionar.mjs` na Fase E
 *
 * Ela nasceu lá, ao lado de `provisionarAssinante`, e a vizinhança fazia sentido:
 * são as duas pontas do ciclo de vida de um assinante. O que mudou não foi a
 * altitude dela — foi ganhar um chamador em `http/api.mjs` (a exclusão a pedido
 * do titular, §5.2 da Fase E).
 *
 * `provisionar.mjs` importa `prepararBanco` de `app.mjs`, e `app.mjs` importa
 * `http/rotas.mjs`, que importa `http/api.mjs`. Importar `provisionar.mjs` de
 * dentro de `api.mjs` fecharia o ciclo `api → provisionar → app → rotas → api`.
 * ESM tolera ciclo; este projeto não, e a razão é concreta: um ciclo com efeito
 * de topo (`rotas.mjs` chama `compilarRotas()` na carga) quebra pela ORDEM de
 * avaliação, com um erro que aponta para o módulo errado.
 *
 * ⚠️ A alternativa considerada e recusada foi injetar a função pelo `ctx`, como
 * `buscarStripe`. Ela é boa para FRONTEIRA (o `fetch` do Stripe, que o teste
 * precisa dublar) e ruim aqui: um servidor montado sem a injeção responderia
 * **404** na rota de exclusão, silenciosamente, e 404 é indistinguível de "este
 * app não tem assinantes". Seria a armadilha 4 na rota mais destrutiva do app.
 *
 * ⛔ `excluirAssinante` nunca usou `prepararBanco`, `dominio/` nem `http/` — só
 * `fs`, `core/tenant.mjs` e `core/assinantes.mjs`. Ela sempre pertenceu a `core/`;
 * o que a mantinha fora era só a vizinhança. `provisionar.mjs` a REEXPORTA, e é
 * de propósito: o nome antigo continua valendo para quem já o importava.
 */
import { abrir, fechar, transacao } from './banco.mjs';
import { dropSchema, schemaExiste } from './esquemas.mjs';
import { ErroDeAssinatura } from './assinantes.mjs';
import * as assinantes from './assinantes.mjs';
import { poolProvisionamento } from './conexao.mjs';
import { comCicloTenant } from './ciclo-tenant.mjs';
import { ErroDeTenant } from './tenant.mjs';

/**
 * A frase que a exclusão A PEDIDO exige no corpo da requisição.
 *
 * ⛔ Vive aqui, e não no manipulador, porque ela é parte do CONTRATO da operação
 * destrutiva — não da forma de expor. É comparada literal e sem normalização de
 * caixa: aceitar `apagar minha conta` faria a barreira anti-acidente depender de
 * quem digitou, e uma barreira que perdoa não é barreira.
 */
export const CONFIRMACAO_EXCLUSAO = 'APAGAR MINHA CONTA';

/**
 * A frase que a exclusão pela LINHA DE COMANDO exige do operador (ADR-0048).
 *
 * ⛔ É outra frase, e a diferença é o ponto. `APAGAR MINHA CONTA` é dita pelo
 * titular sobre a própria conta; um operador que a digita está afirmando algo
 * falso, e uma frase que se lê falsa é uma frase que se cola sem ler. Pior: ela
 * está na documentação da rota e em qualquer registro de suporte — ou seja, é
 * uma frase que CIRCULA, e reaproveitá-la faria a barreira do comando destrutivo
 * depender de um texto público.
 *
 * `tests/exclusao-manual.test.mjs` crava que as duas são DIFERENTES: colapsá-las
 * numa só reprova a suíte.
 */
export const CONFIRMACAO_EXCLUSAO_OPERADOR = 'APAGAR A CONTA DESTE ASSINANTE';

/**
 * O que uma exclusão APAGARIA, sem apagar nada (ADR-0048).
 *
 * Existe para que a ferramenta de linha de comando possa ter modo SECO de
 * verdade — um "seco" que chamasse `excluirAssinante` e desfizesse depois não
 * seria seco, seria uma exclusão com sorte.
 *
 * ⛔ NÃO devolve o e-mail, e a ausência é decisão: o relatório desta função é
 * feito para ir ao stdout de um operador e daí para um sistema de chamados. A
 * `D.7` tirou o e-mail do dono do log e `tests/observabilidade.test.mjs` reprova
 * se ele voltar; devolvê-lo aqui seria a mesma regressão por outra porta. Quem
 * identifica o alvo é o `tenant`, que é o que o comando recebe.
 *
 * ⚠️ `existeNoDisco: false` com `noRegistro: true` é o estado que
 * `contarAssinantes` chama de `semDiretorio` — vale apagar a linha mesmo assim,
 * e o relatório o diz em vez de fingir que está tudo normal.
 */
export async function descreverExclusao(tenant, { agora = new Date(), registro = null } = {}) {
  const reg = registro ?? await assinantes.abrirRegistro();

  try {
    const a = await assinantes.porTenant(reg, tenant);
    if (!a) return { tenant, noRegistro: false, existeNoBanco: false };

    return {
      tenant: a.tenant,
      noRegistro: true,
      estado: a.estado,
      retencaoVencida: assinantes.retencaoVencida(a, { agora }),
      /**
       * ⛔ `schema` no lugar de `diretorio`, e `existeNoBanco` no lugar de
       * `existeNoDisco`. Os nomes mudaram porque a COISA mudou: um assinante
       * não é mais uma pasta. Manter o nome antigo faria o relatório de uma
       * operação destrutiva descrever um objeto que não existe.
       */
      schema: `tenant_${a.tenant}`,
      existeNoBanco: await schemaExiste(a.tenant),
    };
  } finally {
    if (!registro) { try { await fechar(reg); } catch { /* já solto */ } }
  }
}

/**
 * Apaga um assinante — dados e registro.
 *
 * ⛔ Recusa enquanto a retenção do ADR-0041 §5 não venceu. Os 90 dias existem
 * para que o titular possa exportar, e apagar antes disso é perda de dado de
 * cliente sem volta. `forcar` é a exclusão A PEDIDO do titular, que é direito
 * dele e não passa pelo prazo.
 *
 * ⚠️ O diretório sai ANTES da linha do registro. Na ordem inversa, uma falha no
 * meio deixaria um diretório sem dono — dado de cliente que ninguém consegue
 * associar a ninguém, e que nenhuma listagem por assinante encontra. É a mesma
 * disciplina de apagar dependentes antes do dono. `contarAssinantes` chama esse
 * resíduo de `diretoriosOrfaos` e o acusa, justamente porque ele é o único estado
 * em que existe dado que nenhuma listagem alcança.
 */
export async function excluirAssinante(tenant, { agora = new Date(), forcar = false, registro = null } = {}) {
  const reg = registro ?? await assinantes.abrirRegistro();

  try {
    // A conexão privilegiada é distinta da transação de cobrança do chamador.
    // DDL e registro precisam do mesmo commit; nunca tentamos reemprestar o
    // único cliente do runtime enquanto ele segura o lock do cliente Stripe.
    const privilegiado = abrir(reg.schema, { pool: poolProvisionamento() });
    return await comCicloTenant(tenant, () => transacao(privilegiado, async (b) => {
    const a = await assinantes.porTenant(b, tenant);
    if (!a) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });

    if (!forcar && !assinantes.retencaoVencida(a, { agora })) {
      throw new ErroDeAssinatura(
        `a retenção de ${assinantes.RETENCAO_DIAS} dias ainda não venceu; use a exclusão a pedido do titular`,
        { status: 409 },
      );
    }

    // ⛔ A ORDEM É SAGRADA e não muda com o Postgres: os DADOS do assinante
    // saem primeiro, a linha do registro depois. Ver o cabeçalho da função.
    const schema = await dropSchema(a.tenant, { banco: b });
    await b.executar('delete from assinantes where tenant = $1', [a.tenant]);

    return { tenant: a.tenant, email: a.email, schema };
    }));
  } catch (e) {
    // A exclusão preserva o contrato 404 para identificadores que não podem
    // designar um assinante. A validação continua ocorrendo antes de DDL.
    if (e instanceof ErroDeTenant) throw new ErroDeAssinatura('assinante não encontrado', { status: 404 });
    throw e;
  } finally {
    if (!registro) { try { await fechar(reg); } catch { /* já solto */ } }
  }
}
