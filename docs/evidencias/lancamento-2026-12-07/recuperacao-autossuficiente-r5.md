# Pacote autossuficiente e recuperação offline — R5

Código integrado e congelado para revisão: um produtor alterado, três módulos
operacionais novos e regressões na suíte OPS existente. Nenhuma fonte da app,
limite financeiro ou configuração de provedor foi alterado nesta frente.
**Ainda não foi gerada uma nova cópia real R5.** A execução real aguarda a
conclusão da suíte integral coordenada e liberação da coordenação.

## Contrato entregue

`yf-prod-pacote-2` contém `frota.yfbackup`, `papeis.yfbackup`,
`manifesto.yfbackup` e `pacote.json`. Os três primeiros são GCM autenticados;
o último é um índice mínimo de UUID, nomes fixos, tamanhos e hashes, gravado
por último como commit marker. O manifesto vincula os hashes dos dois
conteúdos, impedindo mistura mesmo com índice externo recalculado. Não há
sobrescrita de arquivo existente nem remoção de cópia anterior.

O manifesto cifrado carrega ref/região/banco/versões, hash do snapshot e TOC,
bootstrap OID 10, owner/ACL da DATABASE, extensões, inventário e HMACs de
papéis/memberships, catálogos, tabelas físicas, saldos e faturas. Identificadores
dos resumos/inventário são hashes; não contém DSN, senha, chave de dados,
e-mail, valores financeiros ou SQL executável. Os nomes administrativos
indispensáveis do bootstrap/ACL permanecem cifrados.

Os HMACs são calculados **na mesma transação repetível somente leitura cujo
snapshot é usado pelo pg_dump**. HKDF com domínio próprio, UUID e versão da
chave deriva o verificador; não se guarda outra chave secreta no manifesto.
Ausência de views em schema parcial é explícita. Os globais/ACL são relidos
em transação fresca para detectar alteração durante a coleta dos papéis.

O restaurador recebe somente pasta explícita e material por stdin. Não
importa cliente PG/HTTP nem lê env, procura perfil ou consulta a origem. Exige
daemon Docker local e imagem PostgreSQL 17.6 fixada e já cacheada; cria
volume/container UUID novos, offline, sem portas, bind ou logs. Reconstitui
bootstrap, papéis, owner/ACL, DDL/dados, compara os HMACs originais e verifica
decifração, RLS, extensões, FTS e índices. O modo implementado é ensaio com
remoção apenas dos recursos novos após conferir identidade e guardas.

## Provas realizadas em Node 22.23.5

- **70/70**, zero falhas/skips: OPS (33 casos), await e local.
  [TAP final](recuperacao-autossuficiente-r5-foco.tap).
- **PostgreSQL sintético real:** source e recovery novos, ambos offline;
  47 tabelas, 39 views cifradas, 7 saldos e 1 fatura. A fixture conferiu valores
  exatos em memória, sem emiti-los. Um escritor sintético alterou um saldo
  após o snapshot; dump e HMACs preservaram o estado anterior. O source foi
  **removido antes de iniciar o restaurador**, que recebeu ainda uma URL de
  origem inacessível no ambiente e passou sem consultá-la. Resultado final
  21:12:24 UTC, 37.131 ms, zero temporários, RLS nas 47 tabelas e recursos
  removidos. Não é RTO prometido. [Resultado](recuperacao-autossuficiente-r5-sintetico.json).
- **Adversariais reais:** reordenação, mistura com índice forjado, tag GCM
  alterada com SHA recalculado e versão de chave ausente foram recusadas pela
  CLI sem criar recurso. DOCKER_HOST TCP e contexto Docker remoto temporário
  foram recusados; um listener sintético observou **zero conexões**. O
  contexto foi removido sem trocar o contexto ativo. Preparador com exit 17
  foi removido com seu volume; UUID alheio foi recusado sem exclusão. Bind
  adicional foi recusado em container no estado `created`, sem executar
  processo; cleanup automático também recusou o plano divergente, e o recurso
  exclusivamente sintético foi removido com conferência manual de identidade.
  [Resultados](recuperacao-autossuficiente-r5-adversariais.json).

Uma recusa real do preparador revelou que o Docker retorna `CAP_CHOWN` em
inspect, enquanto a flag é `CHOWN`. O novo caso reproduziu RED 32/33;
a guarda aceita exatamente **uma** dessas grafias equivalentes e continua
recusando qualquer capability extra. [RED preservado](recuperacao-autossuficiente-r5-cap-red.tap).

O primeiro harness também confundiu `pg_dumpall -d` (connstr) com
`--database` (banco); o help do cliente fixado confirmou a diferença e o harness
foi corrigido. Isso não alterou o produtor versionado, que já usava a opção
correta. Outra recusa mostrou que arquivos criados pelo Node no Windows têm
owner Administradores locais, apesar de herdar apenas duas ACLs privadas.
A coordenação revisou a compatibilidade: pasta com owner atual e herança
protegida; arquivos com owner atual ou Administradores locais, ACL exatamente
usuário/SYSTEM, sem aceitar owner ordinário terceiro ou reparse. Nenhum owner
ou ACL original foi modificado.

## Próximo comando concreto e portões mantidos

O orchestrator ignorado `.vercel/copiar-pacote-real-r5.ps1` está preparado.
Sem parâmetros, somente descreve o plano; foi validado sem abrir material ou
conectar. Após liberação da coordenação:

```powershell
pwsh -NoProfile -File .vercel/copiar-pacote-real-r5.ps1 -Executar
```

Ele prefixa o PATH **somente do processo filho** com o Node 22 oficial local
e chama `infra/operacao/resguardar-producao.ps1 -Modo Copiar -Conexao
pooler-sessao`. Confere tamanho/SHA dos dois GCM reais e 32 históricos antes
e depois; exige pasta nova UUID/ACL e pacote v2 com manifesto. Não copia
segredos ao chat, não restaura em QA, não altera origem, grants ou backups
anteriores. A nova recuperação real também terá destino offline exclusivo.

O wrapper Windows de recuperação é opcional e requer caminho DPAPI explícito.
A CLI Node aceita material versionado de um mecanismo protegido externo via
stdin, sem dependência de DPAPI. **Aceitar stdin não prova cofre independente**:
frase/material real fora do perfil, recuperação da conta/MFA, custódia remota,
quota, rotina recorrente e recebimento de alertas continuam pendentes. Nenhum
serviço foi contratado, pagamento realizado ou expurgo real ativado.

**Adendo posterior:** após a suíte integral 1372/1372 e liberação, a nova cópia
real v2 e sua recuperação offline foram aprovadas. A origem não foi consultada
pelo restaurador; os HMACs do snapshot original conferiram e os recursos novos
foram removidos. Prova: [recuperacao-real-r5.md](recuperacao-real-r5.md).
Os bloqueios de custódia/rotina acima permanecem; a espera descrita no início
deste documento registra o estado anterior à autorização e à execução real.
