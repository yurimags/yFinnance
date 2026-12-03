/**
 * Portão do DEPLOY COM FROTA (Fase E, §5.5 — ADR-0047 §5).
 *
 * ⛔ A Fase D entregou `migrar:frota` e não tocou no `Dockerfile`. O que este
 * arquivo mede não é se a migração roda — `tests/manutencao.test.mjs` já mede isso
 * — é se o CONTAINER está descrito de um jeito que não perde dado em silêncio.
 *
 * ## ⚠️ O QUE ESTE PORTÃO NÃO PEGA — leia antes de confiar nele
 *
 * Ele lê o TEXTO do `Dockerfile` e do `package.json`. Ele **não** constrói a
 * imagem, **não** sobe o container, **não** monta volume e **não** verifica que o
 * pipeline de verdade chama `migrar:frota`. Um `Dockerfile` coerente com um
 * pipeline que esqueceu o passo passa por aqui inteiro.
 *
 * A parte que só o passo humano da §8.3 prova continua sendo humana: *"`npm run
 * migrar:frota` executado num deploy real, com a saída guardada"*. Um portão que
 * se declarasse completo aqui estaria mentindo (armadilha 25), então este diz onde
 * é cego.
 *
 * O que ele PEGA, e que nada pegava antes: os dois caminhos do volume divergirem.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCKERFILE = fs.readFileSync(path.join(RAIZ, 'Dockerfile'), 'utf8');
const PACOTE = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));

/**
 * ⛔ O DEPLOY NÃO PODE LEVAR `dados/` — o volume da era local.
 *
 * `dados/` guarda `financas.db`, `assinantes.db`, `anexos/` e `backups/`: dado
 * financeiro REAL do dono, do tempo em que o app rodava na máquina dele. Um
 * deploy que o levasse junto publicaria o extrato de alguém dentro de um
 * artefato de build — onde ninguém procuraria por ele, e de onde ninguém o
 * apagaria.
 *
 * ## ⚠️ E o `.gitignore` NÃO é a barreira
 *
 * `dados/` já está no `.gitignore`, e o Vercel diz honrar o `.gitignore` quando
 * não existe `.vercelignore`. Isso é uma barreira afirmada na documentação de
 * um terceiro, que pode mudar numa versão menor — e o custo de estar errado é o
 * dado de um cliente publicado.
 *
 * É a mesma lição que `tests/local.test.mjs` registra no cabeçalho: enquanto
 * uma barreira for um parágrafo, ela não é uma barreira. Aqui ela vira arquivo,
 * e o arquivo vira portão.
 *
 * ⛔ Medido em 22/08/2026: sem `.vercelignore`, o `vercel deploy` subiu
 * **17,2 MB**, e `dados/` sozinho tem **14 MB**.
 */
test('DEPLOY: `.vercelignore` existe e barra o volume de dado real', () => {
  const caminho = path.join(RAIZ, '.vercelignore');
  assert.ok(fs.existsSync(caminho), '`.vercelignore` sumiu: o deploy volta a poder levar `dados/`');

  const bruto = fs.readFileSync(caminho, 'utf8');
  const linhas = bruto
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));

  // O denominador, afirmado: um arquivo só de comentários passaria num teste
  // que só procurasse padrões, sem barrar nada.
  assert.ok(linhas.length >= 8, `\`.vercelignore\` tem só ${linhas.length} regras — ele foi esvaziado?`);

  /**
   * ⛔ `backups/` entrou na Fase S, e ele é OUTRO diretório.
   *
   * O comentário do topo do `.vercelignore` já falava de `backups/` — mas
   * falava do `dados/backups/` da era local, barrado de graça por `dados/`.
   * Este fica na RAIZ e nasce toda vez que `migrar:frota` roda antes de um
   * deploy, que é a ordem recomendada. Ele guarda um `pg_dump` por schema: o
   * dado financeiro de um cliente, inteiro, em texto.
   *
   * ⚠️ Ele escapava dos DOIS ignores até 25/08/2026 — nem git, nem deploy.
   * É o C-23 pela outra porta.
   */
  for (const obrigatoria of ['dados/', 'node_modules/', 'tests/', 'yFinnance.xlsx', 'backups/']) {
    assert.ok(
      linhas.includes(obrigatoria),
      `\`.vercelignore\` deixou de barrar "${obrigatoria}" — e é justamente o que não pode subir`,
    );
  }

  // E os bancos soltos, caso alguém mova um `.db` para fora de `dados/`.
  assert.ok(linhas.includes('*.db'), '`.vercelignore` deixou de barrar `*.db`');
});

