// Hub de administração (adm/): CSP por meta tag, sem script inline, links apontando para páginas que
// existem, login do ADM (/api/adm/sessao) e abas. As telas iniciais do portal e do ATLAS não podem mais
// mostrar os acessos administrativos, mas as páginas de destino continuam existindo.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const RAIZ = fileURLToPath(new URL('../../../', import.meta.url));
const results = [];
const ok = (n, c, e = '') => results.push([c ? 'OK' : 'FALHOU', n, String(e).slice(0, 200)]);
const ler = f => fs.readFileSync(RAIZ + f, 'utf8');

// ---------- 1. Conferências estáticas ----------
const atlasHome = ler('atlas/index.html');
{ const adm = fs.readFileSync(new URL('../../../atlas/adm/index.html', import.meta.url), 'utf8'); ok('Link do ADM tem prévia com imagem', /property="og:image" content="https:\/\/atlas\.provasideal\.com\.br\/atlas-emblema\.png"/.test(adm)); }
ok('Tela inicial do ATLAS não mostra mais o cartão Administrador', !/data-role="Administrador"/.test(atlasHome) && !/'Administrador'/.test(atlasHome));
ok('Tela inicial do ATLAS mantém Professor, Professor Revisor e Coordenação', ['Professor', 'Supervisor', 'Coordenação'].every(r => atlasHome.includes('data-role="' + r + '"')));
ok('Páginas de destino continuam existindo', ['atlas/admin.html', 'atlas/admin-questoes.html', 'atlas/redacao-admin.html', 'atlas/redacao-lotes-admin.html'].every(f => fs.existsSync(RAIZ + f)));
ok('Alunos e Mapas de desempenho saíram do ATLAS (22/12/2026: são do ADM do Ideal Olímpico)', ['atlas/alunos-admin.html', 'atlas/desempenho-admin.html', 'atlas/atlas-cartao.js'].every(f => !fs.existsSync(RAIZ + f)));
const admPaginas = ['admin', 'admin-questoes', 'admin-selecoes', 'admin-relatorio', 'admin-enviar', 'admin-enviar-lote', 'admin-conferir'];
ok('Páginas admin do ATLAS voltam ao ADM do ATLAS (atlas/adm/) com "← Voltar ao painel"', admPaginas.every(f => ler('atlas/' + f + '.html').includes('<a class="back-link" href="adm/' + (['admin-relatorio', 'admin-conferir'].includes(f) ? '#pessoas' : '') + '">← Voltar ao painel</a>')));
ok('Páginas admin do ATLAS não têm mais o menu lateral antigo (cada função abre só pelo painel)', admPaginas.every(f => !/ÁREA DO ADM|<aside><small>/.test(ler('atlas/' + f + '.html'))));
ok('Redação volta à aba Redação do ADM do ATLAS', ['redacao-admin', 'redacao-lotes-admin'].every(f => ler('atlas/' + f + '.html').includes('href="adm/#redacao">← Voltar ao painel')) && !/Voltar à área do ADM/.test(['redacao-admin', 'redacao-lotes-admin'].map(f => ler('atlas/' + f + '.html')).join('')));

// ---------- 2. Navegador ----------
const ORIGEM = 'https://idealolimpico.com.br';
const fs_existe = h => fs.existsSync(RAIZ + 'atlas/' + h.replace(/^\.\.\//, '').replace(/[?#].*$/, ''));
const tipos = { html: 'text/html; charset=utf-8', js: 'application/javascript', css: 'text/css', png: 'image/png', json: 'application/json' };
const chamadas = [];
let sessaoValida = true;
const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.route(ORIGEM + '/**', route => {
  const u = new URL(route.request().url());
  if (u.pathname.startsWith('/api/')) return api(route);   // desde 13/12/2026 idealolimpico.com.br/api/* é o Worker
  let f = u.pathname.slice(1);
  if (f === '' || f.endsWith('/')) f += 'index.html';
  const p = RAIZ + f;
  if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nao encontrado' });
  if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, body: '' });
  return route.fulfill({ status: 200, contentType: tipos[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(p) });
});
let sairStatus = 200;
function api(route) {
  const req = route.request(); const u = new URL(req.url());
  chamadas.push(req.method() + ' ' + u.pathname + ' ' + (req.headers().authorization || ''));
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': ORIGEM, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST' } });
  const cors = { 'access-control-allow-origin': ORIGEM };
  if (u.pathname === '/api/adm/sessao') return sessaoValida && req.headers().authorization === 'Bearer tok-teste'
    ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, email: 'adm@grupoideal.com.br' }) })
    : route.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: false, error: 'Sessão expirada. Entre novamente.' }) });
  if (u.pathname === '/api/adm/login') return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, token: 'tok-teste', email: 'adm@grupoideal.com.br' }) });
  if (u.pathname === '/api/adm/sair') return route.fulfill({ status: sairStatus, contentType: 'application/json', headers: cors, body: JSON.stringify(sairStatus === 200 ? { ok: true } : { ok: false, error: 'Sessão expirada. Entre novamente.' }) });
  return route.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: '{"ok":false}' });
}
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', api);
await ctx.route('https://accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' },
  body: 'window.google={accounts:{id:{initialize(o){window.__gsiInit=o},renderButton(el){const b=document.createElement("button");b.id="gsi-falso";b.textContent="Fazer login com o Google";b.addEventListener("click",()=>window.__gsiInit.callback({credential:"cred-teste"}));el.append(b)},disableAutoSelect(){window.__gsiOff=true}}}}' }));
