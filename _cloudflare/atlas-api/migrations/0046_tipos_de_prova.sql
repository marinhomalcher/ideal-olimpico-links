-- v46: tipos de prova de 2027 (27/12/2026, decisões do Marinho). Só acrescenta colunas; as provas que já existem ficam iguais.
-- formato: '' = simulado (particular ou ENEM), 'SEMANAL' = prova semanal, 'PROPRIA' = outro simulado (EPCAR, FUVEST, Complementar...).
-- tambem: outras turmas que fazem a MESMA prova, separadas por vírgula (ex.: tipo 'REG' e tambem 'MED').
-- travada: ENEM = 45 questões por área; nos demais = a quantidade de cada disciplina não muda.
ALTER TABLE provas ADD COLUMN formato TEXT NOT NULL DEFAULT '' CHECK (formato IN ('','SEMANAL','PROPRIA'));
ALTER TABLE provas ADD COLUMN nome_prova TEXT NOT NULL DEFAULT '';
ALTER TABLE provas ADD COLUMN chamada INTEGER NOT NULL DEFAULT 1 CHECK (chamada IN (1,2));
ALTER TABLE provas ADD COLUMN tambem TEXT NOT NULL DEFAULT '';
ALTER TABLE provas ADD COLUMN travada INTEGER NOT NULL DEFAULT 0 CHECK (travada IN (0,1));

UPDATE meta SET valor = '46' WHERE chave = 'schema_versao';
