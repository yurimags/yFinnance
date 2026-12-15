async (page) => {
  const resultados = [];
  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:8750/#token=galeria');
  await page.waitForFunction(() => document.title !== 'yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Resumo oferece Relatórios sempre', passou: await page.getByRole('link', { name: 'Relatórios', exact: true }).isVisible().catch(() => false) });
  await page.goto('http://127.0.0.1:8750/?regressao=planos#/planos');
  await page.waitForFunction(() => document.title === 'Planejar · yFinnance');
  resultados.push({ teste: 'Planos oferece Assinaturas sempre', passou: await page.getByRole('link', { name: 'Assinaturas', exact: true }).isVisible().catch(() => false) });
  await page.goto('http://127.0.0.1:8750/?regressao=lista#/lancamentos');
  await page.waitForFunction(() => document.title === 'Extrato · yFinnance');
  resultados.push({ teste: 'Ordenação por Data, Descrição e Valor no celular', passou: await page.locator('.lancamentos__ordem button[data-ordem]:visible').count() === 3 });
  await page.locator('.pular').evaluate((a) => a.click());
  await page.waitForTimeout(100);
  resultados.push({ teste: 'Pular foca conteúdo e preserva a rota', passou: await page.evaluate(() => location.hash === '#/lancamentos' && document.activeElement.id === 'conteudo') });
  await page.goto('http://127.0.0.1:8750/?regressao=corrida#/resumo');
  await page.waitForFunction(() => document.title === 'Início · yFinnance');
  let recebeu;
  const atrasada = new Promise((r) => { recebeu = r; });
  await page.route('**/api/orcamentos?**', async (rota) => {
    recebeu();
    await new Promise((r) => setTimeout(r, 500));
    await rota.continue();
  });
  const resposta = page.waitForResponse((r) => r.url().includes('/api/orcamentos?'));
  await page.evaluate(() => { location.hash = '#/planos'; });
  await atrasada;
  await page.evaluate(() => { location.hash = '#/mais'; });
  await page.waitForFunction(() => document.title === 'Perfil · yFinnance');
  await resposta;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  resultados.push({ teste: 'Resposta atrasada não substitui a área mais recente', passou: await page.evaluate(() => location.hash === '#/mais' && document.title === 'Perfil · yFinnance' && !document.querySelector('#conteudo[aria-busy]')) });
  await page.unroute('**/api/orcamentos?**');

  const rotas = [
    ['resumo', 'Início'], ['lancamentos', 'Extrato'], ['planos', 'Planejar'], ['mais', 'Perfil'],
  ];
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [rota, titulo] of rotas) {
      const link = page.locator(`[data-area="${rota}"]:visible`);
      await link.press('Enter');
      await page.waitForFunction(titulo => document.title === `${titulo} · yFinnance` && !document.querySelector('#conteudo[aria-busy]'), titulo);
      resultados.push({ teste: `${titulo} foca o título ao navegar pelo teclado em ${width} px`, passou: await page.evaluate(() => document.activeElement.matches('#conteudo h1')) });
      await link.press('Enter');
      resultados.push({ teste: `${titulo} conserva o foco no link da área atual em ${width} px`, passou: await link.evaluate(no => document.activeElement === no) });
    }
  }
  await page.goBack();
  await page.waitForFunction(() => document.title === 'Planejar · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Voltar pelo histórico foca o título da nova área', passou: await page.evaluate(() => document.activeElement.matches('#conteudo h1')) });

  await page.locator('[data-area="mais"]:visible').press('Enter');
  await page.getByRole('link', { name: /^Contas e cartões/ }).press('Enter');
  const novaConta = page.getByRole('button', { name: 'Nova conta', exact: true });
  await novaConta.press('Enter');
  const dialogo = page.getByRole('dialog', { name: 'Nova conta' });
  resultados.push({ teste: 'Nova conta não mostra texto de campo ausente', passou: !(await dialogo.innerText()).includes('null') });
  await page.keyboard.press('Escape');
  resultados.push({ teste: 'Esc devolve o foco ao botão Nova conta', passou: await novaConta.evaluate(no => document.activeElement === no) });

  await page.getByRole('link', { name: 'Voltar para o Perfil' }).press('Enter');
  await page.waitForFunction(() => document.title === 'Perfil · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Voltar para o Perfil devolve o foco ao link Contas e cartões', passou: await page.evaluate(() => document.activeElement.matches('a[href="#/contas"]')) });
  await page.keyboard.press('/');
  await page.waitForFunction(() => document.title === 'Extrato · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Atalho de busca abre o Extrato com o foco no campo', passou: await page.evaluate(() => document.activeElement.matches('#conteudo [name="busca"]')) });

  const consultaDoInicio = 'http://127.0.0.1:8750/api/auth/eu';
  let liberarConsulta;
  const fimDaEspera = new Promise(resolve => { liberarConsulta = resolve; });
  await page.route(consultaDoInicio, async rota => {
    await fimDaEspera;
    await rota.continue();
  });
  const linkPlanejar = page.locator('[data-area="planos"]:visible');
  const consultaIniciada = page.waitForRequest(consultaDoInicio);
  try {
    await page.locator('[data-area="resumo"]:visible').press('Enter');
    await consultaIniciada;
    await linkPlanejar.focus();
  } finally {
    liberarConsulta();
  }
  await page.waitForFunction(() => document.title === 'Início · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Resposta lenta preserva o foco escolhido na navegação', passou: await linkPlanejar.evaluate(no => document.activeElement === no) });
  await page.unroute(consultaDoInicio);

  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
}
