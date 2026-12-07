#!/usr/bin/env bash
set -euo pipefail
# Copiar com os nomes pg_dump e pg_dumpall; imagem oficial por digest verificado.
cliente="$(basename "$0")"
[[ "$cliente" == pg_dump || "$cliente" == pg_dumpall ]]
[[ "${YF_BACKUP_CLIENT_IMAGE:-}" =~ ^postgres@sha256:[a-f0-9]{64}$ ]]
[[ "${PGSSLMODE:-}" == verify-full && -f "${PGSSLROOTCERT:-}" ]]
# Nenhuma senha aparece em argumento: Docker recebe apenas nomes de variáveis.
exec docker run --rm --pull never --label yf.operacao=backup-nativo \
  --mount "type=bind,source=$PGSSLROOTCERT,target=/yf-ca.crt,readonly" \
  --env PGHOST --env PGPORT --env PGDATABASE --env PGUSER --env PGPASSWORD \
  --env PGSSLMODE --env PGCONNECT_TIMEOUT --env PGSSLROOTCERT=/yf-ca.crt \
  "$YF_BACKUP_CLIENT_IMAGE" "$cliente" "$@"
