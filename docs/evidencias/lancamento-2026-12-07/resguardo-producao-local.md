# Resguardo nativo real — cópia única local cifrada

**Cópia concluída, exit0.** Projeto estrito `qogpfhaeqlgznkrwanjl`; sessão5432 no mesmo pooler identificado. Fonte, scripts e testes foram congelados antes da execução. A coordenação autorizou primeiro apenas o preflight; depois aprovou explicitamente a cópia local única em leitura, com pausa de20segundos após iniciar a suíte integral3. Não se aplicou migration, grant, expurgo ou restauração em produção, nem se levou dado real ao laboratório ou a destino cloud.

| Arquivo local cifrado | Bytes | SHA-256 |
|---|---:|---|
| frota.yfbackup | 78.852.061 | ff2dcbf0cad645b8609461a5a825fd524f59e5c12b7d8db68b88a7950d8e125d |
| papeis.yfbackup | 11.740 | 829789df592aa6cad579aa446ef75435bee1b821917fd07793a3e86997b0a4d4 |

O destino é uma pasta nova `resguardo-producao-20261207-193351-*` em
`LocalAppData/yFinnance/execucao-2026-12-07`, fora do Git. Nenhum desses dois arquivos está nesta evidência ou foi publicado. A pasta tem herança protegida, proprietário atual e exatamente duas regras: usuário atual e SYSTEM, FullControl. Os dois envelopes e os dois JSONs de metadados herdaram somente essas identidades; a ACL foi reconsultada após concluir. Os32resguardos anteriores da etapa1 permaneceram no diretório original, com tamanho e SHA-256 novamente iguais ao inventário autenticado anterior. Nenhum foi movido, rotacionado ou excluído.

## Guardas e metadados observados

Preflight final:26schemas,485tabelas físicas,395backers cifradas; todas as tabelas no inventário com RLS habilitada/forçada e leitura autorizada. Identidade postgres/sessionpostgres, banco postgres, servidor17.6 (`170006`), SUPERfalse/BYPASStrue. A conexão do operador verificou TLS e a CA pública esperada, com fingerprint fixada. A transação foi aberta em REPEATABLE READ READ ONLY; os clientes nativos recebem default_transaction_read_only=on, CA e verify-full. O dump usa o snapshot exportado pela conexão mantida aberta. Os clientes são PostgreSQL17.6 por digest fixado, sem pull, portas ou serviço novo. O Node do operador é24.19.0; isso não altera o runtime22 fixado da aplicação.

O preflight direto não estabeleceu conexão. O hostname direto só retornou IPv6 e o teste TCP do endpoint expirou em5segundos; havia rotaIPv6 configurada, mas conectividade efetiva não foi obtida. A alternativa sessão no pooler foi expressamente autorizada e valida host, papel postgres com ref exata e somente a mudança6543→5432. Não houve fallback a outro projeto, credencial runtime/provisionador, URL desconhecida ou validação TLS reduzida.

Foi lido seletivamente do arquivo original autorizado somente DATABASE_URL/DATABASE_URL_SESSAO. Nenhuma senha ou DSN foi emitido, copiado para configuração, log ou Git. O DPAPI local foi aberto em memória para identificar os nomes necessários e, somente na execução Copiar, obter dados/indice para a cifra exterior. As senhas runtime/provisionador do objeto não foram usadas. Nenhuma credencial GitHub, NVIDIA ou Stripe foi extraída ou transferida.

O snapshot abrange a frota do aplicativo (registro e todos os tenant_* inventariados), util, extensions e as duas extensões de que o código depende. Preserva DDL, sequências, ACLs/proprietários e os dados físicos. A captura de papéis usa globals-only/no-role-passwords; o resultado foi recusável se contivesse PASSWORD. Catálogo de papéis e memberships foi comparado por digest em uma leitura independente, fora do snapshot repetível, para detectar mudança durante a captura. O TOC contém **485itens TABLE DATA**, exatamente um por tabela física inventariada, mais DDL de pgcrypto e unaccent. Nada usa enable-row-security para aceitar seleção parcial.

