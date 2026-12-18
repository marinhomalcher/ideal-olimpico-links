-- v36: conteúdo da prova (pedido do Marinho em 17/12/2026). Antes de cada prova, o professor marca até onde do livro
-- do Poliedro vai cobrar, por série e frente. "ordem" é a posição do item na sequência do livro (cada subtópico conta
-- uma posição): por série e frente vale o professor mais atrasado (menor ordem). "rotulo" é o texto do item para o Excel.
CREATE TABLE conteudo_marcacoes (
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  ano           INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre      INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  disciplina    TEXT NOT NULL,
  serie         INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  frente        TEXT NOT NULL,
  item          TEXT NOT NULL,
  ordem         INTEGER NOT NULL CHECK (ordem BETWEEN 1 AND 999),
  rotulo        TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (usuario_id, ano, bimestre, disciplina, serie, frente)
);
CREATE INDEX idx_conteudo_periodo ON conteudo_marcacoes(ano, bimestre, disciplina, serie, frente);

UPDATE meta SET valor = '36' WHERE chave = 'schema_versao';
