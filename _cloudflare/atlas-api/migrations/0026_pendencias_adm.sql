-- Pendências do ADM e lote do digitador (02/12/2026). Só ACRESCENTA duas tabelas; nada é apagado.
-- lote_pendencias: questões de um lote de provas antigas que NÃO foram ao banco:
--   'manual'    a rotina não conseguiu ler; o ADM insere à mão
--   'reprovada' reprovada na conferência (pelo ADM ou pelo digitador); o ADM insere à mão
--   'eliminada' o ADM decidiu que não entra no banco (motivo obrigatório); fica só o registro
--   resolvida_em: o ADM marcou que já inseriu a questão.
-- adm_avisos: o que antes ia por e-mail ao ADM e não pede ação (seleção recebida, prova enviada ao
--   Diagramador, ano da Redação encerrado). Some da lista quando ele marca como visto.
CREATE TABLE lote_pendencias (
  id           INTEGER PRIMARY KEY,
  prova        TEXT NOT NULL,
  n            INTEGER NOT NULL CHECK (n BETWEEN 1 AND 999),
  disciplina   TEXT NOT NULL DEFAULT '',
  tipo         TEXT NOT NULL CHECK (tipo IN ('manual','reprovada','eliminada')),
  motivo       TEXT NOT NULL DEFAULT '',
  detalhe      TEXT NOT NULL DEFAULT '',
  autor_id     INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  resolvida_em TEXT,
  UNIQUE (prova, n)
);
CREATE INDEX idx_lote_pendencias_abertas ON lote_pendencias (tipo, resolvida_em);
CREATE TABLE adm_avisos (
  id        INTEGER PRIMARY KEY,
  tipo      TEXT NOT NULL,
  titulo    TEXT NOT NULL,
  texto     TEXT NOT NULL DEFAULT '',
  link      TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  visto_em  TEXT
);
CREATE INDEX idx_adm_avisos_abertos ON adm_avisos (visto_em);

UPDATE meta SET valor = '26' WHERE chave = 'schema_versao';
