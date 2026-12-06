async (page, pastaCapturas, base = 'http://t-galeria.yf.localhost:8750') => {
  const resultados = [];
  const conferir = (teste, passou, detalhe) => {
    resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe } : {}) });
    if (!passou) throw new Error(JSON.stringify(resultados));
  };
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const resposta = (rota, json, status = 200) => rota.fulfill({ json, status });
  const h1 = (name) => page.getByRole('heading', { name, exact: true, level: 1 });
  const botao = (name, raiz = page) => raiz.getByRole('button', { name, exact: true });
  const dialogo = () => page.getByRole('dialog');
  const desativarDe = (raiz = page) => raiz.getByRole('button', { name: /^Desativar \S+@/ });

  const eu = { admin_id: 1, email: 'ana@yfinnance.test', nome: 'Ana', ativo: 1, ultimo_acesso_em: '2026-12-02T10:00:00Z', criado_em: '2026-08-01T10:00:00Z' };
  const assinante = {
    email: 'marina@exemplo.test', tenant: 't-marina-0001', suspenso: false, tem_acesso: true, tem_cobranca: true,
    estado: 'ativa', plano: 'essencial', plano_rotulo: 'Essencial', limites: { contas: 5, transacoes: null },
    licenca_inicio: '2026-11-01T00:00:00Z', licenca_fim: '2026-12-31T00:00:00Z', graca_ate: null, retencao_ate: null,
    suspenso_em: null, suspensao_motivo: null, criado_em: '2026-11-01T00:00:00Z', atualizado_em: '2026-11-20T00:00:00Z',
  };
  let operadores, desativacoes, falharProxima, segurar, liberar;
  const comecar = () => {
    operadores = [
      eu,
      { admin_id: 2, email: 'bia@yfinnance.test', nome: 'Bia', ativo: 1, ultimo_acesso_em: '2026-11-30T09:00:00Z', criado_em: '2026-09-01T10:00:00Z' },
      { admin_id: 3, email: 'caio@yfinnance.test', nome: '', ativo: 0, ultimo_acesso_em: null, criado_em: '2026-09-15T10:00:00Z' },
    ];
    desativacoes = [];
    falharProxima = true;
    segurar = false;
  };

  await page.route('**/api/admin/**', async (rota) => {
    const req = rota.request();
    const caminho = new URL(req.url()).pathname;
    const metodo = req.method();
    if (caminho === '/api/admin/login' && metodo === 'POST') return resposta(rota, { admin: eu, token: 'sessao-sintetica', expira_em: '2026-12-02T20:00:00Z' });
    if (caminho === '/api/admin/logout') return resposta(rota, { encerrada: true });
    if (caminho === '/api/admin/planos') return resposta(rota, { planos: [{ nome: 'essencial', rotulo: 'Essencial', limites: { contas: 5, transacoes: null } }], estados: ['ativa', 'pendente', 'cancelada'], acoes_de_licenca: ['estender', 'renovar', 'revogar'] });
    if (caminho === '/api/admin/assinantes') return resposta(rota, { itens: [assinante], total: 1, pagina: 1, paginas: 1 });
    if (caminho === '/api/admin/assinantes/' + assinante.tenant) return resposta(rota, { assinante, uso: { disponivel: true, contas: 2, transacoes: 48, bytes: 204800, ultimo_acesso_em: '2026-12-01T00:00:00Z' }, trilha: [] });
    if (caminho === '/api/admin/auditoria') return resposta(rota, { registros: [{ timestamp: '2026-12-01T12:00:00Z', admin_email: eu.email, acao: 'suspender', alvo_tenant: assinante.tenant, antes: { suspenso: false }, depois: { suspenso: true }, contexto: 'pedido do titular' }] });
    if (caminho === '/api/admin/admins' && metodo === 'GET') return resposta(rota, { admins: operadores });
    const alvo = /^\/api\/admin\/admins\/(\d+)\/desativar$/.exec(caminho);
    if (alvo) {
      if (metodo !== 'POST') throw new Error('Método incorreto para desativar');
      desativacoes.push(Number(alvo[1]));
      if (segurar) await new Promise((r) => { liberar = r; });
      if (falharProxima) {
        falharProxima = false;
        return resposta(rota, { erro: 'este é o último operador ativo; crie outro antes de desativá-lo' }, 409);
      }
      operadores = operadores.map((o) => (o.admin_id === Number(alvo[1]) ? { ...o, ativo: 0 } : o));
      return resposta(rota, { admin: operadores.find((o) => o.admin_id === Number(alvo[1])), sessoes_revogadas: 2 });
    }
    return resposta(rota, { erro: 'Rota de administração não simulada.' }, 404);
  });

  const capturar = async (nome) => {
    if (!pastaCapturas) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: pastaCapturas + '/' + nome + '.png', fullPage: true });
  };
  const focado = (alvo) => alvo.evaluate((e) => document.activeElement === e);
  const medir = () => page.evaluate(() => {
    const visiveis = [...document.querySelectorAll('button, input, select')].filter((n) => n.getClientRects().length);
    return {
      tema: getComputedStyle(document.body).color,
      fundo: getComputedStyle(document.body).backgroundColor,
      janela: innerWidth,
      largura: document.documentElement.scrollWidth,
      pequenos: visiveis.filter((n) => n.getBoundingClientRect().height < 44).map((n) => n.outerHTML.slice(0, 80)),
      animacoes: document.getAnimations().length,
      transicoes: [...document.querySelectorAll('*')].filter((n) => getComputedStyle(n).transitionDuration !== '0s').length,
      topo: getComputedStyle(document.querySelector('.topo')).backgroundColor,
    };
  });
  const verificar = async (nome, largura, tema) => {
    const m = await medir();
    const texto = tema === 'claro' ? 'rgb(16, 24, 40)' : 'rgb(237, 240, 246)';
    conferir(nome + ' cabe, tem toque de 44 px, sem movimento e no tema ' + tema + ' em ' + largura,
      m.janela === largura && m.largura === largura && m.pequenos.length === 0 && m.animacoes === 0
        && m.transicoes === 0 && m.tema === texto && m.topo === (tema === 'claro' ? 'rgb(255, 255, 255)' : 'rgb(13, 17, 25)'), m);
  };
  const contorno = (alvo) => alvo.evaluate((e) => getComputedStyle(e).outlineWidth);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const largura of [375, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    for (const tema of ['claro', 'escuro']) {
      const sufixo = largura + '-' + tema;
      comecar();
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: tema === 'claro' ? 'light' : 'dark' });
      await page.goto(base + '/admin.html?parte7=' + sufixo);

      // Entrada
      await h1('Administração').waitFor();
      conferir('A entrada mostra a marca e o cartão em ' + sufixo, await page.locator('.entrar__marca svg').count() === 1
        && await page.locator('form.entrar__cartao').count() === 1);
      const email = page.getByLabel('E-mail');
      conferir('O foco inicial fica no e-mail em ' + sufixo, await focado(email));
      await email.fill(eu.email);
      await page.keyboard.press('Tab');
      conferir('Tab leva à senha com foco visível de 2 px em ' + sufixo, await contorno(page.getByLabel('Senha')) === '2px');
      await page.getByLabel('Senha').fill('senha-de-teste');
      await verificar('Entrada', largura, tema);
      await capturar('01-entrada-' + sufixo);
      await page.keyboard.press('Enter');

      // Assinantes
      await h1('Assinantes').waitFor();
      const cabecalhos = await page.locator('table.tabela th').allTextContents();
      conferir('A tabela de assinantes tem cabeçalhos em ' + sufixo,
        JSON.stringify(cabecalhos.slice(0, 6)) === JSON.stringify(['E-mail', 'Identificador', 'Situação', 'Plano', 'Licença até', 'Desde']), cabecalhos);
      if (largura === 375) {
        const rotulo = await page.locator('table.tabela td').first().evaluate((e) => getComputedStyle(e, '::before').content);
        conferir('No celular cada célula traz o rótulo da coluna', rotulo === '"E-mail"', rotulo);
      }
      await verificar('Assinantes', largura, tema);
      await capturar('02-assinantes-' + sufixo);

      // Ficha e trilha continuam como antes
      await botao('Abrir').click();
      await h1(assinante.email).waitFor();
      conferir('A ficha mantém as ações em ' + sufixo, await botao('Trocar plano').isVisible() && await botao('Suspender').isVisible() && await botao('Excluir').isVisible());
      await verificar('Ficha', largura, tema);
      await capturar('03-ficha-' + sufixo);
      await botao('Trilha').click();
      await h1('Trilha de auditoria').waitFor();
      conferir('A trilha tem cabeçalhos em ' + sufixo, (await page.locator('table.tabela th').allTextContents())[0] === 'Quando');
      await verificar('Trilha', largura, tema);

      // Operadores pelo teclado
      await botao('Operadores').focus();
      await page.keyboard.press('Enter');
      await h1('Operadores').waitFor();
      const linhas = page.locator('table.tabela tbody tr');
      conferir('Operadores tem cabeçalho de ação em ' + sufixo, (await page.locator('table.tabela th').allTextContents()).includes('Ação'));
      conferir('Só a linha de outro operador ativo oferece Desativar em ' + sufixo,
        await desativarDe().count() === 1
          && await desativarDe(linhas.nth(1)).count() === 1
          && await linhas.nth(0).getByText('Você', { exact: true }).count() === 1
          && await desativarDe(linhas.nth(2)).count() === 0);
      await verificar('Operadores', largura, tema);
      await capturar('04-operadores-' + sufixo);

      const desativar = desativarDe(linhas.nth(1));
      conferir('O botão diz de quem é em ' + sufixo, await desativar.getAttribute('aria-label') === 'Desativar bia@yfinnance.test');
      await desativar.focus();
      await page.keyboard.press('Enter');
      await dialogo().waitFor();
      conferir('A confirmação nomeia o operador e o efeito em ' + sufixo,
        /bia@yfinnance\.test/.test(await dialogo().innerText()) && /sessões abertas/.test(await dialogo().innerText()));
      conferir('O foco abre em Cancelar em ' + sufixo, await focado(botao('Cancelar', dialogo())));
      await verificar('Confirmação', largura, tema);
      await capturar('05-confirmar-' + sufixo);
      await page.keyboard.press('Escape');
      conferir('Esc fecha sem chamar a rota e devolve o foco em ' + sufixo,
        await dialogo().count() === 0 && desativacoes.length === 0 && await focado(desativar));
      await page.keyboard.press('Enter');
      await botao('Cancelar', dialogo()).click();
      conferir('Cancelar fecha sem chamar a rota em ' + sufixo, await dialogo().count() === 0 && desativacoes.length === 0);

      // Erro do servidor fica dentro da confirmação
      await desativar.click();
      const confirmarAcao = botao('Desativar operador', dialogo());
      segurar = true;
      await confirmarAcao.evaluate((b) => { b.click(); b.click(); });
      await page.waitForFunction(() => document.querySelector('[role=dialog] .botao--perigo')?.disabled === true);
      const emVoo = await page.evaluate(() => {
        const caixa = document.querySelector('[role=dialog]');
        const [cancelar, confirmar] = caixa.querySelectorAll('.modal__acoes button');
        return { texto: confirmar.textContent, cancelar: cancelar.disabled, fechar: caixa.querySelector('.modal__fechar').disabled };
      });
      conferir('Com o pedido em voo, a confirmação diz que está desativando e trava a saída em ' + sufixo,
        emVoo.texto === 'Desativando…' && emVoo.cancelar && emVoo.fechar, emVoo);
      await page.keyboard.press('Escape');
      conferir('Esc não fecha com o pedido em voo em ' + sufixo, await dialogo().count() === 1);
      await page.locator('.modal').click({ position: { x: 5, y: 5 }, force: true });
      await page.locator('[role=dialog] .modal__acoes button').first().click({ force: true });
      conferir('Fundo e Cancelar não fecham com o pedido em voo em ' + sufixo, await dialogo().count() === 1);
      liberar();
      segurar = false;
      const alerta = dialogo().getByRole('alert');
      await alerta.filter({ hasText: 'último operador ativo' }).waitFor();
      await page.waitForFunction(() => document.activeElement?.textContent === 'Desativar operador');
      conferir('O erro aparece na confirmação, com uma única chamada e foco no botão em ' + sufixo,
        desativacoes.length === 1 && await dialogo().count() === 1 && await focado(confirmarAcao));
      await capturar('06-erro-' + sufixo);

      // Sucesso
      await page.keyboard.press('Enter');
      await dialogo().waitFor({ state: 'detached' });
      await page.getByText('Operador desativado. 2 sessões encerradas.').waitFor();
      conferir('Desativar atualiza a lista e avisa as sessões encerradas em ' + sufixo,
        desativacoes.join() === '2,2' && await desativarDe().count() === 0
          && await linhas.nth(1).getByText('DESATIVADO', { exact: true }).count() === 1);
      await verificar('Operadores depois de desativar', largura, tema);
      await capturar('07-desativado-' + sufixo);

      await botao('Sair').click();
      await h1('Administração').waitFor();
    }
  }
  conferir('Nenhum erro de script', erros.length === 0, erros);
  return resultados;
}
