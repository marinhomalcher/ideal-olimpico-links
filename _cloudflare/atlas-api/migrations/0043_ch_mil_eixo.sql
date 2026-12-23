-- v43: 1MIL, 2MIL, 9MIL e 3EIXO passam a contar na CH, porque fazem provas no modelo ENEM (22/12/2026).
UPDATE horario_turmas SET conta_ch = 1 WHERE ano = 2027 AND codigo IN ('1MIL','2MIL','9MIL');
INSERT OR IGNORE INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch) VALUES (2027,'BC','EM',3,'3EIXO',1);

UPDATE meta SET valor = '43' WHERE chave = 'schema_versao';
