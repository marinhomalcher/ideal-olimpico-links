// Área da Coordenação: acesso no recesso, limites de cada coordenador, inclusão de professor e telas. Dados fictícios.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/';
const PDFJS = S + 'pdfjs/package/build/';
const worker = (await import('../worker.js')).default;
const { r2Rigoroso } = await import('./r2-cloudflare.mjs');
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
const objetos = new Map();
const env = {
  DB: { prepare: sql => stmt(sql), batch: async ops => Promise.all(ops.map(x => x.run())) },
  ATLAS_LOGIN_SECRET: 'x'.repeat(40), EMAIL: { send: async () => ({ messageId: '1' }) },
  ADMIN_EMAIL: 'adm@example.com', ATLAS_HOJE_TESTE: '2026-12-28', ATLAS_MANUTENCAO: '1',
  IMAGENS: r2Rigoroso(objetos)
};
function sessao(token, tipo, email, id = null) {
  db.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, \'atlas\')')
    .run(createHash('sha256').update(token).digest('hex'), tipo, email, id, '2099-01-01T00:00:00Z');
}
sessao('adm-token', 'adm', 'adm@example.com');
async function api(path, method = 'GET', body, token = 'adm-token', contentType = 'application/json') {
  const headers = { Origin: 'https://atlas.provasideal.com.br', Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = contentType;
  if (Buffer.isBuffer(body)) headers['Content-Length'] = String(body.length);   /* como o navegador faz */
  const request = new Request('https://atlas-api.example' + path, {
    method, headers, body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : body
  });
  const response = await worker.fetch(request, env, { waitUntil() {} });
  return { status: response.status, data: response.headers.get('Content-Type')?.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()), headers: response.headers };
}

