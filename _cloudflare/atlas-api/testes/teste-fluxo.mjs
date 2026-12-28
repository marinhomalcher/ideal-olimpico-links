// Fluxo de preparo das provas (28/12/2026): conta das datas, gravação, prazo dos professores, 2ª chamada e a aba do ADM.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const REPO = fileURLToPath(new URL('../../../', import.meta.url)), S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/', API = REPO + '_cloudflare/atlas-api/';
const imp = f => import(pathToFileURL(API + f).href);
const worker = (await imp('worker.js')).default, F = await imp('fluxo.js'), A = await imp('avaliacoes.js'), DU = await imp('diasuteis.js');
const res = []; const ok = (n, c, x = '') => { res.push(!!c); console.log((c ? 'OK   | ' : 'FALHOU | ') + n + ' | ' + String(x).slice(0, 220)); };

// Banco com as provas de verdade do 1º bimestre de 2027 (migrações 0047 a 0049)
const db = new DatabaseSync(':memory:'), [antes, v47] = fs.readFileSync(API + 'schema.sql', 'utf8').split('-- ---------- v47 ----------');
db.exec('PRAGMA foreign_keys = ON'); db.exec(antes);
for (const f of ['0047_comeca_em_2027.sql', '0048_sem_militar_por_enquanto.sql', '0049_fluxo_de_preparo.sql']) db.exec(fs.readFileSync(API + 'migrations/' + f, 'utf8'));
{ const o = new DatabaseSync(':memory:'); o.exec(antes); o.exec(v47); const c = d => JSON.stringify(d.prepare('PRAGMA table_info(provas)').all()) + d.prepare("SELECT valor v FROM meta WHERE chave='schema_versao'").get().v;
  ok('Migração 0049: mesma estrutura do schema.sql, schema 47', c(o) === c(db) && c(db).endsWith('47')); }
for (const d of DU.calendarioPadrao(2027)) db.prepare('INSERT OR REPLACE INTO dias_nao_uteis (data, motivo, ativo) VALUES (?, ?, ?)').run(d.data, d.motivo, d.ativo);
const st = (q, a = []) => ({ bind: (...x) => st(q, x), run: async () => { const r = db.prepare(q).run(...a); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; }, first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }) });
const env = { DB: { prepare: q => st(q), batch: async l => { db.exec('BEGIN'); try { const o = []; for (const s of l) o.push(await s.run()); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } }, ADMIN_EMAIL: 'adm@example.com', ATLAS_HOJE_TESTE: '2026-12-28' };
db.prepare("INSERT INTO sessoes (token_hash, tipo, email, expira_em, portal) VALUES (?, 'adm', 'adm@example.com', '2099-01-01T00:00:00Z', 'atlas')").run(createHash('sha256').update('tk').digest('hex'));
const ORIGEM = 'https://atlas.provasideal.com.br';
const call = async (path, method = 'GET', body, token = 'tk') => { const r = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers: { Origin: ORIGEM, Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} }); return { status: r.status, data: await r.json() }; };
const naoUteis = await DU.diasNaoUteis(env), prova = w => db.prepare('SELECT * FROM provas WHERE ' + w).get(), plano = p => F.planoDaProva(p, naoUteis);

// ===== conta =====
const util = d => DU.ehDiaUtil(d, naoUteis);
{ const p = plano(prova("nome_prova='Linguagens' AND serie=1"));
  ok('Semanal de 25/02: vai na segunda 22/02, elabora de 01 a 03/02 e pula o Carnaval', p.vai === '2027-02-22' && p.etapas.el.join() === '2027-02-01,2027-02-03' && p.etapas.ap.join() === '2027-02-04,2027-02-05' && p.etapas.di.join() === '2027-02-11,2027-02-15' && p.etapas.gr.join() === '2027-02-16,2027-02-19', JSON.stringify(p)); }
{ const p = plano(prova("modalidade='ENEM1' AND chamada=2")); ok('2ª chamada: sem aprovação e sem distribuição', p.vai === null && !p.etapas.ap && p.etapas.gr && p.etapas.el[1] < p.etapas.di[0], JSON.stringify(p)); }
ok('Etapas em ordem, terminando antes de seguir, e só a elaboração usa fim de semana', db.prepare('SELECT * FROM provas').all().every(p => { const { vai, etapas: e } = plano(p), seq = ['el', 'ap', 'di', 'gr'].filter(k => e[k]); return seq.every((k, i) => e[k][0] <= e[k][1] && e[k][1] < (seq[i + 1] ? e[seq[i + 1]][0] : vai || p.aplicacao) && (k === 'el' ? !naoUteis.has(e[k][0]) : util(e[k][0]) && util(e[k][1]))); }));
{ const p = { aplicacao: '2027-05-13', chamada: 1, formato: 'SEMANAL', fluxo: '{"d":{"el":"x"}}' }; ok('Sem dias guardados (ou guardados com erro) vale o padrão do tipo', JSON.stringify(F.fluxoDaProva(p)) === JSON.stringify(F.padraoDoFluxo(p)) && plano(p).vai === '2027-05-10'); }

