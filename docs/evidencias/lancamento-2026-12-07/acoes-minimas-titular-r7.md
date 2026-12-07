# Ações externas mínimas — R7 validada em homologação

Não há pedido de autorização para commits, testes, deploy de homologação ou correções rotineiras. A revisão funcional é `68df4fa`, suíte1372/1372; os impedimentos abaixo não foram transformados em rotina pronta por existir um script. Nenhuma mensagem abaixo foi enviada e nenhum serviço pago é necessário ou autorizado.

## Custódia e operação

Falta escolher um destino privado para as novas cópias e um cofre/material de recuperação acessível depois de perder este perfil Windows. O pacote real v2 e a recuperação sem origem estão aprovados; suas chaves continuam dependentes do DPAPI original. O titular deve guardar o material por uma entrada protegida local, sem colar frase ou chave no chat. O wrapper `infra/operacao/exportar-recuperacao-dpapi.ps1` já prepara a entrada protegida; o cofre e a frase pertencem ao titular.

A proposta gratuita de agenda/monitor está em `destino-resguardo-gratuito-r4.md`, incluindo quotas e limitações. Sete cópias atuais excederiam500MiB: não ativar esse modelo nem expurgar cópias reais por conta própria. É preciso definir retenção das novas cópias e destino de alerta; depois ativar e demonstrar execução e recebimento. O contato público confirmado não prova uma caixa monitorada, quota, custódia ou alerta recebido.

## Telegram

O único bot disponível continua ligado à produção anterior. Para prova real isolada, é necessário acesso legítimo ao chat e a um bot de homologação, sem redirecionar o bot que atende a produção. Se o titular preferir publicar sem Telegram, essa exclusão exige decisão explícita, como já houve para WhatsApp/Instagram. Uma resposta200 da API não será anunciada como entrega ao chat.

## Instrumento de privacidade e decisões de retenção

A conferência pública dos DPAs e a proposta de política estão em `privacidade-dpa-r3.md`; identificação pública já confirmada. O instrumento aplicável à conta NetlifyLegacy e ao processamento internacional precisa ser esclarecido. Não se afirmou que os fornecedores sejam ilegais ou que contratar advogado/serviço pago seja obrigatório.

Pedidos concretos preparados para o **canal privado oficial de cada fornecedor**. O destino exato deve ser conferido no atendimento autenticado antes do envio. O titular não autorizou mensagens a terceiros; estes textos são documentos locais, sem envio:

**Netlify — assunto: DPA aplicável ao Free Legacy e tratamento Brasil–EUA**

> Sou responsável pelo yFinnance e uso uma conta Free Legacy, sem plano pago. Antes de operar com dados de usuários brasileiros, preciso confirmar: (1) qual Subscription Agreement/DPA e versões regem essa conta Legacy; (2) qual instrumento contratual cobre transferências Brasil–EUA conforme regras ANPD; (3) se o contrato permite processar comprovantes/extratos financeiros comuns em Functions para OCR local, sem intenção de tratar documentos de saúde, biometria ou outras categorias especiais. Favor indicar o instrumento aplicável e seu alcance, sem alteração de plano, contratação ou cobrança. Não envio documentos ou dados de clientes nesta solicitação.

**Supabase — assunto: instrumento aplicável a operações de dados de usuários brasileiros**

> Sou responsável pelo yFinnance e uso SupabaseFree com banco na região São Paulo. Preciso identificar o DPA/versão aplicáveis e o instrumento de transferência internacional para atividades de suporte/control-plane/suboperadores relacionadas a dados de usuários brasileiros. O servidor de aplicação previsto está nos EUA. Favor apontar os documentos aplicáveis e seu alcance, sem alteração de plano, contratação ou cobrança. Não envio credenciais, conteúdo do banco ou documentos de clientes.

Após esclarecer o instrumento/basis aplicável, o titular precisa confirmar os prazos de tickets, notas de risco e cópias, além do procedimento de recuperação externa. Política pública e expurgo devem refletir essas decisões. Não se prometeu exclusão retroativa imediata de backups, reset por email ou prazo de atendimento não operacionalizado.

## Corte depois dos portões

Com os itens acima resolvidos, prosseguir no mesmo candidato validado: configuração live correta, resguardo/guardas da migration, integração/main, publicação no ambiente de produção, checks antes do domínio, corte, observação e retorno se falhar. A produção atual continua servindo5166078; não houve corte para a R7 nem cobrança real.
