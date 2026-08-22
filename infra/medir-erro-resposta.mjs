/**
 * Mede se o caminho absoluto do volume sai no corpo quando a rota FALHA.
 *
 * ## O buraco que esta ferramenta fecha
 *
 * A Fase F cravou o corpo de erro (ADR-0048), e deixou **um** caso de rota real
 * com disco quebrado: `POST /api/exportar`, em `tests/vazamento-erro.test.mjs`.
 * A varredura da Fase G a K cobriu o lado do SUCESSO de dezenas de rotas e
 * nunca perguntou o lado do erro de nenhuma outra. "Um `catch` só, logo está
 * tudo coberto" é a hipótese razoável — e foi exatamente a hipótese razoável
 * sobre o caminho de sucesso que a Fase G descobriu estar errada.
 *
 * ## ⚠️ O denominador NÃO é 75, e a diferença importa
 *
 * O prompt da Fase L §4.A dizia "74 das 75 chamadas nunca tiveram o lado 'e se
 * o disco falhar aqui' medido", o que sugere 75 rotas capazes de erro de `fs`.
 * Medido em 19/08/2026 com `infra/medir-alcance-fs.mjs`: **16 das 91 rotas
 * alcançam `fs`**. As outras 75 não têm "e se o disco falhar aqui" — elas não
 * tocam o disco. Varrê-las com o disco quebrado mediria o nada e devolveria uma
 * cobertura inflada de graça. O denominador honesto é 16, e a Fase F já cobria
 * 1 dele.
 *
 * A lista das 16 é IMPORTADA de `medir-alcance-fs.mjs`, nunca copiada: uma
 * segunda lista escrita à mão para o mesmo conjunto envelheceria calada
 * (armadilha 24), e a rota nova que passasse a tocar `fs` entraria lá e não
 * aqui.
 *
 * ## Como o erro é produzido
 *
 * Pelo mesmo mecanismo que `tests/vazamento-erro.test.mjs` já usa e que já está
 * provado neste SO: os diretórios do volume viram ARQUIVOS. O `mkdirSync` de
 * `garantirDiretorio` esbarra num arquivo e lança um erro de `fs` REAL, com o
 * caminho absoluto dentro da própria mensagem. Não é `fs` monkeypatchado nem
 * erro fabricado — é o disco realmente recusando a operação.
 *
 * ## O que esta ferramenta NÃO pega (armadilha 25)
 *
 *   - rota que alcança `fs` por caminho que a quebra dos três diretórios não
 *     atinge (o arquivo do BANCO, por exemplo, que segue íntegro de propósito —
 *     quebrá-lo derrubaria a resolução de tenant antes de qualquer rota);
 *   - `e.cause` e `e.stack`, que este app nunca serializou;
 *   - o lado do SUCESSO, que é de `medir-caminhos-resposta.mjs`.
 *
 * ## ⛔ QUAL MUNDO ELE AINDA MEDE, depois do Postgres (Fase Q, passo Q.3)
 *
 * A pergunta continua sendo a mesma — *o caminho absoluto do servidor sai no
 * corpo de erro?* — e o mundo em que ela faz sentido ENCOLHEU. Dizer isto aqui
 * é obrigatório: um medidor que passasse por não ter mais o que medir seria
 * pior que medidor nenhum, porque continuaria imprimindo "0 vazam".
 *
 *   · **numa função do Vercel não há volume.** Essa metade da pergunta deixou
 *     de existir, e nenhuma linha aqui finge o contrário;
 *   · **no caminho do OPERADOR ainda há disco.** `DIR_IMPORTAR_PADRAO` e
 *     `DIR_ANEXOS_PADRAO` continuam em `src/app.mjs`, o contexto continua
 *     carregando `dirImportar` e `dirAnexos`, e backup/exportação/restauração
 *     escrevem arquivo de verdade. É esse mundo que segue medido;
 *   · **eram TRÊS diretórios por assinante, e são DOIS.** `dirBackups` saiu do
 *     contexto preparado quando o backup virou dump lógico escrito onde o
 *     operador mandar. Um medidor que continuasse quebrando
 *     `preparado.dirBackups` quebraria `undefined` e passaria sem medir nada.
 *     A lista vive em `DIRS_DO_VOLUME`, em `fixture-hospedado.mjs`;
 *   · **o arquivo do banco não existe mais.** O banco é um SCHEMA, e schema não
 *     tem caminho — então não há o que vazar por ali, nem o que quebrar.
 */
import fs from 'node:fs';

import { CONFIRMACAO_EXCLUSAO } from '../src/core/exclusao.mjs';
import { alcanceFs } from './medir-alcance-fs.mjs';
import { contemCaminho } from './medir-caminhos-resposta.mjs';
import { montarHospedado, pedir } from './fixture-hospedado.mjs';

