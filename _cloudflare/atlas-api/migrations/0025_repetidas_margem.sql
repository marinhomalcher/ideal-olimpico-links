-- Questões repetidas com margem (01/12/2026). Só ACRESCENTA colunas e uma tabela; nada é apagado.
-- busca:          palavras do enunciado, do comando e das 5 alternativas, já limpas (semelhanca.js). Recalculada
--                 sempre que a assinatura volta a NULL (toda edição faz isso).
-- suspeita_id:    a outra questão com que esta parece repetida (ou parecida); suspeita guarda o tipo e as notas.
-- repetida_de_id: preenchida quando o Supervisor descarta a questão por repetição (o professor envia outra).
-- repetidas_ignoradas: duplas que o Supervisor disse que NÃO são repetidas; não são mais apontadas.
ALTER TABLE itens ADD COLUMN busca TEXT;
ALTER TABLE itens ADD COLUMN suspeita_id INTEGER;
ALTER TABLE itens ADD COLUMN suspeita TEXT;
ALTER TABLE itens ADD COLUMN repetida_de_id INTEGER;
CREATE TABLE repetidas_ignoradas (
  a_id       INTEGER NOT NULL REFERENCES itens(id),
  b_id       INTEGER NOT NULL REFERENCES itens(id),
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);

UPDATE meta SET valor = '25' WHERE chave = 'schema_versao';
