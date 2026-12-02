async (page) => {
  // Regressões da parte 3 (Lançamentos) na galeria (porta 8750). Rode pelo
  // browser_run_code_unsafe do Playwright com `filename` apontando para este
  // arquivo. Nada aqui grava dados: a galeria recusa mutações e as leituras que
  // precisam de outro formato são interceptadas antes da rede.
  const BASE = 'http://127.0.0.1:8750';
  const resultados = [];
  const conferir = (teste, passou, detalhe = null) => resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe: JSON.parse(JSON.stringify(detalhe)) } : {}) });
  const quadros = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const pronto = () => page.waitForFunction(() => !document.querySelector('#conteudo[aria-busy]') && !document.querySelector('.lancamentos__lista[aria-busy]'));
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const ehLista = (url) => new URL(url).pathname === '/api/transacoes';
  const pedidos = [];
  page.on('request', (r) => { if (ehLista(r.url()) && r.method() === 'GET') pedidos.push(Object.fromEntries(new URL(r.url()).searchParams)); });

  const item = (i, extra = {}) => ({
    transacao_id: 1000 + i, conta_id: 1, conta_nome: 'Conta do dia a dia', categoria_id: 1,
    categoria_nome: 'Alimentação e compras para toda família!', descricao: `Lançamento ${i}`,
    data: '2026-11-17', data_caixa: null, valor_centavos: -(100 + i), metodo: 'pix', origem: 'manual',
    canal_entrada: null, conciliado: 0, conta_no_resultado: 1, tags: [], ...extra,
  });
  const resposta = (linhas, { total = linhas.length, deslocamento = 0, limite = 100, totais = null } = {}) => ({
    linhas, total, limite, deslocamento,
    totais: totais ?? { entradas: 0, saidas: -linhas.reduce((s, l) => s + Math.abs(l.valor_centavos), 0), resultado: 0, quantidade: total, sem_categoria: 0, nao_conciliadas: 0 },
  });
  const rotaLista = async (responder) => {
    await page.unroute(ehLista).catch(() => {});
    await page.route(ehLista, async (rota) => {
      if (rota.request().method() !== 'GET') return rota.fulfill({ status: 405, json: { erro: 'sem gravação na regressão' } });
      return responder(rota, Object.fromEntries(new URL(rota.request().url()).searchParams));
    });
  };
  const soltarLista = () => page.unroute(ehLista).catch(() => {});
  const abrir = async (hash, consulta) => {
    await page.goto(`${BASE}/?regressao=${consulta}#/${hash}`);
    await page.waitForFunction(() => document.title === 'Lançamentos · yFinnance');
    await pronto();
  };
  const semRolagemHorizontal = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  if (page.clock?.setFixedTime) await page.clock.setFixedTime(new Date('2026-11-17T12:00:00-03:00'));
  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/#token=galeria`);
  await page.evaluate(() => localStorage.setItem('financas.tema', 'claro'));

  // 1. Celular: lista por dia, sem tabela nem rolagem horizontal.
  await abrir('lancamentos', 'lista');
  conferir('Celular não usa tabela', await page.locator('#conteudo table').count() === 0);
  conferir('Celular sem rolagem horizontal', await semRolagemHorizontal());
  const dias = await page.locator('.lancamentos__dia-titulo').allTextContents();
  conferir('Cabeçalhos hoje e ontem', dias[0] === 'hoje' && dias[1] === 'ontem', dias);
  const primeiro = page.locator('.lanc-item').first();
  conferir('Item mostra sigla, descrição, origem e valor', await primeiro.locator('.lanc-item__sigla').count() === 1
    && (await primeiro.locator('.lanc-item__titulo').textContent()) === 'Compra de exemplo de valor alto'
    && (await primeiro.locator('.lanc-item__valor').textContent()).includes('1.250.000,00'));
  conferir('Canal do Telegram aparece no item', (await page.locator('.lanc-item', { hasText: 'Café da tarde' }).locator('.lanc-item__detalhe').textContent()).includes('pelo Telegram'));
  conferir('Nada de null, undefined ou NaN na tela', !/\bnull\b|\bundefined\b|NaN/.test(await page.locator('#conteudo').textContent()));
  conferir('Celular esconde as caixas de seleção', await page.locator('.lanc-item__marcar:visible').count() === 0);

  // 2. Tocar no item abre a folha de edição da parte 2.
  await primeiro.click();
  await page.waitForSelector('dialog.folha-lancamento[open]');
  conferir('Tocar no item abre Editar lançamento', (await page.locator('dialog.folha-lancamento[open] h2').textContent()) === 'Editar lançamento');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.folha-lancamento[open]'));

  // 3. Busca: pausa e resposta antiga atrasada que não substitui a nova.
  let soltarAntiga;
  const antiga = new Promise((r) => { soltarAntiga = r; });
  await rotaLista(async (rota, q) => {
    if (q.busca === 'ma') { await antiga; return rota.fulfill({ json: resposta([item(1, { descricao: 'RESPOSTA ANTIGA' })]) }); }
    return rota.fulfill({ json: resposta([item(2, { descricao: q.busca ? `RESPOSTA NOVA ${q.busca}` : 'SEM BUSCA' })]) });
  });
  await abrir('lancamentos', 'busca');
  const antes = pedidos.length;
  await page.locator('[name="busca"]').fill('ma');
  await page.waitForTimeout(80);
  conferir('Busca espera a pausa antes de consultar', pedidos.length === antes);
  await page.waitForTimeout(400);
  conferir('Busca consulta depois da pausa', pedidos.at(-1)?.busca === 'ma', pedidos.at(-1));
  await page.locator('[name="busca"]').fill('mercado');
  await page.waitForFunction(() => document.querySelector('.lancamentos__lista')?.textContent.includes('RESPOSTA NOVA mercado'));
  soltarAntiga();
  await page.waitForTimeout(250); await quadros();
  const textoLista = await page.locator('.lancamentos__lista').textContent();
  conferir('Resposta antiga atrasada não substitui a nova', textoLista.includes('RESPOSTA NOVA mercado') && !textoLista.includes('RESPOSTA ANTIGA'));
  await soltarLista();

  // 4. Filtros: folha, consulta literal com conta_id e pílula que remove.
  await abrir('lancamentos', 'filtros');
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.waitForSelector('dialog.folha-filtros[open]');
  await page.locator('dialog.folha-filtros select[name="conta_id"]').selectOption('1');
  const comConta = page.waitForRequest((r) => ehLista(r.url()) && new URL(r.url()).searchParams.get('conta_id') === '1');
  await page.locator('dialog.folha-filtros').getByRole('button', { name: 'Aplicar' }).click();
  const qConta = Object.fromEntries(new URL((await comConta).url()).searchParams);
  conferir('Aplicar conta gera a consulta literal', qConta.conta_id === '1' && qConta.deslocamento === '0' && qConta.limite === '100' && qConta.ordenar_por === 'data', qConta);
  await pronto();
  const pilula = page.getByRole('button', { name: 'Remover filtro Conta: Conta do dia a dia' });
  conferir('Pílula do filtro de conta aparece', await pilula.isVisible());
  const semConta = page.waitForRequest((r) => ehLista(r.url()) && !new URL(r.url()).searchParams.get('conta_id'));
  await pilula.click();
  await semConta; await pronto();
  conferir('Pílula remove o filtro', await page.locator('.lancamentos__ativo').count() === 0);

  // 5. Ordenação alcançável no celular.
  for (const [nome, chave] of [['Descrição', 'descricao'], ['Valor', 'valor'], ['Data', 'data']]) {
    const pedido = page.waitForRequest((r) => ehLista(r.url()) && new URL(r.url()).searchParams.get('ordenar_por') === chave);
    await page.locator('.lancamentos__ordem').getByRole('button', { name: nome, exact: true }).click();
    conferir(`Ordenar por ${nome} no celular`, await pedido.then(() => true, () => false));
    await pronto();
  }
  const direcao = page.waitForRequest((r) => ehLista(r.url()) && new URL(r.url()).searchParams.get('ordem') === 'asc');
  await page.locator('.lancamentos__direcao').click();
  conferir('Inverter a direção da ordenação', await direcao.then(() => true, () => false));
  await pronto();
  await page.locator('.lancamentos__direcao').click(); await pronto();

  await page.evaluate(() => localStorage.setItem('financas.regime', 'caixa'));
  await abrir('transacoes', 'ordenar-caixa');
  const qCaixa = pedidos.at(-1);
  conferir('Ordenar por Data em caixa consulta a data de caixa', qCaixa?.regime === 'caixa' && qCaixa.ordenar_por === 'data_caixa', qCaixa);
  await page.evaluate(() => localStorage.removeItem('financas.regime'));

  // 6. Atalho do Resumo chega limpo, com sentido de saída e sem busca antiga.
  await abrir('transacoes/busca/velha', 'busca-velha');
  const atalho = page.waitForRequest((r) => ehLista(r.url()) && new URL(r.url()).searchParams.get('categoria_id') === '1');
  await abrir('transacoes/categoria/1/de/2026-11-01/ate/2026-11-30', 'atalho');
  const qAtalho = Object.fromEntries(new URL((await atalho).url()).searchParams);
  conferir('Atalho do Resumo chega com saída e sem busca', qAtalho.sentido === 'saida' && !qAtalho.busca && qAtalho.de === '2026-11-01' && qAtalho.ate === '2026-11-30', qAtalho);
  conferir('Campo de busca vazio depois do atalho', (await page.locator('[name="busca"]').inputValue()) === '');

  // 7. Carregar mais: deslocamento certo e o dia da fronteira sem cabeçalho repetido.
  const pagina1 = Array.from({ length: 100 }, (_, i) => item(i, { data: i < 60 ? '2026-11-17' : '2026-11-10' }));
  const pagina2 = Array.from({ length: 50 }, (_, i) => item(100 + i, { data: i < 20 ? '2026-11-10' : '2026-11-03' }));
  await rotaLista((rota, q) => rota.fulfill({ json: q.deslocamento === '100'
    ? resposta(pagina2, { total: 150, deslocamento: 100 }) : resposta(pagina1, { total: 150 }) }));
  await abrir('lancamentos', 'carregar-mais');
  const mais = page.waitForRequest((r) => ehLista(r.url()) && new URL(r.url()).searchParams.get('deslocamento') === '100');
  await page.getByRole('button', { name: 'Carregar mais' }).click();
  conferir('Carregar mais pede o deslocamento carregado', await mais.then(() => true, () => false));
  await page.waitForFunction(() => document.querySelectorAll('.lanc-item').length === 150);
  const titulos = await page.locator('.lancamentos__dia-titulo').allTextContents();
  conferir('Dia da fronteira não repete o cabeçalho', titulos.filter((t) => t === 'ter, 10 de nov').length === 1 && titulos.length === 3, titulos);
  conferir('Sem itens repetidos depois de carregar mais', new Set(await page.locator('.lanc-item').evaluateAll((xs) => xs.map((x) => x.dataset.id))).size === 150);
  conferir('Sem Carregar mais quando tudo chegou', await page.getByRole('button', { name: 'Carregar mais' }).count() === 0);

  // 8. Totais do topo vêm de `totais`, não da soma da página.
  await rotaLista((rota) => rota.fulfill({ json: resposta([item(1), item(2)], { total: 42, totais: { entradas: 777700, saidas: -333300, resultado: 444400, quantidade: 42, sem_categoria: 0, nao_conciliadas: 0 } }) }));
  await abrir('lancamentos', 'totais');
  const totais = await page.locator('.lancamentos__totais').textContent();
  conferir('Totais do topo vêm da API', totais.includes('7.777,00') && totais.includes('3.333,00') && totais.includes('4.444,00') && totais.includes('42'), totais);

  // 9. Textos longos e 300 itens em 375 px, nos dois temas.
  const longos = Array.from({ length: 300 }, (_, i) => item(i, {
    descricao: `${'Descrição muito comprida de um lançamento '.repeat(3)}${i}`.slice(0, 120),
    categoria_nome: 'Categoria com quarenta caracteres de nom',
    valor_centavos: -125000000, data: i % 2 ? '2026-11-16' : '2026-11-17',
  }));
  await rotaLista((rota) => rota.fulfill({ json: resposta(longos, { total: 300 }) }));
  for (const tema of ['claro', 'escuro']) {
    await page.evaluate((t) => localStorage.setItem('financas.tema', t), tema);
    await abrir('lancamentos', `longos-${tema}`);
    const medida = await page.evaluate(() => {
      const valores = [...document.querySelectorAll('.lanc-item__valor')];
      return {
        semRolagem: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        valorInteiro: valores.every((v) => v.scrollWidth <= v.clientWidth + 1 && v.getBoundingClientRect().right <= document.documentElement.clientWidth),
        alvos: [...document.querySelectorAll('.lanc-item')].every((b) => b.getBoundingClientRect().height >= 44),
        itens: valores.length,
      };
    });
    medida.totaisSemQuebra = await page.evaluate(() => [...document.querySelectorAll('.lancamentos__total dd')].every((d) => d.getBoundingClientRect().height < 40 && d.getBoundingClientRect().right <= document.documentElement.clientWidth));
    conferir(`300 itens longos em 375 px, tema ${tema}`, medida.semRolagem && medida.valorInteiro && medida.alvos && medida.totaisSemQuebra && medida.itens === 300, medida);
  }
  await page.evaluate(() => localStorage.setItem('financas.tema', 'claro'));
  await soltarLista();

  // 12. Abas da área: Tudo, Faturas e Importar navegam por URL e marcam a ativa.
  for (const [hash, ativa] of [['transacoes', 'Tudo'], ['transacoes/faturas', 'Faturas'], ['transacoes/importar', 'Importar']]) {
    await abrir(hash, `aba-${ativa}`);
    const abas = page.locator('nav.lancamentos__abas');
    const atual = await abas.locator('[aria-current="page"]').allTextContents();
    conferir(`Aba ${ativa} marcada em #/${hash}`, await abas.count() === 1 && atual.length === 1 && atual[0].startsWith(ativa)
      && await abas.getByRole('link', { name: 'Tudo' }).count() === 1 && await abas.getByRole('link', { name: 'Faturas' }).count() === 1
      && await abas.getByRole('link', { name: 'Importar' }).count() === 1, atual);
    conferir(`Sem cabeçalho antigo Movimento em #/${hash}`, await page.locator('#conteudo .tela__titulo', { hasText: 'Movimento' }).count() === 0 && await page.locator('#conteudo .segmentado').count() === 0);
  }
  for (const tema of ['claro', 'escuro']) {
    await page.evaluate((t) => localStorage.setItem('financas.tema', t), tema);
    for (const vista of ['faturas', 'importar']) {
      await abrir(`transacoes/${vista}`, `${vista}-${tema}`);
      conferir(`${vista} em 375 px sem rolagem horizontal, tema ${tema}`, await semRolagemHorizontal());
    }
  }
  await page.evaluate(() => localStorage.setItem('financas.tema', 'claro'));

  // 13. Prévia de importação: cópia repetida no arquivo não é "já existe" (AUD-008).
  const linhaPrevia = (indice, situacao, hash, motivo) => ({ indice, situacao, motivo, conflito: null, hash_dedupe: hash, data: '2026-11-10', descricao_original: `COMPRA ${indice}`, valor_centavos: -4290 });
  const previaBanco = [0, 1].map((i) => ({
    ...linhaPrevia(i, 'duplicada', 'h9', 'mesma conta, data, valor e descrição já existem'),
    descricao_original: 'COMPRA',
    conflito: { transacao_id: 9, data: '2026-11-10', valor_centavos: -4290, descricao: 'COMPRA' },
  }));
  let apenasDoBanco = false;
  await page.route((u) => u.pathname === '/api/importar/arquivos', (rota) => rota.fulfill({ json: { diretorio: null, arquivos: [{ nome: 'extrato.ofx', formato_provavel: 'ofx', bytes: 2048, modificado_em: '2026-11-17T10:00:00Z' }] } }));
  await page.route((u) => u.pathname === '/api/importar/previa', (rota) => rota.fulfill({ json: {
    arquivo: 'extrato.ofx', formato: 'ofx', conta: { conta_id: 1, nome: 'Conta do dia a dia' }, bytes: 2048, hash_arquivo: 'x', ja_importado: [], meta: { avisos: [], rejeitadas: [] },
    resumo: { novas: apenasDoBanco ? 0 : 1, duplicadas: apenasDoBanco ? 2 : 3, suspeitas: 0 },
    itens: apenasDoBanco ? previaBanco : [linhaPrevia(0, 'nova', 'h1', ''), linhaPrevia(1, 'duplicada', 'h1', 'linha repetida dentro do próprio lote (igual à linha 1)'),
      linhaPrevia(2, 'duplicada', 'h1', 'linha repetida dentro do próprio lote (igual à linha 1)'), linhaPrevia(3, 'duplicada', 'h9', 'mesma conta, data, valor e descrição já existem')],
  } }));
  const abrirPrevia = async (caso) => {
    await abrir('transacoes/importar', caso);
    await page.locator('#conteudo tr', { hasText: 'extrato.ofx' }).getByRole('button', { name: 'Importar', exact: true }).click();
    await page.getByRole('button', { name: 'Pré-visualizar' }).click();
    await page.locator('.previa__linha').first().waitFor();
    return page.locator('.previa__linha').evaluateAll((ls) => ls.map((l) => l.querySelector('td:nth-child(2)').textContent.trim()));
  };
  const situacoes = await abrirPrevia('previa');
  conferir('Prévia marca as cópias do arquivo como repetidas no arquivo', situacoes[1] === 'repetida no arquivo' && situacoes[2] === 'repetida no arquivo', situacoes);
  conferir('Prévia marca o duplicado do banco como já existe', situacoes[3] === 'já existe' && situacoes[0] === 'nova', situacoes);
  const resumoPrevia = await page.locator('.previa__resumo').textContent();
  conferir('Resumo da prévia separa repetidas no arquivo de já existem', resumoPrevia.includes('2 repetidas no arquivo') && resumoPrevia.includes('1 já existe'), resumoPrevia);
  conferir('Prévia explica que a cópia repetida não é lançamento que já existia', (await page.locator('.previa__repetidas').textContent()).includes('não é um lançamento que já existia'));
  conferir('Prévia sem null, undefined ou NaN', !/\bnull\b|\bundefined\b|NaN/.test(await page.locator('.modal').last().textContent()));
  await page.keyboard.press('Escape');
  apenasDoBanco = true;
  const situacoesBanco = await abrirPrevia('previa-banco');
  conferir('As duas ocorrências do hash existente são marcadas como já existe',
    situacoesBanco.length === 2 && situacoesBanco.every((situacao) => situacao === 'já existe')
      && (await page.locator('.previa__resumo').textContent()).includes('2 já existem'), situacoesBanco);
  conferir('Prévia de hash existente não orienta lançar uma cópia à mão',
    await page.locator('.previa__repetidas').count() === 0 && !/à mão/.test(await page.locator('.modal').last().textContent()));
  await page.keyboard.press('Escape');
  await page.unroute((u) => u.pathname === '/api/importar/arquivos').catch(() => {});
  await page.unroute((u) => u.pathname === '/api/importar/previa').catch(() => {});
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  // 14. Conferir: pendências do assistente, confirmar uma vez, revisar, descartar e 409.
  const ehConfirmar = (u) => /^\/api\/entrada\/confirmar\/\d+$/.test(u.pathname);
  const ehDescartar = (u) => /^\/api\/entrada\/descartar\/\d+$/.test(u.pathname);
  const confirmados = [];
  const prontoConferir = () => page.waitForFunction(() => document.querySelector('.conferir .conferir__lista') && !document.querySelector('#conteudo[aria-busy]') && !document.querySelector('.conferir__lista[aria-busy]'));
  await page.route(ehConfirmar, async (rota) => {
    confirmados.push({ id: rota.request().url().split('/').pop(), corpo: rota.request().postDataJSON() });
    await new Promise((r) => setTimeout(r, 300));
    return rota.fulfill({ json: { situacao: 'lancada' } });
  });
  const descartados = [];
  await page.route(ehDescartar, (rota) => { descartados.push(rota.request().url()); return rota.fulfill({ json: { situacao: 'descartada' } }); });
  await page.goto(`${BASE}/?regressao=conferir#/transacoes/conferir`);
  await page.waitForFunction(() => document.title === 'Lançamentos · yFinnance');
  await prontoConferir();
  const abaConferir = page.locator('nav.lancamentos__abas [aria-current="page"]');
  conferir('Aba Conferir ativa mostra o número', (await abaConferir.textContent()).includes('Conferir') && (await abaConferir.textContent()).includes('2'));
  const itensConferir = page.locator('.conferir__item');
  conferir('Conferir lista as duas pendências', await itensConferir.count() === 2);
  const completo = itensConferir.filter({ hasText: 'mercado 42,90' });
  const textoCompleto = await completo.textContent();
  conferir('Item mostra texto, valor, descrição, categoria, conta, data e canal', ['mercado 42,90', 'R$ 42,90', 'Mercado', 'Alimentação e compras para toda família!', 'Conta do dia a dia', '17/11/2026', 'pelo Telegram'].every((t) => textoCompleto.includes(t)), textoCompleto);
  await completo.getByRole('button', { name: 'Confirmar', exact: true }).dblclick();
  await page.waitForTimeout(700);
  conferir('Confirmar com duplo toque envia uma vez, com os dados entendidos', confirmados.length === 1 && confirmados[0].id === '1'
    && JSON.stringify(confirmados[0].corpo) === JSON.stringify({ valor_centavos: -4290, descricao: 'Mercado', categoria_id: 1, conta_id: 1, data: '2026-11-17' }), confirmados);
  await page.goto(`${BASE}/?regressao=conferir-revisar#/transacoes/conferir`);
  await prontoConferir();
  const incompleto = page.locator('.conferir__item').filter({ hasText: 'paguei a luz' });
  conferir('Item sem valor ou conta não oferece Confirmar direto', await incompleto.getByRole('button', { name: 'Confirmar', exact: true }).count() === 0);
  confirmados.length = 0;
  await incompleto.getByRole('button', { name: 'Revisar' }).click();
  const revisar = page.locator('dialog.folha-conferir[open]');
  await revisar.waitFor();
  await revisar.getByRole('button', { name: 'Confirmar lançamento' }).click();
  await page.waitForTimeout(200);
  conferir('Revisar sem valor e sem conta não confirma e avisa', confirmados.length === 0 && (await revisar.locator('[role="alert"]').textContent()).length > 0);
  await revisar.locator('[name="valor"]').fill('12,50');
  await revisar.locator('select[name="conta_id"]').selectOption('1');
  await revisar.getByRole('button', { name: 'Confirmar lançamento' }).click();
  await page.waitForTimeout(700);
  conferir('Revisar preenchido confirma uma vez com os campos', confirmados.length === 1 && confirmados[0].id === '2' && confirmados[0].corpo.valor_centavos === -1250 && confirmados[0].corpo.conta_id === 1, confirmados);
  await page.goto(`${BASE}/?regressao=conferir-descartar#/transacoes/conferir`);
  await prontoConferir();
  const paraDescartar = page.locator('.conferir__item').first();
  await paraDescartar.getByRole('button', { name: 'Descartar', exact: true }).click();
  conferir('Descartar pede confirmação na própria tela', descartados.length === 0 && await paraDescartar.getByRole('button', { name: 'Descartar de vez' }).isVisible());
  await paraDescartar.getByRole('button', { name: 'Manter' }).click();
  conferir('Manter desfaz o pedido de descarte', descartados.length === 0 && await paraDescartar.getByRole('button', { name: 'Descartar de vez' }).count() === 0);
  await paraDescartar.getByRole('button', { name: 'Descartar', exact: true }).click();
  await paraDescartar.getByRole('button', { name: 'Descartar de vez' }).click();
  await page.waitForTimeout(300);
  conferir('Descartar de vez envia o descarte', descartados.length === 1);
  // 409: a mensagem já virou lançamento (duas abas ou outro aparelho).
  await page.unroute(ehConfirmar).catch(() => {});
  await page.route(ehConfirmar, (rota) => rota.fulfill({ status: 409, json: { erro: 'esta mensagem já virou lançamento' } }));
  let jaLancada = false;
  await page.route((u) => u.pathname === '/api/entrada', async (rota) => {
    if (!jaLancada) return rota.fallback();
    return rota.fulfill({ json: { mensagens: [], pendentes: 0, lancadas: 1, descartadas: 0, erros: 0 } });
  });
  await page.goto(`${BASE}/?regressao=conferir-409#/transacoes/conferir`);
  await prontoConferir();
  await page.locator('.conferir__item').first().waitFor();
  jaLancada = true;
  await page.locator('.conferir__item').filter({ hasText: 'mercado 42,90' }).getByRole('button', { name: 'Confirmar', exact: true }).click();
  await page.locator('.conferir [role="alert"]').filter({ hasText: 'já virou lançamento' }).waitFor({ timeout: 4000 }).catch(() => {});
  await prontoConferir();
  conferir('409 aparece com role=alert e o item sai depois de recarregar', await page.locator('.conferir [role="alert"]').filter({ hasText: 'já virou lançamento' }).isVisible() && await page.locator('.conferir__item').count() === 0);
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  // 15. Selo de pendências na área e aba Conferir só com pendência.
  const ehResumoEntrada = (u) => u.pathname === '/api/entrada/resumo';
  await abrir('transacoes', 'selo');
  await page.waitForFunction(() => document.querySelector('a[data-area="lancamentos"] .area-pendencias'), null, { timeout: 4000 }).catch(() => {});
  const selos = await page.locator('a[data-area="lancamentos"] .area-pendencias [aria-hidden="true"]').allTextContents();
  conferir('Selo da área mostra 2 na lateral e na barra', selos.length === 2 && selos.every((t) => t === '2'), selos);
  conferir('Tudo mostra a aba Conferir com o número', await page.locator('nav.lancamentos__abas').getByRole('link', { name: 'Conferir, 2 pendentes' }).count() === 1);
  await page.route(ehResumoEntrada, (rota) => rota.fulfill({ json: { pendentes: 0, lancadas: 3, descartadas: 0, erros: 0 } }));
  await abrir('transacoes', 'selo-zero');
  await page.waitForTimeout(300);
  conferir('Selo some quando o resumo volta 0', await page.locator('.area-pendencias').count() === 0);
  conferir('Sem pendência não há aba Conferir', await page.locator('nav.lancamentos__abas').getByRole('link', { name: /Conferir/ }).count() === 0);
  await page.unroute(ehResumoEntrada).catch(() => {});
  await page.route(ehResumoEntrada, (rota) => rota.fulfill({ status: 500, json: { erro: 'falha no resumo' } }));
  await abrir('transacoes', 'selo-falha');
  await page.waitForTimeout(300);
  conferir('Falha no resumo de pendências não derruba a casca', await page.locator('a[data-area="lancamentos"]').count() === 2 && await page.locator('.lanc-item').count() === 3 && await page.locator('.area-pendencias').count() === 0);
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  // 16. Ir de Conferir para Tudo com a lista de pendências atrasada.
  let soltarPendencias;
  const pendenciasPresas = new Promise((r) => { soltarPendencias = r; });
  await page.route((u) => u.pathname === '/api/entrada', async (rota) => { await pendenciasPresas; return rota.fallback(); });
  await page.goto(`${BASE}/?regressao=conferir-corrida#/transacoes/conferir`);
  await page.waitForTimeout(200);
  await page.evaluate(() => { location.hash = '#/transacoes'; });
  await page.waitForFunction(() => document.querySelector('.lancamentos__lista') && !document.querySelector('#conteudo[aria-busy]'));
  soltarPendencias();
  await page.waitForTimeout(400); await quadros();
  conferir('Pendências atrasadas não aparecem em Tudo', await page.locator('.conferir__item').count() === 0 && await page.locator('.lanc-item').count() === 3 && await page.evaluate(() => location.hash === '#/transacoes'));
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  // 17. Teclado: ordenar, inverter e remover pílula não jogam o foco no topo.
  await abrir('transacoes/categoria/1/de/2026-11-01/ate/2026-11-30', 'foco');
  await page.locator('.lancamentos__ordem [data-ordem="valor"]').focus();
  await page.keyboard.press('Enter'); await pronto();
  const focoOrdem = await page.evaluate(() => document.activeElement?.dataset?.ordem ?? document.activeElement?.tagName);
  await page.locator('.lancamentos__direcao').focus();
  await page.keyboard.press('Enter'); await pronto();
  const focoDirecao = await page.evaluate(() => document.activeElement?.classList.contains('lancamentos__direcao'));
  const pilulasAntes = await page.locator('.lancamentos__ativo').count();
  await page.locator('.lancamentos__ativo').first().focus();
  await page.keyboard.press('Enter'); await pronto();
  const focoPilula = await page.evaluate(() => document.activeElement?.classList.contains('lancamentos__ativo') || document.activeElement?.getAttribute('name') === 'busca');
  conferir('Teclado: ordenar mantém o foco no botão escolhido', focoOrdem === 'valor', focoOrdem);
  conferir('Teclado: inverter mantém o foco na direção', focoDirecao);
  conferir('Teclado: remover pílula leva o foco à próxima pílula ou à busca', focoPilula && await page.locator('.lancamentos__ativo').count() === pilulasAntes - 1);

  // 10. Computador: seleção com barra de lote.
  await page.setViewportSize({ width: 1280, height: 900 });
  await abrir('lancamentos', 'computador');
  conferir('Computador mostra as caixas de seleção', await page.locator('.lanc-item__marcar:visible').count() === 3);
  conferir('Computador sem tabela', await page.locator('#conteudo table').count() === 0);
  await page.locator('.lanc-item__marcar').nth(0).check();
  await page.locator('.lanc-item__marcar').nth(1).check();
  const lote = page.locator('.lancamentos__lote');
  conferir('Barra de lote aparece com 2 selecionados', await lote.isVisible() && (await lote.textContent()).includes('2 selecionados'));
  conferir('Lote oferece categorizar e conferir', await lote.getByRole('button', { name: 'Categorizar' }).isVisible() && await lote.getByRole('button', { name: 'Marcar como conferidos' }).isVisible());
  await lote.getByRole('button', { name: 'Limpar seleção' }).press('Enter');
  conferir('Limpar seleção esconde a barra', !(await lote.isVisible()));
  const focoNaPrimeiraCaixa = await page.locator('.lanc-item__marcar').first().evaluate((caixa) => document.activeElement === caixa && !caixa.checked);
  conferir('Teclado: limpar seleção devolve o foco à primeira caixa desmarcada', focoNaPrimeiraCaixa);

  // 11. Atalho / foca a busca.
  await page.locator('body').click({ position: { x: 600, y: 5 } });
  await page.keyboard.press('/');
  await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'busca');
  conferir('/ foca a busca', true);
  await page.setViewportSize({ width: 375, height: 900 });

  conferir('Nenhum erro de JavaScript', erros.length === 0, erros);
  const falhas = resultados.filter((r) => !r.passou);
  if (falhas.length) throw new Error(JSON.stringify({ resultados, falhas }));
  return resultados;
}
