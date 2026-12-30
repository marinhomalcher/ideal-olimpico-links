// CH por série (admin-ch.html): o ADM muda as disciplinas e as aulas de cada série do Médio. Dados fictícios.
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
const ana = await pessoa('Ana Prado', 'ana.prado', 'Matemática'), alvaro = await pessoa('Álvaro Teste', 'alvaro.teste', 'Física');
const M = '/api/adm/horarios/matrizes', serie = g => r.data.series.find(s => s.grupo === g), soma = m => Object.values(m).reduce((a, b) => a + b, 0);
const LAB = 'Laboratório de Física e Química';
const turmas = async () => (await api('/api/adm/horarios')).data.turmas, antes = JSON.stringify((await turmas()).map(t => t.matriz));
const pegar = async (u, c) => (await turmas()).find(t => t.unidade === u && t.codigo === c);

r = await api(M);
ok('18 séries, na ordem pedida', r.data.series.map(s => s.grupo).join() === '6EF,7EF,8EF,9EF,9MED,9MIL,1EM,2EM,3EM,1MED,2MED,3MED,3EIXO,1MIL,2MIL,3U,3AFACIA,3ITAIME', r.data.series?.map(s => s.grupo).join());
ok('regular começa com a matriz atual: 36, 40 e 40 com o laboratório contado uma vez', ['1EM', '2EM', '3EM'].map(g => soma(serie(g).disciplinas)).join() === '36,40,40' && serie('1EM').disciplinas[LAB] === 2 && !(LAB in serie('3EM').disciplinas));
ok('MED sem CH vem com as disciplinas em branco', serie('1MED').disciplinas['Matemática'] === null && serie('1MED').disciplinas['Raciocínio Lógico'] === 1 && serie('1MED').versao === 0);
ok('toda turma pertence a uma série', (await turmas()).length === r.data.series.reduce((a, s) => a + s.turmas.length, 0));
for (const tk of ['outro', '']) { const x = await api(M, 'GET', undefined, tk), y = await api(M + '/3U', 'PUT', { versao: 0, disciplinas: { Artes: 1 } }, tk); ok('sem login de ADM não lê nem salva', [401, 403].includes(x.status) && [401, 403].includes(y.status), x.status + ',' + y.status); }

const salvar = (g, disciplinas, versao, extra = {}) => api(M + '/' + g, 'PUT', { disciplinas, versao, ...extra });
for (const [n, d] of [['vazia', {}], ['zero aulas', { Artes: 0 }], ['número quebrado', { Artes: 1.5 }], ['21 aulas', { Artes: 21 }], ['texto no número', { Artes: '2' }], ['nome com HTML', { '<b>x</b>': 1 }], ['repetida', { Artes: 1, artes: 2 }], ['laboratório separado', { 'Laboratório de Física': 2 }], ['nome reservado', { constructor: 1 }], ['lista', []]]) { const x = await salvar('3U', d, 0); ok('recusa: ' + n, x.status === 400, x.status); }
ok('série desconhecida', (await salvar('5EF', { Artes: 1 }, 0)).status === 404);
ok('nada foi gravado nas recusas', db.prepare('SELECT COUNT(*) n FROM horario_matrizes').get().n === 0 && JSON.stringify((await turmas()).map(t => t.matriz)) === antes);

