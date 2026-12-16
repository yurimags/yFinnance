async (page) => {
  // Regressões da parte 2 na galeria (porta 8750). Rode pelo browser_run_code_unsafe
  // do Playwright com `filename` apontando para este arquivo. Nada aqui grava dados:
  // a galeria recusa mutações e os envios são interceptados antes da rede.
  const BASE = 'http://127.0.0.1:8750';
  const resultados = [];
  const conferir = (teste, passou, detalhe = null) => resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe: JSON.parse(JSON.stringify(detalhe)) } : {}) });
  const quadros = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const pronto = () => page.waitForFunction(() => !document.querySelector('#conteudo[aria-busy]') && !document.querySelector('.resumo__corpo[aria-busy]'));
  const rotulo = () => page.locator('.resumo__periodo').textContent();
  const abrirResumo = async (consulta = 'resumo') => {
    await page.goto(`${BASE}/?regressao=${consulta}#/resumo`);
    await page.waitForFunction(() => document.title === 'Início · yFinnance');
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
  await page.waitForFunction(() => document.title === 'Perfil · yFinnance');
  soltarFalha();
  await page.waitForTimeout(150); await quadros();
  conferir('Falha tardia não aparece em Mais', await page.evaluate(() => location.hash === '#/mais' && !document.querySelector('.resumo') && !document.body.textContent.includes('falha tardia')));
  await page.unroute('**/api/relatorios/receita_para_categoria?*');

  // 5. Categoria leva a Lançamentos com filtro limpo e intervalo completo.
  const velha = page.waitForRequest((r) => r.url().includes('/api/transacoes?') && r.url().includes('busca=velha'));
  await page.goto(`${BASE}/?regressao=filtro-velho#/transacoes/busca/velha`);
  await page.waitForFunction(() => document.title === 'Extrato · yFinnance');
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
  await page.route('**/api/base', async (rota) => {
    const resposta = await rota.fetch();
    const base = await resposta.json();
    return rota.fulfill({ response: resposta, json: { ...base, contas: [], consolidado: {} } });
  });
  await abrirResumo('vazio');
  conferir('Sem contas a primeira ação continua alcançável', await page.getByRole('link', { name: 'Criar sua primeira conta' }).isVisible());
  conferir('Sem dados não aparece NaN', !(await page.locator('#conteudo').textContent()).includes('NaN'));
  await page.unroute('**/api/base');

  // 8. Folha do +: abrir por toque e por N, foco, Enter único, Esc e foco de volta.
  const folhaAberta = () => page.locator('dialog.folha-lancamento[open]');
  const folhaFechada = () => page.waitForFunction(() => !document.querySelector('dialog.folha-lancamento'));
  const gravados = [];
  const interceptar = async (padrao, responder) => {
    await page.unroute(padrao).catch(() => {});
    await page.route(padrao, async (rota) => {
      const r = rota.request();
      if (r.method() === 'GET') return rota.continue();
      gravados.push({ url: new URL(r.url()).pathname, metodo: r.method(), corpo: r.postDataJSON() });
      return responder(rota, gravados.length);
    });
  };
  await interceptar('**/api/transacoes**', async (rota) => { await new Promise((r) => setTimeout(r, 300)); return rota.fulfill({ status: 201, json: { transacao_id: 99 } }); });
  await page.setViewportSize({ width: 375, height: 800 });
  await abrirResumo('folha-toque');
  const mais = page.locator('.barra-inferior__novo');
  await mais.click();
  await folhaAberta().waitFor();
  conferir('No celular a folha sobe de baixo', await page.evaluate(() => Math.abs(document.querySelector('dialog.folha-lancamento').getBoundingClientRect().bottom - innerHeight) <= 2));
  conferir('+ por toque abre a folha com foco no valor', await page.evaluate(() => document.activeElement?.name === 'valor' && document.activeElement.inputMode === 'decimal'));
  conferir('Valor e descrição vêm antes das opções', await page.evaluate(() => {
    const f = document.querySelector('dialog.folha-lancamento');
    const ordem = [...f.querySelectorAll('[name="valor"], [name="descricao"], details')];
    return ordem.map((e) => e.name || e.tagName).join() === 'valor,descricao,DETAILS' && !f.querySelector('details').open;
  }));
  await page.keyboard.press('Escape');
  await folhaFechada();
  conferir('Esc fecha e devolve o foco ao +', await page.evaluate(() => document.activeElement?.classList.contains('barra-inferior__novo')));

  await page.setViewportSize({ width: 1280, height: 900 });
  await abrirResumo('folha-n');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  conferir('N abre a folha pelo teclado', await page.evaluate(() => document.activeElement?.name === 'valor'));
  conferir('No computador a folha fica centralizada', await page.evaluate(() => {
    const r = document.querySelector('dialog.folha-lancamento').getBoundingClientRect();
    return Math.abs(r.left - (document.documentElement.clientWidth - r.right)) <= 2 && r.top > 0;
  }));
  await page.locator('dialog.folha-lancamento .folha-modal__topo button').focus();
  await page.keyboard.press('n');
  conferir('N dentro da folha não abre outra', await page.locator('dialog.folha-lancamento').count() === 1);
  await page.locator('[name="valor"]').fill('1.250.000,00');
  await page.locator('[name="descricao"]').fill('Apartamento');
  await page.locator('details.lancamento__mais summary').click();
  conferir('Mais opções abre sem apagar campos', await page.locator('[name="valor"]').inputValue() === '1.250.000,00' && await page.locator('[name="descricao"]').inputValue() === 'Apartamento');
  gravados.length = 0;
  await page.locator('[name="descricao"]').press('Enter');
  await page.locator('[name="descricao"]').press('Enter').catch(() => {});
  await folhaFechada();
  conferir('Enter duplo grava uma vez, com chave e saída negativa', gravados.length === 1 && gravados[0].metodo === 'POST'
    && gravados[0].corpo.valor_centavos === -125000000 && /^[0-9a-f-]{36}$/.test(gravados[0].corpo.chave_idempotencia ?? ''), gravados);

  // 9. Observação multilinha aceita Enter sem enviar.
  await abrirResumo('folha-observacao');
  gravados.length = 0;
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('details.lancamento__mais summary').click();
  await page.locator('textarea[name="observacao"]').fill('linha 1');
  await page.locator('textarea[name="observacao"]').press('Enter');
  conferir('Enter na observação insere linha e não envia', gravados.length === 0 && (await page.locator('textarea[name="observacao"]').inputValue()).includes('\n'));
  await page.keyboard.press('Escape');

  // 10. Categoria escolhida à mão durante a sugestão atrasada.
  let soltarSugestao;
  const sugestaoLenta = new Promise((r) => { soltarSugestao = r; });
  await page.route('**/api/categorias/sugerir?*', async (rota) => { await sugestaoLenta; return rota.continue(); });
  await abrirResumo('folha-sugestao');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('15,00');
  const sugestoes = [];
  page.on('request', (r) => { if (r.url().includes('/api/categorias/sugerir?')) sugestoes.push(r.url()); });
  await page.locator('[name="descricao"]').pressSequentially('mercado', { delay: 40 });
  await page.waitForTimeout(400);
  conferir('Sugestão consulta após a pausa, uma vez', sugestoes.length === 1 && new URL(sugestoes[0]).searchParams.get('descricao') === 'mercado', sugestoes);
  await page.locator('.lancamento__categoria').click();
  await page.locator('select[name="categoria_id"]').selectOption('');
  soltarSugestao();
  await page.waitForTimeout(200);
  conferir('Escolha manual vence a sugestão atrasada', await page.locator('select[name="categoria_id"]').inputValue() === '' && (await page.locator('.lancamento__categoria').textContent()).includes('Sem categoria'));
  await page.unroute('**/api/categorias/sugerir?*');
  gravados.length = 0;
  await page.getByRole('button', { name: 'Lançar' }).click();
  await folhaFechada();
  conferir('Envio leva a categoria escolhida à mão', gravados.length === 1 && gravados[0].corpo.categoria_id === null, gravados);

  // 11. Erro anunciado, rede incerta reenvia o mesmo e 409 mostra a instrução.
  await interceptar('**/api/transacoes**', (rota) => rota.fulfill({ status: 400, json: { erro: 'data inválida', campo: 'data' } }));
  await abrirResumo('folha-erro');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('10,00');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.locator('dialog.folha-lancamento [role="alert"]').filter({ hasText: 'data inválida' }).waitFor();
  conferir('Erro do servidor aparece com role=alert e a folha continua aberta', await folhaAberta().count() === 1);
  gravados.length = 0;
  await interceptar('**/api/transacoes**', (rota, n) => (n === 1 ? rota.abort('failed') : rota.fulfill({ status: 201, json: { transacao_id: 7 } })));
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.getByRole('button', { name: 'Tentar de novo' }).waitFor();
  conferir('Rede incerta trava os campos', await page.locator('[name="valor"]').isDisabled());
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await folhaFechada();
  conferir('Reenvio usa o mesmo payload e a mesma chave', gravados.length === 2 && JSON.stringify(gravados[0].corpo) === JSON.stringify(gravados[1].corpo), gravados);
  await interceptar('**/api/transacoes**', (rota) => rota.fulfill({ status: 409, json: { erro: 'esta chave de idempotência já foi usada em outro lançamento desta conta; abra o formulário de novo', campo: 'chave_idempotencia' } }));
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('10,00');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.locator('dialog.folha-lancamento [role="alert"]').filter({ hasText: 'abra o formulário de novo' }).waitFor({ timeout: 3000 }).catch(() => {});
  conferir('409 mostra a instrução do servidor', await page.locator('dialog.folha-lancamento [role="alert"]').filter({ hasText: 'abra o formulário de novo' }).isVisible());
  await page.keyboard.press('Escape');

  // 12. Edição pelo item da lista: mesma folha, PUT no mesmo ID.
  gravados.length = 0;
  await interceptar('**/api/transacoes/**', (rota) => rota.fulfill({ status: 200, json: { transacao_id: 1 } }));
  await abrirResumo('folha-edicao');
  await page.locator('.resumo__ultimos .lista-linha').first().click();
  await folhaAberta().waitFor();
  conferir('Item da lista abre a folha de edição preenchida', await page.locator('dialog.folha-lancamento h2').first().textContent() === 'Editar lançamento'
    && await page.locator('[name="valor"]').inputValue() === '1.250.000,00');
  await page.locator('[name="descricao"]').fill('Compra revista');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await folhaFechada();
  conferir('Edição usa PUT no mesmo ID e sem chave', gravados.length === 1 && gravados[0].metodo === 'PUT' && gravados[0].url === '/api/transacoes/1'
    && !('chave_idempotencia' in gravados[0].corpo) && gravados[0].corpo.descricao === 'Compra revista', gravados);
  await page.locator('.resumo__ultimos .lista-linha').first().click();
  await folhaAberta().waitFor();
  await page.getByRole('button', { name: 'Excluir', exact: true }).click();
  conferir('Excluir pede confirmação antes de apagar', await page.getByRole('button', { name: 'Excluir de vez' }).isVisible() && gravados.length === 1);
  await page.keyboard.press('Escape');
  await page.unroute('**/api/transacoes/**');
  await page.unroute('**/api/transacoes**');

  // 13. Correções da revisão final.
  await page.setViewportSize({ width: 1280, height: 900 });
  gravados.length = 0;
  await interceptar('**/api/transacoes**', (rota, n) => (n === 1 ? rota.abort('failed') : rota.fulfill({ status: 400, json: { erro: 'data inválida', campo: 'data' } })));
  await abrirResumo('revisao-destrava');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('10,00');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await page.locator('dialog.folha-lancamento [role="alert"]').filter({ hasText: 'data inválida' }).waitFor();
  conferir('Incerto seguido de 400 destrava os campos e volta a Lançar', !(await page.locator('[name="data"]').isDisabled())
    && await page.getByRole('button', { name: 'Lançar' }).count() === 1);
  await page.keyboard.press('Escape');

  gravados.length = 0;
  await interceptar('**/api/transacoes**', async (rota) => { await new Promise((r) => setTimeout(r, 600)); return rota.fulfill({ status: 201, json: { transacao_id: 5 } }); });
  await abrirResumo('revisao-fechar');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('10,00');
  const recarregou = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/base', { timeout: 4000 }).then(() => true, () => false);
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.keyboard.press('Escape');
  await folhaFechada();
  conferir('Gravação concluída depois de fechar avisa e atualiza', await recarregou
    && await page.locator('.avisos').filter({ hasText: 'Lançamento registrado' }).isVisible().catch(() => false));

  await abrirResumo('revisao-sentido');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('.lancamento__categoria').click();
  await page.locator('select[name="categoria_id"]').selectOption('1');
  await page.locator('details.lancamento__mais summary').click();
  await page.locator('select[name="sentido"]').selectOption('entrada');
  conferir('Trocar para entrada limpa a categoria de despesa', await page.locator('select[name="categoria_id"]').inputValue() === ''
    && (await page.locator('.lancamento__categoria').textContent()).includes('Escolher categoria'));
  await page.keyboard.press('Escape');

  gravados.length = 0;
  await interceptar('**/api/parcelamentos**', (rota) => rota.abort('failed'));
  await abrirResumo('revisao-parcelas');
  await page.locator('body').press('n');
  await folhaAberta().waitFor();
  await page.locator('[name="valor"]').fill('300,00');
  await page.locator('details.lancamento__mais summary').click();
  await page.locator('[name="parcelas"]').fill('3');
  await page.getByRole('button', { name: 'Lançar' }).click();
  await page.locator('dialog.folha-lancamento [role="alert"]').filter({ hasText: 'Confira em Lançamentos' }).waitFor();
  conferir('Parcelamento incerto pede conferência explícita antes de lançar de novo',
    await page.getByRole('button', { name: 'Lançar', exact: true }).count() === 0
    && await page.getByRole('button', { name: 'Já conferi, lançar de novo' }).count() === 1);
  await page.keyboard.press('Escape');
  await page.unroute('**/api/parcelamentos**');
  await page.unroute('**/api/transacoes**');

  conferir('Nenhum erro de JavaScript', erros.length === 0, erros.join(' | '));
  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
}
