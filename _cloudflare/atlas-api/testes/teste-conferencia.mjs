// Conferência do professor: a questão do acervo (sem classificação) passa por um professor
// antes de ir ao supervisor. A escrita pelo próprio professor não passa.
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/';   // prints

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
const env = { ATLAS_HOJE_TESTE: '2026-11-30', DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ...correio('segredo') };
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
ok('ADM, professores e supervisor entram', !!(tAdm && tAna && tBruno && tSup));

const CAT = { assunto: 'Relevo', bloom: 'Aplicar', dificuldade: 'Média', tags: ['teste', 'conferencia'] };
const Q = cmd => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'B' });

// 7 questões do acervo em Geografia e 2 em Sociologia (sem professor)
const codigos = [];
for (let n = 1; n <= 7; n++) {
  const r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q('Questão fictícia ' + n + ' do acervo'), avisos: n === 1 ? [{ onde: 'Imagem', problema: 'Conferir', sugestao: '', trecho: '' }] : [] } });
  codigos.push(r.data.item.codigo);
}
await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Sociologia', dados: Q('Questão fictícia de Sociologia') } });
// uma questão escrita por um professor (classificada): não entra na conferência
const rProf = await call('/api/itens', { method: 'POST', token: tAna, body: { dados: { ...Q('Questão fictícia escrita pela professora'), origem: 'autoral', dificuldade: 'Média', assunto: 'Relevo', bloom: 'Aplicar', tags: ['teste', 'automatico'] } } });
ok('Professora envia a questão dela normalmente', rProf.status === 200, JSON.stringify(rProf.data).slice(0, 120));

let r = await call('/api/adm/conferencia', { token: tAdm });
ok('ADM vê o que há para distribuir, por disciplina', r.status === 200 && r.data.disciplinas.Geografia.a_distribuir === 7 && r.data.disciplinas.Geografia.professores.length === 3, JSON.stringify(r.data.disciplinas.Geografia || {}).slice(0, 160));
ok('A questão escrita pela professora não entra na conferência', r.data.disciplinas.Geografia.a_distribuir === 7);
ok('Disciplina sem professor aparece, mas sem ninguém para dividir', r.data.disciplinas.Sociologia.a_distribuir === 1 && r.data.disciplinas.Sociologia.professores.length === 0);

r = await call('/api/supervisor/fila?situacao=analise', { token: tSup });
ok('Antes de distribuir, a questão do lote não aparece na fila do supervisor (09/12/2026)',
  r.status === 200 && !r.data.itens.some(i => codigos.includes(i.codigo)) && r.data.itens.some(i => i.codigo === rProf.data.item.codigo), JSON.stringify(r.data.itens?.map(i => i.codigo)));
{ const tSoc = await tok('sup.soc@grupoideal.com.br'); const rs = await call('/api/supervisor/fila?situacao=analise', { token: tSoc });
  ok('Disciplina sem professor (Sociologia): a questão do lote vai direto ao supervisor', rs.status === 200 && rs.data.itens.length === 1, JSON.stringify(rs.data).slice(0, 160)); }

// 16/12/2026: assunto sugerido automaticamente continua indo ao professor e conta como "classificar" até alguém confirmar
{
  const it = db.prepare('SELECT id, versao_atual, autor_id FROM itens WHERE codigo=?').get(codigos[0]);
  const original = db.prepare('SELECT dados FROM item_versoes WHERE item_id=? AND versao=?').get(it.id, it.versao_atual).dados;
  const quantas = async () => (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.a_distribuir;
  db.prepare("UPDATE item_versoes SET dados=json_set(dados,'$.assunto','Relevo','$.bloom','Aplicar') WHERE item_id=? AND versao=?").run(it.id, it.versao_atual);
  ok('Assunto preenchido por gente sai da distribuição (como antes)', await quantas() === 6);
  db.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'assunto_sugerido', ?, json_object('versao', ?))").run(it.autor_id, it.id, it.versao_atual);
  ok('Assunto só sugerido continua na distribuição', await quantas() === 7);
  const sup = await call('/api/supervisor/itens/' + codigos[0] + '/decisao', { method: 'POST', token: tSup, body: { decisao: 'aprovar', motivo: '', versao: it.versao_atual } });
  ok('Supervisor não aprova assunto só sugerido', sup.status === 409 && /Classifique/.test(sup.data.error || ''), sup.status + ' ' + sup.data.error);
  const ana = db.prepare("SELECT id FROM usuarios WHERE email='ana.geo@grupoideal.com.br'").get().id;
  const novaVersao = autor => {
    db.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT item_id, versao+1, dados, ? FROM item_versoes WHERE item_id=? ORDER BY versao DESC LIMIT 1').run(autor, it.id);
    db.prepare('UPDATE itens SET versao_atual=versao_atual+1 WHERE id=?').run(it.id);
  };
  novaVersao(it.autor_id); ok('Correção do ADM não confirma a sugestão', await quantas() === 7);
  novaVersao(ana); ok('O professor salvou: a sugestão está confirmada', await quantas() === 6);
  novaVersao(it.autor_id); ok('Correção do ADM depois disso não desfaz a confirmação', await quantas() === 6);
  db.prepare('DELETE FROM item_versoes WHERE item_id=? AND versao>?').run(it.id, it.versao_atual);
  db.prepare("DELETE FROM eventos WHERE item_id=? AND acao='assunto_sugerido'").run(it.id);
  db.prepare('UPDATE item_versoes SET dados=? WHERE item_id=? AND versao=?').run(original, it.id, it.versao_atual);
  db.prepare('UPDATE itens SET versao_atual=? WHERE id=?').run(it.versao_atual, it.id);
}

