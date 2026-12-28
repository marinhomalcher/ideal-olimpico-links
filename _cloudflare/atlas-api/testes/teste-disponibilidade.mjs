// Disponibilidade do professor: entrada no recesso, o que continua fechado, travas do intervalo, envio, ADM e telas. Dados fictícios.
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
const objetos = new Map(), correio = [];
const env = {
  DB: { prepare: sql => stmt(sql), batch: async ops => Promise.all(ops.map(x => x.run())) },
  ATLAS_LOGIN_SECRET: 'x'.repeat(40), EMAIL: { send: async m => { correio.push(m); return { messageId: '1' }; } },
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
  res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html; charset=utf-8' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.json') ? 'application/json' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
  res.end(fs.readFileSync(atlas + name));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('https://accounts.google.com/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}' }));
await page.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => {
  const req = route.request(), u = new URL(req.url()), type = req.headers()['content-type'], body = req.postDataBuffer();
  const token = (req.headers()['authorization'] || '').replace(/^Bearer /i, '');
  const result = await api(u.pathname + u.search, req.method(), body && type === 'application/json' ? JSON.parse(body.toString()) : body || undefined, token, type || 'application/json');
  await route.fulfill({ status: result.status, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Content-Type': result.headers.get('Content-Type') || 'application/json' }, body: Buffer.isBuffer(result.data) ? result.data : JSON.stringify(result.data) });
});


let r;
const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
const pessoa = (nome, email, disc = null, dig = 0) => run("INSERT INTO usuarios (nome, email, disciplina, papel, ativo, digitador) VALUES (?, ?, ?, 'professor', 1, ?)", nome, email + '@grupoideal.com.br', disc, dig);
db.exec('DELETE FROM horario_aulas; DELETE FROM horario_turmas');
const turma = (u, seg, serie, cod) => run('INSERT INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch, ativa) VALUES (2027, ?, ?, ?, ?, 0, 1)', u, seg, serie, cod);
const ef = turma('BC', 'EF2', 6, '6EFA'), em = turma('AM', 'EM', 1, '1EMA'), conv = turma('CN', 'EM', 3, '3EMA');
const aula = (p, t, m) => run('INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, ?, 2)', p, t, m);
const P = {};
for (const [k, nome, disc, ts] of [['ana', 'Ana Prado', 'Matemática', [ef, em]], ['bia', 'Bia Fundamental', 'Matemática', [ef]], ['caio', 'Caio Médio', 'Química', [em]], ['duda', 'Duda Convênio', 'Física', [conv]], ['edu', 'Edu Ciências', 'Ciências', [ef]], ['eva', 'Eva Nova', 'História', []]]) {
  P[k] = pessoa(nome, k, disc); sessao(k + '-t', 'usuario', k + '@grupoideal.com.br', P[k]); for (const t of ts) aula(P[k], t, disc);
}
P.red = pessoa('Rui Redação', 'rui'); run("INSERT INTO redacao_equipe (usuario_id, funcao, professor, digitalizador, ativo) VALUES (?, 'professor', 1, 0, 1)", P.red); sessao('rui-t', 'usuario', 'rui@grupoideal.com.br', P.red);
P.dig = pessoa('Dani Digitador', 'dani', null, 1); sessao('dani-t', 'usuario', 'dani@grupoideal.com.br', P.dig);
P.coo = pessoa('Cora Coordenação', 'cora'); sessao('cora-t', 'usuario', 'cora@grupoideal.com.br', P.coo);
const D = (t, m = 'GET', b) => api('/api/disponibilidade', m, b, t);
const cheio = { intervalo: 1, horarios: { m: ['BBBBBBBB', 'AAAAAAAA', '00000000', 'BBBAA000', '00000000'], t: ['00000', 'CCCCC', '00000', '00000', '00000'] }, obs: ' Não  posso às quartas ' };

// ---------- entrada no recesso ----------
const pedir = b => { db.exec('DELETE FROM login_rate_limits'); return api('/api/login/codigo', 'POST', b, ''); };
r = await pedir({ email: 'ana@grupoideal.com.br' }); ok('recesso: a entrada comum do professor continua fechada', r.status === 423, r.status);
r = await pedir({ email: 'ana@grupoideal.com.br', area: 'outra' }); ok('recesso: área inventada não abre', r.status === 423, r.status);
for (const quem of ['ana', 'edu', 'rui']) {
  correio.length = 0; r = await pedir({ email: quem + '@grupoideal.com.br', area: 'disponibilidade' });
  ok('recesso: código para a Disponibilidade (' + quem + ')', r.status === 200 && correio.length === 1, r.status + JSON.stringify(r.data));
  const codigo = correio[0]?.text.match(/\d{6}/)?.[0];
  if (quem === 'ana') { r = await api('/api/login/verificar', 'POST', { email: 'ana@grupoideal.com.br', codigo }, ''); ok('recesso: o código sem a área não entra', r.status === 423, r.status); }
  r = await api('/api/login/verificar', 'POST', { email: quem + '@grupoideal.com.br', codigo, area: 'disponibilidade' }, '');
  ok('recesso: entra na Disponibilidade (' + quem + ')', r.status === 200 && !!r.data.token, r.status);
  P[quem + 'Token'] = r.data.token;
}
const tk = P.anaToken;
r = await D(tk); ok('com o código entra na própria tela', r.status === 200 && r.data.enviada === null && r.data.ano === 2027, JSON.stringify(r.data));
for (const [m, rota] of [['GET', '/api/itens'], ['GET', '/api/conteudo'], ['GET', '/api/avaliacoes'], ['GET', '/api/classificar/resumo'], ['GET', '/api/supervisor/itens'], ['GET', '/api/login/sessao'], ['POST', '/api/imagens/links'], ['GET', '/api/coordenacao'], ['GET', '/api/adm/horarios/disponibilidade'], ['GET', '/api/adm/horarios']]) {
  r = await api(rota, m, m === 'POST' ? { links: [] } : undefined, tk); ok('recesso: ' + rota + ' continua fechada para quem entrou pela Disponibilidade', [401, 403, 423].includes(r.status), r.status);
}
r = await api('/api/login/sessao?area=disponibilidade', 'GET', undefined, tk); ok('sessão da Disponibilidade avisa que é recesso', r.status === 200 && r.data.usuario.recesso === true, JSON.stringify(r.data));
env.ATLAS_MANUTENCAO = '2'; ok('manutenção fecha tudo', (await D(tk)).status === 423 && (await pedir({ email: 'ana@grupoideal.com.br', area: 'disponibilidade' })).status === 423 && (await api('/api/login/sessao?area=disponibilidade', 'GET', undefined, tk)).status === 423); env.ATLAS_MANUTENCAO = '1';
env.ATLAS_HOJE_TESTE = '2027-02-10'; env.ATLAS_MANUTENCAO = '0';
r = await api('/api/login/sessao?area=disponibilidade', 'GET', undefined, tk); ok('fora do recesso as outras abas não levam cadeado', r.data.usuario?.recesso === false, JSON.stringify(r.data));
env.ATLAS_HOJE_TESTE = '2026-12-28'; env.ATLAS_MANUTENCAO = '1';

// ---------- quem pode e travas do intervalo ----------
ok('sem login é recusado', (await D('nada')).status === 401);
ok('digitador é recusado', (await D('dani-t')).status === 403);
ok('quem só é da Coordenação é recusado', (await D('cora-t')).status === 403);
for (const [k, tipo, livres] of [['ana', 'varios', '0,1,2'], ['bia', 'ef', '0,1'], ['caio', 'em', '1'], ['duda', 'conv', '2'], ['edu', 'ef', '0,1'], ['eva', 'nenhum', '0,1,2'], ['rui', 'nenhum', '0,1,2']]) {
  r = await D(k + '-t'); ok('intervalos de ' + k + ': ' + livres, r.data.tipo === tipo && r.data.livres?.join() === livres, JSON.stringify(r.data));
}
r = await D('bia-t', 'PUT', { ...cheio, intervalo: 2 }); ok('Fundamental não escolhe 10h30', r.status === 400, r.status);
r = await D('duda-t', 'PUT', cheio); ok('Convênio não escolhe 9h45', r.status === 400, r.status);
for (const [nome, b] of [['nada marcado', { ...cheio, horarios: { m: Array(5).fill('00000000'), t: Array(5).fill('00000') } }], ['dia a menos', { ...cheio, horarios: { m: cheio.horarios.m.slice(1), t: cheio.horarios.t } }], ['aula a mais', { ...cheio, horarios: { m: [...cheio.horarios.m.slice(1), 'BBBBBBBBB'], t: cheio.horarios.t } }],
  ['letra no lugar', { ...cheio, horarios: { m: [...cheio.horarios.m.slice(1), 'BBBBBBBx'], t: cheio.horarios.t } }], ['formato antigo, sem unidade', { ...cheio, horarios: { m: [...cheio.horarios.m.slice(1), '11111111'], t: cheio.horarios.t } }], ['sem horários', { intervalo: 1 }], ['aviso longo', { ...cheio, obs: 'x'.repeat(201) }], ['intervalo em texto', { ...cheio, intervalo: '1' }]])
  ok('recusa: ' + nome, (await D('ana-t', 'PUT', b)).status === 400);
ok('nada foi gravado nas recusas', db.prepare('SELECT COUNT(*) n FROM disponibilidades').get().n === 0);

// ---------- envio e troca ----------
r = await D('ana-t', 'PUT', cheio); ok('envia', r.status === 200 && r.data.enviada.intervalo === 1 && r.data.enviada.obs === 'Não posso às quartas' && r.data.enviada.horarios.m[3] === 'BBBAA000', JSON.stringify(r.data));
r = await D('ana-t', 'PUT', { ...cheio, intervalo: 0, obs: '' }); ok('alterar substitui, sem duplicar', r.data.enviada?.intervalo === 0 && db.prepare('SELECT COUNT(*) n FROM disponibilidades').get().n === 1);
ok('cada um só vê a sua', (await D('bia-t')).data.enviada === null);
ok('fica no histórico', db.prepare("SELECT COUNT(*) n FROM eventos WHERE acao = 'disponibilidade_enviada'").get().n === 2);
r = await api('/api/adm/horarios/disponibilidade'); const l = r.data.professores;
ok('ADM vê quem enviou, quem falta e a unidade', l?.length === 7 && l.filter(p => p.enviada).length === 1 && l.find(p => p.id === P.ana).unidades.join() === 'AM,BC' && l.find(p => p.id === P.ana).marcadas.join() === 'AM,BC,CN' && l.find(p => p.id === P.bia).marcadas.length === 0, JSON.stringify(l?.map(p => [p.nome, p.unidades])));
db.prepare('DELETE FROM disponibilidades').run();

// ---------- telas ----------
const entrar = t => page.evaluate(x => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: x, expira_em: '2099-01-01T00:00:00Z' })), t);
await page.goto(base + '/index.html'); await page.waitForSelector('#aviso-manutencao:not([hidden])');
ok('início: avisa que só a Disponibilidade está aberta', (await page.textContent('#aviso-manutencao')).includes('Só a Disponibilidade para 2027'));
ok('início: Professor e Professor Revisor com cadeado, Disponibilidade sem', await page.evaluate(() => ['Professor', 'Supervisor', 'Disponibilidade', 'Coordenação'].map(x => getComputedStyle(document.querySelector('[data-role="' + x + '"]'), '::before').content.includes('🔒')).join()) === 'true,true,false,false');
await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: S + 'disp-1-inicio.png', fullPage: true });
correio.length = 0; db.exec('DELETE FROM login_rate_limits');
await page.click('[data-role="Disponibilidade"]'); await page.fill('#email', 'eva'); await page.click('#loginButton'); await page.waitForSelector('#code-step:not([hidden])');
await page.fill('#code', correio[0].text.match(/\d{6}/)[0]); await page.click('#verifyButton'); await page.waitForURL(/disponibilidade\.html/); await page.waitForSelector('#painel:not([hidden])');
ok('tela: entra pelo início com o código', (await page.textContent('#professor-nome')) === 'Eva Nova');
await entrar('ana-t'); await page.goto(base + '/disponibilidade.html'); await page.waitForSelector('#painel:not([hidden])');
ok('tela: outras abas travadas no recesso', await page.evaluate(() => { const a = [...document.querySelectorAll('aside a:not(#aba-disponibilidade)')]; return a.length === 5 && a.every(x => !x.hidden && !x.hasAttribute('href') && getComputedStyle(x, '::after').content.includes('🔒')); }));
ok('tela: sem nada marcado não envia', await page.isDisabled('#enviar'));
ok('tela: começa na unidade das turmas dele', (await page.getAttribute('[data-k="unA"]', 'aria-pressed')) === 'true'); await page.click('[data-k="unB"]');
await page.click('[data-k="diam0"]'); await page.click('[data-k="m-1-0"]'); await page.click('[data-k="unA"]');
await page.click('[data-k="m-1-0"]'); ok('tela: o mesmo horário não entra em duas unidades', (await page.textContent('#choque')).includes('já marcado em Batista Campos') && (await page.textContent('[data-k="m-1-0"]')) === 'BC');
await page.click('[data-k="diam1"]'); ok('tela: o dia inteiro respeita o que é da outra unidade', (await page.textContent('[data-k="m-1-0"]')) === 'BC' && (await page.textContent('[data-k="m-1-1"]')) === 'AM' && (await page.textContent('#choque')).includes('1 horário(s)'));
await page.click('[data-k="diam1"]'); ok('tela: desmarcar o dia só tira os da unidade escolhida', (await page.textContent('[data-k="m-1-0"]')) === 'BC' && (await page.textContent('[data-k="m-1-1"]')) === ''); await page.click('[data-k="diam1"]');
for (let p = 0; p < 5; p++) await page.click(`[data-k="m-3-${p}"]`);
await page.click('[data-k="diat1"]'); await page.click('[data-k="iv1"]');
ok('tela: conta e hora de sair', (await page.textContent('#conta')) === '26 horários marcados' && (await page.textContent('#tm .sai')).includes('11:35') && (await page.textContent('#tt .sai')).includes('18:40'), await page.textContent('#conta'));
ok('tela: o intervalo muda o horário da 3ª aula', (await page.textContent('#tm tbody tr:nth-child(3) small')) === '09:00–09:45'); await page.click('[data-k="iv0"]');
ok('tela: com o intervalo das 9h a 3ª aula é 09:20', (await page.textContent('#tm tbody tr:nth-child(3) small')) === '09:20–10:05'); await page.click('[data-k="iv1"]');
await page.fill('#obs', 'Prefiro não ficar na sexta'); await page.setViewportSize({ width: 1500, height: 1000 }); await page.screenshot({ path: S + 'disp-2-marcando.png', fullPage: true }); await page.setViewportSize({ width: 1280, height: 900 });
ok('tela: os quadrados não se encostam', await page.evaluate(() => { const [a, b] = ['m-0-0', 'm-1-0'].map(k => document.querySelector('[data-k="' + k + '"]').getBoundingClientRect()); return b.left - a.right >= 3; }));
await page.click('#enviar'); await page.waitForSelector('#ok:not([hidden])'); ok('tela: enviada, com data', /Recebida em \d\d\/\d\d\/\d{4} às \d\d:\d\d/.test(await page.textContent('#ok')) && (await page.textContent('#enviar')) === 'Alterar');
await page.screenshot({ path: S + 'disp-3-enviada.png', fullPage: true });
await page.reload(); await page.waitForSelector('#ok:not([hidden])'); ok('tela: ao voltar, está tudo lá', (await page.textContent('#conta')) === '26 horários marcados' && (await page.inputValue('#obs')) === 'Prefiro não ficar na sexta');
await page.click('#enviar'); await page.click('[data-k="m-4-0"]'); await page.click('#enviar'); await page.waitForSelector('#ok:not([hidden])'); ok('tela: altera e reenvia', JSON.parse(db.prepare('SELECT horarios FROM disponibilidades').get().horarios).m.join() === 'BBBBBBBB,BAAAAAAA,00000000,AAAAA000,A0000000');
{ const guardado = db.prepare('SELECT horarios h FROM disponibilidades').get().h; db.prepare('UPDATE disponibilidades SET horarios = ?').run(guardado.replace(/[BAC]/g, '1')); await page.reload(); await page.waitForSelector('#notice:not([hidden])');
  ok('tela: envio antigo, sem unidade, pede para conferir e não se perde', (await page.textContent('#conta')) === '27 horários marcados' && (await page.textContent('#enviar')) === 'Enviar'); db.prepare('UPDATE disponibilidades SET horarios = ?').run(guardado); }
