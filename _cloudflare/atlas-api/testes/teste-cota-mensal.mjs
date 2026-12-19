// Cota mensal do professor (18/12/2026): CH × 5,25 de 30 a 150, mês de sexta a quinta (última quinta do mês), fila de 10
// com reposição, prioridade (sem classificação, gabarito da IA, automática, ENEM por último), barra sem números,
// fechamento do mês, Excel e e-mail das 8h da segunda. Dados fictícios.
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
// O relógio do banco fica preso no dia do teste (a hora real não pode decidir em que mês cai a resposta).
let AGORA = '2027-02-10T15:00:00Z';
const relogio = sql => sql.split("strftime('%Y-%m-%dT%H:%M:%SZ','now')").join("'" + AGORA + "'");
const stmt = (sql0, args = []) => { const sql = relogio(sql0); return ({ bind: (...a) => stmt(sql, a),
  run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({ results: db.prepare(sql).all(...args) }) }); };
let quebrarBatch = false;
const HOJE = '2027-02-10';   // uma quarta-feira; o mês de fevereiro vai de 29/01 a 25/02
const env = { ATLAS_HOJE_TESTE: HOJE, ADMIN_EMAIL: 'adm@example.com', MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', MS_REMETENTE: 'remetente@exemplo.test',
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
function criar(disc, extra = {}, aviso = null, autor = adm) { const c = 'X' + String(1000000 + ++seq);
  const id = Number(db.prepare("INSERT INTO itens (codigo,disciplina,autor_id,situacao,versao_atual) VALUES (?,?,?,'analise',1)").run(c, disc, autor).lastInsertRowid);
  db.prepare('INSERT INTO item_versoes (item_id,versao,dados,autor_id) VALUES (?,1,?,?)').run(id, JSON.stringify({ ...dados, comando: '<p>Questão fictícia ' + seq + '</p>', ...extra }), adm);
  if (aviso) db.prepare("INSERT INTO eventos (usuario_id,acao,item_id,detalhe) VALUES (?,'item_enviado',?,?)").run(adm, id, JSON.stringify({ avisos: [{ onde: 'Gabarito', problema: aviso }] }));
  return c; }
function dar(prof, disc, n) { const cs = [];
  for (let k = 0; k < n; k++) { const c = criar(disc); db.prepare('INSERT INTO conferencias (item_id, professor_id) SELECT id, ? FROM itens WHERE codigo=?').run(prof, c); cs.push(c); }
  return cs; }
const lista = async t => (await call('/api/itens/conferir', { token: t })).data;
const PROBLEMA = { estado: 'problema', motivo: 'Figura trocada.' };
const manda = (t, c, body = PROBLEMA) => call('/api/itens/conferir/' + c, { method: 'POST', token: t, body });
const feitas = id => db.prepare("SELECT COUNT(*) n FROM conferencias WHERE professor_id=? AND estado<>'esperando'").get(id).n;

const CM = await import(pathToFileURL(A + 'catalogacao-mensal.js').href);

// ---- a conta da cota e o calendário ----
for (const [ch, c] of [[1, 30], [4, 30], [6, 32], [10, 53], [16, 84], [20, 105], [24, 126], [28, 147], [29, 150], [40, 150]])
  ok('CH ' + ch + ': cota de ' + c, CM.cotaDaCh(ch) === c, CM.cotaDaCh(ch));
ok('Última quinta de jan/2027 = 28/01', CM.ultimaQuinta(2027, 1).toISOString().slice(0, 10) === '2027-01-28');
const fev = CM.cicloDe('2027-02-10');
ok('Fevereiro vai de sexta 29/01 a quinta 25/02, relatório na segunda 01/03', fev.mes === '2027-02' && fev.inicio === '2027-01-29' && fev.fim === '2027-02-25' && fev.envio === '2027-03-01', JSON.stringify(fev));
ok('Sexta 26/02 já é março', CM.cicloDe('2027-02-26').mes === '2027-03' && CM.cicloDe('2027-02-25').mes === '2027-02');
ok('Janeiro de 2027 começa em 01/01 (dez/2026 acaba na quinta 31/12)', CM.cicloDe('2027-01-05').inicio === '2027-01-01' && CM.cicloDe('2027-01-05').fim === '2027-01-28');
ok('Dezembro vira janeiro do ano seguinte', CM.cicloDe('2027-12-31').mes === '2028-01', CM.cicloDe('2027-12-31').mes);

// ---- fila de 10, reposição e prioridade ----
const G = novo('Gil', 'Geografia', 10);    // cota 53
const enem = Array.from({ length: 3 }, () => criar('Geografia', { assunto: 'Clima', origem: 'enem' }));
const auto = Array.from({ length: 6 }, () => criar('Geografia', { assunto: 'Relevo' }));
for (const c of auto) db.prepare("INSERT INTO eventos (usuario_id,acao,item_id,detalhe) SELECT ?, 'assunto_sugerido', id, '{\"versao\":1}' FROM itens WHERE codigo=?").run(adm, c);
for (const c of enem) db.prepare("INSERT INTO eventos (usuario_id,acao,item_id,detalhe) SELECT ?, 'assunto_sugerido', id, '{\"versao\":1}' FROM itens WHERE codigo=?").run(adm, c);
const ia = Array.from({ length: 3 }, () => criar('Geografia', { assunto: 'Solo' }, 'Gabarito sugerido pela IA (B), sem gabarito oficial.'));
for (const c of ia) db.prepare("INSERT INTO eventos (usuario_id,acao,item_id,detalhe) SELECT ?, 'assunto_sugerido', id, '{\"versao\":1}' FROM itens WHERE codigo=?").run(adm, c);
const semClasse = Array.from({ length: 2 }, () => criar('Geografia'));
const doGil = criar('Geografia', {}, null, G);
let s = await lista('Gil');
const cods = s.itens.map(i => i.codigo);
ok('Recebe 10 por vez', s.itens.length === 10, s.itens.length);
ok('Ordem: sem classificação, gabarito da IA, automática; ENEM fica de fora enquanto há outras', cods.slice(0, 2).join() === semClasse.join() && cods.slice(2, 5).join() === ia.join() && cods.slice(5).join() === auto.slice(0, 5).join() && !enem.some(c => cods.includes(c)), cods.join());
ok('Nunca a questão que ele mesmo escreveu', !cods.includes(doGil));
ok('Selos: sem classificação e gabarito da IA', s.itens[0].sem_classificacao === true && s.itens[0].gabarito_ia === false && s.itens[2].gabarito_ia === true && s.itens[2].sem_classificacao === false);
ok('O professor recebe só a barra: nada de cota nem de quantas fez', JSON.stringify(Object.keys(s.progresso).sort()) === '["ate","avanco","completo","fora","reabre"]' && s.progresso.avanco === 0 && s.progresso.ate === '25/02', JSON.stringify(s.progresso));
const S2 = novo('Sara', 'Geografia', 10);
const s2 = await lista('Sara');
ok('Outro professor da disciplina pega as seguintes, sem repetir', s2.itens.length === 4 && !s2.itens.some(i => cods.includes(i.codigo)) && s2.itens.slice(-3).every(i => enem.includes(i.codigo)), s2.itens.map(i => i.codigo).join());
let r = await manda('Gil', cods[0]);
s = await lista('Gil');
ok('Catalogou uma: a lista continua com 10 se ainda houver questão', r.status === 200 && s.itens.length === 9 && !s.itens.some(i => i.codigo === cods[0]), s.itens.length + ' ' + JSON.stringify(r.data));

// ---- chegar à cota ----
const L = novo('Lia', 'Biologia', 4), cs = dar(L, 'Biologia', 3);   // cota 30
for (let k = 0; k < 40; k++) criar('Biologia');
s = await lista('Lia');
ok('A fila completa até 10 (3 já distribuídas + 7 novas)', s.itens.length === 10, s.itens.length);
r = await manda('Lia', cs[0]); ok('1ª do mês', r.status === 200, JSON.stringify(r.data));
ok('A resposta do envio não conta nada', !/\d+ (de|quest)|contagem|esperando|feitas/.test(JSON.stringify(r.data)), JSON.stringify(r.data));
quebrarBatch = true; r = await manda('Lia', cs[1]); quebrarBatch = false;
ok('Se a gravação falha, a questão volta a esperar e não gasta a cota', r.status >= 500 && feitas(L) === 1, r.status + ' ' + feitas(L));
db.prepare("UPDATE conferencias SET estado='conferida', respondido_em='2027-02-10T16:00:00Z' WHERE professor_id=? AND estado='esperando'").run(L);
while (feitas(L) < 28) { const c = criar('Biologia'); db.prepare("INSERT INTO conferencias (item_id, professor_id, estado, respondido_em) SELECT id, ?, 'conferida', '2027-02-10T16:00:00Z' FROM itens WHERE codigo=?").run(L, c); }
s = await lista('Lia');
ok('Faltando 2: a fila mostra só 2', s.itens.length === 2 && feitas(L) === 28, s.itens.length + ' / ' + feitas(L));
ok('A barra anda em degraus de 5%, sem o número exato', s.progresso.avanco === 0.95 && s.progresso.completo === false, JSON.stringify(s.progresso));
r = await Promise.all(s.itens.map(i => manda('Lia', i.codigo)));
s = await lista('Lia');
ok('Na cota: não vem mais questão, barra cheia', s.itens.length === 0 && s.progresso.completo === true && s.progresso.avanco === 1, JSON.stringify(s));
const extra = dar(L, 'Biologia', 1)[0];
r = await manda('Lia', extra);
ok('Envio depois da cota é recusado, com a sexta em que reabre', r.status === 409 && r.data.error.includes('completou a catalogação deste mês') && r.data.error.includes('sexta-feira, 26/02'), JSON.stringify(r.data));
const Z = novo('Zero', 'Biologia', 0); s = await lista('Zero');
ok('CH 0: fora da catalogação', s.itens.length === 0 && s.progresso.fora === true, JSON.stringify(s));

// ---- virada do mês ----
db.prepare("UPDATE conferencias SET respondido_em='2027-02-26T02:59:59Z' WHERE professor_id=? AND estado<>'esperando'").run(L);
env.ATLAS_HOJE_TESTE = '2027-02-26'; AGORA = '2027-02-26T15:00:00Z';
s = await lista('Lia'); ok('Na sexta 26/02 (0h de Belém) a barra recomeça', s.progresso.avanco === 0 && s.itens.length === 10, JSON.stringify(s.progresso));
env.ATLAS_HOJE_TESTE = HOJE; AGORA = '2027-02-10T15:00:00Z';

// ---- relatório do ADM, fechamento e e-mail ----
const tAdm = 'adm-token'; sessao(tAdm, 'adm', 'adm@example.com', adm);
r = await call('/api/adm/relatorio/catalogacao', { token: tAdm });
const lia = r.data && r.data.mes.linhas.find(l => l.nome === 'Lia');
ok('ADM: vê o mês ao vivo com cota, feitas e %', r.status === 200 && r.data.mes.aberto === true && lia && lia.cota === 30 && lia.feitas === 30 && lia.pct === 1, JSON.stringify(r.data).slice(0, 300));
ok('ADM: CH 0 não aparece', !r.data.mes.linhas.some(l => l.nome === 'Zero'));
const res = await worker.fetch(new Request('https://atlas-api.test/api/adm/relatorio/catalogacao.xlsx?mes=2027-02', { headers: { Origin: ORIGEM, Authorization: 'Bearer ' + tAdm } }), env, { waitUntil() {} });
const xl = new Uint8Array(await res.arrayBuffer());
ok('ADM: baixa o Excel do mês', res.status === 200 && xl[0] === 0x50 && xl[1] === 0x4b && /attachment; filename="ATLAS_catalogacao_2027-02.xlsx"/.test(res.headers.get('Content-Disposition')), res.status);
fs.writeFileSync((process.env.ATLAS_TESTE_TMP || '/tmp') + '/cota-mensal-teste.xlsx', xl);
// fecha fevereiro na madrugada de sexta 26/02 e manda na segunda 01/03 às 8h
const r2 = new Map(); env.IMAGENS = { get: async k => r2.has(k) ? { body: r2.get(k) } : null, list: async () => ({ objects: [] }), put: async (k, v) => r2.set(k, new TextEncoder().encode(v)) };
await env.IMAGENS.put('programados/destinatarios-relatorio.json', JSON.stringify({ para: ['direcao@exemplo.test', 'rh@exemplo.test'] }));
const enviados = [], fetchReal = globalThis.fetch;
globalThis.fetch = async (url, o) => { if (String(url).startsWith('https://login.microsoftonline.com/')) return new Response(JSON.stringify({ access_token: 'tk', expires_in: 3600 }));
  if (String(url).includes('/sendMail')) { enviados.push(JSON.parse(o.body).message); return new Response(null, { status: 202 }); } return fetchReal(url, o); };
const cron = async (c, dia) => { env.ATLAS_HOJE_TESTE = dia; const ctx = { p: [], waitUntil(x) { this.p.push(x); } }; await worker.scheduled({ cron: c }, env, ctx); await Promise.allSettled(ctx.p); };
db.prepare("UPDATE conferencias SET respondido_em='2027-02-20T15:00:00Z' WHERE professor_id=? AND estado<>'esperando'").run(L);
await cron('0 11 * * *', '2027-02-26');
ok('Sexta 26/02 às 8h: ainda não manda (só na segunda)', enviados.length === 0);
await cron('17 6 * * *', '2027-02-26');
const fotoMes = db.prepare("SELECT valor FROM meta WHERE chave='catalogacao_mes_2027-02'").get();
ok('Madrugada de sexta: a foto de fevereiro fica guardada', !!fotoMes && JSON.parse(fotoMes.valor).linhas.find(l => l.nome === 'Lia').feitas === 30, fotoMes && fotoMes.valor.slice(0, 200));
db.prepare('UPDATE usuarios SET carga_horaria=20 WHERE id=?').run(L);
await cron('0 11 * * *', '2027-03-01');
ok('Segunda 01/03 às 8h: sai um e-mail aos destinatários, com o Excel', enviados.length === 1 && enviados[0].toRecipients.map(x => x.emailAddress.address).join() === 'direcao@exemplo.test,rh@exemplo.test' && enviados[0].attachments[0].name === 'ATLAS_catalogacao_2027-02.xlsx' && /fevereiro\/2027/.test(enviados[0].subject), JSON.stringify(enviados.map(e => e.subject)));
ok('O e-mail usa a foto: a CH mudada depois não altera o mês fechado', /<b>100%<\/b>|100%/.test(enviados[0].body.content) && JSON.parse(db.prepare("SELECT valor FROM meta WHERE chave='catalogacao_mes_2027-02'").get().valor).linhas.find(l => l.nome === 'Lia').cota === 30);
await cron('0 11 * * *', '2027-03-02');
ok('Não repete no dia seguinte', enviados.length === 1);
await cron('0 11 * * *', '2027-01-04');
ok('Dezembro de 2026 não gera relatório (a cota começa em janeiro)', enviados.length === 1);
globalThis.fetch = fetchReal; env.ATLAS_HOJE_TESTE = HOJE;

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
const entra = async t => { await page.goto(ORIGEM + '/index.html'); await page.evaluate(t => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: t, expira_em: '2099-01-01T00:00:00Z', usuario: {} })), t); await page.goto(ORIGEM + '/professor-conferir.html'); await page.waitForSelector('#mes:not([hidden])'); };
const T = novo('Tina', 'Biologia', 20), ct = dar(T, 'Biologia', 12);   // cota 105
for (const c of ct.slice(0, 2)) await manda('Tina', c);
db.prepare("INSERT INTO eventos (usuario_id,acao,item_id,detalhe) SELECT ?, 'item_enviado', id, ? FROM itens WHERE codigo=?").run(adm, JSON.stringify({ avisos: [{ onde: 'Gabarito', problema: 'Gabarito sugerido pela IA (B), sem gabarito oficial.' }] }), ct[2]);
await entra('Tina');
let t = (await page.textContent('#lista-view')).replace(/\s+/g, ' ');
ok('Tela: barra do mês, sem legenda e sem número', /Seu avanço neste mês \(vai até a quinta-feira, 25\/02\)/.test(t) && await page.locator('#pr-fill').count() === 1 && !/máximo|mínimo|cota|\d+ quest/i.test(t), t.slice(0, 300));
ok('Tela: 10 questões, com selos', await page.locator('#lista .prox').count() === 10 && await page.locator('#lista .selo.ia').count() === 1 && await page.locator('#lista .selo.sc').count() === 10, await page.locator('#lista .prox').count());
ok('Tela: só os números permitidos (data e códigos)', [...new Set(t.replace(/X\d+/g, '').replace(/Questão fictícia \d+/g, '').replace('25/02', '').match(/\d+/g) || [])].length === 0, t);
const larg = await page.evaluate(() => getComputedStyle(document.querySelector('#pr-fill')).backgroundImage);
ok('Tela: a barra tem o degradê do vermelho ao verde', /linear-gradient/.test(larg), larg);
await foto('cota-mensal-1');
await page.locator('#lista .prox', { hasText: ct[2] }).getByText('Catalogar').click(); await page.waitForSelector('#ver-view:not([hidden])');
ok('Questão com gabarito da IA: aviso roxo pedindo para conferir', await page.isVisible('#q-ia'));
await foto('cota-mensal-2');
for (const c of ct.slice(3, 12)) await manda('Tina', c);
db.prepare("UPDATE conferencias SET estado='conferida', respondido_em='2027-02-10T16:00:00Z' WHERE professor_id=? AND estado='esperando'").run(T);
for (let k = 0; k < 94; k++) { const c = criar('Biologia'); db.prepare("INSERT INTO conferencias (item_id, professor_id, estado, respondido_em) SELECT id, ?, 'conferida', '2027-02-10T16:00:00Z' FROM itens WHERE codigo=?").run(T, c); }
await page.evaluate(() => voltar('')); await page.waitForSelector('.sm-fim');
t = (await page.textContent('#lista-view')).replace(/\s+/g, ' ');
ok('Tela na cota: avisa, diz quando reabre, sem questão', t.includes('Você completou a catalogação deste mês.') && t.includes('sexta-feira, 26/02') && !(await page.$('#b-proxima')), t);
await foto('cota-mensal-3');
await page.setViewportSize({ width: 390, height: 800 }); await entra('Gil');
ok('Celular: a tela cabe na largura', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await foto('cota-mensal-4');
await page.setViewportSize({ width: 1400, height: 900 });
await page.goto(ORIGEM + '/index.html'); await page.evaluate(t => sessionStorage.setItem('atlas_adm_token', t), tAdm);
await page.goto(ORIGEM + '/admin-relatorio.html'); await page.waitForSelector('#cm-tabela table.cm');
const cmTxt = (await page.textContent('#cm-painel')).replace(/\s+/g, ' ');
const celLia = await page.locator('#cm-tabela tr', { hasText: 'Lia' }).locator('td').allTextContents();
ok('ADM: Relatório abre no mês em andamento, com abas e os números da Lia', /Fevereiro\/2027 \(29\/01 a 25\/02\) · em andamento/.test(cmTxt) && /Ano todo/.test(cmTxt) && celLia.slice(0, 6).join('|') === 'Lia|Biologia|20|105|30|29%', celLia.join('|'));
await page.locator('#cm-abas button', { hasText: 'Ano todo' }).click(); await page.waitForSelector('#cm-tabela th:has-text("Média")');
ok('ADM: aba Ano todo com a média', (await page.locator('#cm-tabela tr', { hasText: 'Lia' }).locator('td').allTextContents()).join('|').startsWith('Lia|Biologia|0%|29%'), (await page.locator('#cm-tabela tr', { hasText: 'Lia' }).locator('td').allTextContents()).join('|'));
await page.locator('#cm-abas button', { hasText: 'Fevereiro' }).click();
await page.locator('#cm-painel').screenshot({ path: (process.env.ATLAS_PRINTS || process.env.ATLAS_TESTE_TMP || '/tmp') + '/cota-mensal-adm.png' });
ok('Nenhum erro na tela', erros.length === 0, erros);
await browser.close();
for (const [x, n, e] of results) console.log(x, n, x === 'FALHOU' ? '→ ' + e : '');
console.log(results.filter(x => x[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
