// Teste completo do login do administrador e das rotas de professores.
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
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
const lastCode=()=>mails.at(-1)?.codigo;
let r = await call('/api/saude');
ok('Schema 47 no schema.sql completo', r.data.schema === "47", r.data.schema);
// Migração 0039 (22/12/2026): tira as tabelas do Ideal Olímpico. Aplicada sobre o banco v38 com dados e chaves estrangeiras ligadas.
{ const SQL = fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8'), m = new DatabaseSync(':memory:');
  m.exec(SQL.split('-- ---------- v39 ----------')[0]);
  m.exec('PRAGMA foreign_keys = ON');   // como no D1
  const DO_OLIMPICO = ['alunos', 'desempenho_documentos', 'desempenho_gabaritos', 'olimp_grupos', 'olimp_olimpiadas', 'olimp_competicoes', 'olimp_elegiveis', 'portal_codigos', 'portal_sessoes_aluno', 'portal_lembretes', 'portal_solicitacoes', 'portal_config', 'portal_pedidos'];
  const tabelas = () => m.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map(x => x.name);
  const antes = tabelas();
  ok('Migração 0039: o banco v38 tinha as 13 tabelas do Olímpico', m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '38' && DO_OLIMPICO.every(t => antes.includes(t)));
  m.exec("INSERT INTO olimp_olimpiadas (id, grupo_id, sigla, nome) VALUES ('OBF-T', 'OBF', 'OBF', 'Olimpíada de teste')");
  m.exec("INSERT INTO olimp_competicoes (id, olimpiada_id, nome, ano) VALUES ('OBF-2027-F1', 'OBF-T', 'Fase 1', 2027)");
  m.exec("INSERT INTO olimp_elegiveis (competicao_id, ra) VALUES ('OBF-2027-F1', '90001')");
  m.exec("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('90001', 'Aluno Fictício', 'BC', '7º ANO', '7EFA', 'EF2', '10/05/2014', '', 2027)");
  m.exec("INSERT INTO desempenho_documentos (ano, bimestre, prova, ra, paginas, enviado_em, enviado_por) VALUES (2026, 1, 'PART', '90001', 2, '2026-05-01T12:00:00Z', 'adm')");
  m.exec("INSERT INTO portal_config (chave, valor) VALUES ('whatsapp', '91000000000')");
  m.exec("INSERT INTO redacao_turmas (ano, unidade, segmento, serie, codigo) VALUES (2026, 'BC', 'EM', '1ª Série', 'TESTE39')");
  m.exec("INSERT INTO eventos (acao, detalhe) VALUES ('portal_ver_como_iniciado', '{}')");
  for (const [h, portal] of [['s-atlas', 'atlas'], ['s-olimp', 'olimpiadas']]) {
    m.prepare("INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, 'adm', 'adm@example.com', NULL, '2099-01-01T00:00:00Z', ?)").run(h, portal);
    m.prepare("INSERT INTO adm_lembretes (token_hash, portal, email, expira_em) VALUES (?, ?, 'adm@example.com', '2099-01-01T00:00:00Z')").run('l' + h, portal);
  }
  const turmasAntes = m.prepare('SELECT COUNT(*) n FROM redacao_turmas').get().n;
  let erroMig = '';
  try { m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0039_tira_olimpico.sql', 'utf8')); } catch (e) { erroMig = e.message; }
  const depois = tabelas();
  ok('Migração 0039: roda sem erro sobre o banco v38 com dados e sobe o schema para 39', !erroMig && m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '39', erroMig);
  ok('Migração 0039: saem só as 13 tabelas do Olímpico (e os índices delas)', DO_OLIMPICO.every(t => !depois.includes(t)) && antes.filter(t => !DO_OLIMPICO.includes(t)).join() === depois.join() &&
    m.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE tbl_name IN (" + DO_OLIMPICO.map(() => '?').join(',') + ")").get(...DO_OLIMPICO).n === 0, antes.filter(t => !depois.includes(t)).join());
  ok('Migração 0039: Redação, registros e a sessão do ATLAS ficam; sessão e lembrete das Olimpíadas saem', turmasAntes >= 1 && m.prepare('SELECT COUNT(*) n FROM redacao_turmas').get().n === turmasAntes && m.prepare('SELECT COUNT(*) n FROM eventos').get().n === 1 &&
    m.prepare('SELECT portal FROM sessoes').all().map(x => x.portal).join() === 'atlas' && m.prepare('SELECT portal FROM adm_lembretes').all().map(x => x.portal).join() === 'atlas');
  const estrutura = b => JSON.stringify(b.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all());
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0040_horarios.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0041_coordenador_turmas.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0042_horarios_materia.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0044_disponibilidades.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0045_horario_matrizes.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0046_tipos_de_prova.sql', 'utf8'));
  m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0049_fluxo_de_preparo.sql', 'utf8'));
  ok('Migração 0039: a estrutura final é a mesma do schema.sql completo', estrutura(m) === estrutura(db));
  let de_novo = ''; try { m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0039_tira_olimpico.sql', 'utf8')); } catch (e) { de_novo = e.message; }
  ok('Migração 0039: pode rodar de novo sem erro (DROP TABLE IF EXISTS)', !de_novo, de_novo);
  m.close();
}
// admin: só @grupoideal.com.br
r = await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } }); const token=r.data.token;
// 22/12/2026: o Ideal Olímpico tem servidor próprio. A origem idealolimpico.com.br deixou de ser aceita aqui,
// as rotas dele não existem mais e sessão de outro portal (ou sem portal) não vale.
{ let x;
  for (const origin of ['https://idealolimpico.com.br', 'https://www.idealolimpico.com.br']) {
    x = await call('/api/adm/login', { origin, method: 'POST', body: { credential: await jwt({}) } });
    ok('Olímpico: login do ADM por ' + origin + ' é recusado', x.status === 403 && !x.data?.token, x.status);
    x = await call('/api/adm/sessao', { origin, token });
    ok('Olímpico: token do ATLAS não vale por ' + origin, x.status === 403, x.status);
    ok('Olímpico: sem liberação de CORS para ' + origin, !x.headers.get('Access-Control-Allow-Origin'));
    ok('Olímpico: código de login por ' + origin + ' é recusado', (await call('/api/login/codigo', { origin, method: 'POST', body: { email: 'ana@grupoideal.com.br' } })).status === 403);
  }
  db.prepare("INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, 'adm', ?, NULL, '2099-01-01T00:00:00Z', 'olimpiadas')").run(createHash('sha256').update('sessao-olimpica-antiga').digest('hex'), env.ADMIN_EMAIL.toLowerCase());
  ok('Olímpico: sessão antiga do portal das Olimpíadas não vale no ATLAS', (await call('/api/adm/sessao', { token: 'sessao-olimpica-antiga' })).status === 401);
  ok('Olímpico: sessão antiga também não vale pela origem dele', (await call('/api/adm/sessao', { token: 'sessao-olimpica-antiga', origin: 'https://idealolimpico.com.br' })).status === 403);
  db.prepare("DELETE FROM sessoes WHERE portal = 'olimpiadas'").run();
  for (const rota of ['/api/adm/alunos', '/api/adm/desempenho', '/api/adm/desempenho/alunos', '/api/adm/olimpiadas', '/api/adm/olimpiadas/catalogo']) {
    x = await call(rota, { token });
    ok('Olímpico: ' + rota + ' não existe mais no ATLAS', x.status === 404, x.status);
  }
  x = await call('/api/adm/olimpiadas/ver-como', { token, method: 'POST', body: { ra: '12345' } });
  ok('Olímpico: ver como aluno não existe mais no ATLAS', x.status === 404, x.status);
  for (const [rota, method] of [['/api/portal/catalogo', 'GET'], ['/api/portal/rpc', 'POST'], ['/api/portal/catalogo/validar', 'POST'], ['/api/portal/catalogo/literatura', 'POST']]) {
    const res = await worker.fetch(new Request('https://atlas-api.test' + rota, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'x'.repeat(40) }, ...(method === 'POST' ? { body: '{}' } : {}) }), env);
    ok('Olímpico: ' + method + ' ' + rota + ' (servidor a servidor) não existe mais', res.status === 404 || res.status === 403, res.status);
  }
  x = await call('/api/adm/login', { method: 'POST', origin: 'https://exemplo.com', body: { credential: await jwt({}) } });
  ok('Portal: login de origem desconhecida é recusado', x.status === 403, x.status);
  db.prepare("UPDATE sessoes SET portal = NULL WHERE tipo='adm'").run();
  ok('Portal: sessão antiga (sem portal) pede novo login', (await call('/api/adm/sessao', { token })).status === 401);
  db.prepare("UPDATE sessoes SET portal = 'atlas' WHERE tipo='adm' AND portal IS NULL").run();
}
// páginas internas do ADM: Sair passa pelo atlas-sair-adm.js (endereço próprio, só confirma depois do servidor)
for (const f of fs.readdirSync(REPO + 'atlas').filter(f => /^admin.*\.html$/.test(f))) { const h = fs.readFileSync(REPO + 'atlas/' + f, 'utf8'); if (h.includes("$('#logout')")) ok('Sair de ' + f + ' usa atlas-sair-adm.js', h.includes('atlas-sair-adm.js') && h.includes('await window.atlasSairAdm()') && !h.includes("api('/api/adm/sair'")); }
// 13/12/2026: "Manter conectado por 30 dias" (só ADM, só no endereço próprio do portal, cookie HttpOnly)
{ const A = 'https://atlas.provasideal.com.br';
  const proprio = async (path, { body, cookie, origin = A } = {}) => {
    const h = { Origin: origin, 'Content-Type': 'application/json' }; if (cookie) h.Cookie = cookie;
    const res = await worker.fetch(new Request(A + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) }), env);
    return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('Set-Cookie') || '' };
  };
  let x = await proprio('/api/adm/login', { body: { credential: await jwt({}), lembrar: true } });
  const ck = x.cookie;
  ok('30 dias: login com "manter conectado" no endereço do ATLAS grava cookie HttpOnly, Secure, SameSite=Strict, 30 dias, só em /api/adm/', x.status === 200 && /^atlas_adm_lembrar=[\w-]{40,};/.test(ck) && /HttpOnly/.test(ck) && /Secure/.test(ck) && /SameSite=Strict/.test(ck) && /Max-Age=2592000/.test(ck) && /Path=\/api\/adm\//.test(ck) && !/Domain/i.test(ck), ck);
  ok('30 dias: o lembrete fica só como hash no banco', db.prepare('SELECT COUNT(*) n FROM adm_lembretes').get().n === 1 && !db.prepare('SELECT token_hash FROM adm_lembretes').get().token_hash.includes(ck.split(';')[0].split('=')[1]));
  const valor = ck.split(';')[0];
  x = await proprio('/api/adm/retomar', { cookie: valor });
  ok('30 dias: com o cookie, retomar dá uma sessão nova de 8 h do ATLAS', x.status === 200 && !!x.data.token && (await call('/api/adm/sessao', { token: x.data.token, origin: A })).status === 200, x.status);
  ok('30 dias: a sessão retomada não vale pela origem do Olímpico', (await call('/api/adm/sessao', { token: x.data.token, origin: 'https://idealolimpico.com.br' })).status === 403);
  ok('30 dias: retomar de outra origem é recusado', (await proprio('/api/adm/retomar', { cookie: valor, origin: 'https://idealolimpico.com.br' })).status === 403);
  ok('30 dias: retomar sem cookie pede login', (await proprio('/api/adm/retomar')).status === 401);
  x = await call('/api/adm/login', { method: 'POST', origin: A, body: { credential: await jwt({}), lembrar: true } });
  ok('30 dias: pelo servidor antigo (outro endereço) não grava cookie', x.status === 200 && !x.headers.get('Set-Cookie') && db.prepare('SELECT COUNT(*) n FROM adm_lembretes').get().n === 1);
  x = await proprio('/api/adm/login', { body: { credential: await jwt({}) } });
  ok('30 dias: sem marcar a opção, nenhum cookie', x.status === 200 && !x.cookie);
  db.prepare("UPDATE adm_lembretes SET expira_em = '2000-01-01T00:00:00Z'").run();
  ok('30 dias: lembrete vencido pede login', (await proprio('/api/adm/retomar', { cookie: valor })).status === 401);
  db.prepare("UPDATE adm_lembretes SET expira_em = '2099-01-01T00:00:00Z'").run();
  const t2 = (await proprio('/api/adm/retomar', { cookie: valor })).data.token;
  const res = await worker.fetch(new Request(A + '/api/adm/sair', { method: 'POST', headers: { Origin: A, Cookie: valor, Authorization: 'Bearer ' + t2, 'Content-Type': 'application/json' }, body: '{}' }), env);
  ok('30 dias: sair apaga o lembrete e o cookie', res.status === 200 && /Max-Age=0/.test(res.headers.get('Set-Cookie') || '') && db.prepare('SELECT COUNT(*) n FROM adm_lembretes').get().n === 0);
  ok('30 dias: depois de sair, o cookie antigo não retoma', (await proprio('/api/adm/retomar', { cookie: valor })).status === 401);
  // revisão do ChatGPT (13/12/2026): sair sem Bearer / com Bearer vencido também revoga; retomada limitada ao fim do lembrete
  const novoLembrete = async () => (await proprio('/api/adm/login', { body: { credential: await jwt({}), lembrar: true } })).cookie.split(';')[0];
  let c1 = await novoLembrete();
  x = await proprio('/api/adm/sair', { cookie: c1 });
  ok('Sair sem Bearer (página interna sem token) apaga o cookie', x.status === 200 && /Max-Age=0/.test(x.cookie));
  ok('Depois de sair sem Bearer, retomar dá 401', (await proprio('/api/adm/retomar', { cookie: c1 })).status === 401);
  c1 = await novoLembrete();
  const tVelho = (await proprio('/api/adm/retomar', { cookie: c1 })).data.token;
  db.prepare("UPDATE sessoes SET expira_em = '2000-01-01T00:00:00Z' WHERE token_hash = ?").run(createHash('sha256').update(tVelho).digest('hex'));
  { const res = await worker.fetch(new Request(A + '/api/adm/sair', { method: 'POST', headers: { Origin: A, Cookie: c1, Authorization: 'Bearer ' + tVelho, 'Content-Type': 'application/json' }, body: '{}' }), env);
    ok('Sair com Bearer vencido também revoga', res.status === 200 && /Max-Age=0/.test(res.headers.get('Set-Cookie') || '')); }
  ok('Depois de sair com Bearer vencido, retomar dá 401', (await proprio('/api/adm/retomar', { cookie: c1 })).status === 401);
  c1 = await novoLembrete();
  const fim = new Date(Date.now() + 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  db.prepare('UPDATE adm_lembretes SET expira_em = ?').run(fim);
  x = await proprio('/api/adm/retomar', { cookie: c1 });
  ok('Retomar no último minuto dá só esse minuto', x.status === 200 && x.data.expira_em === fim, x.data?.expira_em + ' vs ' + fim);
  ok('Sair de outra origem sem sessão não revoga nada', (await proprio('/api/adm/sair', { cookie: c1, origin: 'https://idealolimpico.com.br' })).status !== 200 && db.prepare('SELECT COUNT(*) n FROM adm_lembretes').get().n === 1);
  // sair pelo próprio endereço encerra o lembrete e a sessão do ADM enviada no Bearer; a outra sessão do ADM continua
  { const tA = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;
    const tB = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;
    const c2 = await novoLembrete();
    const res = await worker.fetch(new Request(A + '/api/adm/sair', { method: 'POST', headers: { Origin: A, Cookie: c2, Authorization: 'Bearer ' + tA, 'Content-Type': 'application/json' }, body: '{}' }), env);
    ok('Sair pelo ATLAS revoga o lembrete do ATLAS', res.status === 200 && (await proprio('/api/adm/retomar', { cookie: c2 })).status === 401);
    ok('Sair pelo ATLAS encerra a sessão enviada e preserva a outra', (await call('/api/adm/sessao', { token: tA })).status === 401 && (await call('/api/adm/sessao', { token: tB })).status === 200); }
  db.exec('DELETE FROM adm_lembretes');
}

r = await call('/api/adm/professores', { method: 'POST', token, body: { nome: 'Novo Pleno', email: 'novo@pleno.grupoideal.com.br', disciplina: 'Química' } });
ok('ADM: subdomínio (pleno) recusado', r.status === 400, r.data?.error);
r = await call('/api/adm/professores', { method: 'POST', token, body: { nome: 'Nova Prof', email: 'nova.prof', disciplina: 'Artes' } });
ok('ADM: @grupoideal.com.br aceito', r.status === 200, r.data?.error);
// login por código
r = await call('/api/login/codigo', { method: 'POST', body: { email: 'felipe.costa@pleno.grupoideal.com.br' } });
ok('Login: e-mail pleno recusado', r.status === 400 && mails.length === 0, r.data?.error);
r = await call('/api/login/codigo', { method: 'POST', body: { email: 'ninguem@grupoideal.com.br' } });
ok('Login: e-mail não cadastrado responde igual e não envia', r.status === 200 && mails.length === 0);
// 13/12/2026: com o envio da Cloudflare ligado, o código sai por codigo@provasideal.com.br; se ele falhar, vai pelo reserva
{ const cf = []; env.EMAIL = { send: async m => { cf.push(m); } };
  const antes = mails.length;
  await call('/api/login/codigo', { method: 'POST', body: { email: 'marcio.alex@grupoideal.com.br' } });
  ok('Código pela Cloudflare: remetente codigo@provasideal.com.br, com o código no texto', cf.length === 1 && cf[0].from.email === 'codigo@provasideal.com.br' && cf[0].to === 'marcio.alex@grupoideal.com.br' && /\b\d{6}\b/.test(cf[0].text) && mails.length === antes, JSON.stringify(cf[0]?.from));
  env.EMAIL = { send: async () => { throw new Error('fora do ar'); } };
  db.prepare("DELETE FROM login_codigos").run(); db.prepare("DELETE FROM login_rate_limits").run();
  const r2 = await call('/api/login/codigo', { method: 'POST', body: { email: 'marcio.alex@grupoideal.com.br' } });
  ok('Cloudflare fora do ar: o código vai pelo enviador reserva', r2.status === 200 && mails.length === antes + 1, r2.status);
  delete env.EMAIL; db.prepare("DELETE FROM login_codigos").run(); db.prepare("DELETE FROM login_rate_limits").run(); }
r = await call('/api/login/codigo', { method: 'POST', body: { email: 'edi.franco@grupoideal.com.br' } });
ok('Login: professor recebe código', r.status === 200 && /^\d{6}$/.test(lastCode()||''), mails.length);
const codEdi=lastCode();
r = await call('/api/login/verificar', { method: 'POST', body: { email: 'edi.franco@grupoideal.com.br', codigo: codEdi, perfil: 'supervisor' } });
ok('Professor que escolheu Supervisor: entra, servidor diz papel=professor', r.status === 200 && r.data.usuario.papel === 'professor', r.data?.error);
r = await call('/api/login/verificar', { method: 'POST', body: { email: 'edi.franco@grupoideal.com.br', codigo: codEdi } });
ok('Código não pode ser usado duas vezes', r.status === 401);
r = await call('/api/login/verificar', { method: 'POST', body: { email: 'marcio.alex@grupoideal.com.br', codigo: '123456', perfil: 'supervisor' } });
ok('Sem código válido não revela se é supervisor', r.status === 401 && !/Supervisor/.test(r.data.error), r.data.error);
r = await call('/api/login/codigo', { method: 'POST', body: { email: 'marcio.alex@grupoideal.com.br' } });
r = await call('/api/login/verificar', { method: 'POST', body: { email: 'marcio.alex@grupoideal.com.br', codigo: lastCode() } });
ok('Supervisor entra com papel=supervisor', r.status === 200 && r.data.usuario.papel === 'supervisor');
// navegador: redirecionamentos
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const request = new Request('https://atlas-api.test' + req.url, { method: req.method, headers: req.headers, body: ['GET','HEAD','OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks) });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
}).listen(8788);
const browser = await chromium.launch(); const ctx = await browser.newContext();
await ctx.addInitScript(() => { window.ATLAS_INSERIR_PROFESSOR = false; }); // como no site: "Inserir questão" oculto (11/12/2026)
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route => { const f = new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html'; const p = REPO+'atlas/'+f; if(!fs.existsSync(p)) return route.fulfill({status:404,body:'nf'}); route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)}); });
await ctx.route('https://cdn.jsdelivr.net/**', r2 => r2.fulfill({status:200,contentType:'text/plain',body:''}));
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => { const u = route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8788'); const resp = await route.fetch({ url: u, headers: { ...route.request().headers(), origin: ORIGIN } }); route.fulfill({ response: resp }); });
const page = await ctx.newPage();
async function loginVia(card, user){ await page.goto('https://atlas.provasideal.com.br/atlas/'); await page.click(`[data-role="${card}"]`); await page.fill('#email', user); await page.click('#loginButton'); await page.waitForSelector('#code-step:not([hidden])'); await page.fill('#code', lastCode()); await page.click('#verifyButton'); }
await loginVia('Supervisor','telma.paes');
await page.waitForURL(/professor(-conferir)?\.html/, {timeout:6000}).catch(()=>{});
ok('Tela: professor cai em "Catalogar questões"; "Inserir questão" aparece no menu com cadeado (17/12/2026)', page.url().endsWith('professor-conferir.html') && await page.isVisible('#aba-nova') && (await page.getAttribute('#aba-nova','href'))==='professor.html#nova' && (await page.evaluate(()=>getComputedStyle(document.querySelector('#aba-nova'),'::after').content)).includes('\u{1F512}') && (await page.textContent('aside')).includes('Catalogar questões'), page.url());
await page.click('#aba-nova'); await page.waitForURL(/professor\.html#nova$/, {timeout:6000}).catch(()=>{}); await page.waitForSelector('#atlas-so-olhar-aviso', {timeout:6000}).catch(()=>{});
ok('Tela: "Inserir questão" abre só para olhar (formulário à vista, travado, com aviso)', /professor\.html#nova$/.test(page.url()) && await page.isVisible('#questao-form') && await page.evaluate(()=>{const f=document.querySelector('#questao-form');return f.hasAttribute('inert')&&f.classList.contains('atlas-so-olhar')&&getComputedStyle(f).pointerEvents==='none'}) && await page.isVisible('#atlas-so-olhar-aviso'), page.url());
const enviou = await page.evaluate(()=>{let foi=false;const f=document.querySelector('#questao-form');f.addEventListener('submit',()=>{foi=true});f.requestSubmit();return foi});
ok('Tela: o formulário travado não envia', enviou===false);
ok('Tela: professor no card Supervisor vai para a área do Professor', /\/professor(-conferir)?\.html(#nova)?$/.test(page.url()), page.url());
await page.goto('https://atlas.provasideal.com.br/atlas/supervisor.html');
await page.waitForURL(/professor(-conferir)?\.html/, {timeout:6000}).catch(()=>{});
ok('Tela: professor que digita supervisor.html é levado à sua área', /\/professor(-conferir)?\.html$/.test(page.url()), page.url());
await page.waitForFunction(()=>document.querySelector('#professor-nome')?.textContent==='Telma Paes',null,{timeout:6000}).catch(()=>{});
ok('Tela: continua logado e vê o próprio nome', (await page.textContent('#professor-nome'))==='Telma Paes');
/* Sai da página atual antes de limpar a sessão: senão ela mesma redireciona para index.html?perfil=…, que abre o login. */
await page.goto('https://atlas.provasideal.com.br/atlas/');await page.evaluate(()=>{sessionStorage.clear();localStorage.clear()});
db.exec('DELETE FROM login_rate_limits');
await loginVia('Supervisor','marcio.alex');
await page.waitForURL(/supervisor\.html/, {timeout:6000}).catch(()=>{});
ok('Tela: supervisor entra na área do Supervisor', page.url().endsWith('supervisor.html'), page.url());
db.exec('DELETE FROM login_rate_limits');await page.goto('https://atlas.provasideal.com.br/atlas/');await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('atlas_user_auth')});await page.goto('https://atlas.provasideal.com.br/atlas/');await page.click('[data-role="Professor"]');
await page.type('#email','edi.franco@');
ok('Tela: o @ não entra no campo', (await page.inputValue('#email'))==='edi.franco' && (await page.textContent('#login-status')).includes('já está preenchido'), await page.inputValue('#email'));
await page.fill('#email','');await page.type('#email','edigmail.com');await page.click('#loginButton');
ok('Tela: e-mail de outro provedor recusado', (await page.textContent('#login-status')).includes('institucional') && await page.isHidden('#code-step'));
await page.fill('#email','Edi.Franco@grupoideal.com.br');
ok('Tela: e-mail colado inteiro fica só com a parte antes do @', (await page.inputValue('#email'))==='edi.franco', await page.inputValue('#email'));
await page.click('#loginButton');await page.waitForSelector('#code-step:not([hidden])',{timeout:5000}).catch(async()=>console.log('STATUS:',await page.textContent('#login-status'),await page.inputValue('#email')));
const st=await page.textContent('#sent-to');
ok('Tela: mensagem diz que o código foi enviado ao e-mail institucional', st.includes('Enviamos um código') && st.includes('edi.franco@grupoideal.com.br') && !st.includes('Se o e-mail estiver cadastrado'), st);

// sessão de 7 dias: voltar à página inicial não pede código de novo
db.exec('DELETE FROM login_rate_limits');await page.goto('https://atlas.provasideal.com.br/atlas/');await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('atlas_user_auth')});await page.goto('https://atlas.provasideal.com.br/atlas/');
await page.click('[data-role="Supervisor"]');await page.fill('#email','marcio.alex');await page.click('#loginButton');await page.waitForSelector('#code-step:not([hidden])');
await page.fill('#code',mails.at(-1).codigo);await page.check('#remember');await page.click('#verifyButton');await page.waitForURL(/supervisor\.html/);
const nMails=mails.length;await page.goto('https://atlas.provasideal.com.br/atlas/');await page.waitForSelector('.sessao-ativa');
ok('Tela: página inicial mostra que está conectado', (await page.textContent('.sessao-ativa')).includes('Márcio Alex'));
await page.click('[data-role="Supervisor"]');await page.waitForURL(/supervisor\.html/);
ok('Tela: com sessão de 7 dias, entra direto sem pedir código', mails.length===nMails && !(await page.isVisible('#overlay.open')));
await page.goto('https://atlas.provasideal.com.br/atlas/');await page.click('[data-role="Professor"]');await page.waitForURL(/professor(-conferir)?\.html/);
ok('Tela: supervisor que clica em Professor vai para a área do Professor', /\/professor(-conferir)?\.html$/.test(page.url()));
await page.goto('https://atlas.provasideal.com.br/atlas/');await page.waitForSelector('.sessao-ativa');await page.click('.sessao-ativa button');await page.waitForTimeout(300);
await page.click('[data-role="Supervisor"]');await page.waitForTimeout(400);
ok('Tela: depois de Sair, volta a pedir o código', await page.isVisible('#email'));
await browser.close(); server.close();
for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length;
console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`);
process.exit(0);