await entrar('duda-t'); await page.goto(base + '/disponibilidade.html'); await page.waitForSelector('#painel:not([hidden])');
ok('tela: Convênio com intervalo travado em 10h30', await page.isDisabled('[data-k="iv0"]') && await page.isDisabled('[data-k="iv1"]') && (await page.getAttribute('[data-k="iv2"]', 'aria-pressed')) === 'true');
await entrar('edu-t'); await page.goto(base + '/disponibilidade.html'); await page.waitForSelector('#painel:not([hidden])');
ok('tela: Ciências só vê a Disponibilidade', (await page.$$eval('aside a', a => a.filter(x => x.offsetParent).length)) === 1);
await page.setViewportSize({ width: 390, height: 844 }); await entrar('ana-t'); await page.goto(base + '/disponibilidade.html'); await page.waitForSelector('#painel:not([hidden])');
ok('celular: nada passa da largura', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await page.evaluate(() => document.documentElement.scrollWidth));
await page.screenshot({ path: S + 'disp-4-celular.png', fullPage: true }); await page.setViewportSize({ width: 1280, height: 900 });
env.ATLAS_HOJE_TESTE = '2027-02-10'; env.ATLAS_MANUTENCAO = '0';
await page.goto(base + '/professor-conteudo.html'); await page.waitForSelector('#aba-disponibilidade'); ok('fora do recesso: a aba aparece no menu do professor', (await page.getAttribute('#aba-disponibilidade', 'href')) === 'disponibilidade.html');
await page.goto(base + '/disponibilidade.html'); await page.waitForSelector('#painel:not([hidden])'); ok('fora do recesso: as outras abas abrem', (await page.getAttribute('#aba-conteudo', 'href')) === 'professor-conteudo.html');
// Professor revisor (28/12/2026): a mesma aba, com o menu dele
db.prepare("UPDATE usuarios SET papel = 'supervisor' WHERE id = ?").run(P.eva); await entrar('eva-t');
const doRevisor = () => page.$$eval('aside a', a => a.map(x => x.textContent.trim()).join('|')), MENU_REVISOR = 'Fila de análise|Minhas provas|Conteúdo da prova|Disponibilidade';
for (const pg of ['supervisor', 'supervisor-selecoes']) { await page.goto(base + '/' + pg + '.html'); await page.waitForSelector('#aba-disponibilidade'); ok('revisor: a aba aparece em ' + pg, await doRevisor() === MENU_REVISOR, await doRevisor()); if (pg === 'supervisor') await page.screenshot({ path: S + 'disp-6-revisor.png' }); }
await page.click('#aba-disponibilidade'); await page.waitForSelector('#painel:not([hidden])');
ok('revisor: a tela abre com o menu dele, sem as abas do professor', await doRevisor() === MENU_REVISOR && (await page.textContent('header')).includes('Área do Professor Revisor') && (await page.getAttribute('aside a:first-of-type', 'href')) === 'supervisor.html', await doRevisor());
await page.click('[data-k="m-0-0"]'); await page.click('#enviar'); await page.waitForSelector('#ok:not([hidden])'); ok('revisor: envia a disponibilidade', db.prepare('SELECT COUNT(*) n FROM disponibilidades WHERE usuario_id = ?').get(P.eva).n === 1);
await page.screenshot({ path: S + 'disp-7-revisor.png' });
env.ATLAS_HOJE_TESTE = '2026-12-28'; env.ATLAS_MANUTENCAO = '1'; await page.reload(); await page.waitForSelector('#painel:not([hidden])');
ok('revisor: no recesso, as outras abas ficam com cadeado', await page.$$eval('aside a:not(#aba-disponibilidade)', a => a.length === 3 && a.every(x => !x.hasAttribute('href') && getComputedStyle(x, '::after').content.includes('🔒'))));
db.prepare("UPDATE usuarios SET papel = 'professor' WHERE id = ?").run(P.eva); db.prepare('DELETE FROM disponibilidades WHERE usuario_id = ?').run(P.eva);
env.ATLAS_HOJE_TESTE = '2026-12-28'; env.ATLAS_MANUTENCAO = '1';
await page.evaluate(() => { sessionStorage.clear(); sessionStorage.setItem('atlas_adm_token', 'adm-token'); }); await page.goto(base + '/admin-horarios.html');
await page.waitForFunction(() => /já enviaram/.test(document.querySelector('#disp-resumo').textContent)); ok('ADM: 1 de 7 já enviaram', (await page.textContent('#disp-resumo')).startsWith('1 de 7'), await page.textContent('#disp-resumo'));
await page.locator('#disp').screenshot({ path: S + 'disp-5-adm.png' });
await page.selectOption('#disp-sit', 'nao'); ok('ADM: filtro de quem falta', (await page.$$('#disp-lista tr')).length === 6); await page.selectOption('#disp-sit', 'sim');
await page.click('[data-disp]'); ok('ADM: abre os horários marcados', (await page.$$('#dd-corpo .pode')).length === 27 && (await page.textContent('#dd-corpo')).includes('BC') && (await page.textContent('#dd-corpo')).includes('AM') && (await page.textContent('#dd-obs')).includes('Prefiro não'), (await page.$$('#dd-corpo .pode')).length);
await page.screenshot({ path: S + 'disp-6-adm-ver.png' }); await page.click('#dd-fechar');
// modo ghost: vê e não grava
r = await api('/api/adm/ver-como', 'POST', { usuario_id: P.ana, funcao: 'professor' });
ok('ghost: lê e não grava', (await D(r.data.token)).status === 200 && (await D(r.data.token, 'PUT', cheio)).status === 403);
db.prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?').run(P.ana);
ok('ADM: excluir pessoa leva junto a disponibilidade', (await api('/api/adm/pessoas/' + P.ana, 'DELETE')).status === 200 && db.prepare('SELECT COUNT(*) n FROM disponibilidades').get().n === 0);
ok('sem erros na página', errors.length === 0, errors.join(' | '));
await browser.close(); server.close();
for (const x of results) console.log(x.join(' · '));
const falhas = results.filter(x => x[0] !== 'OK').length;
console.log(falhas ? falhas + ' falha(s)' : 'TODOS OS TESTES PASSARAM'); process.exit(falhas ? 1 : 0);
