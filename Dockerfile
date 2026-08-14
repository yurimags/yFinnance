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
