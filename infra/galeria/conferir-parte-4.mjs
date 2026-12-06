async (page, pastaCapturas) => {
  const base = 'http://127.0.0.1:8750';
  const resultados = [];
  const conferir = (teste, passou, detalhe = null) => resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe } : {}) });
  const box = (nome) => page.getByRole('region', { name: nome, exact: true });
  const orcamento = box('Orçamento do mês');
  const fixas = box('Contas fixas e assinaturas');
  const parcelas = box('Parcelas a vencer');
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00-03:00'));
  let modo = 'dados';
  let falhasOrcamento = 0;
  let buscasDeVinculos = 0;
  let buscaEncerrado = false;
  let mesesDaProjecao;
  const item = (id, nome, planejado, gasto, acumulado = 0) => ({
    orcamento_id: id, categoria_id: id, categoria_nome: nome, categoria_pai_nome: null,
    mes: '2026-12', rollover: Number(acumulado !== 0), rollover_centavos: acumulado,
    orcado_centavos: planejado, disponivel_centavos: planejado + acumulado,
    gasto_centavos: gasto, restante_centavos: planejado + acumulado - gasto,
    fracao_gasta: gasto / (planejado + acumulado), situacao: gasto > planejado + acumulado ? 'estourado' : 'no_ritmo',
  });
  const r = (id, nome, preco, dia, opts = {}) => ({
    assinatura_id: id, nome, valor_centavos: preco, conta_id: 1, conta_nome: 'Conta do dia a dia',
    ativa: 1, tipo: 'despesa', periodicidade: 'mensal', dia_cobranca: dia,
    data_inicio: '2026-11-01', ultima_cobranca: null, ultimo_valor_centavos: null, ...opts,
  });
  const detalhe = (id, descricao, itens) => ({
    parcelamento_id: id, descricao, numero_parcelas: itens.length, conta_id: 1,
    data_primeira_parcela: itens[0][0], valor_total_centavos: itens.reduce((s, i) => s - i[1], 0),
    soma_parcelas: itens.reduce((s, i) => s - i[1], 0),
    parcelas: itens.map(([data, valor], i) => ({
      data, valor_centavos: -valor, parcela_numero: i + 1, parcela_total: itens.length,
    })),
  });
  const mob = detalhe(1, 'Mesa de trabalho', [['2026-12-01', 24000], ['2027-01-08', 24000], ['2027-02-08', 24000]]);
  const curso = detalhe(2, 'Curso de fotografia', [['2026-12-18', 16000], ['2027-01-18', 16000]]);
  const recorrentes = [
    r(1, 'Internet de casa', -10990, 8), r(2, 'Streaming', -3190, 14),
    r(3, 'Plano anual da academia', -96000, 21, { periodicidade: 'anual' }),
    r(4, 'Salário de dezembro', 560000, 5, { tipo: 'renda' }),
    r(5, 'Clube cancelado', -5000, 15, { ativa: 0 }),
    r(6, 'Feira semanal', -1000, 1, { periodicidade: 'semanal' }),
    r(7, 'Seguro anual', -50000, 5, { periodicidade: 'anual', data_inicio: '2026-12-05' }),
  ];
  const previsao = (assinatura_id, data_prevista, valor_centavos) => ({ assinatura_id, data_prevista, valor_centavos, vezes: 1 });
  const projecoes = [
    { mes_referencia: '2026-12', itens: [previsao(1, '2026-12-08', -10990), previsao(4, '2026-12-05', 560000)] },
    { mes_referencia: '2027-01', itens: [previsao(6, '2027-01-01', -4000)] },
    { mes_referencia: '2027-02', itens: [previsao(2, '2027-02-14', -3190)] },
    { mes_referencia: '2027-11', itens: [previsao(3, '2027-11-21', -96000)] },
  ];
  const alertas = { aumentos: [], zumbis: [], total: 0 };
  await page.route((url) => url.pathname.startsWith('/api/'), async (rota) => {
    const url = new URL(rota.request().url());
    const mes = url.searchParams.get('mes') ?? '2026-12';
    const vazio = modo === 'vazio';
    switch (url.pathname) {
      case '/api/orcamentos': {
        if (modo === 'erro' && falhasOrcamento++ === 0) return rota.fulfill({ status: 500, json: { erro: 'Oscilação de teste' } });
        const itens = vazio ? [] : [
          item(1, 'Mercado e feira', 80000, 68200, 5000),
          item(2, 'Transporte', 40000, 46390),
          item(3, modo === 'longo' ? 'A'.repeat(100) : 'Lazer', 30000, modo === 'longo' ? 125000000 : 12800),
        ];
        const disponivel = itens.reduce((s, i) => s + i.disponivel_centavos, 0);
        const gasto = itens.reduce((s, i) => s + i.gasto_centavos, 0);
        return rota.fulfill({ json: { meses: ['2026-11', '2026-12'], situacao: {
          mes, fracao_do_mes: 0.04, dias_restantes: 30, itens,
          total_orcado_centavos: disponivel, total_gasto_centavos: gasto,
          total_restante_centavos: disponivel - gasto, gasto_sem_orcamento_centavos: 0,
        } } });
      }
      case '/api/assinaturas':
        return rota.fulfill({ json: { assinaturas: vazio ? [] : recorrentes.filter((a) => a.assinatura_id < 6 || modo === 'semanal'), alertas } });
      case '/api/assinaturas/1':
        return rota.fulfill({ json: { ...recorrentes[0], historico: [], candidatas: [] } });
      case '/api/assinaturas/projecao':
        mesesDaProjecao = Number(url.searchParams.get('meses'));
        const meses = projecoes.map((p) => modo !== 'semanal' || p.mes_referencia !== '2026-12' ? p : {
          ...p, itens: [...p.itens, { ...previsao(6, '2026-12-01', -3000), vezes: 3 }],
        });
        if (modo === 'semanal' && mesesDaProjecao >= 13) {
          meses.push({ mes_referencia: '2027-12', itens: [previsao(7, '2027-12-05', -50000)] });
        }
        return rota.fulfill({ json: { projecoes: vazio ? [] : meses } });
      case '/api/transacoes': {
        if (url.searchParams.get('de') !== '2026-12-01' || url.searchParams.get('regime') !== 'competencia'
          || url.searchParams.get('limite') !== '2000' || url.searchParams.get('conta_id') !== '1') return rota.continue();
        buscasDeVinculos++;
        const deslocado = Number(url.searchParams.get('deslocamento'));
        const linhas = deslocado ? [
          { assinatura_id: 2, data: '2026-12-01', valor_centavos: -2990 },
          { assinatura_id: 2, data: '2027-01-14', valor_centavos: -3190 },
        ] : [{ assinatura_id: 4, data: '2026-12-01', valor_centavos: 560000 }];
        if (modo === 'semanal' && deslocado) linhas.push({ assinatura_id: 7, data: '2026-12-05', valor_centavos: -50000 });
        return rota.fulfill({ json: { linhas, total: modo === 'semanal' ? 4 : 3 } });
      }
      case '/api/parcelamentos':
        return rota.fulfill({ json: { parcelamentos: vazio ? [] : [
          { parcelamento_id: 1, parcelas_futuras: 2 }, { parcelamento_id: 2, parcelas_futuras: 2 },
          { parcelamento_id: 3, parcelas_futuras: 0 },
        ] } });
      case '/api/parcelamentos/1': return rota.fulfill({ json: mob });
      case '/api/parcelamentos/2': return rota.fulfill({ json: curso });
      case '/api/parcelamentos/3': buscaEncerrado = true; return rota.continue();
      default: return rota.continue();
    }
  });
  await page.goto(base + '/#token=galeria');
  let acesso = 0;
  const abrir = async (hash = 'planos', tema = 'claro') => {
    await page.evaluate((valor) => localStorage.setItem('financas.tema', valor), tema);
    await page.goto(base + '/?parte=4&acesso=' + (++acesso) + '#/' + hash);
    const titulo = hash.startsWith('orcamentos') ? 'Orçamentos' : hash.startsWith('assinaturas') ? 'Recorrências' : 'Planejar';
    await page.waitForFunction((nome) => document.title === nome + ' · yFinnance', titulo);
  };
  const tabular = async (alvo) => {
    for (let i = 0; i < 65; i++) {
      await page.keyboard.press('Tab');
      if (await alvo.evaluate((el) => el === document.activeElement)) return;
    }
    throw new Error('Controle não encontrado com Tab: ' + await alvo.textContent());
  };
  const moeda = (s) => s.replace(/\s/g, ' ');
  const detalheTeclado = async (botao, dialogo) => {
    await tabular(botao);
    await page.keyboard.press('Enter');
    await dialogo.waitFor();
    await page.keyboard.press('Escape');
    await dialogo.waitFor({ state: 'hidden' });
    return botao.evaluate((el) => document.activeElement === el);
  };

  for (const largura of [375, 1280]) {
    for (const tema of ['claro', 'escuro']) {
      const nome = largura + '-' + tema;
      await page.setViewportSize({ width: largura, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await abrir('planos', tema);
      await parcelas.getByText('Curso de fotografia', { exact: true }).first().waitFor();
      await fixas.getByText('Streaming', { exact: true }).waitFor();
      const definir = orcamento.getByRole('button', { name: 'Definir orçamento', exact: true });
      await tabular(definir);
      const medidas = await definir.evaluate((botao) => {
        const raiz = document.querySelector('.planos');
        const grade = document.querySelector('.planos__grade');
        const duracao = (valor) => valor.split(',').some((n) => Number.parseFloat(n) > 0);
        return {
          tema: document.documentElement.dataset.tema,
          largura: document.documentElement.clientWidth,
          larguraConteudo: document.documentElement.scrollWidth,
          colunas: getComputedStyle(grade).gridTemplateColumns.split(' ').length,
          foco: botao.matches(':focus-visible'),
          contorno: getComputedStyle(botao).outlineWidth,
          altura: botao.getBoundingClientRect().height,
          movimentoReduzido: matchMedia('(prefers-reduced-motion: reduce)').matches,
          movimentoAtivo: [raiz, ...raiz.querySelectorAll('*')].some((el) => {
            const estilo = getComputedStyle(el);
            return duracao(estilo.transitionDuration) || duracao(estilo.animationDuration);
          }),
        };
      });
      conferir('Leiaute, tema, foco e movimento em ' + nome, medidas.tema === tema && medidas.largura === largura
        && medidas.larguraConteudo === largura && medidas.colunas === (largura === 375 ? 1 : 2)
        && medidas.foco && medidas.contorno === '2px' && medidas.altura >= 44
        && medidas.movimentoReduzido && !medidas.movimentoAtivo, medidas);
      const selos = orcamento.locator('.selo--alerta');
      conferir('Estouro textual e em coral em ' + nome, await selos.count() === 1
        && moeda(await selos.first().textContent()).includes('Passou R$ 63,90')
        && await selos.first().locator('svg').count() === 1
        && await selos.first().evaluate((el, cor) => getComputedStyle(el).backgroundColor === cor, tema === 'claro' ? 'rgb(252, 239, 233)' : 'rgb(51, 23, 14)'));
      conferir('Total de contas fixas em ' + nome, moeda(await fixas.innerText()).includes('R$ 139,80')
        && await fixas.getByText('Salário de dezembro').count() === 0
        && await fixas.getByText('Clube cancelado').count() === 0
        && (await fixas.innerText()).includes('14/01/2027'));
      conferir('Parcelas a vencer em ' + nome, moeda(await parcelas.innerText()).includes('R$ 400,00')
        && (await parcelas.innerText()).toLowerCase().includes('fevereiro de 2027')
        && !(await parcelas.innerText()).includes('01/12/2026'));
      await page.evaluate(async () => {
        document.activeElement?.blur();
        window.scrollTo(0, 0);
        await document.fonts.ready;
      });
      if (pastaCapturas) await page.screenshot({ path: pastaCapturas + '/planos-' + nome + '.png', fullPage: true });
    }
  }

  const valoresOrcamento = moeda(await orcamento.innerText());
  conferir('Orçamento inclui os valores planejado e disponível',
    ['R$ 800,00', 'R$ 850,00', 'R$ 682,00'].every((valor) => valoresOrcamento.includes(valor)));
  conferir('Consultou segunda página de lançamentos vinculados', buscasDeVinculos === 8);
  conferir('Omitiu a consulta de parcelamento encerrado', !buscaEncerrado);
  const editar = orcamento.getByRole('button', { name: 'Editar orçamento de Mercado e feira' });
  const cadastro = fixas.getByRole('button', { name: 'Cadastrar conta fixa ou assinatura' });
  const verAssinatura = fixas.getByRole('button', { name: /Internet de casa/ });
  const verParcela = parcelas.getByRole('button', { name: /Curso de fotografia/ }).first();
  conferir('Abre e fecha edição de orçamento com teclado e restaura foco',
    await detalheTeclado(editar, page.getByRole('dialog', { name: 'Orçamento de Mercado e feira' })));
  conferir('Abre e fecha cadastro de conta fixa com teclado e restaura foco',
    await detalheTeclado(cadastro, page.getByRole('dialog', { name: 'Nova assinatura' })));
  conferir('Abre e fecha detalhe de assinatura com teclado e restaura foco',
    await detalheTeclado(verAssinatura, page.getByRole('dialog', { name: 'Internet de casa' })));
  conferir('Abre e fecha detalhe de parcela com teclado e restaura foco',
    await detalheTeclado(verParcela, page.getByRole('dialog', { name: 'Curso de fotografia' })));

  conferir('A projeção cobre o mesmo mês do próximo ano', mesesDaProjecao === 13);
  modo = 'semanal';
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00-03:00'));
  await abrir();
  const semanal = fixas.getByRole('button', { name: /Feira semanal/ });
  await semanal.waitFor();
  conferir('Cobranças semanais agrupadas distinguem data de referência e vencimento', (await semanal.innerText()).includes('Data de referência')
    && !(await semanal.innerText()).includes('Próx. vencimento'));
  conferir('Anual já cobrada mostra o próximo ciclo', (await fixas.getByRole('button', { name: /Seguro anual/ }).innerText()).includes('Próx. vencimento: 05/12/2027'));
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00-03:00'));
  modo = 'longo';
  await page.setViewportSize({ width: 375, height: 900 });
  for (const tema of ['claro', 'escuro']) {
    await abrir('planos', tema);
    await orcamento.getByText('A'.repeat(100), { exact: true }).waitFor();
    conferir('Nome e valor longos sem rolagem horizontal em ' + tema,
      await page.evaluate(() => document.documentElement.scrollWidth === 375)
      && moeda(await orcamento.innerText()).includes('R$ 1.250.000,00'));
  }
  modo = 'erro';
  await abrir();
  const tentar = orcamento.getByRole('button', { name: 'Tentar de novo' });
  await tentar.waitFor();
  await fixas.getByText('Streaming', { exact: true }).waitFor();
  await parcelas.getByText('Curso de fotografia', { exact: true }).first().waitFor();
  conferir('Falha do orçamento preserva as outras seções', await tentar.isVisible());
  await tabular(tentar);
  await page.keyboard.press('Enter');
  await orcamento.getByText('Mercado e feira', { exact: true }).waitFor();
  conferir('Repetição da leitura devolve orçamento e foco à seção', await orcamento.getByRole('heading', { name: 'Orçamento do mês', exact: true })
    .evaluate((el) => document.activeElement === el));

  modo = 'vazio';
  await abrir();
  for (const [secao, texto, acao, papel] of [
    [orcamento, 'Nenhum orçamento neste mês', 'Definir orçamento', 'button'],
    [fixas, 'Nenhuma conta fixa ou assinatura', 'Cadastrar conta fixa ou assinatura', 'button'],
    [parcelas, 'Nenhuma parcela a vencer', 'Ver faturas', 'link'],
  ]) {
    await secao.getByText(texto, { exact: true }).waitFor();
    conferir(texto + ' com ação', await secao.getByRole(papel, { name: acao }).isVisible());
  }
  await abrir('orcamentos/2026-11');
  conferir('Link direto conserva orçamento de novembro', (await page.locator('.tela__subtitulo').innerText()).includes('novembro de 2026'));
  await abrir('assinaturas/renda');
  conferir('Link direto conserva a vista de renda', await page.getByRole('button', { name: 'Nova renda' }).isVisible());
  await abrir();
  await page.locator('h1').evaluate((el) => el.focus());
  await page.keyboard.press('g');
  await page.keyboard.press('o');
  await page.waitForURL((url) => url.hash === '#/orcamentos');
  conferir('G O abre Orçamentos', true);
  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await page.waitForURL((url) => url.hash === '#/assinaturas');
  conferir('G S abre Assinaturas', true);
  conferir('Sem exceções de JavaScript', erros.length === 0, erros);

  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
};
