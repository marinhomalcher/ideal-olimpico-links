-- ATLAS — estrutura inicial do banco (D1 / SQLite). Versão 1, modo de teste.
-- Datas em texto ISO 8601 (UTC). Conteúdo da questão em JSON na tabela de versões.

CREATE TABLE IF NOT EXISTS usuarios (
  id          INTEGER PRIMARY KEY,
  nome        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- e-mail institucional (login Microsoft)
  disciplina  TEXT,                                  -- disciplina principal (professor/supervisor)
  papel       TEXT NOT NULL CHECK (papel IN ('professor','supervisor','adm')),
  ativo       INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Uma linha por questão. O conteúdo fica em item_versoes (histórico completo).
CREATE TABLE IF NOT EXISTS itens (
  id             INTEGER PRIMARY KEY,
  codigo         TEXT UNIQUE,          -- ID oficial (letra + 6/7 dígitos), definido na aprovação; formato a confirmar
  disciplina     TEXT NOT NULL,
  autor_id       INTEGER NOT NULL REFERENCES usuarios(id),
  situacao       TEXT NOT NULL DEFAULT 'analise'
                 CHECK (situacao IN ('rascunho','analise','ajustes','aprovado','descartado')),
  versao_atual   INTEGER NOT NULL DEFAULT 1,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_itens_situacao   ON itens(situacao, disciplina);
CREATE INDEX IF NOT EXISTS idx_itens_autor      ON itens(autor_id);

-- Cada envio/correção gera uma nova versão; nada é sobrescrito.
CREATE TABLE IF NOT EXISTS item_versoes (
  item_id    INTEGER NOT NULL REFERENCES itens(id),
  versao     INTEGER NOT NULL,
  dados      TEXT NOT NULL CHECK (json_valid(dados)),  -- campos do formulário (comando, alternativas, gabarito, assunto...)
  autor_id   INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (item_id, versao)
);

-- Decisões do supervisor sobre uma versão.
CREATE TABLE IF NOT EXISTS revisoes (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES itens(id),
  versao         INTEGER NOT NULL,
  supervisor_id  INTEGER NOT NULL REFERENCES usuarios(id),
  decisao        TEXT NOT NULL CHECK (decisao IN ('aprovar','ajuste','descartar')),
  motivo         TEXT,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_revisoes_item ON revisoes(item_id);

-- Registro de tudo o que acontece (quem fez o quê e quando).
CREATE TABLE IF NOT EXISTS eventos (
  id          INTEGER PRIMARY KEY,
  usuario_id  INTEGER REFERENCES usuarios(id),
  acao        TEXT NOT NULL,
  item_id     INTEGER REFERENCES itens(id),
  detalhe     TEXT,
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_eventos_item ON eventos(item_id);

CREATE TABLE IF NOT EXISTS meta (
  chave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL
);
INSERT OR IGNORE INTO meta (chave, valor) VALUES ('schema_versao', '1');

-- ===== Versão 2: sessões de login (administrador via Google; professores via código no e-mail) =====
CREATE TABLE IF NOT EXISTS sessoes (
  token_hash  TEXT PRIMARY KEY,                      -- SHA-256 do token; o token em si nunca é guardado
  tipo        TEXT NOT NULL CHECK (tipo IN ('adm','usuario')),
  email       TEXT NOT NULL COLLATE NOCASE,
  usuario_id  INTEGER REFERENCES usuarios(id),
  criado_em   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expira_em   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessoes_expira ON sessoes(expira_em);
UPDATE meta SET valor = '2' WHERE chave = 'schema_versao';

-- ===== Versão 3: login por código no e-mail (igual a migrations/0003_email_login_codes.sql) =====
CREATE TABLE IF NOT EXISTS login_codigos (
  usuario_id  INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  codigo_hash TEXT NOT NULL,
  expira_em   INTEGER NOT NULL,
  tentativas  INTEGER NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 5)
);
CREATE INDEX IF NOT EXISTS idx_login_codigos_expira ON login_codigos(expira_em);

CREATE TABLE IF NOT EXISTS login_rate_limits (
  chave         TEXT PRIMARY KEY,
  janela_inicio INTEGER NOT NULL,
  quantidade    INTEGER NOT NULL CHECK (quantidade > 0)
);
CREATE INDEX IF NOT EXISTS idx_login_rate_limits_janela ON login_rate_limits(janela_inicio);

UPDATE meta SET valor = '3' WHERE chave = 'schema_versao';

-- ===== Versão 4: pedidos de conserto (igual a migrations/0004_consertos.sql) =====
CREATE TABLE IF NOT EXISTS consertos (
  id              INTEGER PRIMARY KEY,
  item_id         INTEGER NOT NULL REFERENCES itens(id),
  solicitante_id  INTEGER NOT NULL REFERENCES usuarios(id),
  motivo          TEXT NOT NULL,
  situacao        TEXT NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente','feito','recusado')),
  resposta        TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  resolvido_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_consertos_situacao ON consertos(situacao, item_id);

UPDATE meta SET valor = '4' WHERE chave = 'schema_versao';

-- ---------- v5 ----------
-- ATLAS schema v5: seleções de questões para provas (módulo BQI, etapa 1).
-- A série e o tipo pertencem à seleção, não à questão.
CREATE TABLE IF NOT EXISTS selecoes (
  id            INTEGER PRIMARY KEY,
  disciplina    TEXT NOT NULL,
  supervisor_id INTEGER NOT NULL REFERENCES usuarios(id),
  serie         INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  tipo          TEXT NOT NULL CHECK (tipo IN ('REG','MED')),
  titulo        TEXT,
  situacao      TEXT NOT NULL DEFAULT 'rascunho' CHECK (situacao IN ('rascunho','enviada','aplicada')),
  ano           INTEGER,                 -- preenchido quando o ADM marca a prova como aplicada
  motivo_devolucao TEXT,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  enviada_em    TEXT,
  aplicada_em   TEXT
);
CREATE INDEX IF NOT EXISTS idx_selecoes_disciplina ON selecoes(disciplina, situacao);
CREATE TABLE IF NOT EXISTS selecao_itens (
  selecao_id INTEGER NOT NULL REFERENCES selecoes(id) ON DELETE CASCADE,
  item_id    INTEGER NOT NULL REFERENCES itens(id),
  ordem      INTEGER NOT NULL,
  versao     INTEGER NOT NULL,            -- versão da questão congelada no envio
  PRIMARY KEY (selecao_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_selecao_itens_item ON selecao_itens(item_id);
UPDATE meta SET valor = '5' WHERE chave = 'schema_versao';

-- ---------- v6 ----------
-- ATLAS schema v6: grupos de questões (testlets) com texto-base compartilhado e detecção de questões repetidas.
CREATE TABLE IF NOT EXISTS grupos (
  id            INTEGER PRIMARY KEY,
  codigo        TEXT NOT NULL UNIQUE,      -- G + letra da disciplina + 6 dígitos (ex.: GL482913)
  disciplina    TEXT NOT NULL,
  autor_id      INTEGER NOT NULL REFERENCES usuarios(id),
  versao_atual  INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE IF NOT EXISTS grupo_versoes (
  grupo_id  INTEGER NOT NULL REFERENCES grupos(id),
  versao    INTEGER NOT NULL,
  dados     TEXT NOT NULL,                 -- JSON: {"texto-base": "...", "referencia": "..."}
  autor_id  INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (grupo_id, versao)
);
ALTER TABLE itens ADD COLUMN grupo_id INTEGER REFERENCES grupos(id);
ALTER TABLE itens ADD COLUMN ordem_grupo INTEGER;
CREATE INDEX IF NOT EXISTS idx_itens_grupo ON itens(grupo_id);
ALTER TABLE selecao_itens ADD COLUMN grupo_versao INTEGER;
-- Assinatura do texto (texto-base + comando + alternativas, sem formatação) para achar questões repetidas.
ALTER TABLE itens ADD COLUMN assinatura TEXT;
CREATE INDEX IF NOT EXISTS idx_itens_assinatura ON itens(disciplina, assinatura);
UPDATE meta SET valor = '6' WHERE chave = 'schema_versao';

-- ---------- v7 ----------
-- ATLAS schema v7: digitador (só envia questões, sem classificar) e acesso com data de término.
ALTER TABLE usuarios ADD COLUMN digitador INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usuarios ADD COLUMN acesso_ate TEXT;   -- AAAA-MM-DD; depois dessa data o login é recusado (NULL = sem prazo)
UPDATE meta SET valor = '7' WHERE chave = 'schema_versao';

-- ---------- v8 ----------
-- ATLAS schema v8: retirada das questões autorais de professor desligado (com prazo para desfazer).
CREATE TABLE IF NOT EXISTS retiradas (
  id               INTEGER PRIMARY KEY,
  usuario_id       INTEGER NOT NULL REFERENCES usuarios(id),   -- professor desligado
  motivo           TEXT NOT NULL,
  itens            TEXT NOT NULL,                               -- JSON [{id, codigo, situacao}] com a situação anterior
  total            INTEGER NOT NULL,
  situacao         TEXT NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('ativa','desfeita','excluida')),
  prazo_em         TEXT NOT NULL,                               -- AAAA-MM-DD: a partir daí o ADM decide a exclusão definitiva
  aviso_enviado_em TEXT,
  criado_por       TEXT NOT NULL,
  criado_em        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  finalizado_em    TEXT,
  detalhe          TEXT
);
CREATE INDEX IF NOT EXISTS idx_retiradas_situacao ON retiradas(situacao, prazo_em);
ALTER TABLE itens ADD COLUMN retirada_id INTEGER REFERENCES retiradas(id);
UPDATE meta SET valor = '8' WHERE chave = 'schema_versao';

-- ---------- v9 ----------
-- ATLAS schema v9: classificadores (força-tarefa) — professor marcado pelo ADM classifica as questões do ADM/digitador.
ALTER TABLE usuarios ADD COLUMN classificador INTEGER NOT NULL DEFAULT 0;
-- Reserva da questão entregue pelo botão "Próxima questão" (uma por vez; vence sozinha depois de 2 horas).
CREATE TABLE IF NOT EXISTS reservas (
  item_id     INTEGER PRIMARY KEY REFERENCES itens(id),
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id),
  expira_em   INTEGER NOT NULL                -- segundos desde 1970 (UTC)
);
CREATE INDEX IF NOT EXISTS idx_reservas_usuario ON reservas(usuario_id);
UPDATE meta SET valor = '9' WHERE chave = 'schema_versao';

-- ---------- v10 ----------
-- Redação: turmas, alunos e permissões da equipe. Sem notas nem PDFs nesta etapa.
CREATE TABLE redacao_turmas (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  segmento TEXT NOT NULL CHECK (segmento IN ('EF1','EF2','EM')),
  serie TEXT NOT NULL,
  codigo TEXT NOT NULL,
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (ano, unidade, segmento, serie, codigo)
);
CREATE INDEX idx_redacao_turmas_local ON redacao_turmas (ano, unidade, segmento, serie);

CREATE TABLE redacao_alunos (
  ra TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  turma_id INTEGER NOT NULL REFERENCES redacao_turmas(id),
  ano INTEGER NOT NULL,
  segmento TEXT NOT NULL,
  serie TEXT NOT NULL,
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_redacao_alunos_turma ON redacao_alunos (turma_id, nome);

CREATE TABLE redacao_equipe (
  usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id),
  funcao TEXT NOT NULL CHECK (funcao IN ('professor','digitalizador')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1))
);
CREATE TABLE redacao_professor_turmas (
  usuario_id INTEGER NOT NULL REFERENCES redacao_equipe(usuario_id),
  turma_id INTEGER NOT NULL REFERENCES redacao_turmas(id),
  PRIMARY KEY (usuario_id, turma_id)
);
CREATE INDEX idx_redacao_professor_turmas_turma ON redacao_professor_turmas (turma_id);
CREATE TABLE redacao_digitalizador_unidades (
  usuario_id INTEGER NOT NULL REFERENCES redacao_equipe(usuario_id),
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  PRIMARY KEY (usuario_id, unidade)
);

CREATE TABLE redacao_importacoes (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL,
  administrador TEXT NOT NULL,
  linhas INTEGER NOT NULL,
  novos INTEGER NOT NULL,
  atualizados INTEGER NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

INSERT INTO redacao_turmas (ano, unidade, segmento, serie, codigo)
VALUES
 (2026,'BC','EM','1ª Série','1EMA'), (2026,'BC','EM','2ª Série','2EMA'), (2026,'BC','EM','3ª Série','3EMA'),
 (2026,'AM','EM','1ª Série','1EMA'), (2026,'AM','EM','2ª Série','2EMA'), (2026,'AM','EM','3ª Série','3EMA'),
 (2026,'CN','EM','1ª Série','1EMA'), (2026,'CN','EM','2ª Série','2EMA'), (2026,'CN','EM','3ª Série','3EMA'),
 (2026,'BC','EM','1ª Série','1MED'), (2026,'BC','EM','2ª Série','2MED'), (2026,'BC','EM','3ª Série','3MED'),
 (2026,'CN','EM','1ª Série','1MED'), (2026,'CN','EM','2ª Série','2MED'), (2026,'CN','EM','3ª Série','3MED');

UPDATE meta SET valor = '10' WHERE chave = 'schema_versao';

-- ---------- v11 ----------
-- Redação: recebimento de um PDF por bimestre e turma, com histórico de cancelamento.
CREATE TABLE redacao_lotes (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  turma_id INTEGER NOT NULL REFERENCES redacao_turmas(id),
  digitalizador_id INTEGER NOT NULL REFERENCES usuarios(id),
  r2_key TEXT NOT NULL UNIQUE,
  nome_arquivo TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 52428800),
  enviado_em TEXT NOT NULL,
  cancelavel_ate TEXT NOT NULL,
  cancelado_em TEXT,
  cancelado_por TEXT,
  arquivo_excluido_em TEXT
);
CREATE UNIQUE INDEX idx_redacao_lotes_ativo
  ON redacao_lotes (ano, bimestre, turma_id)
  WHERE cancelado_em IS NULL;
CREATE INDEX idx_redacao_lotes_turma ON redacao_lotes (turma_id, bimestre, enviado_em);
CREATE INDEX idx_redacao_lotes_pendentes ON redacao_lotes (cancelado_em, arquivo_excluido_em);

UPDATE meta SET valor = '11' WHERE chave = 'schema_versao';

-- ---------- v12 ----------
-- v12: índice das páginas de cada lote de Redação (uma folha por aluno, só frente).
-- O PDF continua inteiro no R2; aqui fica o que foi lido em cada página e a quem ela pertence.
CREATE TABLE redacao_paginas (
  lote_id INTEGER NOT NULL REFERENCES redacao_lotes(id),
  pagina INTEGER NOT NULL CHECK (pagina BETWEEN 1 AND 400),
  ra_lido TEXT,                                   -- RA do código de barras (NULL = sem código)
  angulo REAL NOT NULL DEFAULT 0,                 -- giro aplicado para endireitar (graus)
  invertida INTEGER NOT NULL DEFAULT 0 CHECK (invertida IN (0,1)),
  marcadores INTEGER NOT NULL DEFAULT 0 CHECK (marcadores BETWEEN 0 AND 4),
  situacao TEXT NOT NULL CHECK (situacao IN ('aluno','avulsa','duvida','descartada')),
  motivo TEXT CHECK (motivo IS NULL OR motivo IN ('outra_turma','outra_unidade','fora_cadastro','repetido')),
  aluno_ra TEXT,                                  -- aluno atribuído (situacao = 'aluno')
  resolvido_por TEXT,
  resolvido_em TEXT,
  PRIMARY KEY (lote_id, pagina)
);
CREATE INDEX idx_redacao_paginas_situacao ON redacao_paginas (situacao, lote_id);
CREATE INDEX idx_redacao_paginas_aluno ON redacao_paginas (aluno_ra);

UPDATE meta SET valor = '12' WHERE chave = 'schema_versao';

-- ---------- v13 ----------
-- v13: correção das redações pela professora (uma linha por página corrigida ou condenada).
CREATE TABLE redacao_correcoes (
  lote_id INTEGER NOT NULL REFERENCES redacao_lotes(id),
  pagina INTEGER NOT NULL,
  aluno_ra TEXT NOT NULL,
  professor_id INTEGER NOT NULL REFERENCES usuarios(id),
  c1 INTEGER CHECK (c1 IS NULL OR c1 IN (0,40,80,120,160,200)),
  c2 INTEGER CHECK (c2 IS NULL OR c2 IN (40,80,120,160,200)),
  c3 INTEGER CHECK (c3 IS NULL OR c3 IN (0,40,80,120,160,200)),
  c4 INTEGER CHECK (c4 IS NULL OR c4 IN (0,40,80,120,160,200)),
  c5 INTEGER CHECK (c5 IS NULL OR c5 IN (0,40,80,120,160,200)),
  total INTEGER CHECK (total IS NULL OR total BETWEEN 0 AND 1000),
  zero_motivo TEXT,                 -- nota zero na redação inteira (C1–C5 ficam vazias)
  c5_motivo TEXT,                   -- motivo quando só a C5 é zero
  observacao TEXT,
  condenada INTEGER NOT NULL DEFAULT 0 CHECK (condenada IN (0,1)),
  condenada_motivo TEXT,
  segundos INTEGER NOT NULL DEFAULT 0 CHECK (segundos BETWEEN 0 AND 86400),  -- tempo da 1ª correção
  enviada_em TEXT NOT NULL,
  revisada_em TEXT,
  PRIMARY KEY (lote_id, pagina)
);
CREATE INDEX idx_redacao_correcoes_aluno ON redacao_correcoes (aluno_ra);
CREATE INDEX idx_redacao_correcoes_professor ON redacao_correcoes (professor_id, enviada_em);

UPDATE meta SET valor = '13' WHERE chave = 'schema_versao';

-- ---------- v14 ----------
-- v14: o EF1 sai da Redação (decisão do Marinho, 15/11/2026). Apaga turmas e alunos do EF1.
-- Turma de EF1 que já tenha lote enviado é mantida, por segurança. A importação passa a ignorar o EF1.
DELETE FROM redacao_professor_turmas WHERE turma_id IN (SELECT id FROM redacao_turmas WHERE segmento = 'EF1');
DELETE FROM redacao_alunos WHERE segmento = 'EF1';
DELETE FROM redacao_turmas WHERE segmento = 'EF1' AND id NOT IN (SELECT turma_id FROM redacao_lotes);

UPDATE meta SET valor = '14' WHERE chave = 'schema_versao';

-- ---------- v15 ----------
-- v15: cadastro único de pessoas ("Cadastros e funções"). Uma pessoa pode ter várias funções.
-- Redação: professor de redação e digitalizador viram marcações independentes (antes era uma função só).
ALTER TABLE redacao_equipe ADD COLUMN professor INTEGER NOT NULL DEFAULT 0 CHECK (professor IN (0,1));
ALTER TABLE redacao_equipe ADD COLUMN digitalizador INTEGER NOT NULL DEFAULT 0 CHECK (digitalizador IN (0,1));
UPDATE redacao_equipe SET professor = CASE WHEN funcao = 'professor' THEN 1 ELSE 0 END,
                          digitalizador = CASE WHEN funcao = 'digitalizador' THEN 1 ELSE 0 END;
-- Coordenadores: recebem o Excel das notas da unidade/segmento/série que coordenam.
CREATE TABLE coordenadores (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  segmento TEXT NOT NULL CHECK (segmento IN ('EF2','EM')),
  serie TEXT NOT NULL,
  PRIMARY KEY (usuario_id, unidade, segmento, serie)
);

UPDATE meta SET valor = '15' WHERE chave = 'schema_versao';

-- ---------- v16 ----------
-- v16: marca-texto na correção da redação. Os destaques da professora ficam guardados com a correção
-- da página (lista JSON de faixas em coordenadas da folha alinhada, de 0 a 1), para o espelho do aluno.
-- O PDF original não é alterado.
ALTER TABLE redacao_correcoes ADD COLUMN marcacoes TEXT;

UPDATE meta SET valor = '16' WHERE chave = 'schema_versao';

-- ---------- v17 ----------
-- v17: envio automático da Redação (decisão do Marinho, 17/11/2026).
-- O digitalizador escolhe só bimestre e unidade; o navegador lê o RA de cada folha, separa as páginas
-- por turma e cada turma recebe as suas no lote dela (um lote por turma e bimestre, como antes).
-- Folhas que chegam depois entram no fim do mesmo lote. Um "envio" junta tudo o que foi mandado de uma vez,
-- para o digitalizador poder desfazer enquanto nenhuma professora começou a corrigir.
CREATE TABLE redacao_envios (
  id TEXT PRIMARY KEY,                          -- identificador aleatório criado no envio
  ano INTEGER NOT NULL,
  bimestre INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  digitalizador_id INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em TEXT NOT NULL,
  desfeito_em TEXT,
  desfeito_por TEXT
);
CREATE INDEX idx_redacao_envios_dig ON redacao_envios (digitalizador_id, criado_em);
ALTER TABLE redacao_paginas ADD COLUMN envio_id TEXT;
CREATE INDEX idx_redacao_paginas_envio ON redacao_paginas (envio_id);
-- quantas páginas tem o PDF guardado do lote (as folhas novas entram depois da última)
ALTER TABLE redacao_lotes ADD COLUMN paginas_arquivo INTEGER;

UPDATE meta SET valor = '17' WHERE chave = 'schema_versao';

-- ---------- v18 ----------
-- v18: "Meu desempenho" do portal do aluno (aprovado pelo Marinho em 17/11/2026).
-- Cada linha é um documento de um aluno: mapa de desempenho de uma prova (Simulado Particulares, ENEM 1º dia,
-- ENEM 2º dia) ou o espelho da redação, de um bimestre. As páginas ficam como imagens JPEG no SharePoint
-- "Resultados IDEAL OLÍMPICO" (<ano>/B<bimestre>/<prova>/<RA>/p<n>.jpg). O aluno só vê depois de liberado.
-- Guarda: só o ano corrente (o encerramento de 31/12 apaga linhas e imagens do ano).
CREATE TABLE desempenho_documentos (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  prova TEXT NOT NULL CHECK (prova IN ('PART','ENEM1','ENEM2','ESPELHO')),
  ra TEXT NOT NULL,
  paginas INTEGER NOT NULL CHECK (paginas BETWEEN 1 AND 40),
  lote_id INTEGER,
  enviado_em TEXT NOT NULL,
  enviado_por TEXT NOT NULL,
  liberado_em TEXT,
  UNIQUE (ano, bimestre, prova, ra)
);
CREATE INDEX idx_desempenho_ra ON desempenho_documentos (ra, ano);
CREATE INDEX idx_desempenho_prova ON desempenho_documentos (ano, bimestre, prova);

UPDATE meta SET valor = '18' WHERE chave = 'schema_versao';

-- ---------- v19 ----------
-- v19: cadastro completo de alunos (pedido do Marinho em 21/11/2026): o ATLAS passa a ser a base dos dados do
-- aluno que o Portal mostra e confirma. Uma linha por RA, com as 15 colunas da planilha da escola
-- (NOME COMPLETO, RA, FILIAL, SÉRIE, CODTURMA, SEGMENTO, SEXO, DAT_NASC, IDADE, CPF, EMAIL INSTITUCIONAL ALUNO,
-- EMAIL PESSOAL ALUNO, RESPONSÁVEL FINANCEIRO, EMAIL PESSOAL RESPONSÁVEL, TELEFONE; a idade é calculada) e os campos
-- que o aluno preenche no Portal (WhatsApp do aluno, vínculo e WhatsApp do responsável, data da confirmação).
-- Inclui o EF1 (a Redação continua usando só redacao_alunos, com EF2 e EM).
CREATE TABLE alunos (
  ra TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  serie TEXT NOT NULL,
  turma TEXT NOT NULL,
  segmento TEXT NOT NULL CHECK (segmento IN ('EF1','EF2','EM')),
  sexo TEXT NOT NULL DEFAULT '',
  nascimento TEXT NOT NULL DEFAULT '',
  cpf TEXT NOT NULL DEFAULT '',
  email_institucional TEXT NOT NULL DEFAULT '',
  email_pessoal TEXT NOT NULL DEFAULT '',
  responsavel TEXT NOT NULL DEFAULT '',
  responsavel_email TEXT NOT NULL DEFAULT '',
  telefone TEXT NOT NULL DEFAULT '',
  whatsapp_aluno TEXT NOT NULL DEFAULT '',
  responsavel_vinculo TEXT NOT NULL DEFAULT '',
  responsavel_whatsapp TEXT NOT NULL DEFAULT '',
  confirmado_em TEXT,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_alunos_turma ON alunos (unidade, segmento, serie, turma, nome);

UPDATE meta SET valor = '19' WHERE chave = 'schema_versao';

-- ---------- v20 ----------
-- v20: gabarito oficial por cima do cartão-resposta (pedido do Marinho em 21/11/2026).
-- O documento de desempenho ganha a série e a trilha (MED ou REG) da prova, as respostas do aluno (uma letra por
-- questão, vindas da planilha de correção: "_" em branco, "*" dupla marcação) e a grade das bolhas de cada
-- página (JSON de atlas-cartao.js), para o portal desenhar o gabarito por cima da imagem.
-- O gabarito é um por bimestre, prova, série e trilha: JSON de respostas ("A", "X" anulada, "A/C" duas certas)
-- e o número da primeira questão (1 no regular, 91 no 2º dia do ENEM).
ALTER TABLE desempenho_documentos ADD COLUMN serie TEXT;
ALTER TABLE desempenho_documentos ADD COLUMN trilha TEXT CHECK (trilha IS NULL OR trilha IN ('MED','REG'));
ALTER TABLE desempenho_documentos ADD COLUMN respostas TEXT;
ALTER TABLE desempenho_documentos ADD COLUMN cartoes TEXT;
CREATE TABLE desempenho_gabaritos (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  prova TEXT NOT NULL CHECK (prova IN ('PART','ENEM1','ENEM2')),
  serie TEXT NOT NULL,
  trilha TEXT NOT NULL CHECK (trilha IN ('MED','REG')),
  inicio INTEGER NOT NULL CHECK (inicio BETWEEN 1 AND 999),
  respostas TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  atualizado_por TEXT NOT NULL,
  UNIQUE (ano, bimestre, prova, serie, trilha)
);

UPDATE meta SET valor = '20' WHERE chave = 'schema_versao';

-- ---------- v21 ----------
-- v21: provas do bimestre e Diagramador (decisões do Marinho em 23 e 24/11/2026).
-- Diagramador: recebe por e-mail o caderno (Word) de cada prova fechada; não entra no ATLAS.
ALTER TABLE usuarios ADD COLUMN diagramador INTEGER NOT NULL DEFAULT 0 CHECK (diagramador IN (0,1));

-- Prova do bimestre: o ADM define série, turma (REG, MED ou MIL), modalidade (simulado particular, ENEM 1º ou 2º dia),
-- data de aplicação e quantas questões de cada disciplina. Cada disciplina entra com uma seleção do supervisor;
-- quando todas enviam, a prova fecha e o caderno vai ao Diagramador.
CREATE TABLE provas (
  id            INTEGER PRIMARY KEY,
  ano           INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre      INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  serie         INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  tipo          TEXT NOT NULL CHECK (tipo IN ('REG','MED','MIL')),
  modalidade    TEXT NOT NULL CHECK (modalidade IN ('PART','ENEM1','ENEM2')),
  aplicacao     TEXT NOT NULL,            -- AAAA-MM-DD (obrigatória)
  situacao      TEXT NOT NULL DEFAULT 'aberta' CHECK (situacao IN ('aberta','fechada','enviada','aplicada')),
  arquivo       TEXT,                     -- chave no R2 do Word gerado (provas/<id>/<nome>.docx)
  aviso         TEXT,                     -- motivo de a prova estar fechada sem e-mail (ex.: nenhum Diagramador cadastrado)
  enviada_em    TEXT,
  enviada_para  TEXT,                     -- JSON: e-mails dos Diagramadores que receberam
  reenviada_em  TEXT,
  aplicada_em   TEXT,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_provas_ano ON provas(ano, bimestre);
CREATE TABLE prova_disciplinas (
  prova_id   INTEGER NOT NULL REFERENCES provas(id) ON DELETE CASCADE,
  disciplina TEXT NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade BETWEEN 1 AND 200),
  selecao_id INTEGER,                      -- seleção do supervisor ligada a esta disciplina (NULL até ele começar)
  PRIMARY KEY (prova_id, disciplina)
);

-- Seleções ganham a turma MIL e o vínculo com a prova. O SQLite não altera uma regra CHECK, então a tabela é refeita
-- (mesmas colunas + prova_id). selecao_itens continua apontando para "selecoes": a conferência das chaves fica
-- adiada até o fim da migração, quando a tabela nova já tem o nome antigo. Como o DROP TABLE apaga em cascata as
-- linhas de selecao_itens, elas são guardadas numa cópia e devolvidas no fim.
PRAGMA defer_foreign_keys = true;
CREATE TABLE selecao_itens_v21 AS SELECT * FROM selecao_itens;
CREATE TABLE selecoes_v21 (
  id            INTEGER PRIMARY KEY,
  disciplina    TEXT NOT NULL,
  supervisor_id INTEGER NOT NULL REFERENCES usuarios(id),
  serie         INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  tipo          TEXT NOT NULL CHECK (tipo IN ('REG','MED','MIL')),
  titulo        TEXT,
  situacao      TEXT NOT NULL DEFAULT 'rascunho' CHECK (situacao IN ('rascunho','enviada','aplicada')),
  ano           INTEGER,
  motivo_devolucao TEXT,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  enviada_em    TEXT,
  aplicada_em   TEXT,
  prova_id      INTEGER REFERENCES provas(id)
);
INSERT INTO selecoes_v21 (id, disciplina, supervisor_id, serie, tipo, titulo, situacao, ano, motivo_devolucao, criado_em, atualizado_em, enviada_em, aplicada_em)
  SELECT id, disciplina, supervisor_id, serie, tipo, titulo, situacao, ano, motivo_devolucao, criado_em, atualizado_em, enviada_em, aplicada_em FROM selecoes;
DROP TABLE selecoes;
ALTER TABLE selecoes_v21 RENAME TO selecoes;
CREATE INDEX idx_selecoes_disciplina ON selecoes(disciplina, situacao);
CREATE INDEX idx_selecoes_prova ON selecoes(prova_id);
INSERT INTO selecao_itens (selecao_id, item_id, ordem, versao, grupo_versao) SELECT selecao_id, item_id, ordem, versao, grupo_versao FROM selecao_itens_v21;
DROP TABLE selecao_itens_v21;

UPDATE meta SET valor = '21' WHERE chave = 'schema_versao';

-- v22: base da aprovação das provas pelos professores (decisões do Marinho em 27/11/2026).
-- Só ACRESCENTA: séries do professor, fase de avaliação na seleção, calendário de dias não úteis e as tabelas das etapas seguintes
-- (avaliações, visualizações, pedidos e a conversa com a tréplica). Nada existente é apagado nem refeito.

-- Séries em que cada professor leciona: define quais provas ele precisa avaliar (da sua disciplina, em qualquer turma da série).
CREATE TABLE professor_series (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  serie      INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  PRIMARY KEY (usuario_id, serie)
);

-- Fase da seleção depois que o supervisor finaliza: 'avaliacao' (professores avaliando) e 'liberada' (supervisor pode enviar ao Diagramador).
-- A situação ('rascunho', 'enviada', 'aplicada') continua como está; 'enviada' só vem depois do botão "Enviar para o diagramador".
ALTER TABLE selecoes ADD COLUMN fase TEXT CHECK (fase IN ('avaliacao','liberada'));
ALTER TABLE selecoes ADD COLUMN avaliacao_aberta_em TEXT;
ALTER TABLE selecoes ADD COLUMN avaliacao_prazo_em TEXT;     -- 3 dias úteis depois de abrir
ALTER TABLE selecoes ADD COLUMN liberada_em TEXT;

-- Calendário da escola (empresa privada): dias que NÃO contam como úteis nos prazos. ativo = 1 conta como não útil;
-- ativo = 0 é ponto facultativo que conta como útil (fica na lista para o ADM poder ligar).
CREATE TABLE dias_nao_uteis (
  data   TEXT PRIMARY KEY CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  motivo TEXT NOT NULL,
  ativo  INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1))
);

-- Uma linha por professor que precisa avaliar a seleção.
CREATE TABLE avaliacao_professores (
  selecao_id        INTEGER NOT NULL REFERENCES selecoes(id) ON DELETE CASCADE,
  professor_id      INTEGER NOT NULL REFERENCES usuarios(id),
  visto_ate         INTEGER NOT NULL DEFAULT 0,          -- maior número de questão já aberta
  visto_completo_em TEXT,                                 -- quando chegou à última questão ("viu a prova")
  decisao           TEXT NOT NULL DEFAULT 'pendente' CHECK (decisao IN ('pendente','aprovou','pediu_mudanca','dispensado')),
  decidido_em       TEXT,
  dispensado_por    TEXT,
  dispensado_em     TEXT,
  avisado_em        TEXT,
  lembrete_em       TEXT,
  PRIMARY KEY (selecao_id, professor_id)
);

-- Registro de cada questão aberta pelo professor (base do "viu" e do relatório).
CREATE TABLE avaliacao_visualizacoes (
  id           INTEGER PRIMARY KEY,
  selecao_id   INTEGER NOT NULL REFERENCES selecoes(id) ON DELETE CASCADE,
  professor_id INTEGER NOT NULL REFERENCES usuarios(id),
  item_id      INTEGER NOT NULL REFERENCES itens(id),
  em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_aval_visualizacoes ON avaliacao_visualizacoes(selecao_id, professor_id);

-- Pedido de mudança do professor, com prazo de 24 h corridas para cada resposta e a tréplica.
CREATE TABLE avaliacao_pedidos (
  id            INTEGER PRIMARY KEY,
  selecao_id    INTEGER NOT NULL REFERENCES selecoes(id) ON DELETE CASCADE,
  professor_id  INTEGER NOT NULL REFERENCES usuarios(id),
  item_id       INTEGER NOT NULL REFERENCES itens(id),
  tipo          TEXT NOT NULL CHECK (tipo IN ('trocar','corrigir')),
  texto         TEXT NOT NULL,
  estado        TEXT NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto','respondido','aceito','aceito_auto','treplica','adm','decidido_adm')),
  prazo_em      TEXT,
  rodada        INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_aval_pedidos ON avaliacao_pedidos(selecao_id, estado);

CREATE TABLE avaliacao_mensagens (
  id        INTEGER PRIMARY KEY,
  pedido_id INTEGER NOT NULL REFERENCES avaliacao_pedidos(id) ON DELETE CASCADE,
  autor     TEXT NOT NULL CHECK (autor IN ('professor','supervisor','adm','sistema')),
  tipo      TEXT NOT NULL CHECK (tipo IN ('pedido','ajustei','mantido','aceite','aceite_auto','treplica','decisao_adm')),
  texto     TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_aval_mensagens ON avaliacao_mensagens(pedido_id);

-- Calendário padrão de 2026 e 2027 (regras decididas em 27/11/2026; o ADM liga e desliga cada dia na tela do calendário).
INSERT INTO dias_nao_uteis (data, motivo, ativo) VALUES
  ('2026-01-01', 'Confraternização Universal', 1),
  ('2026-01-02', 'Ponto facultativo depois do Ano Novo', 1),
  ('2026-01-12', 'Aniversário de Belém', 1),
  ('2026-02-16', 'Carnaval (segunda-feira)', 1),
  ('2026-02-17', 'Carnaval (terça-feira)', 1),
  ('2026-02-18', 'Quarta-feira de Cinzas', 1),
  ('2026-04-02', 'Quinta-feira Santa', 0),
  ('2026-04-03', 'Sexta-feira Santa', 1),
  ('2026-04-21', 'Tiradentes', 1),
  ('2026-05-01', 'Dia do Trabalho', 1),
  ('2026-06-04', 'Corpus Christi', 0),
  ('2026-06-05', 'Emenda do Corpus Christi', 0),
  ('2026-08-15', 'Adesão do Grão-Pará à Independência', 1),
  ('2026-09-07', 'Independência do Brasil', 1),
  ('2026-10-12', 'Nossa Senhora Aparecida e segunda-feira depois do Círio', 1),
  ('2026-10-26', 'Recírio', 1),
  ('2026-10-28', 'Dia do Servidor Público', 0),
  ('2026-11-02', 'Finados', 1),
  ('2026-11-15', 'Proclamação da República', 1),
  ('2026-11-20', 'Consciência Negra', 1),
  ('2026-12-25', 'Natal', 1),
  ('2027-01-01', 'Confraternização Universal', 1),
  ('2027-01-02', 'Ponto facultativo depois do Ano Novo', 1),
  ('2027-01-12', 'Aniversário de Belém', 1),
  ('2027-02-08', 'Carnaval (segunda-feira)', 1),
  ('2027-02-09', 'Carnaval (terça-feira)', 1),
  ('2027-02-10', 'Quarta-feira de Cinzas', 1),
  ('2027-03-25', 'Quinta-feira Santa', 0),
  ('2027-03-26', 'Sexta-feira Santa', 1),
  ('2027-04-21', 'Tiradentes', 1),
  ('2027-05-01', 'Dia do Trabalho', 1),
  ('2027-05-27', 'Corpus Christi', 0),
  ('2027-05-28', 'Emenda do Corpus Christi', 0),
  ('2027-08-15', 'Adesão do Grão-Pará à Independência', 1),
  ('2027-09-07', 'Independência do Brasil', 1),
  ('2027-10-11', 'Segunda-feira depois do Círio', 1),
  ('2027-10-12', 'Nossa Senhora Aparecida', 1),
  ('2027-10-25', 'Recírio', 1),
  ('2027-10-28', 'Dia do Servidor Público', 0),
  ('2027-11-02', 'Finados', 1),
  ('2027-11-15', 'Proclamação da República', 1),
  ('2027-11-20', 'Consciência Negra', 1),
  ('2027-12-25', 'Natal', 1);

UPDATE meta SET valor = '22' WHERE chave = 'schema_versao';

-- ---------- v23 ----------
-- v23: etapa B da aprovação das provas pelos professores. Só ACRESCENTA uma tabela.
-- Voto "Concordo" do professor em cada questão da seleção (o pedido de mudança fica em avaliacao_pedidos).
-- Serve para a etapa C saber quem aprovou uma questão que depois foi alterada e precisa reaprovar.
CREATE TABLE avaliacao_votos (
  selecao_id   INTEGER NOT NULL REFERENCES selecoes(id) ON DELETE CASCADE,
  professor_id INTEGER NOT NULL REFERENCES usuarios(id),
  item_id      INTEGER NOT NULL REFERENCES itens(id),
  voto         TEXT NOT NULL DEFAULT 'concordo' CHECK (voto IN ('concordo')),
  em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (selecao_id, professor_id, item_id)
);

UPDATE meta SET valor = '23' WHERE chave = 'schema_versao';

-- ---------- v24 ----------
-- Conferência do professor (30/11/2026): antes de ir ao supervisor, a questão que chegou SEM
-- CLASSIFICAÇÃO (lote de provas antigas ou digitador) passa por um professor da disciplina.
-- A questão escrita pelo próprio professor continua indo direto ao supervisor.
CREATE TABLE conferencias (
  item_id       INTEGER PRIMARY KEY REFERENCES itens(id),
  professor_id  INTEGER NOT NULL REFERENCES usuarios(id),
  estado        TEXT NOT NULL DEFAULT 'esperando' CHECK (estado IN ('esperando','conferida','problema','descarte')),
  motivo        TEXT NOT NULL DEFAULT '',
  distribuido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  respondido_em TEXT
);
CREATE INDEX idx_conferencias_professor ON conferencias (professor_id, estado);

UPDATE meta SET valor = '24' WHERE chave = 'schema_versao';

-- ---------- v25 ----------
-- busca:          palavras do enunciado, do comando e das 5 alternativas, já limpas (semelhanca.js). Recalculada
--                 sempre que a assinatura volta a NULL (toda edição faz isso).
-- suspeita_id:    a outra questão com que esta parece repetida (ou parecida); suspeita guarda o tipo e as notas.
-- repetida_de_id: preenchida quando o Supervisor descarta a questão por repetição (o professor envia outra).
-- repetidas_ignoradas: duplas que o Supervisor disse que NÃO são repetidas; não são mais apontadas.
ALTER TABLE itens ADD COLUMN busca TEXT;
ALTER TABLE itens ADD COLUMN suspeita_id INTEGER;
ALTER TABLE itens ADD COLUMN suspeita TEXT;
ALTER TABLE itens ADD COLUMN repetida_de_id INTEGER;
CREATE TABLE repetidas_ignoradas (
  a_id       INTEGER NOT NULL REFERENCES itens(id),
  b_id       INTEGER NOT NULL REFERENCES itens(id),
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);

UPDATE meta SET valor = '25' WHERE chave = 'schema_versao';

-- ---------- v26 ----------
-- Pendências do ADM e lote do digitador (02/12/2026). Só ACRESCENTA duas tabelas; nada é apagado.
-- lote_pendencias: questões de um lote de provas antigas que NÃO foram ao banco:
--   'manual'    a rotina não conseguiu ler; o ADM insere à mão
--   'reprovada' reprovada na conferência (pelo ADM ou pelo digitador); o ADM insere à mão
--   'eliminada' o ADM decidiu que não entra no banco (motivo obrigatório); fica só o registro
--   resolvida_em: o ADM marcou que já inseriu a questão.
-- adm_avisos: o que antes ia por e-mail ao ADM e não pede ação (seleção recebida, prova enviada ao
--   Diagramador, ano da Redação encerrado). Some da lista quando ele marca como visto.
CREATE TABLE lote_pendencias (
  id           INTEGER PRIMARY KEY,
  prova        TEXT NOT NULL,
  n            INTEGER NOT NULL CHECK (n BETWEEN 1 AND 999),
  disciplina   TEXT NOT NULL DEFAULT '',
  tipo         TEXT NOT NULL CHECK (tipo IN ('manual','reprovada','eliminada')),
  motivo       TEXT NOT NULL DEFAULT '',
  detalhe      TEXT NOT NULL DEFAULT '',
  autor_id     INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  resolvida_em TEXT,
  UNIQUE (prova, n)
);
CREATE INDEX idx_lote_pendencias_abertas ON lote_pendencias (tipo, resolvida_em);
CREATE TABLE adm_avisos (
  id        INTEGER PRIMARY KEY,
  tipo      TEXT NOT NULL,
  titulo    TEXT NOT NULL,
  texto     TEXT NOT NULL DEFAULT '',
  link      TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  visto_em  TEXT
);
CREATE INDEX idx_adm_avisos_abertos ON adm_avisos (visto_em);

UPDATE meta SET valor = '26' WHERE chave = 'schema_versao';

-- ---------- v27 ----------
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

-- ---------- v28 ----------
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

-- Carga horária (CH) dos professores (09/12/2026, pedido do Marinho): número de aulas por semana no
-- Grupo Ideal, usado para distribuir as questões do lote em proporção à CH (quem tem mais aulas recebe mais).
-- Vazio = não informado (na distribuição, entra com a média da disciplina). Só ACRESCENTA uma coluna.
ALTER TABLE usuarios ADD COLUMN carga_horaria INTEGER;

UPDATE meta SET valor = '29' WHERE chave = 'schema_versao';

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

-- ---------- v31 ----------
-- Sessão presa ao portal (13/12/2026): atlas ou olimpiadas; sem portal não vale.
ALTER TABLE sessoes ADD COLUMN portal TEXT CHECK (portal IN ('atlas','olimpiadas'));



-- ---------- v32 ----------
-- "Manter conectado por 30 dias" do ADM (13/12/2026): lembrete guardado só como hash; o cookie HttpOnly leva o token.
CREATE TABLE IF NOT EXISTS adm_lembretes (
  token_hash TEXT PRIMARY KEY,
  portal     TEXT NOT NULL CHECK (portal IN ('atlas','olimpiadas')),
  email      TEXT NOT NULL COLLATE NOCASE,
  criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expira_em  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_adm_lembretes_expira ON adm_lembretes(expira_em);

UPDATE meta SET valor = '32' WHERE chave = 'schema_versao';

-- ---------- v33 ----------
-- v33: catálogo do Portal das Olimpíadas no ATLAS (etapa 1 da saída do Google, 13/12/2026).
-- Substitui as abas GRUPOS_PORTAL, OLIMPIADAS, COMPETICOES, ELEGIVEIS e os valores por grupo da CONFIGURACOES.
-- Começa zerado (decisão do Marinho: nada de 2026 migra); só os cinco grupos do portal entram prontos.
CREATE TABLE olimp_grupos (
  id TEXT PRIMARY KEY CHECK (id GLOB '[A-Z]*' AND length(id) BETWEEN 2 AND 20),
  nome TEXT NOT NULL,
  subtitulo TEXT NOT NULL DEFAULT '',
  filtro TEXT NOT NULL DEFAULT 'SERIE' CHECK (filtro IN ('SERIE','IDADE')),
  exibir INTEGER NOT NULL DEFAULT 1 CHECK (exibir IN (0,1)),
  ordem INTEGER NOT NULL DEFAULT 99,
  valor_padrao REAL CHECK (valor_padrao IS NULL OR (valor_padrao > 0 AND valor_padrao <= 99999.99)),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE olimp_olimpiadas (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 40),
  grupo_id TEXT NOT NULL REFERENCES olimp_grupos(id),
  sigla TEXT NOT NULL,
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 99,
  exibir INTEGER NOT NULL DEFAULT 1 CHECK (exibir IN (0,1)),
  observacoes TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE olimp_competicoes (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 2 AND 60),
  olimpiada_id TEXT NOT NULL REFERENCES olimp_olimpiadas(id),
  nome TEXT NOT NULL,
  edicao TEXT NOT NULL DEFAULT '',
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  fase TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT '',
  obra_tema TEXT NOT NULL DEFAULT '',
  autoria TEXT NOT NULL DEFAULT '',
  idade_min INTEGER CHECK (idade_min IS NULL OR idade_min BETWEEN 0 AND 99),
  idade_max INTEGER CHECK (idade_max IS NULL OR idade_max BETWEEN 0 AND 99),
  serie_min INTEGER CHECK (serie_min IS NULL OR serie_min BETWEEN 1 AND 12),
  serie_max INTEGER CHECK (serie_max IS NULL OR serie_max BETWEEN 1 AND 12),
  data_prova TEXT,
  abertura TEXT,
  prazo_oficial TEXT,
  valor REAL CHECK (valor IS NULL OR (valor > 0 AND valor <= 99999.99)),
  situacao TEXT NOT NULL DEFAULT 'AUTO' CHECK (situacao IN ('AUTO','ABERTA','ENCERRADA','EM BREVE')),
  exige_classificacao INTEGER NOT NULL DEFAULT 0 CHECK (exige_classificacao IN (0,1)),
  equipe INTEGER NOT NULL DEFAULT 0 CHECK (equipe IN (0,1)),
  observacoes TEXT NOT NULL DEFAULT '',
  retirada_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_olimp_competicoes_olimpiada ON olimp_competicoes (olimpiada_id, ano);
-- Classificados de uma fase restrita, pelo RA (a planilha comparava pelo nome).
CREATE TABLE olimp_elegiveis (
  competicao_id TEXT NOT NULL REFERENCES olimp_competicoes(id) ON DELETE CASCADE,
  ra TEXT NOT NULL,
  PRIMARY KEY (competicao_id, ra)
);
INSERT INTO olimp_grupos (id, nome, subtitulo, filtro, ordem) VALUES
  ('SELETA', 'Seleta Educação', 'Olimpíadas da Seleta Educação', 'SERIE', 1),
  ('LITERATURA', 'Olimpíada de Literatura', 'Competições por obras, filmes e categorias', 'IDADE', 2),
  ('LIGMAT', 'LigMAT', 'Liga de Matemática', 'SERIE', 3),
  ('MANDACARU', 'Olimpíada Mandacaru de Matemática', 'Olimpíada de Matemática', 'SERIE', 4),
  ('OBF', 'Olimpíada Brasileira de Física', '1ª e 2ª fases', 'SERIE', 5);

UPDATE meta SET valor = '33' WHERE chave = 'schema_versao';

-- ---------- v34 ----------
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

-- ---------- v35 ----------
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

-- ---------- v36 ----------
-- v36: conteúdo da prova (pedido do Marinho em 17/12/2026). Antes de cada prova, o professor marca até onde do livro
-- do Poliedro vai cobrar, por série e frente. "ordem" é a posição do item na sequência do livro (cada subtópico conta
-- uma posição): por série e frente vale o professor mais atrasado (menor ordem). "rotulo" é o texto do item para o Excel.
CREATE TABLE conteudo_marcacoes (
  usuario_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  ano           INTEGER NOT NULL CHECK (ano BETWEEN 2026 AND 2100),
  bimestre      INTEGER NOT NULL CHECK (bimestre BETWEEN 1 AND 4),
  disciplina    TEXT NOT NULL,
  serie         INTEGER NOT NULL CHECK (serie IN (1,2,3)),
  frente        TEXT NOT NULL,
  item          TEXT NOT NULL,
  ordem         INTEGER NOT NULL CHECK (ordem BETWEEN 1 AND 999),
  rotulo        TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (usuario_id, ano, bimestre, disciplina, serie, frente)
);
CREATE INDEX idx_conteudo_periodo ON conteudo_marcacoes(ano, bimestre, disciplina, serie, frente);

UPDATE meta SET valor = '36' WHERE chave = 'schema_versao';

-- ---------- v37 ----------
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

-- ---------- v38 ----------
-- Sessão de observação ligada à sessão administrativa que a abriu.
ALTER TABLE portal_sessoes_aluno ADD COLUMN ghost_adm_hash TEXT;

UPDATE meta SET valor = '38' WHERE chave = 'schema_versao';

-- ---------- v39 ----------
-- v39: o Ideal Olímpico saiu do ATLAS (22/12/2026). O portal do aluno e o ADM das Olimpíadas têm servidor e banco
-- próprios (olimpico-api); aqui saem as tabelas que eram só dele. Dependentes primeiro.
-- Ficam: redacao_* (a lista de alunos da Redação continua aqui, atualizada pela ligação interna PonteOlimpico),
-- eventos, meta, sessoes e adm_lembretes. A coluna "portal" de sessoes e adm_lembretes continua, só com 'atlas'.
DROP TABLE IF EXISTS portal_pedidos;
DROP TABLE IF EXISTS portal_solicitacoes;
DROP TABLE IF EXISTS portal_lembretes;
DROP TABLE IF EXISTS portal_sessoes_aluno;
DROP TABLE IF EXISTS portal_codigos;
DROP TABLE IF EXISTS portal_config;
DROP TABLE IF EXISTS olimp_elegiveis;
DROP TABLE IF EXISTS olimp_competicoes;
DROP TABLE IF EXISTS olimp_olimpiadas;
DROP TABLE IF EXISTS olimp_grupos;
DROP TABLE IF EXISTS desempenho_gabaritos;
DROP TABLE IF EXISTS desempenho_documentos;
DROP TABLE IF EXISTS alunos;

-- Sessões e lembretes do ADM abertos em idealolimpico.com.br deixam de existir aqui.
DELETE FROM sessoes WHERE portal = 'olimpiadas';
DELETE FROM adm_lembretes WHERE portal = 'olimpiadas';

UPDATE meta SET valor = '39' WHERE chave = 'schema_versao';

-- ---------- v40 ----------
CREATE TABLE horario_turmas (
  id INTEGER PRIMARY KEY,
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2027 AND 2100),
  unidade TEXT NOT NULL CHECK (unidade IN ('BC','AM','CN')),
  segmento TEXT NOT NULL CHECK (segmento IN ('EF2','EM')),
  serie INTEGER NOT NULL CHECK (serie BETWEEN 1 AND 9),
  codigo TEXT NOT NULL,
  conta_ch INTEGER NOT NULL DEFAULT 0 CHECK (conta_ch IN (0,1)),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)),
  UNIQUE (ano, unidade, codigo)
);
CREATE TABLE horario_aulas (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  turma_id INTEGER NOT NULL REFERENCES horario_turmas(id),
  aulas INTEGER NOT NULL CHECK (aulas BETWEEN 1 AND 40),
  PRIMARY KEY (usuario_id, turma_id)
);
CREATE INDEX idx_horario_aulas_turma ON horario_aulas (turma_id);

-- Turmas prováveis de 2027 (lista de 22/12/2026). conta_ch = entra na CH (só MED e REG do Médio).
INSERT INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch) VALUES
 (2027,'BC','EF2',6,'6EFA',0),
 (2027,'BC','EF2',6,'6EFB',0),
 (2027,'BC','EF2',6,'6EFC',0),
 (2027,'BC','EF2',7,'7EFA',0),
 (2027,'BC','EF2',7,'7EFB',0),
 (2027,'BC','EF2',7,'7EFC',0),
 (2027,'BC','EF2',7,'7EFD',0),
 (2027,'BC','EF2',8,'8EFA',0),
 (2027,'BC','EF2',8,'8EFB',0),
 (2027,'BC','EF2',8,'8EFC',0),
 (2027,'BC','EF2',9,'9EFA',0),
 (2027,'BC','EF2',9,'9MED',0),
 (2027,'BC','EF2',9,'9MIL',0),
 (2027,'BC','EM',1,'1EMA',1),
 (2027,'BC','EM',1,'1EMB',1),
 (2027,'BC','EM',1,'1MIL',0),
 (2027,'BC','EM',1,'1MED',1),
 (2027,'BC','EM',2,'2EMA',1),
 (2027,'BC','EM',2,'2MIL',0),
 (2027,'BC','EM',2,'2MED',1),
 (2027,'BC','EM',3,'3EMA',1),
 (2027,'BC','EM',3,'3EMB',1),
 (2027,'BC','EM',3,'3U',0),
 (2027,'BC','EM',3,'3MED',1),
 (2027,'BC','EM',3,'3AFACIA',0),
 (2027,'BC','EM',3,'3ITAIME',0),
 (2027,'AM','EF2',6,'6EFA',0),
 (2027,'AM','EF2',7,'7EFA',0),
 (2027,'AM','EF2',8,'8EFA',0),
 (2027,'AM','EF2',9,'9EFA',0),
 (2027,'AM','EF2',9,'9MIL',0),
 (2027,'AM','EM',1,'1EMA',1),
 (2027,'AM','EM',1,'1MIL',0),
 (2027,'AM','EM',2,'2EMA',1),
 (2027,'AM','EM',2,'2MIL',0),
 (2027,'AM','EM',3,'3AFACIA',0),
 (2027,'AM','EM',3,'3EMA',1),
 (2027,'CN','EF2',6,'6EFA',0),
 (2027,'CN','EF2',6,'6EFB',0),
 (2027,'CN','EF2',7,'7EFA',0),
 (2027,'CN','EF2',8,'8EFA',0),
 (2027,'CN','EF2',9,'9EFA',0),
 (2027,'CN','EF2',9,'9MIL',0),
 (2027,'CN','EM',1,'1EMA',1),
 (2027,'CN','EM',1,'1MIL',0),
 (2027,'CN','EM',1,'1MED',1),
 (2027,'CN','EM',2,'2EMA',1),
 (2027,'CN','EM',2,'2MIL',0),
 (2027,'CN','EM',2,'2MED',1),
 (2027,'CN','EM',3,'3MED',1),
 (2027,'CN','EM',3,'3EMA',1),
 (2027,'CN','EM',3,'3AFACIA',0);

UPDATE meta SET valor = '40' WHERE chave = 'schema_versao';

-- ---------- v41 ----------
-- v41: coordenador por tipo de turma (22/12/2026). No Ensino Médio, uma coordenação pode cuidar só das turmas MED e MIL
-- e outra só das REG (VEST). Guarda os tipos separados por vírgula (MED, MIL, REG); vazio = todas as turmas da série.
ALTER TABLE coordenadores ADD COLUMN turmas TEXT NOT NULL DEFAULT '';

UPDATE meta SET valor = '41' WHERE chave = 'schema_versao';

-- ---------- v42 ----------
CREATE TABLE horario_aulas_v42 (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  turma_id INTEGER NOT NULL REFERENCES horario_turmas(id),
  materia TEXT NOT NULL,
  aulas INTEGER NOT NULL CHECK (aulas BETWEEN 1 AND 40),
  PRIMARY KEY (usuario_id, turma_id, materia)
);
INSERT INTO horario_aulas_v42 (usuario_id, turma_id, materia, aulas)
SELECT a.usuario_id, a.turma_id,
  CASE WHEN u.disciplina IS NULL THEN 'Redação'
       WHEN t.segmento = 'EF2' AND t.serie <= 8 AND u.disciplina IN ('Biologia','Física','Química') THEN 'Ciências'
       WHEN t.segmento = 'EF2' AND u.disciplina = 'Literatura' THEN 'Português'
       ELSE u.disciplina END, a.aulas
FROM horario_aulas a JOIN usuarios u ON u.id = a.usuario_id JOIN horario_turmas t ON t.id = a.turma_id;
DROP TABLE horario_aulas;
ALTER TABLE horario_aulas_v42 RENAME TO horario_aulas;
CREATE INDEX idx_horario_aulas_turma ON horario_aulas (turma_id);

UPDATE meta SET valor = '42' WHERE chave = 'schema_versao';

-- ---------- v43 ----------
-- v43: 1MIL, 2MIL e 3EIXO passam a contar na CH, porque fazem provas no modelo ENEM (22/12/2026).
UPDATE horario_turmas SET conta_ch = 1 WHERE ano = 2027 AND codigo IN ('1MIL','2MIL');
INSERT OR IGNORE INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch) VALUES (2027,'BC','EM',3,'3EIXO',1);

UPDATE meta SET valor = '43' WHERE chave = 'schema_versao';

-- ---------- v44 ----------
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

-- ---------- v45 ----------
-- v45: CH por série do Médio, editada pelo ADM em admin-ch.html (26/12/2026). Sem linha, vale o padrão de horarios.js.
-- materias = {"Matemática":5,"Física":null}: aulas por semana; null = disciplina ainda sem CH.
CREATE TABLE horario_matrizes (
  ano INTEGER NOT NULL CHECK (ano BETWEEN 2027 AND 2100),
  grupo TEXT NOT NULL,
  materias TEXT NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1,
  salva_em TEXT NOT NULL,
  PRIMARY KEY (ano, grupo)
);

UPDATE meta SET valor = '45' WHERE chave = 'schema_versao';

-- ---------- v46 ----------
-- v46: tipos de prova de 2027 (27/12/2026, decisões do Marinho). Só acrescenta colunas; as provas que já existem ficam iguais.
-- formato: '' = simulado (particular ou ENEM), 'SEMANAL' = prova semanal, 'PROPRIA' = outro simulado (EPCAR, FUVEST, Complementar...).
-- tambem: outras turmas que fazem a MESMA prova, separadas por vírgula (ex.: tipo 'REG' e tambem 'MED').
-- travada: ENEM = 45 questões por área; nos demais = a quantidade de cada disciplina não muda.
ALTER TABLE provas ADD COLUMN formato TEXT NOT NULL DEFAULT '' CHECK (formato IN ('','SEMANAL','PROPRIA'));
ALTER TABLE provas ADD COLUMN nome_prova TEXT NOT NULL DEFAULT '';
ALTER TABLE provas ADD COLUMN chamada INTEGER NOT NULL DEFAULT 1 CHECK (chamada IN (1,2));
ALTER TABLE provas ADD COLUMN tambem TEXT NOT NULL DEFAULT '';
ALTER TABLE provas ADD COLUMN travada INTEGER NOT NULL DEFAULT 0 CHECK (travada IN (0,1));

UPDATE meta SET valor = '46' WHERE chave = 'schema_versao';

-- ---------- v47 ----------
-- v47: fluxo de preparo das provas (28/12/2026). Só acrescenta uma coluna.
-- fluxo: dias de cada etapa do preparo e a folga depois dela, em JSON (fluxo.js). Vazio = padrão do tipo de prova.
ALTER TABLE provas ADD COLUMN fluxo TEXT NOT NULL DEFAULT '';

UPDATE meta SET valor = '47' WHERE chave = 'schema_versao';
