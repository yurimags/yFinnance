import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mensagemDesativar, mensagemErroAdmin, motivoUsoIndisponivel, podeDesativar, resumirMudancaAuditoria,
  rotuloAcaoAuditoria, rotuloAssociacaoRisco, rotuloContextoAuditoria, rotuloEstado, rotuloPlano, textoSessoesEncerradas,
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

test('a ficha distingue a referência de lançamentos do limite aplicado ao criar contas', () => {
  const js = ler('admin.js');
  assert.match(js, /referência sem bloqueio/);
  assert.match(js, /reference only, not enforced/);
  const inicio = js.indexOf('function abrirTrocaDePlano(');
  const troca = js.slice(inicio, js.indexOf('const motivo = texto(', inicio));
  assert.match(troca, /p\.limites\.contas/);
  assert.doesNotMatch(troca, /p\.limites\.transacoes/);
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

test('detalhes da trilha traduzem só o texto do sistema, inclusive em registros históricos', () => {
  const casos = [
    ['login', 'entrada no painel', 'Signed in to the admin console'],
    ['criar_operador', 'operador #15 criado pelo painel', 'Operator #15 created from the admin console'],
    ['desativar_operador', 'operador #42 desativado pelo painel; 1234 sessão(ões) revogada(s)',
      'Operator #42 deactivated from the admin console. 1,234 sessions ended.'],
    ['revisar_risco_cobranca', 'Revisão operacional; nenhuma ação financeira ou alteração de acesso automática.',
      'Operational review. No automatic financial action or access change.'],
    ['estado', 'para ativa', 'Set to Active'],
    ['estado', 'para cancelada: Motivo {status}: Revisão\nNota {contexto}', 'Set to Canceled: Motivo {status}: Revisão\nNota {contexto}'],
    ['plano', 'entrada no painel', 'entrada no painel'],
    ['licenca:estender', 'para ativa: motivo livre', 'para ativa: motivo livre'],
    ['excluir', 'exclusão pelo painel de administração', 'exclusão pelo painel de administração'],
    ['estado', 'valor histórico fora do formato', 'valor histórico fora do formato'],
    ['atendimento:responder', '64b306b1-6f80-4f5c-8641-7c9eadc80ad8', '64b306b1-6f80-4f5c-8641-7c9eadc80ad8'],
  ];

  try {
    for (const idioma of ['pt-BR', 'en-US']) {
      definirIdioma(idioma);
      for (const [acao, contexto, ingles] of casos) {
        const linha = Object.freeze({ acao, contexto });
        assert.equal(rotuloContextoAuditoria(linha), idioma === 'pt-BR' ? contexto : ingles, acao);
        assert.equal(linha.contexto, contexto);
      }
    }
  } finally {
    definirIdioma('pt-BR');
  }
});

test('ações e resumos de mudança usam os rótulos próprios de cada tipo de registro', () => {
  const operador = { acao: 'desativar_operador', antes: { ativo: 1 }, depois: { ativo: 0 } };
  const risco = { acao: 'revisar_risco_cobranca', antes: { estado: 'pendente' }, depois: { estado: 'revisada' } };
  const direitos = { acao: 'direitos:autorizar', antes: { estado: 'aberta' }, depois: { estado: 'autorizada' } };
  const assinante = { acao: 'plano', antes: { plano: 'basico' }, depois: { plano: 'profissional' } };
  const criacao = { acao: 'criar_operador', antes: null, depois: { ativo: 1 } };
  try {
    definirIdioma('en-US');
    assert.equal(rotuloAcaoAuditoria('atendimento:responder'), 'Reply to support conversation');
    assert.equal(rotuloAcaoAuditoria('atendimento:encerrar'), 'Close support conversation');
    assert.equal(resumirMudancaAuditoria(operador), 'Active operator: Yes → No');
    assert.equal(resumirMudancaAuditoria(risco), 'Status: Pending → Reviewed');
    assert.equal(resumirMudancaAuditoria(direitos), 'Status: Awaiting review → Authorized');
    assert.equal(resumirMudancaAuditoria(assinante), 'Plan: Basic → Professional');
    assert.equal(resumirMudancaAuditoria(criacao), 'Operator created');
    assert.equal(motivoUsoIndisponivel('o assinante ainda não abriu o app'), 'The subscriber has not opened the app yet.');

    definirIdioma('pt-BR');
    assert.equal(rotuloAcaoAuditoria('atendimento:responder'), 'Responder conversa de suporte');
    assert.equal(resumirMudancaAuditoria(operador), 'Operador ativo: Sim → Não');
    assert.equal(resumirMudancaAuditoria(risco), 'Estado: Pendente → Revisada');
    assert.equal(resumirMudancaAuditoria(direitos), 'Estado: Aguardando análise → Autorizada');
    assert.equal(resumirMudancaAuditoria(assinante), 'Plano: Básico → Profissional');
    assert.equal(resumirMudancaAuditoria(criacao), 'Operador criado');
    assert.equal(motivoUsoIndisponivel('o assinante ainda não abriu o app'), 'o assinante ainda não abriu o app');
  } finally {
    definirIdioma('pt-BR');
  }
});