/**
 * ⚠️ O recíproco: o que o deploy PRECISA levar não pode estar barrado.
 *
 * Um `.vercelignore` largo demais é o defeito simétrico, e ele falha tarde —
 * no build, ou pior, numa rota que responde 500 em produção porque um módulo
 * não subiu. As três entradas abaixo são o que a função importa.
 */
test('DEPLOY: `.vercelignore` NÃO barra o que a função precisa', () => {
  const linhas = fs.readFileSync(path.join(RAIZ, '.vercelignore'), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));

  for (const necessaria of ['src/', 'api/', 'package.json', 'vercel.json', 'src/migrations-pg/']) {
    assert.ok(
      !linhas.includes(necessaria) && !linhas.includes(necessaria.replace(/\/$/, '')),
      `\`.vercelignore\` barra "${necessaria}", que a função precisa para subir`,
    );
  }
});

test('DEPLOY: o `VOLUME` e o `YF_DIR_DADOS` do Dockerfile são o MESMO caminho', () => {
  /**
   * ⛔ O defeito que este caso existe para pegar é invisível em produção até o
   * segundo deploy: com os dois caminhos diferentes, o container SOBE, o
   * healthcheck PASSA, o app grava normalmente — no sistema de arquivos efêmero
   * da camada — e o volume montado fica vazio. A perda aparece no deploy
   * seguinte, e nada, em nenhum momento, pareceu quebrado.
   *
   * ⚠️ A comparação é entre os dois valores DECLARADOS no arquivo, e não contra a
   * string `/dados` escrita aqui: um portão cujo valor esperado é uma constante do
   * teste obriga a editar duas coisas para mudar o caminho, e a segunda é a que
   * se esquece (armadilha 24). O que se afirma é a IGUALDADE, que é a política.
   */
  const env = DOCKERFILE.match(/^ENV\s+YF_DIR_DADOS=(\S+)\s*$/m);
  assert.ok(env, 'o Dockerfile não declara `ENV YF_DIR_DADOS=…`');

  const vol = DOCKERFILE.match(/^VOLUME\s+\[\s*"([^"]+)"\s*\]\s*$/m);
  assert.ok(vol, 'o Dockerfile não declara `VOLUME ["…"]`');

  assert.equal(
    vol[1], env[1],
    'o volume declarado e o diretório que o app lê são caminhos DIFERENTES: '
    + 'o container sobe, o healthcheck passa, e os dados morrem no próximo deploy',
  );
});

test('DEPLOY: o Dockerfile NÃO roda a migração da frota no entrypoint', () => {
  /**
   * ⛔ Com N réplicas, um `migrar:frota` no entrypoint faz N processos migrarem a
   * MESMA frota ao mesmo tempo. O SQLite sobrevive, e é por isso que é ruim: cada
   * réplica vê `aplicadas: []` para o que a vizinha acabou de aplicar e conclui
   * que não havia nada a fazer. A saída guardada no deploy deixa de significar o
   * que ela diz.
   *
   * ⚠️ Este caso é uma afirmação de AUSÊNCIA, e ela precisa do comando ao lado
   * (armadilha 5). Aqui o comando é o próprio recorte: as linhas `ENTRYPOINT`,
   * `CMD` e `RUN` — e não os comentários, que EXPLICAM a migração de propósito e
   * fariam um `includes` cru no arquivo inteiro acusar prosa (armadilha 17).
   */
  const executaveis = DOCKERFILE.split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(ENTRYPOINT|CMD|RUN)\b/.test(l));

  // O denominador é conferido: um filtro que não casasse nada mediria zero
  // violações num arquivo inteiro e pareceria aprovar (armadilha 1).
  assert.ok(executaveis.length >= 3, `esperava ENTRYPOINT, CMD e RUN; achei ${executaveis.length} linha(s)`);

  for (const linha of executaveis) {
    for (const proibido of ['migrar:frota', 'migrar-frota', 'retencao:varrer', 'varrer-retencao']) {
      assert.ok(
        !linha.includes(proibido),
        `o Dockerfile executa "${proibido}" na subida: com N réplicas, N processos operam a mesma frota`,
      );
    }
  }
});