r = await salvar('1MED', { 'Matemática': 6, 'Física': 5, 'Robótica': 1, [LAB]: 3 }, 0);
ok('salva e sobe a versão', r.status === 200 && serie('1MED').versao === 1 && Object.keys(serie('1MED').disciplinas).join() === 'Matemática,Física,Robótica,' + LAB);
let bc = await pegar('BC', '1MED'), cn = await pegar('CN', '1MED');
ok('vale nas unidades; laboratório só na BC, com as duas matérias', bc.matriz['Matemática'] === 6 && cn.matriz['Robótica'] === 1 && bc.matriz['Laboratório de Física'] === 3 && bc.matriz['Laboratório de Química'] === 3 && !Object.keys(cn.matriz).some(m => /Laborat/.test(m)) && !(LAB in bc.matriz), JSON.stringify([bc.matriz, cn.matriz]));
ok('série completa passa a ter matriz', bc.sem_matriz === false && (await pegar('BC', '2MED')).sem_matriz === true);
{ const agora = await turmas(), a = JSON.parse(antes); ok('as outras séries não mudam', agora.every((t, i) => /^1MED/.test(t.codigo) || JSON.stringify(t.matriz) === JSON.stringify(a[i]))); }
ok('versão antiga é recusada', (await salvar('1MED', { Artes: 1 }, 0)).status === 409);
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: bc.id, aulas: 7 }); ok('Horários passa a limitar pela CH nova', r.status === 400 && /máximo 6/.test(r.data.error), r.data.error);
r = await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: bc.id, aulas: 6 }); ok('e aceita dentro do limite', r.status === 200);
await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: alvaro, turma_id: cn.id, aulas: 2 });

