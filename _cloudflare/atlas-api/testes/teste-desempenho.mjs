// "Meu desempenho" (v18): o ADM envia as páginas (JPEG) para o SharePoint, registra, libera e recolhe;
// o portal (servidor a servidor, com segredo) lista só o que está liberado e devolve links temporários
// apenas das páginas do próprio aluno. Microsoft falsa; dados fictícios.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import(new URL('../worker.js?' + Date.now(), import.meta.url).href)).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 300)]);

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
const sql = fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8');
db.exec(sql);
function stmt(q, args = []) {
  return {
    bind: (...a) => stmt(q, a),
    run: async () => { const r = db.prepare(q).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    all: async () => ({ results: db.prepare(q).all(...args) })
  };
}
const SEGREDO = 'segredo-do-portal-com-mais-de-32-caracteres';
const env = {
  ATLAS_HOJE_TESTE: '2026-11-18', DB: { prepare: q => stmt(q), batch: async l => { for (const s of l) await s.run(); } },
  ADMIN_EMAIL: 'adm@example.com', MS_TENANT_ID: 'tenant-teste', MS_CLIENT_ID: 'cliente-teste', MS_CLIENT_SECRET: 'segredo-ms-teste',
  SHAREPOINT_SITE: 'site-teste', PORTAL_ATLAS_SECRET: SEGREDO
};
for (const [t, tipo] of [['adm-token', 'adm'], ['user-token', 'usuario']]) db.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, \'olimpiadas\')')
  .run(createHash('sha256').update(t).digest('hex'), tipo, tipo === 'adm' ? 'adm@example.com' : 'prof@grupoideal.com.br', null, '2099-01-01T00:00:00Z');

/* SharePoint falso: guarda os arquivos por caminho */
const sp = { arquivos: new Map(), pedidos: [], semLinkNoItem: false };
const G = 'https://graph.microsoft.com/v1.0/sites/site-teste/drive/root:/';
globalThis.fetch = async (url, op = {}) => {
  const u = String(url), m = op.method || 'GET'; sp.pedidos.push(m + ' ' + u);
  if (u.startsWith('https://login.microsoftonline.com/')) return new Response(JSON.stringify({ access_token: 'tk', expires_in: 3599 }));
  if (!u.startsWith(G)) throw new Error('fetch inesperado: ' + u);
  let rel = u.slice(G.length); const conteudo = rel.endsWith(':/content'); if (conteudo) rel = rel.slice(0, -9);
  if (m === 'PUT' && conteudo) { const novo = !sp.arquivos.has(rel); sp.arquivos.set(rel, op.body); return new Response(JSON.stringify({ id: rel }), { status: novo ? 201 : 200 }); }
  if (m === 'DELETE') { for (const k of [...sp.arquivos.keys()]) if (k === rel || k.startsWith(rel + '/')) sp.arquivos.delete(k); return new Response(null, { status: 204 }); }
  if (!sp.arquivos.has(rel)) return new Response('{}', { status: 404 });
  if (conteudo) return new Response(null, { status: 302, headers: { Location: 'https://download.test/' + rel } });
  return new Response(JSON.stringify(sp.semLinkNoItem ? { id: rel } : { id: rel, '@microsoft.graph.downloadUrl': 'https://download.test/' + rel }));
};
async function adm(path, method = 'GET', body, { token = 'adm-token', tipo } = {}) {
  const h = { Origin: 'https://idealolimpico.com.br', Authorization: 'Bearer ' + token };
  let corpo;
  if (body instanceof Uint8Array) { h['Content-Type'] = tipo || 'image/jpeg'; corpo = body; }
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; corpo = JSON.stringify(body); }
  const r = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers: h, body: corpo }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
