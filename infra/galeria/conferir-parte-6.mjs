async (page, pastaCapturas, base = 'http://t-galeria.yf.localhost:8750') => {
  const resultados = [];
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  const conferir = (teste, passou, detalhe) => {
    resultados.push({ teste, passou: Boolean(passou), ...(detalhe ? { detalhe } : {}) });
    if (!passou) throw new Error(JSON.stringify(resultados.at(-1)));
  };
  const hoje = '2026-12-02';
  const tela = page.locator('.primeiro-acesso');
  const folha = page.getByRole('dialog');
  const passo = (n) => tela.getByText('Passo ' + n + ' de 3', { exact: true }).waitFor();
  const botao = (name, area = page) => area.getByRole('button', { name, exact: true });
  const h1 = (name) => page.getByRole('heading', { name, exact: true, level: 1 });
  const conta = (dados = {}) => ({
    conta_id: 51, nome: 'Conta do dia a dia', arquivada: 0, tipo: 'conta_corrente', moeda: 'BRL',
    saldo_inicial_centavos: 20000, saldo_centavos: 20000, qtd_transacoes: 0, ...dados,
  });
  const estado = () => ({ contas: [], linhas: [], compras: [], criacoes: [], assistente: 0 });
  const assinantes = new Map();
  let tenant, dados, sessao, registro, falhaConta, falhaGasto, liberarGasto;
  let sinalDeEnvio;
  function comecar(id, { entrar = true, cadastrar = false } = {}) {
    tenant = 't-' + id;
    if (!assinantes.has(tenant)) assinantes.set(tenant, estado());
    dados = assinantes.get(tenant);
    sessao = entrar;
    registro = cadastrar;
    falhaConta = falhaGasto = null;
    liberarGasto = null;
    sinalDeEnvio = null;
  }
  const acesso = () => ({
    access: 'cabecalho.' + Buffer.from(JSON.stringify({ ten: tenant })).toString('base64url') + '.assinatura',
    expira_em: '2099-12-02T00:00:00Z',
  });
  await page.clock.setFixedTime(new Date(hoje + 'T15:00:00Z'));
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const responder = (json, status = 200) => route.fulfill({ json, status });
    switch (url.pathname) {
      case '/api/auth/estado': return responder({ exige_login: !registro, precisa_criar_conta: registro });
      case '/api/auth/refresh': return sessao ? responder(acesso()) : responder({}, 401);
      case '/api/auth/registrar':
      case '/api/auth/login':
        registro = false;
        sessao = true;
        return responder(acesso());
      case '/api/estado': return responder({
        configuracoes: { regime_padrao: 'competencia' }, banco: { linhas: { contas: dados.contas.length, transacoes: dados.linhas.length } },
      });
      case '/api/contas':
        if (req.method() === 'POST') {
          const corpo = req.postDataJSON();
          dados.criacoes.push(corpo);
          if (falhaConta === 'validacao') return responder({ erro: 'Escolha outro nome.', campo: 'nome' }, 422);
          const criada = conta({ ...corpo, saldo_centavos: corpo.saldo_inicial_centavos });
          dados.contas.push(criada);
          if (falhaConta === 'incerta') return responder({ erro: 'Resposta incerta.' }, 503);
          return responder(criada, 201);
        }
        return responder({
          contas: dados.contas,
          consolidado: { BRL: { total_centavos: dados.contas.reduce((n, c) => n + c.saldo_centavos, 0) } },
        });
      case '/api/transacoes':
        if (req.method() === 'POST') {
          const corpo = req.postDataJSON();
          dados.compras.push(corpo);
          if (falhaGasto) {
            await falhaGasto;
            return responder({ erro: 'Resposta incerta.' }, 503);
          }
          const transacao = { ...corpo, transacao_id: 61, origem: 'manual' };
          dados.linhas.push(transacao);
          return responder(transacao, 201);
        }
        return responder(url.searchParams.get('busca') ? { linhas: [], total: 0 }
          : { linhas: dados.linhas, total: dados.linhas.length });
      case '/api/transacoes/totais': return responder({});
      case '/api/relatorios/receita_para_categoria':
      case '/api/relatorios/por_categoria':
        return responder({ itens: [], total_gasto_centavos: dados.linhas[0] ? -dados.linhas[0].valor_centavos : 0, total_receita_centavos: 0 });
      case '/api/relatorios/serie_temporal': return responder({ pontos: [] });
      case '/api/orcamentos': return responder({ situacao: { itens: [] } });
      case '/api/assinaturas': return responder({ assinaturas: [] });
      case '/api/entrada': return responder({ mensagens: [] });
      case '/api/entrada/resumo': return responder({ pendentes: 0 });
      case '/api/assistente': dados.assistente++; return responder({ ativo: false });
      default: return route.continue();
    }
  });
  let abertura = 0;
  const ir = (rota = 'mais') => page.goto(base + '/?parte6=' + (++abertura) + '#/' + rota);
  const navegar = (rota) => page.evaluate((r) => { location.hash = '#/' + r; }, rota);
  const capture = async (nome) => {
    if (!pastaCapturas) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: pastaCapturas + '/' + nome + '.png', fullPage: true });
  };
  const focado = (alvo) => alvo.evaluate((e) => document.activeElement === e);
  const medir = (alvo) => alvo.evaluate((e) => ({
    tema: document.documentElement.dataset.tema,
    cor: getComputedStyle(document.body).color,
    janela: innerWidth,
    largura: document.documentElement.scrollWidth,
    contorno: getComputedStyle(e).outlineWidth,
    alturas: [...(e.closest('dialog') ?? e.closest('.primeiro-acesso')).querySelectorAll('button, input')]
      .filter((n) => n.getClientRects().length && !n.closest('details:not([open])')).map((n) => n.getBoundingClientRect().height),
    movimento: [...(e.closest('dialog') ?? e.closest('.primeiro-acesso')).querySelectorAll('*')].every((n) => {
      const estilo = getComputedStyle(n);
      return estilo.animationName === 'none' && estilo.transitionDuration === '0s';
    }),
    casca: document.querySelectorAll('.lateral:not([hidden]), .barra-inferior:not([hidden])').length > 0
      && ['.lateral', '.barra-inferior', '.pular'].every((s) => getComputedStyle(document.querySelector(s)).display === 'none'),
  }));
  const verificarTela = async (alvo, largura, tema, n) => {
    const m = await medir(alvo);
    conferir('Passo ' + n + ' tem tema, largura, toque, foco e movimento em ' + largura + ' ' + tema,
      m.janela === largura && m.largura === largura && m.tema === tema && m.movimento && m.casca
        && m.cor === (tema === 'claro' ? 'rgb(20, 33, 61)' : 'rgb(255, 253, 247)')
        && m.alturas.every((h) => h >= 44) && m.contorno === '3px' && await focado(alvo), m);
  };

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const largura of [375, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    for (const tema of ['claro', 'escuro']) {
      const sufixo = largura + '-' + tema;
      const casoComFalhas = sufixo === '375-claro';
      comecar(sufixo, { entrar: !casoComFalhas, cadastrar: casoComFalhas });
      await ir();
      await page.evaluate((t) => localStorage.setItem('financas.tema', t), tema);
      await page.reload();
      if (casoComFalhas) {
        await h1('Crie a sua conta').waitFor();
        await page.getByLabel('E-mail').fill('teste@example.invalid');
        await page.getByLabel('Nome', { exact: true }).fill('Marina');
        await page.getByLabel(/^Senha/).fill('senha-de-teste');
        await botao('Criar conta e entrar').click();
      }
      await passo(1);
      const nome = tela.getByLabel('Nome da conta');
      const saldo = tela.getByLabel('Saldo atual em reais');
      conferir('Foco inicial anuncia a primeira etapa em ' + sufixo, await focado(h1('Onde está o seu dinheiro?')));
      await page.keyboard.press('Tab');
      await verificarTela(nome, largura, tema, 1);
      await capture('01-conta-' + sufixo);
      await nome.fill(' Conta do dia a dia ');
      await page.keyboard.press('Tab');
      conferir('Teclado chega ao saldo em ' + sufixo, await focado(saldo));
      if (casoComFalhas) {
        await saldo.fill('1,500');
        await page.keyboard.press('Enter');
        conferir('Saldo inválido mantém foco e bloqueia envio', await saldo.getAttribute('aria-invalid') === 'true' && dados.criacoes.length === 0);
        await saldo.fill('-125,50');
        falhaConta = 'validacao';
        await page.keyboard.press('Enter');
        await tela.getByText('Escolha outro nome.').waitFor();
        conferir('Erro do servidor preserva o formulário', await focado(nome) && await saldo.inputValue() === '-125,50');
        falhaConta = 'incerta';
      } else await saldo.fill('-125,50');
      await page.keyboard.press('Enter');
      await folha.waitFor();
      const criacao = dados.criacoes.at(-1);
      conferir('Conta usa POST existente em ' + sufixo, criacao.nome === 'Conta do dia a dia' && criacao.tipo === 'conta_corrente'
        && criacao.saldo_inicial_centavos === -12550 && criacao.data_saldo_inicial === hoje && dados.contas.length === 1, criacao);
      conferir('Folha do + abre com o valor focado em ' + sufixo,
        await folha.getAttribute('class').then((c) => c.includes('folha-lancamento')) && await focado(folha.getByLabel('Quanto foi?')));
      await verificarTela(folha.getByLabel('Quanto foi?'), largura, tema, 2);
      await capture('02-gasto-' + sufixo);
      if (casoComFalhas) {
        await page.reload();
        await folha.waitFor();
        conferir('Recarga retoma a folha com a conta única', dados.contas.length === 1 && dados.criacoes.length === 2);
      }
      await folha.getByLabel('Quanto foi?').fill('12,34');
      await page.keyboard.press('Tab');
      const descricao = folha.getByLabel('Descrição');
      conferir('Teclado segue para a descrição em ' + sufixo, await focado(descricao));
      await descricao.fill('Café do dia');
      if (casoComFalhas) {
        const enviou = new Promise((resolve) => { sinalDeEnvio = resolve; });
        falhaGasto = new Promise((resolve) => { liberarGasto = resolve; });
        const encaminhar = async (route) => {
          if (route.request().method() === 'POST') sinalDeEnvio();
          return route.fallback();
        };
        await page.route('**/api/transacoes', encaminhar);
        await page.keyboard.press('Enter');
        await enviou;
        await page.keyboard.press('Escape');
        conferir('Envio pendente mantém a folha e bloqueia Pular', await folha.isVisible() && await botao('Pular', folha).isDisabled());
        liberarGasto();
        await botao('Tentar de novo', folha).waitFor();
        falhaGasto = null;
        await page.unroute('**/api/transacoes', encaminhar);
        await page.waitForFunction(() => document.activeElement?.textContent === 'Tentar de novo', null, { timeout: 2500 });
        conferir('Reenvio da folha recebe o foco para continuar pelo teclado', await focado(botao('Tentar de novo', folha)));
        await page.keyboard.press('Enter');
      } else await page.keyboard.press('Enter');
      await passo(3);
      const compra = dados.compras.at(-1);
      conferir('Gasto usa conta, valor, data e chave corretos em ' + sufixo, compra.conta_id === 51 && compra.valor_centavos === -1234
        && compra.data === hoje && compra.descricao === 'Café do dia' && /^[-0-9a-f]{36}$/.test(compra.chave_idempotencia), compra);
      if (casoComFalhas) conferir('Reenvio preserva toda a solicitação e grava um gasto', dados.compras.length === 2
        && JSON.stringify(dados.compras[0]) === JSON.stringify(dados.compras[1]) && dados.linhas.length === 1);
      conferir('Convite futuro recebe o foco em ' + sufixo, await focado(h1('Seus gastos pelo WhatsApp'))
        && await tela.getByText('Em breve: anote seus gastos pelo WhatsApp', { exact: true }).isVisible());
      await page.keyboard.press('Tab');
      await verificarTela(botao('Ir para o Resumo', tela), largura, tema, 3);
      await capture('03-whatsapp-' + sufixo);
      await page.keyboard.press('Enter');
      const recente = page.locator('.resumo__ultimos').getByText('Café do dia', { exact: true });
      await recente.waitFor();
      conferir('Resumo mostra o gasto e recebe foco em ' + sufixo, await focado(h1('Oi!')) && new URL(page.url()).hash === '#/resumo');
      await capture('04-resumo-' + sufixo);
      await page.reload();
      await recente.waitFor();
      conferir('Fluxo concluído não reaparece em ' + sufixo, await tela.count() === 0);
    }
  }

  comecar('pular');
  await ir('relatorios');
  await passo(1);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  conferir('Pular a conta é acessível por teclado', await focado(botao('Pular', tela)));
  await page.keyboard.press('Enter');
  await passo(2);
  conferir('Sem conta, o gasto oferece voltar e permite pular', await folha.count() === 0 && await botao('Criar conta', tela).isVisible());
  await capture('05-gasto-sem-conta-1280-escuro');
  await botao('Criar conta', tela).click();
  await passo(1);
  await botao('Pular', tela).click();
  await passo(2);
  await botao('Pular', tela).click();
  await passo(3);
  await page.reload();
  await passo(3);
  await botao('Pular', tela).click();
  await h1('Oi!').waitFor();
  conferir('Pular as três etapas termina no Resumo sem mutações', new URL(page.url()).hash === '#/resumo'
    && dados.criacoes.length === 0 && dados.compras.length === 0);
  await page.reload();
  await h1('Oi!').waitFor();
  conferir('Pular também conclui para este navegador', await tela.count() === 0);

  comecar('pular-gasto');
  await ir();
  await passo(1);
  await tela.getByLabel('Nome da conta').fill('Conta teste');
  await botao('Criar conta', tela).click();
  await folha.waitFor();
  await botao('Pular', folha).click();
  await passo(3);
  conferir('A folha do + oferece Pular sem registrar gasto', dados.criacoes.length === 1 && dados.compras.length === 0);
  await botao('Pular', tela).click();
  await h1('Oi!').waitFor();

  comecar('existente', { entrar: false });
  dados.contas.push(conta({ arquivada: 1 }));
  await ir('planos');
  await h1('Entre na sua conta').waitFor();
  await page.getByLabel('E-mail').fill('teste@example.invalid');
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste');
  await botao('Entrar').click();
  await h1('Planos').waitFor();
  conferir('Login com conta arquivada preserva a rota', await tela.count() === 0 && new URL(page.url()).hash === '#/planos');

  const vazio = page.locator('.estado-vazio');
  comecar('pular');
  await ir('resumo');
  await h1('Oi!').waitFor();
  await capture('06-resumo-sem-conta-1280-escuro');
  await vazio.getByRole('link', { name: 'Criar sua primeira conta' }).click();
  await h1('Contas e cartões').waitFor();
  await botao('Criar primeira conta').click();
  await page.getByRole('dialog', { name: 'Nova conta' }).waitFor();
  await page.keyboard.press('Escape');
  conferir('Resumo vazio leva a Contas, que oferece o cadastro existente', new URL(page.url()).hash === '#/contas'
    && await botao('Criar primeira conta').isVisible());
  await navegar('lancamentos');
  await h1('Lançamentos').waitFor();
  await botao('Criar uma conta', vazio).click();
  await page.getByRole('dialog', { name: 'Nova conta' }).waitFor();
  await page.keyboard.press('Escape');
  conferir('Lançamentos com zero contas abre o cadastro existente', await botao('Criar uma conta', vazio).isVisible());
  await navegar('contas');
  await h1('Contas e cartões').waitFor();
  await botao('Criar primeira conta').click();
  await page.getByRole('dialog', { name: 'Nova conta' }).waitFor();
  await page.keyboard.press('Escape');
  conferir('Contas e cartões oferece cadastro na lista vazia', await botao('Criar primeira conta').isVisible());

  comecar('pular-gasto');
  await ir('resumo');
  await h1('Oi!').waitFor();
  await botao('Lançar um gasto', page.locator('.resumo__ultimos')).click();
  await page.getByRole('dialog', { name: 'Novo lançamento' }).waitFor();
  await page.keyboard.press('Escape');
  conferir('Resumo vazio com conta abre a folha do +', await botao('Lançar um gasto', page.locator('.resumo__ultimos')).isVisible());
  await navegar('lancamentos');
  await h1('Lançamentos').waitFor();
  const busca = page.getByRole('searchbox');
  await busca.fill('sem resultado');
  await botao('Limpar busca e filtros', vazio).click();
  await botao('Lançar um gasto', vazio).waitFor();
  conferir('Lista filtrada vazia limpa a busca e volta à primeira ação',
    await busca.inputValue() === '' && await botao('Lançar um gasto', vazio).isVisible());
  await navegar('planos');
  await h1('Planos').waitFor();
  const orcamento = page.getByRole('region', { name: 'Orçamento do mês' });
  const fixas = page.getByRole('region', { name: 'Contas fixas e assinaturas' });
  const parcelas = page.getByRole('region', { name: 'Parcelas a vencer' });
  await orcamento.getByText('Nenhum orçamento neste mês', { exact: true }).waitFor();
  await fixas.getByText('Nenhuma conta fixa ou assinatura', { exact: true }).waitFor();
  await parcelas.getByText('Nenhuma parcela a vencer', { exact: true }).waitFor();
  await capture('07-planos-vazio-1280-escuro');
  for (const [regiao, acao, dialogo] of [
    [orcamento, 'Definir orçamento', 'Definir orçamento'],
    [fixas, 'Cadastrar conta fixa ou assinatura', 'Nova assinatura'],
    [parcelas, 'Registrar compra parcelada', 'Novo lançamento'],
  ]) {
    await botao(acao, regiao).click();
    await page.getByRole('dialog', { name: dialogo, exact: true }).waitFor();
    conferir('Planos abre ' + acao, acao !== 'Registrar compra parcelada' || await folha.locator('details').getAttribute('open') !== null);
    await page.keyboard.press('Escape');
  }
  await navegar('transacoes/conferir');
  await vazio.getByRole('link', { name: 'Ver convite do WhatsApp' }).click();
  await h1('Conectar o WhatsApp').waitFor();
  conferir('Conferir vazio leva ao convite em Mais', new URL(page.url()).hash === '#/whatsapp');
  conferir('Nenhum erro de JavaScript', erros.length === 0, erros);
  return resultados;
};
