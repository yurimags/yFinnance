-- A cota de OAuth registra apenas o HMAC rotacionado da rede, até a expiração.
-- Estados existentes e inícios sem origem confiável continuam com valor nulo.
alter table google_oauth_estados
  add column origem_hash text check (origem_hash ~ '^[A-Za-z0-9_-]{43}$');
