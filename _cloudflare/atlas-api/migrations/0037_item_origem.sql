-- v37: onde a questão está na prova de origem (pedido do Marinho em 19/12/2026). Só registro interno do ADM:
-- prova/lote, número da questão, página do PDF (quando se acha) e o caminho do arquivo no computador dele.
-- Os dados entram por fora (wrangler), das questões enviadas pelos lotes; as antigas ficam sem linha.
CREATE TABLE item_origem (
  item_id  INTEGER PRIMARY KEY REFERENCES itens(id) ON DELETE CASCADE,
  prova    TEXT NOT NULL,
  numero   INTEGER NOT NULL,
  pagina   INTEGER,
  caminho  TEXT
);

UPDATE meta SET valor = '37' WHERE chave = 'schema_versao';
