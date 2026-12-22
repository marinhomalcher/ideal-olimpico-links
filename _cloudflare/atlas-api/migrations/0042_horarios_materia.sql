-- v42: a aula guarda a matéria (o mesmo professor pode dar Português e Redação na mesma turma). As aulas já lançadas ficam.
CREATE TABLE horario_aulas_v42 (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  turma_id INTEGER NOT NULL REFERENCES horario_turmas(id),
  materia TEXT NOT NULL,
  aulas INTEGER NOT NULL CHECK (aulas BETWEEN 1 AND 40),
  PRIMARY KEY (usuario_id, turma_id, materia)
);
INSERT INTO horario_aulas_v42 (usuario_id, turma_id, materia, aulas)
SELECT a.usuario_id, a.turma_id,
  CASE WHEN u.disciplina IS NULL THEN 'Redação'
       WHEN t.segmento = 'EF2' AND t.serie <= 8 AND u.disciplina IN ('Biologia','Física','Química') THEN 'Ciências'
       WHEN t.segmento = 'EF2' AND u.disciplina = 'Literatura' THEN 'Português'
       ELSE u.disciplina END, a.aulas
FROM horario_aulas a JOIN usuarios u ON u.id = a.usuario_id JOIN horario_turmas t ON t.id = a.turma_id;
DROP TABLE horario_aulas;
ALTER TABLE horario_aulas_v42 RENAME TO horario_aulas;
CREATE INDEX idx_horario_aulas_turma ON horario_aulas (turma_id);

UPDATE meta SET valor = '42' WHERE chave = 'schema_versao';
