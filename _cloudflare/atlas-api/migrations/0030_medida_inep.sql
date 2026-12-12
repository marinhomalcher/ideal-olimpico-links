-- Dificuldade medida pelo INEP para as questões do ENEM (12/12/2026, mockup aprovado pelo Marinho).
-- A mesma tabela da medida pelos alunos ganha três colunas; nada é apagado.
--   escala   'alunos' (calibragem com as respostas dos nossos alunos) ou 'inep' (parâmetro da TRI dos microdados)
--   pontos   na escala do ENEM da área (500 + 100·B do INEP); só para 'inep'
--   posicao  de 0 a 1: onde a questão fica entre as questões da mesma área do ENEM de 2015 a 2025 (percentil);
--            Fácil é o primeiro quarto, Difícil o último (25/50/25 por área)
ALTER TABLE item_medidas ADD COLUMN escala TEXT NOT NULL DEFAULT 'alunos';
ALTER TABLE item_medidas ADD COLUMN pontos REAL;
ALTER TABLE item_medidas ADD COLUMN posicao REAL;

UPDATE meta SET valor = '30' WHERE chave = 'schema_versao';
