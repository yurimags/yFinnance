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
 * ## Por que o banco nasce aqui, e não no webhook
 *
 * O webhook cria só o REGISTRO. O diretório e o `financas.db` nascem na primeira
 * requisição do assinante — preguiçosamente, e só para tenant que **já está no
 * registro**. As duas razões:
 *
 *   1. provisionar disco a partir do webhook faria o volume crescer com quem
 *      pagou e nunca usou, e faria a entrega do evento depender de I/O de disco,
 *      que é o oposto de *"responda rápido"*;
 *   2. um caminho só. Criar em dois lugares daria duas versões de "como nasce um
 *      banco de assinante", e elas divergiriam na primeira migration nova.
 */
import { HOSPEDADO } from '../core/modo.mjs';
import { caminhosDoTenant, raizDosTenants, validarTenant, FORMA_TENANT, ErroDeTenant } from '../core/tenant.mjs';
import { fechar } from '../core/db.mjs';
import * as assinantes from '../core/assinantes.mjs';

export class ErroDeAssinante extends Error {
  constructor(mensagem, { status = 404 } = {}) {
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
 * Mantém um cache de bancos abertos por tenant. O cache não é otimização
 * gratuita: `prepararBanco` roda migrations e `integrity_check`, e fazer isso a
 * cada requisição transformaria toda leitura numa abertura de arquivo.
 *
 * ⚠️ Ele NÃO tem despejo por tempo nem teto de tamanho, e isso é uma limitação
 * DECLARADA, não um esquecimento: com N assinantes ativos, são N descritores de
 * arquivo abertos. É item da Fase D (`§6.7`, desempenho com N tenants), e o
 * número em que isso dói ainda **não foi medido**.
 */
export function criarResolvedor({ dirDados, dominio, registro, preparar }) {
  if (!dirDados) throw new ErroDeAssinante('o resolvedor exige o diretório de dados', { status: 500 });
  if (!dominio) throw new ErroDeAssinante('o resolvedor exige o domínio dos assinantes', { status: 500 });
  if (!registro) throw new ErroDeAssinante('o resolvedor exige o registro de assinantes', { status: 500 });
  if (typeof preparar !== 'function') throw new ErroDeAssinante('o resolvedor exige `preparar`', { status: 500 });

  const raiz = raizDosTenants(dirDados);
  const abertos = new Map();

  return {
    dominio,
    raiz,
    /**
     * O diretório de dados de onde `raiz` foi derivada.
     *
     * Exposto na Fase E porque a exclusão a pedido do titular precisa dele:
     * `excluirAssinante` recebe `dirDados` e deriva a raiz por si, e reconstruí-lo
     * a partir de `raiz` (um `path.dirname`, ou pior, um `replace`) seria a
     * segunda implementação de `raizDosTenants` — invertida, e errada na primeira
     * vez que aquela função mudasse.
     */
    dirDados,

    /** Quantos bancos de assinante estão abertos agora. Para teste e diagnóstico. */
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
    resolver(host) {
      const tenant = subdominioDe(host, dominio);
      if (tenant === null) return null;

      // Segunda conferência da forma, depois de já ter passado pelo regex.
      // Redundância deliberada, no ponto em que o erro custa caro — mesma
      // disciplina do confinamento em `caminhosDoTenant`.
      validarTenant(tenant);

      const assinante = assinantes.porTenant(registro, tenant);
      if (!assinante) {
        // ⛔ Sem fallback. O erro NÃO ecoa o identificador: ele vem do cliente,
        // e devolvê-lo seria refletor de conteúdo (mesma regra de `ErroDeTenant`).
        throw new ErroDeAssinante('não existe assinante para este endereço');
      }

      let preparado = abertos.get(tenant);
      if (!preparado) {
        const caminhos = caminhosDoTenant(tenant, raiz);
        preparado = preparar({
          caminhoBanco: caminhos.caminhoBanco,
          dirBackups: caminhos.dirBackups,
          dirImportar: caminhos.dirImportar,
          dirAnexos: caminhos.dirAnexos,
          silencioso: true,
        });
        abertos.set(tenant, preparado);
      }

      return { tenant, assinante, preparado };
    },

    /**
     * Fecha e DESPEJA do cache o banco de UM assinante. Devolve se havia algo.
     *
     * ⛔ Existe porque a exclusão a pedido do titular (Fase E §5.2) apaga o
     * diretório de quem está fazendo a requisição — e o banco dele está aberto
     * neste cache, aberto por esta mesma requisição. Sem o despejo:
     *
     *   1. no Windows o `rmSync` falha com `EBUSY`/`EPERM`, porque o arquivo tem
     *      handle aberto. O sintoma seria uma exclusão que responde erro depois
     *      de já ter apagado parte do diretório;
     *   2. em Linux o `rmSync` passa, e sobra uma conexão viva apontando para um
     *      inode sem nome. A próxima escrita dela não dá erro nenhum e não
     *      persiste em lugar nenhum — pior que falhar.
     *
     * ⚠️ NÃO é o despejo por pressão de memória do ADR-0045 §4, que continua não
     * existindo. Este é dirigido por evento — "este assinante deixou de existir"
     * —, e não por tamanho: nunca fecha um banco que alguém esteja usando, porque
     * quem o chama acabou de destruir o dono dele.
     */
    fecharTenant(tenant) {
      const preparado = abertos.get(tenant);
      if (!preparado) return false;
      abertos.delete(tenant);
      try {
        fechar(preparado.db);
      } catch {
        // já fechado — o despejo do cache é o que importa, e ele já aconteceu
      }
      return true;
    },

    /** Fecha todos os bancos abertos. Chamado no encerramento por sinal. */
    fecharTudo() {
      for (const [tenant, preparado] of abertos) {
        try {
          fechar(preparado.db);
        } catch {
          // já fechado
        }
        abertos.delete(tenant);
      }
    },
  };
}

export { ErroDeTenant, HOSPEDADO };
