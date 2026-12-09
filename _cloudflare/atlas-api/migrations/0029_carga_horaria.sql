-- Carga horária (CH) dos professores (09/12/2026, pedido do Marinho): número de aulas por semana no
-- Grupo Ideal, usado para distribuir as questões do lote em proporção à CH (quem tem mais aulas recebe mais).
-- Vazio = não informado (na distribuição, entra com a média da disciplina). Só ACRESCENTA uma coluna.
ALTER TABLE usuarios ADD COLUMN carga_horaria INTEGER;

-- CH de 2026 tirada dos horários do Ensino Médio (manhã, três unidades; sem Educação Física e sem Fundamental).
-- Pelo número interno do cadastro (sem nomes nem e-mails no repositório); só preenche quem ainda não tem CH.
UPDATE usuarios SET carga_horaria = 16 WHERE id = 1 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 1 WHERE id = 2 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 22 WHERE id = 3 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 13 WHERE id = 4 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 30 WHERE id = 5 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 8 WHERE id = 6 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 8 WHERE id = 7 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 10 WHERE id = 8 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 2 WHERE id = 9 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 12 WHERE id = 10 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 11 WHERE id = 11 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 14 WHERE id = 12 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 17 WHERE id = 13 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 30 WHERE id = 14 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 15 WHERE id = 15 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 22 WHERE id = 16 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 14 WHERE id = 17 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 4 WHERE id = 18 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 13 WHERE id = 19 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 22 WHERE id = 20 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 21 WHERE id = 21 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 17 WHERE id = 22 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 20 WHERE id = 23 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 5 WHERE id = 24 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 5 WHERE id = 25 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 21 WHERE id = 26 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 13 WHERE id = 27 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 9 WHERE id = 28 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 10 WHERE id = 29 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 15 WHERE id = 30 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 4 WHERE id = 31 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 16 WHERE id = 32 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 13 WHERE id = 33 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 17 WHERE id = 34 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 15 WHERE id = 35 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 14 WHERE id = 36 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 14 WHERE id = 37 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 2 WHERE id = 38 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 39 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 14 WHERE id = 40 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 33 WHERE id = 41 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 20 WHERE id = 42 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 20 WHERE id = 43 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 7 WHERE id = 44 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 20 WHERE id = 45 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 8 WHERE id = 46 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 47 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 16 WHERE id = 48 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 7 WHERE id = 49 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 50 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 17 WHERE id = 51 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 10 WHERE id = 52 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 53 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 54 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 4 WHERE id = 55 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 5 WHERE id = 56 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 7 WHERE id = 57 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 16 WHERE id = 58 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 13 WHERE id = 59 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 24 WHERE id = 60 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 21 WHERE id = 61 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 18 WHERE id = 62 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 18 WHERE id = 63 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 10 WHERE id = 64 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 7 WHERE id = 65 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 8 WHERE id = 66 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 20 WHERE id = 67 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 6 WHERE id = 68 AND carga_horaria IS NULL;
UPDATE usuarios SET carga_horaria = 23 WHERE id = 69 AND carga_horaria IS NULL;

UPDATE meta SET valor = '29' WHERE chave = 'schema_versao';
