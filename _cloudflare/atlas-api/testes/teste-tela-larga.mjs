// Tela larga de Questões (monitor de 49") e exclusão de pessoa sem histórico (16/12/2026). Dados fictícios.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 160)]);

// ---- D1 falso (SQLite real) ----
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8'));
function stmt(sql, args = []) {
  return {
    bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) })
  };
}
const DB = { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
const CLIENT = '432003570373-cscu1nvoldack2luihm9lnlsi9q2p115.apps.googleusercontent.com';
const mails = [];
const env = { ATLAS_HOJE_TESTE: '2026-11-13', DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ATLAS_MAILER_URL: 'https://mailer.test/exec', ATLAS_MAILER_SECRET: 's' };
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'teste1', alg: 'RS256', use: 'sig' }] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
  if (String(url) === 'https://mailer.test/exec') { mails.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } }); }
  return realFetch(url, opts);
};
const b64u = b => Buffer.from(b).toString('base64url');
async function jwt(claims) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT, sub: '123', email: 'marinhomalcher@gmail.com', email_verified: true, name: 'Marinho', iat: now, exp: now + 3600, ...claims };
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'teste1', typ: 'JWT' })) + '.' + b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(head));
  return head + '.' + b64u(new Uint8Array(sig));
}
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Origin: ORIGIN };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
env.ATLAS_AVISOS_ATIVOS = '1';   // os avisos por e-mail ficam ligados neste teste
const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;

db.exec(`INSERT INTO usuarios (nome,email,disciplina,papel,ativo) VALUES
 ('Autora Ficticia','autora@grupoideal.com.br','Geografia','professor',1),
 ('Saiu Sem Nada','saiu.nada@grupoideal.com.br','Biologia','professor',0),
 ('Saiu Com Questao','saiu.questao@grupoideal.com.br','Biologia','professor',0),
 ('Saiu Pela Tela','saiu.tela@grupoideal.com.br','Física','professor',0);`);
const uid = e => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(e + '@grupoideal.com.br')?.id;
let n = 3000000;
function item(autor, disc, situacao, dados) {
  const codigo = 'F' + String(++n);
  const id = Number(db.prepare('INSERT INTO itens (codigo, disciplina, autor_id, situacao) VALUES (?, ?, ?, ?)').run(codigo, disc, autor, situacao).lastInsertRowid);
  db.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, 1, ?, ?)').run(id, JSON.stringify({ etapa: 'em', origem: 'autoral', dificuldade: 'Média', assunto: 'Clima', ...dados }), autor);
  return codigo;
}
const alts = { 'alt-a': '<p>um</p>', 'alt-b': 'dois', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'C' };

// ---- Excluir pessoa: servidor ----
const exc = (id, token = tAdm) => call('/api/adm/pessoas/' + id, { method: 'DELETE', token });
item(uid('saiu.questao'), 'Biologia', 'descartado', { comando: 'x' });
let r = await exc(uid('saiu.nada'), '');
ok('Sem login de ADM não exclui', r.status === 401 && !!uid('saiu.nada'), r.status);
r = await exc(uid('autora'));
ok('Pessoa ativa não é excluída', r.status === 409 && /Desative/.test(r.data.error) && !!uid('autora'), r.data.error);
r = await exc(uid('saiu.questao'));
ok('Quem tem questão não é excluído, e o aviso diz por quê', r.status === 409 && /questões: 1/.test(r.data.error) && !!uid('saiu.questao'), r.data.error);
{ const id = uid('saiu.nada');
  db.prepare('INSERT INTO professor_series (usuario_id, serie) VALUES (?, 1)').run(id);
  db.prepare("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie) VALUES (?, 'BC', 'EM', '1')").run(id);
  db.prepare("INSERT INTO eventos (usuario_id, acao) VALUES (?, 'login')").run(id);
  r = await exc(id);
  ok('Quem não tem histórico é apagado junto com séries, coordenação e acessos', r.status === 200 && !uid('saiu.nada') && !r.data.pessoas.some(p => p.id === id) &&
    !db.prepare('SELECT 1 FROM professor_series WHERE usuario_id = ?').get(id) && !db.prepare('SELECT 1 FROM coordenadores WHERE usuario_id = ?').get(id), JSON.stringify(r.data).slice(0, 150));
  ok('A exclusão fica registrada com o nome de quem saiu', /Saiu Sem Nada/.test(db.prepare("SELECT detalhe FROM eventos WHERE acao = 'pessoa_excluida'").get()?.detalhe || ''));
  r = await exc(id); ok('Excluir de novo: não encontrada', r.status === 404); }
{ // toda tabela que aponta para usuarios precisa estar prevista na exclusão
  const fonte = fs.readFileSync(REPO + '_cloudflare/atlas-api/pessoas.js', 'utf8');
  const faltam = db.prepare("SELECT m.name t FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND f.\"table\" = 'usuarios'").all().map(x => x.t).filter(t => !new RegExp("'" + t + "'|" + t + ' SET').test(fonte));
  ok('Todas as tabelas ligadas a pessoas estão previstas na exclusão', !faltam.length, faltam.join(', ')); }

