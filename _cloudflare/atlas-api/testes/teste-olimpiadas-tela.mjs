// Tela "Olimpíadas e edições" (adm/olimpiadas.html) no navegador, falando com o servidor de verdade (worker.js
// sobre banco em memória). Confere: CSP e ausência de innerHTML/confirm, cadastro de olimpíada e edição, valor do
// grupo, abrir/encerrar, retirar com segundo clique, elegíveis pelo RA, botões que não mudam de lugar e 1920 px.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const RAIZ = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import('../worker.js')).default;
const results = [];
const ok = (n, c, e = '') => results.push([c ? 'OK' : 'FALHOU', n, String(e).slice(0, 300)]);
const ler = f => fs.readFileSync(RAIZ + f, 'utf8');

const html = ler('adm/olimpiadas.html'), js = ler('adm/olimpiadas.js'), hub = ler('adm/index.html');
ok('CSP com default-src none e connect-src só o atlas-api', /default-src 'none'/.test(html) && /connect-src https:\/\/atlas-api\.marinhomalcher\.workers\.dev;/.test(html));
ok('Sem script inline, sem on*=, sem innerHTML, sem confirm/alert/prompt', !/<script(?![^>]*\ssrc=)[^>]*>/i.test(html) && !/\son[a-z]+="/i.test(html) && !/innerHTML|\b(confirm|alert|prompt)\(/.test(js));
ok('Mesma chave de sessão do painel', /TOKEN_KEY = 'atlas_adm_token'/.test(js));
ok('Painel /adm/ leva à tela nova', hub.includes('href="./olimpiadas.html"'));

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(ler('_cloudflare/atlas-api/schema.sql'));
function stmt(q, args = []) {
  return { bind: (...a) => stmt(q, a),
    run: async () => { const r = db.prepare(q).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    all: async () => ({ results: db.prepare(q).all(...args) }) };
}
const env = { DB: { prepare: q => stmt(q), batch: async ops => { for (const o of ops) await o.run(); } }, ADMIN_EMAIL: 'adm@example.com',
  ATLAS_HOJE_TESTE: '2027-02-10', ATLAS_AGORA_TESTE: '2027-02-10T15:00:00Z' };
db.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, ?)')
  .run(createHash('sha256').update('tok-tela').digest('hex'), 'adm', 'adm@example.com', null, '2099-01-01T00:00:00Z', 'olimpiadas');
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, ano) VALUES ('99999','Aluno Fictício Sete','BC','7º ANO','7EFA','EF2','10/05/2014',2027)").run();

const ORIGEM = 'https://idealolimpico.com.br';
const tipos = { html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', png: 'image/png' };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
await ctx.route(ORIGEM + '/**', route => {
  const f = new URL(route.request().url()).pathname.slice(1);
  if (!fs.existsSync(RAIZ + f)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: tipos[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(RAIZ + f) });
});
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => {
  const req = route.request();
  const r = await worker.fetch(new Request(req.url(), { method: req.method(), headers: req.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method()) ? undefined : req.postData() }), env, { waitUntil() {} });
  return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
});
const page = await ctx.newPage();
const erros = [];
page.on('pageerror', e => erros.push(e.message));
page.on('dialog', d => { erros.push('diálogo: ' + d.message()); d.dismiss(); });

await page.goto(ORIGEM + '/adm/olimpiadas.html');
await page.waitForSelector('#semSessao:not([hidden])');
ok('Sem sessão: pede para entrar pelo painel', await page.isVisible('#semSessao') && !(await page.isVisible('#app')));

await ctx.addInitScript(() => sessionStorage.setItem('atlas_adm_token', 'tok-tela'));
await page.goto(ORIGEM + '/adm/olimpiadas.html');
await page.waitForSelector('#app:not([hidden])');
ok('Com sessão: mostra os 5 grupos e a lista vazia', (await page.locator('.grupo-linha').count()) === 5 && /Nenhuma edição/.test(await page.textContent('#lista')));

await page.click('#novaComp');
ok('Nova edição sem olimpíada: avisa para cadastrar a olimpíada primeiro', /Cadastre primeiro a olimpíada/.test(await page.textContent('#msg')));

await page.click('#novaOlimp');
await page.selectOption('#oGrupo', 'OBF');
await page.fill('#oSigla', 'OBF'); await page.fill('#oNome', 'Olimpíada Brasileira de Física');
await page.click('#oSalvar');
await page.waitForFunction(() => /Olimpíada salva/.test(document.querySelector('#msg').textContent));
ok('Cadastra a olimpíada pela tela', db.prepare("SELECT COUNT(*) AS n FROM olimp_olimpiadas WHERE id = 'OBF-OBF'").get().n === 1);

