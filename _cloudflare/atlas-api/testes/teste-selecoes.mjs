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
const tAdm=(await call('/api/adm/login',{method:'POST',body:{credential:await jwt({})}})).data.token;
async function aprovada(extra={},token=tEdi,tSup=tMarcio){const c=(await call('/api/itens',{method:'POST',token,body:{dados:{...base,...extra}}})).data.item.codigo;
  if(tSup)await call('/api/supervisor/itens/'+c+'/decisao',{method:'POST',token:tSup,body:{decisao:'aprovar',motivo:'',versao:1}});return c}
// Cópia de uma questão, com código novo: desde 28/12/2026 a mesma questão não entra em duas provas.
let nCopia = 0;
function copia(codigo) {
  const cols = t => db.prepare('PRAGMA table_info(' + t + ')').all().map(c => c.name), it = db.prepare('SELECT * FROM itens WHERE codigo = ?').get(codigo), novo = codigo[0] + String(9000001 + nCopia++);
  const ci = cols('itens').filter(c => c !== 'id'), id = Number(db.prepare('INSERT INTO itens (' + ci.join() + ') VALUES (' + ci.map(() => '?').join() + ')').run(...ci.map(c => c === 'codigo' ? novo : it[c])).lastInsertRowid);
  const cv = cols('item_versoes').filter(c => c !== 'id'); for (const v of db.prepare('SELECT * FROM item_versoes WHERE item_id = ?').all(it.id)) db.prepare('INSERT INTO item_versoes (' + cv.join() + ') VALUES (' + cv.map(() => '?').join() + ')').run(...cv.map(c => c === 'item_id' ? id : v[c]));
  return novo;
}
let q1=await aprovada({assunto:'Romantismo',comando:'Sobre Álvares de Azevedo',dificuldade:'Fácil'});
let q2=await aprovada({assunto:'Barroco',subtema:'Poesia',nivel4:'Sátira',nivel5:'Crítica social',comando:'Gregório de Matos',origem:'enem'});
let q3=await aprovada({assunto:'Barroco',comando:'Padre Vieira',bloom:'Analisar',gabarito:'E'});
let q4=await aprovada({assunto:'Modernismo',comando:'Semana de 22'});
const qEf=await aprovada({etapa:'ef2',comando:'Questão do fundamental'});
const qAn=await aprovada({comando:'Ainda em análise'},tEdi,null);
const qQ=await aprovada({assunto:'Estequiometria',comando:'Mols'},tProfQ,tSupQ);
env.ATLAS_AVISOS_ATIVOS='1';
let r=await call('/api/saude');
ok('Schema 46', r.data.schema === '46', r.data.schema);
r=await call('/api/supervisor/selecoes',{token:tEdi});
ok('Professor não usa seleções', r.status===403);
r=await call('/api/supervisor/selecoes',{method:'POST',token:tMarcio,body:{serie:4,tipo:'REG'}});
ok('Série inválida recusada', r.status===400);
r=await call('/api/supervisor/selecoes',{method:'POST',token:tMarcio,body:{serie:1,tipo:'XYZ'}});
ok('Tipo inválido recusado', r.status===400);
r=await call('/api/supervisor/selecoes',{method:'POST',token:tMarcio,body:{serie:1,tipo:'REG',titulo:'Simulado 1'}});
const s1=r.data.selecao.id; ok('Cria seleção 1ª REG', r.status===200 && s1>0);
r=await call('/api/supervisor/banco?selecao='+s1,{token:tMarcio});
const cods=r.data.itens.map(i=>i.codigo);
ok('Banco: só aprovadas, do Ensino Médio, da disciplina', [q1,q2,q3,q4].every(c=>cods.includes(c)) && !cods.includes(qEf) && !cods.includes(qAn) && !cods.includes(qQ), cods.join(','));
ok('Banco lista assuntos para o filtro', r.data.assuntos.includes('Barroco'));
ok('Banco lista os subtemas existentes',r.data.subtemas.includes('Poesia'));
r=await call('/api/supervisor/banco?selecao='+s1+'&assunto=Barroco&subtema=Poesia&nivel4=Sátira&nivel5=Crítica%20social',{token:tMarcio});
ok('Filtro completo de classificação encontra a questão',r.data.itens.length===1&&r.data.itens[0].codigo===q2);
ok('Opções dos detalhamentos acompanham os pais',r.data.niveis4.includes('Sátira')&&r.data.niveis5.includes('Crítica social'));