// ---- Lista com o começo do comando ----
const autora = uid('autora');
for (let i = 1; i <= 60; i++) item(autora, 'Geografia', i % 2 ? 'analise' : 'aprovado', { comando: '<p>Pergunta fictícia número ' + i + ' sobre o clima?</p>', ...alts,
  ...(i === 5 ? {} : { 'texto-base': '<p>' + 'Texto-base inventado para o teste. '.repeat(i === 2 ? 220 : 12) + '</p>', referencia: 'Fonte fictícia.' }) });
r = await call('/api/adm/banco?disciplina=Geografia&situacao=todas', { token: tAdm });
ok('A lista traz o começo do comando, curto', /Pergunta fictícia número 1 /.test(r.data.itens[0].inicio) && r.data.itens.every(i => i.inicio.length <= 300), r.data.itens[0].inicio);

// ---- Abrir a questão sem esperar pelas repetidas ----
{ const todas = r.data.itens.map(i => i.codigo), primeira = await call('/api/adm/itens/' + todas[0], { token: tAdm }), completo = await call('/api/adm/itens/' + todas[0], { token: tAdm }), rapido = await call('/api/adm/itens/' + todas[0] + '?repetidas=depois', { token: tAdm }), so = await call('/api/adm/itens/' + todas[0] + '/repetidas', { token: tAdm });
  const semRep = x => JSON.stringify({ ...x.data.item, repetidas: 0 }), cods2 = l => l.map(x => x.codigo).join();
  ok('A resposta rápida é igual à completa, só sem as repetidas', completo.data.item.repetidas.length > 0 && rapido.data.item.repetidas.length === 0 && semRep(completo) === semRep(rapido), completo.data.item.repetidas.length + ' / ' + rapido.data.item.repetidas.length + ' / ' + (semRep(completo) === semRep(rapido)));
  ok('As repetidas, pedidas à parte, são as mesmas', so.status === 200 && cods2(so.data.repetidas) === cods2(completo.data.item.repetidas) && so.data.repetidas.every(x => !('id' in x) && !x.dados));
  ok('Repetidas à parte também exige login de ADM', (await call('/api/adm/itens/' + todas[0] + '/repetidas')).status === 401 && (await call('/api/adm/itens/' + todas[0] + '/repetidas', { method: 'POST', body: {}, token: tAdm })).status === 404); }

// ---- Telas ----
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 4096, height: 1040 } });
const tipos = { html: 'text/html', js: 'application/javascript', json: 'application/json', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
await ctx.route('https://atlas.provasideal.com.br/**', route => { const f = new URL(route.request().url()).pathname.slice(1), p = REPO + 'atlas/' + f;
  if (!f || !fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
  route.fulfill({ status: 200, contentType: tipos[f.split('.').pop()] || 'text/plain', body: fs.readFileSync(p) }); });
let demora = 0; const pedidos = [];
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => { const q = route.request(); if (/\/itens\//.test(q.url())) { pedidos.push(q.url()); if (demora) await new Promise(r => setTimeout(r, demora)); }
  const res = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { ...q.headers(), origin: ORIGIN }, body: ['GET', 'HEAD', 'OPTIONS'].includes(q.method()) ? undefined : q.postData() }), env);
  route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }); });