async function portal(path, body, { segredo = SEGREDO, origin } = {}) {
  const h = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + segredo, ...(origin ? { Origin: origin } : {}) };
  const r = await worker.fetch(new Request('https://atlas-api.test' + path, { method: 'POST', headers: h, body: JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
const jpeg = n => new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, n, 1, 2, 3]);
const conta = (q, ...a) => db.prepare(q).get(...a).n;

/* ---------- migração ---------- */
ok('Schema 31', db.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '31');
{ const m = new DatabaseSync(':memory:');
  m.exec(sql.split('-- ---------- v18 ----------')[0]); m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0018_desempenho.sql', 'utf8'));
  ok('Migração 0018 cria desempenho_documentos e marca a versão 18', m.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'desempenho_documentos'").get().n === 1 && m.prepare("SELECT valor FROM meta WHERE chave = 'schema_versao'").get().valor === '18'); }
{ const m = new DatabaseSync(':memory:');
  m.exec(sql.split('-- ---------- v20 ----------')[0]); m.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/migrations/0020_cartao_gabarito.sql', 'utf8'));
  const cols = m.prepare('PRAGMA table_info(desempenho_documentos)').all().map(c => c.name);
  ok('Migração 0020 põe série, trilha, respostas e cartões no documento, cria desempenho_gabaritos e marca a versão 20',
    ['serie', 'trilha', 'respostas', 'cartoes'].every(c => cols.includes(c)) && m.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'desempenho_gabaritos'").get().n === 1 && m.prepare("SELECT valor FROM meta WHERE chave = 'schema_versao'").get().valor === '20', cols.join(',')); }
ok('Cópia de segurança inclui desempenho_documentos e desempenho_gabaritos', /'desempenho_documentos', 'desempenho_gabaritos'(, '[a-z_]+')*\]/.test(fs.readFileSync(REPO + '_cloudflare/atlas-api/worker.js', 'utf8')));
ok('Encerramento do ano apaga também os gabaritos', /desempenho_gabaritos WHERE ano = \?/.test(fs.readFileSync(REPO + '_cloudflare/atlas-api/redacao-encerrar.js', 'utf8')));

/* ---------- alunos fictícios ---------- */
const alunos = [];
for (let i = 0; i < 4; i++) alunos.push({ ra: String(20000 + i), nome: 'Aluno Fictício ' + i, unidade: 'BC', segmento: 'EM', serie: '3ª Série', codigo: '3EMA' });
let r = await adm('/api/adm/redacao/alunos/importar', 'POST', { ano: 2026, alunos });
ok('Alunos fictícios importados', r.status === 200, r.data.error);
r = await adm('/api/adm/desempenho/alunos');
ok('ADM lista os alunos com unidade e turma (para casar nomes de arquivo)', r.status === 200 && r.data.alunos.length === 4 && r.data.alunos[0].unidade === 'BC' && r.data.alunos[0].codigo === '3EMA', JSON.stringify(r.data.alunos?.[0]));

/* ---------- envio das páginas ---------- */
r = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=1', 'PUT', jpeg(1));
ok('Página JPEG vai para <ano>/B<bim>/<prova>/<RA>/p<n>.jpg', r.status === 200 && sp.arquivos.has('2026/B1/PART/20000/p1.jpg'), JSON.stringify(r.data));
await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=2', 'PUT', jpeg(2));
await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=3', 'PUT', jpeg(3));
r = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=1', 'PUT', new Uint8Array([0x25, 0x50, 0x44, 0x46]), { tipo: 'image/jpeg' });
ok('Recusa arquivo que não é JPEG de verdade', r.status === 415);
r = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=1', 'PUT', jpeg(1), { tipo: 'image/png' });
ok('Recusa outro tipo de imagem', r.status === 415);
r = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=99999&n=1', 'PUT', jpeg(1));
ok('Recusa RA fora da lista do ano', r.status === 404 && !sp.arquivos.has('2026/B1/PART/99999/p1.jpg'));
r = await adm('/api/adm/desempenho/imagem?bimestre=5&prova=PART&ra=20000&n=1', 'PUT', jpeg(1));
const r2 = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=OUTRA&ra=20000&n=1', 'PUT', jpeg(1));
const r3 = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=../x&n=1', 'PUT', jpeg(1));
ok('Recusa bimestre, prova e RA inválidos (nada de caminho estranho)', r.status === 400 && r2.status === 400 && r3.status === 400);
r = await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=1', 'PUT', jpeg(1), { token: 'user-token' });
ok('Só o ADM envia', r.status === 401 || r.status === 403, r.status);

r = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 1, prova: 'PART', ra: '20000', paginas: 3 });
ok('Registra o documento (3 páginas)', r.status === 200 && !r.data.substituiu && conta('SELECT COUNT(*) AS n FROM desempenho_documentos') === 1, JSON.stringify(r.data));
for (const [p, ra] of [['ENEM1', '20000'], ['PART', '20001']]) { await adm(`/api/adm/desempenho/imagem?bimestre=1&prova=${p}&ra=${ra}&n=1`, 'PUT', jpeg(9)); await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 1, prova: p, ra, paginas: 1 }); }
r = await adm('/api/adm/desempenho?bimestre=1&prova=PART');
ok('Lista por bimestre e prova, com nome e turma, ainda não liberado', r.status === 200 && r.data.documentos.length === 2 && r.data.documentos.every(d => !d.liberado_em && d.codigo === '3EMA') && r.data.resumo.length === 2, JSON.stringify(r.data.resumo));

