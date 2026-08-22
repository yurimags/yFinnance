/**
 * `multipart/form-data`, escrito à mão — a porta de entrada dos extratos.
 *
 * ⛔ POR QUE NÃO É UMA DEPENDÊNCIA.
 *
 * A **regra 8** deste produto é uma dependência de NPM, exatamente `pg`. Uma
 * segunda exige ADR escrito e commitado ANTES da linha que a usa. E o que este
 * app precisa de multipart é uma fatia estreita:
 *
 *   · **um** arquivo por requisição, mais alguns campos de texto;
 *   · o corpo já chega inteiro na memória, e já vem limitado — quem faz isso é
 *     `lerCorpoCru` em `http/rotas.mjs`, que corta a conexão no teto sem
 *     acumular o excedente;
 *   · nada de streaming, nada de arquivo temporário, nada de disco (não há).
 *
 * ⚠️ E há um argumento que pesa mais que a contagem de dependências: este
 * código roda **antes de qualquer autenticação**, sobre bytes que um estranho
 * escolheu. Trocar ~150 linhas que alguém deste repositório leu por milhares
 * que ninguém leu não é economia de trabalho — é troca de superfície de ataque
 * por conveniência.
 *
 * ## O que este parser NÃO faz, de propósito
 *
 * Não decodifica `Content-Transfer-Encoding` (a RFC 7578 §4.7 desaconselha, e
 * nenhum navegador manda), não junta partes com o mesmo nome em array, e não
 * aceita multipart aninhado. Cada uma dessas é uma capacidade que ninguém pediu
 * e um caminho a mais para auditar.
 *
 * ⛔ E ele **não decide formato**. O `Content-Type` que a parte declara é
 * guardado como diagnóstico e nunca usado para escolher parser: quem descobre
 * se aquilo é OFX, CSV ou PDF é `inspecionar`, olhando os bytes. Confiar no
 * tipo declarado seria deixar o cliente escolher o interpretador.
 */

/**
 * O teto por arquivo: 10 MiB.
 *
 * ⛔ É o MESMO número do `CHECK` de `arquivos_importados.bytes`, e a igualdade
 * não é coincidência a manter na cabeça — há um caso em
 * `tests/multipart.test.mjs` que a afirma. Dois tetos para a mesma coisa é como
 * o segundo envelhece calado: o parser aceitaria e o banco devolveria 500, ou o
 * contrário.
 */
export const TETO_ARQUIVO = 10 * 1024 * 1024;

/**
 * O teto para a SOMA dos campos de texto: 64 KiB.
 *
 * ⚠️ Sem ele, um corpo inteiro de campos de texto — nenhum arquivo — passaria
 * pelo teto por arquivo sem esbarrar em nada. Os campos deste app são um
 * `conta_id` e uma observação; 64 KiB é folga de três ordens de grandeza.
 */
export const TETO_CAMPOS = 64 * 1024;

/**
 * O teto do CORPO inteiro de um upload — o que a camada de rotas corta na
 * socket, antes de este parser ver um byte.
 *
 * ⛔ **DERIVADO**, e não um número escrito ao lado. Ele é o teto do arquivo mais
 * o dos campos mais a folga do ENVELOPE (fronteiras e cabeçalhos de parte).
 * Escrito à mão, ele seria a segunda lista que envelhece calada: alguém subiria
 * `TETO_ARQUIVO` e o corpo continuaria sendo cortado no valor antigo — e o 413
 * viria da camada errada, dizendo "corpo grande demais" para um arquivo do
 * tamanho certo.
 */
export const TETO_CORPO_UPLOAD = TETO_ARQUIVO + TETO_CAMPOS + 64 * 1024;

/** O que a coluna `arquivos_importados.nome` aceita. */
const TETO_NOME = 255;

