// Aba Horários do ADM: turmas, aulas por professor e CH. Dados fictícios.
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
  ADMIN_EMAIL: 'adm@example.com', ATLAS_HOJE_TESTE: '2026-11-13',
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
const pessoa = async (nome, email, disciplina) => (await api('/api/adm/pessoas', 'POST', { nome, email, banco: { tipo: 'professor', disciplina }, carga_horaria: 8 })).data.id;
const ana = await pessoa('Ana Prado', 'ana.prado', 'Matemática');
const bruno = await pessoa('Bruno Reis', 'bruno.reis', 'Português');
const alvaro = await pessoa('Álvaro Campos', 'alvaro.teste', 'Física');
r = await api('/api/adm/horarios');
ok('ordem alfabética com acento', r.data.professores.map(p => p.nome).join() === 'Álvaro Campos,Ana Prado,Bruno Reis', r.data.professores.map(p => p.nome).join());
ok('53 turmas de 2027', r.data.turmas.length === 53, r.data.turmas.length);
const t = (u, c) => r.data.turmas.find(x => x.unidade === u && x.codigo === c);
const contam = r.data.turmas.filter(x => x.conta_ch).map(x => x.codigo);
const foraDaCh = r.data.turmas.filter(x => !x.conta_ch).map(x => x.codigo);
ok('contam MED e REG do Médio, 1MIL, 2MIL e 3EIXO; nada do Fundamental', contam.every(c => /^([123](EM[AB]|MED)|[12]MIL|3EIXO)$/.test(c)) && foraDaCh.every(c => /^([6-9]EF[A-D]|9MED|9MIL|3U|3AFACIA|3ITAIME)$/.test(c)) && ['1MIL', '2MIL', '3EIXO', '1EMB'].every(c => t('BC', c).conta_ch), contam.join() + ' | ' + foraDaCh.join());
{ const id = t('BC', '9MIL').id, x = await api('/api/adm/horarios/turmas/' + id, 'PUT', { conta_ch: true }); ok('9MIL não entra na CH nem marcando', x.status === 400 && db.prepare('SELECT conta_ch c FROM horario_turmas WHERE id = ?').get(id).c === 0, x.status); }
const { contaNaCh } = await import('../horarios.js'); ok('a regra e o banco dizem o mesmo', r.data.turmas.every(x => contaNaCh(x.segmento, x.codigo) === x.conta_ch));
ok('professor começa sem CH pelos horários', r.data.professores.find(p => p.id === ana).ch_horarios === null);
const med = t('BC', '1MED').id, ef = t('BC', '7EFA').id;
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: med, aulas: 4 });
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: ef, aulas: 3 });
let p = r.data.professores.find(x => x.id === ana);
ok('total 7, CH 4', p.total === 7 && p.ch_horarios === 4 && p.carga_horaria === 8, JSON.stringify(p));
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: med, aulas: 99 });
ok('recusa 99 aulas', r.status === 400, r.status);
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: ef, aulas: 7 });
ok('Matemática no 7º: máximo 6', r.status === 400 && /máximo 6/.test(r.data.error), r.data.error);
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: bruno, turma_id: ef, aulas: 4 });
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: bruno, turma_id: ef, materia: 'Redação', aulas: 2 });
ok('Português e Redação na mesma turma', r.data.professores.find(x => x.id === bruno).total === 6);
const mz = (u, c) => r.data.turmas.find(x => x.unidade === u && x.codigo === c).matriz, soma = m => Object.values(m).reduce((a, b) => a + b, 0);
ok('totais do Fundamental: BC 29, 33, 38 (9MED) e 40 (9MIL); AM e CN 28 e 31', [mz('BC', '6EFA'), mz('BC', '9EFA'), mz('BC', '9MED'), mz('BC', '9MIL'), mz('AM', '6EFA'), mz('AM', '9EFA'), mz('CN', '9EFA')].map(soma).join() === '29,33,38,40,28,31,31', [mz('BC', '6EFA'), mz('BC', '9EFA'), mz('BC', '9MED'), mz('BC', '9MIL')].map(soma).join());
ok('Produção Textual: 1 aula do 6º ao 9º só na BC; Redação com 2 em todo o Fundamental', r.data.turmas.every(t => t.matriz['Produção Textual'] === (t.unidade === 'BC' && t.segmento === 'EF2' ? 1 : undefined) && (t.segmento !== 'EF2' || t.matriz['Redação'] === 2)));
ok('Médio regular: 34, 38 e 40 aulas em AM e CN; na BC só muda o Laboratório', ['1EMA', '2EMA', '3EMA'].map(c => soma(mz('AM', c))).join() === '34,38,40' && ['1EMA', '2EMA', '3EMA'].every(c => JSON.stringify(mz('AM', c)) === JSON.stringify(mz('CN', c))) && ['1EMA', '2EMA', '3EMA'].map(c => soma(mz('BC', c))).join() === '38,42,40', ['1EMA', '2EMA', '3EMA'].map(c => soma(mz('AM', c))).join());
ok('convênio (3ª série) sem Educação Física em todas as unidades', r.data.turmas.filter(t => t.segmento === 'EM' && t.serie === 3).length >= 8 && r.data.turmas.every(t => t.segmento !== 'EM' || t.serie !== 3 || !('Educação Física' in t.matriz)) && 'Educação Física' in mz('BC', '2MED'));
ok('2ª série regular com 1 aula de Educação Física nas três unidades', r.data.turmas.filter(t => /^2EM/.test(t.codigo)).length >= 3 && r.data.turmas.filter(t => /^2EM/.test(t.codigo)).every(t => t.matriz['Educação Física'] === 1 && !('Práticas Esportivas' in t.matriz)));
ok('convênio MED e Regular: 2 de Literatura e 1 de Artes nas três unidades', ['BC', 'AM', 'CN'].every(u => r.data.turmas.filter(t => t.unidade === u && /^3(EM|MED)/.test(t.codigo)).every(t => t.matriz['Literatura'] === 2 && t.matriz['Artes'] === 1)) && r.data.turmas.some(t => t.codigo === '3MED') && mz('BC', '3EIXO')['Literatura'] >= 2 && mz('BC', '3EIXO')['Artes'] >= 1);
ok('1ª série com Aprofundamento em Humanas e em Natureza em todas as turmas; 2 aulas na regular', r.data.turmas.filter(t => t.segmento === 'EM' && t.serie === 1).length >= 6 && r.data.turmas.filter(t => t.segmento === 'EM' && t.serie === 1).every(t => ['Aprofundamento em Humanas', 'Aprofundamento em Natureza'].every(m => t.matriz[m] === (t.sem_matriz ? 10 : 2))) && !('Aprofundamento em Natureza' in mz('BC', '2MED')));
ok('Educação Financeira: 1 aula em toda 1ª e 2ª série, nenhuma na 3ª', r.data.turmas.filter(t => t.segmento === 'EM').every(t => t.matriz['Educação Financeira'] === (t.serie <= 2 ? 1 : undefined)));
ok('1ª série regular: 1 de Raciocínio Lógico, 1 de Educação Financeira e sem Minhas Finanças', ['BC', 'AM', 'CN'].every(u => mz(u, '1EMA')['Raciocínio Lógico'] === 1 && !('Minhas Finanças' in mz(u, '1EMA'))));
ok('Raciocínio Lógico: 1 aula em toda turma de 1ª série', r.data.turmas.filter(t => t.segmento === 'EM').every(t => t.matriz['Raciocínio Lógico'] === (t.serie === 1 ? 1 : undefined)));
ok('Laboratório no Médio: 2 aulas de Física e 2 de Química na 1ª e 2ª série da BC; nada no convênio, na AM e na CN', r.data.turmas.filter(t => t.segmento === 'EM').every(t => ['Laboratório de Física', 'Laboratório de Química'].every(m => t.matriz[m] === (t.unidade === 'BC' && t.serie <= 2 ? 2 : undefined))));
ok('Socioemocional: 1 aula no Regular, em todo MED e em 1MIL e 2MIL; nada em AFA/CIA, ITA/IME, 3U e EIXO', r.data.turmas.filter(t => t.segmento === 'EM').every(t => t.matriz['Socioemocional'] === (/^([123](EM|MED)|[12]MIL)/.test(t.codigo) ? 1 : undefined)) && ['1MED', '2MED', '3MED', '1MIL', '2MIL', '3AFACIA', '3ITAIME', '3U'].every(c => r.data.turmas.some(t => t.codigo === c)));
ok('só as turmas especiais do Médio ficam sem matriz', r.data.turmas.every(t => t.sem_matriz === (t.segmento === 'EM' && !/^[123]EM/.test(t.codigo))));
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: bruno, turma_id: ef, materia: 'Redação', aulas: 0 });
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: bruno, turma_id: ef, aulas: 0 });
ok('retirou as duas matérias', r.data.professores.find(x => x.id === bruno).total === 0);
{ // migração 0042: aula já lançada continua, com a matéria certa
  const m = new DatabaseSync(':memory:'); m.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/schema.sql', 'utf8').split('-- ---------- v42 ----------')[0]);
  m.exec("INSERT INTO usuarios (id, nome, email, disciplina, papel) VALUES (901, 'Teste', 't@example.com', 'Física', 'professor'); INSERT INTO horario_aulas SELECT 901, id, 2 FROM horario_turmas WHERE unidade = 'BC' AND codigo IN ('7EFA', '1MED')");
  m.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/migrations/0042_horarios_materia.sql', 'utf8'));
  const l = m.prepare('SELECT t.codigo c, a.materia m, a.aulas n FROM horario_aulas a JOIN horario_turmas t ON t.id = a.turma_id ORDER BY c').all().map(x => x.c + x.m + x.n).join();
  ok('migração mantém as aulas', l === '1MEDFísica2,7EFACiências2', l); }
