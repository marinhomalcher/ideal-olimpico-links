// "Não é da minha disciplina" (12/12/2026): o professor devolve na conferência e a questão nunca mais volta para a disciplina dele.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 180)]);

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
const env = { ATLAS_HOJE_TESTE: '2026-11-30', DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ATLAS_MAILER_URL: 'https://mailer.test/exec', ATLAS_MAILER_SECRET: 'segredo' };
const mails = [];
const r2store = new Map();
env.IMAGENS = { put: async (k, b, o = {}) => { r2store.set(k, { bytes: new Uint8Array(typeof b === 'string' ? new TextEncoder().encode(b) : b), o }); }, get: async k => r2store.get(k) ? { body: r2store.get(k).bytes } : null, delete: async k => { r2store.delete(k); }, list: async ({ prefix = '' } = {}) => ({ objects: [...r2store].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, size: v.bytes.length })), truncated: false }) };

db.exec(`INSERT INTO usuarios (nome,email,disciplina,papel) VALUES
 ('Ana Geo','ana.geo@grupoideal.com.br','Geografia','professor'),
 ('Bruno Geo','bruno.geo@grupoideal.com.br','Geografia','professor'),
 ('Carla Geo','carla.geo@grupoideal.com.br','Geografia','professor'),
 ('Sup Geo','sup.geo@grupoideal.com.br','Geografia','supervisor'),
 ('Solo Soc','sup.soc@grupoideal.com.br','Sociologia','supervisor'),
 ('Sup Qui','sup.qui@grupoideal.com.br','Química','supervisor');`);

const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'teste1', alg: 'RS256', use: 'sig' }] }), { headers: { 'Content-Type': 'application/json' } });
  if (String(url) === 'https://mailer.test/exec') { mails.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } }); }
  return realFetch(url, opts);
};
const b64u = b => Buffer.from(b).toString('base64url');
async function jwt(claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT, sub: '123', email: 'marinhomalcher@gmail.com', email_verified: true, name: 'Marinho', iat: now, exp: now + 3600, ...claims };
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'teste1', typ: 'JWT' })) + '.' + b64u(JSON.stringify(payload));
  return head + '.' + b64u(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(head))));
}
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Origin: ORIGIN };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
const ultimoCodigo = () => mails.at(-1)?.codigo;
async function tok(email) { db.exec('DELETE FROM login_rate_limits'); await call('/api/login/codigo', { method: 'POST', body: { email } }); return (await call('/api/login/verificar', { method: 'POST', body: { email, codigo: ultimoCodigo() } })).data.token; }

const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt() } })).data.token;
const tAna = await tok('ana.geo@grupoideal.com.br');
const tBruno = await tok('bruno.geo@grupoideal.com.br');
const tSup = await tok('sup.geo@grupoideal.com.br');
const tCarla = await tok('carla.geo@grupoideal.com.br');
const tSupQ = await tok('sup.qui@grupoideal.com.br');

const Q = cmd => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>' + cmd.slice(0, 10) + '</p>', gabarito: 'B' });
const cod = [];
for (const t of ['Uma ração para gado é enriquecida com fósforo em forma de fosfato', 'Qual fator explica a formação das chuvas orográficas na serra'])
  cod.push((await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q(t) } })).data.item?.codigo);
ok('Duas questões do acervo criadas', cod.every(c => /^[A-Z]\d{7}$/.test(c)), cod.join(','));
await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
const donoDe = c => db.prepare('SELECT u.email FROM conferencias c JOIN usuarios u ON u.id=c.professor_id JOIN itens i ON i.id=c.item_id WHERE i.codigo=?').get(c)?.email;
const tokPor = { 'ana.geo@grupoideal.com.br': tAna, 'bruno.geo@grupoideal.com.br': tBruno, 'carla.geo@grupoideal.com.br': tCarla };
const dono = donoDe(cod[0]), tDono = tokPor[dono];
const outro = Object.entries(tokPor).find(([e]) => e !== dono)[1];

