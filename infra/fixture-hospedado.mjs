/**
 * fixture-hospedado.mjs — o app HOSPEDADO de pé, descartável, para os medidores.
 *
 * ## Por que ele existe (Fase Q, passo Q.3)
 *
 * `medir-caminhos-resposta.mjs` e `medir-erro-resposta.mjs` montavam o MESMO
 * cenário — registro, assinante ativo, resolvedor, servidor, dono, token — em
 * dois blocos copiados linha a linha. Enquanto o app era SQLite, a cópia só era
 * feia. Com o Postgres ela virou defeito: os dois blocos passaram a estar
 * errados do mesmo jeito, e consertá-los em dois lugares é como um deles fica
 * para trás.
 *
 * ## ⛔ O QUE OS DOIS MEDIDORES CONTINUAM MEDINDO, e o que encolheu
 *
 * Eles existem para provar que **o caminho absoluto do volume não sai na
 * resposta** — no corpo de sucesso (`medir-caminhos-resposta`) e no corpo de
 * erro (`medir-erro-resposta`).
 *
 * Numa função do Vercel não há volume nenhum, e essa metade da pergunta deixou
 * de existir. Mas o volume **não sumiu do app**: `DIR_IMPORTAR_PADRAO` e
 * `DIR_ANEXOS_PADRAO` continuam em `src/app.mjs`, o contexto continua
 * carregando `dirImportar` e `dirAnexos`, e o caminho do OPERADOR — backup,
 * exportação, restauração — continua escrevendo em disco de verdade.
 *
 * Então o mundo medido é este, e é menor do que era:
 *
 *   · **antes:** três diretórios por assinante (`backups`, `importar`,
 *     `anexos`), dentro de uma raiz por tenant, mais o arquivo do banco;
 *   · **agora:** dois diretórios (`importar`, `anexos`), e nenhum arquivo de
 *     banco — o banco é um schema, e schema não tem caminho.
 *
 * ⚠️ `dirBackups` saiu do contexto preparado (o backup passou a ser dump lógico
 * escrito onde o operador mandar). Um medidor que continuasse tentando quebrar
 * `preparado.dirBackups` quebraria `undefined` — e passaria por **não ter o que
 * medir**, que é pior que não existir. Ver a lista `DIRS_DO_VOLUME`.
 *
 * ## ⛔ O assinante é TEMPORÁRIO, e o registro também
 *
 * O registro vai num schema próprio, descartado no fim, e não no `registro` do
 * banco de desenvolvimento — que é compartilhado por tudo e por todos. É a
 * mesma lição do passo Q.1: uma ferramenta que descobre o mundo sozinha opera
 * sobre o mundo de outra pessoa.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

import { abrir, fechar, schemaDoTenant } from '../src/core/banco.mjs';
import { criarSchema, dropSchema } from '../src/core/esquemas.mjs';
import { migrar } from '../src/core/migracoes.mjs';
import { carregarEnv } from '../src/core/env.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import {
  criarServidor, escutar, fecharTudo, prepararTenant, prepararBanco,
  DIR_MIGRATIONS_REGISTRO, ENDERECO,
} from '../src/app.mjs';
import * as assinantes from '../src/core/assinantes.mjs';

carregarEnv();

export const DOMINIO = 'yfinnance.exemplo.com';
export const SEGREDO_PROV = 'z'.repeat(32);
export const SENHA = 'uma senha bem longa 123';

/**
 * Os diretórios do volume que AINDA existem por assinante, e que os medidores
 * quebram para produzir erro de `fs` de verdade.
 *
 * ⛔ `dirBackups` NÃO está aqui, e a ausência é o achado: ele saiu do contexto
 * preparado quando o backup virou dump lógico. Ver o cabeçalho.
 */
export const DIRS_DO_VOLUME = ['dirImportar', 'dirAnexos'];

/** Slug de medição: a mesma marca `teste-` que a limpeza de schemas reconhece. */
const slugDeMedicao = () => `teste-${crypto.randomBytes(8).toString('hex')}`;

/** Um schema temporário com as migrations do REGISTRO aplicadas. */
async function registroTemporario() {
  const slug = slugDeMedicao();
  await criarSchema(slug);
  const banco = abrir(schemaDoTenant(slug));
  try {
    await migrar(banco, DIR_MIGRATIONS_REGISTRO);
  } catch (e) {
    await fechar(banco).catch(() => {});
    await dropSchema(slug).catch(() => {});
    throw e;
  }
  banco.__slug = slug;
  return banco;
}

/**
 * Monta um corpo `multipart/form-data` byte a byte.
 *
 * ⛔ MORA AQUI, e não numa cópia por arquivo que precisa dele. Quem precisa é a
 * varredura de `infra/` E os testes de ciclo de importação, e duas cópias de um
 * montador de multipart é a armadilha 24 na sua forma mais chata: a segunda
 * envelhece calada e passa a montar um corpo que o parser real recusaria — com
 * o teste ficando verde sobre uma fixture que não existe no mundo.
 *
 * ⚠️ `\r\n` e não `\n`: a RFC 7578 manda CRLF. Um montador frouxo produziria
 * um corpo que só o nosso parser aceita.
 */
