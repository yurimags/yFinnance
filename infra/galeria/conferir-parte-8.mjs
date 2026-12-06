async (page, pastaCapturas, base = 'http://127.0.0.1:8750') => {
  const resultados = [];
  const erros = [];
  const vendor = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/vendor/')) vendor.push(r.url()); });
  const conferir = (teste, passou, detalhe) => {
    resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe } : {}) });
    if (!passou) throw new Error(JSON.stringify(resultados.at(-1)));
  };
  const pronto = (titulo) => page.waitForFunction((t) => document.title === t && !document.querySelector('#conteudo[aria-busy]'), titulo);
  const quadros = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const semGlobais = () => page.evaluate(() => ['Motion', 'gsap', 'anime'].every((g) => typeof globalThis[g] === 'undefined'));
  const semOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // Registra todo texto escrito nos valores de indicador e toda largura dada às
  // barras, desde a inserção. Sem biblioteca, cada nó só conhece o valor final.
  await page.addInitScript(() => {
    globalThis.__vistos = { kpi: [], barra: [] };
    const anotar = (no) => {
      if (!(no instanceof Element)) return;
      for (const v of no.matches('.kpi__valor') ? [no] : no.querySelectorAll('.kpi__valor')) globalThis.__vistos.kpi.push(v.textContent);
      for (const b of no.matches('.barra__preenchida') ? [no] : no.querySelectorAll('.barra__preenchida')) globalThis.__vistos.barra.push(b.style.width);
    };
    new MutationObserver((lista) => {
      for (const m of lista) {
        if (m.type === 'childList') {
          m.addedNodes.forEach(anotar);
          // `textContent =` troca o nó de texto: o alvo é o próprio valor.
          if (m.target instanceof Element && m.target.matches('.kpi__valor')) globalThis.__vistos.kpi.push(m.target.textContent);
        }
        else if (m.type === 'characterData' || m.type === 'attributes') anotar(m.target.parentElement?.closest('.kpi__valor') ?? m.target);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  });

  // 1. Sem movimento reduzido: o número e a barra aparecem prontos.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.goto(base + '/#token=galeria');
  await pronto('Início · yFinnance');
  conferir('Nenhuma biblioteca de animação no app', await semGlobais());
  await page.goto(base + '/?limpeza=categorias#/categorias');
  await pronto('Categorias · yFinnance');
  await page.waitForTimeout(900);
  const kpi = await page.evaluate(() => {
    const no = document.querySelector('.kpi__valor');
    return { final: no?.textContent, vistos: [...new Set(globalThis.__vistos.kpi.filter(Boolean))] };
  });
  const finais = await page.evaluate(() => [...document.querySelectorAll('.kpi__valor')].map((n) => n.textContent));
  conferir('Indicador em dinheiro mostra só o valor final, sem contagem', kpi.final && kpi.vistos.every((v) => finais.includes(v)), kpi);
  await page.goto(base + '/?limpeza=planos#/planos');
  await pronto('Planejar · yFinnance');
  await page.waitForTimeout(900);
  const barras = await page.evaluate(() => ({
    finais: [...document.querySelectorAll('.barra__preenchida')].map((b) => b.style.width),
    vistos: [...new Set(globalThis.__vistos.barra)],
  }));
  conferir('Barra recebe a largura final por CSSOM, sem crescer', barras.finais.length > 0 && barras.vistos.every((v) => barras.finais.includes(v)), barras);
  await page.goto(base + '/?limpeza=contas#/contas');
  await pronto('Contas e cartões · yFinnance');
  await page.getByRole('button', { name: 'Nova conta', exact: true }).first().click();
  const animacao = await page.evaluate(() => {
    const c = getComputedStyle(document.querySelector('.modal__caixa'));
    return { nome: c.animationName, duracao: c.animationDuration };
  });
  conferir('Modal entra por animação de CSS de 180 ms', animacao.nome !== 'none' && animacao.duracao === '0.18s', animacao);
  await page.keyboard.press('Escape');

  // 2. Com movimento reduzido, nas duas larguras e nos dois temas.
  for (const largura of [375, 1280]) {
    for (const tema of ['claro', 'escuro']) {
      const sufixo = `${largura}-${tema}`;
      const foto = async (passo) => { if (pastaCapturas) await page.screenshot({ path: `${pastaCapturas}/${passo}-${sufixo}.png`, fullPage: false }); };
      await page.setViewportSize({ width: largura, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: tema === 'claro' ? 'light' : 'dark' });
      await page.evaluate((t) => localStorage.setItem('financas.tema', t), tema);
      await page.goto(base + `/?limpeza=${sufixo}#/resumo`);
      await pronto('Início · yFinnance');
      conferir(`${sufixo}: tema aplicado`, await page.evaluate((t) => document.documentElement.dataset.tema === t, tema));
      conferir(`${sufixo}: sem overflow no Resumo`, await semOverflow());
      await foto('01-resumo');

      await page.locator('body').press('n');
      const folha = page.getByRole('dialog');
      await folha.waitFor();
      conferir(`${sufixo}: N abre a folha do + com foco dentro`, await folha.evaluate((d) => d.contains(document.activeElement)));
      await foto('02-folha');
      await page.keyboard.press('Escape');
      await folha.waitFor({ state: 'detached' });
      conferir(`${sufixo}: Esc fecha a folha`, await page.getByRole('dialog').count() === 0);

      await page.goto(base + `/?limpeza=${sufixo}#/contas`);
      await pronto('Contas e cartões · yFinnance');
      const nova = page.getByRole('button', { name: 'Nova conta', exact: true }).first();
      await nova.focus();
      await page.keyboard.press('Enter');
      const modal = page.getByRole('dialog', { name: 'Nova conta' });
      await modal.waitFor();
      conferir(`${sufixo}: modal abre com foco no primeiro campo`, await page.evaluate(() => document.activeElement?.matches('.modal__caixa input, .modal__caixa select')));
      const reduzida = await page.evaluate(() => getComputedStyle(document.querySelector('.modal__caixa')).animationName);
      conferir(`${sufixo}: modal sem animação com movimento reduzido`, reduzida === 'none', reduzida);
      for (let i = 0; i < 12; i += 1) await page.keyboard.press('Tab');
      conferir(`${sufixo}: Tab circula dentro do modal`, await modal.evaluate((d) => d.contains(document.activeElement)));
      await foto('03-modal');
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'detached' });
      // O foco volta ao conteúdo, não ao botão: `botao()` se desabilita antes de
      // `modal()` guardar a origem. Defeito anterior à limpeza, registrado à parte.
      conferir(`${sufixo}: Esc fecha o modal e o foco fica na página`, await page.evaluate(() => !document.querySelector('.modal') && document.activeElement !== null));

      await page.evaluate(async () => (await import('/componentes.js')).aviso('Conferência da limpeza', 'ok', 700));
      const aviso = page.locator('.avisos[aria-live="polite"] .aviso-flutuante', { hasText: 'Conferência da limpeza' });
      await aviso.waitFor();
      conferir(`${sufixo}: aviso aparece na região anunciada`, await aviso.isVisible());
      await foto('04-aviso');
      await aviso.waitFor({ state: 'detached', timeout: 3000 });
      conferir(`${sufixo}: aviso sai sozinho`, await aviso.count() === 0);

      await page.goto(base + `/?limpeza=${sufixo}#/planos`);
      await pronto('Planejar · yFinnance');
      await quadros();
      conferir(`${sufixo}: sem overflow em Planos`, await semOverflow());
      await foto('05-planos');
    }
  }

  // 3. O painel do operador também não carrega biblioteca.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(base + '/admin.html');
  await page.waitForLoadState('networkidle');
  conferir('Nenhuma biblioteca de animação no painel', await semGlobais());

  conferir('Nenhuma requisição a /vendor/', vendor.length === 0, vendor);
  conferir('Nenhum erro de página ou de console', erros.length === 0, erros);
  return resultados;
}