test('DEPLOY: o Dockerfile DOCUMENTA a migração da frota como passo separado', () => {
  /**
   * O recíproco do caso acima, e sem ele o portão premiaria quem apagasse a
   * migração do processo de deploy inteiro. "Não está no entrypoint" só é a
   * decisão certa se o lugar dela estiver escrito em algum lugar — e o
   * `Dockerfile` é onde quem monta o pipeline vai procurar.
   */
  assert.match(DOCKERFILE, /migrar-frota\.mjs|migrar:frota/, 'o Dockerfile não diz onde a migração da frota entra');
  assert.match(DOCKERFILE, /ADR-0047/, 'o Dockerfile não aponta para a decisão que explica a ausência');
});

test('DEPLOY: os comandos de operação existem em `package.json` com o nome que o Dockerfile cita', () => {
  /**
   * ⛔ A armadilha 3 aplicada a documentação: um `Dockerfile` que manda rodar um
   * script inexistente é indistinguível de um correto até o deploy. E a armadilha
   * 24: o nome do comando está escrito em dois lugares, então um deles precisa
   * afirmar o outro.
   */
  for (const nome of ['migrar:frota', 'restaurar:tenant', 'retencao:varrer', 'assinantes:contar']) {
    assert.ok(PACOTE.scripts[nome], `o comando de operação "${nome}" não existe em package.json`);
  }

  /**
   * E cada um aponta para um arquivo que existe.
   *
   * ⛔ As FLAGS são descartadas, e a linha que faz isso é o conserto de um falso
   * positivo real: `--import=./tests/setup.mjs` termina em `.mjs` e o portão
   * concluía que o script `test` apontava para um arquivo chamado
   * `--import=./tests/setup.mjs`. O caminho de uma flag vem DEPOIS do `=`.
   */
  for (const [nome, cmd] of Object.entries(PACOTE.scripts)) {
    const alvos = cmd
      .split(/\s+/)
      .map((pedaco) => (pedaco.startsWith('--') ? pedaco.split('=').slice(1).join('=') : pedaco))
      .filter((pedaco) => pedaco.endsWith('.mjs'));
    for (const arquivo of alvos) {
      assert.ok(fs.existsSync(path.join(RAIZ, arquivo)), `o script "${nome}" aponta para ${arquivo}, que não existe`);
    }
  }
});

test('DEPLOY: `.env.example` traz o procedimento de ROTAÇÃO, e nenhum segredo real', () => {
  /**
   * §5.4 pede "ou o app aceita dois durante uma janela, ou o procedimento escrito
   * diz que a rotação implica perder eventos". A Fase E fez o primeiro — e um
   * recurso de operação sem procedimento escrito é um recurso que ninguém usa na
   * hora em que ele serve.
   */
  const env = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  assert.match(env, /ROTA[ÇC][ÃA]O/i, '`.env.example` não documenta a rotação do segredo do webhook');
  assert.match(env, /STRIPE_WEBHOOK_SECRET=whsec_NOVO,whsec_ANTIGO/, 'a forma da lista não está exemplificada');

  // ⚠️ E o portão do próprio arquivo continua valendo: nada de valor real. Um
  // `whsec_` seguido de algo que pareça base64 longo é o sintoma.
  // ⚠️ `[^\s,]+` e não `\S+`: com `\S+` o primeiro casamento sobre
  // `whsec_NOVO,whsec_ANTIGO` engole a vírgula e o segundo item inteiro, e o
  // portão acusa `NOVO,whsec_ANTIGO` como se fosse um segredo de 17 caracteres.
  // Medido — foi assim que este caso reprovou na primeira execução, e o portão
  // estava acusando a minha expressão, não o arquivo (armadilha 8).
  for (const m of env.matchAll(/whsec_([^\s,]+)/g)) {
    assert.ok(
      /^(\.\.\.|NOVO|ANTIGO)$/.test(m[1]) || m[1].length < 12,
      `\`.env.example\` tem um valor que parece um segredo de verdade: whsec_${m[1].slice(0, 4)}…`,
    );
  }
});