// ---------- servidor local das telas e navegador ----------
const atlas = repo + 'atlas/';
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.slice(1);
  if (!/^[a-z0-9.-]+$/i.test(name) || !fs.existsSync(atlas + name)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html; charset=utf-8' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.json') ? 'application/json' : name.endsWith('.css') ? 'text/css' : 'image/png');
  res.end(fs.readFileSync(atlas + name));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/**', route => {
  const nome = new URL(route.request().url()).pathname.split('/').pop();
  let body = fs.readFileSync(PDFJS + nome);
  route.fulfill({ status: 200, headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }, body });
});
await page.route('https://accounts.google.com/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}' }));
await page.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => {
  const req = route.request(), u = new URL(req.url()), type = req.headers()['content-type'], body = req.postDataBuffer();
  const token = (req.headers()['authorization'] || '').replace(/^Bearer /i, '');
  const result = await api(u.pathname + u.search, req.method(), body && type === 'application/json' ? JSON.parse(body.toString()) : body || undefined, token, type || 'application/json');
  await route.fulfill({ status: result.status, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Content-Type': result.headers.get('Content-Type') || 'application/json' }, body: Buffer.isBuffer(result.data) ? result.data : JSON.stringify(result.data) });
});

let r;
const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
const pessoa = (nome, email, disc = null) => run("INSERT INTO usuarios (nome, email, disciplina, papel, ativo) VALUES (?, ?, ?, 'professor', 1)", nome, email + '@grupoideal.com.br', disc);
const coord = pessoa('Cora Exemplo', 'cora'), coordEf = pessoa('Edu Exemplo', 'edu'), ana = pessoa('Ana Prado', 'ana.prado', 'Matemática'), bruno = pessoa('Bruno Reis', 'bruno.reis', 'Português'), davi = pessoa('Davi Lopes', 'davi.lopes', 'Química');
for (const s of ['1ª Série', '2ª Série', '3ª Série']) run("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie, turmas) VALUES (?, 'BC', 'EM', ?, 'MED,MIL')", coord, s);
run("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie) VALUES (?, 'BC', 'EF2', '6º ano')", coordEf);
const coordEf9 = pessoa('Ivo Exemplo', 'ivo'); run("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie) VALUES (?, 'BC', 'EF2', '9º ano')", coordEf9);
const coordReg = pessoa('Rê Exemplo', 're'); for (const s of ['1ª Série', '3ª Série']) run("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie, turmas) VALUES (?, 'BC', 'EM', ?, 'REG')", coordReg, s);
db.exec('DELETE FROM horario_aulas; DELETE FROM horario_turmas');
const turma = (u, seg, serie, cod) => run('INSERT INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch, ativa) VALUES (2027, ?, ?, ?, ?, 1, 1)', u, seg, serie, cod);
const med1 = turma('BC', 'EM', 1, '1MED'), med2 = turma('BC', 'EM', 2, '2MED'), mil1 = turma('BC', 'EM', 1, '1MIL'), afa = turma('BC', 'EM', 3, '3AFACIA'), ux = turma('BC', 'EM', 3, '3U'),
  reg = turma('BC', 'EM', 1, '1EMA'), am = turma('AM', 'EM', 1, '1MED'), ef6 = turma('BC', 'EF2', 6, '6EFA'), ef9 = turma('BC', 'EF2', 9, '9MIL');
run("INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, 'Matemática', 4)", ana, med1);
run("INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, 'Matemática', 5)", ana, reg);
sessao('coord-t', 'usuario', 'cora@grupoideal.com.br', coord); sessao('ef-t', 'usuario', 'edu@grupoideal.com.br', coordEf); sessao('ef9-t', 'usuario', 'ivo@grupoideal.com.br', coordEf9); sessao('prof-t', 'usuario', 'ana.prado@grupoideal.com.br', ana);
const C = (p, m, b, t = 'coord-t') => api('/api/coordenacao' + p, m, b, t);

// ---------- quem entra ----------
r = await api('/api/login/sessao', 'GET', undefined, 'coord-t'); ok('coordenador entra no recesso', r.status === 200 && r.data.usuario.coordenador === true, JSON.stringify(r.data));
r = await api('/api/login/sessao', 'GET', undefined, 'prof-t'); ok('professor continua fora no recesso', r.status === 423, r.status);
r = await api('/api/itens', 'GET', undefined, 'coord-t'); ok('coordenador não vê o banco de questões', r.status === 403 || r.status === 423, r.status);
r = await C('', 'GET', undefined, 'prof-t'); ok('quem não é coordenador é recusado', r.status === 403, r.status);
r = await C('', 'GET', undefined, 'nada'); ok('sem login é recusado', r.status === 401, r.status);
r = await api('/api/adm/horarios', 'GET', undefined, 'coord-t'); ok('coordenador não entra no ADM', r.status === 401 || r.status === 403, r.status);
// Para a Coordenação não fecha no recesso nem em julho; só na manutenção de verdade ("2").
for (const [dia, man, quer] of [['2026-07-10', '0', 200], ['2026-07-10', '1', 200], ['2026-12-28', '0', 200], ['2027-01-02', '1', 200], ['2026-10-05', '1', 200], ['2026-10-05', '2', 423]]) {
  env.ATLAS_HOJE_TESTE = dia; env.ATLAS_MANUTENCAO = man; db.exec('DELETE FROM login_rate_limits');
  const s = await api('/api/login/sessao', 'GET', undefined, 'coord-t'), c = await C('', 'GET'), l = await api('/api/login/codigo', 'POST', { email: 'cora@grupoideal.com.br' }), p = await api('/api/login/sessao', 'GET', undefined, 'prof-t');
  ok('Coordenação ' + (quer === 200 ? 'aberta' : 'fechada') + ' em ' + dia + ' (chave ' + man + '), professor fechado', s.status === quer && c.status === quer && l.status === quer && p.status === 423, [s.status, c.status, l.status, p.status].join());
}
ok('na manutenção a mensagem diz manutenção', (await C('', 'GET')).data.error.includes('em manutenção'));
env.ATLAS_HOJE_TESTE = '2026-12-28'; env.ATLAS_MANUTENCAO = '1';

// ---------- o que vê ----------
r = await C('', 'GET'); const ids = r.data.turmas.map(t => t.id).sort((a, b) => a - b).join();
ok('vê só MED, MIL e as sem tipo da unidade, mais a 9MIL do Fundamental', ids === [med1, med2, mil1, afa, ux, ef9].sort((a, b) => a - b).join(), ids);
const pa = r.data.professores.find(p => p.id === ana);
ok('aulas de outra coordenação só como total', pa.aulas.length === 1 && pa.total === 9 && pa.outras === 5 && !JSON.stringify(r.data).includes('1EMA'), JSON.stringify(pa));
ok('a CH não vai para o coordenador', !('carga_horaria' in pa) && !('ch_horarios' in pa));
r = await C('', 'GET', undefined, 'ef9-t'); ok('a coordenação do 9º ano não vê a 9MIL (é da Marcilene)', !r.data.turmas.some(t => t.id === ef9), JSON.stringify(r.data.turmas?.map(t => t.codigo)));
r = await C('', 'GET', undefined, 'ef-t'); ok('coordenação do 6º ano vê só o 6º ano', r.data.turmas.length === 1 && r.data.turmas[0].id === ef6);

sessao('reg-t', 'usuario', 're@grupoideal.com.br', coordReg);
r = await C('', 'GET', undefined, 'reg-t'); ok('coordenação só de REG não vê a 3U', r.data.turmas.map(t => t.codigo).join() === '1EMA', JSON.stringify(r.data.turmas?.map(t => t.codigo)));
r = await C('/turmas/' + ux, 'PUT', { ativa: false }, 'reg-t'); ok('nem mexe nela', r.status === 403, r.status);

// ---------- aulas ----------
const put = (usuario_id, aulas, t) => C('/aulas', 'PUT', { usuario_id, aulas }, t);
const linhas = id => db.prepare('SELECT turma_id, materia, aulas FROM horario_aulas WHERE usuario_id = ? ORDER BY turma_id').all(id);
for (const [nome, t] of [['de outro tipo', reg], ['de outra unidade', am], ['de outro segmento', ef6], ['inexistente', 9999]]) { r = await put(bruno, [{ turma_id: t, materia: 'Português', aulas: 2 }]); ok('recusa turma ' + nome, r.status === 403, r.status); }
for (const n of [0, -1, 1.5, 11, 'x']) { r = await put(bruno, [{ turma_id: med1, materia: 'Português', aulas: n }]); ok('recusa número de aulas ' + n, r.status === 400, r.status); }
for (const m of ['Culinária', 'constructor', '']) { r = await put(bruno, [{ turma_id: med1, materia: m, aulas: 1 }]); ok('recusa matéria "' + m + '"', r.status === 400, r.status); }
r = await put(bruno, [{ turma_id: med1, materia: 'Português', aulas: 2 }, { turma_id: med1, materia: 'Português', aulas: 3 }]); ok('recusa repetida na mesma turma', r.status === 400);
r = await put(coord, []); ok('só professores podem receber aulas', r.status === 404, r.status);
ok('nada recusado foi gravado', linhas(bruno).length === 0);
r = await put(ana, [{ turma_id: med1, materia: 'Matemática', aulas: 3 }, { turma_id: med2, materia: 'Matemática', aulas: 6 }]);
ok('grava várias turmas e não toca nas de outra coordenação', r.status === 200 && linhas(ana).map(x => x.turma_id + ':' + x.aulas).join() === [med1 + ':3', med2 + ':6', reg + ':5'].join(), JSON.stringify(linhas(ana)));
ok('a CH do professor não muda', db.prepare('SELECT carga_horaria c FROM usuarios WHERE id = ?').get(ana).c === null);
r = await api('/api/adm/horarios'); ok('o ADM vê o lançamento na aba Horários', r.data.professores.find(p => p.id === ana).total === 14);
ok('fica registrado quem mudou', db.prepare("SELECT usuario_id u FROM eventos WHERE acao = 'coordenacao_aulas'").get().u === coord);
r = await put(ana, []); ok('esvaziar tira só das turmas dele', linhas(ana).length === 1 && linhas(ana)[0].turma_id === reg);

// ---------- turmas ----------
const nt = (codigo, mais = {}, t) => C('/turmas', 'POST', { unidade: 'BC', segmento: 'EM', codigo, conta_ch: true, ...mais }, t);
const cod = c => db.prepare("SELECT * FROM horario_turmas WHERE unidade = 'BC' AND codigo = ?").get(c);
r = await nt('2mil'); ok('cria turma da sua coordenação', r.status === 200 && cod('2MIL').conta_ch === 1 && r.data.turmas.some(t => t.codigo === '2MIL'), JSON.stringify(r.data).slice(0, 150));
r = await nt('2MIL'); ok('turma repetida é recusada', r.status === 409);
for (const [nome, c, x] of [['de outro tipo', '1EMZ', {}], ['de outra unidade', '1MED2', { unidade: 'AM' }], ['de outro segmento', '6EFZ', { segmento: 'EF2' }]]) { r = await nt(c, x); ok('não cria turma ' + nome, r.status === 403 && !cod(c), r.status); }
r = await C('/turmas/' + reg, 'PUT', { ativa: false }); ok('não altera turma alheia', r.status === 403 && cod('1EMA').ativa === 1);
r = await C('/turmas/' + ef6, 'PUT', { conta_ch: true }, 'ef-t'); ok('o coordenador não muda nem recebe a marca da CH', r.status === 200 && !JSON.stringify(r.data).includes('conta_ch') && db.prepare('SELECT conta_ch c FROM horario_turmas WHERE id = ?').get(ef6).c === 1);
const mil2 = cod('2MIL').id; await put(ana, [{ turma_id: mil2, materia: 'Matemática', aulas: 2 }]);
r = await C('/turmas/' + mil2, 'PUT', { ativa: false }); ok('turma com professor não é desativada', r.status === 409 && cod('2MIL').ativa === 1);
await put(ana, []); r = await C('/turmas/' + mil2, 'PUT', { ativa: false, conta_ch: false });
ok('desativa, some dos lançamentos e pode ser reativada', r.status === 200 && r.data.desativadas.length === 1 && !r.data.turmas.some(t => t.id === mil2) && (await put(ana, [{ turma_id: mil2, materia: 'Matemática', aulas: 2 }])).status === 403);

// ---------- incluir ----------
const post = b => C('/professores', 'POST', b);
const conta = () => db.prepare('SELECT COUNT(*) n FROM usuarios').get().n; const antes = conta();
r = await post({ nome: 'Elisa Moura', email: 'elisa@fora.com', disciplina: 'Biologia', aulas: [] }); ok('recusa e-mail de fora', r.status === 400);
r = await post({ nome: 'Elisa Moura', email: 'elisa.moura', disciplina: 'Magia', aulas: [] }); ok('recusa disciplina desconhecida', r.status === 400);
r = await post({ nome: 'Elisa Moura', email: 'elisa.moura', disciplina: 'Biologia', aulas: [{ turma_id: am, materia: 'Biologia', aulas: 2 }] }); ok('turma alheia não deixa cadastro pela metade', r.status === 403 && conta() === antes);
r = await post({ nome: 'Outra Ana', email: 'ANA.PRADO@grupoideal.com.br', disciplina: 'Biologia', aulas: [] }); ok('e-mail que já existe avisa quem é', r.status === 409 && r.data.existente === ana, JSON.stringify(r.data));
r = await post({ nome: 'Elisa Moura', email: 'elisa.moura', disciplina: 'Biologia', aulas: [{ turma_id: med1, materia: 'Biologia', aulas: 3 }], papel: 'supervisor', coordenacao: [{ unidade: 'AM', segmento: 'EM', serie: '1ª Série' }], banco: { tipo: 'digitador' } });
const elisa = db.prepare("SELECT * FROM usuarios WHERE email = 'elisa.moura@grupoideal.com.br'").get();
ok('inclui como professor comum, com a turma', r.status === 200 && elisa.papel === 'professor' && elisa.disciplina === 'Biologia' && !elisa.digitador && linhas(elisa.id).length === 1, JSON.stringify(r.data).slice(0, 200));
ok('não dá outra função pelo pedido', !db.prepare('SELECT 1 FROM coordenadores WHERE usuario_id = ?').get(elisa.id));
r = await post({ nome: 'Rita Lima', email: 'rita.lima', disciplina: 'Redação', aulas: [] }); ok('inclui professor de Redação', r.status === 200 && r.data.professores.some(p => p.nome === 'Rita Lima' && p.disciplina === 'Redação'), JSON.stringify(r.data).slice(0, 200));

// ---------- modo ghost ----------
r = await api('/api/adm/ver-como'); ok('coordenador aparece no modo ghost', r.data.pessoas.find(p => p.id === coord)?.funcoes.join() === 'coordenacao');
r = await api('/api/adm/ver-como', 'POST', { usuario_id: coord, funcao: 'coordenacao' }); const ghost = r.data;
r = await C('', 'GET', undefined, ghost.token); ok('modo ghost abre a área', r.status === 200 && r.data.turmas.length >= 5, r.status);
r = await put(davi, [{ turma_id: med1, materia: 'Química', aulas: 2 }], ghost.token); ok('modo ghost não grava', r.status >= 400 && linhas(davi).length === 0, r.status);

// ---------- coordenador da 3EIXO, que também é professor ----------
const theo = pessoa('Theo Exemplo', 'theo', 'Matemática'), eixo = turma('BC', 'EM', 3, '3EIXO');
run("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie, turmas) VALUES (?, 'BC', 'EM', '3ª Série', 'EIXO')", theo);
sessao('theo-t', 'usuario', 'theo@grupoideal.com.br', theo);
r = await C('', 'GET', undefined, 'theo-t'); ok('coordenador da 3EIXO vê só a 3EIXO', r.status === 200 && r.data.turmas.map(t => t.codigo).join() === '3EIXO', JSON.stringify(r.data.turmas?.map(t => t.codigo)));
for (const [t, q] of [['coord-t', 'MED/MIL'], ['reg-t', 'REG']]) { const x = await C('', 'GET', undefined, t); ok('a coordenação ' + q + ' não vê a 3EIXO', x.status === 200 && !x.data.turmas.some(y => y.id === eixo)); }
r = await C('/aulas', 'PUT', { usuario_id: theo, aulas: [{ turma_id: eixo, materia: 'Matemática', aulas: 3 }] }, 'theo-t'); ok('lança aulas na 3EIXO, até as dele', r.status === 200 && linhas(theo).length === 1, r.status);
r = await C('/aulas', 'PUT', { usuario_id: theo, aulas: [{ turma_id: med1, materia: 'Matemática', aulas: 3 }] }, 'theo-t'); ok('não lança em turma de outra coordenação', r.status === 403, r.status);
r = await C('/professores', 'POST', { nome: 'Nina Exemplo', email: 'nina', disciplina: 'Física', aulas: [{ turma_id: eixo, materia: 'Física', aulas: 2 }] }, 'theo-t'); ok('inclui professor como os outros', r.status === 200, JSON.stringify(r.data).slice(0, 120));
r = await C('/aulas', 'PUT', { usuario_id: theo, aulas: [] }, 'theo-t');
r = await C('/turmas/' + eixo, 'PUT', { ativa: true }, 'theo-t'); ok('altera a própria turma', r.status === 200);
r = await C('/turmas', 'POST', { unidade: 'BC', segmento: 'EM', codigo: '3EIXOB' }, 'theo-t'); ok('cria turma EIXO, que conta na CH', r.status === 200 && cod('3EIXOB').conta_ch === 1, r.status);

// ---------- entrada automática (sem cartão da Redação) ----------
const irPara = async (token, cartao) => {
  const p = await browser.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => { const q = route.request(), u = new URL(q.url()), x = await api(u.pathname + u.search, q.method(), undefined, (q.headers().authorization || '').slice(7)); await route.fulfill({ status: x.status, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' }, contentType: 'application/json', body: JSON.stringify(x.data) }); });
  await p.goto(base + '/index.html'); await p.evaluate(t => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: t, expira_em: '2099-01-01T00:00:00Z' })), token);
  await p.goto(base + '/index.html'); await p.waitForSelector('.sessao-ativa'); await p.click(`[data-role="${cartao}"]`); await p.waitForURL(/(redacao|coordenacao|professor[a-z-]*|supervisor)\.html/); return p;
};
const rita = db.prepare("SELECT id FROM usuarios WHERE email = 'rita.lima@grupoideal.com.br'").get().id, lia = pessoa('Lia Exemplo', 'lia', 'Português');
db.prepare("INSERT INTO redacao_equipe (usuario_id, funcao, ativo, professor, digitalizador) VALUES (?, 'professor', 1, 1, 0)").run(lia);
sessao('rita-t', 'usuario', 'rita.lima@grupoideal.com.br', rita); sessao('lia-t', 'usuario', 'lia@grupoideal.com.br', lia); sessao('bruno-t', 'usuario', 'bruno.reis@grupoideal.com.br', bruno);
env.ATLAS_HOJE_TESTE = '2027-02-10'; env.ATLAS_MANUTENCAO = '0';
let q = await irPara('rita-t', 'Professor'); ok('só Redação: Professor leva à tela da Redação', q.url().endsWith('/redacao.html'), q.url()); await q.close();
q = await irPara('rita-t', 'Supervisor'); ok('só Redação: Professor Revisor também leva à Redação', q.url().endsWith('/redacao.html'), q.url()); await q.close();
q = await irPara('bruno-t', 'Professor'); ok('professor comum vai para a tela de professor, sem Redação no menu', /professor/.test(q.url()) && !await q.$('#aba-redacao'), q.url()); await q.close();
q = await irPara('coord-t', 'Professor'); ok('só coordenador: Professor leva à Coordenação', q.url().endsWith('/coordenacao.html'), q.url()); await q.close();
q = await irPara('lia-t', 'Professor'); await q.waitForSelector('#aba-redacao'); ok('quem tem as duas funções acha a Redação no menu', /professor/.test(q.url())); await q.close();
env.ATLAS_HOJE_TESTE = '2026-12-20'; env.ATLAS_MANUTENCAO = '1';
q = await irPara('lia-t', 'Professor'); ok('com o ATLAS fechado, quem tem as duas vai direto à Redação', q.url().endsWith('/redacao.html'), q.url()); await q.close();
env.ATLAS_HOJE_TESTE = '2026-12-28';

// ---------- manutenção de verdade: a Coordenação também vê fechado ----------
env.ATLAS_MANUTENCAO = '2';
{ const p = await browser.newPage(); await p.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => { const x = await api(new URL(route.request().url()).pathname); await route.fulfill({ status: x.status, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(x.data) }); });
  await p.goto(base + '/index.html'); await p.waitForSelector('#aviso-manutencao:not([hidden])'); await p.click('[data-role="Coordenação"]'); const tx = await p.textContent('#atlas-ferias'); ok('tela de manutenção para a Coordenação', tx.includes('MANUTENÇÃO') && !tx.includes('RECESSO'), tx); await p.close(); }
env.ATLAS_MANUTENCAO = '1';

{ const p = await irPara('theo-t', 'Coordenação'); await p.waitForSelector('#lista tr'); ok('quem é professor e coordenador entra pelo cartão Coordenação', p.url().endsWith('/coordenacao.html') && (await p.textContent('#turmas')).includes('3EIXO')); await p.setViewportSize({ width: 1280, height: 900 }); await p.screenshot({ path: S + 'coord-10-eixo.png' }); await p.close(); }

// ---------- telas ----------
run("INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, 'Matemática', 5)", ana, med1);
await page.goto(base + '/index.html'); await page.waitForSelector('#aviso-manutencao:not([hidden])'); await page.waitForTimeout(300);
await page.screenshot({ path: S + 'coord-1-inicio.png', fullPage: true });
await page.click('[data-role="Coordenação"]'); ok('no recesso o cartão pede o e-mail', (await page.textContent('#dialogTitle')) === 'Acesso da Coordenação' && await page.isVisible('#email')); await page.click('.close');
await page.click('[data-role="Professor"]'); ok('no recesso o Professor lê que o acesso está restrito', (await page.textContent('#login-status')).includes('em recesso') && (await page.textContent('#dialogTitle')) === 'Acesso do Professor'); await page.click('.close');
await page.click('[data-role="Supervisor"]'); ok('o Professor Revisor vê o recesso', await page.isVisible('#atlas-ferias'));
await page.evaluate(() => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: 'coord-t', expira_em: '2099-01-01T00:00:00Z' })));
await page.goto(base + '/index.html'); await page.waitForSelector('.sessao-ativa'); ok('início diz (Coordenação)', (await page.textContent('.sessao-ativa')).includes('(Coordenação)'));
await page.click('[data-role="Coordenação"]'); await page.waitForURL('**/coordenacao.html'); await page.waitForSelector('#lista tr');
ok('cabeçalho mostra a área', (await page.textContent('#eu-area')) === 'Batista Campos · Ensino Médio · MED e MIL', await page.textContent('#eu-area'));
await page.screenshot({ path: S + 'coord-2-lista.png' });
await page.click(`.turma[data-id="${mil2}"]`); await page.click('#t-desativar'); await page.waitForSelector(`.turma[data-id="${mil2}"]:not(.off)`); ok('reativa turma pela tela', cod('2MIL').ativa === 1);
await page.click('#nova-turma'); await page.fill('#t-codigo', '2EMA'); await page.click('#t-salvar'); await page.waitForSelector('#t-erro:not([hidden])'); ok('tela explica turma de outra coordenação', (await page.textContent('#t-erro')).includes('não é da sua coordenação'));
await page.fill('#t-codigo', '3med'); ok('a tela não fala da cota nem de quais turmas contam na CH', !/conta_ch|carga_horaria|Em verde|contam|cota/i.test(await page.evaluate(() => document.documentElement.outerHTML))); await page.screenshot({ path: S + 'coord-8-nova-turma.png' }); await page.click('#t-salvar'); await page.waitForSelector('#dlg-t', { state: 'hidden' }); ok('nova turma pela tela', cod('3MED').conta_ch === 1);
await page.screenshot({ path: S + 'coord-9-turmas.png', fullPage: true });
await page.fill('#busca', 'pradó'); ok('busca sem ligar para acento', await page.locator('#lista tr').count() === 1); await page.fill('#busca', '');
await page.selectOption('#f-turma', String(med1)); ok('filtro por turma', await page.locator('#lista tr').count() === 2); await page.selectOption('#f-turma', '');
// Mesma pessoa em duas disciplinas (pedido do Marinho em 23/12/2026: Português e Redação).
await page.click(`tr[data-id="${bruno}"] .editar`); await page.fill(`[data-turma="${med1}"]`, '4'); await page.click('#outra');
await page.locator('#blocos select').last().selectOption('Redação'); await page.locator(`[data-turma="${med1}"]`).last().fill('2'); await page.screenshot({ path: S + 'coord-11-duas.png' });
await page.click('#salvar'); await page.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Bruno'));
ok('duas disciplinas na mesma turma', linhas(bruno).length === 2 && (await page.textContent(`tr[data-id="${bruno}"]`)).includes('Português e Produção Textual') && (await page.textContent(`tr[data-id="${bruno}"]`)).includes('1MED Produção Textual · 2'), await page.textContent(`tr[data-id="${bruno}"]`));
await page.selectOption('#f-disc', 'Redação'); ok('o filtro Redação acha quem dá as duas', await page.locator(`#lista tr[data-id="${bruno}"]`).count() === 1); await page.selectOption('#f-disc', ''); await page.screenshot({ path: S + 'coord-12-lista-duas.png' });
// Mapa da turma: clicar na turma mostra cada disciplina, quem dá e o que falta.
await page.click(`.turma[data-id="${med1}"]`); await page.waitForSelector('#mapa table');
{ const m = await page.evaluate(() => [...document.querySelectorAll('#mapa tbody tr')].map(tr => ({ d: tr.children[0].textContent, q: tr.children[1].textContent, falta: tr.className === 'falta' })));
  const banco = db.prepare('SELECT SUM(aulas) n FROM horario_aulas WHERE turma_id = ?').get(med1).n, topo = await page.textContent('#mapa .resumo'), pt = m.find(x => x.d === 'Português'), rd = m.find(x => x.d === 'Produção Textual');
  ok('mapa: Bruno aparece em Português e em Redação', pt.q.includes('Bruno Reis4 aulas') && rd.q.includes('Bruno Reis2 aulas'), JSON.stringify([pt, rd]));
  ok('mapa: CH total da turma é a do banco', topo.includes('CH total da turma' + banco + ' aulas'), topo);
  ok('mapa: destaca as disciplinas sem professor', m.some(x => x.falta) && m.every(x => x.falta === x.q.includes('Sem professor')) && topo.includes(m.filter(x => x.falta).length + ' de ' + m.length), topo); }
