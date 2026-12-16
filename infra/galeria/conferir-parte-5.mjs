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
  const botao = (name) => page.getByRole('button', { name, exact: true });
  const entrada = (name) => page.locator('.mais-entrada').filter({ has: page.getByText(name, { exact: true }) });
  const ir = async (rota, titulo) => {
    await page.evaluate((x) => { location.hash = '#/' + x; }, rota);
    await h1(titulo).waitFor();
  };
  const exportacao = { formato: 'financas-export-v1', exportado_em: '2026-12-02T00:00:00Z', tabelas: { contas: 1 }, dados: { contas: [{ nome: 'Minha conta' }] } };
  const frases = [];
  let autenticado = true, retencao = false, estadoTelegram = 'ligado', falharPortal = true;
  let liberarExclusao;
  let falharExportacao = true, falharSaida = true, falharExclusao = true;
  let downloads = 0, postExportar = 0, getRetencao = 0, chamadasSair = 0, consultasTelegram = 0;
  page.on('download', () => downloads++);
  await page.route('**/api/**', async (rota) => {
    const req = rota.request();
    const caminho = new URL(req.url()).pathname;
    switch (caminho) {
      case '/api/auth/estado': return resposta(rota, { exige_login: true, precisa_criar_conta: false });
      case '/api/auth/refresh':
        return autenticado
          ? resposta(rota, { access: 'cabecalho.eyJ0ZW4iOiJ0LWdhbGVyaWEifQ.assinatura', expira_em: new Date(Date.now() + 600_000).toISOString() })
          : resposta(rota, { erro: 'Sessão encerrada.' }, 401);
      case '/api/base':
      case '/api/contas':
        if (retencao) return resposta(rota, { erro: 'Sua assinatura foi cancelada.', assinatura: 'cancelada' }, 402);
        return rota.continue();
      case '/api/auth/logout':
        chamadasSair++;
        if (falharSaida) return resposta(rota, { erro: 'Tente sair de novo.' }, 503);
        autenticado = false;
        return resposta(rota, {});
      case '/api/assistente':
        consultasTelegram++;
        if (estadoTelegram === 'erro') return resposta(rota, { erro: 'indisponível' }, 503);
        if (estadoTelegram === 'incompleto') return resposta(rota, {});
        return resposta(rota, { ativo: true, configurado: true, laco: { rodando: false, motivo: null }, lancadas: 2, ia: { pronta: false, ligada: false } });
      case '/api/cobranca/portal':
        if (req.method() !== 'POST') throw new Error('Método incorreto para abrir o portal');
        return falharPortal ? resposta(rota, { erro: 'O portal está indisponível.' }, 502)
          : resposta(rota, { url: 'https://portal-teste.example/minha-assinatura' });
      case '/api/exportar':
        if (req.method() !== 'POST') throw new Error('Método incorreto para exportar');
        postExportar++;
        return falharExportacao ? resposta(rota, { erro: 'A exportação falhou.' }, 503)
          : resposta(rota, exportacao);
      case '/api/retencao/exportar':
        if (req.method() !== 'GET') throw new Error('Método incorreto na retenção');
        getRetencao++;
        return resposta(rota, exportacao);
      case '/api/assinante':
        if (req.method() !== 'DELETE') throw new Error('Método incorreto para excluir');
        frases.push(req.postDataJSON());
        if (falharExclusao) await new Promise((r) => { liberarExclusao = r; });
        return falharExclusao ? resposta(rota, { erro: 'A assinatura continua ativa. Tente de novo.' }, 502)
          : resposta(rota, { excluido: true, dados_apagados: true, registro_apagado: true, reversivel: false, tenant: 't-galeria' });
      default:
        if (req.method() !== 'GET') return resposta(rota, { erro: 'Mutação não simulada.' }, 405);
        return rota.continue();
    }
  });
  await page.route('https://portal-teste.example/**', (rota) => rota.fulfill({ body: 'Portal sintético' }));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(base + '/#/mais');
  await h1('Perfil').waitFor();
  const entradas = ['Contas e cartões', 'Categorias', 'Conectar o WhatsApp', 'Minha assinatura do yFinnance', 'Meus dados', 'Aparência', 'Sair'];
  conferir('Mais tem sete entradas na ordem do desenho', JSON.stringify(await page.locator('.mais-entrada strong').allTextContents()) === JSON.stringify(entradas));

  for (const largura of [375, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    for (const tema of ['claro', 'escuro']) {
      await page.evaluate((t) => { localStorage.setItem('financas.tema', t); }, tema);
      await page.reload();
      await h1('Perfil').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const medidas = await page.evaluate(() => {
        const link = document.querySelector('.mais-entrada');
        return {
          janela: innerWidth, pagina: document.documentElement.scrollWidth, altura: link.offsetHeight,
          colunas: getComputedStyle(document.querySelector('.mais-grade')).gridTemplateColumns.split(' ').length,
          movimento: [...document.querySelectorAll('.mais-tela, .mais-tela *')].every((n) => {
            const c = getComputedStyle(n);
            return c.animationName === 'none' && c.transitionDuration === '0s';
          }),
          tema: document.documentElement.dataset.tema, cor: getComputedStyle(document.body).color,
        };
      });
      const nome = largura + '-' + tema;
      conferir('Grade, toque, tema, largura e movimento em ' + nome, medidas.pagina === medidas.janela
        && medidas.altura >= 44 && medidas.colunas === (largura === 375 ? 1 : 2)
        && medidas.movimento && medidas.tema === tema
        && medidas.cor === (tema === 'claro' ? 'rgb(15, 20, 36)' : 'rgb(238, 240, 247)'), medidas);
      if (pastaCapturas) await page.screenshot({ path: pastaCapturas + '/mais-' + nome + '.png', fullPage: true });

      await page.keyboard.press('Tab');
      const foco = await entrada('Contas e cartões').evaluate((a) => ({ ativo: document.activeElement === a, contorno: getComputedStyle(a).outlineWidth }));
      conferir('Tab alcança a primeira entrada com foco visível em ' + nome, foco.ativo && foco.contorno === '2px', foco);
      await page.keyboard.press('Enter');
      await h1('Contas e cartões').waitFor();
      conferir('Contas herda o foco e mantém Mais selecionado em ' + nome, await h1('Contas e cartões').evaluate((a) =>
        a === document.activeElement && Boolean(document.querySelector('[data-area="mais"][aria-current="page"]')) && document.documentElement.scrollWidth === innerWidth));
      await page.getByRole('link', { name: 'Voltar para o Perfil' }).click();
      await h1('Perfil').waitFor();
      conferir('Voltar recupera foco da entrada em ' + nome, await entrada('Contas e cartões').evaluate((a) => a === document.activeElement));

      await entrada('Meus dados').click();
      await h1('Meus dados').waitFor();
      if (pastaCapturas) await page.screenshot({ path: pastaCapturas + '/meus-dados-' + nome + '.png', fullPage: true });
      await botao('Excluir minha conta').focus();
      await page.keyboard.press('Enter');
      const dialogo = page.getByRole('dialog', { name: 'Excluir sua conta' });
      const confirmacao = dialogo.getByRole('textbox', { name: /Digite/ });
      await confirmacao.waitFor();
      conferir('Exclusão informa cancelamento e recebe foco em ' + nome,
        await dialogo.getByText(/cancela sua assinatura/).isVisible() && await confirmacao.evaluate((e) => e === document.activeElement));
      if (pastaCapturas && tema === 'claro') await page.screenshot({ path: pastaCapturas + '/confirmar-exclusao-' + largura + '.png' });
      await page.keyboard.press('Escape');
      conferir('Esc cancela sem DELETE e devolve foco em ' + nome,
        frases.length === 0 && await dialogo.count() === 0 && await botao('Excluir minha conta').evaluate((e) => e === document.activeElement));
      await ir('mais', 'Perfil');
    }
  }

  await entrada('Categorias').click();
  await h1('Categorias').waitFor();
  conferir('Categorias continua acessível e sem overflow', await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await ir('ajustes', 'Ajustes');
  conferir('Favorito de Ajustes continua acessível', await h1('Ajustes').isVisible());

  await page.evaluate(() => { location.hash = '#/resumo'; });
  await page.waitForFunction(() => document.title === 'Início · yFinnance' && !document.querySelector('#conteudo[aria-busy]'));
  await page.locator('.convite-whatsapp__estado').filter({ hasText: /2 lançamentos/ }).waitFor();
  conferir('Resumo e lateral mostram o estado do assistente', await page.locator('.resumo__convite').getByText(/2 lançamentos/).isVisible());
  estadoTelegram = 'erro';
  await ir('whatsapp', 'Conectar o WhatsApp');
  await page.getByText(/Não foi possível consultar o assistente/).waitFor();
  conferir('WhatsApp mantém o convite quando a leitura falha', await page.getByText('Em breve: anote seus gastos pelo WhatsApp', { exact: true }).isVisible());
  estadoTelegram = 'incompleto';
  await botao('Tentar de novo').click();
  await page.getByText(/Não foi possível consultar o assistente/).waitFor();
  conferir('Resposta incompleta mantém tentar de novo', await botao('Tentar de novo').isVisible());
  const antes = consultasTelegram;
  estadoTelegram = 'ligado';
  await botao('Tentar de novo').click();
  await page.locator('.mais-cartao').getByText(/2 lançamentos/).waitFor();
  conferir('Tentar de novo atualiza status e some quando recupera', consultasTelegram === antes + 1 && !(await botao('Tentar de novo').isVisible()));
  if (pastaCapturas) await page.screenshot({ path: pastaCapturas + '/whatsapp-1280.png' });

  await ir('aparencia', 'Aparência');
  const temaSistema = page.getByRole('radio', { name: /Seguir o sistema/ });
  await temaSistema.check();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await h1('Aparência').waitFor();
  conferir('Seguir o sistema persiste e usa o escuro do dispositivo', await temaSistema.isChecked()
    && await page.evaluate(() => document.documentElement.dataset.tema === 'sistema' && getComputedStyle(document.body).color === 'rgb(238, 240, 247)'));
  await page.emulateMedia({ colorScheme: 'light' });
  conferir('Seguir o sistema responde à troca para claro', await page.evaluate(() => getComputedStyle(document.body).color === 'rgb(15, 20, 36)'));
  if (pastaCapturas) await page.screenshot({ path: pastaCapturas + '/aparencia-1280.png' });

  await ir('minha-assinatura', 'Minha assinatura do yFinnance');
  await botao('Abrir portal de cobrança').click();
  await page.getByRole('alert').getByText(/portal está indisponível/).waitFor();
  conferir('Falha no portal é anunciada sem redirecionar', page.url().includes('#/minha-assinatura'));
  falharPortal = false;
  await botao('Abrir portal de cobrança').click();
  await page.waitForURL('https://portal-teste.example/**');
  conferir('Portal recebido da API abre na mesma aba', page.url().endsWith('/minha-assinatura'));
  await page.goto(base + '/#/meus-dados');
  await h1('Meus dados').waitFor();
  await botao('Baixar meus dados').click();
  await page.getByRole('alert').getByText(/A exportação falhou/).waitFor();
  conferir('Falha de exportação não baixa arquivo', downloads === 0);
  falharExportacao = false;
  async function baixar() {
    const evento = page.waitForEvent('download');
    await botao('Baixar meus dados').click();
    const arquivo = await evento;
    let json = '';
    for await (const dados of await arquivo.createReadStream()) json += dados.toString('utf8');
    return arquivo.suggestedFilename().endsWith('.json') && JSON.stringify(JSON.parse(json)) === JSON.stringify(exportacao);
  }
  conferir('Exportação baixa exatamente o JSON da API', await baixar() && postExportar === 2);

  await botao('Excluir minha conta').click();
  const dialogo = page.getByRole('dialog', { name: 'Excluir sua conta' });
  const confirmacao = dialogo.getByRole('textbox', { name: /Digite/ });
  const excluir = dialogo.getByRole('button', { name: 'Excluir definitivamente' });
  await confirmacao.fill('apagar minha conta');
  await confirmacao.press('Enter');
  conferir('Frase incorreta não habilita exclusão', await excluir.isDisabled() && frases.length === 0);
  await confirmacao.fill('APAGAR MINHA CONTA');
  await excluir.evaluate((b) => { b.click(); b.click(); });
  await dialogo.getByRole('status').filter({ hasText: /Excluindo sua conta/ }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.modal').click({ position: { x: 2, y: 2 } });
  conferir('Envio em andamento é visível e não pode parecer cancelado', await dialogo.isVisible()
    && await dialogo.getByRole('button', { name: 'Cancelar' }).isDisabled()
    && await dialogo.getByRole('button', { name: 'Fechar', exact: true }).isDisabled());
  liberarExclusao();
  await dialogo.getByRole('alert').getByText(/assinatura continua ativa/).waitFor();
  conferir('Falha 5xx orienta conferir o acesso e exige nova frase',
    await confirmacao.inputValue() === '' && await excluir.isDisabled()
    && await dialogo.getByText(/Recarregue a página para conferir/).isVisible());
  conferir('Uma exclusão em andamento envia uma chamada com as duas provas',
    frases.length === 1 && frases[0].tenant === 't-galeria' && frases[0].confirmacao === 'APAGAR MINHA CONTA');
  await page.keyboard.press('Escape');

  await ir('sair', 'Sair');
  await botao('Sair da minha conta').click();
  await page.getByRole('alert').getByText('Tente sair de novo.').waitFor();
  conferir('Falha no logout continua na sessão', chamadasSair === 1 && await h1('Sair').isVisible());
  falharSaida = false;
  await botao('Sair da minha conta').click();
  await h1('Entre na sua conta').waitFor();
  conferir('Sair encerra a sessão e abre login', chamadasSair === 2 && !(await page.locator('#menu').isVisible()));
  await page.evaluate(() => { location.hash = '#/contas'; });
  conferir('Hash após logout não reabre área autenticada', await h1('Entre na sua conta').isVisible());

  autenticado = true;
  retencao = true;
  await page.goto(base + '/?cenario=retencao#/mais');
  await h1('Perfil').waitFor();
  conferir('Assinatura cancelada oferece portal, dados e saída', await entrada('Minha assinatura do yFinnance').isVisible()
    && await entrada('Meus dados').isVisible() && await entrada('Sair').isVisible() && await entrada('Contas e cartões').count() === 0);
  await entrada('Meus dados').click();
  await h1('Meus dados').waitFor();
  conferir('Cancelado usa GET de retenção sem oferecer exclusão automática', await baixar()
    && getRetencao === 1 && postExportar === 2 && await botao('Excluir minha conta').count() === 0);

  retencao = false;
  falharExclusao = false;
  await page.reload();
  await h1('Meus dados').waitFor();
  await botao('Excluir minha conta').click();
  await confirmacao.fill('APAGAR MINHA CONTA');
  await confirmacao.press('Enter');
  await h1('Conta excluída').waitFor();
  await page.evaluate(() => { location.hash = '#/contas'; });
  conferir('Exclusão confirmada encerra o acesso e não reabre dados pelo hash', frases.length === 2
    && await h1('Conta excluída').isVisible() && !(await page.locator('#menu').isVisible()));
  conferir('Sem exceção de JavaScript', erros.length === 0, erros);
  return resultados;
}