r=await call('/api/supervisor/banco?selecao='+s1+'&assunto=Barroco&bloom=Analisar',{token:tMarcio});
ok('Filtros por assunto e Bloom', r.data.itens.length===1 && r.data.itens[0].codigo===q3);
r=await call('/api/supervisor/banco?selecao='+s1+'&q=vieira',{token:tMarcio});
ok('Busca por texto', r.data.itens.length===1 && r.data.itens[0].codigo===q3);
r=await call('/api/supervisor/banco?selecao='+s1+'&q='+q2.toLowerCase(),{token:tMarcio});
ok('Busca por código', r.data.itens.length===1 && r.data.itens[0].codigo===q2);
r=await call('/api/supervisor/banco?selecao='+s1,{token:tSupQ});
ok('Supervisor de outra disciplina não vê a seleção', r.status===404);
r=await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q1,qAn]}});
ok('Não aceita questão em análise', r.status===409 && r.data.error.includes(qAn));
r=await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q1,qQ]}});
ok('Não aceita questão de outra disciplina', r.status===409);
r=await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q1,q1]}});
ok('Não aceita repetida', r.status===400);
r=await call('/api/supervisor/selecoes/'+s1+'/enviar',{method:'POST',token:tMarcio,body:{}});
ok('Não envia seleção vazia', r.status===400);
r=await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q3,q1,q2]}});
ok('Salva questões na ordem', r.status===200 && r.data.selecao.total===3);
r=await call('/api/supervisor/selecoes/'+s1,{token:tMarcio});
ok('Ordem preservada', r.data.selecao.itens.map(i=>i.codigo).join()===[q3,q1,q2].join());
let n0=mails.length; r=await call('/api/supervisor/selecoes/'+s1+'/enviar',{method:'POST',token:tMarcio,body:{}}); await espera();
ok('Envia ao ADM; ADM avisado nas Pendências, sem e-mail', r.status===200 && mails.length===n0 && !!db.prepare("SELECT 1 FROM adm_avisos WHERE tipo='selecao' AND titulo LIKE '%1ª série VEST%' AND link LIKE 'admin-selecoes.html?id=%'").get(), JSON.stringify(mails.at(-1)?.assunto));
r=await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q1]}});
ok('Seleção enviada não é editada pelo Supervisor', r.status===409);
r=await call('/api/supervisor/selecoes/'+s1,{method:'DELETE',token:tMarcio});
ok('Seleção enviada não é excluída', r.status===409);
r=await call('/api/adm/selecoes',{token:tMarcio});
ok('Seleções da ADM exigem sessão de ADM', r.status===401);
r=await call('/api/adm/selecoes',{token:tAdm});
ok('ADM vê a seleção recebida', r.data.selecoes.length===1 && r.data.selecoes[0].id===s1 && r.data.selecoes[0].total===3);
r=await call('/api/adm/selecoes/'+s1,{token:tAdm});
ok('ADM abre com questões completas e gabarito', r.data.selecao.itens.length===3 && r.data.selecao.itens[0].dados.gabarito==='E' && r.data.selecao.itens[0].dados.comando.includes('Vieira'));
r=await call('/api/adm/selecoes/'+s1+'/devolver',{method:'POST',token:tAdm,body:{motivo:''}});
ok('Devolver exige motivo', r.status===400);
n0=mails.length; r=await call('/api/adm/selecoes/'+s1+'/devolver',{method:'POST',token:tAdm,body:{motivo:'Troque a questão 2'}}); await espera();
ok('ADM devolve; Supervisor avisado', r.status===200 && mails.length===n0+1 && mails.at(-1).email==='marcio.alex@grupoideal.com.br' && /Troque/.test(mails.at(-1).texto));
r=await call('/api/supervisor/selecoes/'+s1,{token:tMarcio});
ok('Supervisor vê devolvida com motivo e pode editar', r.data.selecao.situacao==='rascunho' && r.data.selecao.motivo_devolucao==='Troque a questão 2');
await call('/api/supervisor/selecoes/'+s1,{method:'PUT',token:tMarcio,body:{itens:[q3,q4,q2]}});
await call('/api/supervisor/selecoes/'+s1+'/enviar',{method:'POST',token:tMarcio,body:{}});
r=await call('/api/adm/selecoes/'+s1+'/aplicar',{method:'POST',token:tAdm,body:{}});
ok('ADM marca como aplicada (ano atual)', r.status===200 && r.data.selecao.ano===ANO, JSON.stringify(r.data));
r=await call('/api/adm/selecoes/'+s1+'/devolver',{method:'POST',token:tAdm,body:{motivo:'tarde demais'}});
ok('Aplicada não volta', r.status===409);
// regra de uso
const nova=async(serie,tipo)=>(await call('/api/supervisor/selecoes',{method:'POST',token:tMarcio,body:{serie,tipo}})).data.selecao.id;
const banco=async id=>(await call('/api/supervisor/banco?selecao='+id,{token:tMarcio})).data.itens;
const s1r=await nova(1,'REG'), s1m=await nova(1,'MED'), s2r=await nova(2,'REG');
let b=await banco(s1r);
ok('Mesma série/tipo no mesmo ano: aplicadas somem', !b.some(i=>[q3,q4,q2].includes(i.codigo)) && b.some(i=>i.codigo===q1));
for (const [nome,id] of [['outra turma (MED)',s1m],['outra série',s2r]]) { b=await banco(id); ok('Regra única: aplicada não aparece para '+nome, !b.some(i=>[q3,q4,q2].includes(i.codigo)) && b.some(i=>i.codigo===q1)); }
r=await call('/api/supervisor/selecoes/'+s1m,{method:'PUT',token:tMarcio,body:{itens:[q3]}});
ok('Servidor recusa questão já usada', r.status===409);
db.prepare('UPDATE selecoes SET ano=? WHERE id=?').run(ANO-3,s1);
b=await banco(s1r); ok('Regra única: nem anos depois volta', !b.some(i=>[q3,q4,q2].includes(i.codigo)));
db.prepare('UPDATE selecoes SET ano=? WHERE id=?').run(ANO,s1);
db.prepare("UPDATE selecoes SET situacao='rascunho' WHERE id=?").run(s1);   // solta as questões para os testes seguintes
// conflito na aplicação e item que fica indisponível no rascunho
const sa=await nova(2,'MED'), sb=await nova(2,'MED');
await call('/api/supervisor/selecoes/'+sa,{method:'PUT',token:tMarcio,body:{itens:[q1]}});
await call('/api/supervisor/selecoes/'+sb,{method:'PUT',token:tMarcio,body:{itens:[q1,q4]}});
await call('/api/supervisor/selecoes/'+sa+'/enviar',{method:'POST',token:tMarcio,body:{}});
r=await call('/api/supervisor/selecoes/'+sb+'/enviar',{method:'POST',token:tMarcio,body:{}});
ok('Questão que já está em outra seleção enviada da turma: não deixa enviar de novo', r.status===409 && r.data.error.includes(q1), r.data.error);
db.prepare("UPDATE selecoes SET situacao='enviada' WHERE id=?").run(sb);   // duas enviadas antes da regra de 27/12/2026: o ADM ainda é avisado ao aplicar
r=await call('/api/supervisor/banco?selecao='+s1m,{token:tMarcio});
ok('A que está em outra seleção enviada não é oferecida', !r.data.itens.some(i=>i.codigo===q1));
await call('/api/adm/selecoes/'+sa+'/aplicar',{method:'POST',token:tAdm,body:{}});
r=await call('/api/adm/selecoes/'+sb+'/aplicar',{method:'POST',token:tAdm,body:{}});
ok('Aplicar recusa questão já aplicada para a turma', r.status===409 && r.data.error.includes(q1));
const sc=await nova(2,'MED');
db.prepare("INSERT INTO selecao_itens (selecao_id,item_id,ordem,versao) SELECT ?, id, 1, 1 FROM itens WHERE codigo=?").run(sc,q1);
r=await call('/api/supervisor/selecoes/'+sc,{token:tMarcio});
ok('Rascunho marca questão que ficou indisponível', r.data.selecao.itens[0].bloqueado===1);
r=await call('/api/supervisor/selecoes/'+sc+'/enviar',{method:'POST',token:tMarcio,body:{}});
ok('Não envia com questão indisponível', r.status===409);
r=await call('/api/supervisor/selecoes/'+sc,{method:'DELETE',token:tMarcio});
ok('Exclui rascunho', r.status===200 && !db.prepare('SELECT id FROM selecoes WHERE id=?').get(sc));
// versão congelada
const sv=await nova(3,'MED');
await call('/api/supervisor/selecoes/'+sv,{method:'PUT',token:tMarcio,body:{itens:[q2]}});
await call('/api/supervisor/selecoes/'+sv+'/enviar',{method:'POST',token:tMarcio,body:{}});
await call('/api/adm/itens/'+q2,{method:'PUT',token:tAdm,body:{dados:{...base,assunto:'Barroco',comando:'Gregório corrigido',origem:'enem'},versao:1}});
r=await call('/api/adm/selecoes/'+sv,{token:tAdm});
ok('ADM vê a versão enviada e o aviso de versão mais nova', r.data.selecao.itens[0].dados.comando==='Gregório de Matos' && r.data.selecao.itens[0].versao_atual===2);

