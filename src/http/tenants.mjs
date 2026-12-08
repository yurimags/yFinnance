/**
 * tenants.mjs — de qual assinante é esta requisição.
 *
 * Executa o ADR-0041 §7.3: **subdomínio por assinante**, `alice.yfinnance.app`.
 *
 * ⛔ ESTE ARQUIVO FALHA FECHADO, e o custo de errar aqui é o pior deste projeto:
 * servir o banco de outra pessoa com 200 e cara de resposta legítima. Por isso
 * não existe `?? padrão` em ponto nenhum. Host sem subdomínio, subdomínio fora
 * da forma, ou subdomínio que não é assinante de ninguém são **erro**, nunca
 * fallback para "o banco principal".
 *
 * ## A autorização NÃO vem do nome
 *
 * Apontar o `Host` para o domínio de outro cliente não dá acesso a nada: quem
 * autoriza é o access token, e ele é vinculado a **um** assinante desde a Fase B
 * (§7.1 do ADR-0041, `emitirAccess`). O subdomínio diz *qual banco abrir*; o
 * token diz *se pode*. Confundir as duas coisas seria repetir o defeito que a
 * `B.1b` corrigiu, um andar acima.
 *
 * ## Por que o schema nasce aqui, e não no webhook
 *
 * O webhook cria só o REGISTRO. O SCHEMA do assinante nasce na primeira
 * requisição dele — preguiçosamente, e só para tenant que **já está no
 * registro**. As duas razões:
 *
 *   1. provisionar a partir do webhook faria o banco crescer com quem pagou e
 *      nunca usou, e faria a entrega do evento depender de DDL, que é o oposto
 *      de *"responda rápido"*;
 *   2. um caminho só. Criar em dois lugares daria duas versões de "como nasce o
 *      banco de um assinante", e elas divergiriam na primeira migration nova.
 *
 * ## ⚠️ O que a migração para Postgres mudou aqui, e é MUITO
 *
 * Um assinante era um DIRETÓRIO com um arquivo `.db` dentro; passou a ser um
 * SCHEMA. Sumiram `dirDados`, `raiz` e `caminhosDoTenant` — não há caminho.
 *
 * ⛔ E o `resolver` virou **async**: ele consulta o registro no banco e, na
 * primeira vez, cria e migra o schema. Quem chama precisa de `await`.
 */
import { HOSPEDADO } from '../core/modo.mjs';
import { validarTenant, FORMA_TENANT, ErroDeTenant } from '../core/tenant.mjs';
import { fechar } from '../core/banco.mjs';
import * as assinantes from '../core/assinantes.mjs';
import { comCicloTenant } from '../core/ciclo-tenant.mjs';
import { schemaExiste } from '../core/esquemas.mjs';

export class ErroDeAssinante extends Error {
  constructor(mensagem = 'não existe assinante para este endereço', { status = 404 } = {}) {
    super(mensagem);
    this.name = 'ErroDeAssinante';
    this.status = status;
  }
}

/**
 * Normaliza o `Host`: minúsculas, sem porta, sem colchetes de IPv6.
 *
 * A porta é retirada porque o proxy da plataforma às vezes a inclui e às vezes
 * não — `hostsPermitidosHospedado` já trata as duas formas pelo mesmo motivo.
 */
export function hostSemPorta(host) {
  const limpo = String(host ?? '').trim().toLowerCase();
  if (limpo.startsWith('[')) return limpo.slice(0, limpo.indexOf(']') + 1);
  const i = limpo.lastIndexOf(':');
  return i > 0 ? limpo.slice(0, i) : limpo;
}

/**
 * O subdomínio de assinante contido num `Host`, ou `null`.
 *
 * ⛔ A FORMA é declarada, e não um curinga. `<forma-de-tenant>.<domínio>`, com
 * exatamente um rótulo antes do domínio — `a.b.yfinnance.app` **não** casa. Um
 * curinga frouxo aqui reabriria a camada 3 (anti DNS rebinding) para qualquer
 * coisa terminada no domínio, e a camada 3 é o que impede um nome estranho de
 * resolver para este servidor.
 *
 * ⚠️ A CAIXA É NORMALIZADA AQUI, ao contrário de `validarTenant` (ADR-0059 §5).
 *
 * `hostSemPorta` faz `toLowerCase()`, e portanto `Alice.yfinnance.app` **vira**
 * `alice` — um `Host: TCE539….yf.local` resolve com 200. O comentário antigo
 * afirmava o oposto — que a caixa era recusada, e nunca dobrada — e a afirmação
 * era falsa: uma garantia escrita que o código não dava, que é pior que garantia
 * nenhuma, porque alguém a usa como premissa depois.
 *
 * E normalizar é o comportamento CERTO, não um descuido tolerado: nome de DNS
 * é insensível à caixa (RFC 4343), então `Alice.` e `alice.` são o MESMO nome
 * para todo resolvedor do mundo. Fazê-los abrir bancos diferentes é que criaria
 * dois assinantes onde o DNS enxerga um. Note a assimetria com `validarTenant`,
 * que recusa maiúscula no IDENTIFICADOR: ali a caixa vira nome de DIRETÓRIO, e
 * dobrar `Alice` em `alice` num sistema de arquivos sensível à caixa daria dois
 * diretórios para o mesmo assinante. Host normaliza; identificador não.
 *
 * ⛔ O que continua NÃO sendo normalizado é a FORMA: depois de baixar a caixa, o
 * rótulo ainda passa por `FORMA_TENANT`, e o que não casa é `null`.
 */
