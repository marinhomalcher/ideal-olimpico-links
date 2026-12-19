// ADM · Questões: filtros em cascata (disciplina obrigatória; professores, assuntos e subtemas só daquela disciplina). Dados fictícios.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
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
const mails = [];
const env = { ATLAS_HOJE_TESTE: '2026-11-13', DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ATLAS_MAILER_URL: 'https://mailer.test/exec', ATLAS_MAILER_SECRET: 's' };
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'teste1', alg: 'RS256', use: 'sig' }] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } });
  if (String(url) === 'https://mailer.test/exec') { mails.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } }); }
  return realFetch(url, opts);
};
const b64u = b => Buffer.from(b).toString('base64url');
async function jwt(claims) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT, sub: '123', email: 'marinhomalcher@gmail.com', email_verified: true, name: 'Marinho', iat: now, exp: now + 3600, ...claims };
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'teste1', typ: 'JWT' })) + '.' + b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(head));
  return head + '.' + b64u(new Uint8Array(sig));
}
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Origin: ORIGIN };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;

db.exec(`INSERT INTO usuarios (nome,email,disciplina,papel) VALUES
 ('Edi Franco','edi@grupoideal.com.br','Literatura','professor'),
 ('Andrey Uchôa','andrey@grupoideal.com.br','Matemática','professor');`);
const uid = e => db.prepare('SELECT id FROM usuarios WHERE email = ?').get(e + '@grupoideal.com.br').id;
let n = 1000000;
function item(disc, autor, assunto, subtema) {
  const codigo = 'F' + String(++n);
  const r = db.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao) VALUES (?, ?, ?, 'aprovado')").run(codigo, disc, uid(autor));
  db.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, 1, ?, ?)').run(Number(r.lastInsertRowid), JSON.stringify({ etapa: 'em', assunto, subtema, origem: 'autoral', dificuldade: 'Média', comando: 'x' }), uid(autor));
  return codigo;
}
const cLit = item('Literatura', 'edi', 'Barroco', 'Vieira');
item('Literatura', 'edi', 'Barroco', 'Gregório de Matos');
item('Literatura', 'edi', 'Romantismo', 'Alencar');
const cMat = item('Matemática', 'andrey', 'Funções', 'Afim');

let r = await call('/api/adm/banco', { token: tAdm });
ok('Sem disciplina (05/12/2026): abre em todo o banco, paginado, e as listas de professor/assunto vêm vazias', r.status === 200 && r.data.exige_disciplina !== true && r.data.total === 4 && r.data.itens.length === 4 && r.data.professores.length === 0 && r.data.assuntos.length === 0, JSON.stringify([r.data.total, r.data.itens.length, r.data.professores.length]));
ok('Sem disciplina o resumo conta o banco inteiro', r.data.resumo.situacao[0][0] === 'aprovado' && r.data.resumo.situacao[0][1] === 4, JSON.stringify(r.data.resumo.situacao));
ok('Sem disciplina a lista de disciplinas continua vindo (para escolher)', r.data.disciplinas.includes('Literatura'));
r = await call('/api/adm/banco?q=Vieira&situacao=todas', { token: tAdm });
ok('Busca por texto sem disciplina funciona', r.data.total === 1 && r.data.itens[0].codigo === cLit, JSON.stringify(r.data.itens.map(i => i.codigo)));
r = await call('/api/adm/banco?q=' + cMat + '&situacao=todas', { token: tAdm });
ok('Código completo funciona sem disciplina', r.data.exige_disciplina !== true && r.data.itens.length === 1 && r.data.itens[0].codigo === cMat, JSON.stringify(r.data).slice(0, 160));
r = await call('/api/adm/banco?disciplina=Literatura', { token: tAdm });
ok('Literatura: 3 questões, só o professor da área e só os assuntos dela', r.data.itens.length === 3 && r.data.professores.length === 1 && r.data.professores[0].nome === 'Edi Franco' && r.data.assuntos.join(',') === 'Barroco,Romantismo', JSON.stringify([r.data.professores, r.data.assuntos]));
ok('Sem assunto escolhido, a lista de subtemas vem vazia', r.data.subtemas.length === 0);
r = await call('/api/adm/banco?disciplina=Literatura&assunto=Barroco', { token: tAdm });
ok('Com o assunto, vêm só os subtemas dele', r.data.subtemas.join(',') === 'Gregório de Matos,Vieira' && r.data.itens.length === 2, JSON.stringify(r.data.subtemas));
r = await call('/api/adm/banco?disciplina=Literatura&assunto=Barroco&subtema=Vieira', { token: tAdm });
ok('O filtro de subtema devolve só a questão dele', r.data.itens.length === 1 && r.data.itens[0].codigo === cLit, JSON.stringify(r.data.itens.map(i => i.codigo)));
r = await call('/api/adm/banco?disciplina=Matemática', { token: tAdm });
ok('Matemática não mostra o professor nem os assuntos de Literatura', r.data.professores.length === 1 && r.data.professores[0].nome === 'Andrey Uchôa' && r.data.assuntos.join(',') === 'Funções');