r = await call('/api/adm/conferencia/previa', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
ok('Prévia divide em roda, o mais parelho possível', r.status === 200 && r.data.divisao.map(p => p.questoes).sort().join(',') === '2,2,3', JSON.stringify(r.data.divisao));

r = await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Sociologia' } });
ok('Sem professor, distribuir é recusado', r.status === 400, r.status);
r = await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
ok('ADM distribui as 7 questões', r.status === 200 && r.data.distribuidas === 7, JSON.stringify(r.data));
ok('Distribuir devolve como ficou: quanto cada um recebeu agora e quanto tem esperando',
  r.data.divisao?.length === 3 && r.data.divisao.map(p => p.agora).sort().join(',') === '2,2,3' && r.data.divisao.every(p => p.esperando === p.agora), JSON.stringify(r.data.divisao));
{
  const a = await call('/api/adm/conferencia/andamento', { token: tAdm });
  const geo = a.data?.disciplinas?.find(x => x.disciplina === 'Geografia');
  ok('Andamento: por disciplina e por professor, quanto recebeu, conferiu e falta', a.status === 200 && geo && geo.recebeu === 7 && geo.conferiu === 0 && geo.esperando === 7 &&
    geo.professores.length === 3 && geo.professores.every(p => p.recebeu === p.esperando && typeof p.nome === 'string'), JSON.stringify(geo || a.data).slice(0, 220));
  const semLogin = await call('/api/adm/conferencia/andamento', {});
  ok('Andamento: sem login do ADM é recusado', semLogin.status === 401 || semLogin.status === 403, semLogin.status);
}
{
  const porProf = db.prepare('SELECT professor_id, COUNT(*) n FROM conferencias GROUP BY professor_id').all();
  ok('Cada professor recebe a sua parte', porProf.length === 3 && porProf.map(p => p.n).sort().join(',') === '2,2,3', JSON.stringify(porProf));
}

r = await call('/api/supervisor/fila?situacao=analise', { token: tSup });
ok('Enquanto está com o professor, a questão não aparece na fila do supervisor',
  !r.data.itens.some(i => codigos.includes(i.codigo)) && r.data.itens.some(i => i.codigo === rProf.data.item.codigo), JSON.stringify(r.data.itens.map(i => i.codigo)));

{ // trava (30/12): sem nada esperando e com a distribuição travada, o professor não recebe questão nova
  const antes = db.prepare('SELECT * FROM conferencias').all();
  db.exec('DELETE FROM conferencias');
  env.ATLAS_DISTRIBUICAO = '0';
  r = await call('/api/itens/conferir', { token: tAna });
  ok('trava: professor não recebe questão', r.status === 200 && r.data.itens.length === 0 && db.prepare('SELECT COUNT(*) n FROM conferencias').get().n === 0, JSON.stringify(r.data).slice(0, 150));
  const d = await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
  ok('trava: distribuição pelo ADM também é recusada', d.status === 409, d.status);
  delete env.ATLAS_DISTRIBUICAO;
  const cols = Object.keys(antes[0]);
  for (const l of antes) db.prepare('INSERT INTO conferencias (' + cols.join() + ') VALUES (' + cols.map(() => '?').join() + ')').run(...cols.map(c => l[c]));
}
r = await call('/api/itens/conferir', { token: tAna });
// 16/12/2026: a fila do professor não é mais mostrada a ele (vem só a próxima questão); o teste lê a fila no banco
const filaNoBanco = email => db.prepare("SELECT i.codigo FROM conferencias c JOIN itens i ON i.id=c.item_id JOIN usuarios u ON u.id=c.professor_id WHERE u.email=? AND c.estado='esperando' AND i.situacao='analise' ORDER BY i.id").all(email).map(x => x.codigo);
const filaDaAna = () => filaNoBanco('ana.geo@grupoideal.com.br');
const daAna = filaDaAna();
ok('A professora recebe o bloco dela (até 10), na ordem da fila, sem contagem', r.status === 200 && daAna.length >= 2 && daAna.every(c => codigos.includes(c)) && r.data.itens.length === daAna.length && r.data.itens.length <= 10 && Object.keys(r.data).sort().join() === 'itens,ok,progresso', JSON.stringify(r.data));
ok('Sem CH na disciplina inteira: a barra começa vazia e nenhum número vai à tela', r.data.progresso.avanco === 0 && r.data.progresso.completo === false && !('cota' in r.data.progresso) && !('feitas' in r.data.progresso), JSON.stringify(r.data.progresso));
ok('Cada questão traz o resumo e quantos avisos tem', r.data.itens.every(i => typeof i.comando === 'string' && typeof i.avisos === 'number'));

r = await call('/api/itens/' + daAna[0], { token: tAna });
ok('A professora abre a questão da conferência dela', r.status === 200 && r.data.item.em_conferencia === true, r.status);
r = await call('/api/itens/' + daAna[0], { token: tBruno });
ok('Outro professor não abre essa questão', r.status === 404, r.status);

r = await call('/api/itens/conferir/' + daAna[0], { method: 'POST', token: tAna, body: { estado: 'conferida' } });
ok('"Está certa" sem catalogar é recusado', r.status === 400 && /[Cc]atalogue/.test(r.data.error || ''), r.status + ' ' + (r.data.error || ''));
r = await call('/api/itens/conferir/' + daAna[0], { method: 'POST', token: tAna, body: { estado: 'conferida', dados: { ...CAT, assunto: '', tags: [] } } });
ok('"Está certa" sem assunto é recusado', r.status === 400 && /[Cc]atalogue/.test(r.data.error || ''), r.status + ' ' + (r.data.error || ''));
r = await call('/api/itens/conferir/' + daAna[0], { method: 'POST', token: tAna, body: { estado: 'conferida', dados: CAT } });
ok('"Está certa" com a catalogação marca a conferência', r.status === 200 && r.data.item.estado === 'conferida', JSON.stringify(r.data));
{
  const d = JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(daAna[0]).dados);
  ok('A catalogação do professor fica gravada na questão', d.assunto === 'Relevo' && d.bloom === 'Aplicar' && d.dificuldade === '' && (d.tags || []).length === 2, JSON.stringify([d.assunto, d.bloom, d.dificuldade, d.tags]));
}
r = await call('/api/itens/conferir/' + daAna[0], { method: 'POST', token: tAna, body: { estado: 'conferida', dados: CAT } });
ok('Não dá para conferir duas vezes', r.status === 409, r.status);
r = await call('/api/itens/conferir/' + daAna[1], { method: 'POST', token: tAna, body: { estado: 'descarte' } });
ok('Pedir descarte sem motivo é recusado', r.status === 400, r.status);
r = await call('/api/itens/conferir/' + daAna[1], { method: 'POST', token: tAna, body: { estado: 'descarte', motivo: 'O gabarito não fecha com o texto.' } });
ok('Pedido de descarte é guardado com o motivo', r.status === 200 && db.prepare('SELECT estado, motivo FROM conferencias c JOIN itens i ON i.id=c.item_id WHERE i.codigo=?').get(daAna[1]).motivo.includes('gabarito'), JSON.stringify(r.data));
ok('A questão NÃO é descartada pelo professor', db.prepare('SELECT situacao FROM itens WHERE codigo=?').get(daAna[1]).situacao === 'analise');

