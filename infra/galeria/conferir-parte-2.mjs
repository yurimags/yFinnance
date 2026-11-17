async (page) => {
  // Regressões da parte 2 na galeria (porta 8750). Rode pelo browser_run_code_unsafe
  // do Playwright com `filename` apontando para este arquivo. Nada aqui grava dados:
  // a galeria recusa mutações e os envios são interceptados antes da rede.
  const BASE = 'http://127.0.0.1:8750';
  const resultados = [];
  const conferir = (teste, passou, detalhe = null) => resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe } : {}) });
  const quadros = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const pronto = () => page.waitForFunction(() => !document.querySelector('#conteudo[aria-busy]') && !document.querySelector('.resumo__corpo[aria-busy]'));
  const rotulo = () => page.locator('.resumo__periodo').textContent();
  const abrirResumo = async (consulta = 'resumo') => {
    await page.goto(`${BASE}/?regressao=${consulta}#/resumo`);
    await page.waitForFunction(() => document.title === 'Resumo · yFinnance');
    await pronto();
  };
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));

  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/#token=galeria`);
  await page.evaluate(() => localStorage.removeItem('financas.periodo'));

  // 1. Abre em Mês, guarda só o tipo e volta a Mês com valor desconhecido.
  await abrirResumo('abre');
  conferir('Resumo abre em Mês', await page.getByRole('tab', { name: 'Mês' }).getAttribute('aria-selected') === 'true');
  await page.getByRole('tab', { name: 'Semana' }).click();
  await pronto();
  conferir('Semana fica guardada como tipo', await page.evaluate(() => localStorage.getItem('financas.periodo')) === 'semana');
  await abrirResumo('guardado');
  conferir('Semana volta ao reabrir', await page.getByRole('tab', { name: 'Semana' }).getAttribute('aria-selected') === 'true');
  conferir('Semana não tem selo de orçamento', !(await page.locator('.cartao--principal .selo').textContent()).includes('planejado'));
  await page.evaluate(() => localStorage.setItem('financas.periodo', '{"tipo":"ano"}'));
  await abrirResumo('desconhecido');
  conferir('Valor desconhecido volta a Mês', await page.getByRole('tab', { name: 'Mês' }).getAttribute('aria-selected') === 'true');
  conferir('Dia não desenha gráfico', await (async () => {
    await page.getByRole('tab', { name: 'Dia' }).click(); await pronto();
    const semGrafico = await page.locator('.resumo .barras-periodo').count() === 0;
    await page.getByRole('tab', { name: 'Mês' }).click(); await pronto();
    return semGrafico && await page.locator('.resumo .barras-periodo__ponto').count() >= 28;
  })());

  // 2. Setas navegam e o período passado não mostra saldo de hoje.
  const atual = await rotulo();
  await page.getByRole('button', { name: 'Período anterior' }).click();
  await pronto();
  const passado = await rotulo();
  conferir('Seta anterior troca o período', passado !== atual, passado);
  conferir('Período passado esconde o saldo de hoje', await page.getByText('Saldo hoje').count() === 0);
  await page.getByRole('button', { name: 'Próximo período' }).click();
  await pronto();
  conferir('Seta seguinte volta ao período atual', await rotulo() === atual);
  conferir('Período atual mostra o saldo de hoje', await page.getByText('Saldo hoje').count() === 1);

  // 3. Resposta lenta do mês antigo chegando depois de mudar de mês.
  await abrirResumo('corrida-mes');
  let soltarLenta;
  const lenta = new Promise((r) => { soltarLenta = r; });
  const deAtual = await page.locator('.resumo').getAttribute('data-de');
  await page.route('**/api/relatorios/receita_para_categoria?*', async (rota) => {
    if (new URL(rota.request().url()).searchParams.get('de') !== deAtual) {
      await lenta;
      return rota.fulfill({ json: { total_gasto_centavos: 11111, total_receita_centavos: 0 } });
    }
    return rota.continue();
  });
  const mesAtual = await rotulo();
  await page.getByRole('button', { name: 'Período anterior' }).click();
  await page.getByRole('button', { name: 'Próximo período' }).click();
  await pronto();
  soltarLenta();
  await page.waitForTimeout(150); await quadros();
  conferir('Mês antigo atrasado não sobrescreve o atual', await rotulo() === mesAtual && !(await page.locator('.resumo').textContent()).includes('111,11'));
  await page.unroute('**/api/relatorios/receita_para_categoria?*');

  // 4. Falha tardia depois de ir para Mais.
  await abrirResumo('corrida-area');
  let soltarFalha;
  const falha = new Promise((r) => { soltarFalha = r; });
  await page.route('**/api/relatorios/receita_para_categoria?*', async (rota) => { await falha; return rota.fulfill({ status: 500, json: { erro: 'falha tardia' } }); });
  await page.getByRole('button', { name: 'Período anterior' }).click();
  await page.evaluate(() => { location.hash = '#/mais'; });
  await page.waitForFunction(() => document.title === 'Mais · yFinnance');
  soltarFalha();
  await page.waitForTimeout(150); await quadros();
  conferir('Falha tardia não aparece em Mais', await page.evaluate(() => location.hash === '#/mais' && !document.querySelector('.resumo') && !document.body.textContent.includes('falha tardia')));
  await page.unroute('**/api/relatorios/receita_para_categoria?*');

  // 5. Categoria leva a Lançamentos com filtro limpo e intervalo completo.
  const velha = page.waitForRequest((r) => r.url().includes('/api/transacoes?') && r.url().includes('busca=velha'));
  await page.goto(`${BASE}/?regressao=filtro-velho#/transacoes/busca/velha`);
  await page.waitForFunction(() => document.title === 'Lançamentos · yFinnance');
  conferir('Havia uma busca antiga no filtro', await velha.then(() => true, () => false));
  await abrirResumo('categoria');
  const consulta = page.waitForRequest((r) => r.url().includes('/api/transacoes?') && r.url().includes('categoria_id='));
  await page.locator('.resumo__categorias a').first().click();
  const q = new URL((await consulta).url()).searchParams;
  conferir('Categoria abre Lançamentos com o payload literal',
    q.get('categoria_id') === '1' && q.get('sentido') === 'saida' && /^\d{4}-\d{2}-01$/.test(q.get('de')) && /^\d{4}-\d{2}-(28|29|30|31)$/.test(q.get('ate'))
    && !q.get('busca') && !q.get('conta_id') && !q.get('origem') && !q.get('sem_categoria'), Object.fromEntries(q));

  // 6. Mais análises preserva o período; comparativo só em Mês e Ano.
  await abrirResumo('analises');
  await page.getByRole('link', { name: 'Ver mais análises' }).click();
  await page.waitForFunction(() => document.title === 'Relatórios · yFinnance');
  const hash = await page.evaluate(() => location.hash);
  conferir('Mais análises leva o período do Resumo', /^#\/relatorios\/por_categoria\/periodo\/mes\/\d{4}-\d{2}-01\/\d{4}-\d{2}-\d{2}$/.test(hash), hash);
  const trocou = page.waitForFunction(() => location.hash.startsWith('#/relatorios/receita_para_categoria/periodo/mes/'));
  await page.locator('select[name="relatorio"]').selectOption('receita_para_categoria');
  conferir('Trocar a análise preserva o período', await trocou.then(() => true, () => false));
  await page.evaluate(() => { location.hash = '#/relatorios/comparativo/periodo/semana/2026-11-16/2026-11-22'; });
  await page.waitForFunction(() => document.title === 'Relatórios · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  conferir('Semana não oferece nem fica no comparativo', await page.evaluate(() => {
    const s = document.querySelector('select[name="relatorio"]');
    return s.value === 'por_categoria' && ![...s.options].some((o) => o.value === 'comparativo');
  }));
  await page.evaluate(() => { location.hash = '#/relatorios'; });
  await page.waitForFunction(() => document.title === 'Relatórios · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  conferir('Favorito direto de Relatórios oferece o comparativo', await page.evaluate(() => [...document.querySelector('select[name="relatorio"]').options].some((o) => o.value === 'comparativo')));

  // 7. Sem contas nem dados: primeira ação alcançável e nada de NaN.
  await page.route('**/api/contas*', (rota) => rota.fulfill({ json: { contas: [], consolidado: {}, tipos: [] } }));
  await abrirResumo('vazio');
  conferir('Sem contas a primeira ação continua alcançável', await page.getByRole('link', { name: 'Criar sua primeira conta' }).isVisible());
  conferir('Sem dados não aparece NaN', !(await page.locator('#conteudo').textContent()).includes('NaN'));
  await page.unroute('**/api/contas*');

  conferir('Nenhum erro de JavaScript', erros.length === 0, erros.join(' | '));
  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
}
