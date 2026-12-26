-- v46: fonte (só a instituição, ex.: FAMEMA) e ano da prova de cada questão, para os filtros do banco (26/12/2026).
-- Ficam na questão (não na versão): editar, conferir ou aprovar não mexe neles.
ALTER TABLE itens ADD COLUMN fonte TEXT;
ALTER TABLE itens ADD COLUMN ano_prova INTEGER;
CREATE INDEX idx_itens_fonte ON itens(fonte, ano_prova);

UPDATE meta SET valor = '46' WHERE chave = 'schema_versao';
