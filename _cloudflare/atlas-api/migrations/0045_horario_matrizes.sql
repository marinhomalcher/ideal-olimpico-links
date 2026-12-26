-- v45: CH por série do Médio, editada pelo ADM em admin-ch.html (26/12/2026). Sem linha, vale o padrão de horarios.js.
-- materias = {"Matemática":5,"Física":null}: aulas por semana; null = disciplina ainda sem CH.
CREATE TABLE horario_matrizes (
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2027 AND 2100),
  grupo TEXT NOT NULL,
  materias TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  salva_em TEXT NOT NULL,
  PRIMARY KEY (ano, grupo)
);

UPDATE meta SET valor = '45' WHERE chave = 'schema_versao';
