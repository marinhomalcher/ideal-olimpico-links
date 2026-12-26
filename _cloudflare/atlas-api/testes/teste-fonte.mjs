// Fonte, Ano e Militares (26/12/2026): regra da fonte, gravação no envio, filtros do banco, preenchimento das antigas e tela.
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/';   // dependências (katex, exceljs) e prints
const REPO = fileURLToPath(new URL('../../../', import.meta.url));   // raiz do repositório
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 160)]);
const ANO = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date()));   // ano atual (os relatórios usam o relógio real)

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
const env = { ATLAS_HOJE_TESTE: '2026-11-13' /* data fixa (dia de aula): não depende do relógio real */, DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ...correio('segredo-de-teste') };
const mails=[];
const r2store=new Map();env.IMAGENS={put:async(k,b,o={})=>{const bytes=typeof b==='string'?new TextEncoder().encode(b):new Uint8Array(b);r2store.set(k,{bytes,o,up:new Date()})},get:async k=>{const v=r2store.get(k);return v?{body:v.bytes,httpMetadata:v.o.httpMetadata}:null},delete:async k=>{r2store.delete(k)},list:async({prefix=''}={})=>({objects:[...r2store].filter(([k])=>k.startsWith(prefix)).map(([key,v])=>({key,size:v.bytes.length,uploaded:v.up})),truncated:false})};

// professores de exemplo
db.exec(`INSERT INTO usuarios (nome,email,disciplina,papel) VALUES
 ('Edi Franco','edi.franco@grupoideal.com.br','Literatura','professor'),
 ('Márcio Alex','marcio.alex@grupoideal.com.br','Literatura','professor'),
 ('Felipe Augusto','felipe.costa@pleno.grupoideal.com.br','Química','professor'),
 ('Andrey Uchôa','andrey.uchoa@grupoideal.com.br','Matemática','professor'),
 ('Telma Paes','telma.paes@grupoideal.com.br','Literatura','professor');`);

// ---- Google falso: chave RSA de teste + JWKS ----
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const otherKp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
const realFetch = globalThis.fetch;
let certFetches = 0;
globalThis.fetch = async (url, opts) => {
  if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') {
    certFetches++;
    return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'teste1', alg: 'RS256', use: 'sig' }] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
  }
  if (String(url) === 'https://mailer.test/exec') { mails.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json'}}); }
  return realFetch(url, opts);
};
const b64u = b => Buffer.from(b).toString('base64url');
async function jwt(claims, { key = kp.privateKey, kid = 'teste1', alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT, sub: '123', email: 'marinhomalcher@gmail.com', email_verified: true, name: 'Marinho', iat: now, exp: now + 3600, ...claims };
  const head = b64u(JSON.stringify({ alg, kid, typ: 'JWT' })) + '.' + b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head));
  return head + '.' + b64u(new Uint8Array(sig));
}