// ===== gravação =====
const z = { el: 0, ap: 0, di: 0, gr: 0 }, d4 = { el: 4, ap: 4, di: 4, gr: 4 }, ids = db.prepare("SELECT id FROM provas WHERE nome_prova='Humanas' ORDER BY id").all().map(x => x.id);
let r = await call('/api/adm/provas/fluxo', 'PUT', { itens: [{ ids, d: d4, g: z }] }, 'outro'); ok('Só o ADM grava', r.status === 401, r.status);
for (const [n, it] of [['zero dias', { ids, d: { ...d4, ap: 0 }, g: z }], ['21 dias', { ids, d: { ...d4, el: 21 }, g: z }], ['folga negativa', { ids, d: d4, g: { ...z, el: -1 } }], ['número quebrado', { ids, d: { ...d4, di: 1.5 }, g: z }], ['sem prova', { ids: [], d: d4, g: z }]]) { r = await call('/api/adm/provas/fluxo', 'PUT', { itens: [it] }); ok('Recusa ' + n, r.status === 400, r.data.error); }
const foto = () => JSON.stringify(db.prepare('SELECT id, fluxo FROM provas').all()), f0 = foto();
r = await call('/api/adm/provas/fluxo', 'PUT', { itens: [{ ids, d: d4, g: z }, { ids: [99999], d: d4, g: z }] }); ok('Prova que não existe: nada é gravado', r.status === 409 && foto() === f0, r.data.error);
r = await call('/api/adm/provas/fluxo', 'PUT', { itens: [{ ids, d: d4, g: z }] });
{ const g = await call('/api/adm/provas?ano=2027&bimestre=1'); ok('Grava as duas séries juntas e a lista devolve os dias', r.status === 200 && r.data.salvas === 2 && g.data.provas.filter(p => ids.includes(p.id)).every(p => p.fluxo.d.ap === 4) && g.data.provas.length === 22); }

const volta = () => { for (const x of JSON.parse(f0)) db.prepare('UPDATE provas SET fluxo = ? WHERE id = ?').run(x.fluxo, x.id); };

// ===== prazo dos professores =====
{ const p = prova("nome_prova='Humanas' AND serie=1"), fim = plano(p).etapas.ap[1];   // 4 dias de aprovação
  const cedo = await F.prazoDosProfessores(env, p, '2027-01-20T13:00:00Z'), tarde = await F.prazoDosProfessores(env, p, '2027-02-24T13:00:00Z');
  ok('Enviou no tempo: o prazo é o fim da aprovação no fluxo, às 23h59', A.dataHoraBelem(cedo).startsWith(fim.split('-').reverse().join('/')) && /23h59/.test(A.dataHoraBelem(cedo)), A.dataHoraBelem(cedo) + ' / ' + fim);
  ok('Enviou atrasado: o professor ainda tem os 4 dias úteis da etapa', tarde === '2027-03-02T13:00:00Z', tarde); }
{ const u = (n, p) => Number(db.prepare("INSERT INTO usuarios (nome, email, papel, disciplina) VALUES (?, ?, ?, 'Química')").run(n, n + '@example.com', p).lastInsertRowid), sup = u('sup', 'supervisor'), prof = u('prof', 'professor');
  db.prepare('INSERT INTO professor_series (usuario_id, serie) VALUES (?, 1)').run(prof);
  const mail = [], h = { registrar: async () => {}, avisar: (e, para, a, t) => mail.push(t) }, abre = async w => { const p = prova(w), id = Number(db.prepare("INSERT INTO selecoes (disciplina, supervisor_id, serie, tipo, prova_id) VALUES ('Química', ?, 1, 'MED', ?)").run(sup, p.id).lastInsertRowid); return [await A.abrirAvaliacao(env, db.prepare('SELECT * FROM selecoes WHERE id = ?').get(id), p, h), db.prepare('SELECT * FROM selecoes WHERE id = ?').get(id)]; };
  const [a1, s1] = await abre("modalidade='ENEM2' AND chamada=1 AND serie=1"), n1 = mail.length, [a2, s2] = await abre("modalidade='ENEM2' AND chamada=2 AND serie=1");
  ok('1ª chamada: abre a avaliação com o prazo do fluxo e avisa o professor', a1?.fase === 'avaliacao' && s1.avaliacao_prazo_em === a1.prazo_em && n1 === 1 && /Prazo: até /.test(mail[0]), JSON.stringify(a1));
  ok('2ª chamada: não passa pelos professores, ninguém é avisado', a2 === null && s2.fase === 'liberada' && mail.length === 1, s2.fase); }

