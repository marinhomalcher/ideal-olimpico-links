-- O Militar (e o EF2) não entra no ATLAS por enquanto (28/12/2026, decisão do Marinho). Só dados: o schema continua o 46.
-- 1) Saem as provas só do Militar do 1º bimestre de 2027, criadas na 0047. Prova que já tenha seleção não é tocada.
DELETE FROM prova_disciplinas WHERE prova_id IN (SELECT p.id FROM provas p WHERE p.ano = 2027 AND p.bimestre = 1 AND p.tipo = 'MIL' AND p.tambem = '' AND NOT EXISTS (SELECT 1 FROM selecoes s WHERE s.prova_id = p.id));
DELETE FROM provas WHERE ano = 2027 AND bimestre = 1 AND tipo = 'MIL' AND tambem = '' AND NOT EXISTS (SELECT 1 FROM selecoes s WHERE s.prova_id = provas.id);
-- 2) As semanais, que eram MED + MIL, continuam só com o MED: mesma prova, mesma data, mesmas quantidades.
UPDATE provas SET tambem = trim(replace(',' || tambem || ',', ',MIL,', ','), ',') WHERE ano = 2027 AND bimestre = 1 AND tipo <> 'MIL' AND ',' || tambem || ',' LIKE '%,MIL,%';
