# Recuperação do laboratório na retomada Netlify

Somente o alvo sintético autorizado foi recriado. Nenhum banco remoto, outro container, suíte ou servidor web foi iniciado por esta frente. O daemon Docker não listava containers antes da criação. A imagem PostgreSQL 17.6 já estava disponível e foi usada com `--pull never`.

O resguardo mais recente foi restaurado com `pg_restore --exit-on-error`; os papéis foram importados de `papeis.sql` após validar ausência de cláusulas PASSWORD. CA e chave existentes foram instaladas no container como `qa.crt`/`qa.key`, com chave de modo 0600 e proprietário postgres. O helper ignorado existente configurou LOGIN do runtime sem imprimir credenciais. Conexões postgres e yf_runtime usando o helper TLS comum confirmaram TLS ativo e CA verificada (`rejectUnauthorized:true`). Nenhuma chave, senha ou conteúdo financeiro foi incluído nesta evidência.

## Metadados verificados

```json
{
  "verificadoEm": "2026-12-07T17:44:57.919Z",
  "alvo": "127.0.0.1:55437/yf_lancamento_sintetico",
  "container": {
    "nome": "yf-lancamento-20261207",
    "label": "lancamento-20261207",
    "imagem": "postgres:17.6",
    "publicacao": [
      {
        "HostIp": "127.0.0.1",
        "HostPort": "55437"
      }
    ]
  },
  "identidade": {
    "banco": "yf_lancamento_sintetico",
    "papel": "postgres",
    "versao": "17.6 (Debian 17.6-2.pgdg13+1)",
    "tls": true
  },
  "papeis": [
    {
      "rolname": "yf_provisionador",
      "rolsuper": false,
      "rolbypassrls": false,
      "rolcanlogin": false
    },
    {
      "rolname": "yf_runtime",
      "rolsuper": false,
      "rolbypassrls": false,
      "rolcanlogin": true
    }
  ],
  "historicos": {
    "registro": {
      "quantidade": 9,
      "ultima": "009-solicitacoes-direitos.sql",
      "checksumsConferidos": true
    },
    "tenant_teste-qa-alfa": {
      "quantidade": 9,
      "ultima": "009-idempotencia-parcelamentos.sql",
      "checksumsConferidos": true
    },
    "tenant_teste-qa-beta": {
      "quantidade": 9,
      "ultima": "009-idempotencia-parcelamentos.sql",
      "checksumsConferidos": true
    }
  },
  "resguardo": {
    "diretorio": ".vercel/resguardo-nativo-1796661314713",
    "bytes": 2645944,
    "sha256": "ea6a94526cf9b5b83f5736516bd50e60d211b06764db90ea4717ff29cb6568c7",
    "globaisSemSenhas": true
  },
  "testesExecutados": false,
  "servidorIniciado": false
}
```

A comunicação “PG PRONTO” foi enviada à coordenação antes de qualquer nova suíte ou servidor. O laboratório permanece em execução para a validação do coordenador; o dump e os papéis locais foram preservados. A prova anterior de restauração sintética em container isolado, incluindo saldos/faturas e papéis sem bypass RLS, está em [restauracao-nativa.json](restauracao-nativa.json); seu hash coincide com o dump aqui restaurado. Isso não é prova de restauração de produção nem de backup privado recorrente.

## Revisão somente leitura da operação privada sem custo

Inventário local desta retomada: 296 tarefas Windows consultadas; nenhuma continha assinatura do aplicativo no nome, caminho ou comando (`yFinnance`, `financas`, `backup-agora.mjs`, `varrer-retencao.mjs`, `expurgar-anexos.mjs`). As tarefas de nome Backup encontradas pertencem ao Windows. Nenhuma tarefa foi criada ou modificada. Essa busca não inventaria agendadores externos nem comandos opacos codificados.

O registro do OneDrive possui a conta **Personal**, e sua pasta local `OneDrive` existe. Foram lidos apenas o metadado UserFolder e a existência do diretório, sem listar documentos pessoais, e-mails ou tokens. **O processo OneDrive não estava em execução nesta consulta**. Portanto, pasta existente não comprova sincronização, cópia remota íntegra, espaço disponível ou recuperação. Conta Business/empregador não foi usada. Não se iniciou cliente nem se copiou material para nuvem.

