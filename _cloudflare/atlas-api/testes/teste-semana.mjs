// Máximo semanal do professor (16/12/2026): proporcional à CH, teto de 20, não acumula, e o professor não fica sabendo
// quantas questões já fez nem quantas faltam. Dados fictícios.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const REPO = fileURLToPath(new URL('../../../', import.meta.url)), A = REPO + '_cloudflare/atlas-api/';
const worker = (await import(pathToFileURL(A + 'worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (nome, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', nome, String(extra).slice(0, 300)]);
const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys = ON;'); db.exec(fs.readFileSync(A + 'schema.sql', 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a),
  run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({ results: db.prepare(sql).all(...args) }) });
let quebrarBatch = false;
const HOJE = '2026-11-11';   // uma quarta-feira fora das férias; as respostas levam a hora real, sempre depois dela
const env = { ATLAS_HOJE_TESTE: HOJE, ADMIN_EMAIL: 'adm@example.com',
  DB: { prepare: sql => stmt(sql), batch: async l => { if (quebrarBatch) throw new Error('banco fora do ar'); db.exec('SAVEPOINT b'); const r = []; for (const s of l) r.push(await s.run()); db.exec('RELEASE b'); return r; } } };
const ORIGEM = 'https://atlas.provasideal.com.br', hash = t => createHash('sha256').update(t).digest('hex');
const sessao = (t, tipo, email, id) => db.prepare("INSERT INTO sessoes (token_hash,tipo,email,usuario_id,expira_em,portal) VALUES (?,?,?,?,'2099-01-01T00:00:00Z','atlas')").run(hash(t), tipo, email, id);
async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Origin: ORIGEM, Authorization: 'Bearer ' + token }; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const novo = (nome, disc, ch, papel = 'professor') => { const e = nome.toLowerCase().replace(/ /g, '.') + '@grupoideal.com.br';
  const id = Number(db.prepare('INSERT INTO usuarios (nome,email,disciplina,papel,carga_horaria) VALUES (?,?,?,?,?)').run(nome, e, disc, papel, ch).lastInsertRowid); sessao(nome, 'usuario', e, id); return id; };
const adm = Number(db.prepare("INSERT INTO usuarios (nome,email,papel) VALUES ('Administrador','adm@example.com','adm')").run().lastInsertRowid);
const dados = { etapa: 'em', comando: '<p>Questão fictícia</p>', 'alt-a': 'um', 'alt-b': 'dois', 'alt-c': 'três', 'alt-d': 'quatro', 'alt-e': 'cinco', gabarito: 'B' };
let seq = 0;
function dar(prof, disc, n) { const cs = [];
  for (let k = 0; k < n; k++) { const c = 'X' + String(1000000 + ++seq);
    const id = Number(db.prepare("INSERT INTO itens (codigo,disciplina,autor_id,situacao,versao_atual) VALUES (?,?,?,'analise',1)").run(c, disc, adm).lastInsertRowid);
    db.prepare('INSERT INTO item_versoes (item_id,versao,dados,autor_id) VALUES (?,1,?,?)').run(id, JSON.stringify({ ...dados, comando: '<p>Questão fictícia ' + seq + '</p>' }), adm);
    db.prepare('INSERT INTO conferencias (item_id, professor_id) VALUES (?,?)').run(id, prof); cs.push(c); }
  return cs; }
const semana = async t => (await call('/api/itens/conferir', { token: t })).data;
const PROBLEMA = { estado: 'problema', motivo: 'Figura trocada.' };
const manda = (t, c, body = PROBLEMA) => call('/api/itens/conferir/' + c, { method: 'POST', token: t, body });
const feitas = id => db.prepare("SELECT COUNT(*) n FROM conferencias WHERE professor_id=? AND estado<>'esperando'").get(id).n;

// ---- a conta pela CH ----
for (const [ch, teto] of [[1, 1], [4, 3], [8, 6], [12, 9], [14, 10], [17, 12], [18, 13], [20, 15], [22, 16], [24, 17], [30, 20], [60, 20]]) {
  novo('Ch ' + ch, 'História', ch); const s = await semana('Ch ' + ch);
  ok('CH ' + ch + ': máximo de ' + teto + ' por semana', s.semana.teto === teto, JSON.stringify(s));
}
novo('Media Um', 'Física', 10); novo('Media Dois', 'Física', 20); novo('Sem Ch', 'Física', null);
ok('Sem CH: usa a média da disciplina (15 aulas = 11)', (await semana('Sem Ch')).semana.teto === 11);
novo('Ninguem Tem', 'Educação Física', null);
ok('Disciplina inteira sem CH: 10', (await semana('Ninguem Tem')).semana.teto === 10);