/* ---------- portal antes de liberar ---------- */
r = await portal('/api/portal/desempenho', { ra: '20000' });
ok('Portal: nada aparece antes de liberar', r.status === 200 && r.data.documentos.length === 0 && r.data.provas.ESPELHO === 'Espelho da redação', JSON.stringify(r.data));
const idPart = db.prepare("SELECT id FROM desempenho_documentos WHERE ra = '20000' AND prova = 'PART'").get().id;
r = await portal('/api/portal/desempenho/paginas', { ra: '20000', id: idPart });
ok('Portal: páginas de documento não liberado não abrem', r.status === 404);

/* ---------- liberar ---------- */
r = await adm('/api/adm/desempenho/liberar', 'POST', { bimestre: 1, prova: 'PART', liberar: true });
ok('Libera o Simulado Particulares do 1º bimestre (2 alunos)', r.status === 200 && r.data.alterados === 2, JSON.stringify(r.data));
r = await portal('/api/portal/desempenho', { ra: '20000' });
ok('Portal: aluno vê só o liberado (PART), não o ENEM1', r.status === 200 && r.data.documentos.length === 1 && r.data.documentos[0].prova === 'PART' && r.data.documentos[0].paginas === 3, JSON.stringify(r.data.documentos));
r = await portal('/api/portal/desempenho/paginas', { ra: '20000', id: idPart });
ok('Portal: devolve os links temporários das 3 páginas', r.status === 200 && r.data.links.length === 3 && r.data.links[2] === 'https://download.test/2026/B1/PART/20000/p3.jpg' && r.data.titulo === 'Simulado Particulares', JSON.stringify(r.data));
ok('Itens pedidos sem $select (no SharePoint o link não vem com $select)', !sp.pedidos.some(p => p.includes('$select')));
sp.semLinkNoItem = true;
r = await portal('/api/portal/desempenho/paginas', { ra: '20000', id: idPart });
ok('Sem o link no item, usa o /content (302)', r.status === 200 && r.data.links[0] === 'https://download.test/2026/B1/PART/20000/p1.jpg', JSON.stringify(r.data));
sp.semLinkNoItem = false;
r = await portal('/api/portal/desempenho/paginas', { ra: '20001', id: idPart });
ok('Portal: outro aluno não abre o documento do colega', r.status === 404 && !r.data.links);

/* ---------- segurança da rota do portal ---------- */
r = await portal('/api/portal/desempenho', { ra: '20000' }, { segredo: 'errado' });
ok('Portal: segredo errado é recusado', r.status === 401);
r = await portal('/api/portal/desempenho', { ra: '20000' }, { origin: 'https://idealolimpico.com.br' });
ok('Portal: chamada vinda de navegador (com Origin) é recusada', r.status === 403);
r = await portal('/api/portal/desempenho', { ra: '1 OR 1=1' });
ok('Portal: RA inválido é recusado', r.status === 400);
delete env.PORTAL_ATLAS_SECRET;
r = await portal('/api/portal/desempenho', { ra: '20000' });
ok('Portal: sem segredo configurado, fica indisponível', r.status === 503);
env.PORTAL_ATLAS_SECRET = SEGREDO;

