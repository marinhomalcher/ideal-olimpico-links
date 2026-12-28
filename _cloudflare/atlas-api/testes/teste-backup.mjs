// Teste completo do login do administrador e das rotas de professores.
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

const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token, origin = ORIGIN, ctype = 'application/json' } = {}) {
  /*__tagsAuto*/ if (body&&body.dados&&typeof body.dados==='object'&&body.dados.tags===undefined&&/^\/api\/itens(\/[A-Z]\d{7})?$/.test(path)) body={...body,dados:{...body.dados,tags:['teste','automatico']}};
  if (body&&Array.isArray(body.itens)&&path==='/api/itens/grupo') body={...body,itens:body.itens.map(d=>d&&d.tags===undefined?{...d,tags:['teste','grupo']}:d)};
  if (path==='/api/itens'&&method==='POST'&&body&&body.confirmar_repetida===undefined) body={...body,confirmar_repetida:true};
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = ctype;
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}



db.exec("UPDATE usuarios SET papel='supervisor' WHERE nome='Márcio Alex'");
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Sup Química','sup.quimica@grupoideal.com.br','Química','supervisor')");
const lastCode=()=>mails.at(-1)?.codigo;
async function entrar(email){ db.exec('DELETE FROM login_rate_limits'); await call('/api/login/codigo',{method:'POST',body:{email}}); const r=await call('/api/login/verificar',{method:'POST',body:{email,codigo:lastCode()}}); return r.data.token; }


const tEdi=await (async()=>{db.exec('DELETE FROM login_rate_limits');await call('/api/login/codigo',{method:'POST',body:{email:'edi.franco@grupoideal.com.br'}});return (await call('/api/login/verificar',{method:'POST',body:{email:'edi.franco@grupoideal.com.br',codigo:lastCode()}})).data.token})();
async function tok(email){db.exec('DELETE FROM login_rate_limits');await call('/api/login/codigo',{method:'POST',body:{email}});return (await call('/api/login/verificar',{method:'POST',body:{email,codigo:lastCode()}})).data.token}
const tMarcio=await tok('marcio.alex@grupoideal.com.br'), tSupQ=await tok('sup.quimica@grupoideal.com.br');
const dados={etapa:'em',origem:'autoral',dificuldade:'Média',assunto:'Romantismo',bloom:'Aplicar',comando:'Comando',
 'alt-a':'A1','alt-b':'B1','alt-c':'C1','alt-d':'D1','alt-e':'E1',gabarito:'C'};