// ---- Enviar lote de provas antigas (28/11/2026) ----
// Mesmo caminho da tela admin-enviar-lote.html: uma chamada por questão, com avisos e imagem embutida (data URI).
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token, origin = ORIGIN } = {}) {
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;
ok('ADM entra', !!tAdm);
const Q = (cmd, extra = {}) => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'B', ...extra });
const { fonteEAno } = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/fonte.js').href);
const prep = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/preencher-fonte.mjs').href);
const igual = (a, f, n) => a.fonte === f && a.ano === n;
ok('Regra: tag de vestibular', igual(fonteEAno({ tags: ['FAMEMA 2027'] }), 'FAMEMA', 2027));
ok('Regra: ENEM em minúsculas', igual(fonteEAno({ tags: ['enem 2015'] }), 'ENEM', 2015));
ok('Regra: a fonte não leva o curso', igual(fonteEAno({ caminho: 'D:\\x\\FAMEMA_OBJ_2027_MED.pdf' }), 'FAMEMA', 2027));
ok('Regra: simulado de sistema é o sistema, mesmo imitando a UERJ', igual(fonteEAno({ tags: ['uerj 2024 adaptada'], caminho: 'D:\\A\\Sistemas de Ensino\\POLIEDRO\\3ª SÉRIE\\UERJ\\3SERIE_UERJ_2024.pdf' }), 'POLIEDRO', 2024));
ok('Regra: pasta antiga BANCO_QUESTÕES', igual(fonteEAno({ caminho: 'D:\\BANCO_QUESTÕES\\1SÉRIE_POLIEDRO_2018_C4.pdf' }), 'POLIEDRO', 2018));
ok('Regra: simulado sem sistema conhecido fica sem fonte', igual(fonteEAno({ tags: ['simulado fuvest 2017'] }), null, 2017));
ok('Regra: prova da escola fica sem fonte e sem ano', igual(fonteEAno({ caminho: 'D:\\PROVAS\\1MED_2BIM_P1_23.05.docx', prova: '1MED_2BIM_P1_23.05' }), null, null));
ok('Regra: grafia EsPCEx', fonteEAno({ tags: ['espcex 2025'] }).fonte === 'EsPCEx');

