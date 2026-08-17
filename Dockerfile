# yFinnance — a API, para host com DISCO PERSISTENTE.
#
# Só a API mora aqui. A interface é servida pelo Vercel a partir de `src/web/`
# (ver `vercel.json`), e o `/api/*` de lá é encaminhado para este container.
#
# ⚠️ NÃO HÁ `npm install`, e não é esquecimento: o projeto tem `dependencies: {}`
# e `devDependencies: {}`, travado pelo portão `DoD — zero dependência de NPM`.
# O banco é `node:sqlite`, que vem dentro do runtime. Acrescentar um `npm ci`
# aqui criaria um `node_modules` que faria esse mesmo portão reprovar.
#
# ⚠️ A TAG É FIXA de propósito. `node:sqlite` só deixou de exigir
# `--experimental-sqlite` a partir do 22.13; uma tag flutuante que resolvesse
# para um 22 anterior faria o app morrer no primeiro `import`, com um erro que
# não menciona a versão.
FROM node:22.19-slim

# `tini` como PID 1. Sem ele, o Node vira PID 1 e o SIGTERM do orquestrador não
# chega do jeito esperado — e é o SIGTERM que dispara o `wal_checkpoint` do
# encerramento em `servidor-hospedado.mjs`.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Código só. O `.dockerignore` mantém fora o `dados/`, o `importar/` e o
# `node_modules/` que possam existir na máquina de quem constrói a imagem —
# copiar o `dados/` de alguém para dentro de uma imagem seria vazar o banco
# inteiro para dentro de um artefato distribuível.
COPY package.json ./
COPY servidor-hospedado.mjs ./
COPY src ./src

# O volume. TUDO que sobrevive a um deploy mora aqui: banco, backups, anexos e
# a pasta de importação. Sem montar um volume real neste caminho, o container
# funciona e perde todos os dados no deploy seguinte, em silêncio.
#
# ⛔ OS DOIS CAMINHOS TÊM DE SER O MESMO, e nada os amarrava até a Fase E. Se o
# `VOLUME` declarasse um caminho e `YF_DIR_DADOS` outro, o container subiria, o
# healthcheck passaria, o app gravaria no sistema de arquivos EFÊMERO da camada
# — e a perda apareceria no deploy seguinte, com tudo verde. `tests/deploy.test.mjs`
# crava a igualdade a partir deste arquivo.
ENV YF_DIR_DADOS=/dados
VOLUME ["/dados"]

ENV YF_MODO=hospedado
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Roda sem privilégio. A imagem `node` já traz o usuário `node`; o volume
# precisa pertencer a ele, senão a primeira escrita no banco falha com EACCES.
RUN mkdir -p /dados && chown -R node:node /dados /app
USER node

# O healthcheck bate por loopback, com o Host que a allowlist hospedada aceita
# de propósito (ver `hostsPermitidosHospedado`).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/saude').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "servidor-hospedado.mjs"]

# ---------------------------------------------------------------------------
# ⛔ A MIGRAÇÃO DA FROTA NÃO ESTÁ AQUI, E ISSO É DECISÃO (Fase E §5.5 — ADR-0047 §5)
#
# `npm run migrar:frota` aplica as migrations no banco de TODOS os assinantes,
# mais no registro. Ele é obrigatório no deploy — sem ele, uma migration nova
# entra em produção na primeira requisição de CADA cliente, uma por vez, e a
# primeira que falha só aparece quando aquela pessoa reclama (ver
# `src/manutencao.mjs`).
#
# Ele NÃO entra no `ENTRYPOINT`, e a razão é a única que importa: com N réplicas,
# N processos migrariam a MESMA frota ao mesmo tempo. O SQLite sobrevive (WAL mais
# `busy_timeout`), então nada quebra de forma visível — e é justamente por isso que
# é ruim: o relatório de cada réplica mente sobre o das outras. Cada uma vê
# "aplicadas: []" para o que a vizinha acabou de aplicar e conclui que não havia
# nada a fazer. A saída que se guarda no deploy deixa de significar o que ela diz.
#
# ⚠️ Um `flock` no entrypoint resolveria a corrida e não o problema: as N-1
# réplicas bloqueadas ainda teriam de decidir se esperam (deploy serializado por
# tempo de migração) ou seguem (servindo tráfego contra schema antigo). As duas
# saídas são piores que rodar o comando uma vez, fora do container que serve.
#
# ⚠️ E o `CMD` NÃO falha se a migração não tiver rodado. O app migra sozinho o
# banco de cada assinante quando ele aparece, então subir sem migrar a frota é
# seguro e é SILENCIOSO — não há como o container saber que o passo foi esquecido.
# É o custo de não pôr a migração no entrypoint, e ele é pago com disciplina de
# pipeline, não com código.
#
# O lugar dele é um passo do pipeline, com o volume montado e o serviço antigo já
# derrubado. Numa réplica só, uma vez:
#
#     docker run --rm -v <volume>:/dados -e YF_DIR_DADOS=/dados <imagem> \
#       node --disable-warning=ExperimentalWarning src/ferramentas/migrar-frota.mjs --json
#
# Saída 0 = todos migraram · 1 = algum falhou (o relatório nomeia) · 3 = NENHUM
# assinante encontrado, que em produção é quase sempre o volume errado.
#
# ⛔ A varredura de retenção (`retencao:varrer`) também não está aqui, e nem no
# app: NÃO existe agendador neste projeto (ADR-0047 §1). Quem a chama é o cron do
# host, e o default dela é SECO — sem `--aplicar` ela não apaga nada.
# ---------------------------------------------------------------------------