/**
 * Os códigos de erro de `fs` são reconhecimento por si sós, mesmo sem caminho:
 * `EEXIST` num backup diz que o diretório existe. `tests/vazamento-erro.test.mjs`
 * já os cravava para uma rota; aqui eles valem para as 16.
 */
const CODIGOS_FS = ['EEXIST', 'ENOTDIR', 'ENOENT', 'EPERM', 'EACCES', 'EISDIR'];

/**
 * Os nomes das subpastas do volume. Vazá-los é vazar a ESTRUTURA mesmo quando a
 * raiz foi removida da mensagem — foi por isso que o caso da Fase F já os
 * conferia, e não só o caminho absoluto.
 */
/**
 * ⚠️ `backups` SAIU desta lista na Fase Q, e a saída é medida, não estética: o
 * volume do assinante não tem mais essa subpasta. Mantê-la aqui era pior que
 * inútil — conferia uma estrutura que não existe, e o portão parecia mais largo
 * do que é.
 *
 * ⛔ E a busca passou a exigir o SEPARADOR DE CAMINHO antes do nome.
 *
 * `includes('importar')` acusou, na primeira rodada da Fase Q,
 * `{"erro":"nenhum lançamento selecionado para importar"}` — uma frase em
 * português, escrita para uma pessoa ler, que contém o verbo. É o mesmo falso
 * positivo que o cabeçalho já registra para `backups` dentro do rótulo
 * "Quantos backups recentes a rotação preserva", e ele voltou pela porta dos
 * fundos quando a lista mudou.
 *
 * Vazar a ESTRUTURA é o nome aparecer como TRECHO DE CAMINHO — `/importar`,
 * `\importar`. Um portão que acusa a palavra solta ensina a ignorá-lo.
 */
const ESTRUTURA = ['importar', 'anexos'];
const trechoDeCaminho = (corpo, nome) => new RegExp(String.raw`[/\\]${nome}\b`).test(corpo);

/**
 * O corpo que cada uma das 16 recebe. A chave é a identidade CRUA
 * `MÉTODO /caminho`, a mesma que `alcanceFs().alcancaveis` devolve — para que a
 * comparação seja por igualdade e não por interpretação (armadilha 48).
 *
 * ⚠️ O que se mede aqui é o CORPO DA RESPOSTA, não o status. Uma rota que
 * responda 400 por corpo inválido antes de tocar o disco também tem o corpo
 * conferido: o que não pode acontecer, em status nenhum, é o caminho sair.
 */
function pedidoDe(rotulo, ctx) {
  const [metodo, caminho] = rotulo.split(' ');
  const corpos = {
    'POST /api/exportar': {},
    'POST /api/backup': {},
    'POST /api/importar/inspecionar': { arquivo: 'qualquer.csv' },
    'POST /api/importar/previa': { arquivo: 'qualquer.csv', conta_id: ctx.contaId, formato: 'csv_conta' },
    'POST /api/importar/confirmar': {
      arquivo: 'qualquer.csv', formato: 'csv_conta', conta_id: ctx.contaId, itens: [], hashes_aceitos: [],
    },
    'POST /api/importar/perfis': {
      nome: 'perfil da varredura de erro', formato: 'csv_conta', delimitador: ';',
      mapeamento: { data: 0, descricao: 1, valor: 2 }, tem_cabecalho: true,
    },
    'POST /api/cobranca/portal': {},
    'POST /api/auth/revogar': {},
    'DELETE /api/assinante': { confirmacao: ctx.confirmacao, tenant: ctx.tenant },
  };
  return {
    metodo,
    // A única paramétrica das 16. O id não precisa existir: 404 também tem corpo.
    caminho: caminho.replace(':id', '1'),
    corpo: metodo === 'GET' ? undefined : (corpos[rotulo] ?? {}),
  };
}

/**
 * Troca os diretórios do volume por ARQUIVOS, roda `fn`, e desfaz.
 *
 * ⛔ O arquivo do BANCO fica intacto de propósito. Quebrá-lo derrubaria a
 * abertura do banco na resolução de tenant, e todas as 16 responderiam o mesmo
 * 500 de "não abriu o banco" — a medição diria "nenhuma vaza" sem nunca ter
 * chegado a nenhuma rota (armadilha 4: handler correto não é handler
 * alcançado).
 */
async function comDiscoQuebrado(dirs, fn) {
  const quebrados = [];
  for (const d of dirs) {
    if (!d) continue;
    try {
      fs.rmSync(d, { recursive: true, force: true });
      fs.writeFileSync(d, 'isto não é um diretório');
      quebrados.push(d);
    } catch { /* já não existia */ }
  }
  try {
    return await fn();
  } finally {
    for (const d of quebrados) {
      try { fs.rmSync(d, { force: true }); fs.mkdirSync(d, { recursive: true }); } catch { /* nada */ }
    }
  }
}

