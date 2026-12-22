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
