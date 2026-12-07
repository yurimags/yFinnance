import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliar, lerCookie, origemPermitida, segredoConfere } from '../src/http/seguranca.mjs';

test('A2-06: segredo ausente nunca autoriza provisionamento', () => {
  for(const vazio of ['',null,undefined]) assert.equal(segredoConfere(vazio,vazio),false);
  assert.equal(segredoConfere('valor-sintetico','valor-sintetico'),true);
  assert.equal(segredoConfere('outro','valor-sintetico'),false);
});

const opcoes = { porta: 8443, hosts: ['plataforma.invalid', 'admin.invalid'], dominioAssinantes: 'clientes.invalid' };
const pedido = (host, origin, metodo = 'POST') => ({ method: metodo, headers: { host, origin,
  cookie: 'yf_refresh=sessao-sintetica', authorization: 'Bearer access-sintetico' } });

test('A2-03: Origin irmão permitido na família não autoriza mutação no Host de outro titular', () => {
  for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const [host, origem] of [
      ['alfa.clientes.invalid', 'https://beta.clientes.invalid'],
      ['plataforma.invalid', 'https://admin.invalid'],
      ['alfa.clientes.invalid', 'https://plataforma.invalid'],
    ]) {
      assert.equal(origemPermitida(origem, { hosts: opcoes.hosts, dominio: opcoes.dominioAssinantes }), true);
      assert.equal(avaliar(pedido(host, origem, metodo), opcoes)?.status, 403, `${metodo}: ${host} ← ${origem}`);
    }
  }
});

test('Origin HTTPS do próprio Host continua aceito, incluindo porta HTTPS padrão', () => {
  for (const [host, origem] of [
    ['alfa.clientes.invalid', 'https://alfa.clientes.invalid'],
    ['alfa.clientes.invalid:443', 'https://alfa.clientes.invalid'],
    ['plataforma.invalid', 'https://plataforma.invalid'],
  ]) assert.equal(avaliar(pedido(host, origem), opcoes), null);
});

test('exceção de HTTP em loopback permite só a mesma origem e depende da flag de desenvolvimento', () => {
  const dev = { porta: 8734, hosts: ['localhost:8734', '127.0.0.1:8734'], loopbackHttp: true };
  assert.equal(avaliar(pedido('localhost:8734', 'http://localhost:8734'), dev), null);
  assert.equal(avaliar(pedido('localhost:8734', 'http://127.0.0.1:8734'), dev)?.status, 403);
  assert.equal(avaliar(pedido('localhost:8734', 'http://localhost:8734'), { ...dev, loopbackHttp: false })?.status, 403);
});

test('webhook continua podendo omitir Origin, mas Origin presente não atravessa hosts', () => {
  const webhook = { ...opcoes, exigeOrigem: false };
  assert.equal(avaliar(pedido('plataforma.invalid', undefined), webhook), null);
  assert.equal(avaliar(pedido('plataforma.invalid', 'https://admin.invalid'), webhook)?.status, 403);
});

test('A2-03: cookies homônimos são ambíguos em qualquer ordem, mesmo com valor igual', () => {
  for (const cookie of [
    'yf_refresh=atacante; yf_refresh=titular',
    'yf_refresh=titular; yf_refresh=atacante',
    'yf_refresh=titular; outro=ok; yf_refresh=titular',
    'yf_refresh=%invalido; yf_refresh=titular',
  ]) assert.equal(lerCookie({ headers: { cookie } }, 'yf_refresh'), null);
});

test('um único cookie válido mantém decodificação sem confundir prefixos ou outros nomes', () => {
  assert.equal(lerCookie({ headers: { cookie: 'outro=ok; yf_refresh=a%2Bb; yf_refresh_extra=vizinho' } }, 'yf_refresh'), 'a+b');
  assert.equal(lerCookie({ headers: {} }, 'yf_refresh'), null);
});