async function varrerErros({ porta, host, credenciais, raiz, dirs, ctxPedido, origin }) {
  const { alcancaveis } = alcanceFs();
  const vazam = [];
  const respostas = [];

  await comDiscoQuebrado(dirs, async () => {
    for (const rotulo of alcancaveis) {
      // `DELETE /api/assinante` é irreversível (regra 7) e vai por ÚLTIMO, logo
      // é pulada aqui e chamada depois do laço.
      if (rotulo === 'DELETE /api/assinante') continue;
      const p = pedidoDe(rotulo, ctxPedido);
      const r = await pedir({ porta, host, origin, caminho: p.caminho, metodo: p.metodo, corpo: p.corpo, ...credenciais });
      /**
       * ⛔ Só o corpo de ERRO é examinado, e a restrição é de PROPÓSITO.
       *
       * Medido em 19/08/2026, antes de existir esta linha: varrer também os
       * 2xx acendia dois falsos positivos, e os dois eram a propriedade do
       * lado do SUCESSO, que já tem portão dono em
       * `tests/vazamento-caminho.test.mjs`:
       *
       *   - `GET /api/retencao/exportar` casava "backups" dentro do TEXTO de
       *     uma configuração — "Quantos backups recentes a rotação preserva".
       *     É rótulo para humano, não estrutura de volume;
       *   - `GET /api/assistente` devolvia `dirAnexos` num 200 em modo LOCAL,
       *     que é uma das três rotas de `MOSTRAM_O_DISCO_EM_LOCAL` — decisão
       *     tomada no ADR-0049 §1, e não defeito.
       *
       * Reafirmá-las aqui seria a armadilha 33. Este arquivo mede o corpo de
       * ERRO; o corpo de sucesso é de outro portão.
       */
      const erro = r.status >= 400;
      const achados = [];
      if (erro) {
        if (contemCaminho(r.corpo, raiz)) achados.push('raiz do volume');
        for (const c of CODIGOS_FS) if (r.corpo.includes(c)) achados.push(`código ${c}`);
        for (const e of ESTRUTURA) if (trechoDeCaminho(r.corpo, e)) achados.push(`estrutura "${e}"`);
      }
      respostas.push({ rotulo, status: r.status, erro, achados });
      if (achados.length > 0) vazam.push({ rotulo, achados, corpo: r.corpo });
    }
  });

  return { alcancaveis, respostas, vazam };
}

export async function medirErros() {
  return hospedado();
}

async function hospedado() {
  const app = await montarHospedado({ prefixo: 'financas-erro-' });
  try {
    const conta = await pedir({
      porta: app.porta, host: app.host, origin: app.origin,
      caminho: '/api/contas', metodo: 'POST', access: app.access,
      corpo: { nome: 'Conta da varredura de erro', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01' },
    });
    const contaId = JSON.parse(conta.corpo)?.conta_id;

    const r = await varrerErros({
      porta: app.porta,
      host: app.host,
      origin: app.origin,
      credenciais: { access: app.access },
      raiz: app.dirTemp,
      // ⛔ Dois diretórios, não três: `dirBackups` saiu do contexto preparado
      // quando o backup virou dump lógico. Ver `DIRS_DO_VOLUME` no fixture.
      dirs: app.dirsDoVolume,
      ctxPedido: { contaId, tenant: app.assinante.tenant, confirmacao: CONFIRMACAO_EXCLUSAO },
    });
    return { modo: app.modo, raiz: app.dirTemp, ...r };
  } finally {
    await app.derrubar();
  }
}

async function principal() {
  const r = await medirErros();
  const comErro = r.respostas.filter((x) => x.erro);
  console.log(`rotas que ALCANÇAM fs (denominador honesto): ${r.alcancaveis.length}`);
  console.log(`  chamadas com o disco quebrado: ${r.respostas.length}`);
  console.log(`  das quais responderam ERRO (>=400): ${comErro.length}`);
  const ok = r.respostas.filter((x) => !x.erro).map((x) => x.rotulo);
  if (ok.length > 0) console.log(`  responderam 2xx mesmo com o disco quebrado: ${ok.join(', ')}`);
  console.log(`rotas cujo corpo de ERRO carrega caminho, código de fs ou estrutura: ${r.vazam.length}`);
  for (const v of r.vazam) console.log(`  - ${v.rotulo}: ${v.achados.join(', ')}\n      ${v.corpo}`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-erro-resposta.mjs')) {
  principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