/**
 * ⛔ `.env.example` NÃO PODE ACABAR IGNORADO — e ele quase acabou.
 *
 * Em `.gitignore`, **o último padrão que casa vence**. O arquivo tinha, desde
 * sempre, `.env.*` seguido de `!.env.example` — a ordem certa. Aí o
 * `vercel link` acrescentou `.env*` **no fim** do arquivo, e com isso a negação
 * deixou de ser a última: `.env.example` passou a casar com um padrão de
 * exclusão posterior.
 *
 * ⚠️ E ele não sumiu, o que é o pior tipo de defeito: `.gitignore` não desfaz o
 * rastreamento de um arquivo **já rastreado**. Medido em 22/08/2026 —
 * `git check-ignore` dizia "não ignorado", e `git check-ignore --no-index`
 * dizia `.gitignore:43:.env*`. A diferença entre os dois É o defeito: o arquivo
 * sobrevivia por inércia, e quem clonasse e o recriasse o perderia em silêncio.
 *
 * ⛔ E o que se perderia é justamente o arquivo que documenta **toda variável
 * obrigatória** do modo hospedado — o mapa que alguém lê quando o app recusa
 * subir.
 *
 * Este portão é estático: ele lê o `.gitignore` e afirma que, entre os padrões
 * que casam com `.env.example`, o ÚLTIMO é uma negação.
 */
test('DEPLOY: `.env.example` sobrevive ao `.gitignore` — a negação é a ÚLTIMA', () => {
  const linhas = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));

  /** `.env`, `.env.*` e `.env*` casam; `.vercel` não. Forma bastante para o caso. */
  const casaComExample = (padrao) => {
    const alvo = padrao.startsWith('!') ? padrao.slice(1) : padrao;
    if (alvo === '.env.example') return true;
    if (!alvo.startsWith('.env')) return false;
    // `.env` sozinho casa só com o arquivo exato.
    if (!alvo.includes('*')) return false;
    const re = new RegExp(`^${alvo.split('*').map((p) => p.replace(/[.]/g, '\\.')).join('.*')}$`);
    return re.test('.env.example');
  };

  const queCasam = linhas.filter(casaComExample);

  // O denominador, afirmado: se o matcher parar de casar, o teste passaria por
  // não achar nada — que é a armadilha 1 aplicada a um portão de configuração.
  assert.ok(queCasam.length >= 2, `só ${queCasam.length} padrão(ões) casam com .env.example — o matcher quebrou?`);

  const ultimo = queCasam[queCasam.length - 1];
  assert.ok(
    ultimo.startsWith('!'),
    `o último padrão do .gitignore que casa com .env.example é "${ultimo}", e não uma negação — `
    + 'o arquivo que documenta toda variável obrigatória passa a ser ignorado para quem clonar',
  );
});

/**
 * ⛔ A função roda em São Paulo, ao lado do banco.
 *
 * Medido no preview em 03/12/2026: sem `regions`, a função subia em `iad1`
 * (Washington) e o banco fica em `sa-east-1`. Cada tela levou de 11,8 s a
 * 14,3 s, porque cada consulta atravessava o continente. `gru1` é a região do
 * Vercel em São Paulo.
 */
test('DEPLOY: a função roda em gru1, a região do banco', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'));
  assert.deepEqual(vercel.regions, ['gru1'], 'vercel.json precisa de "regions": ["gru1"]');
});