const linha = c => db.prepare('SELECT fonte, ano_prova, versao_atual FROM itens WHERE codigo = ?').get(c);
const env1 = async (cmd, extra, corpo = {}) => (await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Física', dados: Q(cmd, extra), confirmar_repetida: true, ...corpo } })).data;
const a = (await env1('Questão fictícia da faculdade', { tags: ['FAMEMA 2027'] })).item.codigo;
const b = (await env1('Questão fictícia de concurso militar', { tags: ['ESPCEX 2026'] })).item.codigo;
const c = (await env1('Questão fictícia de colégio militar', {}, { caminho: 'D:\\x\\CMRJ_OBJ_2025_6ANO_MAT.pdf' })).item.codigo;
const d = (await env1('Questão fictícia da própria escola', {})).item.codigo;
ok('Envio: grava fonte e ano pela tag', linha(a).fonte === 'FAMEMA' && linha(a).ano_prova === 2027, JSON.stringify(linha(a)));
ok('Envio: grava fonte e ano pelo arquivo quando não há tag', linha(c).fonte === 'CMRJ' && linha(c).ano_prova === 2025, JSON.stringify(linha(c)));
ok('Envio: sem origem conhecida fica vazio', linha(d).fonte === null && linha(d).ano_prova === null);
const g = await call('/api/adm/itens/grupo', { method: 'POST', token: tAdm, body: { disciplina: 'História', texto: { 'texto-base': '<p>Texto fictício do grupo de fonte.</p>' },
  itens: [{ dados: Q('Primeira do grupo de fonte', { tags: ['FGV 2027'] }) }, { dados: Q('Segunda do grupo de fonte', { tags: ['FGV 2027'] }) }] } });
ok('Envio em grupo: grava fonte e ano nas duas', g.status === 200 && g.data.grupo.itens.every(x => linha(x).fonte === 'FGV' && linha(x).ano_prova === 2027), JSON.stringify(g.data));

const banco = async q => (await call('/api/adm/banco?situacao=todas&' + q, { token: tAdm })).data;
const cods = async q => (await banco(q)).itens.map(i => i.codigo).sort().join();
const juntos = (...x) => x.sort().join();
ok('Filtro Fonte', await cods('fonte=FAMEMA') === a);
ok('Filtro Ano', await cods('ano=2026') === b);
ok('Filtro Fonte + Ano', await cods('fonte=FGV&ano=2026') === '');
ok('Filtro "Sem fonte"', await cods('fonte=@sem') === d);
ok('Militares: os dois tipos', await cods('militares=todos') === juntos(b, c));
ok('Militares: só concursos', await cods('militares=concursos') === b);
ok('Militares: só Colégios Militares', await cods('militares=colegios') === c);
const lista = await banco('');
ok('Banco: manda as listas de fontes e anos', lista.fontes.join() === 'CMRJ,EsPCEx,FAMEMA,FGV' && lista.anos.join() === '2027,2026,2025', JSON.stringify([lista.fontes, lista.anos]));
const item = (await call('/api/adm/itens/' + a, { token: tAdm })).data.item;
ok('Questão aberta traz fonte e ano', item.instituicao === 'FAMEMA' && item.ano_prova === 2027, JSON.stringify([item.instituicao, item.ano_prova]));
await call('/api/adm/itens/' + a, { method: 'PUT', token: tAdm, body: { dados: { ...item.dados, comando: '<p>Comando corrigido</p>' }, versao: item.versao_atual } });
ok('Editar a questão não apaga fonte e ano', linha(a).fonte === 'FAMEMA' && linha(a).versao_atual === 2, JSON.stringify(linha(a)));

// ---- preenchimento das antigas ----
db.exec('UPDATE itens SET fonte = NULL, ano_prova = NULL');
const idDe = x => db.prepare('SELECT id FROM itens WHERE codigo = ?').get(x).id;
const daBanco = x => { const r = db.prepare('SELECT v.dados FROM item_versoes v WHERE v.item_id = ? AND v.versao = 1').get(idDe(x)); const j = JSON.parse(r.dados);
  return { id: idDe(x), codigo: x, comando: j.comando, a: j['alt-a'], b: j['alt-b'], c: j['alt-c'], d: j['alt-d'], e: j['alt-e'], texto: j['texto-base'] || '' }; };
const loteF = (prova, cmd, tag) => ({ prova, questoes: [{ n: 1, dados: Q(cmd, { tags: [tag] }), original: { caminho: 'D:\\x\\' + prova + '.pdf' } }] });
const longo = 'Questão fictícia da faculdade';
const idx = prep.preparar([loteF('FAMEMA_OBJ_2027_MED', longo, 'FAMEMA 2027'), loteF('ESA_OBJ_2026', 'Questão fictícia de concurso militar', 'ESA 2026')]);
const linhas = [{ ...daBanco(a) }, { ...daBanco(b) }, { ...daBanco(c), prova: 'CMRJ_OBJ_2025_6ANO_MAT', caminho: null }, daBanco(d)];
// as alternativas de teste são curtas: estica o comando para passar do mínimo que identifica uma questão
const esticado = ' com um enunciado bem comprido para identificar a questão sem margem de dúvida';
const idx2 = prep.preparar([loteF('FAMEMA_OBJ_2027_MED', longo + esticado, 'FAMEMA 2027')]);
const achou = prep.casar({ ...daBanco(a), comando: '<p>' + longo + esticado + '</p>', texto: '<p>outro</p>' }, idx2);
ok('Antigas: acha pelo texto', achou && achou.fonte === 'FAMEMA' && achou.ano === 2027 && achou.por === 'texto', JSON.stringify(achou));
const duas = prep.preparar([loteF('FAMEMA_OBJ_2027_MED', longo + esticado, 'FAMEMA 2027'), loteF('FGV_OBJ_2027', longo + esticado, 'FGV 2027')]);
ok('Antigas: texto em duas fontes não é preenchido', !!prep.casar({ ...daBanco(a), comando: '<p>' + longo + esticado + '</p>' }, duas).conflito);
const res = prep.gerarSql(linhas, idx);
db.exec(res.sql);
ok('Antigas: o SQL preenche pelo texto-base igual e pelo item_origem', linha(a).fonte === 'FAMEMA' && linha(c).fonte === 'CMRJ' && linha(c).ano_prova === 2025 && linha(d).fonte === null, JSON.stringify([linha(a), linha(b), linha(c), res.rel]));
db.exec("UPDATE itens SET fonte = 'OUTRA' WHERE codigo = '" + a + "'"); db.exec(res.sql);
ok('Antigas: rodar de novo não sobrescreve o que já tem fonte', linha(a).fonte === 'OUTRA');
db.exec("UPDATE itens SET fonte = 'FAMEMA' WHERE codigo = '" + a + "'");

// ---- migração 0046 sobre o banco anterior ----
{ const velho = new DatabaseSync(':memory:');
  const esquema = fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8');
  velho.exec(esquema.slice(0, esquema.indexOf('-- ---------- v46 ----------')));
  velho.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0046_fonte_ano.sql', 'utf8'));
  ok('Migração 0046 aplica sobre o schema 45', velho.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '46' && velho.prepare('SELECT COUNT(*) AS n FROM pragma_table_info(\'itens\') WHERE name IN (\'fonte\',\'ano_prova\')').get().n === 2); }

// ================= tela (Banco de questões) =================
// devolve os dados de antes do preenchimento
{ const por = (cod, f, n) => db.prepare('UPDATE itens SET fonte = ?, ano_prova = ? WHERE codigo = ?').run(f, n, cod);
  por(a, 'FAMEMA', 2027); por(b, 'EsPCEx', 2026); por(c, 'CMRJ', 2025); por(d, null, null); for (const x of g.data.grupo.itens) por(x, 'FGV', 2027); }
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8819);
const K=S+'katexpkg/package/dist/';
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1280,height:900}});
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route=>{const f=new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2=>{const p=new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/','');r2.fulfill({status:200,headers:{'content-type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'font/'+p.split('.').pop(),'access-control-allow-origin':'*'},body:fs.readFileSync(K+p)})});
await ctx.route('https://accounts.google.com/**', r2=>r2.fulfill({status:200,contentType:'application/javascript',body:'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}'}));
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8819');const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});
await ctx.addInitScript(t => sessionStorage.setItem('atlas_adm_token', t), tAdm);
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.setViewportSize({ width: 2560, height: 1200 }); await page.goto('https://atlas.provasideal.com.br/atlas/admin-questoes.html'); await page.waitForSelector('#lista-q button', { state: 'attached' });
const opcoes = id => page.$$eval(id + ' option', o => o.map(x => x.textContent));
ok('Tela: o filtro Fonte lista as instituições', (await opcoes('#f-fonte')).join('|') === 'Todas as fontes|CMRJ|EsPCEx|FAMEMA|FGV|Autoral (do professor)|Sem fonte', (await opcoes('#f-fonte')).join('|'));
ok('Tela: o filtro Ano lista os anos, do mais novo ao mais antigo', (await opcoes('#f-ano')).join('|') === 'Todos os anos|2027|2026|2025');
ok('Tela: não há mais "Todas as origens"', !(await page.$('#f-origem')));
const esperar = n => page.waitForFunction(n => document.querySelectorAll('#lista-q button').length === n, n, { timeout: 8000 }).then(() => true, () => false);
await page.selectOption('#f-fonte', 'FGV'); ok('Tela: filtrar por FGV mostra as duas', await esperar(2));
await page.selectOption('#f-fonte', ''); await page.selectOption('#f-militares', 'colegios'); ok('Tela: Colégios Militares', await esperar(1));
ok('Tela: os dados da questão mostram fonte e ano', /CMRJ/.test(await page.textContent('#q-dados')) && /2025/.test(await page.textContent('#q-dados')), await page.textContent('#q-dados'));
await page.screenshot({ path: S + 'filtros-fonte.png' });
await page.click('#f-limpar'); await page.selectOption('#f-ano', '2027'); ok('Tela: ano 2027 (FAMEMA e as duas da FGV)', await esperar(3));
ok('Tela: sem erro de JavaScript', errors.length === 0, errors.join(' · '));
await browser.close(); server.close();
for (const r of results) console.log(r.join('  '));
const falhas = results.filter(r => r[0] !== 'OK  ').length;
console.log(falhas ? falhas + ' falha(s)' : 'TODOS OS TESTES PASSARAM (' + results.length + ')');
process.exit(falhas ? 1 : 0);
