-- v47: fluxo de preparo das provas (28/12/2026). Só acrescenta uma coluna; as provas não mudam.
-- fluxo: dias de cada etapa do preparo e a folga depois dela, em JSON (fluxo.js). Vazio = padrão do tipo de prova.
ALTER TABLE provas ADD COLUMN fluxo TEXT NOT NULL DEFAULT '';

UPDATE meta SET valor = '47' WHERE chave = 'schema_versao';

-- Os dias que o Marinho já tinha acertado no mapa do 1º bimestre de 2027 (FLUXO_PREPARO_1BIM_2027.html).
UPDATE provas SET fluxo = '{"d":{"el":3,"ap":2,"di":3,"gr":4},"g":{"el":0,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = 'SEMANAL' AND nome_prova = 'Linguagens' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":4,"ap":2,"di":5,"gr":3},"g":{"el":0,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = 'SEMANAL' AND nome_prova = 'Humanas' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":4,"ap":2,"di":4,"gr":4},"g":{"el":0,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = '' AND modalidade = 'PART' AND tipo = 'REG' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":3,"ap":2,"di":5,"gr":5},"g":{"el":0,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = 'SEMANAL' AND nome_prova = 'Natureza' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":4,"ap":3,"di":7,"gr":5},"g":{"el":0,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND modalidade = 'ENEM1' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":3,"di":7,"gr":5},"g":{"el":2,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = 'SEMANAL' AND nome_prova = 'Matemática' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":3,"di":7,"gr":5},"g":{"el":2,"ap":0,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND modalidade = 'ENEM2' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":3,"di":5,"gr":5},"g":{"el":2,"ap":2,"di":0,"gr":0}}' WHERE ano = 2027 AND bimestre = 1 AND formato = '' AND modalidade = 'PART' AND tipo = 'MED' AND chamada = 1;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":1,"di":5,"gr":5},"g":{"el":2,"ap":0,"di":0,"gr":5}}' WHERE ano = 2027 AND bimestre = 1 AND modalidade = 'ENEM1' AND chamada = 2;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":5,"di":5,"gr":5},"g":{"el":2,"ap":0,"di":0,"gr":6}}' WHERE ano = 2027 AND bimestre = 1 AND modalidade = 'ENEM2' AND chamada = 2;
UPDATE provas SET fluxo = '{"d":{"el":5,"ap":5,"di":5,"gr":5},"g":{"el":2,"ap":0,"di":0,"gr":4}}' WHERE ano = 2027 AND bimestre = 1 AND formato = '' AND modalidade = 'PART' AND chamada = 2;
