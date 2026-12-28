// Conteúdo da prova (17/12/2026): o professor marca até onde do livro do Poliedro vai cobrar; vale o mais atrasado;
// o ADM baixa o Excel (consolidado, todas as marcações, uma aba por professor). Dados fictícios.
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';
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
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Prof Química','prof.quimica@grupoideal.com.br','Química','professor')");
const tProfQ=await tok('prof.quimica@grupoideal.com.br');
const base={etapa:'em',origem:'autoral',dificuldade:'Média',assunto:'Romantismo',bloom:'Aplicar',comando:'Comando base',
 'alt-a':'A1','alt-b':'B1','alt-c':'C1','alt-d':'D1','alt-e':'E1',gabarito:'C'};
const espera=()=>new Promise(r=>setTimeout(r,30));

// ===== Conteúdo da prova (17/12/2026) =====
const PORTA=8797;
const tAdm=(await call('/api/adm/login',{method:'POST',body:{credential:await jwt({})}})).data.token;
const tAndrey=await tok('andrey.uchoa@grupoideal.com.br');
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Prof Mat Dois','mat.dois@grupoideal.com.br','Matemática','professor'),('Sup Mat','sup.mat@grupoideal.com.br','Matemática','supervisor')");
const tMat2=await tok('mat.dois@grupoideal.com.br'), tSupMat=await tok('sup.mat@grupoideal.com.br');
const ARV=JSON.parse(fs.readFileSync(REPO+'atlas/conteudo-poliedro.json','utf8'));
const folhas=(s,f)=>{const out=[];for(const it of ARV.series[s].frentes.find(x=>x.id===f).itens){if(it.subs)for(const x of it.subs)out.push({id:x.id,ordem:x.ordem,rotulo:'Cap. '+it.cap+' · '+it.nome+' › '+x.nome});else out.push({id:it.id,ordem:it.ordem,rotulo:'Cap. '+it.cap+' · '+it.nome})}return out};
const { FRENTES } = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/conteudo.js').href);
{ // Os livros das outras disciplinas (22/12/2026): arquivo x servidor x catálogo de assuntos
  const cat={...JSON.parse(fs.readFileSync(REPO+'atlas/catalogo-assuntos.json','utf8')).disciplines,...JSON.parse(fs.readFileSync(REPO+'atlas/catalogo-literatura.json','utf8')).disciplines};
  const caminhos=(o,p='')=>Object.entries(o).flatMap(([k,v])=>[p+k,...caminhos(v,p+k+' › ')]);
  let caps=0;const ruins=[];
  for(const d of Object.keys(FRENTES).filter(x=>x!=='Matemática')){
    const a=JSON.parse(fs.readFileSync(REPO+'atlas/conteudo-poliedro-'+d.normalize('NFD').replace(/[^a-z]/gi,'').toLowerCase()+'.json','utf8')),validos=new Set(caminhos(cat[d]));
    if(a.disciplina!==d)ruins.push(d+': disciplina');
    if(JSON.stringify(Object.fromEntries(Object.entries(a.series).map(([k,v])=>[k,v.frentes.map(f=>f.id)])))!==JSON.stringify(FRENTES[d]))ruins.push(d+': frentes');
    for(const [k,v] of Object.entries(a.series))for(const f of v.frentes)f.itens.forEach((it,i)=>{caps++;
      if(it.ordem!==i+1||!new RegExp('^'+k+f.id+'-\\d{2}$').test(it.id)||!it.nome||!v.livros.includes(it.livro))ruins.push(d+' '+it.id);
      for(const x of it.atlas)if(!validos.has(x))ruins.push(d+' '+it.id+': '+x)});
  }
  ok('Livros das outras 11 disciplinas: 984 capítulos, frentes iguais às do servidor, assuntos do catálogo',Object.keys(FRENTES).length===12&&caps===984&&!ruins.length,caps+' '+ruins.join(' ; '));
  ok('Fora: Educação Física, Espanhol e Redação; Artes sem 2ª série',!FRENTES['Educação Física']&&!FRENTES['Espanhol']&&!FRENTES['Redação']&&!FRENTES['Artes'][2]);
}
const ANO_P=2027;   // o ATLAS começa em 2027 (28/12/2026); env.ATLAS_HOJE_TESTE é 2026-11-13, que aceita até 2027
let r=await call('/api/saude');
ok('Schema 47', r.data.schema==='47', r.data.schema);
ok('Árvore do livro: 3 séries, frentes A–D na 1ª e 2ª e 1–4 na 3ª', ['A','B','C','D'].every(f=>ARV.series['1'].frentes.some(x=>x.id===f)) && ['1','2','3','4'].every(f=>ARV.series['3'].frentes.some(x=>x.id===f)));
const cf=ARV.series['1'].frentes.find(f=>f.id==='A').itens.find(i=>i.nome==='Complemento de funções');
ok('Complemento de funções abre nos subtópicos do professor (par e ímpar, crescente, composta, inversa…)', cf && cf.subs.map(s=>s.nome).join('|').includes('Função par e função ímpar') && cf.subs.some(s=>s.nome==='Função inversa'), JSON.stringify(cf&&cf.subs.map(s=>s.nome)));
ok('Frente D da 1ª série aparece uma vez só (não repete por volume)', ARV.series['1'].frentes.find(f=>f.id==='D').itens.length===5, ARV.series['1'].frentes.find(f=>f.id==='D').itens.map(i=>i.nome).join('|'));
const ordens=folhas('1','A').map(x=>x.ordem);
ok('Posições da sequência do livro crescem de 1 em 1', ordens.every((o,k)=>o===k+1));
const FA=folhas('1','A');
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1');
ok('Sem login é recusado', r.status===401, r.status);
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tEdi});
ok('Professor de Literatura já marca o conteúdo', r.status===200 && r.data.liberada===true, JSON.stringify(r.data));
r=await call('/api/conteudo',{method:'PUT',token:tEdi,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:FA[3].id,ordem:FA[3].ordem,rotulo:FA[3].rotulo}});
ok('Literatura não aceita a frente de Português', r.status===400, r.status);
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Prof Artes','prof.artes@grupoideal.com.br','Artes','professor'),('Prof Edf','prof.edf@grupoideal.com.br','Educação Física','professor')");
const tArt=await tok('prof.artes@grupoideal.com.br'),tEdf=await tok('prof.edf@grupoideal.com.br');
r=await call('/api/conteudo',{method:'PUT',token:tArt,body:{ano:ANO_P,bimestre:4,serie:2,frente:'U',item:'2U-01',ordem:1,rotulo:'x'}});
ok('Artes não tem 2ª série', r.status===400, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tEdf,body:{ano:ANO_P,bimestre:4,serie:1,frente:'U',item:'1U-01',ordem:1,rotulo:'x'}});
ok('Educação Física não marca conteúdo', r.status===403, r.status);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:1,frente:'E',item:'1E-01',ordem:1,rotulo:'x'}});
ok('Frente inválida recusada', r.status===400, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:3,frente:'A',item:'3A-01',ordem:1,rotulo:'x'}});
ok('3ª série só aceita frentes 1 a 4', r.status===400, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:'2B-01',ordem:1,rotulo:'x'}});
ok('Item de outra série/frente recusado', r.status===400, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:2030,bimestre:1,serie:1,frente:'A',item:FA[0].id,ordem:1,rotulo:'x'}});
ok('Ano fora do intervalo recusado', r.status===400, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:FA[10].id,ordem:FA[10].ordem,rotulo:FA[10].rotulo}});
ok('Professor de Matemática marca até um ponto da Frente A', r.status===200, JSON.stringify(r.data));
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:FA[12].id,ordem:FA[12].ordem,rotulo:FA[12].rotulo}});
ok('Marcar de novo troca a marcação (uma por série e frente)', r.status===200 && db.prepare("SELECT COUNT(*) n, MAX(ordem) o FROM conteudo_marcacoes").get().n===1 && db.prepare("SELECT ordem o FROM conteudo_marcacoes").get().o===FA[12].ordem);
await call('/api/conteudo',{method:'PUT',token:tMat2,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:FA[7].id,ordem:FA[7].ordem,rotulo:FA[7].rotulo}});
await call('/api/conteudo',{method:'PUT',token:tSupMat,body:{ano:ANO_P,bimestre:1,serie:1,frente:'B',item:folhas('1','B')[4].id,ordem:5,rotulo:folhas('1','B')[4].rotulo}});
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('GET traz as minhas e as dos colegas de Matemática', r.data.minhas.length===1 && r.data.minhas[0].ordem===FA[12].ordem && r.data.outros.length===2 && r.data.outros.some(o=>o.nome==='Prof Mat Dois'&&o.ordem===FA[7].ordem), JSON.stringify(r.data));
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=2',{token:tAndrey});
ok('Outro bimestre começa vazio', r.data.minhas.length===0 && r.data.outros.length===0);
r=await call('/api/adm/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAdm});
ok('ADM recebe todas as marcações e os professores das disciplinas com livro', r.status===200 && r.data.marcacoes.length===3 && r.data.professores.some(p=>p.nome==='Andrey Uchôa') && r.data.professores.some(p=>p.nome==='Edi Franco') && !r.data.professores.some(p=>p.nome==='Prof Edf'), JSON.stringify(r.data).slice(0,200));
r=await call('/api/adm/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('Professor não usa a rota do ADM', r.status===401||r.status===403, r.status);
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1&serie=1&frente=B',{method:'DELETE',token:tSupMat});
ok('Limpar apaga só a marcação dele', r.status===200 && db.prepare("SELECT COUNT(*) n FROM conteudo_marcacoes").get().n===2);
// o conteúdo só cresce: o que foi marcado no 1º bimestre fica travado no 2º
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:2,serie:1,frente:'A',item:FA[10].id,ordem:FA[10].ordem,rotulo:FA[10].rotulo}});
ok('2º bimestre não aceita ponto antes do que já foi dado no 1º', r.status===409 && /já é conteúdo dado/.test(r.data.error), r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:2,serie:1,frente:'A',item:FA[12].id,ordem:FA[12].ordem,rotulo:FA[12].rotulo}});
ok('2º bimestre não aceita o mesmo ponto do 1º (precisa ir além)', r.status===409, r.data?.error);
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:2,serie:1,frente:'A',item:FA[16].id,ordem:FA[16].ordem,rotulo:FA[16].rotulo}});
ok('2º bimestre aceita ponto mais adiante', r.status===200, r.data?.error);
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=2',{token:tAndrey});
ok('GET do 2º bimestre traz o que já foi dado no 1º (travado)', r.data.anteriores['1|A'] && r.data.anteriores['1|A'].ordem===FA[12].ordem && r.data.anteriores['1|A'].bimestre===1, JSON.stringify(r.data.anteriores));
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('GET do 1º bimestre avisa que ele fechou', r.data.travadas['1|A']===2, JSON.stringify(r.data.travadas));
r=await call('/api/conteudo',{method:'PUT',token:tAndrey,body:{ano:ANO_P,bimestre:1,serie:1,frente:'A',item:FA[13].id,ordem:FA[13].ordem,rotulo:FA[13].rotulo}});
ok('Depois de marcar o 2º, o 1º não muda', r.status===409 && /já fechou/.test(r.data.error), r.data?.error);
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1&serie=1&frente=A',{method:'DELETE',token:tAndrey});
ok('…nem é apagado', r.status===409 && db.prepare("SELECT COUNT(*) n FROM conteudo_marcacoes WHERE bimestre=1").get().n===2, r.status);
r=await call('/api/adm/backups',{method:'POST',token:tAdm,body:{}});
ok('Cópia de segurança inclui conteudo_marcacoes', r.status===200 && JSON.parse(Buffer.from(r2store.get('backups/'+r.data.backup.nome).bytes).toString('utf8')).tabelas.conteudo_marcacoes.length===3);
env.ATLAS_MANUTENCAO='1';
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('Com o ATLAS em manutenção, o professor fica de fora (como o resto)', r.status===423, r.status);
env.ATLAS_MANUTENCAO_ATE='2026-12-18T06:00';env.ATLAS_AGORA_TESTE='2026-12-18T05:59';
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('Manutenção com hora de fim: às 5h59 ainda fechado', r.status===423, r.status);
env.ATLAS_AGORA_TESTE='2026-12-18T06:00';
r=await call('/api/conteudo?ano='+ANO_P+'&bimestre=1',{token:tAndrey});
ok('…às 6h00 abre sozinho, sem novo deploy', r.status===200, r.status);
delete env.ATLAS_MANUTENCAO_ATE;delete env.ATLAS_AGORA_TESTE;
env.ATLAS_MANUTENCAO='0';
{ const sql=fs.readFileSync(REPO+'_cloudflare/atlas-api/schema.sql','utf8'); const m=new DatabaseSync(':memory:');
  m.exec(sql.split('-- ---------- v36 ----------')[0]); m.exec(fs.readFileSync(REPO+'_cloudflare/atlas-api/migrations/0036_conteudo_prova.sql','utf8'));
  ok('Migração 0036 cria conteudo_marcacoes sobre o schema 35 e marca a versão 36', m.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='conteudo_marcacoes'").get().n===1 && m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor==='36'); }

// ===== telas =====
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(PORTA);
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1440,height:900}});
await ctx.route('https://atlas.provasideal.com.br/**', route=>{const f=new URL(route.request().url()).pathname.replace(/^\//,'')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/**', r2=>r2.fulfill({status:200,headers:{'content-type':'application/javascript','access-control-allow-origin':'*'},body:fs.readFileSync(S+'cdn/package/dist/exceljs.min.js')}));
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:'+PORTA);const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});
await page.addInitScript(t=>{try{sessionStorage.setItem('atlas_user_auth',JSON.stringify({token:t,expira_em:'2099-01-01T00:00:00Z'}))}catch{}},tMat2);
await page.goto('https://atlas.provasideal.com.br/professor-conteudo.html');await page.waitForSelector('#app:not([hidden]) .cap');
await page.selectOption('#sel-ano',String(ANO_P));await page.selectOption('#sel-bimestre','1');await page.waitForFunction(()=>document.querySelector('#resumo').textContent.includes('Sua marcação'));
let txt=await page.textContent('#lista');
ok('Tela: 1ª série · Frente A com os capítulos do Lumen', (await page.textContent('#tit-frente')).includes('1ª série · Frente A') && txt.includes('Conjuntos e conjuntos numéricos') && txt.includes('Complemento de funções'), txt.slice(0,120));
ok('Tela: a marcação salva aparece e os anteriores ficam como dados', (await page.$$('.cap.dado')).length>=1 && (await page.$$('.sub.aqui, .cap.aqui')).length===1);
ok('Tela: ao lado, o colega e o que vale (o mais atrasado)', (await page.textContent('#lado')).includes('Andrey Uchôa') && (await page.textContent('#lado .vale')).includes(FA[7].rotulo.split(' › ').pop()), await page.textContent('#lado'));
ok('Menu do professor tem "Conteúdo da prova" ativo', (await page.textContent('aside a.active')).includes('Conteúdo da prova'));
await page.locator('.sub',{hasText:'Função inversa'}).click();
ok('Tela: clicar num subtópico prepara a marcação e libera Salvar', !(await page.isDisabled('#b-salvar')) && (await page.textContent('#resumo')).includes('Função inversa'));
await page.click('#b-salvar');await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('salva'));
const gravada=db.prepare("SELECT rotulo, ordem FROM conteudo_marcacoes m JOIN usuarios u ON u.id=m.usuario_id WHERE u.email='mat.dois@grupoideal.com.br' AND serie=1 AND frente='A'").get();
ok('Tela: Salvar grava no banco com o rótulo do capítulo e do subtópico', gravada && gravada.rotulo==='Cap. 2 · Complemento de funções › Função inversa', JSON.stringify(gravada));
await page.click('#ch-serie button:nth-child(3)');await page.waitForFunction(()=>document.querySelector('#tit-frente').textContent.includes('3ª série'));
ok('Tela: 3ª série mostra Livro 1 a 6 e Frentes 1 a 4', (await page.textContent('#ch-livro')).includes('Livro 6') && (await page.textContent('#ch-frente')).includes('Frente 4'));
await page.screenshot({path:S+'conteudo-prof.png',fullPage:true});
// Outras disciplinas (22/12/2026): cada uma com o seu livro; sem livro, "Não se aplica"
const abrir=async tk=>{const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.addInitScript(t=>{try{sessionStorage.setItem('atlas_user_auth',JSON.stringify({token:t,expira_em:'2099-01-01T00:00:00Z'}))}catch{}},tk);await p.goto('https://atlas.provasideal.com.br/professor-conteudo.html');await p.waitForSelector('#app:not([hidden]) .cap, #em-breve',{timeout:8000}).catch(()=>{});return p};
{const p=await abrir(tEdi);
await p.selectOption('#sel-ano',String(ANO_P));await p.selectOption('#sel-bimestre','1');await p.click('#ch-serie button:nth-child(1)');
ok('Tela: Literatura vê o próprio livro, sem os capítulos de Português', (await p.textContent('#tit-frente')).includes('1ª série · Frente B') && (await p.textContent('#lista')).includes('Gêneros literários') && !(await p.textContent('#lista')).includes('funções da linguagem'));
await p.locator('.cap button',{hasText:'Gêneros literários'}).click();await p.click('#b-salvar');await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('salva'));
ok('Tela: Literatura grava a marcação', db.prepare("SELECT item FROM conteudo_marcacoes WHERE disciplina='Literatura'").get()?.item==='1B-02');await p.screenshot({path:S+'conteudo-literatura.png'});await p.close();}
{const p=await abrir(tArt);ok('Tela: Artes mostra só 1ª e 3ª séries', (await p.locator('#ch-serie button').allTextContents()).join()==='1ª série,3ª série', (await p.locator('#ch-serie button').allTextContents()).join());
await p.click('#ch-serie button:nth-child(2)');ok('Tela: a 3ª série de Artes usa o livro da 2ª', (await p.textContent('#lista')).includes('O sono da razão'));await p.screenshot({path:S+'conteudo-artes.png'});await p.close();}
{const p=await abrir(tEdf);ok('Tela: disciplina sem livro vê "Não se aplica", sem a lista', await p.isVisible('#em-breve') && (await p.textContent('#em-breve')).includes('Não se aplica') && await p.isHidden('#app'));await p.close();}
// ADM: Excel
await page.evaluate(()=>sessionStorage.clear());await page.addInitScript(t=>{try{sessionStorage.setItem('atlas_adm_token',t)}catch{}},tAdm);
await page.goto('https://atlas.provasideal.com.br/admin-avaliacoes.html');await page.waitForSelector('#b-conteudo');
await page.evaluate(a=>{ano=a;bim=1},ANO_P);
const [down]=await Promise.all([page.waitForEvent('download'),page.click('#b-conteudo')]);
const arq=S+'conteudo.xlsx';await down.saveAs(arq);
// lê o Excel baixado dentro da própria página (o ExcelJS já está carregado nela)
const lido=await page.evaluate(async b64=>{const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const wb=new ExcelJS.Workbook();await wb.xlsx.load(u.buffer);
  const out={nomes:wb.worksheets.map(w=>w.name),cons:[],supmat:String(wb.getWorksheet('Sup Mat')?.getCell('C5').value||'')};wb.getWorksheet('Consolidado').eachRow((row,n)=>{if(n>4)out.cons.push(row.values.slice(1).map(v=>v==null?'':String(v)))});return out},fs.readFileSync(arq).toString('base64'));
ok('Excel: abas Consolidado, Todas as marcações e uma por professor', lido.nomes[0]==='Consolidado' && lido.nomes[1]==='Todas as marcações' && lido.nomes.includes('Andrey Uchôa') && lido.nomes.includes('Prof Mat Dois') && lido.nomes.includes('Sup Mat') && lido.nomes.includes('Edi Franco') && !lido.nomes.includes('Prof Edf'), lido.nomes.join('|'));
const linhaA=lido.cons.find(r=>r[0]==='Matemática'&&r[1]==='1ª série'&&r[2]==='Frente A');
const ordInv=FA.find(x=>x.rotulo.endsWith('Função inversa')).ordem;
ok('Excel: consolidado da 1ª série · Frente A vale o mais atrasado', linhaA && linhaA[4]==='2' && linhaA[7]===(FA[12].ordem<ordInv?'Andrey Uchôa':'Prof Mat Dois'), JSON.stringify(linhaA));
ok('Excel: consolidado traz as outras disciplinas, e Literatura com a marcação', lido.cons.some(r=>r[0]==='Biologia'&&r[2]==='Frente 3') && lido.cons.some(r=>r[0]==='Literatura'&&r[1]==='1ª série'&&r[6].includes('Gêneros literários')) && !lido.cons.some(r=>r[0]==='Artes'&&r[1]==='2ª série'));
ok('Excel: professor sem marcação aparece com "ainda não marcou"', lido.supmat.includes('ainda não marcou'), lido.supmat);
ok('Excel: nome do arquivo', down.suggestedFilename()==='Conteudo_da_prova_1BIM_'+ANO_P+'.xlsx', down.suggestedFilename());
await browser.close(); server.close();
ok('Telas: sem erros de JavaScript nem caixas do navegador', errors.length===0 && dialogs.length===0, errors.join(' ; ')+dialogs.join(';'));
for (const x of results) console.log(x.join(' | '));
const bad=results.filter(x=>x[0]!=='OK  ').length; console.log(bad?`\n${bad} FALHA(S)`:`\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