// ===== tela =====
volta();
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1500, height: 1100 } }); const erros = []; page.on('pageerror', e => erros.push(e.message));
await page.addInitScript(() => sessionStorage.setItem('atlas_adm_token', 'tk')); let cai = 0, puts = 0;
await page.route('**/*', async q => { const rq = q.request(), u = new URL(rq.url());
  if (u.pathname.startsWith('/api/')) { if (u.pathname.endsWith('/fluxo')) { puts++; if (cai-- > 0) return q.abort(); }
    const x = await worker.fetch(new Request('https://atlas-api.test' + u.pathname + u.search, { method: rq.method(), headers: { Origin: ORIGEM, Authorization: 'Bearer tk', ...(rq.postData() ? { 'Content-Type': 'application/json' } : {}) }, body: rq.postData() || undefined }), env, { waitUntil() {} });
    return q.fulfill({ status: x.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: await x.text() }); }
  const f = REPO + 'atlas' + u.pathname; if (u.origin === ORIGEM && fs.existsSync(f) && fs.statSync(f).isFile()) return q.fulfill({ body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : 'image/png' });
  return q.fulfill({ status: 404, body: '' }); });
await page.goto(ORIGEM + '/admin-avaliacoes.html?ano=2027&bimestre=1'); await page.waitForSelector('.prova');
await page.click('#v-fluxo'); await page.waitForSelector('.fx-rola');
ok('Aba Fluxo: 11 linhas (as duas séries juntas) e a lista de provas some', await page.locator('[data-prova]').count() === 11 && await page.isHidden('#lista') && await page.isHidden('#nova'));
const iguais = async () => { const t = await page.evaluate(() => ATLAS_FLUXO.plano()); return t.length === 11 && t.every(x => x.ids.every(id => { const p = plano(prova('id=' + id)); return p.vai === x.vai && Object.keys(p.etapas).length === Object.keys(x.etapas).length && Object.entries(p.etapas).every(([k, v]) => v.join() === x.etapas[k].join()); })); };
ok('A tela e o servidor fazem a mesma conta, prova por prova', await iguais());
ok('Feriados do Calendário aparecem no mapa', await page.locator('.fx-cab i.fe').count() === 4, await page.locator('.fx-cab i.fe').count());
await page.screenshot({ path: S + 'fluxo-pc.png', fullPage: true });
const linhaDe = n => page.locator('.fx-linha', { hasText: n }).first();
await page.click('[data-marca="nenhuma"]'); await linhaDe('Semanal: Natureza').locator('input').check(); const mais = k => page.click(`[data-c="d"][data-k="${k}"][data-v="1"]`), espera = () => page.waitForFunction(() => /^Salvo às/.test(document.querySelector('.fx-estado').textContent), null, { timeout: 8000 });
puts = 0; await mais('ap'); await mais('ap'); await espera();
ok('Mudou nos botões: salva sozinho, um pedido só, nas duas séries', puts === 1 && db.prepare("SELECT fluxo FROM provas WHERE nome_prova='Natureza'").all().every(x => JSON.parse(x.fluxo).d.ap === 4) && await iguais(), puts);
await page.click('[data-desfaz]'); await espera(); await page.waitForTimeout(900); ok('Desfazer volta um passo e também salva', JSON.parse(prova("nome_prova='Natureza'").fluxo).d.ap === 3);
cai = 1; await mais('di'); await page.waitForSelector('.fx-de-novo:not([hidden])'); ok('Sem conexão: avisa que não salvou', /Não salvou/.test(await page.textContent('.fx-estado')));
await page.click('.fx-de-novo'); await espera(); ok('Tentar de novo salva o que ficou pendente', JSON.parse(prova("nome_prova='Natureza'").fluxo).d.di === 6);
await page.click('[data-marca="3"]'); ok('2ªs chamadas: aprovação não se aplica', await page.isDisabled('[data-c="d"][data-k="ap"][data-v="1"]') && await page.locator('[data-prova]:checked').count() === 3);
await page.uncheck('.fx-2'); ok('Esconder as 2ªs chamadas deixa 8 linhas', await page.locator('[data-prova]').count() === 8); await page.check('.fx-2');
await page.click('[data-marca="todas"]'); await mais('gr'); await page.click('#v-provas'); await page.waitForSelector('.prova'); ok('Trocar de aba logo depois de mudar não perde nada', JSON.parse(prova("modalidade='ENEM1' AND chamada=1").fluxo).d.gr === 6 && await page.isHidden('#fluxo'));
await page.click('#v-fluxo'); await page.waitForSelector('.fx-rola'); await page.click('#bims button[data-bim="2"]'); await page.waitForFunction(() => /Nenhuma prova cadastrada/.test(document.querySelector('#fluxo').textContent)); ok('Bimestre sem prova: explica em vez de mapa vazio', true);
await page.setViewportSize({ width: 390, height: 844 }); await page.goto(ORIGEM + '/admin-avaliacoes.html?ano=2027&bimestre=1&ver=fluxo'); await page.waitForSelector('.fx-rola');
ok('Celular: a página não passa da borda e o mapa rola por dentro', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.fx-rola').scrollWidth > document.querySelector('.fx-rola').clientWidth));
await page.screenshot({ path: S + 'fluxo-cel.png', fullPage: true }); ok('Sem erros de JavaScript', !erros.length, erros.join(' | ')); await browser.close();
const ruins = res.filter(x => !x).length; console.log(ruins ? '\n' + ruins + ' FALHA(S)' : '\nTODOS OS TESTES PASSARAM (' + res.length + ')'); process.exit(ruins ? 1 : 0);
