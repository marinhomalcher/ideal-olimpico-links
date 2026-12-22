-- Sessão de observação ligada à sessão administrativa que a abriu.
ALTER TABLE portal_sessoes_aluno ADD COLUMN ghost_adm_hash TEXT;

UPDATE meta SET valor = '38' WHERE chave = 'schema_versao';