r = await call('/api/itens/conferir/' + daAna[0], { method: 'POST', token: tBruno, body: { estado: 'conferida', dados: CAT } });
ok('Um professor não confere a questão do outro', r.status === 404, r.status);

// corrigir e mandar
const terceira = (await call('/api/itens/conferir', { token: tAna })).data.itens.find(i => i.estado === 'esperando');
if (terceira) {
  r = await call('/api/itens/conferir/' + terceira.codigo, { method: 'POST', token: tAna, body: { estado: 'conferida', dados: { ...Q('Enunciado corrigido pela professora'), gabarito: 'D', ...CAT } } });
  ok('"Corrigir e mandar" grava uma versão nova e conclui a conferência', r.status === 200 &&
    db.prepare('SELECT versao_atual FROM itens WHERE codigo=?').get(terceira.codigo).versao_atual === 2 &&
    JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(terceira.codigo).dados).gabarito === 'D', JSON.stringify(r.data));
  ok('A correção do professor leva junto a catalogação dele', JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(terceira.codigo).dados).assunto === 'Relevo');
  const quarta = (await call('/api/itens/conferir', { token: tAna })).data.itens.find(i => i.estado === 'esperando');
  if (quarta) {
    r = await call('/api/itens/conferir/' + quarta.codigo, { method: 'POST', token: tAna, body: { estado: 'conferida', dados: { ...Q('Outra corrigida'), gabarito: 'A' } } });
    ok('"Corrigir e mandar" sem catalogar é recusado', r.status === 400 && /[Cc]atalogue/.test(r.data.error || ''), r.status + ' ' + (r.data.error || ''));
  }
}

r = await call('/api/supervisor/fila?situacao=analise', { token: tSup });
const naFila = r.data.itens.filter(i => codigos.includes(i.codigo));
ok('Depois de conferida, a questão aparece para o supervisor', naFila.length >= 2, JSON.stringify(naFila.map(i => [i.codigo, i.conferencia_estado])));
ok('O supervisor vê quem conferiu e o que achou', naFila.some(i => i.conferencia_estado === 'conferida' && i.conferida_por === 'Ana Geo') && naFila.some(i => i.conferencia_estado === 'descarte' && (i.conferencia_motivo || '').includes('gabarito')), JSON.stringify(naFila.map(i => [i.codigo, i.conferencia_estado, i.conferida_por])));

// 07/12/2026: a questão nova vai para quem tem MENOS esperando (a fila desequilibrada se corrige sozinha)
{ const guarda = db.prepare("SELECT c.item_id, c.professor_id FROM conferencias c JOIN itens i ON i.id = c.item_id WHERE i.disciplina = 'Geografia' AND c.estado = 'esperando'").all();
  const idAna = db.prepare("SELECT id FROM usuarios WHERE nome='Ana Geo'").get().id;
  db.prepare("UPDATE conferencias SET professor_id = ? WHERE estado = 'esperando' AND item_id IN (SELECT id FROM itens WHERE disciplina = 'Geografia')").run(idAna);
  for (let n = 0; n < 4; n++) await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q('Questão fictícia extra ' + n + ' para a fila') } });
  const rr = await call('/api/adm/conferencia/previa', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
  const daAnaAgora = (rr.data.divisao || []).find(p => p.id === idAna);
  ok('Distribuição: quem tem a fila maior não recebe as novas', rr.status === 200 && daAnaAgora && daAnaAgora.questoes === 0 && rr.data.questoes >= 1 && guarda.length >= 1, JSON.stringify(rr.data));
  for (const g of guarda) db.prepare("UPDATE conferencias SET professor_id = ? WHERE item_id = ?").run(g.professor_id, g.item_id); }
// 07/12/2026: o relatório de produtividade mostra a conferência de cada professor
{ const idAna = db.prepare("SELECT id FROM usuarios WHERE nome='Ana Geo'").get().id;
  const esp = db.prepare("SELECT estado, COUNT(*) n FROM conferencias WHERE professor_id=? GROUP BY estado").all(idAna).reduce((o, x) => (o[x.estado] = x.n, o), {});
  let rr = await call('/api/adm/relatorio?recorte=disciplina&valor=Geografia', { token: tAdm });
  const la = rr.data.linhas.find(l => l.id === idAna);
  ok('Relatório: conta a fila e as conferidas de cada professor', la && la.conf_esperando === (esp.esperando || 0) && la.conf_conferida === (esp.conferida || 0) && la.conf_descarte === (esp.descarte || 0) && rr.data.totais.conf_conferida >= la.conf_conferida, JSON.stringify([la && [la.conf_esperando, la.conf_conferida, la.conf_descarte], esp]));
  rr = await call('/api/adm/relatorio/conferencias?professor=' + idAna, { token: tAdm });
  ok('Relatório: a lista das questões do professor, com o estado', rr.status === 200 && rr.data.itens.length === Object.values(esp).reduce((s, n) => s + n, 0) && rr.data.itens.every(i => i.codigo && i.estado && 'assunto' in i), JSON.stringify(rr.data).slice(0, 200));
  rr = await call('/api/adm/relatorio/conferencias?professor=' + idAna, { token: tSup });
  ok('Relatório: só o ADM vê a lista', rr.status === 401 || rr.status === 403, rr.status); }
r = await call('/api/adm/conferencia/professor/' + db.prepare("SELECT id FROM usuarios WHERE nome='Bruno Geo'").get().id, { method: 'DELETE', token: tAdm });
ok('ADM devolve à fila a parte de quem não vai conferir', r.status === 200 && r.data.devolvidas >= 1, JSON.stringify(r.data));
r = await call('/api/adm/conferencia', { token: tAdm });
ok('O que foi devolvido volta a esperar distribuição', r.data.disciplinas.Geografia.a_distribuir >= 1, JSON.stringify(r.data.disciplinas.Geografia));

