-- Conferência do professor (30/11/2026): antes de ir ao supervisor, a questão que chegou SEM
-- CLASSIFICAÇÃO (lote de provas antigas ou digitador) passa por um professor da disciplina.
-- A questão escrita pelo próprio professor continua indo direto ao supervisor.
CREATE TABLE conferencias (
  item_id       INTEGER PRIMARY KEY REFERENCES itens(id),
  professor_id  INTEGER NOT NULL REFERENCES usuarios(id),
  estado        TEXT NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando','conferida','problema','descarte')),
  motivo        TEXT NOT NULL DEFAULT '',
  distribuido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  respondido_em TEXT
);
CREATE INDEX idx_conferencias_professor ON conferencias (professor_id, estado);

UPDATE meta SET valor = '24' WHERE chave = 'schema_versao';