// ---- chegar ao máximo ----
const L = novo('Lia', 'Biologia', 4), cs = dar(L, 'Biologia', 12);
let s = await semana('Lia');
ok('Vem só a próxima questão e os dados da semana: nenhuma contagem', s.itens.length === 1 && s.itens[0].codigo === cs[0] && JSON.stringify(Object.keys(s).sort()) === '["itens","ok","semana"]' && s.semana.feitas === 0, JSON.stringify(s));
let r = await manda('Lia', cs[0]); ok('1ª da semana', r.status === 200, JSON.stringify(r.data));
ok('A resposta do envio não conta nada', !/\d+ (de|quest)|contagem|esperando|feitas/.test(JSON.stringify(r.data)), JSON.stringify(r.data));
quebrarBatch = true; r = await manda('Lia', cs[1]); quebrarBatch = false;
ok('Se a gravação falha, a questão volta a esperar e não gasta a semana', r.status >= 500 && feitas(L) === 1 && (await semana('Lia')).itens[0].codigo === cs[1], r.status + ' ' + feitas(L));
r = await Promise.all(cs.slice(1, 9).map(c => manda('Lia', c)));
ok('Vários envios ao mesmo tempo não furam o máximo', feitas(L) === 3 && r.filter(x => x.status === 200).length === 2 && r.filter(x => x.status === 409).length === 6, r.map(x => x.status).join());
s = await semana('Lia');
ok('No máximo: não vem mais questão', s.itens.length === 0 && s.semana.feitas === 3 && s.semana.teto === 3, JSON.stringify(s));
r = await manda('Lia', cs[9]);
const dm = s.semana.reabre;
ok('Envio direto depois do máximo é recusado, com o dia em que reabre', r.status === 409 && /máximo de questões desta semana/.test(r.data.error) && r.data.error.includes('segunda-feira, ' + dm), JSON.stringify(r.data));
ok('Reabre na próxima segunda-feira', dm === '16/11', dm);
ok('A questão recusada não mudou', db.prepare("SELECT c.estado e FROM conferencias c JOIN itens i ON i.id=c.item_id WHERE i.codigo=?").get(cs[9]).e === 'esperando');

// ---- semana nova, sem acumular ----
const V = novo('Vera', 'Biologia', 4), cv = dar(V, 'Biologia', 8);   // fez 0 na semana passada
db.prepare("UPDATE conferencias SET respondido_em='2026-11-11T15:00:00Z' WHERE professor_id=? AND estado<>'esperando'").run(L);
ok('… e contam nesta semana', (await semana('Lia')).semana.feitas === 3);
env.ATLAS_HOJE_TESTE = '2026-11-16';
s = await semana('Lia'); ok('Na semana seguinte a barra recomeça e as questões voltam', s.semana.feitas === 0 && s.itens.length === 1 && s.semana.teto === 3, JSON.stringify(s));
env.ATLAS_HOJE_TESTE = HOJE;
s = await semana('Vera'); ok('Quem não fez nada antes não ganha a mais', s.semana.teto === 3, JSON.stringify(s));
for (const c of cv.slice(0, 2)) await manda('Vera', c);
const seg = '2026-11-09';
const quando = (c, t) => db.prepare('UPDATE conferencias SET respondido_em=? WHERE item_id=(SELECT id FROM itens WHERE codigo=?)').run(t, c);
quando(cv[0], seg + 'T02:59:59Z'); quando(cv[1], seg + 'T03:00:00Z');
ok('A semana vira à meia-noite de domingo para segunda, hora de Belém', (await semana('Vera')).semana.feitas === 1);