const linhaObf = page.locator('.grupo-linha', { hasText: 'Brasileira de Física' }).locator('input');
await linhaObf.fill('30,00'); await linhaObf.press('Tab');
await page.waitForFunction(() => /Valor de .* salvo/.test(document.querySelector('#msg').textContent));
ok('Valor padrão do grupo OBF salvo pela lateral', db.prepare("SELECT valor_padrao FROM olimp_grupos WHERE id = 'OBF'").get().valor_padrao === 30);

await page.click('#novaComp');
await page.fill('#cAno', '2027'); await page.fill('#cNome', 'OBF 2027 — 2ª fase'); await page.fill('#cFase', '2ª fase');
await page.fill('#cAbertura', '2027-02-01'); await page.fill('#cPrazo', '2027-02-28');
await page.selectOption('#cSerieMin', '6'); await page.selectOption('#cSerieMax', '12');
ok('Caixa de elegíveis só aparece com "Só classificados"', !(await page.isVisible('#cEleg')));
await page.check('#cClassif');
await page.fill('#cEleg', '99999\n12345');
await page.click('#cSalvar');
await page.waitForFunction(() => /fora do cadastro/.test(document.querySelector('#cMsg').textContent));
ok('RA fora do cadastro aparece no formulário (a edição já foi salva, a lista não)', db.prepare('SELECT COUNT(*) AS n FROM olimp_elegiveis').get().n === 0);
await page.click('#dlgComp [data-fechar]');
const linha = page.locator('#lista tr', { hasText: 'OBF 2027' });
await linha.locator('button', { hasText: 'Editar' }).click();
await page.fill('#cEleg', '99999');
await page.click('#cSalvar');
await page.waitForFunction(() => /salva/.test(document.querySelector('#msg').textContent));
ok('Editar e salvar com RA válido grava o elegível', db.prepare('SELECT ra FROM olimp_elegiveis').get()?.ra === '99999');
ok('Lista mostra ABERTA, prazo, valor do grupo e classificados', /ABERTA/.test(await linha.textContent()) && /28\/02\/2027/.test(await linha.textContent()) && /R\$\s?30,00 \(grupo\)/.test(await linha.textContent()) && /classificados: 1/.test(await linha.textContent()), await linha.textContent());

await page.route('**/elegiveis', route => route.fulfill({status:503,contentType:'application/json',body:'{}'}));
await linha.locator('button', { hasText: 'Editar' }).click();
await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('carregar os elegíveis'));
ok('Falha ao carregar elegíveis preserva a lista e impede a edição', !(await page.isVisible('#dlgComp')) && db.prepare('SELECT ra FROM olimp_elegiveis').get()?.ra === '99999');
await page.unroute('**/elegiveis');
const caixa = async t => linha.locator('button', { hasText: t }).boundingBox();
const antes = await caixa('Retirar');
await linha.locator('button', { hasText: 'Encerrar' }).click();
await page.waitForFunction(() => /situação alterada/.test(document.querySelector('#msg').textContent));
ok('Encerrar: ENCERRADA definida à mão', /ENCERRADA/.test(await linha.textContent()) && /definida à mão/.test(await linha.textContent()));
await linha.locator('button', { hasText: 'Datas' }).click();
await page.waitForFunction(() => !/definida à mão/.test(document.querySelector('#lista').textContent));
await linha.locator('button', { hasText: 'Retirar' }).click();
ok('Retirar pede segundo clique (sem diálogo do navegador)', (await linha.locator('button', { hasText: 'Confirmar' }).count()) === 1 && !db.prepare('SELECT retirada_em FROM olimp_competicoes').get().retirada_em);
await linha.locator('button', { hasText: 'Confirmar' }).click();
await page.waitForFunction(() => /retirada do portal/.test(document.querySelector('#msg').textContent));
ok('Confirmado: RETIRADA e botões de situação desligados', /RETIRADA/.test(await linha.textContent()) && await linha.locator('button', { hasText: 'Abrir' }).isDisabled());
const depois = await caixa('Restaurar');
ok('Botão Retirar/Restaurar não muda de lugar', Math.abs(antes.x - depois.x) < 1 && Math.abs(antes.y - depois.y) < 1, JSON.stringify([antes, depois]));
const largura = await page.evaluate(() => document.documentElement.scrollWidth);
ok('Cabe em 1920 px sem rolagem lateral', largura <= 1920, largura);
ok('Sem erro de página nem diálogo do navegador', erros.length === 0, erros.join(' | '));

await browser.close();
const falhas = results.filter(x => x[0] !== 'OK');
for (const [s, n, e] of results) console.log(s, n, s === 'OK' ? '' : e);
console.log(falhas.length ? `${falhas.length} falha(s)` : `TODOS OK (${results.length})`);
process.exit(falhas.length ? 1 : 0);