export function subdominioDe(host, dominio) {
  const base = String(dominio ?? '').trim().toLowerCase();
  if (!base) return null;

  const alvo = hostSemPorta(host);
  const sufixo = `.${base}`;
  if (!alvo.endsWith(sufixo)) return null;

  const rotulo = alvo.slice(0, -sufixo.length);
  if (!rotulo || rotulo.includes('.')) return null;
  if (!FORMA_TENANT.test(rotulo)) return null;
  return rotulo;
}

/**
 * Os hosts que a camada 3 aceita, incluindo a FORMA do subdomínio.
 *
 * Devolve um predicado em vez de um `Set` porque a forma do subdomínio é uma
 * família infinita — 128 bits de identificador. O predicado é estreito: ou o
 * host está na lista fixa, ou casa `<forma-de-tenant>.<domínio>` exatamente.
 */
export function aceitaHost(host, { hosts = [], dominio = null, permitidos = null } = {}) {
  const alvo = String(host ?? '').trim().toLowerCase();
  if (permitidos?.has(alvo)) return true;
  if (hosts.map((h) => h.toLowerCase()).includes(hostSemPorta(alvo))) return true;
  return dominio !== null && subdominioDe(alvo, dominio) !== null;
}

/**
 * O resolvedor: `Host` → `{ tenant, assinante, preparado }`.
 *
 * Mantém um cache de handles por tenant. O cache não é otimização gratuita:
 * `prepararTenant` consulta o histórico de migrations, e fazer isso a cada
 * requisição custaria uma ida de rede a mais em toda leitura.
 *
 * ## ⚠️ O TETO DO CACHE DEIXOU DE SER UM PROBLEMA, e vale registrar por quê
 *
 * Em SQLite, cada entrada deste cache era um DESCRITOR DE ARQUIVO aberto, e o
 * cache sem despejo tinha um limite real e não medido: `ulimit -n` do container.
 * O `docs/promocao-live.md §7` mandava medir isso em Linux antes de decidir uma
 * política de despejo, e a medição nunca aconteceu.
 *
 * ⛔ Em Postgres, uma entrada é um par (schema, pool) — **não é conexão**. O
 * cabeçalho de `core/banco.mjs` diz isso no próprio desenho: o pool existe
 * justamente para que N handles compartilhem M conexões. Mil assinantes no
 * cache são mil objetos pequenos e o MESMO punhado de conexões, limitado por
 * `YF_PG_POOL_MAX`.
 *
 * ⚠️ O que passa a ser o teto real é `max_connections` do Postgres, e ele já é
 * governado pelo pool — não por este cache. A política de despejo por pressão
 * (ADR-0045 §4) fica sem motivo para existir, e o item da §7 do checklist de
 * promoção sai com ela.
 */