/* Paginação (04/12/2026): 120 questões de Geografia (assuntos A/B), 3 páginas de 50; só uma página sai de cada vez. */
const cGeo = [];
for (let i = 0; i < 120; i++) cGeo.push(item('Geografia', 'edi', i % 3 === 0 ? 'Clima' : 'Relevo', 'S' + i));
const usada = db.prepare('SELECT id FROM itens WHERE codigo = ?').get(cGeo[0]).id;
const sel = db.prepare("INSERT INTO selecoes (disciplina, supervisor_id, serie, tipo, situacao) VALUES ('Geografia', ?, 3, 'MED', 'enviada')").run(uid('edi'));
db.prepare('INSERT INTO selecao_itens (selecao_id, item_id, ordem, versao) VALUES (?, ?, 1, 1)').run(Number(sel.lastInsertRowid), usada);
r = await call('/api/adm/banco?disciplina=Geografia', { token: tAdm });
ok('Geografia: total real 120, página 1 de 3, só 50 questões na resposta', r.data.total === 120 && r.data.pagina === 1 && r.data.paginas === 3 && r.data.por_pagina === 50 && r.data.itens.length === 50, JSON.stringify([r.data.total, r.data.pagina, r.data.paginas, r.data.itens.length]));
ok('O resumo conta a lista inteira, não só a página (por disciplina, 19/12/2026)', r.data.resumo.disciplina.map(([a, q]) => a + ':' + q).join(',') === 'Geografia:120' && r.data.resumo.situacao[0][1] === 120 && !('assunto' in r.data.resumo) && !('dificuldade' in r.data.resumo), JSON.stringify(r.data.resumo));
const p1 = r.data.itens.map(i => i.codigo);
r = await call('/api/adm/banco?disciplina=Geografia&pagina=3', { token: tAdm });
const p3 = r.data.itens.map(i => i.codigo);
ok('Página 3 tem as 20 últimas, sem repetir as da página 1', r.data.pagina === 3 && p3.length === 20 && p3.every(c => !p1.includes(c)), JSON.stringify([r.data.pagina, p3.length]));
r = await call('/api/adm/banco?disciplina=Geografia&pagina=99', { token: tAdm });
ok('Página fora do limite cai na última', r.data.pagina === 3 && r.data.itens.length === 20);
r = await call('/api/adm/banco?disciplina=Geografia&pagina=abc', { token: tAdm });
ok('Página inválida vira a primeira', r.data.pagina === 1 && r.data.itens.length === 50);
r = await call('/api/adm/banco?disciplina=Geografia&pagina=2&so_pagina=1', { token: tAdm });
ok('so_pagina=1 vem sem resumo nem listas de filtro (só vira a página)', r.data.itens.length === 50 && r.data.professores.length === 0 && r.data.assuntos.length === 0 && r.data.resumo.situacao.length === 0 && r.data.total === 120);
r = await call('/api/adm/banco?disciplina=Geografia&assunto=Clima', { token: tAdm });
ok('Filtro reduz o total (40) e continua paginando', r.data.total === 40 && r.data.paginas === 1 && r.data.itens.length === 40);
r = await call('/api/adm/banco?disciplina=Geografia&pagina=1', { token: tAdm });
ok('O histórico de uso vem na questão da página que foi usada (e só nela)', r.data.itens[0].codigo === cGeo[0] && r.data.itens[0].usos.length === 1 && r.data.itens.filter(i => i.usos.length).length === 1, JSON.stringify(r.data.itens.filter(i => i.usos.length).map(i => i.codigo)));
r = await call('/api/adm/banco?disciplina=Literatura&situacao=aprovado', { token: tAdm });
ok('Lista curta: 1 página, total igual ao tamanho', r.data.total === 3 && r.data.paginas === 1 && r.data.itens.length === 3);

/* Tela: a disciplina vem primeiro; os outros filtros nascem desligados e há um filtro de subtema. */
const html = fs.readFileSync(REPO + 'atlas/admin-questoes.html', 'utf8');
ok('A tela tem "Escolha a disciplina" e o filtro de subtema', html.includes('<option value="">Escolha a disciplina</option>') && html.includes('id="f-subtema"'));
ok('Assunto e subtema nascem desligados e dependem do anterior', html.includes('id="f-assunto" aria-label="Assunto" disabled') && html.includes('id="f-subtema" aria-label="Subtema" disabled') && html.includes("DEPENDENTES={disciplina:['#f-professor','#f-assunto','#f-subtema'],assunto:['#f-subtema']}"));
// Questão do acervo sem classificação: o ADM corrige e salva sem classificar; para aprovar continua exigindo (02/12/2026)
ok('Editar: a classificação só é exigida para aprovar ou quando a questão já era classificada',
  html.includes("if(classifEdit&&(aprovar||jaClassificada)){const falta=classifEdit.faltando({semExigirSubtema:!aprovar})") &&
  html.includes('const jaClassificada=!!(current.dados&&current.dados.assunto);'));

for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length; console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(bad ? 1 : 0);