r = await salvar('1MED', { 'Física': 5 }, 1);
ok('retirar disciplina com professor pede confirmação e não grava', r.status === 409 && r.data.aulas_lancadas?.length === 1 && r.data.aulas_lancadas[0].nome === 'Ana Prado' && r.data.aulas_lancadas[0].turma === 'BC 1MED' && db.prepare('SELECT COUNT(*) n FROM horario_aulas').get().n === 2, JSON.stringify(r.data));
const lancadas = r.data.aulas_lancadas;
ok('confirmação de uma lista diferente não vale', (await salvar('1MED', { 'Física': 5 }, 1, { retirar_aulas: [{ ...lancadas[0], aulas: 5 }] })).status === 409);
r = await salvar('1MED', { 'Física': 5 }, 1, { retirar_aulas: lancadas });
ok('confirmada: sai só a aula da disciplina retirada', r.status === 200 && db.prepare('SELECT materia m FROM horario_aulas').all().map(x => x.m).join() === 'Física' && serie('1MED').versao === 2);
ok('fica registrado o antes e as aulas retiradas', /"antes":\{"Matem/.test(db.prepare("SELECT detalhe d FROM eventos WHERE acao = 'horario_matriz_salva' ORDER BY id DESC LIMIT 1").get()?.d || '') && /aulas_retiradas":\[\{/.test(db.prepare("SELECT detalhe d FROM eventos WHERE acao = 'horario_matriz_salva' ORDER BY id DESC LIMIT 1").get()?.d || ''));

r = await salvar('1MED', { 'Física': 1 }, 2);
ok('CH menor que o lançado: grava, não apaga e avisa', r.status === 200 && r.data.acima.join() === 'Física na CN 1MED (2 lançadas, CH 1)' && db.prepare('SELECT aulas n FROM horario_aulas').get().n === 2, JSON.stringify(r.data.acima));

/* 3EIXO toda lançada: a CH vem como sugestão, sem valer até salvar */
const eixo = await pegar('BC', '3EIXO');
for (const [i, m] of Object.keys(eixo.matriz).entries()) db.prepare('INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, ?, ?)').run(ana, eixo.id, m, i % 3 + 1);
r = await api(M); ok('3EIXO: sugere o que já foi lançado', serie('3EIXO').sugerida && Object.values(serie('3EIXO').disciplinas).every(n => n > 0) && (await pegar('BC', '3EIXO')).sem_matriz);

{ // migração 0045 sobre o banco anterior
  const m = new DatabaseSync(':memory:'), sql = fs.readFileSync(repo + '_cloudflare/atlas-api/schema.sql', 'utf8').split('-- ---------- v45 ----------'); m.exec(sql[0]);
  const mig = fs.readFileSync(repo + '_cloudflare/atlas-api/migrations/0045_horario_matrizes.sql', 'utf8'); m.exec(mig);
  ok('migração 0045 sobe para o schema 45 e é igual ao schema.sql', m.prepare("SELECT valor v FROM meta WHERE chave='schema_versao'").get().v === '45' && sql[1].split('-- ---------- v46 ----------')[0].trim() === mig.trim()); }

// ---------- tela, no celular ----------
await page.addInitScript(() => sessionStorage.setItem('atlas_adm_token', 'adm-token'));
page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
const linha = n => page.locator('.d').filter({ has: page.locator('.n', { hasText: new RegExp('^' + n) }) }).first();
const botao = (qual, n) => page.locator(`[data-${qual}="${n}"]`), total = () => page.textContent('#total b');
await page.goto(base + '/admin-ch.html'); await page.waitForSelector('.serie');
ok('tela: 18 séries', (await page.locator('.serie b').allTextContents()).join() === '6º ano,7º ano,8º ano,9º ano,9º ano MED,9º ano MIL,1ª série VEST,2ª série VEST,3ª série VEST,1ª série MED,2ª série MED,3ª série MED,3ª série EIXO,1ª série MIL,2ª série MIL,3U,3AFACIA,3ITA');
await page.screenshot({ path: S + 'ch-1.png', fullPage: true });
await page.click('[data-serie="2EM"]'); await page.waitForSelector('#salvar:visible');
ok('tela: total de 40 e Salvar parado sem mudança', await total() === '40 aulas' && /AM e CN: 38 · BC: 40/.test(await page.textContent('#total')) && await page.isDisabled('#salvar'), await page.textContent('#total'));
ok('tela: total também no topo', await page.textContent('#topo-total') === '40aulas');
await botao('mais', 'Português').click(); ok('tela: + soma na hora, embaixo e no topo, e mostra o valor de antes', await total() === '41 aulas' && await page.textContent('#topo-total') === '41aulas' && /Antes: 2/.test(await linha('Português').textContent()));
await botao('menos', 'Português').click(); ok('tela: voltar ao valor tira a marca', await page.isDisabled('#salvar') && !await page.locator('.mud').count());
for (let i = 0; i < 3; i++) if (await botao('menos', 'Inglês').isEnabled()) await botao('menos', 'Inglês').click();
ok('tela: o − para em 1 aula', /1/.test(await linha('Inglês').locator('.v').textContent()) && await botao('menos', 'Inglês').isDisabled());
await botao('tira', 'Aprofundamento em Linguagens').click(); ok('tela: retirar desconta e deixa desfazer', await total() === '39 aulas' && await botao('volta', 'Aprofundamento em Linguagens').isVisible());
await botao('volta', 'Aprofundamento em Linguagens').click(); ok('tela: desfazer volta tudo', await total() === '40 aulas');
await botao('tira', 'Aprofundamento em Linguagens').click();
await page.click('#por'); await page.click('[data-poe="Artes"]'); ok('tela: pôr disciplina da lista', await total() === '40 aulas' && /Nova/.test(await linha('Artes').textContent()));
await page.click('#por'); await page.fill('#outra', '<img src=x>'); await page.click('#f-outra button'); ok('tela: recusa nome estranho', await page.isVisible('#por-erro') && (await page.textContent('#por-erro')).length > 5);
await page.fill('#outra', 'artes'); await page.click('#f-outra button'); ok('tela: recusa repetida', /já está/.test(await page.textContent('#por-erro')));
await page.screenshot({ path: S + 'ch-3.png' });
await page.fill('#outra', '  Robótica   Livre '); await page.click('#f-outra button'); ok('tela: pôr outra disciplina', await total() === '41 aulas' && await linha('Robótica Livre').isVisible());
await page.evaluate(() => scrollTo(0, 0)); await botao('mais', 'Português').click(); await page.screenshot({ path: S + 'ch-2.png' });
await page.reload(); await page.waitForSelector('#salvar:visible'); ok('tela: recarregar não perde a mudança e fica na mesma série', await total() === '42 aulas' && await page.textContent('#titulo') === '2ª série VEST');
await page.goBack(); await page.waitForSelector('.serie'); ok('tela: o Voltar do celular volta para a lista, com o aviso de não salva', await page.isHidden('#topo-total') && /Mudança não salva/.test(await page.textContent('[data-serie="2EM"]')));
await page.click('[data-serie="2EM"]'); await page.click('#salvar'); await page.waitForSelector('#aviso:not([hidden])');
const b2 = await pegar('AM', '2EMA'); ok('tela: salvou no banco', /2ª série VEST salva/.test(await page.textContent('#aviso')) && b2.matriz['Português'] === 3 && b2.matriz['Robótica Livre'] === 1 && b2.matriz.Artes === 1 && !('Aprofundamento em Linguagens' in b2.matriz) && await page.isDisabled('#salvar'));
/* retirar com aula lançada */
await api('/api/adm/horarios/aulas', 'PUT', { usuario_id: ana, turma_id: b2.id, aulas: 2 });
await botao('tira', 'Matemática').click(); await page.click('#salvar'); await page.waitForSelector('#dlg-aulas[open]');
ok('tela: avisa quem tem aula na disciplina retirada', /Ana Prado: 2 aulas de Matemática na AM 2EMA/.test(await page.textContent('#aulas-lista')), await page.textContent('#aulas-lista')); await page.screenshot({ path: S + 'ch-5.png' });
await page.click('#aulas-nao'); ok('tela: Voltar não grava e mantém a mudança', 'Matemática' in (await pegar('AM', '2EMA')).matriz && await page.isEnabled('#salvar'));
await page.click('#salvar'); await page.waitForSelector('#dlg-aulas[open]'); await page.click('#aulas-ok'); await page.waitForFunction(() => /salva/.test(document.querySelector('#aviso').textContent)); ok('tela: confirmar retira', !('Matemática' in (await pegar('AM', '2EMA')).matriz));
await page.click('#voltar'); await page.click('[data-serie="2MED"]'); await page.waitForSelector('.v.x'); await page.screenshot({ path: S + 'ch-4.png' });
await botao('mais', 'Física').click(); ok('tela: série parcial pode ser salva', /faltam 13/.test(await page.textContent('#total')) && await page.isEnabled('#salvar'), await page.textContent('#total')); await page.click('#salvar'); await page.waitForSelector('#aviso:not([hidden])');
ok('parcial: o resto continua sem CH', (await pegar('BC', '2MED')).sem_matriz === true && (await pegar('BC', '2MED')).matriz['Física'] === 1 && (await pegar('BC', '2MED')).matriz['História'] === 10);
await page.click('#voltar'); await page.click('[data-serie="3EIXO"]'); await page.waitForSelector('.nota'); ok('tela: 3EIXO sugerida já pode salvar', await page.isEnabled('#salvar'));
for (const w of [320, 390, 1280]) { await page.setViewportSize({ width: w, height: 800 }); ok('sem rolagem lateral em ' + w, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
ok('sem erros na tela', errors.length === 0, errors.join(' | '));

{ // fundamental: o padrão vem preenchido e o que é salvo vale; o laboratório do 9º regular só na BC
  const s = async () => (await api(M)).data.series.find(x => x.grupo === '9EF');
  const d = (await s()).disciplinas;
  ok('9º ano começa com o padrão, com o laboratório', d['Português'] === 4 && d['Laboratório Física/Química'] === 1);
  const x = await salvar('9EF', { ...d, 'Português': 5 }, 0);
  const t = await turmas(), de = (u, c) => t.find(y => y.unidade === u && y.codigo === c).matriz;
  ok('9º ano salvo vale nas unidades; laboratório só na BC', x.status === 200 && de('AM', '9EFA')['Português'] === 5 && de('BC', '9EFA')['Laboratório Física/Química'] === 1 && !('Laboratório Física/Química' in de('AM', '9EFA')));
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(base + '/admin-ch.html'); await page.waitForSelector('.serie');
  await page.screenshot({ path: S + 'ch-fund.png' });
}
await browser.close(); server.close();
for (const x of results) console.log(x.join(' · '));
const f = results.filter(x => x[0] !== 'OK').length;
console.log(f ? f + ' falha(s)' : 'TODOS OS TESTES PASSARAM');
process.exit(f ? 1 : 0);
