# Nova cópia real v2 e recuperação sem origem — R5

**Concluído em 07/12/2026 às 21:27:39 UTC.** Após a suíte integral Node 22
**1372/1372, zero falhas/skips**, a coordenação autorizou a nova cópia única
real e a recuperação operacional offline. Não houve alteração de fonte/testes
após a validação. [Metadados completos](recuperacao-real-r5.json).

O produtor versionado rodou em **Node 22.23.5**, somente leitura, no projeto
exato `qogpfhaeqlgznkrwanjl`, por sessão 5432 com papel/CA/ref fixos. Gerou
uma pasta UUID nova protegida em LocalAppData, fora do Git. Pacote
`e1894a7c-f5b9-424c-8d51-b7a2d8ef2def`, formato `yf-prod-pacote-2`:

| Arquivo cifrado | Bytes | SHA256 |
| --- | ---: | --- |
| frota | 78.852.061 | `24a04859c68901d52a45540369be083f4bec9c949e04ac4aa535f23a1e0fa060` |
| papéis | 11.740 | `793c7e791b39e221866c8a129c668720acecbf00083aeb2b6979575ff322e173` |
| manifesto | 117.621 | `04423dad9f7e3ca1d36ebad1b83d48468f76d056c0b369ed5f9d784c0848adaf` |

Índice/commit marker SHA256:
`ed57acc4bf3f0320c059c11b2b78cdf73f49969f7346f21368c76833e6686f88`.
O manifesto foi autenticado por GCM e vinculou os dois conteúdos. Bootstrap,
owner/ACL da DATABASE, versões, TOC, inventário e HMACs foram capturados no
**mesmo snapshot original do dump**, sem depender da baseline posterior usada
no ensaio R4. Nenhum valor financeiro, DSN ou segredo foi emitido.

## Prova real de recuperação

O restaurador versionado recebeu apenas o pacote e material DPAPI explícito,
encaminhado por stdin. O processo teve uma URL de origem sintética inacessível
no ambiente e **não consultou a origem**; bootstrap, ACL, papéis e verificadores
vieram do manifesto. Não foi necessário reler o env original na recuperação.

Em PostgreSQL 17.6 oficial por digest, volume/container UUID novos, rede NONE,
sem escuta TCP, portas, bind do host ou logs Docker:

- 485 tabelas e 52.015 linhas físicas conferidas pelos HMACs originais;
- 395 views cifradas e 51.838 linhas autenticadas/decifradas;
- 25 saldos e 12 faturas, com resumos/totais conferidos sem emitir valores;
- 485 tabelas negaram acesso com escopo RLS incorreto;
- papéis/memberships, catálogo, owner/ACL, TOC, extensões, FTS e índices
  aprovados; oito views financeiras ausentes nos quatro schemas parciais da
  origem permaneceram ausentes, sem completar ou alterar esses schemas.

O ensaio levou **277.006 ms**, sem representar RTO prometido. O restore físico
usou 30 temporários, 9.764.864 bytes, no tablespace padrão do único volume
guardado; zero tablespaces externos. As consultas decifradas usaram transações
somente leitura com temporário zero. O modo entregue é verificação operacional
com descarte do destino novo, sem publicar uma aplicação ou usar QA/homologação.

## Preservação e limites restantes

Os dois GCM reais anteriores e os 32 históricos tiveram tamanho/SHA conferidos
antes e depois da cópia **e** da recuperação: **34 preservados**. Os três GCM
novos e o índice também permaneceram iguais. A ACL da nova pasta e dos quatro
arquivos foi reconferida; somente usuário/SYSTEM nas regras, pasta protegida
do usuário e owners de arquivos compatíveis com a política Windows revisada.
Nenhuma ACL/owner original foi alterado. Container, preparador e volume novos
foram removidos com guardas de identidade. Inventário final: **zero recursos
de recovery e zero clientes de cópia restantes**.

Este resultado fecha a dependência de origem online para recuperar metadados
e verificar o snapshot. **A custódia real ainda depende do DPAPI original**:
não prova frase/material real acessível após perda do perfil Windows, conta
ou MFA. A CLI aceita material externo protegido por stdin; isso não cria um
cofre. Rotina recorrente, destino privado remoto, quota e alerta recebido
continuam portões próprios. Não houve cópia cloud, contratação, expurgo real
ou restauração de produção em testes.

Referências: [contrato e regressões R5](recuperacao-autossuficiente-r5.md),
[limites dos destinos gratuitos](destino-resguardo-gratuito-r4.md) e
[runbook](../../OPERACAO-RECUPERACAO.md).