// ===== telas =====
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8791);
const K=S+'katexpkg/package/dist/';
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1280,height:900}});
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route=>{const f=new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2=>{const p=new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/','');r2.fulfill({status:200,headers:{'content-type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'font/'+p.split('.').pop(),'access-control-allow-origin':'*'},body:fs.readFileSync(K+p)})});
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8791');const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});
const paste=(sel,text)=>page.evaluate(([sel,text])=>{const el=document.querySelector(sel);el.focus();const dt=new DataTransfer();dt.setData('text/plain',text);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))},[sel,text]);
async function login(card,user){db.exec('DELETE FROM login_rate_limits');await page.goto('https://atlas.provasideal.com.br/atlas/');await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('atlas_user_auth')});await page.goto('https://atlas.provasideal.com.br/atlas/');await page.click(`[data-role="${card}"]`);await page.fill('#email',user);await page.click('#loginButton');await page.waitForSelector('#code-step:not([hidden])');await page.fill('#code',lastCode());await page.click('#verifyButton');}

q1=copia(q1);q2=copia(q2);q3=copia(q3);q4=copia(q4);   // questões ainda não usadas para a tela
await login('Supervisor','marcio.alex');await page.waitForURL(/supervisor\.html/);
await page.click('aside a[href="supervisor-selecoes.html"]');await page.waitForURL(/supervisor-selecoes\.html/);
await page.waitForFunction(()=>document.querySelectorAll('#lista tbody tr').length>0);
ok('Tela Sup: lista de seleções', (await page.textContent('#lista')).includes('Aplicada em '+ANO));
// a seleção nasce de uma prova do bimestre (Avaliações): 1ª MED, simulado particular, 2 questões de Literatura
r=await call('/api/adm/provas',{method:'POST',token:tAdm,body:{ano:ANO,bimestre:4,serie:1,tipo:'MED',modalidade:'PART',aplicacao:ANO+'-12-20',disciplinas:[{disciplina:'Literatura',quantidade:2}]}});
const provaTela=r.data.prova.id;ok('ADM cria a prova para a tela', r.status===200&&provaTela>0, JSON.stringify(r.data));
await page.click('#nova');await page.waitForSelector('input[name=prova]');await page.check('input[name=prova][value="'+provaTela+'"]');await page.click('#nova-form button[type=submit]');
const pronta=()=>page.waitForFunction(()=>!!document.querySelector('#q-corpo .question'));
await page.waitForSelector('#sel-view:not([hidden])');await page.waitForFunction(()=>Number(document.querySelector('#nav-total').textContent)>1);await pronta();
ok('Tela Sup: seleção nova abre com a questão no centro', (await page.textContent('#sel-titulo')).includes('1ª série · MED') && await page.evaluate(()=>document.body.classList.contains('modo-editor')) && await page.isHidden('.shell>aside'));
const lay=await page.evaluate(()=>{const g=getComputedStyle(document.querySelector('#editor-bloco')).gridTemplateColumns.split(' ').map(x=>Math.round(parseFloat(x)));const nav=document.querySelector('.navq'),h=document.querySelector('header');
  return {cols:[g[0],g[g.length-1]],navSticky:getComputedStyle(nav).position==='sticky',headerSticky:getComputedStyle(h).position==='sticky',navTop:Math.round(parseFloat(getComputedStyle(nav).top)),hHeight:Math.round(h.getBoundingClientRect().height),voltarNaBarra:!!nav.querySelector('#voltar'),tituloNaBarra:!!nav.querySelector('#sel-titulo'),notice:document.querySelector('#notice').textContent,noticeVisivel:document.querySelector('#notice').offsetHeight>0,origem:!!document.querySelector('#f-origem'),dica:document.querySelector('#enviar').title}});