| Alternativa | O que já existe | Condição real antes de declarar operação |
|---|---|---|
| Agendador Windows + OneDrive Personal | Agendador acessível e pasta pessoal registrada; CLIs de backup cifrado e recuperação presentes | Selecionar destino privado, confirmar quota e sincronização remota, executar no perfil autorizado enquanto a máquina estiver ligada e provar duas ocorrências, autenticação das cópias e recuperação. Continua sem rotina ativa. |
| GitHub Actions em repositório privado | A evidência anterior confirma conta Free e orçamento Actions US$ 0 com excedente bloqueado; só o workflow **público de saúde** está implementado | Esta frente não comprovou repositório privado de operação nem credenciais/armazenamento privados. Só considerar após verificar orçamento aplicável a compute **e** armazenamento e bloqueio do excedente; sem garantia de disponibilidade quando a quota acabar. Não usar repositório público yFinnance para backups ou chaves, mesmo cifrados. |
| Monitor público existente | Workflow sem secrets e execução hospedada comprovada em [monitoramento-publico.md](monitoramento-publico.md) | Mede saúde/oferta; não atesta cópia privada ou heartbeat de backup. Configuração de notificações não demonstra mensagem recebida. Ajuste de URL/host pertence à frente Netlify; não foi feito aqui. |

A documentação oficial consultada nesta retomada separa runners públicos padrão gratuitos de uso privado com franquia e armazenamento medido. Logo, Actions privado só é candidato ao requisito de custo zero com bloqueio de excedentes verificado para a conta e para cada produto usado; nenhum runner maior, artifact, cache ou plano pago foi criado. [Cobrança do GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

Agenda Actions não constitui garantia de horário: executa na branch padrão, pode atrasar ou descartar trabalhos sob carga e, em repositório público sem atividade, pode ser desabilitada após 60 dias. Monitor de ausência de execução deve ser independente da própria execução esperada. [Eventos e agendamento do GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

### Kit portátil e mínimo que falta comprovar

O kit implementado cifra chaves/papéis e CA com AES-256-GCM/scrypt, recebe a frase em prompt protegido/stdin e dispensa DPAPI na abertura. Os testes sintéticos e a restauração nativa anterior permanecem válidos em seus escopos documentados. Nesta retomada **não foi criado kit real**, escolhida frase, aberto cofre, copiado segredo OAuth ou extraída credencial. DPAPI e sincronização de pasta no mesmo perfil não substituem a prova de recuperação fora do perfil Windows.

Para fechar a operação sem serviço pago, a sequência mínima concreta continua sendo:

1. Titular seleciona seu destino pessoal privado e cofre/frase de recuperação separado, com quota já disponível. O agente não deve inventar ou guardar frase junto das chaves cifradas. Verificar cópia remota antes de tratá-la como externa.
2. Operador autorizado configura identidade local e alvo explícito do banco correto para gerar backups cifrados de cada tenant **e** o material necessário para reconstrução do registro, DDL e papéis. Ensaio sintético não autoriza restaurar produção nem publicar dump no Git.
3. Registrar duas execuções agendadas reais e falha controlada sem PII, com confirmação de recebimento do alerta no destino pessoal já escolhido. Alerta só por exit code não detecta computador desligado ou scheduler ausente; falta de heartbeat precisa de verificação externa real.
4. Reabrir o kit fora do perfil e restaurar cópia autorizada em alvo isolado, com versões de chaves, integridade, permissões e isolamento conferidos. Documentar a retenção das cópias e o impedimento de reintroduzir titular excluído após restauração; não executar expurgo real para preencher evidência.

Nenhuma dessas condições foi marcada pronta por existência de script. Nenhum serviço pago, conta, contrato, OAuth, nova permissão, envio de mensagem ou mutação de produção foi realizado nesta frente. Referências: [OPERACAO-RECUPERACAO.md](../../OPERACAO-RECUPERACAO.md), [operacao-canais.md](operacao-canais.md), [restauracao-nativa.json](restauracao-nativa.json).