/* ---------- substituir com menos páginas ---------- */
await adm('/api/adm/desempenho/imagem?bimestre=1&prova=PART&ra=20000&n=1', 'PUT', jpeg(7));
r = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 1, prova: 'PART', ra: '20000', paginas: 1 });
ok('Reenvio substitui, mantém liberado e apaga as páginas que sobraram', r.status === 200 && r.data.substituiu && !sp.arquivos.has('2026/B1/PART/20000/p2.jpg') && !sp.arquivos.has('2026/B1/PART/20000/p3.jpg') && sp.arquivos.has('2026/B1/PART/20000/p1.jpg')
  && db.prepare('SELECT paginas, liberado_em FROM desempenho_documentos WHERE id = ?').get(idPart).liberado_em !== null, JSON.stringify(r.data));

/* ---------- recolher e apagar ---------- */
r = await adm('/api/adm/desempenho/liberar', 'POST', { bimestre: 1, prova: 'PART', liberar: false });
const p2 = await portal('/api/portal/desempenho', { ra: '20000' });
ok('Recolher tira do portal na hora', r.status === 200 && r.data.alterados === 2 && p2.data.documentos.length === 0);
r = await adm('/api/adm/desempenho/documentos/' + idPart, 'DELETE');
ok('Apagar documento tira do banco e do SharePoint', r.status === 200 && conta('SELECT COUNT(*) AS n FROM desempenho_documentos WHERE id = ?', idPart) === 0 && !sp.arquivos.has('2026/B1/PART/20000/p1.jpg'));
ok('Ações ficam registradas sem o nome do aluno', conta("SELECT COUNT(*) AS n FROM eventos WHERE acao LIKE 'redacao_desempenho_%'") >= 5 && conta("SELECT COUNT(*) AS n FROM eventos WHERE acao LIKE 'redacao_desempenho_%' AND detalhe LIKE '%Fictício%'") === 0);

/* ---------- espelhos ---------- */
const turma = db.prepare("SELECT t.id FROM redacao_turmas t JOIN redacao_alunos a ON a.turma_id = t.id WHERE a.ra = '20000'").get().id;
db.prepare("INSERT INTO usuarios (nome, email, papel, ativo) VALUES ('Prof Fictícia', 'prof@grupoideal.com.br', 'professor', 1)").run();
const prof = db.prepare("SELECT id FROM usuarios WHERE email = 'prof@grupoideal.com.br'").get().id;
const lote = Number(db.prepare("INSERT INTO redacao_lotes (ano, bimestre, turma_id, digitalizador_id, r2_key, nome_arquivo, bytes, enviado_em, cancelavel_ate) VALUES (2026, 1, ?, ?, 'redacao/2026/b1/x.pdf', 'x.pdf', 10, '2026-05-01T12:00:00Z', '2026-05-01T14:00:00Z')").run(turma, prof).lastInsertRowid);
for (const [p, ra] of [[1, '20000'], [2, '20001']]) db.prepare("INSERT INTO redacao_paginas (lote_id, pagina, ra_lido, situacao, aluno_ra) VALUES (?, ?, ?, 'aluno', ?)").run(lote, p, ra, ra);
db.prepare("INSERT INTO redacao_correcoes (lote_id, pagina, aluno_ra, professor_id, c1, c2, c3, c4, c5, total, observacao, marcacoes, enviada_em) VALUES (?, 1, '20000', ?, 160, 160, 120, 160, 120, 720, 'Bom texto', '[{\"x\":0.1,\"y\":0.2,\"w\":0.3,\"h\":0.02,\"c\":1}]', '2026-05-02T12:00:00Z')").run(lote, prof);
r = await adm('/api/adm/desempenho/espelhos');
ok('Espelhos: lote mostra 2 folhas, 1 corrigida, 0 espelhos', r.status === 200 && r.data.lotes.length === 1 && r.data.lotes[0].folhas === 2 && r.data.lotes[0].corrigidas === 1 && r.data.lotes[0].espelhos === 0, JSON.stringify(r.data.lotes));
r = await adm('/api/adm/desempenho/espelhos/' + lote);
ok('Dados do espelho: só folhas corrigidas, com notas, giro e destaques', r.status === 200 && r.data.folhas.length === 1 && r.data.folhas[0].total === 720 && r.data.folhas[0].marcacoes.length === 1 && 'angulo' in r.data.folhas[0] && r.data.lote.codigo === '3EMA', JSON.stringify(r.data));
await adm('/api/adm/desempenho/imagem?bimestre=1&prova=ESPELHO&ra=20000&n=1', 'PUT', jpeg(5));
r = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 1, prova: 'ESPELHO', ra: '20000', paginas: 1, lote_id: lote });
const r4 = await adm('/api/adm/desempenho/espelhos');
ok('Espelho registrado conta no lote', r.status === 200 && r4.data.lotes[0].espelhos === 1);

