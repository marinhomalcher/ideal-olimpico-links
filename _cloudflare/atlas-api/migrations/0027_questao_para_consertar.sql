-- Questão para consertar (02/12/2026). Só ACRESCENTA colunas em lote_pendencias; nada é apagado.
-- Quando o digitador reprova uma questão do lote, ela chega inteira ao ADM, que vê a questão, o motivo e a
-- prova de origem nas Pendências e pode editar e enviar ao banco dali.
--   dados       a questão como estava no lote (JSON; imagens só como atlas:img/<id>, nunca data URI). NULL = só o número (como antes).
--   avisos      os avisos da leitura automática daquela questão (JSON).
--   total       quantas questões a prova tem ("12 de 70").
--   arquivo     nome do arquivo do lote, sem a extensão, para achar o Word na pasta do digitador.
--   item_codigo código que a questão recebeu no banco quando o ADM a enviou.
ALTER TABLE lote_pendencias ADD COLUMN dados TEXT;
ALTER TABLE lote_pendencias ADD COLUMN avisos TEXT NOT NULL DEFAULT '[]';
ALTER TABLE lote_pendencias ADD COLUMN total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lote_pendencias ADD COLUMN arquivo TEXT NOT NULL DEFAULT '';
ALTER TABLE lote_pendencias ADD COLUMN item_codigo TEXT NOT NULL DEFAULT '';

UPDATE meta SET valor = '27' WHERE chave = 'schema_versao';
