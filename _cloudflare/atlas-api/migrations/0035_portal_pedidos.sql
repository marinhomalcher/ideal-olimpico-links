-- v35: pedidos, Pix e comprovantes do Portal das Olimpíadas no ATLAS (etapa 2, bloco C, 13/12/2026).
-- Substitui as abas PEDIDOS, INSCRICOES e PAGAMENTOS e a pasta de comprovantes no Drive.
-- Regra do Apps Script (V2.13): cada inscrição é um pedido com o seu próprio Pix. O comprovante vai para o R2.
-- Só cria tabela; nada existente muda.
CREATE TABLE IF NOT EXISTS portal_pedidos (
  id TEXT PRIMARY KEY,                       -- PED-AAAAMMDD-HHMMSS-XXXXXX
  ra TEXT NOT NULL,
  competicao_id TEXT NOT NULL,
  competicao TEXT NOT NULL DEFAULT '',       -- nome que o aluno viu, guardado no pedido
  olimpiada TEXT NOT NULL DEFAULT '',
  edicao TEXT NOT NULL DEFAULT '',
  nivel TEXT NOT NULL DEFAULT '',
  valor REAL NOT NULL CHECK (valor > 0 AND valor <= 99999.99),
  status TEXT NOT NULL DEFAULT 'AGUARDANDO COMPROVANTE'
    CHECK (status IN ('AGUARDANDO COMPROVANTE', 'AGUARDANDO CONFERÊNCIA', 'PAGAMENTO CONFIRMADO', 'INSCRIÇÃO OFICIAL CONCLUÍDA', 'CANCELADO', 'INVÁLIDO')),
  motivo_rejeicao TEXT NOT NULL DEFAULT '',
  comprovante_chave TEXT,                    -- caminho no R2
  comprovante_hash TEXT,                     -- SHA-256 do arquivo; o mesmo comprovante não vale em dois pedidos
  comprovante_nome TEXT NOT NULL DEFAULT '',
  comprovante_mime TEXT NOT NULL DEFAULT '',
  comprovante_bytes INTEGER,
  comprovante_em TEXT,
  observacoes TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_pedidos_ra ON portal_pedidos(ra, criado_em);
CREATE INDEX IF NOT EXISTS idx_portal_pedidos_status ON portal_pedidos(status, criado_em);
-- Uma inscrição ativa por aluno e competição (cancelado e inválido liberam nova inscrição).
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_pedidos_ativo ON portal_pedidos(ra, competicao_id) WHERE status NOT IN ('CANCELADO', 'INVÁLIDO');
CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_pedidos_hash ON portal_pedidos(comprovante_hash) WHERE comprovante_hash IS NOT NULL;

UPDATE meta SET valor = '35' WHERE chave = 'schema_versao';