export class ErroDeMultipart extends Error {
  constructor(mensagem, { status = 400, campo = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeMultipart';
    this.status = status;
    this.campo = campo;
  }
}

const recusar = (mensagem, extra) => { throw new ErroDeMultipart(mensagem, extra); };

/**
 * A fronteira, tirada do `Content-Type`.
 *
 * ⚠️ A conferência de que o tipo é `multipart/form-data` vem ANTES da fronteira,
 * e a ordem é medida: `multipart/mixed; boundary=x` TEM fronteira, e mesmo assim
 * não é o que esta rota aceita. Na ordem inversa ele passaria.
 */
function fronteiraDe(contentType) {
  const tipo = String(contentType ?? '').trim();

  if (!/^multipart\/form-data\s*(;|$)/i.test(tipo)) {
    recusar(
      'esta rota espera `multipart/form-data`; o cabeçalho `Content-Type` veio com outra coisa',
      { campo: 'Content-Type' },
    );
  }

  const m = /;\s*boundary=("?)([^";]+)\1/i.exec(tipo);
  if (!m || !m[2].trim()) {
    recusar(
      'o `Content-Type` é multipart mas não traz `boundary`, e sem ela não há como separar as partes',
      { campo: 'boundary' },
    );
  }
  return m[2].trim();
}

/**
 * ⛔ O NOME É DADO, E NUNCA ENDEREÇO.
 *
 * Ele vem do cliente e existe para aparecer numa tela e virar
 * `lotes_importacao.arquivo`. Não há disco neste app, então hoje um `../` não
 * alcançaria nada — a barreira fica porque "hoje não há disco" é propriedade da
 * hospedagem, e não uma decisão que este parser possa assumir para sempre.
 *
 * ⚠️ SANEIA em vez de recusar, e a escolha tem motivo: navegador antigo manda o
 * caminho inteiro (`C:\Users\alguem\extrato.ofx`), e recusar isso seria recusar
 * um upload legítimo por um detalhe do cliente. O que se recusa é o que sobra
 * VAZIO — porque aí não há nome nenhum, e inventar um esconderia do dono que o
 * cliente mandou lixo.
 */
function sanearNome(bruto) {
  // Controle e NUL saem primeiro: `extrato.ofx\0.exe` é lido como dois nomes
  // diferentes por leitores diferentes, e guardar essa ambiguidade no banco é
  // guardar um problema para depois.
  const semControle = String(bruto ?? '').replace(/[\u0000-\u001f\u007f]/g, '');

  // O último segmento, cortando por barra E por contrabarra.
  const segmentos = semControle.split(/[/\\]/);
  const nome = segmentos[segmentos.length - 1].trim();

  if (nome === '' || nome === '.' || nome === '..') {
    recusar('o nome do arquivo não sobrou nada depois de tirar caminho e caracteres de controle', { campo: 'filename' });
  }
  if (nome.length > TETO_NOME) {
    // ⛔ Recusa, e não trunca: truncar faria dois arquivos diferentes virarem o
    // mesmo nome sem ninguém avisar, e devolve a surpresa para o titular.
    recusar(`o nome do arquivo tem ${nome.length} caracteres; o limite é ${TETO_NOME}`, { campo: 'filename' });
  }
  return nome;
}

/** Os cabeçalhos de uma parte, já como pares minúsculos. */
function cabecalhosDaParte(bruto) {
  const linhas = bruto.split('\r\n').filter((l) => l !== '');
  const mapa = new Map();
  for (const linha of linhas) {
    const i = linha.indexOf(':');
    if (i === -1) continue;
    mapa.set(linha.slice(0, i).trim().toLowerCase(), linha.slice(i + 1).trim());
  }
  return mapa;
}

/**
 * Analisa um corpo `multipart/form-data` inteiro, já em memória.
 *
 * Devolve `{ arquivos: [{ campo, nome, tipo, conteudo }], campos: {…} }`.
 * `conteudo` é `Buffer`, e sai byte a byte como entrou.
 *
 * ⛔ Trabalha sobre `Buffer` do começo ao fim, e nunca sobre `String`. Um PDF de
 * fatura tem `0x00`, `0xff` e sequências que não são UTF-8 válido; converter
 * para string e voltar troca cada uma por `U+FFFD`, e o arquivo chega ao banco
 * com o tamanho certo e o conteúdo corrompido.
 */
