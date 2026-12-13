// Meu desempenho, Certificados e Minhas conquistas no ATLAS (etapa 2, bloco E, 13/12/2026): portal-resultados.js
// pelo proxy do portal (virada ligada) e o envio do JSON de conquistas pelo ADM. Banco em memória, R2 simulado.
// Alunos fictícios (RA 99999 e 99998).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const atlas = (await import('../worker.js')).default;
const proxy = (await import('../../ideal-olimpico-producao/worker.js?' + Date.now())).default;
const sql = fs.readFileSync(repo + '_cloudflare/atlas-api/schema.sql', 'utf8');
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(sql);
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK' : 'FALHOU', name, String(extra).slice(0, 300)]);
function stmt(q, args = []) {
  return { bind: (...a) => stmt(q, a),
    run: async () => { const r = db.prepare(q).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    all: async () => ({ results: db.prepare(q).all(...args) }) };
}
const SEGREDO = 'segredo-do-portal-para-os-testes-0123456789';
const emails = [], r2 = new Map();
const envAtlas = { DB: { prepare: q => stmt(q),
  batch: async ops => { db.exec('BEGIN'); try { const out = []; for (const o of ops) out.push(await o.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } },
  ADMIN_EMAIL: 'adm@example.com', ATLAS_HOJE_TESTE: '2027-02-10', ATLAS_AGORA_TESTE: '2027-02-10T15:00:00Z', PORTAL_ATLAS_SECRET: SEGREDO, EMAIL_ALUNOS_CLOUDFLARE: 'true',
  EMAIL: { send: async m => { emails.push(m); } },
  IMAGENS: { put: async (k, v, o) => { r2.set(k, { texto: typeof v === 'string' ? v : '', etag: String(Math.random()), customMetadata: o?.customMetadata || {} }); },
    delete: async k => { r2.delete(k); }, head: async k => r2.get(k) || null, get: async k => (r2.has(k) ? { text: async () => r2.get(k).texto } : null) } };
function limitador(teto) { const usos = new Map(); return { async limit({ key }) { const n = (usos.get(key) || 0) + 1; usos.set(key, n); return { success: n <= teto }; } }; }
const envProxy = { PORTAL_BACKEND: 'atlas', ATLAS_API_URL: 'https://atlas-api.exemplo.workers.dev', PORTAL_ATLAS_SECRET: SEGREDO, PORTAL_RATE_KEY_SECRET: 'rate-teste',
  PORTAL_LOGIN_LIMITER: limitador(50), PORTAL_LOGIN_IP_LIMITER: limitador(500), PORTAL_SESSION_LIMITER: limitador(500), PORTAL_CATALOG_LIMITER: limitador(500), PORTAL_UPLOAD_LIMITER: limitador(50) };
const paraAppsScript = [], segundoPlano = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('https://script.google.com/')) { paraAppsScript.push(JSON.parse(opts.body).method); return new Response(JSON.stringify({ ok: true, data: 'apps-script' })); }
  if (u.startsWith(envProxy.ATLAS_API_URL)) return atlas.fetch(new Request(u.replace(envProxy.ATLAS_API_URL, 'https://atlas-api.example'), opts), envAtlas, { waitUntil(p) { segundoPlano.push(p); } });
  throw new Error('rede inesperada: ' + u);
};
async function portal(method, ...args) {
  const r = await proxy.fetch(new Request('https://w.test/api', { method: 'POST', headers: { Origin: 'https://idealolimpico.com.br', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
    body: JSON.stringify({ method, args }) }), envProxy);
  const corpo = await r.json();
  await Promise.all(segundoPlano.splice(0));
  return { status: r.status, ...corpo };
}
/* Sessão já confirmada, gravada como o login do bloco A grava (só o hash do token). */
function sessao(ra) {
  const t = crypto.randomBytes(32).toString('hex');
  const h = crypto.createHmac('sha256', SEGREDO).update('portal-aluno:' + t).digest('hex');
  db.prepare("INSERT INTO portal_sessoes_aluno (token_hash, ra, cadastro_confirmado, origem, criado_em, expira_em) VALUES (?, ?, 1, 'codigo', '2027-02-10T15:00:00Z', '2027-02-10T15:30:00Z')").run(h, ra);
  return t;
}


const hashSha = t => crypto.createHash('sha256').update(t).digest('hex');
db.prepare("INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, 'adm', 'adm@example.com', NULL, '2099-01-01T00:00:00Z', 'olimpiadas')").run(hashSha('adm-olimp'));
async function adm(method, corpo) {
  const r = await atlas.fetch(new Request('https://atlas-api.example/api/adm/olimpiadas/conquistas', { method, headers: { Origin: 'https://idealolimpico.com.br', Authorization: 'Bearer adm-olimp', 'Content-Type': 'application/json' }, body: corpo }), envAtlas, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('99999','Aluno Fictício Sete','BC','7º ANO','7EFA','EF2','10/05/2014','',2027)").run();
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('99998','Aluna Fictícia Médio','BC','2ª SÉRIE','2EMA','EM','01/03/2010','52998224725',2027)").run();
const t1 = sessao('99999'), t2 = sessao('99998');

/* ---------- Meu desempenho ---------- */
db.exec(`INSERT INTO desempenho_documentos (id, ano, bimestre, prova, ra, paginas, enviado_em, enviado_por, liberado_em) VALUES
  (1, 2027, 1, 'PART', '99999', 2, 'x', 'adm', '2027-02-01'), (2, 2027, 1, 'ENEM1', '99999', 1, 'x', 'adm', NULL), (3, 2027, 1, 'PART', '99998', 1, 'x', 'adm', '2027-02-01')`);
let r = await portal('meuDesempenho', t1);
ok('Meu desempenho: só o liberado do próprio aluno', r.ok && r.data.ano === 2027 && r.data.documentos.length === 1 && r.data.documentos[0].id === 1, JSON.stringify(r).slice(0, 300));
r = await portal('paginasDesempenho', t1, 3);
ok('Páginas de documento de outro aluno: não encontrado', !r.ok && /não encontrado/.test(r.error), JSON.stringify(r));
r = await portal('paginasDesempenho', t1, 'x');
ok('Id inválido: não encontrado', !r.ok && /não encontrado/.test(r.error));
r = await portal('meuDesempenho', 'f'.repeat(64));
ok('Sessão inválida: recusa', !r.ok && /sessão expirou/.test(r.error));

/* ---------- Minhas conquistas ---------- */
r = await portal('minhasConquistas', t1);
ok('Conquistas sem arquivo: lista vazia, só o ano corrente', r.ok && r.data.conquistas.length === 0 && r.data.anoAtual === 2027 && JSON.stringify(r.data.anosAluno) === '[2027]', JSON.stringify(r));
r = await adm('POST', '{"formato":2}');
ok('ADM: JSON fora do formato é recusado, nada gravado', r.status === 400 && /formato 1/.test(r.data.error) && r2.size === 0, JSON.stringify(r));
r = await adm('POST', 'não é json');
ok('ADM: arquivo que não é JSON é recusado', r.status === 400 && /JSON válido/.test(r.data.error));
const arq = { formato: 1, linhas: [
  [2025, '#CAT', { OBT: { s: 'OBT', n: 'Olimpíada Teste', a: 'Matemática' } }],
  [2026, '#CAT', { OBT: { s: 'OBT', n: 'Olimpíada Teste Nova', a: 'Outras' } }],
  [2025, '99999', [['OBT', 'ouro', 'Ouro', '1ª fase']]],
  [2026, '99999', [['OBT', 'mencao', 'Menção honrosa', '']]],
  [2026, '99998', [['OBT', 'prata', 'Prata', '']]]], participantes: { 2024: ['99999'], 2026: ['99998'] } };
r = await adm('POST', JSON.stringify(arq));
ok('ADM: envio válido grava no R2 com resumo', r.status === 200 && r.data.ok && /3 premiações de 2 alunos em 2 competições/.test(r.data.arquivo.resumo) && r2.size === 1, JSON.stringify(r));
r = await adm('GET');
ok('ADM: consulta mostra o arquivo atual', r.status === 200 && r.data.arquivo && r.data.arquivo.por === 'adm@example.com', JSON.stringify(r));
r = await portal('minhasConquistas', t1);
ok('Conquistas do aluno: só as dele, com ano', r.ok && r.data.conquistas.length === 2 && r.data.conquistas.every(c => c.length === 5) && r.data.conquistas[0][0] === 2025, JSON.stringify(r).slice(0, 300));
ok('Anos do aluno desde a primeira participação (2024)', r.ok && r.data.primeiroAno === 2024 && JSON.stringify(r.data.anosAluno) === '[2027,2026,2025,2024]', JSON.stringify(r.data && r.data.anosAluno));
ok('Catálogo: nome do ano mais novo, área conhecida mantida', r.ok && r.data.catalogo.OBT.n === 'Olimpíada Teste Nova' && r.data.catalogo.OBT.a === 'Matemática', JSON.stringify(r.data && r.data.catalogo));
r = await portal('minhasConquistas', t2);
ok('Outra aluna vê só a prata dela', r.ok && r.data.conquistas.length === 1 && r.data.conquistas[0][2] === 'prata');
let rr = await atlas.fetch(new Request('https://atlas-api.example/api/adm/olimpiadas/conquistas', { method: 'POST', headers: { Origin: 'https://idealolimpico.com.br', Authorization: 'Bearer nada', 'Content-Type': 'application/json' }, body: '{}' }), envAtlas, { waitUntil() {} });
ok('ADM sem sessão: recusado', rr.status === 401);

ok('Nenhuma operação foi ao Apps Script', paraAppsScript.length === 0, paraAppsScript.join(','));
const falhas = results.filter(x => x[0] !== 'OK');
for (const [s, n, e] of results) console.log(s, n, s === 'OK' ? '' : e);
console.log(falhas.length ? `${falhas.length} falha(s)` : `TODOS OK (${results.length})`);
process.exit(falhas.length ? 1 : 0);