export function criarResolvedor({ dominio = null, origemCadastro = null, hostsCadastroAlternativos = [],
  assinanteLegado = null, registro, preparar, verificarExistente = null }) {
  if (!dominio && !origemCadastro) throw new ErroDeAssinante('o resolvedor exige o domínio dos assinantes', { status: 500 });
  if (!registro) throw new ErroDeAssinante('o resolvedor exige o registro de assinantes', { status: 500 });
  if (typeof preparar !== 'function') throw new ErroDeAssinante('o resolvedor exige `preparar`', { status: 500 });
  if (verificarExistente !== null && typeof verificarExistente !== 'function') throw new ErroDeAssinante('verificação de tenant inválida', { status: 500 });
  if (assinanteLegado) validarTenant(assinanteLegado);

  const abertos = new Map();

  return {
    dominio,
    origemCadastro,
    hostsCadastroAlternativos,
    assinanteLegado,

    /** Quantos handles de assinante estão em cache agora. Para teste e diagnóstico. */
    get abertos() {
      return abertos.size;
    },

    /**
     * `null` quando o host não traz subdomínio de assinante — é o domínio raiz,
     * e quem responde ali são as rotas de plataforma. **Nunca** um default.
     */
    tenantDoHost(host) {
      return subdominioDe(host, dominio);
    },

    /**
     * Resolve, ou lança. Lançar é o comportamento certo: um `Host` que parece
     * de assinante e não é de ninguém é ou erro de DNS, ou tentativa — e as
     * duas merecem 404, não o banco de outra pessoa.
     */
    async resolverChatVinculado(tenant) {
      validarTenant(tenant);
      return this.resolver(origemCadastro ? null : tenant + '.' + dominio, tenant);
    },

    async resolver(host, tenantNaRota = null) {
      const tenant = origemCadastro ? tenantNaRota : subdominioDe(host, dominio);
      if (tenant === null) return null;

      // Segunda conferência da forma, depois de já ter passado pelo regex.
      // Redundância deliberada, no ponto em que o erro custa caro — a terceira
      // é `util.slug_valido`, no banco.
      validarTenant(tenant);

      let assinante = await assinantes.porTenant(registro, tenant);
      if (!assinante) {
        // ⛔ Sem fallback. O erro NÃO ecoa o identificador: ele vem do cliente,
        // e devolvê-lo seria refletor de conteúdo (mesma regra de `ErroDeTenant`).
        throw new ErroDeAssinante();
      }

      let preparado = abertos.get(tenant);
      if (!preparado) {
        /**
         * ⛔ A PROMESSA vai para o cache, não o resultado.
         *
         * Numa função serverless, duas requisições do MESMO assinante chegam
         * concorrentes na primeira vez. Guardando só o resultado, as duas veriam
         * o cache vazio e as duas chamariam `preparar` — que cria schema. A
         * segunda receberia `duplicate_schema` e viraria 500 para um cliente que
         * não fez nada de errado.
         *
         * ⚠️ E se `preparar` falhar, a promessa sai do cache: um erro
         * transitório não pode fixar o assinante em erro até a instância morrer.
         */
        const reler = async () => {
          // A primeira leitura pode anteceder uma exclusão que aguardou o lock.
          // Sem esta releitura, criarSeFaltar ressuscitaria o schema apagado.
          assinante = await assinantes.porTenant(registro, tenant);
          if (!assinante) throw new ErroDeAssinante();
        };
        const abrirNoCiclo = async () => {
          for (;;) {
            if (verificarExistente) {
              const existente = await comCicloTenant(tenant, async () => {
                await reler();
                if (!await schemaExiste(tenant)) return { ausente: true };
                return { preparado: await verificarExistente({ tenant, silencioso: true }) };
              }, { compartilhado: true });
              if (!existente.ausente) return existente.preparado;
            }
            const novo = await comCicloTenant(tenant, async () => {
              await reler();
              // Outra instância pode ter provisionado enquanto esta aguardava.
              // Não valida sob exclusivo nem promove uma trava compartilhada.
              if (verificarExistente && await schemaExiste(tenant)) return { repetir: true };
              return { preparado: await preparar({ tenant, silencioso: true }) };
            });
            if (!novo.repetir) return novo.preparado;
          }
        };
        preparado = abrirNoCiclo(); // await-ok: promessa compartilhada no cache, aguardada ao retornar e retirada em falha.
        abertos.set(tenant, preparado);
        preparado.catch?.(() => { if (abertos.get(tenant) === preparado) abertos.delete(tenant); });
      }

      return { tenant, assinante, preparado: await preparado };
    },

    /**
     * Fecha e DESPEJA do cache o banco de UM assinante. Devolve se havia algo.
     *
     * ⛔ Existe porque a exclusão a pedido do titular (Fase E §5.2) derruba o
     * SCHEMA de quem está fazendo a requisição — e o handle dele está neste
     * cache, posto aqui por esta mesma requisição.
     *
     * ⚠️ O SINTOMA MUDOU com o Postgres, e ficou mais traiçoeiro. Em SQLite, um
     * handle sobrevivente segurava um arquivo: no Windows o `rmSync` falhava com
     * `EBUSY` e o erro aparecia. Agora um handle sobrevivente é só um par
     * (schema, pool), e o schema já não existe — a próxima consulta dele falha
     * com `relation … does not exist`, um erro genérico de SQL, LONGE da causa.
     * O despejo é o que impede esse erro de existir.
     *
     * ⚠️ NÃO é o despejo por pressão do ADR-0045 §4 — que deixou de fazer
     * sentido, ver o cabeçalho de `criarResolvedor`. Este é dirigido por evento:
     * "este assinante deixou de existir".
     */
    async fecharTenant(tenant) {
      const preparado = abertos.get(tenant);
      if (!preparado) return false;
      abertos.delete(tenant);
      try {
        await fechar((await preparado).db);
      } catch {
        // já solto — o despejo do cache é o que importa, e ele já aconteceu
      }
      return true;
    },

    /** Solta todos os handles. Chamado no encerramento por sinal. */
    async fecharTudo() {
      for (const [tenant, preparado] of abertos) {
        try {
          await fechar((await preparado).db);
        } catch {
          // já solto
        }
        abertos.delete(tenant);
      }
    },
  };
}

export { ErroDeTenant, HOSPEDADO };