Ambos os arquivos foram cifrados em GCM pelo helper existente, fsyncados, reabertos com autenticação e comparados byte a byte com a saída nativa ainda em memória antes de receber nomes finais. Só então resultado.json foi escrito. Não houve gravação de dump ou globais em claro no host, nem de senhas no arquivo de papéis. O resguardo protege o estado capturado naquele instante; não demonstra cobertura automática das escritas posteriores.

Metadados sem segredo, incluindo ACL, versões, contagens e hashes:
[resguardo-producao-local.json](resguardo-producao-local.json).

## Correção das dependências e prova exclusivamente sintética

A seleção por schema omitia o DDL das extensões. No laboratório, o dump original tinha189TABLE DATA e nenhum CREATE EXTENSIONpgcrypto. Com extension=pgcrypto e extension=unaccent, os189itens permaneceram e os dois DDLs entraram. O script real passou a exigir ambos no TOC; a falta de unaccent reproduziu um teste vermelho por exceção não disparada, e a correção ficou verde. As versões da produção, lidas apenas no mesmo projeto autorizado, são pgcrypto1.3 e unaccent1.1, ambas no schema extensions.

Uma captura nova com os mesmos filtros/flags, **somente do laboratório sintético**, foi cifrada, aberta por Node22Linux sem rede/perfil/DPAPI e restaurada em PostgreSQL17.6 novo sem rede ou portas, em single-transaction/exit-on-error. Não houve bootstrap manual antes do restore. A restauração conferiu as duas extensões,7saldos/1fatura alfa e0/0beta, papéis sem SUPER/BYPASS e busca com acento: `util.sem_acento('ação')='acao'`, FTSde pão corresponde a pao. Container temporário removido; fonte local preservada. Resultado:
[resguardo-extensoes-sintetico.json](resguardo-extensoes-sintetico.json).
Essa restauração não recebeu bytes do dump real.

Teste existente operacao-portatil:19/19verde. Rodada focada final ops+await+local:56/56, zero skips,5.566ms. Parser PowerShell e sintaxe dos módulos passaram. A suíte integral é conduzida pela coordenação; o relatório integral2com os dois imports ainda ausentes no momento da preparação permanece histórico e não foi reclassificado como verde. Após o freeze não se alteraram fontes/testes para produzir esta evidência. TAPs: [guardas verdes](resguardo-producao-guardas-green.tap), [unaccent vermelho](resguardo-producao-unaccent-red.tap), [foco final](operacao-freeze-final.tap).

## Limite operacional confirmado pelo tamanho real

O modelo privado ainda preparado, com limite40MiB por artifact e sete dias, **não comporta a cópia real atual de78.852.061bytes**. Ele deve falhar fechado; não foi relaxado durante a suíte ou ativado como se funcionasse. A cópia única ficou local e não criou um destinatário cloud. A criação do repositório privado dedicado segue com a coordenação, sem extração de token GCM ou concessão da conta à Netlify.

Antes de converter a preparação em rotina, ajustar a capacidade/retensão ao destino privado próprio com quota verificada e bloqueio duro de custoUS$0, preservando a janela de recuperação escolhida. O armazenamento é compartilhado na conta GitHub; não se inferiu franquia disponível pelos repositórios existirem. OneDrive Personal continua candidato com pasta registrada, mas sincronização/quota/cópia remota não comprovadas. Nenhum novo serviço ou plano foi contratado.

A cópia local não encerra o portão de backup recorrente, monitor de ausência externo, entrega do alerta ou kit real fora do perfil Windows. O titular ainda precisa preservar a frase/material em destino independente seguro, sem segredo no chat. Nenhuma restauração real, expurgo real, agenda de produção ou cópia a terceiros foi autorizada por inferência desse resultado.
