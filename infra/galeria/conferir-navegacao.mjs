async (page) => {
  const resultados = [];
  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:8750/#token=galeria');
  await page.waitForFunction(() => document.title !== 'yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  resultados.push({ teste: 'Resumo oferece Relatórios sempre', passou: await page.getByRole('link', { name: 'Relatórios', exact: true }).isVisible().catch(() => false) });
  await page.goto('http://127.0.0.1:8750/?regressao=planos#/planos');
  await page.waitForFunction(() => document.title === 'Orçamentos · yFinnance');
  resultados.push({ teste: 'Planos oferece Assinaturas sempre', passou: await page.getByRole('link', { name: 'Assinaturas', exact: true }).isVisible().catch(() => false) });
  await page.goto('http://127.0.0.1:8750/?regressao=lista#/lancamentos');
  await page.waitForFunction(() => document.title === 'Lançamentos · yFinnance');
  resultados.push({ teste: 'Ordenação por Data, Descrição e Valor no celular', passou: await page.locator('.lancamentos__ordem button[data-ordem]:visible').count() === 3 });
  await page.locator('.pular').evaluate((a) => a.click());
  await page.waitForTimeout(100);
  resultados.push({ teste: 'Pular foca conteúdo e preserva a rota', passou: await page.evaluate(() => location.hash === '#/lancamentos' && document.activeElement.id === 'conteudo') });
  await page.goto('http://127.0.0.1:8750/?regressao=corrida#/resumo');
  await page.waitForFunction(() => document.title === 'Resumo · yFinnance');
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
  await page.waitForFunction(() => document.title === 'Mais · yFinnance');
  await resposta;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  resultados.push({ teste: 'Resposta atrasada não substitui a área mais recente', passou: await page.evaluate(() => location.hash === '#/mais' && document.title === 'Mais · yFinnance' && !document.querySelector('#conteudo[aria-busy]')) });
  await page.unroute('**/api/orcamentos?**');
  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
}