ok('Tela Sup: laterais de 230 px, barra travada logo abaixo do cabeçalho travado, Voltar e título na barra', lay.cols[0]===230 && lay.cols[1]===230 && lay.navSticky && lay.headerSticky && lay.navTop===lay.hHeight && lay.voltarNaBarra && lay.tituloNaBarra, JSON.stringify(lay));
ok('Tela Sup: sem o aviso sobre questão usada (virou dica em Finalizar prova) e sem o filtro de origem', lay.notice==='' && !lay.noticeVisivel && !lay.origem && /ficam reservadas/.test(lay.dica), JSON.stringify(lay));
const largAntes=await page.evaluate(()=>document.querySelector('#q-corpo').getBoundingClientRect().width);await page.click('#laterais');
const semLat=await page.evaluate(()=>({asides:[...document.querySelectorAll('#editor-bloco>aside')].every(a=>a.offsetHeight===0),larg:document.querySelector('#q-corpo').getBoundingClientRect().width,rotulo:document.querySelector('#laterais').textContent}));
ok('Recolher laterais esconde as duas colunas e alarga a questão', semLat.asides && semLat.larg>largAntes+300 && semLat.rotulo==='Mostrar laterais', JSON.stringify(semLat));
await page.click('#laterais');ok('Mostrar laterais devolve as colunas', await page.evaluate(()=>document.querySelectorAll('#editor-bloco>aside').length===2 && [...document.querySelectorAll('#editor-bloco>aside')].every(a=>a.offsetHeight>0)));
ok('Dados da questão: acerto com a medida dos alunos (07/12/2026)',await page.evaluate(()=>{
  const b=document.createElement('div');b.innerHTML=dadosHTML({codigo:'T',assunto:'Funções',dificuldade:'Média'},{dificuldade:'Difícil',acerto:0.31,alunos:145,discriminacao:0.42,origem:'2º bim'});
  const dd=t=>[...b.querySelectorAll('dt')].find(n=>n.textContent===t)?.nextElementSibling.textContent;
  return dd('Acertos (%)')==='31% (145 alunos)'&&/Difícil/.test(dd('Dificuldade'))&&dd('Discriminação')==='boa';
}));
ok('Dados da questão: sem medida diz que não foi medido e sem código ou autor repetidos',await page.evaluate(()=>{
  const box=document.createElement('div');box.innerHTML=dadosHTML({codigo:'TESTE',autor:'AUTOR',assunto:'Funções'},null);
  const titulos=[...box.querySelectorAll('dt')].map(n=>n.textContent);
  const acerto=[...box.querySelectorAll('dt')].find(n=>n.textContent==='Acertos (%)');
  return !titulos.includes('Código')&&!titulos.includes('Autor (código)')&&acerto?.nextElementSibling.textContent==='ainda não medido'&&!box.textContent.includes('vai aparecer aqui');
}));
ok('Tela Sup: o banco só oferece questão nunca aplicada (regra única)', await page.evaluate(t=>{for(let k=0;k<nav.length;k++){ir(k);if(!document.querySelector('#q-dados').textContent.includes(t))return false}return nav.length>0},'Nunca aplicada'));
await page.evaluate(()=>ir(0));await pronta();await page.click('#q-corpo');await page.keyboard.press('ArrowRight');
ok('Tela Sup: seta do teclado avança a questão', await page.inputValue('#nav-num')==='1');
await page.click('#nav-ant');ok('Tela Sup: botão ← volta', await page.inputValue('#nav-num')==='0' && await page.isDisabled('#nav-primeira'));
async function irPara(c){await page.fill('#f-q',c);await page.waitForFunction(c=>document.querySelector('#nav-total').textContent==='1'&&document.querySelector('#q-corpo .cod')?.textContent===c&&!!document.querySelector('#q-corpo .question'),c)}
await irPara(q4);await page.click('#add');await page.waitForFunction(()=>document.querySelector('#savestate').textContent==='Salvo');
ok('Tela Sup: adicionada aparece como já na prova', (await page.textContent('#q-status')).includes('já está na prova') && (await page.textContent('#add'))==='Remover da prova');
await irPara(q3);await page.click('#q-corpo');await page.keyboard.press('a');await page.waitForFunction(()=>document.querySelector('#qtd').textContent==='2'&&document.querySelector('#savestate').textContent==='Salvo');
ok('Tela Sup: tecla A adiciona', true);
ok('Tela Sup: sem medida, o resumo mostra "Ainda não medida" no lugar do termômetro; gabarito e assuntos', !(await page.$('#termo-txt')) && (await page.textContent('#r-dif')).includes('Ainda não medida') && (await page.$$('#gab-bars > div')).length===5 && (await page.textContent('#r-assuntos')).length>3);
ok('Tela Sup: resposta e resolução abaixo da questão', (await page.textContent('#q-corpo .resolucao')).includes('Gabarito:'));
await page.click('#ver-escolhidas');await page.waitForSelector('#escolhidas-dialog[open]');
await page.locator('#escolhidas .qcard',{hasText:q3}).getByText('↑').click();
await page.waitForFunction(()=>document.querySelector('#savestate').textContent==='Salvo');
const idTela=Number(new URL(page.url()).searchParams.get('id'));
const ordem=db.prepare('SELECT i.codigo c FROM selecao_itens si JOIN itens i ON i.id=si.item_id WHERE selecao_id=? ORDER BY ordem').all(idTela).map(x=>x.c);
ok('Tela Sup: adicionar e reordenar salvam sozinhos', ordem.join()===[q3,q4].join(), ordem.join());
await page.locator('#escolhidas .qcard',{hasText:q3}).getByText('Ver questão').click();await page.waitForSelector('#preview[open]');
ok('Tela Sup: ver questão completa', (await page.textContent('#preview-corpo')).includes('Padre Vieira'));
await page.click('#preview .modal-actions button');await page.click('#escolhidas-dialog .modal-actions button');
await page.fill('#f-q','');await page.waitForFunction(()=>Number(document.querySelector('#nav-total').textContent)>1);await pronta();
await page.setViewportSize({width:1920,height:1000});
const centro=await page.evaluate(()=>{const r=document.querySelector('#q-corpo').getBoundingClientRect();return Math.abs((r.left+r.right)/2-document.documentElement.clientWidth/2)});
ok('Tela Sup: questão exatamente no centro da tela', centro<=1, String(centro));
await page.screenshot({path:S+'supsel.png'});await page.setViewportSize({width:1280,height:900});
ok('Tela Sup: trava mostra a quantidade certa e libera Finalizar', (await page.textContent('#meta-prova')).includes('Quantidade certa') && !(await page.isDisabled('#enviar')), await page.textContent('#meta-prova'));
await page.click('#enviar');await page.click('#confirmar-envio');await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('finalizada'));await page.waitForSelector('#editor-bloco',{state:'hidden'}).catch(()=>{});
ok('Tela Sup: envio com confirmação na página', db.prepare('SELECT situacao s FROM selecoes WHERE id=?').get(idTela).s==='enviada' && !(await page.isVisible('#editor-bloco')));
// ADM
await page.evaluate(()=>sessionStorage.clear());
await page.addInitScript(t=>{try{sessionStorage.setItem('atlas_adm_token',t)}catch{}},tAdm);
// A lista "Seleções recebidas" foi aposentada (28/11/2026): sem ?id= a página leva a Avaliações; a seleção abre pelo link "Ver seleção".
await page.goto('https://atlas.provasideal.com.br/atlas/admin-selecoes.html');await page.waitForURL(/admin-avaliacoes\.html/);
ok('Tela ADM: a lista antiga de seleções leva a Avaliações', page.url().includes('admin-avaliacoes.html'), page.url());
await page.goto('https://atlas.provasideal.com.br/atlas/admin-selecoes.html?id='+idTela);await page.waitForSelector('#details:not([hidden])');
ok('Tela ADM: a seleção abre direto pelo número, com volta para Avaliações', (await page.textContent('#voltar')).includes('Avaliações'));
const corpo=await page.textContent('#det-corpo');
ok('Tela ADM: questões numeradas na ordem e gabarito', corpo.indexOf('Padre Vieira')<corpo.indexOf('Semana de 22') && corpo.includes('Questão 1') && (await page.textContent('.gab-table')).includes('E'));
ok('Tela ADM: seleção de prova aponta para Avaliações em vez de "Marcar como aplicada"', await page.isHidden('#aplicar') && (await page.textContent('#det-info')).includes('Avaliações'), await page.textContent('#det-info'));
ok('Prova fechou sem Diagramador cadastrado: Word gerado, aviso ao ADM', db.prepare('SELECT situacao s, arquivo, aviso FROM provas WHERE id=?').get(provaTela).s==='fechada' && !!db.prepare('SELECT arquivo FROM provas WHERE id=?').get(provaTela).arquivo && /Diagramador/.test(db.prepare('SELECT aviso FROM provas WHERE id=?').get(provaTela).aviso), JSON.stringify(db.prepare('SELECT situacao, arquivo, aviso FROM provas WHERE id=?').get(provaTela)));
r=await call('/api/adm/provas/'+provaTela+'/aplicar',{method:'POST',token:tAdm,body:{}});
ok('Prova fechada ainda não aplica (não foi ao Diagramador)', r.status===409, r.data?.error);
db.prepare("UPDATE provas SET situacao='enviada' WHERE id=?").run(provaTela);
r=await call('/api/adm/provas/'+provaTela+'/aplicar',{method:'POST',token:tAdm,body:{}});
ok('ADM marca a prova como aplicada: a seleção fica aplicada', r.status===200 && db.prepare('SELECT situacao s, ano FROM selecoes WHERE id=?').get(idTela).s==='aplicada', JSON.stringify(r.data));
await page.screenshot({path:S+'admsel.png'});
ok('Tela: sem erros de JavaScript nem caixas do navegador', errors.length===0 && dialogs.length===0, errors.join(' ; ')+dialogs.join(';'));
// professor não abre a página de seleções
await login('Professor','edi.franco');await page.waitForURL(/professor(-conferir)?\.html/);
await page.goto('https://atlas.provasideal.com.br/atlas/supervisor-selecoes.html');await page.waitForURL(/professor(-conferir)?\.html/);
ok('Professor é levado para a própria área', /\/professor(-conferir)?\.html$/.test(page.url()));

await browser.close(); server.close();
for (const x of results) console.log(x.join(' | '));
const bad=results.filter(x=>x[0]!=='OK  ').length; console.log(bad?`\n${bad} FALHA(S)`:`\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
