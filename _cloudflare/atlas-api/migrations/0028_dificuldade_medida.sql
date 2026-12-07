-- Dificuldade medida pelos alunos (07/12/2026). Só CRIA uma tabela; nada é apagado.
-- A calibragem roda fora do servidor (script na máquina do ADM, com as respostas dos cartões) e o ADM grava aqui
-- uma linha por questão. Enquanto a questão tem medida, a dificuldade dela é a medida: professor, supervisor e a
-- tela do ADM não a mudam (o servidor troca pelo valor medido ao salvar).
--   dificuldade    Fácil / Média / Difícil, pela régua (Fácil: o aluno médio acerta 70% ou mais; Difícil: menos de 40%)
--   acerto         fração de acerto (0 a 1) entre os alunos que fizeram
--   alunos         quantos alunos responderam
--   discriminacao  correlação da questão com o resto da prova (negativa = os melhores erram mais)
--   regua          dificuldade na régua do modelo de Rasch (0 = o aluno médio acerta metade)
--   erro           erro-padrão da régua
--   origem         de onde vem a medida ("2º bimestre de 2026: P1 da 1ª série REG")
--   chave          gabarito e alternativas da questão quando foi medida (só vale enquanto forem os mesmos)
CREATE TABLE IF NOT EXISTS item_medidas (
  item_id        INTEGER PRIMARY KEY REFERENCES itens(id),
  dificuldade    TEXT NOT NULL CHECK (dificuldade IN ('Fácil','Média','Difícil')),
  acerto         REAL NOT NULL,
  alunos         INTEGER NOT NULL,
  discriminacao  REAL,
  regua          REAL,
  erro           REAL,
  origem         TEXT NOT NULL DEFAULT '',
  chave          TEXT NOT NULL DEFAULT '',   -- gabarito + alternativas que os alunos responderam: mudou, a medida deixa de valer
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

UPDATE meta SET valor = '28' WHERE chave = 'schema_versao';