await ctx.addInitScript(t => sessionStorage.setItem('atlas_adm_token', t), tAdm);
const page = await ctx.newPage(); const errosJs = []; page.on('pageerror', e => errosJs.push(e.message));
const foto = nome => process.env.ATLAS_PRINTS ? page.screenshot({ path: process.env.ATLAS_PRINTS + '/' + nome + '.png' }) : null;
const naTela = cod => page.waitForFunction(c => !document.querySelector('#details').hasAttribute('aria-busy') && document.querySelector('#det-title').textContent.includes(c), cod);
const caixa = s => page.locator(s).boundingBox();
const semRolagemLateral = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
await page.goto('https://atlas.provasideal.com.br/admin-questoes.html'); await page.waitForSelector('#lista-q button');
await page.selectOption('#f-disciplina', 'Geografia'); await page.waitForFunction(() => /^61|^60/.test(document.querySelector('#nav-total').textContent));
const cods = (await call('/api/adm/banco?disciplina=Geografia&situacao=todas', { token: tAdm })).data.itens.map(i => i.codigo);
await naTela(cods[0]); await foto('larga-4096');
{ const R = await caixa('.col-resumo'), L = await caixa('.col-lista'), C = await caixa('.col-centro'), D = await caixa('.col-dados'), F = await caixa('.col-filtros>.caixa:first-child');
  ok('4096: cinco colunas, na ordem resumo, lista, questão, dados e filtros', R && L && C && D && F && R.x < L.x && L.x < C.x && C.x < D.x && D.x < F.x && Math.abs(D.y - F.y) < 3, JSON.stringify([R?.x, L?.x, C?.x, D?.x, F?.x]));
  ok('4096: a página usa a largura toda', R.x < 60 && F.x + F.width > 4036 && await semRolagemLateral(), JSON.stringify([R.x, F.x + F.width])); }
{ const b = await caixa('.q-base'), a = await caixa('.q-resp'); ok('4096: texto-base à esquerda, comando e alternativas à direita', b.x + b.width <= a.x + 1 && Math.abs(a.y - b.y) < 3, JSON.stringify([b, a])); }
ok('A alternativa do gabarito fica marcada (só ela)', await page.$$eval('.choice', els => els.map(e => e.classList.contains('certa')).join()) === 'false,false,true,false,false');
await page.locator('#lista-q button').nth(3).click(); await naTela(cods[3]);
ok('Clicar na lista abre a questão e marca a linha', await page.inputValue('#nav-num') === '4' && await page.locator('#lista-q button').nth(3).getAttribute('aria-current') === 'true' && await page.locator('#lista-q [aria-current]').count() === 1);
await page.keyboard.press('ArrowRight'); await naTela(cods[4]);
ok('A seta do teclado anda também na lista', await page.locator('#lista-q button').nth(4).getAttribute('aria-current') === 'true');
ok('Questão sem texto-base fica em uma coluna só', await page.locator('.q-base').count() === 0 && (await caixa('.q-duas')).width <= 1401); await foto('larga-sem-base');
await page.click('#fix-item'); await page.locator('#lista-q button').nth(0).click(); await page.waitForTimeout(150);
ok('Editando, a lista não troca de questão (não perde o que foi digitado)', await page.locator('#edit-form').isVisible() && (await page.textContent('#det-title')).includes(cods[4]) && /Salve ou cancele/.test(await page.textContent('#app-status'))); await foto('larga-editar');
ok('O aviso aparece na própria lista, dentro da tela', await page.locator('#lista-aviso').isVisible() && (await caixa('#lista-aviso')).y < 1040);
await page.click('#cancel-edit'); ok('Cancelar a edição tira o aviso', await page.isHidden('#lista-aviso') && (await page.textContent('#app-status')) === '');
await page.click('#lista-prox'); await page.waitForFunction(() => document.querySelector('#lista-info').textContent === '51 a 60');
ok('Próximas: mostra o resto da lista e desliga o botão', await page.locator('#lista-q button').count() === 10 && await page.isDisabled('#lista-prox') && await page.inputValue('#nav-num') === '51');
await page.click('#lista-ant'); await page.waitForFunction(() => document.querySelector('#lista-info').textContent === '1 a 50');
await page.fill('#nav-num', '50'); await page.keyboard.press('Enter'); await naTela(cods[49]);
ok('Ir para a 50ª rola a lista até ela', await page.evaluate(() => { const b = document.querySelector('#lista-q [aria-current]').getBoundingClientRect(), R = document.querySelector('#lista-q').getBoundingClientRect(); return b.top >= R.top - 1 && b.bottom <= R.bottom + 1; }));
const seta = async (tecla, cod) => { await page.keyboard.press(tecla); await naTela(cod); };
await page.fill('#nav-num', '6'); await page.keyboard.press('Enter'); await naTela(cods[5]);
await seta('ArrowRight', cods[6]); await seta('ArrowRight', cods[7]); await seta('ArrowLeft', cods[6]);
ok('Setas navegam com o cursor na caixa do número', await page.inputValue('#nav-num') === '7' && await page.evaluate(() => document.activeElement.id) === 'nav-num');
await page.fill('#nav-num', '3'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
ok('Número digitado e ainda não confirmado: a seta só move o cursor', (await page.textContent('#det-title')).includes(cods[6]) && await page.inputValue('#nav-num') === '3'); await page.keyboard.press('Enter'); await naTela(cods[2]);
await page.focus('#f-situacao'); const sit = await page.inputValue('#f-situacao'); await seta('ArrowRight', cods[3]); await seta('ArrowLeft', cods[2]);
ok('Setas navegam com um filtro selecionado, sem mudar o filtro', await page.inputValue('#f-situacao') === sit);
await page.focus('#f-situacao'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(400);
ok('No filtro, ↑ ↓ continuam escolhendo a opção', await page.inputValue('#f-situacao') === sit); await page.fill('#nav-num', '3'); await page.keyboard.press('Enter'); await naTela(cods[2]);
await page.locator('#lista-q button').nth(1).click(); await naTela(cods[1]); await seta('ArrowDown', cods[2]); await seta('ArrowDown', cods[3]); await seta('ArrowUp', cods[2]);
ok('Depois de clicar na lista, ↑ ↓ navegam e o foco acompanha a linha marcada', await page.evaluate(() => document.activeElement.getAttribute('aria-current')) === 'true');
await page.click('.q-base'); await seta('ArrowDown', cods[3]); ok('↓ navega também depois de clicar no texto da questão', true);
await page.click('#nav-num'); await seta('ArrowDown', cods[4]); await seta('ArrowUp', cods[3]); ok('Na caixa do número, ↓ é a próxima e ↑ a anterior', await page.inputValue('#nav-num') === '4');
await page.fill('#nav-num', '50'); await page.keyboard.press('Enter'); await naTela(cods[49]); await page.locator('#lista-q button').nth(49).click(); await page.keyboard.press('ArrowDown'); await page.waitForFunction(() => document.querySelector('#nav-num').value === '51' && document.querySelector('#lista-info').textContent === '51 a 60'); await page.waitForTimeout(200); await seta('ArrowUp', cods[49]);
ok('↓ na última da página abre a página seguinte, e ↑ volta', await page.inputValue('#nav-num') === '50');
await page.fill('#f-q', 'Pergunta'); await page.waitForTimeout(900); const antesBusca = await page.inputValue('#nav-num'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200);
ok('Com texto na busca, ← → só movem o cursor', await page.inputValue('#nav-num') === antesBusca); await page.fill('#f-q', ''); await page.waitForTimeout(900);
await page.setViewportSize({ width: 1366, height: 680 }); await page.evaluate(() => document.activeElement.blur()); const n1366 = await page.inputValue('#nav-num'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(300);
ok('No notebook (sem a lista), ↓ continua rolando a página', await page.inputValue('#nav-num') === n1366 && await page.evaluate(() => scrollY) > 0);
for (const [w, h, lista, separada] of [[3350, 1040, true, true], [2900, 1040, true, true], [2560, 1300, false, true], [1920, 950, false, false], [1366, 680, false, false]]) {
  await page.setViewportSize({ width: w, height: h }); await page.fill('#nav-num', '1'); await page.keyboard.press('Enter'); await naTela(cods[0]);
  const D = await caixa('.col-dados'), F = await caixa('.col-filtros>.caixa:first-child');
  ok(w + ' de largura: ' + (lista ? 'com' : 'sem') + ' lista e dados ' + (separada ? 'em coluna própria' : 'embaixo dos filtros, como antes'),
    await page.locator('.col-lista').isVisible() === lista && (separada ? D.x < F.x : D.y > F.y && Math.abs(D.x - F.x) < 2) && await semRolagemLateral() && (await caixa('.col-centro')).width >= 500, JSON.stringify([D, F]));
  await foto('larga-' + w); }
ok('No notebook as alternativas continuam com "A) "', (await page.locator('.choice').first().innerText()).replace(/\s+/g, ' ').startsWith('A) um'), await page.locator('.choice').first().innerText());
await page.setViewportSize({ width: 4096, height: 1040 }); await page.click('#tab-pend'); ok('Pendências abre na tela larga', await page.isVisible('#sem-disc-panel') && await semRolagemLateral()); await foto('larga-pendencias');

// Servidor lento: a tela avisa qual questão está abrindo, e o conteúdo acompanha a última seta.
await page.setViewportSize({ width: 4096, height: 1040 }); await page.click('#tab-nav'); await page.fill('#nav-num', '1'); await page.keyboard.press('Enter'); await naTela(cods[0]);
await page.waitForSelector('.alerta-repetida'); ok('O aviso de repetida aparece depois que a questão abriu', await page.locator('.cod-rep').count() > 0);
// 20/12/2026: "Não é repetida" pelo ADM, com dupla confirmação
{ const antesNR = db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n;
  ok('Aviso de repetida tem o botão "Não é repetida…" por código', await page.locator('.alerta-repetida .nao-rep').count() === await page.locator('.cod-rep').count());
  await page.locator('.nao-rep').first().click(); await page.waitForSelector('.conf-nr:not([hidden])');
  ok('Não é repetida: abre a pergunta com os dois códigos e o botão verde apagado', /são questões diferentes/.test(await page.textContent('.conf-nr')) && await page.isDisabled('.ok-nr') && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === antesNR);
  await page.check('.nr-ok'); ok('Não é repetida: marcar a caixa libera o botão verde', await page.isEnabled('.ok-nr')); await foto('nao-repetida');
  await page.click('.nr-voltar'); ok('Não é repetida: Voltar fecha e não grava', await page.isHidden('.conf-nr') && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === antesNR);
  await page.locator('.nao-rep').first().click(); await page.check('.nr-ok'); await page.click('.ok-nr'); await page.waitForSelector('#rep-lugar .fix-box');
  ok('Não é repetida: confirmando, grava a dupla e mostra a mensagem', /marcadas como questões diferentes/.test(await page.textContent('#rep-lugar')) && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === antesNR + 1); }
await page.waitForTimeout(500); demora = 1500; pedidos.length = 0; await page.evaluate(() => document.activeElement.blur());
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
ok('Enquanto espera, a tela diz qual questão está abrindo e apaga a anterior', (await page.textContent('#det-title')).includes('Abrindo ' + cods[3]) && await page.$eval('#item-content', e => getComputedStyle(e).opacity) === '0.3'); await foto('larga-abrindo');
await naTela(cods[3]); ok('A questão mostrada é a da última seta', (await page.textContent('#item-content')).includes('número 4 ') && await page.getAttribute('#details', 'aria-busy') === null);
await page.waitForTimeout(2200); ok('As repetidas são procuradas só para a questão em que parou', pedidos.filter(u => u.endsWith('/repetidas')).length === 1 && pedidos.find(u => u.endsWith('/repetidas')).includes(cods[3]), pedidos.join(' ')); demora = 0;

// A próxima já fica pronta: a seta mostra a questão na hora, mesmo com o servidor lento.
await page.fill('#nav-num', '10'); await page.keyboard.press('Enter'); await naTela(cods[9]); await page.waitForTimeout(900); demora = 4000; await page.evaluate(() => document.activeElement.blur());
let t0 = Date.now(); await page.keyboard.press('ArrowRight'); await naTela(cods[10]); ok('Próxima questão aparece na hora com o servidor lento', Date.now() - t0 < 1000 && (await page.textContent('#item-content')).includes('número 11 '), (Date.now() - t0) + ' ms'); demora = 0;
await page.fill('#nav-num', '20'); await page.keyboard.press('Enter'); await naTela(cods[19]); await page.waitForTimeout(900);
{ const id = db.prepare('SELECT id FROM itens WHERE codigo = ?').get(cods[20]).id; db.prepare("UPDATE item_versoes SET dados = json_set(dados, '$.comando', '<p>Comando trocado por outra gravação?</p>') WHERE item_id = ?").run(id);
  await page.evaluate(() => api('/api/adm/nada', { method: 'POST', body: {} }).catch(() => {})); await page.keyboard.press('ArrowRight'); await naTela(cods[20]);
  ok('Depois de gravar, a questão guardada é descartada e vem a versão nova', (await page.textContent('#item-content')).includes('Comando trocado')); }
ok('Depois da última da página não há o que adiantar, e nada quebra', await page.evaluate(() => { pos = nav.length - 1; adiantar(); return true; })); await page.waitForTimeout(200);

// Questão do acervo com Bloom e dificuldade medida, mas sem assunto: salva sem mudar a situação; para aprovar, pede o assunto.
{ const c = item(autora, 'Artes', 'analise', { comando: '<p>Comando antigo fictício?</p>', ...alts, assunto: '', bloom: 'Compreender', dificuldade: 'Média', origem: 'acervo', tags: [] });
  const id = db.prepare('SELECT id FROM itens WHERE codigo = ?').get(c).id; db.prepare("INSERT INTO item_medidas (item_id, dificuldade, acerto, alunos, origem, chave) VALUES (?, 'Média', 50, 100, 'teste', 'x')").run(id);
  await page.evaluate(x => abrirCodigo(x), c); await naTela(c); await page.click('#fix-item'); await page.waitForSelector('#edit-form:not([hidden])'); await page.waitForTimeout(300);
  await page.evaluate(() => { const e = document.querySelector('#edit-form .rich-editor#comando, #edit-form #comando'); e.focus(); }); await page.keyboard.press('Control+End'); await page.keyboard.type(' Trocado');
  // imagens grandes coladas: o que chega ao servidor
  const colar = (w, h, ruido) => page.evaluate(async ([w, h, ruido]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; g.font = '40px Arial'; g.fillText('Imagem fictícia', 40, 80);
    if (ruido) { const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i++) if (i % 4 !== 3) d.data[i] = Math.random() * 256; g.putImageData(d, 0, 0); }
    const tipo = ruido ? 'image/jpeg' : 'image/png', b = await new Promise(r => c.toBlob(r, tipo, .9)); window.__enviadas = window.__enviadas || [];
    if (!window.__orig) { window.__orig = window.ATLAS_ENVIAR_IMAGEM; window.ATLAS_ENVIAR_IMAGEM = async x => { const i = await createImageBitmap(x); __enviadas.push([i.width, i.height, x.size]); return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; }; }
    const antes = __enviadas.length, el = document.querySelector('#edit-form .rich-editor#texto-base, #edit-form #texto-base'); el.focus(); const dt = new DataTransfer(); dt.items.add(new File([b], 'x', { type: tipo })); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    for (let i = 0; i < 100 && __enviadas.length === antes; i++) await new Promise(r => setTimeout(r, 100)); return __enviadas[antes] || null; }, [w, h, ruido]);
  const i3 = await colar(3000, 1500), i1 = await colar(900, 600), iPesada = await colar(2400, 2400, true);
  ok('Imagem de 3000 px é enviada com 2400 px', i3 && i3[0] === 2400 && i3[1] === 1200, JSON.stringify(i3)); ok('Imagem pequena não é esticada', i1 && i1[0] === 900 && i1[1] === 600, JSON.stringify(i1));
  ok('Imagem pesada demais desce de degrau e cabe no limite do servidor', iPesada && iPesada[2] <= 3 * 1024 * 1024 && iPesada[0] < 2400, JSON.stringify(iPesada));
  await page.click('#save-aprovar'); await page.waitForSelector('#edit-error:not([hidden])');
  ok('Sem assunto, "Salvar e aprovar" pede o assunto', /assunto/.test(await page.textContent('#edit-error')) && db.prepare('SELECT versao_atual v FROM itens WHERE id = ?').get(id).v === 1);
  // 19/12/2026: o botão Editar questão vira Salvar sem mudar a situação, no mesmo lugar
  ok('Topo: ao editar, "Editar questão" vira "Salvar sem mudar a situação" e aparecem Cancelar e Salvar e aprovar…', (await page.textContent('#fix-item')) === 'Salvar sem mudar a situação' && await page.isVisible('#top-cancelar') && await page.isVisible('#top-aprovar'));
  if (process.env.ATLAS_PRINTS) await page.locator('#details .actions.topo').screenshot({ path: process.env.ATLAS_PRINTS + '/topo-editando.png' }).catch(() => {});
  // 19/12/2026: dupla confirmação do "Salvar e aprovar"
  ok('Aprovar: aviso fechado e sem destaque (botão de contorno, "Salvar sem mudar" é o principal)', await page.isHidden('#aprovar-aviso') && /…/.test(await page.textContent('#save-aprovar')) && await page.evaluate(() => document.querySelector('#save-aprovar').classList.contains('secondary') && document.querySelector('#save-edit').classList.contains('primary')));
  await page.evaluate(() => { window.__faltava = classifEdit.faltando; classifEdit.faltando = () => ''; });
  await page.click('#save-aprovar');
  ok('Aprovar: o clique só abre o aviso, sem gravar', await page.isVisible('#aprovar-aviso') && /pula o professor e o supervisor/.test(await page.textContent('#aprovar-aviso')) && await page.isDisabled('#aa-confirma') && db.prepare('SELECT versao_atual v FROM itens WHERE id = ?').get(id).v === 1);
  await page.click('#aa-ok'); ok('Aprovar: marcar a caixa libera o botão verde, com o código da questão', await page.isEnabled('#aa-confirma') && (await page.textContent('#aa-confirma')).includes(await page.evaluate(() => current.codigo)));
  await page.locator('#aprovar-aviso').scrollIntoViewIfNeeded(); if (process.env.ATLAS_PRINTS) await page.locator('#edit-form .actions').first().locator('xpath=..').screenshot({ path: process.env.ATLAS_PRINTS + '/aprovar-aviso.png' }).catch(() => {});
  await page.click('#aa-voltar'); ok('Aprovar: Voltar fecha o aviso, desmarca a caixa e não grava', await page.isHidden('#aprovar-aviso') && !(await page.isChecked('#aa-ok')) && await page.isVisible('#save-aprovar') && db.prepare('SELECT versao_atual v, situacao s FROM itens WHERE id = ?').get(id).v === 1);
  await page.evaluate(() => { classifEdit.faltando = window.__faltava; });
  await page.click('#fix-item'); await page.waitForFunction(() => /Edição salva/.test(document.querySelector('#app-status').textContent), null, { timeout: 8000 }).catch(() => {});
  const g = db.prepare('SELECT i.versao_atual v, i.situacao s, x.dados d FROM itens i JOIN item_versoes x ON x.item_id = i.id AND x.versao = i.versao_atual WHERE i.id = ?').get(id);
  ok('Topo: depois de salvar, o botão volta a ser "Editar questão" e Cancelar some', (await page.textContent('#fix-item')) === 'Editar questão' && await page.isHidden('#top-cancelar') && await page.isHidden('#top-aprovar'));
  ok('Sem assunto, "Salvar sem mudar a situação" grava e a questão continua em análise', g.v === 2 && g.s === 'analise' && /Trocado/.test(g.d), g.v + ' ' + g.s + ' ' + await page.textContent('#edit-error')); await foto('salvar-sem-assunto');
  await page.click('#f-limpar'); await page.waitForTimeout(600); }

// Duas questões do mesmo grupo abertas em duas abas: a segunda a salvar não pode trazer o texto-base antigo de volta.
{ const g = Number(db.prepare("INSERT INTO grupos (codigo, disciplina, autor_id) VALUES ('GG000009', 'Geografia', ?)").run(autora).lastInsertRowid);
  db.prepare('INSERT INTO grupo_versoes (grupo_id, versao, dados, autor_id) VALUES (?, 1, ?, ?)').run(g, JSON.stringify({ 'texto-base': '<p>Base antiga fictícia</p>', referencia: 'Fonte fictícia.', textos_extras: [], layout: 'coluna' }), autora);
  const [a, b] = [1, 2].map(k => { const c = item(autora, 'Geografia', 'analise', { comando: '<p>Pergunta ' + k + ' do grupo fictício?</p>', ...alts, assunto: '', origem: 'acervo', tags: [] }); db.prepare('UPDATE itens SET grupo_id = ?, ordem_grupo = ? WHERE codigo = ?').run(g, k, c); return c; });
  const aba2 = await ctx.newPage(); aba2.on('pageerror', e => errosJs.push(e.message)); await aba2.goto('https://atlas.provasideal.com.br/admin-questoes.html'); await aba2.waitForSelector('#lista-q', { state: 'attached' }); await aba2.waitForFunction(() => document.querySelector('#nav-total').textContent !== '0');
  const abre = async (pg, c) => { await pg.evaluate(x => abrirCodigo(x), c); await pg.waitForFunction(x => !document.querySelector('#details').hasAttribute('aria-busy') && document.querySelector('#det-title').textContent.includes(x), c); await pg.click('#fix-item'); await pg.waitForSelector('#edit-form:not([hidden])'); await pg.waitForTimeout(300); };
  const digita = async (pg, campo, t) => { await pg.evaluate(c => document.querySelector('#edit-form .rich-editor#' + c + ', #edit-form #' + c).focus(), campo); await pg.keyboard.press('Control+End'); await pg.keyboard.type(t); };
  const base = () => JSON.parse(db.prepare('SELECT v.dados d FROM grupos g JOIN grupo_versoes v ON v.grupo_id = g.id AND v.versao = g.versao_atual WHERE g.id = ?').get(g).d)['texto-base'], ver = c => db.prepare('SELECT versao_atual v FROM itens WHERE codigo = ?').get(c).v;
  await abre(page, a); await abre(aba2, b); await digita(page, 'texto-base', ' NOVA'); await page.click('#save-edit'); await page.waitForFunction(() => /Edição salva/.test(document.querySelector('#app-status').textContent));
  ok('Grupo: a primeira aba salva o texto-base novo', /NOVA/.test(base()) && ver(a) === 2, base());
  await digita(aba2, 'comando', ' Mudou'); await aba2.click('#save-edit'); await aba2.waitForSelector('#edit-error:not([hidden])');
  ok('Grupo: a segunda aba é barrada com aviso, e o texto-base novo continua', /Nada foi salvo.*GG000009/.test(await aba2.textContent('#edit-error')) && /NOVA/.test(base()) && ver(b) === 1, await aba2.textContent('#edit-error'));
  if (process.env.ATLAS_PRINTS) { await aba2.locator('#edit-error').scrollIntoViewIfNeeded(); await aba2.screenshot({ path: process.env.ATLAS_PRINTS + '/grupo-barrado.png' }); }
  await aba2.click('#cancel-edit'); await abre(aba2, b); await digita(aba2, 'comando', ' Mudou'); await aba2.click('#save-edit'); await aba2.waitForFunction(() => /Edição salva/.test(document.querySelector('#app-status').textContent));
  ok('Grupo: abrindo de novo, salva e mantém o texto-base novo', ver(b) === 2 && /NOVA/.test(base())); await aba2.close();
  await page.click('#f-limpar'); await page.waitForTimeout(600); }

// Depois do login, o quadro do Google (outra origem) ficava com o foco e as setas não chegavam ao ATLAS.
await ctx.route('https://quadro-google.test/**', r => r.fulfill({ contentType: 'text/html', body: '<button id="g" onclick="window.open(\'https://quadro-google.test/janela\')">Entrar</button>' }));
await page.goto('https://atlas.provasideal.com.br/admin-questoes.html'); await page.waitForSelector('#lista-q button'); await naTela(await page.evaluate(() => nav[0]));
await page.evaluate(() => { document.querySelector('#app-view').hidden = true; document.querySelector('#login-view').hidden = false; const q = document.createElement('iframe'); q.src = 'https://quadro-google.test/'; q.id = 'q-teste'; document.querySelector('#google-button').append(q); });
const abre = ctx.waitForEvent('page'); await page.frameLocator('#q-teste').locator('#g').click(); const janela = await abre; await page.waitForTimeout(300);
const presoAntes = await page.evaluate(() => document.activeElement.tagName);
await page.evaluate(() => showApp('adm@teste')); await page.waitForTimeout(300); await janela.close(); await page.waitForTimeout(700); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
ok('Logo depois do login, sem clicar em nada, a seta já avança', presoAntes === 'IFRAME' && await page.inputValue('#nav-num') === '2', presoAntes + ' ' + await page.inputValue('#nav-num'));
// 19/12/2026: modo leitura
for (const [w, h] of [[4096, 1040], [1920, 950]]) {
  await page.setViewportSize({ width: w, height: h }); await page.goto('https://atlas.provasideal.com.br/admin-questoes.html'); await page.waitForSelector('#lista-q', { state: 'attached' }); await page.waitForFunction(() => /Disciplinas/.test(document.querySelector('#resumo-banco').textContent)); await naTela(await page.evaluate(() => nav[0]));
  if (w === 4096) await page.click("#modo-leitura");
  ok('Modo leitura (' + w + '): somem Resumo, Lista e Filtros; ficam a questão e os Dados', await page.isHidden('.col-resumo') && await page.isHidden('.col-lista') && await page.isHidden('#f-q') && await page.isVisible('#item-content') && await page.isVisible('#q-dados') && /Sair do modo leitura/.test(await page.textContent('#modo-leitura')) && await semRolagemLateral());
  ok('Modo leitura (' + w + '): Dados com gabarito', /Gabarito/.test(await page.textContent('#q-dados')));
  await foto('modo-leitura-' + w);
  const n = await page.inputValue('#nav-num'); await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
  ok('Modo leitura (' + w + '): a seta continua passando de questão', await page.inputValue('#nav-num') === String(+n + 1));
}
await page.click('#modo-leitura'); ok('Sair do modo leitura volta os filtros', await page.isVisible('#f-q') && /^▤ Modo leitura$/.test(await page.textContent('#modo-leitura')));
await page.setViewportSize({ width: 1920, height: 950 });
await page.goto('https://atlas.provasideal.com.br/admin.html?secao=pessoas'); await page.waitForSelector('#list table');
const linha = t => page.locator('#list tr', { hasText: t });
ok('Botão Excluir só em quem está inativo', await linha('Autora Ficticia').locator('.excluir').count() === 0 && await linha('Saiu Pela Tela').locator('.excluir').count() === 1);
await linha('Saiu Com Questao').locator('.excluir').click(); await page.click('#exc-ok'); await page.waitForSelector('#exc-erro:not([hidden])');
ok('Tela: quem tem questão mostra o motivo e não some', /questões: 1/.test(await page.textContent('#exc-erro')) && !!uid('saiu.questao') && await page.isHidden('#exc-ok')); await foto('excluir-recusado');
await page.click('#exc-cancelar');
await linha('Saiu Pela Tela').locator('.excluir').click(); await page.waitForSelector('#exc-dialog[open]'); await foto('excluir-confirmar');
await page.click('#exc-cancelar'); ok('Cancelar não exclui', !!uid('saiu.tela'));
await linha('Saiu Pela Tela').locator('.excluir').click(); await page.click('#exc-ok'); await page.waitForFunction(() => /foi excluído/.test(document.querySelector('#app-status').textContent));
ok('Tela: confirma, apaga e a linha some', !uid('saiu.tela') && await linha('Saiu Pela Tela').count() === 0);
ok('Nenhum erro de JavaScript', !errosJs.length, errosJs.join(' | '));
await browser.close();

for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length; console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(bad ? 1 : 0);
