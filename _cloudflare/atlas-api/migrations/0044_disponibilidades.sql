-- v44: disponibilidade do professor para o ano letivo (23/12/2026). Uma linha por professor e ano; reenviar substitui.
-- horarios = {"m":[5 dias × 8 aulas],"t":[5 dias × 5 aulas]}, "1" = pode dar aula. intervalo = 0 (9h), 1 (9h45) ou 2 (10h30).
CREATE TABLE disponibilidades (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2027 AND 2100),
  intervalo INTEGER NOT NULL CHECK (intervalo IN (0,1,2)),
  horarios TEXT NOT NULL,
  obs TEXT NOT NULL DEFAULT '',
  enviado_em TEXT NOT NULL,
  PRIMARY KEY (usuario_id, ano)
);

UPDATE meta SET valor = '44' WHERE chave = 'schema_versao';