/* ---------- cartão-resposta com gabarito (21/11/2026) ---------- */
const GRADE = { w: 1240, h: 1753, blocos: [[0, 1, 2, 3, 4]], linhas: 2, t: [[96, 958], [122.7, 958], [149.4, 958], [176.1, 958], [202.8, 958]], b: [[96, 1506], [122.7, 1506], [149.4, 1506], [176.1, 1506], [202.8, 1506]], esq: [[34, 1007], [34, 1041]], dir: [[1211, 1007], [1211, 1041]] };
await adm('/api/adm/desempenho/imagem?bimestre=2&prova=ENEM2&ra=20002&n=1', 'PUT', jpeg(11));
await adm('/api/adm/desempenho/imagem?bimestre=2&prova=ENEM2&ra=20002&n=2', 'PUT', jpeg(12));
r = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 2, prova: 'ENEM2', ra: '20002', paginas: 2, serie: '3', trilha: 'med', respostas: 'ab_de', cartoes: [GRADE, null] });
ok('Registra o cartão com série, trilha, respostas e a grade da 1ª página', r.status === 200, JSON.stringify(r.data));
r = await adm('/api/adm/desempenho?bimestre=2&prova=ENEM2');
ok('Lista mostra série/trilha e que há grade e respostas', r.status === 200 && r.data.documentos[0].serie === '3' && r.data.documentos[0].trilha === 'MED' && r.data.documentos[0].com_cartao === 1 && r.data.documentos[0].com_respostas === 1, JSON.stringify(r.data.documentos));
r = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 2, prova: 'ENEM2', ra: '20002', paginas: 2, serie: '4', trilha: 'MED' });
const r5 = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 2, prova: 'ENEM2', ra: '20002', paginas: 2, respostas: 'ABF' });
const r6 = await adm('/api/adm/desempenho/documentos', 'POST', { bimestre: 2, prova: 'ENEM2', ra: '20002', paginas: 2, cartoes: [GRADE] });
ok('Recusa série fora da lista, resposta fora de A–E e grades que não batem com as páginas', r.status === 400 && r5.status === 400 && r6.status === 400, [r.status, r5.status, r6.status].join());
const idEnem = db.prepare("SELECT id FROM desempenho_documentos WHERE ra = '20002' AND prova = 'ENEM2'").get().id;
await adm('/api/adm/desempenho/liberar', 'POST', { bimestre: 2, prova: 'ENEM2', liberar: true });
r = await portal('/api/portal/desempenho/paginas', { ra: '20002', id: idEnem });
ok('Portal: sem gabarito salvo, as páginas vêm sem cartão (o aluno vê só a imagem)', r.status === 200 && r.data.links.length === 2 && r.data.cartao === null, JSON.stringify(r.data.cartao));
r = await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ENEM2', serie: '3', trilha: 'MED', texto: 'GABARITO OFICIAL\nTotal de questoes: 5\n------\nQ.91: A\nQ.92: C\nQ.93: X\nQ.94: D/E\nQ.95: A\n' });
ok('Salva o gabarito no formato da coordenação (começa na 91, uma anulada, uma dupla)', r.status === 200 && !r.data.substituiu && r.data.inicio === 91 && r.data.questoes === 5 && r.data.anuladas === 1 && r.data.duplas === 1, JSON.stringify(r.data));
r = await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ENEM2', serie: '3', trilha: 'MED', texto: 'ACXDA', inicio: 91 });
ok('Salvar de novo substitui (sequência de letras com a primeira questão)', r.status === 200 && r.data.substituiu && r.data.inicio === 91 && r.data.questoes === 5 && r.data.anuladas === 1 && r.data.duplas === 0, JSON.stringify(r.data));
r = await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ESPELHO', serie: '3', trilha: 'MED', texto: 'ABC' });
const r7 = await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ENEM2', serie: '3', trilha: 'MED', texto: 'Q.91: A\nQ.93: B' });
const r8 = await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ENEM2', serie: '3', trilha: 'MED', texto: 'ABC' }, { token: 'user-token' });
ok('Recusa gabarito de espelho, com buraco na numeração e de quem não é ADM', r.status === 400 && r7.status === 400 && /Falta a questão 92/.test(r7.data.error) && (r8.status === 401 || r8.status === 403), [r.status, r7.status, r8.status].join());
r = await adm('/api/adm/desempenho/gabaritos?bimestre=2&prova=ENEM2');
ok('Lista os gabaritos do bimestre e prova, com contagens', r.status === 200 && r.data.gabaritos.length === 1 && r.data.gabaritos[0].serie === '3' && r.data.gabaritos[0].trilha === 'MED' && r.data.gabaritos[0].questoes === 5 && r.data.gabaritos[0].inicio === 91, JSON.stringify(r.data.gabaritos));
r = await portal('/api/portal/desempenho/paginas', { ra: '20002', id: idEnem });
ok('Portal: com gabarito da série e trilha, vem o cartão: gabarito, respostas, grade por página e resumo',
  r.status === 200 && r.data.cartao && r.data.cartao.inicio === 91 && r.data.cartao.gabarito.join('') === 'ACXDA' && r.data.cartao.respostas === 'AB_DE' && r.data.cartao.paginas.length === 2 && r.data.cartao.paginas[0].t.length === 5 && r.data.cartao.paginas[1] === null
  && JSON.stringify(r.data.cartao.resumo) === JSON.stringify({ questoes: 5, acertos: 2, erros: 2, brancos: 0, anuladas: 1, valem: 4 }), JSON.stringify(r.data.cartao));
await adm('/api/adm/desempenho/gabaritos', 'POST', { bimestre: 2, prova: 'ENEM2', serie: '2', trilha: 'REG', texto: 'EEEEE', inicio: 91 });
r = await portal('/api/portal/desempenho/paginas', { ra: '20002', id: idEnem });
ok('Gabarito de outra série e trilha não se mistura', r.status === 200 && r.data.cartao.gabarito.join('') === 'ACXDA');
const idGab = db.prepare("SELECT id FROM desempenho_gabaritos WHERE serie = '3' AND trilha = 'MED'").get().id;
r = await adm('/api/adm/desempenho/gabaritos/' + idGab, 'DELETE');
const p3 = await portal('/api/portal/desempenho/paginas', { ra: '20002', id: idEnem });
ok('Apagar o gabarito tira a máscara do portal na hora', r.status === 200 && p3.data.cartao === null);
ok('Gabaritos ficam registrados nos eventos', conta("SELECT COUNT(*) AS n FROM eventos WHERE acao LIKE 'desempenho_gabarito_%'") >= 3);

for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length;
console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`);
process.exit(bad ? 1 : 0);