// Ponte do coordenador falsa (etapa 2, lote A): mesmo protocolo da implantação da coordenação (ready → authorize → connected → call/result).
const chamadasPonte = [];
await ctx.route('https://script.google.com/**', route => {
  chamadasPonte.push(route.request().url());
  route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>ponte falsa</title><script>
(function(){const parentOrigin='https://idealolimpico.com.br';const nonce='abcdefghijklmnopqrstuvwxyz0123';let authorized=false;
const send=m=>window.top.postMessage(m,parentOrigin);
window.addEventListener('message',e=>{if(e.source!==window.top||e.origin!==parentOrigin||!e.data)return;const d=e.data;
if(d.type==='ideal-coord-authorize'&&d.nonce===nonce){authorized=true;send({type:'ideal-coord-connected',nonce});return;}
if(d.type!=='ideal-coord-call'||!authorized)return;
window.__n=(window.__n||0)+1;if(window.__n===3)send({type:'ideal-coord-result',id:d.id,ok:false,error:'Acesso restrito à conta autorizada do coordenador.'});
else send({type:'ideal-coord-result',id:d.id,ok:true,data:{mensagem:'Feito: '+d.method+' '+JSON.stringify(d.args)}});});
send({type:'ideal-coord-ready',nonce});})();
</script>` });
});
await ctx.addInitScript(() => { window.__cspv = []; document.addEventListener('securitypolicyviolation', e => window.__cspv.push(e.violatedDirective + ' ' + (e.blockedURI || ''))); });
const page = await ctx.newPage();
const erros = []; page.on('pageerror', e => erros.push(e.message));
const violacoes = () => page.evaluate(() => window.__cspv.splice(0));
const visivel = id => page.evaluate(id => !document.getElementById(id).classList.contains('hidden'), id);

// 2a. Sem sessão: tela de login com o botão do Google
await page.goto(ORIGEM + '/atlas/index.html');
// 2h. ADM do ATLAS separado (atlas/adm/, que vira atlas.provasideal.com.br/adm/): só ATLAS, sem Inscrições nem Olimpíadas.
await page.evaluate(() => sessionStorage.setItem('atlas_adm_token', 'tok-teste'));
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(ORIGEM + '/atlas/adm/');
await page.waitForTimeout(600);
ok('ADM do ATLAS: entra com o token e mostra as abas Sistema de avaliação, Redação, Pessoas e Configurações', await visivel('appSec') && (await page.evaluate(() => [...document.querySelectorAll('.tab')].map(b => b.textContent).join('|'))) === 'Sistema de avaliação|Redação|Pessoas|Configurações');
ok('ADM do ATLAS: sem Inscrições, Olimpíadas, planilha, ponte do Apps Script, Alunos nem Mapas de desempenho', await page.evaluate(() => !/Inscrições|Planilha do portal|Comprovantes|alunos-admin|desempenho-admin/.test(document.body.innerHTML) && !document.getElementById('ponteCoordenador')));
const linksAtlas = await page.evaluate(() => [...document.querySelectorAll('a.card')].map(a => a.getAttribute('href')));
ok('ADM do ATLAS: cartões apontam para as páginas do ATLAS (../) e todas existem', linksAtlas.length === 14 && linksAtlas.every(h => h.startsWith('../') && fs_existe(h)), linksAtlas.join('|'));
ok('ADM do ATLAS: rodapé leva ao ADM das Olimpíadas', await page.getAttribute('footer a', 'href') === 'https://idealolimpico.com.br/adm/');
const titulos = id => page.evaluate(i => [...document.querySelectorAll('#' + i + ' a.card b')].map(b => b.textContent).join('|'), id);
ok('ADM do ATLAS: Sistema de avaliação com provas, calendário e questões', (await titulos('aba-questoes')) === 'Avaliações bimestrais|Calendário de dias não úteis|Questões|Enviar questões|Questões retiradas', await titulos('aba-questoes'));
ok('ADM do ATLAS: Pessoas com cadastros, relatório e catalogação', (await titulos('aba-pessoas')) === 'Professores e colaboradores|Horários 2027|CH por série 2027|Relatório de produtividade|Catalogação pelos professores', await titulos('aba-pessoas'));
await page.click('#tab-sistema');
ok('ADM do ATLAS: aba Configurações só com Cópias de segurança', await visivel('aba-sistema') && (await titulos('aba-sistema')) === 'Cópias de segurança' && page.url().endsWith('#sistema'));
if (process.env.ATLAS_PRINTS) { await page.click('#tab-questoes'); await page.waitForTimeout(200); await page.screenshot({ path: process.env.ATLAS_PRINTS + '/adm-atlas.png', fullPage: true }); }
ok('ADM do ATLAS: sem erro de JavaScript nem violação de CSP', erros.length === 0 && (await violacoes()).length === 0, erros.join('|'));
await browser.close();

for (const [estado, nome, extra] of results) console.log(estado.padEnd(7), nome, extra ? '— ' + extra : '');
const falhas = results.filter(x => x[0] === 'FALHOU').length;
console.log(falhas ? `FALHOU: ${falhas} falha(s) em ${results.length}` : `TODOS: ${results.length} verificações passaram`);
if (falhas) process.exitCode = 1;
