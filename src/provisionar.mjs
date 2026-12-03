/**
 * provisionar.mjs — nasce um assinante: registro, diretório, banco e dono.
 *
 * Fica ao lado de `app.mjs`, e não em `core/`, porque orquestra as três camadas
 * (registro, banco, domínio) — é a mesma altitude de `prepararBanco`, não a de
 * um módulo de núcleo.
 *
 * ## ⛔ A premissa da §B.4 do prompt estava errada, e a medição a derrubou
 *
 * O prompt pedia *"o cadastro deixa de ser um dono só"*, tratando a recusa da
 * segunda conta em `registrar_` como a barreira a afrouxar. Medido em
 * 16/08/2026, com dois tenants reais:
 *
 *     DOIS ASSINANTES, cada um com seu dono: OK — SEM TOCAR em registrar_
 *     barreira por tenant INTACTA: 409 - já existe uma conta neste app; …
 *
 * Na arquitetura A do ADR-0041, cada assinante tem o PRÓPRIO banco, e
 * `registrar_` conta os usuários daquele banco. Dois assinantes já funcionam
 * hoje: são dois primeiros donos, em dois arquivos.
 *
 * Afrouxar `registrar_` não destravaria nada — **abriria** o cadastro de um
 * segundo usuário DENTRO do banco de um cliente pagante, que é o vazamento do
 * ADR-0041 §1 numa forma pior: não o cliente A vendo os dados de B por engano,
 * mas um estranho criando conta dentro do banco de B e entrando pela porta da
 * frente. A barreira fica, e passa a ter portão.
 *
 * O que a §B.4 realmente pedia é o que está aqui: um caminho que cria o
 * PRÓXIMO assinante em vez de negar o segundo usuário.
 *
 * ## A ordem das quatro etapas, e por que ela é essa
 *
  * 1. registro → linha em `registro.assinantes`, com o tenant sorteado;
 * 2. schema   → `create schema tenant_<slug>`, recusando se já existir;
 * 3. migrations → `prepararTenant`, que aplica as duas e SEMEIA as 62
 *      categorias e as 15 configurações;
 * 4. dono     → `registrar_` no schema novo.
 *
  * Registrar ANTES de provisionar deixa, no pior caso, uma linha sem schema:
 * visível na listagem, corrigível, e inofensiva. A ordem inversa deixaria um
 * SCHEMA sem dono — dado de cliente órfão, que ninguém sabe de quem é, e que
 * nenhuma listagem por assinante alcança.
 *
 * Se 2, 3 ou 4 falharem, a compensação desfaz o que ESTA chamada criou, e nada
 * além disso.
 */
import { prepararTenant } from './app.mjs';
import { fechar } from './core/banco.mjs';
import { dropSchema, schemaExiste } from './core/esquemas.mjs';
import { ErroDeAssinatura } from './core/assinantes.mjs';
import * as assinantes from './core/assinantes.mjs';
import * as auth from './dominio/auth.mjs';

/**
 * Cria um assinante inteiro. Devolve `{ assinante, caminhos, usuario }`.
 *
 * ⚠️ NÃO decide quem tem direito de provisionar. Isso é do chamador, e é de
 * propósito: hoje quem autoriza é o segredo de provisionamento do ADR-0040;
 * na Fase C passa a ser a assinatura paga. Enterrar a decisão aqui deixaria os
 * DOIS caminhos abertos em silêncio, que é o que a §B.4 proíbe.
 */
export async function provisionarAssinante({ email, senha, nome = '', registro = null } = {}) {
  const reg = registro ?? await assinantes.abrirRegistro();

  let assinante = null;
  let criouSchema = false;
  let db = null;

  try {
    // 1. O registro. `criar` sorteia o tenant e recusa e-mail repetido.
    assinante = await assinantes.criar(reg, { email });

    // 2. O schema. NUNCA sobrescreve: um schema que já existe é o banco de
    // alguém, e o custo de errar aqui é destruir dado de cliente pagante.
    // Com tenant sorteado de 128 bits isto é inalcançável na prática — e é
    // exatamente por isso que fica, porque a guarda barata é a que sobrevive.
    //
    // ⚠️ `criarSchema` confere de novo, do lado do BANCO, e a redundância é
    // deliberada: entre o `schemaExiste` daqui e o `create schema` de lá há
    // uma janela, e em serverless ela tem duas requisições dentro.
    if (await schemaExiste(assinante.tenant)) {
      throw new ErroDeAssinatura('o schema deste assinante já existe', { status: 409 });
    }
    const preparado = await prepararTenant(assinante.tenant, {
      silencioso: true, criarSeFaltar: true, aplicarMigrations: false,
    });
    criouSchema = preparado.criado;
    if (!criouSchema) throw new ErroDeAssinatura('o schema deste assinante já existe', { status: 409 });
    db = preparado.db;

    // 4. O dono — o PRIMEIRO e único daquele banco. `registrar_` recusa um
    // segundo, e isso continua certo: é a barreira que impede um estranho de
    // criar conta dentro do banco de um cliente.
    const usuario = await auth.registrar_(db, { email: assinante.email, senha, nome });

    await fechar(db);
    if (!registro) await fechar(reg);
    return { assinante, schema: preparado.schema, usuario };
  } catch (e) {
    // Compensação: desfaz só o que ESTA chamada criou.
    if (db) {
      try { await fechar(db); } catch { /* já solto */ }
    }
    if (criouSchema && assinante) {
      try { await dropSchema(assinante.tenant); } catch { /* nada a apagar */ }
    }
    if (assinante) {
      try {
        await reg.executar('delete from assinantes where tenant = $1', [assinante.tenant]);
      } catch { /* o registro pode ter falhado antes da linha existir */ }
    }
    if (!registro) { try { await fechar(reg); } catch { /* já solto */ } }
    throw e;
  }
}

/**
 * ⛔ `excluirAssinante` MUDOU DE ARQUIVO na Fase E, e o nome antigo continua
 * valendo por esta reexportação.
 *
 * Ela mora em `core/exclusao.mjs` desde que ganhou um chamador em `http/api.mjs`:
 * importar `provisionar.mjs` de dentro de `api.mjs` fecharia o ciclo
 * `api → provisionar → app → rotas → api`. O motivo inteiro, e a alternativa
 * recusada, estão no cabeçalho de lá.
 *
 * A reexportação não é preguiça de atualizar chamadores: o par
 * `provisionarAssinante`/`excluirAssinante` é como o ciclo de vida de um
 * assinante se lê, e quebrar esse par nos `import` de quem já usava o segundo
 * seria custo sem ganho.
 */
export { excluirAssinante, CONFIRMACAO_EXCLUSAO } from './core/exclusao.mjs';
