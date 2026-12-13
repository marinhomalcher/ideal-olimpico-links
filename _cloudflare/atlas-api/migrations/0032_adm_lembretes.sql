-- "Manter conectado por 30 dias" do ADM (13/12/2026): lembrete guardado só como hash; o cookie HttpOnly leva o token.
CREATE TABLE IF NOT EXISTS adm_lembretes (
  token_hash TEXT PRIMARY KEY,
  portal     TEXT NOT NULL CHECK (portal IN ('atlas','olimpiadas')),
  email      TEXT NOT NULL COLLATE NOCASE,
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expira_em  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_adm_lembretes_expira ON adm_lembretes(expira_em);
