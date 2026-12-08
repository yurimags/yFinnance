import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mensagemDesativar, mensagemErroAdmin, podeDesativar, rotuloAcaoAuditoria,
  rotuloAssociacaoRisco, rotuloEstado, rotuloPlano, textoSessoesEncerradas,
} from '../src/web/admin-dados.js';
import { definirIdioma } from '../src/web/idioma.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (nome) => fs.readFileSync(path.join(RAIZ, 'src', 'web', nome), 'utf8');

const ana = { admin_id: 1, email: 'ana@exemplo.com', ativo: 1 };
const bia = { admin_id: 2, email: 'bia@exemplo.com', ativo: 1 };
const caio = { admin_id: 3, email: 'caio@exemplo.com', ativo: 0 };

test('com dois ativos, só o outro operador pode ser desativado', () => {
  const todos = [ana, bia, caio];
  assert.deepEqual(podeDesativar(bia, { admin_id: 1 }, todos), { pode: true, motivo: null });
  assert.deepEqual(podeDesativar(ana, { admin_id: 1 }, todos), { pode: false, motivo: 'voce' });
});

test('o id da sessão em texto é comparado como número', () => {
  assert.deepEqual(podeDesativar(ana, { admin_id: '1' }, [ana, bia]), { pode: false, motivo: 'voce' });
  assert.deepEqual(podeDesativar({ ...bia, admin_id: '2' }, { admin_id: '1' }, [ana, bia]), { pode: true, motivo: null });
});

test('o último operador ativo não pode ser desativado', () => {
  assert.deepEqual(podeDesativar(bia, { admin_id: 9 }, [bia, caio]), { pode: false, motivo: 'ultimo' });
  assert.deepEqual(podeDesativar(bia, { admin_id: 1 }, [ana, bia, caio]), { pode: true, motivo: null });
});

test('operador já desativado não oferece a ação', () => {
  assert.deepEqual(podeDesativar(caio, { admin_id: 1 }, [ana, bia, caio]), { pode: false, motivo: 'inativo' });
});

test('a confirmação nomeia o operador e diz o efeito e o caminho de volta', () => {
  const texto = mensagemDesativar(bia);
  assert.match(texto, /bia@exemplo\.com/);
  assert.match(texto, /não consegue mais entrar/);
  assert.match(texto, /sessões abertas/);
  assert.match(texto, /crie um operador novo/);
  assert.ok(!/[—–]/.test(texto), 'sem travessão no texto de interface');
});

test('o aviso conta as sessões encerradas no singular e no plural', () => {
  assert.equal(textoSessoesEncerradas(0), 'Nenhuma sessão estava aberta.');
  assert.equal(textoSessoesEncerradas(1), '1 sessão encerrada.');
  assert.equal(textoSessoesEncerradas(2), '2 sessões encerradas.');
  assert.equal(textoSessoesEncerradas(undefined), 'Nenhuma sessão estava aberta.');
});

test('admin.html carrega a identidade Fintech premium e segue o tema do sistema', () => {
  const html = ler('admin.html');
  for (const folha of ['/base.css', '/ponte.css', '/admin.css']) assert.ok(html.includes(`href="${folha}"`), folha);
  assert.match(html, /<html lang="pt-BR" data-tema="sistema">/);
  assert.match(html, /<meta name="theme-color" content="#0c2279">/);
  assert.ok(!/<style/.test(html), 'nenhum <style> inline');
  assert.ok(!/\sstyle=/.test(html), 'nenhum atributo style');
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(html), 'nenhum <script> inline');
  assert.ok(!/\son\w+=/.test(html), 'nenhum manipulador inline');
});

test('admin.js nomeia as colunas como a tabela espera e desativa pela rota existente', () => {
  const js = ler('admin.js');
  assert.ok(!/\{\s*(?:chave: '\w+', rotulo:|rotulo: '[^']*', render:)/.test(js), 'coluna de tabela com rotulo em vez de titulo');
  assert.match(js, /\/api\/admin\/admins\/\$\{[^}]+\}\/desativar`, \{\s*metodo: 'POST'/);
  assert.match(js, /from '\.\/admin-dados\.js'/);
  assert.ok(!/\b(?:localStorage|sessionStorage)\s*[.[]/.test(js), 'a sessão do operador continua só em memória');
  const semComentarios = js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const frases = semComentarios.match(/(['`])[^'`\n]*\S\s[—–]\s\S[^'`\n]*\1/g) ?? [];
  assert.deepEqual(frases, [], 'texto de interface com travessão');
});

test('rótulos administrativos seguem o idioma e mantêm valores personalizados', () => {
  try {
    definirIdioma('en-US');
    assert.equal(rotuloEstado('inadimplente'), 'Past due');
    assert.equal(rotuloPlano('ilimitado', 'Ilimitado'), 'Unlimited');
    assert.equal(rotuloPlano('ilimitado', 'Ilimitado anual'), 'Ilimitado anual');
    assert.equal(rotuloAcaoAuditoria('licenca:revogar'), 'Revoke license');
    assert.equal(rotuloAssociacaoRisco('Consulta Stripe 403; conferir objeto no Workbench antes de revisar'),
      'Stripe lookup returned 403. Check the object in Workbench before reviewing.');
    assert.match(mensagemDesativar(bia), /^bia@exemplo.com will lose access/);
    assert.equal(textoSessoesEncerradas(1234), '1,234 sessions ended.');
    assert.equal(mensagemErroAdmin('e-mail ou senha incorretos', 401), 'Incorrect email or password.');
    assert.equal(mensagemErroAdmin('falha desconhecida', 503), 'Could not complete the request (error 503).');

    definirIdioma('pt-BR');
    assert.equal(rotuloEstado('inadimplente'), 'inadimplente');
    assert.equal(rotuloPlano('ilimitado', 'Ilimitado'), 'Ilimitado');
    assert.equal(rotuloAcaoAuditoria('licenca:revogar'), 'Revogar licença');
    assert.equal(mensagemErroAdmin('e-mail ou senha incorretos', 401), 'e-mail ou senha incorretos');
    assert.equal(mensagemErroAdmin('falha desconhecida', 503), 'falha desconhecida');
  } finally {
    definirIdioma('pt-BR');
  }
});
