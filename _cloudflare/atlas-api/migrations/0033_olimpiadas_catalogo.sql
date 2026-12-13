-- v33: catálogo do Portal das Olimpíadas no ATLAS (etapa 1 da saída do Google, 13/12/2026).
-- Substitui as abas GRUPOS_PORTAL, OLIMPIADAS, COMPETICOES, ELEGIVEIS e os valores por grupo da CONFIGURACOES.
-- Começa zerado (decisão do Marinho: nada de 2026 migra); só os cinco grupos do portal entram prontos.
CREATE TABLE olimp_grupos (
  id TEXT PRIMARY KEY CHECK (id GLOB '[A-Z]*' AND length(id) BETWEEN 2 AND 20),
  nome TEXT NOT NULL,
  subtitulo TEXT NOT NULL DEFAULT '',
  filtro TEXT NOT NULL DEFAULT 'SERIE' CHECK (filtro IN ('SERIE','IDADE')),
  exibir INTEGER NOT NULL DEFAULT 1 CHECK (exibir IN (0,1)),
  ordem INTEGER NOT NULL DEFAULT 99,
  valor_padrao REAL CHECK (valor_padrao IS NULL OR (valor_padrao > 0 AND valor_padrao <= 99999.99)),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE olimp_olimpiadas (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 40),
  grupo_id TEXT NOT NULL REFERENCES olimp_grupos(id),
  sigla TEXT NOT NULL,
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 99,
  exibir INTEGER NOT NULL DEFAULT 1 CHECK (exibir IN (0,1)),
  observacoes TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE olimp_competicoes (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 60),
  olimpiada_id TEXT NOT NULL REFERENCES olimp_olimpiadas(id),
  nome TEXT NOT NULL,
  edicao TEXT NOT NULL DEFAULT '',
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  fase TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT '',
  obra_tema TEXT NOT NULL DEFAULT '',
  autoria TEXT NOT NULL DEFAULT '',
  idade_min INTEGER CHECK (idade_min IS NULL OR idade_min BETWEEN 0 AND 99),
  idade_max INTEGER CHECK (idade_max IS NULL OR idade_max BETWEEN 0 AND 99),
  serie_min INTEGER CHECK (serie_min IS NULL OR serie_min BETWEEN 1 AND 12),
  serie_max INTEGER CHECK (serie_max IS NULL OR serie_max BETWEEN 1 AND 12),
  data_prova TEXT,
  abertura TEXT,
  prazo_oficial TEXT,
  valor REAL CHECK (valor IS NULL OR (valor > 0 AND valor <= 99999.99)),
  situacao TEXT NOT NULL DEFAULT 'AUTO' CHECK (situacao IN ('AUTO','ABERTA','ENCERRADA','EM BREVE')),
  exige_classificacao INTEGER NOT NULL DEFAULT 0 CHECK (exige_classificacao IN (0,1)),
  equipe INTEGER NOT NULL DEFAULT 0 CHECK (equipe IN (0,1)),
  observacoes TEXT NOT NULL DEFAULT '',
  retirada_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_olimp_competicoes_olimpiada ON olimp_competicoes (olimpiada_id, ano);
-- Classificados de uma fase restrita, pelo RA (a planilha comparava pelo nome).
CREATE TABLE olimp_elegiveis (
  competicao_id TEXT NOT NULL REFERENCES olimp_competicoes(id) ON DELETE CASCADE,
  ra TEXT NOT NULL,
  PRIMARY KEY (competicao_id, ra)
);
INSERT INTO olimp_grupos (id, nome, subtitulo, filtro, ordem) VALUES
  ('SELETA', 'Seleta Educação', 'Olimpíadas da Seleta Educação', 'SERIE', 1),
  ('LITERATURA', 'Olimpíada de Literatura', 'Competições por obras, filmes e categorias', 'IDADE', 2),
  ('LIGMAT', 'LigMAT', 'Liga de Matemática', 'SERIE', 3),
  ('MANDACARU', 'Olimpíada Mandacaru de Matemática', 'Olimpíada de Matemática', 'SERIE', 4),
  ('OBF', 'Olimpíada Brasileira de Física', '1ª e 2ª fases', 'SERIE', 5);

UPDATE meta SET valor = '33' WHERE chave = 'schema_versao';
