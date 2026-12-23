// Ciências e laboratórios (23/12/2026): valem no cadastro, na Coordenação e nos Horários, nunca no banco de questões. Dados fictícios.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import('../worker.js')).default;
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
db.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/schema.sql', 'utf8'));
const results = [];
function ok(name, cond, extra = '') { results.push([cond ? 'OK' : 'FALHOU', name, String(extra)]); }
function stmt(sql, args = []) {
  return { bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }) };
}
const env = { DB: { prepare: sql => stmt(sql), batch: async ops => Promise.all(ops.map(x => x.run())) },
  ADMIN_EMAIL: 'adm@example.com', EMAIL: { send: async () => {} }, ATLAS_LOGIN_SECRET: 'segredo-ficticio', ATLAS_HOJE_TESTE: '2026-11-13' };
function sessao(token, tipo, email, id = null) {
  db.prepare("INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, '2099-01-01T00:00:00Z', 'atlas')")
    .run(createHash('sha256').update(token).digest('hex'), tipo, email, id);
}
sessao('adm-token', 'adm', 'adm@example.com');
async function api(path, method = 'GET', body, token = 'adm-token') {
  const headers = { Origin: 'https://atlas.provasideal.com.br', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const r = await worker.fetch(new Request('https://atlas-api.example' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
const NOVAS = ['Ciências', 'Laboratório de Física', 'Laboratório de Química'];
let r = await api('/api/adm/pessoas');
ok('o cadastro oferece as três', NOVAS.every(d => r.data.disciplinas_pessoa.includes(d)), r.data.disciplinas_pessoa);
ok('o banco de questões continua com 13', r.data.disciplinas.length === 13 && NOVAS.every(d => !r.data.disciplinas.includes(d)));
const id = {};
for (const [k, d] of [['clara', NOVAS[0]], ['luis', NOVAS[1]], ['vera', NOVAS[2]]]) {
  r = await api('/api/adm/pessoas', 'POST', { nome: k + ' Exemplo', email: k + '.exemplo', banco: { tipo: 'professor', disciplina: d, classificador: true }, carga_horaria: 0 });
  id[k] = r.data.id; const p = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id[k] ?? -1);
  ok('cadastra ' + d + ', sem classificar', r.status === 200 && p.disciplina === d && p.classificador === 0 && p.carga_horaria === 0, r.data.error);
}
r = await api('/api/adm/horarios');
const t = (u, c) => r.data.turmas.find(x => x.unidade === u && x.codigo === c).id, sexto = t('BC', '6EFA'), nono = t('BC', '9EFA');
const aula = (u, turma_id, aulas) => api('/api/adm/horarios/aulas', 'PUT', { usuario_id: u, turma_id, aulas });
r = await aula(id.clara, sexto, 3); ok('Ciências entra sozinha no 6º ano', r.data.professores?.find(p => p.id === id.clara).aulas[0]?.materia === 'Ciências', r.data.error);
r = await aula(id.clara, sexto, 4); ok('Ciências: máximo 3 aulas', r.status === 400);
r = await aula(id.clara, nono, 2); ok('no 9º não há Ciências', r.status === 400);
r = await aula(id.luis, nono, 1); ok('laboratório entra sozinho no 9º', r.data.professores?.find(p => p.id === id.luis).aulas[0]?.materia === 'Laboratório Física/Química', r.data.error);
r = await api('/api/login/codigo', 'POST', { email: 'clara.exemplo@grupoideal.com.br' }, 'x'); ok('login: avisa que é só horários', r.status === 403 && /horários/.test(r.data.error), r.status + ' ' + r.data.error);
sessao('clara', 'usuario', 'clara.exemplo@grupoideal.com.br', id.clara);
r = await api('/api/itens', 'GET', undefined, 'clara'); ok('não abre o banco de questões', r.status === 403, r.status);
r = await api('/api/adm/supervisor', 'POST', { disciplina: 'Ciências', usuario_id: id.clara }); ok('Ciências não tem Professor Revisor', r.status === 400);
r = await api('/api/adm/ver-como'); ok('fora do modo ghost', !r.data.pessoas.some(p => Object.values(id).includes(p.id)));
db.prepare("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie, turmas) VALUES (?, 'BC', 'EF2', '6º ano', '')").run(id.clara);
r = await api('/api/login/sessao', 'GET', undefined, 'clara'); ok('se também coordena, vai à Coordenação', r.status === 200 && r.data.usuario.disciplina === null && r.data.usuario.coordenador === true, JSON.stringify(r.data));
r = await api('/api/coordenacao/professores', 'POST', { nome: 'Nova Pessoa', email: 'nova.pessoa', disciplina: 'Ciências', aulas: [{ turma_id: sexto, materia: 'Ciências', aulas: 3 }] }, 'clara'); ok('a Coordenação inclui professor de Ciências', r.status === 200, r.data.error);
r = await api('/api/adm/pessoas/previa', 'POST', { pessoas: [{ nome: 'Pela Planilha', email: 'pela.planilha', disciplina: 'ciencias' }, { nome: 'Outra Planilha', email: 'outra.planilha', disciplina: 'Ciências', funcao: 'SUPERVISOR' }] });
const previa = JSON.stringify(r.data); ok('a planilha aceita Ciências e recusa revisor dela', r.status === 200 && !/desconhecida/.test(previa) && /não tem Professor Revisor/.test(previa), previa.slice(0, 300));
for (const x of results) console.log(x.join(' · '));
const f = results.filter(x => x[0] !== 'OK').length;
console.log(f ? f + ' falha(s)' : 'TODOS OS TESTES PASSARAM');
process.exit(f ? 1 : 0);