export function montarMultipart({ arquivos = [], campos = {}, fronteira = '----financasFixture7c3e9a1b' } = {}) {
  const pedacos = [];

  for (const [nome, valor] of Object.entries(campos)) {
    pedacos.push(Buffer.from(
      `--${fronteira}\r\nContent-Disposition: form-data; name="${nome}"\r\n\r\n${valor}\r\n`,
      'utf8',
    ));
  }

  for (const a of arquivos) {
    let cabecalho = `--${fronteira}\r\nContent-Disposition: form-data; name="${a.campo ?? 'arquivo'}"`;
    cabecalho += `; filename="${a.nome}"\r\n`;
    if (a.tipo) cabecalho += `Content-Type: ${a.tipo}\r\n`;
    cabecalho += '\r\n';
    pedacos.push(Buffer.from(cabecalho, 'utf8'));
    pedacos.push(Buffer.isBuffer(a.conteudo) ? a.conteudo : Buffer.from(String(a.conteudo), 'utf8'));
    pedacos.push(Buffer.from('\r\n', 'utf8'));
  }

  pedacos.push(Buffer.from(`--${fronteira}--\r\n`, 'utf8'));
  return { corpo: Buffer.concat(pedacos), tipo: `multipart/form-data; boundary=${fronteira}` };
}

/**
 * ⚠️ `corpoCru` + `tipo` entraram na Fase R, para o upload de extrato.
 *
 * `corpo` continua sendo o caminho de JSON, e é o de 99% das chamadas. O par
 * novo existe porque um corpo multipart **não é serializável em JSON** — e a
 * alternativa (deixar `pedir` montar o multipart sozinho) enterraria a forma do
 * corpo dentro do transporte, onde nenhum teste conseguiria montar um corpo
 * malformado de propósito.
 */
export function pedir({ porta, caminho, metodo = 'GET', host, corpo, corpoCru, tipo, access, token, origin }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = origin ?? `http://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
    if (token) headers['X-Token'] = token;
    let dados = null;
    if (corpoCru !== undefined) {
      dados = Buffer.isBuffer(corpoCru) ? corpoCru : Buffer.from(String(corpoCru), 'utf8');
      headers['Content-Type'] = tipo ?? 'application/octet-stream';
      headers['Content-Length'] = dados.length;
    } else if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request(
      { host: ENDERECO, port: porta, path: caminho, method: metodo, headers },
      (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { texto += c; });
        res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
      },
    );
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

/**
 * Sobe o app hospedado com UM assinante ativo e o dono já criado.
 *
 * Devolve tudo o que os medidores usam, mais `derrubar()` — que fecha o
 * servidor, solta os handles, **derruba os schemas** e remove o diretório
 * temporário. Chame-o em `finally`, sempre.
 */
export async function montarHospedado({ prefixo = 'financas-medicao-', openFinanceFicticio = false } = {}) {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  const registro = await registroTemporario();

  const nascidos = new Set();
  const resolvedor = criarResolvedor({
    dominio: DOMINIO,
    registro,
    // ⛔ `criarSeFaltar: true`, igual a `api/proxy.mjs`. Sem ele o schema do
    // assinante não nasce, o `search_path` resolve em `util` e a medição
    // aconteceria contra um banco que não é de ninguém (achado B-4).
    preparar: ({ tenant, silencioso }) => {
      nascidos.add(tenant);
      return prepararTenant(tenant, { silencioso, criarSeFaltar: true });
    },
  });

  const assinante = await assinantes.criar(registro, { email: 'medicao@exemplo.com' });
  nascidos.add(assinante.tenant);
  await assinantes.definirEstado(registro, assinante.tenant, 'ativa');

  // O banco BASE: o schema de um assinante temporário, servido no domínio raiz.
  // ⚠️ Era `caminhoBanco: ':memory:'`, que em Postgres não quer dizer nada — e
  // `prepararBanco` sem `schema` cai no do REGISTRO.
  const slugBase = slugDeMedicao();
  await criarSchema(slugBase);
  nascidos.add(slugBase);
  const base = await prepararTenant(slugBase, {
    dirImportar: path.join(dirTemp, 'base-importar'),
    dirAnexos: path.join(dirTemp, 'base-anexos'),
    silencioso: true,
  });
  for (const d of [base.dirImportar, base.dirAnexos]) fs.mkdirSync(d, { recursive: true });

  const criado = criarServidor(base, {
    modo: HOSPEDADO,
    openFinanceFicticio,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x' },
  });
  const porta = await escutar(criado.servidor, 0);
  criado.ctx.porta = porta;

  const host = `${assinante.tenant}.${DOMINIO}`;
  const origin = `https://${host}`;

  const derrubar = async () => {
    try { await resolvedor.fecharTudo(); } catch { /* já solto */ }
    try { await fecharTudo(criado.servidor, base.db); } catch { /* já fechado */ }
    try { await fechar(registro); } catch { /* já solto */ }
    for (const t of nascidos) {
      try { await dropSchema(t); } catch { /* já derrubado, ou nunca nasceu */ }
    }
    try { await dropSchema(registro.__slug); } catch { /* já derrubado */ }
    fs.rmSync(dirTemp, { recursive: true, force: true });
  };

  try {
    const reg = await pedir({
      porta, host, origin, caminho: '/api/auth/registrar', metodo: 'POST',
      corpo: { email: assinante.email, senha: SENHA, nome: 'Dono' },
    });
    const access = JSON.parse(reg.corpo)?.access;
    if (!access) throw new Error(`não consegui criar o dono: ${reg.status} ${reg.corpo}`);

    // O contexto preparado DO ASSINANTE — é dele que saem os diretórios que os
    // medidores quebram, e não os do servidor de plataforma.
    const doTenant = (await resolvedor.resolver(host)).preparado;

    return {
      modo: HOSPEDADO, dirTemp, registro, assinante, resolvedor, criado, base,
      porta, host, origin, access, doTenant,
      dirsDoVolume: DIRS_DO_VOLUME.map((k) => doTenant[k]).filter(Boolean),
      derrubar,
    };
  } catch (e) {
    await derrubar();
    throw e;
  }
}

export { prepararBanco };