r = { status: 400 }; ok('fim das conferências da matriz', r.status === 400, r.status);
r = await api('/api/adm/horarios/turmas/' + med, 'PUT', { ativa: false });
ok('não desativa turma com aulas', r.status === 409, r.status);
r = await api('/api/adm/horarios/turmas', 'POST', { unidade: 'CN', segmento: 'EM', codigo: '2 ema', conta_ch: true });
ok('turma repetida recusada', r.status === 409, r.status);
r = await api('/api/adm/horarios/turmas', 'POST', { unidade: 'CN', segmento: 'EF2', codigo: '2abc' });
ok('série incoerente recusada', r.status === 400, r.status);
r = await api('/api/adm/horarios/ch', 'POST', { mudancas: [{ id: ana, ch: 7 }] });
ok('CH diferente da conferida é recusada', r.status === 409, r.status);
r = await api('/api/adm/horarios', 'GET', undefined, 'outro');
ok('sem login de ADM não lê', r.status === 401 || r.status === 403, r.status);

await page.addInitScript(() => sessionStorage.setItem('atlas_adm_token', 'adm-token'));
page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.goto(base + '/admin-horarios.html');
await page.waitForSelector('#turmas .chips button');
ok('tela mostra 53 turmas', await page.locator('#turmas .chips button').count() === 53);
await page.selectOption('#prof', String(bruno));
await page.selectOption('#a-unidade', 'AM');
ok('Tipo: Todos, REG, MED, MIL e EIXO', (await page.locator('#a-tipo option').allTextContents()).join() === 'Todos,REG,MED,MIL,EIXO');
await page.selectOption('#a-unidade', 'BC'); ok('3U aparece em Todos', (await page.locator('#a-turma option').allTextContents()).includes('3U')); await page.selectOption('#a-unidade', 'AM');
await page.selectOption('#a-segmento', 'EM'); await page.selectOption('#a-tipo', 'REG');
ok('filtro EM + REG na AM', (await page.locator('#a-turma option').allTextContents()).join() === 'Escolha,1EMA,2EMA,3EMA', (await page.locator('#a-turma option').allTextContents()).join());
await page.selectOption('#a-turma', { label: '2EMA' });
ok('matéria já vem escolhida', await page.inputValue('#a-materia') === 'Português');
ok('2EMA: até 2 de Português, sem Artes e com os itinerários', await page.locator('#a-aulas option').count() === 3 && !(await page.locator('#a-materia option').allTextContents()).includes('Artes') && (await page.locator('#a-materia option').allTextContents()).includes('Aprofundamento em Humanas'));
await page.selectOption('#a-aulas', '2');
await page.click('#add button[type=submit]');
await page.waitForFunction(() => document.querySelector('#total').textContent.startsWith('2 aulas'));
ok('lançou pela tela e manteve os filtros', await page.inputValue('#a-tipo') === 'REG');
await page.click('#nova');
await page.selectOption('#t-unidade', 'AM'); await page.selectOption('#t-segmento', 'EM'); await page.fill('#t-codigo', '1MED');
for (const [c, q] of [['2MIL', true], ['3EIXO', true], ['3AFACIA', false], ['3U', false], ['1MED', true]]) { await page.fill('#t-codigo', c); ok('marca "conta na CH" sozinho: ' + c, await page.isChecked('#t-conta') === q); }
await page.click('#f-turma button[type=submit]');
await page.waitForFunction(() => document.querySelectorAll('#turmas .chips button').length === 54);
ok('turma nova criada', true);
await page.selectOption('#prof', String(ana));
await page.selectOption('#a-unidade', 'BC'); await page.selectOption('#a-segmento', 'EF2'); await page.selectOption('#a-tipo', 'MIL'); await page.selectOption('#a-turma', { label: '9MIL' });
ok('9MIL: Matemática vai de 1 a 8', await page.locator('#a-aulas option').count() === 9);
await page.screenshot({ path: S + 'horarios.png', fullPage: true });
await page.click('#ver-ch');
await page.screenshot({ path: S + 'horarios-ch.png' });
await page.click('#ch-ok');
await page.waitForFunction(() => document.querySelector('#app-status').textContent.startsWith('CH atualizada'));
const ch = id => db.prepare('SELECT carga_horaria FROM usuarios WHERE id = ?').get(id).carga_horaria;
ok('CH gravada pelos horários', ch(ana) === 4 && ch(bruno) === 2, ch(ana) + ',' + ch(bruno));
await page.setViewportSize({ width: 390, height: 844 });
ok('celular sem rolagem lateral', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
ok('sem erros na tela', errors.length === 0, errors.join(' | '));

await browser.close(); server.close();
for (const x of results) console.log(x.join(' · '));
const f = results.filter(x => x[0] !== 'OK').length;
console.log(f ? f + ' falha(s)' : 'TODOS OS TESTES PASSARAM');
process.exit(f ? 1 : 0);
