-- v34: login do aluno do Portal das Olimpíadas no ATLAS (etapa 2 da saída do Google, 13/12/2026).
-- Substitui o CacheService do Apps Script (códigos e sessões) e a aba SOLICITACOES_CADASTRAIS.
-- Só cria tabelas; nada existente muda.

-- Código de 6 dígitos por e-mail: guarda só o HMAC do código, 10 minutos, até 5 tentativas.
CREATE TABLE IF NOT EXISTS portal_codigos (
  ra TEXT PRIMARY KEY,
  codigo_hash TEXT NOT NULL,
  tentativas INTEGER NOT NULL DEFAULT 0,
  expira_em TEXT NOT NULL
);

-- Sessão do aluno (30 minutos, renovada a cada uso). Só o hash do token fica no banco.
CREATE TABLE IF NOT EXISTS portal_sessoes_aluno (
  token_hash TEXT PRIMARY KEY,
  ra TEXT NOT NULL,
  cadastro_confirmado INTEGER NOT NULL DEFAULT 0 CHECK (cadastro_confirmado IN (0, 1)),
  origem TEXT NOT NULL DEFAULT 'codigo' CHECK (origem IN ('codigo', 'lembrete')),
  lembrete_hash TEXT,
  criado_em TEXT NOT NULL,
  expira_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_sessoes_aluno_ra ON portal_sessoes_aluno(ra);
CREATE INDEX IF NOT EXISTS idx_portal_sessoes_aluno_expira ON portal_sessoes_aluno(expira_em);

-- "Manter conectado" por aparelho: só o hash do identificador aleatório e o vencimento absoluto (10 dias).
-- Só uma sessão aberta por código cria lembrete; "Sair" apaga o lembrete daquela sessão.
CREATE TABLE IF NOT EXISTS portal_lembretes (
  id_hash TEXT PRIMARY KEY,
  ra TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  expira_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portal_lembretes_ra ON portal_lembretes(ra);

-- Pedido de correção de cadastro: enquanto PENDENTE, o aluno não entra no portal.
CREATE TABLE IF NOT EXISTS portal_solicitacoes (
  id TEXT PRIMARY KEY,
  ra TEXT NOT NULL,
  nome TEXT NOT NULL DEFAULT '',
  unidade TEXT NOT NULL DEFAULT '',
  serie TEXT NOT NULL DEFAULT '',
  descricao TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE', 'CONCLUIDA', 'CANCELADA')),
  criado_em TEXT NOT NULL,
  analisado_em TEXT,
  analisado_por TEXT,
  observacao TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_portal_solicitacoes_ra ON portal_solicitacoes(ra, status);

-- Configurações do portal (WhatsApp da equipe; Pix na etapa 3). Sem segredos aqui.
CREATE TABLE IF NOT EXISTS portal_config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

UPDATE meta SET valor = '34' WHERE chave = 'schema_versao';
