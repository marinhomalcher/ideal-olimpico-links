// Dificuldade medida pelos alunos (07/12/2026): calibragem gravada pelo ADM, travada nas telas,
// recusada quando o gabarito não bate e invalidada quando a questão muda.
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
 ('Solo Soc','sup.soc@grupoideal.com.br','Sociologia','supervisor');`);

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
const tokDe = { 'Ana Geo': tAna, 'Bruno Geo': tBruno, 'Carla Geo': tCarla };

const CAT = { assunto: 'Relevo', bloom: 'Aplicar', dificuldade: 'Média', tags: ['teste', 'medida'] };
const Q = cmd => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois &amp; meio</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'B' });
const cod = [];
for (const t of ['Sobre o relevo de planaltos e depressões, qual afirmação é correta', 'Qual fator explica a formação das chuvas orográficas na serra', 'Em uma bacia hidrográfica urbana, o que aumenta o escoamento'])
  cod.push((await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: { ...Q(t), 'alt-e': '<p>' + t.slice(0, 12) + '</p>' } } })).data.item?.codigo);
ok('Três questões do acervo criadas', cod.every(c => /^[A-Z]\d{7}$/.test(c)), cod.join(','));
const dadosDe = c => JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(c).dados);
const versaoDe = c => db.prepare('SELECT versao_atual v FROM itens WHERE codigo=?').get(c).v;
const M = (codigo, extra = {}) => ({ codigo, dificuldade: 'Difícil', gabarito: 'B', acerto: 0.31, alunos: 145, discriminacao: 0.42, regua: 0.9, erro: 0.2, ...extra });
const ORIG = '2º bimestre de 2026';

// ---- gravação ----
let r = await call('/api/adm/medidas', { method: 'POST', token: tAna, body: { origem: ORIG, medidas: [M(cod[0])] } });
ok('Professor não grava medidas', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: '', medidas: [M(cod[0])] } });
ok('Sem origem é recusado', r.status === 400, r.status);
r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: ORIG, medidas: [M(cod[0], { gabarito: '' })] } });
ok('Sem o gabarito aplicado é recusado', r.status === 400, r.status);
r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: ORIG, medidas: [M(cod[0], { dificuldade: 'Muito difícil' })] } });
ok('Dificuldade fora da escala é recusada', r.status === 400, r.status);
db.prepare("UPDATE itens SET situacao='descartado' WHERE codigo=?").run(cod[2]);
r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: ORIG, medidas: [M(cod[0]), M(cod[1], { gabarito: 'C' }), M(cod[2]), M('X9999999')] } });
ok('Grava só a ligação segura', r.status === 200 && r.data.gravadas === 1 && r.data.novas_versoes === 1, JSON.stringify(r.data));
ok('Recusa gabarito do banco diferente do aplicado', (r.data?.recusadas || []).some(x => x.codigo === cod[1] && /gabarito/.test(x.motivo)), JSON.stringify(r.data?.recusadas));
ok('Recusa questão descartada', (r.data?.recusadas || []).some(x => x.codigo === cod[2] && x.motivo === 'descartada'));
ok('Avisa código que não está no banco', (r.data?.nao_achadas || []).includes('X9999999'));
ok('A dificuldade da questão passa a ser a medida (nova versão)', dadosDe(cod[0]).dificuldade === 'Difícil' && versaoDe(cod[0]) === 2, JSON.stringify([dadosDe(cod[0]).dificuldade, versaoDe(cod[0])]));
ok('Nada muda nas recusadas', !db.prepare('SELECT 1 FROM item_medidas m JOIN itens i ON i.id=m.item_id WHERE i.codigo IN (?,?)').get(cod[1], cod[2]) && versaoDe(cod[1]) === 1);
r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: ORIG, medidas: [M(cod[0])] } });
ok('Gravar de novo não cria versão repetida', r.data.gravadas === 1 && r.data.novas_versoes === 0 && versaoDe(cod[0]) === 2, JSON.stringify(r.data));
ok('Fica registrado no histórico de eventos', !!db.prepare("SELECT 1 FROM eventos WHERE acao='dificuldade_medida'").get());
r = await call('/api/adm/itens/' + cod[0], { token: tAdm });
ok('A questão aberta pelo ADM traz a medida', r.data.item?.medida?.dificuldade === 'Difícil' && r.data.item.medida.alunos === 145 && r.data.item.medida.chave === undefined, JSON.stringify(r.data.item?.medida));
r = await call('/api/adm/itens/' + cod[1], { token: tAdm });
ok('Questão sem medida vem com medida nula', r.data.item && r.data.item.medida === null);
r = await call('/api/adm/banco?situacao=todas&disciplina=Geografia', { token: tAdm });
ok('Resumo (19/12/2026): conta por disciplina, sem dificuldade', JSON.stringify(r.data.resumo?.disciplina) === '[["Geografia",3]]' && !('dificuldade' in r.data.resumo), JSON.stringify(r.data.resumo));

// ---- trava na conferência do professor ----
await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
const quem = db.prepare('SELECT u.nome FROM conferencias c JOIN usuarios u ON u.id=c.professor_id JOIN itens i ON i.id=c.item_id WHERE i.codigo=?').get(cod[0])?.nome;
const tProf = tokDe[quem];
r = await call('/api/itens/' + cod[0], { token: tProf });
ok('O professor vê a medida na questão', r.data?.item?.medida?.dificuldade === 'Difícil', quem + ' ' + JSON.stringify(r.data?.item?.medida));
r = await call('/api/itens/conferir/' + cod[0], { method: 'POST', token: tProf, body: { estado: 'conferida', dados: CAT } });
ok('Conferência: o palpite do professor não troca a medida', r.status === 200 && dadosDe(cod[0]).dificuldade === 'Difícil' && dadosDe(cod[0]).assunto === 'Relevo', r.status + ' ' + dadosDe(cod[0]).dificuldade);

// ---- trava no supervisor ----
r = await call('/api/supervisor/itens/' + cod[0], { method: 'PUT', token: tSup, body: { versao: versaoDe(cod[0]), dados: { ...dadosDe(cod[0]), dificuldade: 'Fácil' } } });
ok('Supervisor: editar não troca a medida', r.status === 200 && dadosDe(cod[0]).dificuldade === 'Difícil', r.status + ' ' + JSON.stringify(r.data).slice(0, 120));

// ---- ADM: texto regravado não invalida; gabarito novo invalida ----
r = await call('/api/adm/itens/' + cod[0], { method: 'PUT', token: tAdm, body: { versao: versaoDe(cod[0]), dados: { ...dadosDe(cod[0]), 'alt-b': '<p>Dois &amp;  meio</p>', dificuldade: 'Fácil' } } });
ok('ADM: com a mesma questão, a dificuldade continua a medida', r.status === 200 && dadosDe(cod[0]).dificuldade === 'Difícil', r.status + ' ' + JSON.stringify(r.data).slice(0, 120));
r = await call('/api/adm/itens/' + cod[0], { token: tAdm });
ok('Regravar o HTML (maiúscula, espaço) não derruba a medida', r.data.item?.medida?.dificuldade === 'Difícil');
r = await call('/api/adm/itens/' + cod[0], { method: 'PUT', token: tAdm, body: { versao: versaoDe(cod[0]), dados: { ...dadosDe(cod[0]), gabarito: 'C', dificuldade: 'Fácil' } } });
ok('Gabarito trocado: a medida deixa de valer e a dificuldade fica vazia', r.status === 200 && dadosDe(cod[0]).dificuldade === '', r.status + ' ' + dadosDe(cod[0]).dificuldade);
r = await call('/api/adm/itens/' + cod[0], { token: tAdm });
ok('Gabarito trocado: a questão não mostra mais a medida', r.data.item && r.data.item.medida === null);

// ---- medida pelo INEP (12/12/2026): questão do ENEM ----
{
  const enem = (await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: { ...Q('Questão do ENEM sobre clima urbano e ilhas de calor'), 'alt-e': '<p>ilha</p>' } } })).data.item?.codigo;
  const I = extra => ({ codigo: enem, escala: 'inep', dificuldade: 'Difícil', gabarito: 'B', pontos: 712.4, posicao: 0.86, ...extra });
  r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: 'ENEM 2024 · Ciências Humanas', medidas: [I({ pontos: '' })] } });
  ok('INEP: sem os pontos é recusado', r.status === 400, r.status);
  r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: 'ENEM 2024 · Ciências Humanas', medidas: [I({ posicao: 1.4 })] } });
  ok('INEP: posição fora de 0 a 1 é recusada', r.status === 400, r.status);
  r = await call('/api/adm/medidas', { method: 'POST', token: tAdm, body: { origem: 'ENEM 2024 · Ciências Humanas', medidas: [I()] } });
  ok('INEP: grava sem acerto nem alunos', r.status === 200 && r.data.gravadas === 1, JSON.stringify(r.data));
  r = await call('/api/adm/itens/' + enem, { token: tAdm });
  const md = r.data.item?.medida || {};
  ok('INEP: a questão traz escala, pontos e posição', md.escala === 'inep' && md.pontos === 712.4 && md.posicao === 0.86 && md.dificuldade === 'Difícil', JSON.stringify(md));
  ok('INEP: a dificuldade da questão fica travada na medida', dadosDe(enem).dificuldade === 'Difícil');
  const linha = db.prepare('SELECT escala FROM item_medidas m JOIN itens i ON i.id=m.item_id WHERE i.codigo=?').get(cod[0]);
  ok('Medida pelos alunos continua com escala "alunos"', linha?.escala === 'alunos', JSON.stringify(linha));
  db.prepare('DELETE FROM item_medidas WHERE item_id=(SELECT id FROM itens WHERE codigo=?)').run(enem);
}

// ---- excluir (07/12/2026): na conferência de um professor ou com medida dava "Erro interno" ----
{
  const naConf = db.prepare("SELECT i.codigo FROM conferencias c JOIN itens i ON i.id=c.item_id WHERE c.estado='esperando' LIMIT 1").get()?.codigo;
  r = await call('/api/adm/itens/' + naConf, { method: 'DELETE', token: tAdm, body: { confirmo_exclusao: true, codigo_confirmacao: naConf } });
  ok('Excluir questão que está na conferência de um professor', !!naConf && r.status === 200 && !db.prepare('SELECT 1 FROM itens WHERE codigo=?').get(naConf), naConf + ' ' + r.status + ' ' + JSON.stringify(r.data).slice(0, 120));
  ok('Tinha medida antes de excluir', !!db.prepare('SELECT 1 FROM item_medidas m JOIN itens i ON i.id=m.item_id WHERE i.codigo=?').get(cod[0]));
  r = await call('/api/adm/itens/' + cod[0], { method: 'DELETE', token: tAdm, body: { confirmo_exclusao: true, codigo_confirmacao: cod[0] } });
  ok('Excluir questão com dificuldade medida', r.status === 200 && db.prepare('SELECT COUNT(*) n FROM item_medidas').get().n === 0, r.status + ' ' + JSON.stringify(r.data).slice(0, 120));
}

for (const [s, n, e] of results) console.log(s, n, e ? '— ' + e : '');
console.log(results.filter(r => r[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