export function analisarMultipart(corpo, contentType, {
  maxArquivos = 1,
  tetoArquivo = TETO_ARQUIVO,
  tetoCampos = TETO_CAMPOS,
} = {}) {
  const fronteira = fronteiraDe(contentType);
  const bytes = Buffer.isBuffer(corpo) ? corpo : Buffer.from(corpo ?? []);

  if (bytes.length === 0) {
    recusar('o corpo da requisição veio vazio');
  }

  const delimitador = Buffer.from(`--${fronteira}`, 'utf8');
  const delimitadorInterno = Buffer.from(`\r\n--${fronteira}`, 'utf8');

  if (bytes.indexOf(delimitador) !== 0) {
    recusar('o corpo não começa com a fronteira declarada no `Content-Type`');
  }

  const arquivos = [];
  const campos = Object.create(null);
  let somaDeCampos = 0;
  let pos = delimitador.length;

  for (;;) {
    // Depois de uma fronteira vem `--` (fim) ou `\r\n` (mais uma parte).
    const marca = bytes.subarray(pos, pos + 2).toString('latin1');

    if (marca === '--') break;
    if (marca !== '\r\n') {
      /**
       * ⛔ Aqui cai o upload CORTADO NO MEIO — a conexão que caiu. Aceitá-lo
       * gravaria um extrato TRUNCADO, com hash próprio e cara de arquivo
       * válido, e o titular veria lançamentos faltando sem erro em lugar
       * nenhum. É a pior forma de falhar: em silêncio e com dado errado.
       */
      recusar('o corpo multipart está incompleto: falta a fronteira de fechamento');
    }
    pos += 2;

    const proxima = bytes.indexOf(delimitadorInterno, pos);
    if (proxima === -1) {
      recusar('o corpo multipart está incompleto: falta a fronteira de fechamento');
    }

    const parte = bytes.subarray(pos, proxima);
    const fimDosCabecalhos = parte.indexOf('\r\n\r\n');
    if (fimDosCabecalhos === -1) {
      recusar('uma das partes não tem a linha em branco que separa cabeçalho de conteúdo');
    }

    const cabecalhos = cabecalhosDaParte(parte.subarray(0, fimDosCabecalhos).toString('utf8'));
    const conteudo = parte.subarray(fimDosCabecalhos + 4);

    const disposition = cabecalhos.get('content-disposition');
    if (!disposition) {
      recusar('uma das partes não traz `Content-Disposition`, e sem ele não há como saber o que ela é');
    }

    const campo = /;\s*name="([^"]*)"/i.exec(disposition)?.[1] ?? '';
    const filename = /;\s*filename="([^"]*)"/i.exec(disposition)?.[1];

    if (filename === undefined) {
      // Campo de texto.
      somaDeCampos += conteudo.length;
      if (somaDeCampos > tetoCampos) {
        recusar(
          `os campos de texto somam mais de ${tetoCampos} bytes`,
          { status: 413, campo },
        );
      }
      if (campo) campos[campo] = conteudo.toString('utf8');
    } else {
      // Arquivo.
      const nome = sanearNome(filename);

      if (conteudo.length === 0) {
        // Zero byte não é extrato — e o `CHECK (bytes > 0)` do banco recusaria
        // de qualquer jeito. 400 com motivo é melhor que 500 vindo do Postgres.
        recusar(`o arquivo "${nome}" veio vazio`, { campo });
      }
      // ⚠️ Inclusivo: é o mesmo `<=` do `CHECK` do banco. Um parser mais
      // rígido que o schema recusaria um arquivo que o schema guardaria.
      if (conteudo.length > tetoArquivo) {
        recusar(
          `o arquivo "${nome}" tem ${conteudo.length} bytes; o limite é ${tetoArquivo}`,
          { status: 413, campo },
        );
      }

      arquivos.push({
        campo,
        nome,
        tipo: cabecalhos.get('content-type') ?? '',
        conteudo,
      });
    }

    pos = proxima + delimitadorInterno.length;
  }

  if (arquivos.length === 0) {
    recusar('nenhum arquivo veio no formulário');
  }
  if (arquivos.length > maxArquivos) {
    /**
     * ⚠️ A alternativa cômoda seria pegar o primeiro e ignorar o resto. Ela é a
     * errada: quem mandou dois arquivos acha que importou dois, e o segundo
     * simplesmente não existiria — sem erro, sem aviso, sem nada na tela.
     */
    recusar(
      `vieram ${arquivos.length} arquivos, e esta rota aceita `
      + (maxArquivos === 1 ? 'um arquivo por vez' : `no máximo ${maxArquivos}`),
    );
  }

  return { arquivos, campos };
}
