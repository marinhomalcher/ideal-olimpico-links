-- v41: coordenador por tipo de turma (22/12/2026). No Ensino Médio, uma coordenação pode cuidar só das turmas MED e MIL
-- e outra só das REG (VEST). Guarda os tipos separados por vírgula (MED, MIL, REG); vazio = todas as turmas da série.
ALTER TABLE coordenadores ADD COLUMN turmas TEXT NOT NULL DEFAULT '';

UPDATE meta SET valor = '41' WHERE chave = 'schema_versao';
