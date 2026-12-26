// "Manter conectado por 30 dias" em todas as páginas do ADM abertas direto. Servidor simulado, dados fictícios.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const atlas = fileURLToPath(new URL('../../../atlas/', import.meta.url));
const paginas = fs.readdirSync(atlas).filter(f => f.endsWith('.html') && fs.readFileSync(atlas + f, 'utf8').includes('atlasEntrarAdm('));
const results = []; const ok = (n, c, x = '') => results.push([c ? 'OK' : 'FALHOU', n, String(x)]);
ok('as 11 páginas do ADM com login próprio', paginas.length === 11, paginas.length);
const TIPO = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml' };
const b = await chromium.launch();
async function abrir(pagina, { cookie, tokenVelho }) {
  const ctx = await b.newContext(), page = await ctx.newPage(), pedidos = [];
  if (tokenVelho) await page.addInitScript(() => { if (!sessionStorage.getItem('ja')) { sessionStorage.setItem('ja', '1'); sessionStorage.setItem('atlas_adm_token', 'velho'); } });
  await page.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    const json = (status, d) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(d) });
    if (u.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize(o){window.__entrar=o.callback},renderButton(){},disableAutoSelect(){}}}}' });
    if (u.pathname.startsWith('/api/')) {
      if (req.method() === 'OPTIONS') return json(200, {});
      pedidos.push(u.hostname + u.pathname);
      if (u.pathname === '/api/adm/login') { pedidos.corpo = req.postDataJSON(); return json(200, { ok: true, token: 'novo', email: 'adm@example.com' }); }
      if (u.pathname === '/api/adm/retomar') return cookie ? json(200, { ok: true, token: 'novo', email: 'adm@example.com' }) : json(401, { ok: false, error: 'Faça login para continuar.' });
      if ((req.headers().authorization || '') !== 'Bearer novo') return json(401, { ok: false, error: 'Sessão expirada.' });
      if (u.pathname === '/api/adm/sessao') return json(200, { ok: true, email: 'adm@example.com' });
      if (['/api/adm/pessoas', '/api/adm/pendencias'].includes(u.pathname)) return json(200, { ok: true, pessoas: [], turmas: [], usuarios: [], pendencias: [] });   // sem isto, o admin.html volta ao login
      return json(400, { ok: false, error: 'simulado' });
    }
    const f = atlas + u.pathname.slice(1);
    if (u.hostname !== 'atlas.provasideal.com.br' || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TIPO[f.split('.').pop()] || 'text/plain', body: fs.readFileSync(f) });
  });
  await page.goto('https://atlas.provasideal.com.br/' + pagina);
  return { ctx, page, pedidos };
}
const dentro = p => p.waitForFunction(() => document.querySelector('#app-view') && !document.querySelector('#app-view').hidden, null, { timeout: 8000 }).then(() => true, () => false);
await Promise.all(paginas.map(async pg => {
  let x = await abrir(pg, {});
  await x.page.waitForFunction(() => window.__entrar);
  const cx = x.page.locator('#lembrar-adm');
  ok(pg + ': a opção aparece desmarcada', await cx.isVisible() && !await cx.isChecked());
  await cx.check(); await x.page.evaluate(() => window.__entrar({ credential: 'teste' }));
  ok(pg + ': entra e pede os 30 dias no endereço do ATLAS', await dentro(x.page) && x.pedidos.corpo?.lembrar === true && x.pedidos.includes('atlas.provasideal.com.br/api/adm/login'), JSON.stringify(x.pedidos.corpo));
  if (pg === 'admin-horarios.html') { await x.ctx.close(); x = await abrir(pg, {}); await x.page.waitForFunction(() => window.__entrar); await x.page.screenshot({ path: (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/lembrar.png' }); await x.page.evaluate(() => window.__entrar({ credential: 'teste' })); await dentro(x.page); ok('sem marcar, não pede os 30 dias', x.pedidos.corpo?.lembrar === false); }
  await x.ctx.close();
  x = await abrir(pg, { cookie: true }); ok(pg + ': com o lembrete, abre direto', await dentro(x.page)); await x.ctx.close();
  x = await abrir(pg, { cookie: true, tokenVelho: true }); ok(pg + ': sessão vencida se renova sozinha', await dentro(x.page)); await x.ctx.close();
}));
await b.close();
for (const r of results) if (r[0] !== 'OK') console.log(r.join(' · '));
const f = results.filter(r => r[0] !== 'OK').length;
console.log(f ? f + ' falha(s) de ' + results.length : 'TODOS: ' + results.length + ' verificações passaram');
process.exit(f ? 1 : 0);