// 09/12/2026: divisão proporcional à CH (aulas por semana); sem CH = média da disciplina
{ db.exec("INSERT INTO usuarios (nome, email, disciplina, papel, ativo, digitador, carga_horaria) VALUES " +
    "('Fil Trinta', 'fil.trinta@grupoideal.com.br', 'Filosofia', 'professor', 1, 0, 30), " +
    "('Fil Dez', 'fil.dez@grupoideal.com.br', 'Filosofia', 'professor', 1, 0, 10), " +
    "('Fil Sem CH', 'fil.semch@grupoideal.com.br', 'Filosofia', 'professor', 1, 0, NULL)");
  const PAL = ['Sócrates', 'Platão', 'Aristóteles', 'Descartes', 'Kant', 'Hegel', 'Nietzsche', 'Sartre', 'Hume', 'Locke', 'Rousseau', 'Espinosa', 'Pascal', 'Agostinho', 'Tomás', 'Bacon', 'Hobbes', 'Leibniz', 'Marx', 'Comte'];
  for (let n = 0; n < 12; n++) {
    const w = k => PAL[(n * 5 + k) % PAL.length] + ' ' + (n * 7 + k) + ' ' + ['ética', 'lógica', 'estética', 'política', 'metafísica'][k];
    const dados = { etapa: 'em', comando: '<p>Pergunta inédita número ' + n + ' sobre ' + PAL[n] + ' e o tema ' + w(0) + '</p>', 'alt-a': '<p>' + w(0) + '</p>', 'alt-b': '<p>' + w(1) + '</p>', 'alt-c': '<p>' + w(2) + '</p>', 'alt-d': '<p>' + w(3) + '</p>', 'alt-e': '<p>' + w(4) + '</p>', gabarito: 'A' };
    const e = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Filosofia', dados } });
    if (e.status !== 200) console.log('envio Filosofia', n, e.status, JSON.stringify(e.data).slice(0, 120));
  }
  const lista = (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Filosofia;
  const semCh = lista.professores.find(p => p.nome === 'Fil Sem CH');
  ok('Tela Distribuir recebe a CH de cada professor; sem CH entra com a média (20)', lista.professores.length === 3 && semCh && semCh.ch === null && semCh.peso === 20 && lista.professores.find(p => p.nome === 'Fil Trinta').ch === 30, JSON.stringify(lista.professores));
  const rr = await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Filosofia' } });
  const q = nome => (rr.data.divisao || []).find(p => p.nome === nome)?.agora;
  ok('Distribuição proporcional à CH: 12 questões com CH 30, 10 e média 20 = 6, 2 e 4', rr.status === 200 && q('Fil Trinta') === 6 && q('Fil Dez') === 2 && q('Fil Sem CH') === 4, JSON.stringify(rr.data).slice(0, 400) + ' a_distribuir=' + lista.a_distribuir);
  ok('"Como ficou" traz a CH de cada um', (rr.data.divisao || []).every(p => 'ch' in p && 'peso' in p)); }

// ---- o professor que sai da escola devolve a fila dele ----
{
  const idCarla = db.prepare("SELECT id FROM usuarios WHERE nome='Carla Geo'").get().id;
  const antes = (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.a_distribuir;
  const comCarla = db.prepare("SELECT COUNT(*) n FROM conferencias WHERE professor_id = ? AND estado = 'esperando'").get(idCarla).n;
  ok('Carla ainda tem questões esperando', comCarla >= 1, comCarla);
  r = await call('/api/adm/pessoas/' + idCarla, { method: 'PUT', token: tAdm, body: { ativo: false } });
  ok('ADM desativa a professora que não continua', r.status === 200, r.status);
  ok('O que ela não conferiu volta sozinho para a fila de distribuição',
    (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.a_distribuir === antes + comCarla);
  ok('Ela some da lista de quem recebe questão',
    !(await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.professores.some(p => p.id === idCarla));
  r = await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
  ok('O ADM redistribui essas questões entre quem ficou', r.status === 200 && r.data.distribuidas === antes + comCarla, JSON.stringify(r.data));
  ok('Nenhuma questão fica com quem saiu',
    db.prepare("SELECT COUNT(*) n FROM conferencias WHERE professor_id = ? AND estado = 'esperando'").get(idCarla).n === 0);
}
{
  // quem muda de disciplina também devolve o que não conferiu
  const idBruno = db.prepare("SELECT id FROM usuarios WHERE nome='Bruno Geo'").get().id;
  const comBruno = db.prepare("SELECT COUNT(*) n FROM conferencias WHERE professor_id = ? AND estado = 'esperando'").get(idBruno).n;
  const antes = (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.a_distribuir;
  r = await call('/api/adm/pessoas/' + idBruno, { method: 'PUT', token: tAdm, body: { banco: { tipo: 'professor', disciplina: 'História' } } });
  ok('Quem muda de disciplina devolve o que não conferiu', r.status === 200 &&
    (await call('/api/adm/conferencia', { token: tAdm })).data.disciplinas.Geografia.a_distribuir === antes + comBruno, r.status);
}

r = await call('/api/itens/conferir', { token: tSup });
ok('Supervisor não usa a tela de conferência', r.status === 403, r.status);
r = await call('/api/adm/conferencia', { token: tAna });
ok('Professora não entra na tela do ADM', r.status === 401 || r.status === 403, r.status);

// o expoente escrito no editor (cm², H₂O) tem de chegar inteiro ao banco
{
  const comSup = { ...Q('Uma área de 2916 cm<sup>2</sup> e um copo de H<sub>2</sub>O'), origem: 'autoral',
                   dificuldade: 'Média', assunto: 'Áreas', bloom: 'Aplicar', tags: ['teste', 'automatico'] };
  const envio = await call('/api/itens', { method: 'POST', token: tAna, body: { dados: comSup } });
  const guardado = db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(envio.data.item.codigo);
  ok('O sobrescrito e o subscrito chegam inteiros ao banco',
    envio.status === 200 && JSON.parse(guardado.dados).comando.includes('<sup>2</sup>') && JSON.parse(guardado.dados).comando.includes('<sub>2</sub>'),
    JSON.parse(guardado.dados).comando.slice(0, 90));
}

// catálogo de Geografia revisto pelos professores (30/11/2026)
{
  const todas = JSON.parse(fs.readFileSync(REPO + 'atlas/catalogo-assuntos.json', 'utf8')).disciplines, cat = todas.Geografia;
  // lista unificada (16/12/2026): cada assunto em um lugar só
  ok('Geografia: física e meio ambiente têm um lugar só',
    !!cat['Geografia Física']['Biogeografia']['Biomas do Brasil'] && !!cat['Geografia Física']['Geomorfologia'] &&
    !!cat['Meio Ambiente'] && !cat['Brasil']['Física'] && !cat['Geral']['Física'] && !!cat['Geral']['Econômica']['Modos de Produção']);
  ok('Geografia: Mercosul no Brasil e sem Temática', !!cat['Brasil']['Econômica']['Mercosul'] && !cat['Geral']['Temática']);
  ok('Matemática: 28 temas, sem os nomes em dobro', Object.keys(todas['Matemática']).length === 28 &&
    !!todas['Matemática']['Matemática Financeira']['Porcentagem'] && !todas['Matemática']['Médias'] && !todas['Matemática']['Logarítmos']);
  const fundo = n => Object.keys(n).length ? 1 + Math.max(...Object.values(n).map(fundo)) : 0;
  ok('Nenhuma disciplina passa dos 4 níveis do formulário', Object.values(todas).every(d => fundo(d) <= 4));
  ok('O catálogo é buscado com a versão da página (senão o navegador serve a árvore velha)',
    fs.readFileSync(REPO + 'atlas/atlas-classificacao.js', 'utf8').includes("comVersao('catalogo-assuntos.json')") &&
    fs.readFileSync(REPO + 'atlas/professor.html', 'utf8').includes("catalogo-assuntos.json?v="));
}

// telas
const prof = fs.readFileSync(REPO + 'atlas/professor-conferir.html', 'utf8');
ok('Tela do professor tem os quatro caminhos', ['b-certa', 'b-corrigir', 'b-problema', 'b-descarte'].every(id => prof.includes(id)));
ok('Tela do professor pede o motivo na própria página, sem caixa do navegador', prof.includes('motivo-texto') && !/\b(alert|confirm|prompt)\(/.test(prof));
ok('Tela do professor diz que só o supervisor descarta', prof.includes('Só o professor revisor descarta'));
ok('Tela do professor tem a catalogação obrigatória', prof.includes('cl-classif') && prof.includes('tags-conf') && prof.includes('atlas-classificacao.js') && prof.includes('atlas-tags.js'));
const adm = fs.readFileSync(REPO + 'atlas/admin-conferir.html', 'utf8');
ok('Tela do ADM explica a divisão por CH e a regra da classificação', adm.includes('proporcional à CH') && adm.includes('sem classificação'));
ok('Tela do ADM (18/12/2026): explica a fila automática e a cota do mês', adm.includes('fila é <strong>automática</strong>') && adm.includes('cota do mês') && adm.includes('CH 0 fica fora'));
ok('Tela do ADM (18/12/2026): não distribui mais pelo botão da linha', !adm.includes("b.addEventListener('click',()=>distribuir(nome,b))") && adm.includes('fila automática'));
ok('Tela do ADM tem a aba "Andamento dos professores" (recebeu, conferiu, faltam)', adm.includes('id="aba-and"') && adm.includes('/api/adm/conferencia/andamento') && adm.includes('<th>Recebeu</th><th>Conferiu</th><th>Faltam</th>'));
ok('Menu do professor leva à conferência', fs.readFileSync(REPO + 'atlas/professor.html', 'utf8').includes('professor-conferir.html'));
ok('Painel do ADM leva à distribuição', fs.readFileSync(REPO + 'atlas/adm/index.html', 'utf8').includes('admin-conferir.html'));


// ===== navegador: a tela do professor com a catalogação obrigatória =====
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const request = new Request('https://atlas-api.test' + req.url, { method: req.method, headers: req.headers,
    body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks) });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(8789);
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 950 } });
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route => {
  const f = new URL(route.request().url()).pathname.replace('/atlas/', '') || 'index.html';
  const p = REPO + 'atlas/' + f;
  if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
  route.fulfill({ status: 200, contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript'
    : f.endsWith('.json') ? 'application/json' : f.endsWith('.css') ? 'text/css' : 'image/png', body: fs.readFileSync(p) });
});
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => {
  const u = route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev', 'http://localhost:8789');
  const resp = await route.fetch({ url: u, headers: { ...route.request().headers(), origin: ORIGIN } });
  route.fulfill({ response: resp });
});
const page = await ctx.newPage();
const errosJs = []; page.on('pageerror', e => errosJs.push(e.message));
const caixas = []; page.on('dialog', d => { caixas.push(d.message()); d.dismiss(); });
db.exec('DELETE FROM login_rate_limits');
await page.goto('https://atlas.provasideal.com.br/atlas/');
await page.click('[data-role="Professor"]');
await page.fill('#email', 'ana.geo@grupoideal.com.br');
await page.click('#loginButton');
await page.waitForSelector('#code-step:not([hidden])');
await page.fill('#code', ultimoCodigo());
await page.click('#verifyButton');
await page.waitForURL(/professor\.html/);
await page.goto('https://atlas.provasideal.com.br/atlas/professor-conferir.html');
await page.waitForSelector('#lista .prox', { timeout: 15000 });
if (process.env.ATLAS_PRINTS) await page.screenshot({ path: process.env.ATLAS_PRINTS + '/professor-catalogar.png' });
{ // 18/12/2026: barra do mês sem números e bloco de até 10 questões
  const tela = await page.textContent('#lista-view');
  ok('Tela do professor: barra do mês, sem máximo nem números', /Seu avanço neste mês/.test(tela) && await page.locator('#pr-fill').count() === 1 && !/Máximo|por semana|já conferidas|esperando você|faltam/i.test(tela), tela.replace(/\s+/g, ' ').slice(0, 400));
  ok('Tela do professor: bloco de até 10, sem filtros nem total', (await page.locator('#lista .prox').count()) >= 1 && (await page.locator('#lista .prox').count()) <= 10 && !(await page.$('#avanco, #filtros, .lista-tab, #badge-n')));
}
await page.locator('#b-proxima').first().click();
await page.waitForSelector('#ver-view:not([hidden])');
await page.waitForSelector('#cl-assunto', { timeout: 15000 });
ok('Tela: a conferência mostra os campos de catalogação', await page.isVisible('#cl-assunto') && await page.isVisible('#tags-conf-caixa, #tags-conf'));
await page.click('#b-certa');
await page.waitForTimeout(400);
ok('Tela: "Está certa" sem catalogar avisa e não envia', /assunto|catalog/i.test(await page.textContent('#catalogo-erro')) && await page.isVisible('#ver-view'), await page.textContent('#catalogo-erro'));
await page.selectOption('#cl-assunto', { index: 1 });
await page.waitForTimeout(300);
for (const id of ['#cl-subtema', '#cl-nivel4', '#cl-nivel5']) {
  const n = await page.locator(id).count();
  if (n && await page.isVisible(id) && (await page.locator(id + ' option').count()) > 1) { await page.selectOption(id, { index: 1 }); await page.waitForTimeout(200); }
}
await page.selectOption('#cl-bloom', { index: 1 });
await page.fill('#tags-conf', 'litoral');
await page.keyboard.press('Enter');
await page.fill('#tags-conf', 'mapa');
await page.keyboard.press('Enter');
await page.screenshot({ path: S + 'shot-conferir-catalogo.png', fullPage: true });
await page.click('#b-certa');
await page.waitForSelector('#lista-view:not([hidden])', { timeout: 15000 });
ok('Tela: com a catalogação preenchida a questão vai ao supervisor', /enviada ao professor revisor/i.test(await page.textContent('#notice')), await page.textContent('#notice'));
{
  const d = db.prepare("SELECT v.dados FROM conferencias c JOIN itens i ON i.id=c.item_id JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE c.estado='conferida' ORDER BY c.respondido_em DESC LIMIT 1").get();
  const j = JSON.parse(d.dados);
  ok('Tela: a catalogação escolhida foi gravada', !!(j.assunto && j.bloom && !j.dificuldade && (j.tags || []).length >= 2), JSON.stringify([j.assunto, j.bloom, j.dificuldade, j.tags]));
}
// 16/12/2026: questão descartada depois de distribuída não fica na fila do professor; o erro do envio aparece ao lado dos botões.
{
  // mais 6 questões do acervo, para a professora ter fila de novo
  for (let n = 1; n <= 6; n++) await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q('Questão fictícia extra ' + n + ' para o caso das descartadas') } });
  await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
  const esperando = filaDaAna();
  if (esperando.length >= 2) {
    const [cDesc, cSql] = esperando;
    const itDesc = db.prepare('SELECT versao_atual FROM itens WHERE codigo=?').get(cDesc);
    const rd = await call('/api/supervisor/itens/' + cDesc + '/decisao', { method: 'POST', token: tSup, body: { decisao: 'descartar', motivo: 'Questão repetida no acervo.', versao: itDesc.versao_atual } });
    ok('Supervisor descarta uma questão que estava com o professor', rd.status === 200, rd.status + ' ' + JSON.stringify(rd.data).slice(0, 120));
    ok('O descarte tira a questão da fila de conferência', !db.prepare('SELECT 1 FROM conferencias c JOIN itens i ON i.id=c.item_id WHERE i.codigo=?').get(cDesc));
    db.prepare("UPDATE itens SET situacao='descartado' WHERE codigo=?").run(cSql);   // descarte feito por fora (script/ADM)
    const lista = (await call('/api/itens/conferir', { token: tAna })).data;
    ok('Questão descartada por fora (ainda em conferencias) não aparece na lista nem na contagem do professor',
      !lista.itens.some(i => i.codigo === cSql) && filaDaAna().length === esperando.length - 2 && lista.itens[0]?.codigo !== cDesc, JSON.stringify(lista));
    await page.goto('https://atlas.provasideal.com.br/atlas/professor-conferir.html');
    await page.waitForSelector('#lista .prox, #lista .empty', { timeout: 15000 });
    ok('Tela: a lista do professor não traz a questão descartada', !(await page.textContent('#lista')).includes(cSql));
    // abre uma esperando, a questão sai da análise enquanto ele cataloga, e o envio avisa em vez de ficar mudo
    const cMudo = esperando.find(c => c !== cDesc && c !== cSql);
    if (cMudo) {
      await page.evaluate(c => abrir(c), cMudo);
      await page.waitForSelector('#cl-assunto', { timeout: 15000 });
      await page.selectOption('#cl-assunto', { index: 1 }); await page.waitForTimeout(300);
      if (await page.isVisible('#cl-subtema') && (await page.locator('#cl-subtema option').count()) > 1) await page.selectOption('#cl-subtema', { index: 1 });
      await page.selectOption('#cl-bloom', { index: 1 });
      await page.fill('#tags-conf', 'teste'); await page.keyboard.press('Enter');
      db.prepare("UPDATE itens SET situacao='descartado' WHERE codigo=?").run(cMudo);
      await page.click('#b-certa');
      await page.waitForSelector('#lista-view:not([hidden])', { timeout: 15000 });
      ok('Tela: envio de questão que saiu da análise volta à lista com o aviso, em vez de ficar mudo', /saiu da (sua fila|análise)/i.test(await page.textContent('#notice')), await page.textContent('#notice'));
      db.prepare("UPDATE itens SET situacao='analise' WHERE codigo=?").run(cMudo);
      db.prepare("UPDATE itens SET situacao='analise' WHERE codigo=?").run(cSql);
      await page.goto('https://atlas.provasideal.com.br/atlas/professor-conferir.html');
      await page.waitForSelector('#lista .prox', { timeout: 15000 });
    }
    ok('Tela: há um lugar para o erro ao lado dos botões', prof.includes('id="acoes-erro"') && prof.includes("$('#acoes-erro').textContent=erro"));
    // aprovação pelo ADM com a questão esperando: some da lista e "Tem problema" dá 409
    const cApr = (await call('/api/itens/conferir', { token: tAna })).data.itens.find(i => i.estado === 'esperando');
    if (cApr) {
      const it = (await call('/api/itens/' + cApr.codigo, { token: tAna })).data.item;
      const ra = await call('/api/adm/itens/' + cApr.codigo, { method: 'PUT', token: tAdm, body: { versao: it.versao_atual, aprovar: true, dados: { ...it.dados, assunto: 'Relevo', bloom: 'Aplicar', dificuldade: 'Média', tags: ['teste'], gabarito: 'B' } } });
      ok('ADM aprova uma questão que estava com a professora', ra.status === 200, ra.status + ' ' + JSON.stringify(ra.data).slice(0, 120));
      const rp = await call('/api/itens/conferir/' + cApr.codigo, { method: 'POST', token: tAna, body: { estado: 'problema', motivo: 'Texto confuso.' } });
      ok('"Tem problema" numa questão que saiu da análise é recusado (409)', rp.status === 409, rp.status + ' ' + (rp.data?.error || ''));
      const l2 = (await call('/api/itens/conferir', { token: tAna })).data;
      ok('A questão aprovada pelo ADM some da lista e da contagem', !l2.itens.some(i => i.codigo === cApr.codigo), JSON.stringify(l2));
      const rel = await call('/api/adm/relatorio/conferencias?professor=' + db.prepare("SELECT id FROM usuarios WHERE email='ana.geo@grupoideal.com.br'").get().id, { token: tAdm });
      ok('Relatório do professor também não traz a questão esperando que saiu da análise', rel.status === 200 && !rel.data.itens.some(i => i.codigo === cApr.codigo && i.estado === 'esperando'), rel.status);
    }
    // repõe fila para os casos seguintes (a aprovação consumiu uma esperando)
    for (let n = 1; n <= 3; n++) await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia', dados: Q('Questão fictícia reposta ' + n) } });
    await call('/api/adm/conferencia/distribuir', { method: 'POST', token: tAdm, body: { disciplina: 'Geografia' } });
    await page.goto('https://atlas.provasideal.com.br/atlas/professor-conferir.html');
    await page.waitForSelector('#lista .prox', { timeout: 15000 });
  } else ok('Caso das descartadas: faltaram questões esperando para o teste', false, esperando.length);
}
// 12/12/2026: "Não é da minha disciplina" na conferência do professor
if (await page.locator('#b-proxima').count()) {
  await page.locator('#b-proxima').first().click();
  await page.waitForSelector('#ver-view:not([hidden])');
  const codDev = await page.evaluate(() => ATUAL.codigo);
  await page.click('#b-devolver');
  ok('Tela: "Não é da minha disciplina" pede confirmação e oferece a sugestão', await page.isVisible('#q-devolver') && (await page.textContent('#devolver-disc')) === 'Geografia' && !(await page.$$eval('#devolver-sugestao option', os => os.some(o => o.value === 'Geografia'))));
  await page.selectOption('#devolver-sugestao', 'História');
  if (process.env.ATLAS_PRINTS) await page.screenshot({ path: process.env.ATLAS_PRINTS + '/professor-devolver.png', fullPage: true });
  await page.screenshot({ path: S + 'shot-professor-devolver.png', fullPage: true });
  await page.click('#devolver-ok');
  await page.waitForSelector('#lista-view:not([hidden])', { timeout: 15000 });
  ok('Tela: devolvida, volta à lista e a questão fica sem disciplina', /devolvida ao ADM/.test(await page.textContent('#notice')) && db.prepare('SELECT disciplina d FROM itens WHERE codigo=?').get(codDev).d === 'Sem disciplina', await page.textContent('#notice'));
} else ok('Tela: sobrou questão para testar a devolução', false);
ok('Tela: nenhuma caixa do navegador (confirm/alert)', caixas.length === 0, caixas.join(' | '));
// 07/12/2026: relatório de produtividade com a conferência; Enviar questões com o lote em aba própria
const foto = async nome => { if (process.env.ATLAS_PRINTS) await page.screenshot({ path: process.env.ATLAS_PRINTS + '/' + nome + '.png', fullPage: true }); };
await page.goto('https://atlas.provasideal.com.br/atlas/admin-relatorio.html?ano='+new Date().getFullYear()); await page.evaluate(t => sessionStorage.setItem('atlas_adm_token', t), tAdm); await page.reload();
await page.waitForSelector('table.rel');   // o relatório inicial (todas as disciplinas) termina antes de pedir outro; senão ele chega depois e cobre o de Geografia
await page.waitForSelector('#cm-tabela table.cm');
await page.selectOption('#f-recorte', 'disciplina'); await page.selectOption('#f-valor', 'Geografia'); await page.click('#f-gerar');
await page.waitForFunction(() => /Geografia/.test(document.querySelector('#rel-titulo')?.textContent || '') && document.querySelector('table.rel'));
ok('Tela Relatório: colunas da conferência', (await page.textContent('table.rel thead')).includes('Na fila p/ conferir') && (await page.textContent('table.rel thead')).includes('Conferidas'));
await page.locator('table.rel tr', { hasText: 'Ana Geo' }).locator('button.conf-num').first().click();
await page.waitForSelector('#conf-det .conf-lista tbody tr');
ok('Tela Relatório: o número abre a lista das questões do professor', (await page.textContent('#conf-det h4')).includes('Ana Geo') && (await page.$$('#conf-det .conf-lista tbody tr')).length >= 1, await page.textContent('#conf-det'));
await foto('relatorio-conferencia');
await page.goto('https://atlas.provasideal.com.br/atlas/admin-enviar.html'); await page.waitForSelector('.abas-envio a.on');
ok('Tela Enviar: abas "Uma questão por vez" e "Lote de provas antigas"', (await page.textContent('.abas-envio a.on')) === 'Uma questão por vez' && await page.isVisible('.abas-envio a[href="admin-enviar-lote.html"]'));
await page.click('.abas-envio a[href="admin-enviar-lote.html"]'); await page.waitForSelector('.lote-secao #box-arquivo');
ok('Tela Enviar: a aba do lote abre a seção do lote', (await page.textContent('.abas-envio a.on')) === 'Lote de provas antigas' && (await page.textContent('.lote-secao h2')) === 'Lote de provas antigas');
await foto('enviar-lote-secao');
// 09/12/2026: CH na tela Distribuir e no cadastro
for (let n = 0; n < 3; n++) await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Filosofia', dados: { etapa: 'em', comando: '<p>Outra pergunta inédita ' + n + ' sobre o empirismo de ' + ['Berkeley', 'Bentham', 'Mill'][n] + '</p>', 'alt-a': '<p>vento ' + n + '</p>', 'alt-b': '<p>chuva ' + n + '</p>', 'alt-c': '<p>trovão ' + n + '</p>', 'alt-d': '<p>neblina ' + n + '</p>', 'alt-e': '<p>granizo ' + n + '</p>', gabarito: 'B' } } });
await page.goto('https://atlas.provasideal.com.br/atlas/admin-conferir.html'); await page.waitForSelector('#tb-disc tr');
const linhaFil = page.locator('#tb-disc tr', { hasText: 'Filosofia' });
ok('Tela Distribuir: avisa quem está sem CH', (await linhaFil.textContent()).includes('1 sem CH: Fil Sem CH'), await linhaFil.textContent());
ok('Tela Catalogação (18/12/2026): sem botão de distribuir; a fila é automática', (await linhaFil.locator('button').count()) === 0 && (await linhaFil.textContent()).includes('fila automática') && await page.isHidden('#b-tudo'), await linhaFil.textContent());
await foto('distribuir-ch');
await page.goto('https://atlas.provasideal.com.br/atlas/admin.html'); await page.waitForSelector('#list table');
ok('Tela Cadastro: coluna CH na lista, com "— falta" para professor sem CH', (await page.textContent('#list thead')).includes('CH') && (await page.locator('#list tr', { hasText: 'Fil Trinta' }).textContent()).includes('30') && (await page.locator('#list tr', { hasText: 'Fil Sem CH' }).textContent()).includes('falta'));
await page.locator('#list tr', { hasText: 'Fil Dez' }).locator('button.edit').click(); await page.waitForSelector('#carga-horaria');
ok('Tela Cadastro: Editar mostra a CH', (await page.inputValue('#carga-horaria')) === '10');
await page.fill('#carga-horaria', '12'); await page.click('#save'); await page.waitForFunction(() => /Cadastro atualizado/.test(document.querySelector('#app-status')?.textContent || ''));
ok('Tela Cadastro: salvar grava a CH nova', db.prepare("SELECT carga_horaria c FROM usuarios WHERE email = 'fil.dez@grupoideal.com.br'").get().c === 12);
await page.locator('#list tr', { hasText: 'Fil Dez' }).locator('button.edit').click(); await page.fill('#carga-horaria', '0'); await page.click('#save');
await page.waitForFunction(() => { const tr = [...document.querySelectorAll('#list tr')].find(x => x.textContent.includes('Fil Dez')); return tr && tr.querySelector('.col-ch').textContent === '0'; });
ok('Tela Cadastro: CH zero aparece como 0, não como "falta"', db.prepare("SELECT carga_horaria c FROM usuarios WHERE email = 'fil.dez@grupoideal.com.br'").get().c === 0);
await page.locator('#list tr', { hasText: 'Fil Dez' }).locator('button.edit').click(); const zeroNaCaixa = await page.inputValue('#carga-horaria'); await page.click('#save'); await page.waitForFunction(() => !document.querySelector('#dialog').open);
ok('Tela Cadastro: abrir e salvar quem tem CH zero não apaga o zero', zeroNaCaixa === '0' && db.prepare("SELECT carga_horaria c FROM usuarios WHERE email = 'fil.dez@grupoideal.com.br'").get().c === 0, zeroNaCaixa);
await foto('cadastro-ch');
// 11/12/2026: o ADM manda sem gabarito; professor e supervisor só aprovam depois de marcar
{
  const semGab = { ...Q('Questão fictícia de Sociologia sem gabarito na prova antiga'), gabarito: '' };
  let x = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Sociologia', dados: semGab } });
  ok('Sem gabarito: o ADM consegue enviar', x.status === 200, JSON.stringify(x.data).slice(0, 160));
  const cod = x.data.item && x.data.item.codigo;
  x = await call('/api/itens', { method: 'POST', token: tAna, body: { dados: { ...semGab, comando: '<p>Professora sem gabarito</p>', origem: 'autoral', dificuldade: 'Média', assunto: 'Relevo', bloom: 'Aplicar', tags: ['teste'] } } });
  ok('Sem gabarito: o professor NÃO envia questão própria', x.status === 400 && /gabarito/i.test(x.data.error || ''), JSON.stringify(x.data));
  const tSoc = await tok('sup.soc@grupoideal.com.br');
  let it = (await call('/api/adm/itens/' + cod, { token: tAdm })).data.item;
  x = await call('/api/supervisor/itens/' + cod, { method: 'PUT', token: tSoc, body: { versao: it.versao_atual, dados: { ...it.dados, assunto: 'Cultura', bloom: 'Aplicar', dificuldade: 'Média', tags: ['teste'] } } });
  ok('Sem gabarito: o supervisor salva a classificação sem marcar o gabarito', x.status === 200, JSON.stringify(x.data).slice(0, 160));
  it = (await call('/api/adm/itens/' + cod, { token: tAdm })).data.item;
  x = await call('/api/supervisor/itens/' + cod + '/decisao', { method: 'POST', token: tSoc, body: { decisao: 'aprovar', motivo: '', versao: it.versao_atual } });
  ok('Sem gabarito: o supervisor NÃO aprova', x.status === 409 && /gabarito/i.test(x.data.error || ''), JSON.stringify(x.data));
  x = await call('/api/adm/itens/' + cod, { method: 'PUT', token: tAdm, body: { versao: it.versao_atual, aprovar: true, dados: it.dados } });
  ok('Sem gabarito: o ADM também NÃO aprova', (x.status === 409 || x.status === 400) && /gabarito/i.test(x.data.error || ''), JSON.stringify(x.data));
  x = await call('/api/supervisor/itens/' + cod, { method: 'PUT', token: tSoc, body: { versao: it.versao_atual, dados: { ...it.dados, gabarito: 'C' } } });
  it = (await call('/api/adm/itens/' + cod, { token: tAdm })).data.item;
  x = await call('/api/supervisor/itens/' + cod + '/decisao', { method: 'POST', token: tSoc, body: { decisao: 'aprovar', motivo: '', versao: it.versao_atual } });
  ok('Com o gabarito marcado, o supervisor aprova', x.status === 200 && it.dados.gabarito === 'C', JSON.stringify(x.data).slice(0, 160));
}
ok('Tela: sem erros de JavaScript', errosJs.length === 0, errosJs.join(' | '));
await browser.close(); server.close();

for (const [s, n, e] of results) console.log(s, n, e ? '— ' + e : '');
console.log(results.filter(r => r[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