await page.screenshot({ path: S + 'coord-13-mapa.png' }); await page.click('#t-cancelar'); await page.waitForSelector('#dlg-t', { state: 'hidden' });
await page.click(`tr[data-id="${bruno}"] .editar`); ok('ao reabrir, as duas aparecem', await page.locator('#blocos select').count() === 2); await page.click('#cancelar');
await page.click(`tr[data-id="${davi}"] .editar`);
await page.fill(`[data-turma="${med1}"]`, '99'); await page.click('#salvar'); ok('a tela avisa do máximo', (await page.textContent('#dlg-erro')).includes('de 1 a'), await page.textContent('#dlg-erro'));
await page.fill(`[data-turma="${med1}"]`, '3'); await page.fill(`[data-turma="${mil1}"]`, '4'); ok('soma ao vivo', await page.textContent('#soma b') === '7');
await page.click('#salvar'); await page.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Davi')); ok('salvar várias turmas de uma vez', linhas(davi).length === 2 && !await page.isVisible('#dlg'));
await page.click('#incluir'); const nomes = await page.locator('#existentes b').allTextContents();
ok('Incluir mostra quem já existe em ordem alfabética', nomes.length === db.prepare("SELECT COUNT(*) n FROM usuarios WHERE disciplina IS NOT NULL OR id IN (SELECT usuario_id FROM redacao_equipe)").get().n && nomes.join() === [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR')).join(), nomes.join());
await page.screenshot({ path: S + 'coord-7-existentes.png' });
await page.fill('#procura', 'elisa'); await page.press('#procura', 'Enter'); ok('busca na lista', await page.locator('#existentes button').count() === 1 && await page.isVisible('#escolha'));
await page.click('#existentes button'); ok('clicar no nome abre as turmas dele', (await page.textContent('#dlg-titulo')) === 'Elisa Moura' && await page.isVisible('#blocos') && !await page.isVisible('#dados') && (await page.inputValue(`[data-turma="${med1}"]`)) === '3'); await page.click('#cancelar');
await page.click('#incluir'); await page.fill('#procura', 'Bruno'); await page.click('#novo'); ok('novo aproveita o nome digitado', (await page.inputValue('#nome')) === 'Bruno'); await page.fill('#email', 'bruno.reis'); await page.press('#email', 'Tab');
ok('e-mail já existente abre o cadastro dele', (await page.textContent('#dlg-titulo')) === 'Bruno Reis' && (await page.textContent('#quem')).startsWith('Já está no ATLAS')); await page.click('#cancelar');
await page.click('#incluir'); await page.click('#novo'); await page.fill('#nome', 'Fábio Teles'); await page.fill('#email', 'fabio.teles'); await page.check('#disciplinas input[value="Física"]'); await page.fill(`[data-turma="${med1}"]`, '3'); await page.fill(`[data-turma="${med2}"]`, '3');
await page.screenshot({ path: S + 'coord-3-incluir.png' });
await page.click('#salvar'); await page.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Fábio')); await page.screenshot({ path: S + 'coord-4-depois.png' });
ok('incluir pela tela', linhas(db.prepare("SELECT id FROM usuarios WHERE email = 'fabio.teles@grupoideal.com.br'").get().id).length === 2);
// 23/12/2026: trocar a disciplina na caixa apagava as aulas da primeira. Agora ela fica, e a escolhida abre embaixo.
await page.click(`tr[data-id="${davi}"] .editar`); await page.locator('#blocos select').first().selectOption('Redação');
const campo = q => page.locator(`[data-turma="${med1}"]`)[q]().inputValue(), selec = q => page.locator('#blocos select')[q]().inputValue();
ok('trocar a disciplina mantém as aulas já gravadas da primeira', await page.locator('#blocos select').count() === 2 && await selec('first') === 'Química' && await selec('last') === 'Redação' && await campo('first') === '3' && await campo('last') === '', [await selec('first'), await selec('last'), await campo('first'), await campo('last')].join());
await page.locator(`[data-turma="${med1}"]`).last().fill('2'); await page.screenshot({ path: S + 'coord-15-troca.png' });
await page.click('#salvar'); await page.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Davi'));
{ const l = db.prepare('SELECT materia, aulas FROM horario_aulas WHERE usuario_id = ? AND turma_id = ? ORDER BY materia').all(davi, med1).map(x => x.materia + x.aulas).join(); ok('grava as duas disciplinas na mesma turma', l === 'Química3,Redação2', l); }
await page.click(`tr[data-id="${davi}"] .editar`); await page.locator('#blocos .bloco').last().getByRole('button', { name: 'Tirar' }).click(); ok('Tirar remove só a disciplina escolhida', await page.locator('#blocos select').count() === 1 && await selec('first') === 'Química');
await page.fill(`[data-turma="${med1}"]`, ''); for (const x of await page.locator('#blocos input').all()) await x.fill(''); await page.locator('#blocos select').selectOption('Física'); ok('sem aulas digitadas, a caixa só troca a disciplina', await page.locator('#blocos select').count() === 1 && await selec('first') === 'Física'); await page.click('#cancelar');
// Quem não está no sistema: marca as duas disciplinas no cadastro e dá as duas na mesma turma (pedido do Marinho em 23/12/2026).
for (const [nome, email, a, b, ficha] of [['Pedro Duas', 'pedro.duas', 'Matemática', 'Física', 'Matemática'], ['Rita Letras', 'rita.letras', 'Redação', 'Português', 'Português']]) {
  await page.click('#incluir'); await page.click('#novo'); await page.fill('#nome', nome); await page.fill('#email', email);
  await page.click('#salvar'); ok(nome + ': sem disciplina, avisa', (await page.textContent('#dlg-erro')).includes('Marque pelo menos uma'));
  await page.check(`#disciplinas input[value="${a}"]`); await page.locator(`[data-turma="${med1}"]`).first().fill('3');
  await page.check(`#disciplinas input[value="${b}"]`); ok(nome + ': marcar a segunda mantém a primeira', await campo('first') === '3' && await campo('last') === '' && await page.locator('#blocos select').count() === 2);
  if (b === 'Física') { await page.click('#salvar'); ok('segunda disciplina sem aulas: avisa', (await page.textContent('#dlg-erro')).includes('Digite as aulas de Física')); }
  await page.locator(`[data-turma="${med1}"]`).last().fill('2'); if (b === 'Português') { await page.locator('#rot-discs').scrollIntoViewIfNeeded(); await page.setViewportSize({ width: 1280, height: 1300 }); await page.screenshot({ path: S + 'coord-16-novo-duas.png' }); await page.setViewportSize({ width: 1280, height: 900 }); }
  await page.click('#salvar'); await page.waitForFunction(n => document.querySelector('#aviso').textContent.includes(n), nome);
  const u = db.prepare('SELECT id, disciplina FROM usuarios WHERE email = ?').get(email + '@grupoideal.com.br'), l = db.prepare('SELECT materia, aulas FROM horario_aulas WHERE usuario_id = ? AND turma_id = ? ORDER BY aulas DESC').all(u.id, med1).map(x => x.materia + x.aulas).join();
  const outra = ficha === a ? b : a; ok(nome + ': as duas gravadas na mesma turma', u.disciplina === ficha && l === a + '3,' + b + '2' && (await page.textContent(`tr[data-id="${u.id}"]`)).includes(ficha + ' e ' + (outra === 'Redação' ? 'Produção Textual' : outra)), u.disciplina + ' ' + l);
}
await page.click('#incluir'); await page.click('#novo'); await page.check('#disciplinas input[value="Artes"]'); await page.check('#disciplinas input[value="História"]'); await page.uncheck('#disciplinas input[value="Artes"]'); ok('desmarcar tira só aquela', await page.locator('#blocos select').count() === 1 && await selec('first') === 'História'); await page.click('#cancelar');
await page.setViewportSize({ width: 390, height: 844 }); ok('sem rolagem lateral no celular', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.screenshot({ path: S + 'coord-5-celular.png' }); await page.setViewportSize({ width: 1280, height: 900 });
await page.evaluate(g => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: g.token, expira_em: g.expira_em, usuario: {}, ver_como: { pessoa: g.pessoa, funcao: g.funcao } })), ghost);
await page.goto(base + '/coordenacao.html'); await page.waitForSelector('#lista tr'); await page.waitForTimeout(300); await page.screenshot({ path: S + 'coord-6-ghost.png' });
ok('faixa do modo ghost aparece', await page.isVisible('.vc-faixa,.vc-pilula'));
// Médio regular tem matriz (23/12/2026): o mapa compara com o número certo de aulas.
await page.evaluate(() => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: 'reg-t', expira_em: '2099-01-01T00:00:00Z' })));
await page.goto(base + '/coordenacao.html'); await page.click(`.turma[data-id="${reg}"]`); await page.waitForSelector('#mapa table');
{ const t = await page.textContent('#mapa'), n = db.prepare('SELECT SUM(aulas) n FROM horario_aulas WHERE turma_id = ?').get(reg).n;
  ok('mapa da 1EMA mostra X de 36 aulas (BC, laboratórios contam uma vez) e os itinerários', t.includes(n + ' de 36 aulas') && t.includes('Educação Financeira') && t.includes('Raciocínio Lógico') && t.includes('no mesmo horário'), t.slice(0, 200));
  const semLab = t.match(/CH total da turma(\d+) de/)[1];
  const lab = db.prepare("SELECT id FROM usuarios WHERE papel = 'professor' AND ativo = 1 AND disciplina IS NOT NULL AND id NOT IN (SELECT usuario_id FROM coordenadores) ORDER BY id LIMIT 2").all().map(x => x.id);
  const por = (u, m, q) => db.prepare('INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, ?, ?)').run(u, reg, m, q);
  const total = async () => { await page.goto(base + '/coordenacao.html'); await page.click(`.turma[data-id="${reg}"]`); await page.waitForSelector('#mapa table'); return (await page.textContent('#mapa')).match(/CH total da turma(\d+) de/)[1]; };
  por(lab[0], 'Laboratório de Física', 2); const um = await total(); por(lab[1], 'Laboratório de Química', 2); const dois = await total();
  ok('laboratórios: 2 de Física e 2 de Química somam 2 na turma', +um === +semLab + 2 && dois === um, [semLab, um, dois].join());
// Cartão da CH fica verde quando as aulas lançadas fecham o número previsto.
{ const cartao = async () => { await total(); return page.evaluate(() => { const c = document.querySelector('#mapa .resumo>div'); const [, n, p] = c.textContent.match(/(\d+) de (\d+)/); return { n: +n, p: +p, verde: c.classList.contains('certo') }; }); };
  const antes = await cartao(); por(lab[0], 'Português', antes.p - antes.n); const depois = await cartao();
  ok('CH incompleta não fica verde; completa fica', antes.n < antes.p && !antes.verde && depois.n === depois.p && depois.verde, JSON.stringify([antes, depois])); }
}
// Laboratório do 9º ano: turma dividida, dois professores com 1 aula contam 1.
{ const l = await page.evaluate(() => { const nome = 'Laboratório Física/Química', t = { id: -1, matriz: { [nome]: 1 } };
    D.professores.push(...['Um', 'Dois'].map(n => ({ nome: n, aulas: [{ turma_id: -1, materia: nome, aulas: 1 }] }))); desenharMapa(t);
    const r = [document.querySelector('#mapa tbody tr').lastChild.textContent, document.querySelector('#mapa .resumo>div').textContent]; D.professores.splice(-2); return r; });
  ok('laboratório do 9º: 2 professores = 1 de 1, na linha e no total', l[0].startsWith('1 de 1') && l[1].includes('1 de 1 aula'), l.join(' | ')); }
await page.evaluate(() => { const d = document.querySelector('#dlg-t'); d.style.maxHeight = 'none'; }); await page.setViewportSize({ width: 1280, height: 1250 }); await page.screenshot({ path: S + 'coord-14-mapa-1ema.png' });
ok('sem erros na página', errors.length === 0, errors.join(' | '));
await browser.close(); server.close();
for (const x of results) console.log(x.join(' · '));
const falhas = results.filter(x => x[0] !== 'OK').length;
console.log(falhas ? falhas + ' falha(s)' : 'TODOS OS TESTES PASSARAM'); process.exit(falhas ? 1 : 0);