// ---- devolver a outra disciplina não gasta; quem já passou do máximo não vê o total ----
db.prepare("UPDATE conferencias SET respondido_em=NULL, estado='esperando' WHERE professor_id=?").run(V);
r = await call('/api/itens/conferir/' + cv[7] + '/devolver', { method: 'POST', token: 'Vera', body: {} });
ok('"Não é da minha disciplina" não gasta a semana', r.status === 200 && (await semana('Vera')).semana.feitas === 0, JSON.stringify(r.data));
const M = novo('Muitas', 'Biologia', 4), cm = dar(M, 'Biologia', 30);
db.prepare("UPDATE conferencias SET estado='conferida', respondido_em=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE professor_id=? AND item_id IN (SELECT id FROM itens WHERE codigo<=?)").run(M, cm[25]);
s = await semana('Muitas'); ok('Quem já tinha passado do máximo não fica sabendo o total', s.semana.feitas === 3 && !JSON.stringify(s).includes('26'), JSON.stringify(s));

// ---- a tela ----
const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.route('**/*', async route => {
  const q = route.request(), u = new URL(q.url());
  if (u.hostname.startsWith('atlas-api.')) {
    const a = await call(u.pathname + u.search, { method: q.method(), token: (q.headers().authorization || '').replace(/^Bearer /, ''), body: q.postData() ? JSON.parse(q.postData()) : undefined });
    return route.fulfill({ status: a.status, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' }, contentType: 'application/json', body: JSON.stringify(a.data) });
  }
  const p = REPO + 'atlas/' + u.pathname.slice(1);
  if (u.origin !== ORIGEM || !fs.existsSync(p) || !fs.statSync(p).isFile()) return route.abort();
  const e = p.split('.').pop(); route.fulfill({ status: 200, contentType: { html: 'text/html', js: 'application/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml' }[e] || 'image/png', body: fs.readFileSync(p) });
});
const page = await ctx.newPage(), erros = []; page.setDefaultTimeout(12000); page.on('pageerror', e => erros.push(e.message));
const foto = async n => { if (process.env.ATLAS_PRINTS) await page.screenshot({ path: process.env.ATLAS_PRINTS + '/' + n + '.png', fullPage: true }); };
const entra = async t => { await page.goto(ORIGEM + '/index.html'); await page.evaluate(t => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: t, expira_em: '2099-01-01T00:00:00Z', usuario: {} })), t); await page.goto(ORIGEM + '/professor-conferir.html'); await page.waitForSelector('#semana:not([hidden])'); };
const T = novo('Tina', 'Biologia', 20), ct = dar(T, 'Biologia', 40);
for (const c of ct.slice(0, 6)) await manda('Tina', c);
await entra('Tina');
let t = (await page.textContent('#lista-view')).replace(/\s+/g, ' ');
ok('Tela: máximo da semana e aviso de que não é obrigatório', /Máximo: 15 questões por semana/.test(t) && /Não é obrigatório catalogar 15 questões\. Esse é só o número máximo por semana\. Faça quantas puder\./.test(t), t);
ok('Tela: barra com 15 pedaços, 6 verdes', await page.locator('#sm-barra i').count() === 15 && await page.locator('#sm-barra i.f').count() === 6);
ok('Tela: só os números permitidos (15 e o código)', [...new Set(t.replace(/X\d+/g, '').replace(/Questão fictícia \d+/g, '').match(/\d+/g))].join() === '15', t);
await foto('semana-1');
await page.click('#b-proxima'); await page.waitForSelector('#ver-view:not([hidden])'); 
ok('Tela da questão: nada de "k de n"', await page.isHidden('#vc-nav'));
// chega ao máximo em outra aba enquanto esta está com a questão aberta
for (const c of ct.slice(7, 16)) await manda('Tina', c);
await page.evaluate(() => voltar('')); await page.waitForSelector('.sm-fim');
t = (await page.textContent('#lista-view')).replace(/\s+/g, ' ');
ok('Tela no máximo: avisa, diz quando reabre, sem questão e sem o aviso amarelo', t.includes('Você chegou ao máximo desta semana.A catalogação reabre na segunda-feira, ' + dm + '.') && !(await page.$('#b-proxima')) && await page.isHidden('#sm-livre') && await page.locator('#sm-barra i.f').count() === 15, t);
await foto('semana-2');
await page.setViewportSize({ width: 390, height: 800 }); await entra('Vera');
ok('Celular: a tela cabe na largura', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await foto('semana-3');
ok('Nenhum erro na tela', erros.length === 0, erros);
await browser.close();
for (const [x, n, e] of results) console.log(x, n, x === 'FALHOU' ? '→ ' + e : '');
console.log(results.filter(x => x[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