let r = await call('/api/itens/conferir/' + cod[0] + '/devolver', { method: 'POST', token: outro, body: {} });
ok('Só o professor que recebeu devolve', r.status === 404, r.status);
r = await call('/api/itens/conferir/' + cod[0] + '/devolver', { method: 'POST', token: tDono, body: { sugestao: 'Química' } });
ok('Professor devolve: a questão fica sem disciplina', r.status === 200 && db.prepare('SELECT disciplina d FROM itens WHERE codigo=?').get(cod[0]).d === 'Sem disciplina', JSON.stringify(r.data));
ok('Sai da conferência do professor', !donoDe(cod[0]));
r = await call('/api/itens/conferir', { token: tDono });
ok('Não aparece mais na lista dele', !(r.data.itens || []).some(i => i.codigo === cod[0]));
r = await call('/api/adm/sem-disciplina', { token: tAdm });
const linha = (r.data.itens || []).find(i => i.codigo === cod[0]) || {};
ok('ADM vê quem devolveu, a disciplina recusada e a sugestão', linha.devolvida_de === 'Geografia' && linha.devolvida_papel === 'professor' && linha.sugestao === 'Química' && JSON.stringify(linha.recusadas) === '["Geografia"]', JSON.stringify(linha));
r = await call('/api/adm/itens/' + cod[0] + '/disciplina', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
ok('ADM não consegue mandar de volta para a disciplina que devolveu', r.status === 409 && /devolveu/.test(r.data.error || ''), r.status + ' ' + JSON.stringify(r.data));
const vAtual = c => { const l = db.prepare('SELECT i.id, i.versao_atual v, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(c); return { ...l, d: JSON.parse(l.dados) }; };
// 17/12/2026: a questão chegou com assunto sugerido da disciplina antiga; ao mudar de disciplina ele sai, o resto fica
const antes = vAtual(cod[0]);
db.prepare("UPDATE item_versoes SET dados=json_set(dados,'$.assunto','Relevo','$.subtema','Serra','$.nivel4','X','$.bloom','Aplicar') WHERE item_id=? AND versao=?").run(antes.id, antes.v);
r = await call('/api/adm/itens/' + cod[0] + '/disciplina', { method: 'POST', token: tAdm, body: { disciplina: 'Química' } });
ok('ADM manda para outra disciplina', r.status === 200 && r.data.item.disciplina === 'Química', JSON.stringify(r.data));
const depois = vAtual(cod[0]);
ok('Na disciplina nova a questão chega sem assunto, com o Bloom e o texto guardados', depois.v === antes.v + 1 && !depois.d.assunto && !depois.d.subtema && !depois.d.nivel4 && depois.d.bloom === 'Aplicar' && depois.d.comando === antes.d.comando && depois.d.gabarito === 'B', JSON.stringify(depois.d).slice(0, 200));
ok('A versão antiga continua no histórico', JSON.parse(db.prepare('SELECT dados FROM item_versoes WHERE item_id=? AND versao=?').get(antes.id, antes.v).dados).assunto === 'Relevo');

// supervisor de Química devolve também: as duas ficam recusadas
r = await call('/api/supervisor/itens/' + cod[0] + '/devolver-adm', { method: 'POST', token: tSupQ, body: { versao: db.prepare('SELECT versao_atual v FROM itens WHERE codigo=?').get(cod[0]).v, sugestao: 'Biologia' } });
ok('Supervisor de Química devolve', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
r = await call('/api/adm/sem-disciplina', { token: tAdm });
const l2 = (r.data.itens || []).find(i => i.codigo === cod[0]) || {};
ok('As duas disciplinas ficam recusadas', (l2.recusadas || []).length === 2 && l2.recusadas.includes('Química') && l2.recusadas.includes('Geografia') && l2.sugestao === 'Biologia', JSON.stringify(l2));
for (const d of ['Geografia', 'Química']) {
  r = await call('/api/adm/itens/' + cod[0] + '/disciplina', { method: 'POST', token: tAdm, body: { disciplina: d } });
  ok('Recusada continua bloqueada: ' + d, r.status === 409, r.status);
}
r = await call('/api/itens/conferir/' + cod[1] + '/devolver', { method: 'POST', token: tokPor[donoDe(cod[1])], body: { sugestao: 'Geografia' } });
r = await call('/api/adm/sem-disciplina', { token: tAdm });
ok('Sugestão igual à própria disciplina é ignorada', ((r.data.itens || []).find(i => i.codigo === cod[1]) || {}).sugestao == null);

// ---- ENEM: trocar a questão do banco pela do PDF original (12/12/2026) ----
{
  const QE = (cmd, extra = {}) => ({ ...Q(cmd), origem: 'enem', competencia: 'C2', habilidade: 'H6', ...extra });
  let x = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: QE('Questão do ENEM sobre ilhas de calor nas cidades grandes') } });
  ok('Lote do ADM com origem ENEM continua "enem"', x.status === 200 && JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(x.data.item.codigo).dados).origem === 'enem', JSON.stringify(x.data));
  x = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q('Uma questão do acervo comum sobre o relevo brasileiro') } });
  const velha = x.data.item.codigo;
  const vel = db.prepare('SELECT id, versao_atual v FROM itens WHERE codigo=?').get(velha);
  db.prepare("UPDATE itens SET situacao='aprovado' WHERE id=?").run(vel.id);
  db.prepare("INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT i.id, i.versao_atual+1, json_set(v.dados,'$.assunto','Relevo','$.bloom','Aplicar','$.dificuldade','Média'), i.autor_id FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.id=" + vel.id).run();
  db.prepare('UPDATE itens SET versao_atual=versao_atual+1 WHERE id=?').run(vel.id);
  const v2 = db.prepare('SELECT versao_atual v FROM itens WHERE id=?').get(vel.id).v;
  x = await call('/api/adm/itens/' + velha + '/substituir', { method: 'POST', token: tAna, body: { versao: v2, dados: QE('nova') } });
  ok('Só o ADM troca', x.status === 401 || x.status === 403, x.status);
  x = await call('/api/adm/itens/' + velha + '/substituir', { method: 'POST', token: tAdm, body: { versao: v2 - 1, dados: QE('Texto do PDF original do ENEM sobre o relevo') } });
  ok('Versão antiga é recusada', x.status === 409, x.status);
  x = await call('/api/adm/itens/' + velha + '/substituir', { method: 'POST', token: tAdm, body: { versao: v2, disciplina: 'Geografia', dados: QE('Texto do PDF original do ENEM sobre o relevo', { gabarito: 'D', assunto: 'Clima' }) } });
  const depois = db.prepare('SELECT i.codigo, i.situacao, i.versao_atual, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.id=?').get(vel.id);
  const dd = JSON.parse(depois.dados);
  ok('Troca: mesmo código, nova versão, volta para análise', x.status === 200 && depois.codigo === velha && depois.versao_atual === v2 + 1 && depois.situacao === 'analise', JSON.stringify(x.data));
  ok('Troca: texto, gabarito, origem e habilidade da nova; catalogação antiga sai', /PDF original/.test(dd.comando) && dd.gabarito === 'D' && dd.origem === 'enem' && dd.habilidade === 'H6' && dd.assunto === '' && dd.bloom === '' && dd.dificuldade === '', depois.dados.slice(0, 200));
  ok('Troca: a versão antiga fica no histórico', JSON.parse(db.prepare('SELECT dados FROM item_versoes WHERE item_id=? AND versao=?').get(vel.id, v2).dados).assunto === 'Relevo');
  ok('Troca: fica registrada', !!db.prepare("SELECT 1 FROM eventos WHERE acao='item_substituido' AND item_id=?").get(vel.id));
}

for (const [s, n, e] of results) console.log(s, n, e ? '— ' + e : '');
console.log(results.filter(r => r[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