const tAdm=(await call('/api/adm/login',{method:'POST',body:{credential:await jwt({})}})).data.token;
for(let k=0;k<3;k++)await call('/api/itens',{method:'POST',token:tEdi,body:{dados}});
// muitas linhas para testar a paginação
const ins=db.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (NULL,'teste','{}')");for(let k=0;k<1203;k++)ins.run();
const nEventos=db.prepare('SELECT COUNT(*) n FROM eventos').get().n;
let r=await call('/api/adm/backups',{token:tMarcio});
ok('Cópias exigem sessão de ADM', r.status===401);
r=await call('/api/adm/backups',{token:tAdm});
ok('Lista vazia no início', r.status===200 && r.data.backups.length===0);
r=await call('/api/adm/backups',{method:'POST',token:tAdm,body:{}});
ok('Cópia manual feita', r.status===200 && r.data.backup.itens===3, JSON.stringify(r.data));
const chave=[...r2store.keys()].find(k=>k.startsWith('backups/'));
const copia=JSON.parse(new TextDecoder().decode(r2store.get(chave).bytes));
ok('Cópia tem as tabelas de conteúdo completas (com paginação)', copia.tabelas.itens.length===3 && copia.tabelas.item_versoes.length===3 && copia.tabelas.eventos.length===nEventos && copia.tabelas.usuarios.length>=5, copia.tabelas.eventos.length+' / '+nEventos);
ok('Cópia não leva sessões nem códigos de login', !('sessoes' in copia.tabelas) && !('login_codigos' in copia.tabelas) && !('login_rate_limits' in copia.tabelas));
r=await call('/api/adm/backups',{method:'POST',token:tAdm,body:{}});
ok('Cópia manual seguida: aguardar 1 minuto', r.status===429);
r=await call('/api/adm/backups',{token:tAdm});
const nome=r.data.backups[0].nome;
ok('Lista mostra a cópia', r.data.backups.length===1 && /^atlas-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.json$/.test(nome), nome);
const res=await worker.fetch(new Request('https://atlas-api.test/api/adm/backups/'+nome,{headers:{Origin:ORIGIN,Authorization:'Bearer '+tAdm}}),env);
const baixado=JSON.parse(await res.text());
ok('Download da cópia', res.status===200 && /attachment/.test(res.headers.get('content-disposition')) && baixado.tabelas.itens.length===3);
const res2=await worker.fetch(new Request('https://atlas-api.test/api/adm/backups/'+nome,{headers:{Origin:ORIGIN,Authorization:'Bearer '+tEdi}}),env);
ok('Professor não baixa cópia', res2.status===401);
const res3=await worker.fetch(new Request('https://atlas-api.test/img/../backups/'+nome),env);
ok('Cópia não sai pelo endereço público de imagens', res3.status===404);
// automática + limite de 5
const cctx={p:[],waitUntil(x){this.p.push(x)}};
for(let k=0;k<62;k++){r2store.set('backups/atlas-2026-01-'+String(k%28+1).padStart(2,'0')+'T00-00-'+String(k).padStart(2,'0')+'Z.json',{bytes:new Uint8Array(2),o:{},up:new Date()})}
await worker.scheduled({cron:'17 6 * * *'},env,cctx);await Promise.all(cctx.p);
const lista=[...r2store.keys()].filter(k=>k.startsWith('backups/')).sort();
ok('Cópia automática roda pelo agendamento', db.prepare("SELECT COUNT(*) n FROM eventos WHERE acao='backup_feito' AND detalhe LIKE '%automatico%'").get().n===1);
ok('Ficam só as 5 mais recentes', lista.length===5 && lista.at(-1).startsWith('backups/atlas-'+new Date().toISOString().slice(0,7))   /* a de agora (mês atual, UTC) */ , lista.length+' '+lista.at(-1));
// ===== cópia manual em etapas, com barra de progresso (28/12/2026) =====
// R2 de mentira com envio em partes que sobrevive entre pedidos, etag e gravação condicional
const envios=new Map();let nEtag=0,falharParte=0,sumirBytes=false;
{const putA=env.IMAGENS.put,getA=env.IMAGENS.get;const etags=new Map();
env.IMAGENS.put=async(k,b,o={})=>{if(o.onlyIf&&etags.get(k)!==o.onlyIf.etagMatches)return null;await putA(k,b,o);etags.set(k,'v'+(++nEtag));return{etag:etags.get(k)}};
env.IMAGENS.get=async k=>{const o=await getA(k);return o&&{...o,etag:etags.get(k)}};
env.IMAGENS.head=async k=>{const v=r2store.get(k);return v?{size:v.bytes.length}:null};
const mao=(k,u)=>({uploadId:u,uploadPart:async(n,b)=>{if(falharParte>0){falharParte--;throw new Error('R2 fora do ar (teste)')}const e=envios.get(u);const etag='p'+(++nEtag);e.partes.set(n,{etag,bytes:new Uint8Array(b).slice()});return{partNumber:n,etag}},
 complete:async l=>{const e=envios.get(u);const ps=l.map(p=>{const x=e.partes.get(p.partNumber);if(!x||x.etag!==p.etag)throw new Error('R2: parte trocada');return x.bytes});if(ps.slice(0,-1).some(p=>p.length!==8388608))throw new Error('R2: tamanho das partes');
  if(sumirBytes)ps.pop();const tudo=new Uint8Array(ps.reduce((a,p)=>a+p.length,0));let i=0;for(const p of ps){tudo.set(p,i);i+=p.length}r2store.set(k,{bytes:tudo,o:e.o,up:new Date()});envios.delete(u)},
 abort:async()=>{envios.delete(u)}});
env.IMAGENS.createMultipartUpload=async(k,o)=>{const u='u'+(++nEtag);envios.set(u,{o,partes:new Map()});return mao(k,u)};
env.IMAGENS.resumeMultipartUpload=(k,u)=>mao(k,u);}
const post=(p,b={})=>call('/api/adm/backups/'+p,{method:'POST',token:tAdm,body:b}),livre=()=>db.exec('DELETE FROM login_rate_limits');
const copias=()=>[...r2store.keys()].filter(k=>k.startsWith('backups/')).sort(),andamento=()=>[...r2store.keys()].filter(k=>k.startsWith('copia-andamento/'));
{const g=db.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (NULL,'grande',?)");for(let k=0;k<6200;k++)g.run(JSON.stringify({k,t:'ção'.repeat(1500)}))}   // ~45 MB
const antes=copias();
r=await call('/api/adm/backups/iniciar',{method:'POST',token:tEdi,body:{}});ok('Etapas: só o ADM começa',r.status===401,r.status);
livre();r=await post('iniciar');const velhoId=r.data.id;ok('Etapas: começa sem criar arquivo na lista nem apagar as antigas',r.status===200&&copias().join()===antes.join(),JSON.stringify(r.data));
r=await post('iniciar');ok('Etapas: outra em menos de um minuto espera',r.status===429);
await post('etapa',{id:velhoId});livre();r=await post('iniciar');const id=r.data.id;
ok('Etapas: começar outra descarta a que ficou pela metade',envios.size===1&&andamento().length===1,envios.size+' '+andamento());
r=await post('etapa',{id:velhoId});ok('Etapas: a tela antiga é avisada (409)',r.status===409,r.status);
const passos=[];r=await post('etapa',{id});passos.push(r.data);
{const erroA=console.error;console.error=()=>{};falharParte=1;r=await post('etapa',{id});console.error=erroA;ok('Etapas: falha no meio não perde o que já foi',r.status>=500&&copias().join()===antes.join(),r.status);}
{const [a,b]=await Promise.all([post('etapa',{id}),post('etapa',{id})]);const bons=[a,b].filter(x=>x.status===200);ok('Etapas: duas ao mesmo tempo, só uma vale',bons.length===1&&[a,b].some(x=>x.status===409),a.status+' '+b.status);}
livre();r=await post('iniciar');const id2=r.data.id;passos.length=0;do{r=await post('etapa',{id:id2});if(passos.length===0){falharParte=1;const e0=console.error;console.error=()=>{};await post('etapa',{id:id2});console.error=e0;falharParte=0}passos.push(r.data)}while(r.status===200&&!r.data.pronto&&passos.length<20);
ok('Etapas: a barra só anda para a frente e termina em 100',passos.length>=2&&passos.every((p,k)=>!k||p.avanco>=passos[k-1].avanco)&&passos.at(-1).avanco===100&&passos.slice(0,-1).every(p=>p.avanco<100),passos.map(p=>p.avanco).join());
{const k=copias().at(-1),txt=new TextDecoder('utf-8',{fatal:true}).decode(r2store.get(k).bytes),j=JSON.parse(txt);const t=Object.keys(j.tabelas);
ok('Etapas: o arquivo final tem o banco todo, linha por linha',j.tabelas.eventos.length>=6200+nEventos&&new Set(j.tabelas.eventos.map(e=>e.id)).size===j.tabelas.eventos.length&&j.tabelas.itens.length===3&&t.every(x=>x==='eventos'||x==='meta'||j.tabelas[x].length===db.prepare('SELECT COUNT(*) n FROM '+x).get().n)&&j.tabelas.eventos.filter(e=>e.acao==='grande').every((e,k)=>JSON.parse(e.detalhe).k===k),t.length+' tabelas, '+j.tabelas.eventos.length);
ok('Etapas: mesmas tabelas da cópia automática e nada sobrando em andamento',t.join()===Object.keys(copia.tabelas).join()&&andamento().length===0&&copias().length===5,andamento()+' '+copias().length);}
{await new Promise(r=>setTimeout(r,1100));   // o nome do arquivo tem a hora com segundos
const a=copias();livre();r=await post('iniciar');sumirBytes=true;const e0=console.error;console.error=()=>{};for(let k=0;k<20;k++){const x=await post('etapa',{id:r.data.id});if(x.status!==200)break}console.error=e0;sumirBytes=false;ok('Etapas: arquivo incompleto é recusado e as antigas ficam',copias().join()===a.join(),copias().length);}
// tela
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8791);
const K=S+'katexpkg/package/dist/';
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1280,height:900}});
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route=>{const f=new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2=>{const p=new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/','');r2.fulfill({status:200,headers:{'content-type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'font/'+p.split('.').pop(),'access-control-allow-origin':'*'},body:fs.readFileSync(K+p)})});
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8791');const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});
const paste=(sel,text)=>page.evaluate(([sel,text])=>{const el=document.querySelector(sel);el.focus();const dt=new DataTransfer();dt.setData('text/plain',text);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))},[sel,text]);
await page.addInitScript(t=>{try{sessionStorage.setItem('atlas_adm_token',t)}catch{}},tAdm);
await page.goto('https://atlas.provasideal.com.br/atlas/admin.html');
await page.waitForSelector('#list table');
ok('Página principal do ADM não mostra mais cópias nem retiradas', await page.locator('#sec-copias').isHidden() && await page.locator('#ret-painel').isHidden() && await page.locator('#sec-professores').isVisible());
ok('Página principal do ADM não tem mais o menu lateral (retiradas e cópias abrem pelo painel /adm/)', await page.locator('#app-view aside').count()===0 && (await page.getAttribute('a.back-link','href'))==='adm/');
await page.goto('https://atlas.provasideal.com.br/atlas/admin.html?secao=copias');
await page.waitForFunction(()=>document.querySelector('#backup-ultimo').textContent.includes('Última cópia'));
ok('Tela ADM: mostra a última cópia', true);
ok('Página "Cópias de segurança" mostra só esse quadro', await page.locator('#sec-copias').isVisible() && await page.locator('#sec-professores').isHidden() && await page.locator('#ret-painel').isHidden() && (await page.locator('#app-view h1').textContent())==='Cópias de segurança');
db.exec('DELETE FROM login_rate_limits');
const vistos=[];await page.exposeFunction('viuBarra',v=>vistos.push(v));await page.evaluate(()=>new MutationObserver(()=>window.viuBarra(document.querySelector('#backup-barra-pct').textContent)).observe(document.querySelector('#backup-barra-pct'),{childList:true}));
let quedas=1;await page.route('**/api/adm/backups/etapa',async r=>{if(quedas-->0)return r.abort();await r.fallback()});
await page.click('#backup-agora');await page.waitForFunction(()=>document.querySelector('#backup-status').textContent.includes('Cópia feita'),null,{timeout:30000});await page.screenshot({path:S+'backup-barra.png'});
ok('Tela ADM: a barra anda até 100% e aguenta uma queda de conexão',vistos.length>=3&&vistos.at(-1)==='100%'&&quedas<0,vistos.join(' '));
await page.click('#backup-ver');await page.waitForFunction(()=>document.querySelectorAll('#backup-lista tbody tr').length>0);
ok('Tela ADM: cópia manual e lista', (await page.$$('#backup-lista tbody tr')).length===5);
await page.goto('https://atlas.provasideal.com.br/atlas/admin.html?secao=retiradas');
await page.waitForSelector('#ret-painel:not([hidden])');
ok('Página "Questões retiradas" mostra só esse quadro', await page.locator('#sec-copias').isHidden() && await page.locator('#sec-supervisores').isHidden() && (await page.locator('#app-view h1').textContent())==='Questões retiradas');
await page.goto('https://atlas.provasideal.com.br/atlas/admin.html?secao=copias');
await page.waitForFunction(()=>document.querySelector('#backup-ultimo').textContent.includes('Última cópia'));
await page.click('#backup-ver');await page.waitForFunction(()=>document.querySelectorAll('#backup-lista tbody tr').length>0);
const [down]=await Promise.all([page.waitForEvent('download'),page.locator('#backup-lista tbody tr').first().getByText('Baixar').click()]);
ok('Tela ADM: botão Baixar entrega o arquivo', /^atlas-.*\.json$/.test(down.suggestedFilename()), down.suggestedFilename());
await page.screenshot({path:S+'backup.png',fullPage:true});
ok('Sem erros de JavaScript nem caixas do navegador', errors.length===0 && dialogs.length===0, errors.join(' | '));
await browser.close(); server.close();
for (const x of results) console.log(x.join(' | '));
const bad=results.filter(x=>x[0]!=='OK  ').length; console.log(bad?`\n${bad} FALHA(S)`:`\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
