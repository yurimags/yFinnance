# Desenvolvimento pelo celular

1. Abra o [Codex Cloud](https://chatgpt.com/codex/cloud) na mesma conta. Na localização da nova tarefa, selecione **Nuvem** e **yFinnance**. Confira o repositório [yurimags/yFinnance](https://github.com/yurimags/yFinnance).
2. Descreva a mudança e como verificar o resultado. Para continuar, responda na mesma tarefa. Em outro chat, indique a branch ou o link do último commit.
3. Confira o link do commit no GitHub ao fim de cada pedido com mudanças. Uma mensagem ou um arquivo salvo na máquina da nuvem, por si só, não atualiza o GitHub.

## Primeira mensagem de teste

> Leia AGENTS.md e este guia. Rode os testes rápidos e crie na branch codex/validacao-celular um registro em Markdown com a revisão testada e o resultado. Envie apenas esse registro ao GitHub, confira o hash remoto e devolva o link. Sem gastos, dados reais ou deploy.

## Verificação na nuvem

Use Node.js 22 e rode na raiz do projeto. Para conferir o destino sem exibir credenciais, verifique o proprietário e o nome do repositório na interface.

```sh
git status --short --branch
git ls-remote origin refs/heads/main
node --version
node --test tests/identidade.test.mjs tests/monitoramento-publico.test.mjs tests/renovacao-sessao.test.mjs
```

Execute também os testes específicos da mudança. Após o envio, compare `git rev-parse HEAD` com o primeiro campo de `git ls-remote origin refs/heads/NOME-DA-BRANCH`, substituindo o nome pela branch da tarefa. Se faltar permissão de escrita, preserve o commit e informe o bloqueio sem colar tokens no chat.

O repositório é público. Use apenas dados sintéticos. A revisão e a integração na main seguem o processo de [AGENTS.md](../AGENTS.md). A publicação do aplicativo exige aceite em HML e promoção do mesmo artefato em PRD.

O computador pessoal pode ficar desligado durante tarefas na nuvem. Agendamentos do Windows, como cópias de segurança locais, dependem da máquina ligada. Use apenas a cota incluída no plano, sem comprar créditos.

## Publicação depois da integração

- Use uma branch de tarefa e integre a mudança em [homologacao](https://github.com/yurimags/yFinnance/tree/homologacao) para publicar somente em [HML](https://yfinnance-hml.ytech.app.br). Para lançar, integre a revisão aprovada na [main](https://github.com/yurimags/yFinnance/tree/main).
- A main também passa por HML. O GitHub Actions monta o pacote uma vez por execução, registra o aceite em HML e promove o mesmo ZIP para [produção](https://yfinnance.ytech.app.br). Os instaladores e a marcação do HTML são próprios de cada ambiente. A main pode substituir uma versão em teste em HML.
- Acompanhe [Candidato yFinnance](https://github.com/yurimags/yFinnance/actions/workflows/candidato.yml) e [Entrega Netlify](https://github.com/yurimags/yFinnance/actions/workflows/entrega.yml). O segundo fluxo usa as ferramentas da main mesmo quando a origem é homologacao. Confira a origem, a revisão, o resumo e o recibo de aceite antes de anunciar publicação.
- Mudanças só em documentação, testes ou branches de tarefa não publicam o site. Alterações de esquema, empacotamento, cabeçalhos, infraestrutura e instaladores exigem revisar as travas em `infra/entrega/` e nos workflows. Atualize o aceite com os testes do fluxo alterado.
- Se os testes falharem, corrija a causa antes de reenviar. Se a validação após ativação falhar, o publicador tenta restaurar o deploy anterior do mesmo site. Confira na Netlify o ID ativo e compare com o recibo. Em caso de falha de comunicação, não presuma que a reversão terminou.
- O ambiente GitHub `yf-entrega` é restrito à main. Mantenha a credencial Netlify e as duas chaves de verificação apenas nos cofres apropriados. Se a autorização expirar ou a cota livre ficar insuficiente, a publicação pode parar. Não habilite cobrança nem recarga.

