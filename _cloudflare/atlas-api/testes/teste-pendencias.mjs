// Área do digitador (lote), botão Eliminar e Pendências do ADM no lugar dos e-mails (02/12/2026).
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
const env = { ATLAS_HOJE_TESTE: '2026-11-13' /* data fixa (dia de aula): não depende do relógio real */, DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ATLAS_MAILER_URL: 'https://mailer.test/exec', ATLAS_MAILER_SECRET: 'segredo-de-teste' };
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


// ===== Área do digitador, Eliminar e Pendências do ADM (02/12/2026) =====
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token, origin = ORIGIN } = {}) {
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
env.ATLAS_AVISOS_ATIVOS = '1';
const lastCode = () => mails.at(-1)?.codigo;
async function tok(email) { db.exec('DELETE FROM login_rate_limits'); await call('/api/login/codigo', { method: 'POST', body: { email } }); return (await call('/api/login/verificar', { method: 'POST', body: { email, codigo: lastCode() } })).data.token; }
const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;
ok('ADM entra', !!tAdm);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const Q = (cmd, extra = {}) => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'B', ...extra });
const paraAdm = () => mails.filter(m => String(m.email || '').toLowerCase() === 'marinhomalcher@gmail.com');

// ---- o digitador, sem prazo de acesso ----
let r = await call('/api/adm/professores', { method: 'POST', token: tAdm, body: { nome: 'Ana Lima', email: 'ana.lima', digitador: true } });
ok('ADM cadastra a digitadora sem prazo de acesso', r.status === 200 && db.prepare("SELECT acesso_ate FROM usuarios WHERE nome='Ana Lima'").get().acesso_ate === null, JSON.stringify(r.data).slice(0, 150));
const tAna = await tok('ana.lima@grupoideal.com.br');
const tEdi = await tok('edi.franco@grupoideal.com.br');
ok('Digitadora entra com o código do e-mail', !!tAna);
const anaId = db.prepare("SELECT id FROM usuarios WHERE nome='Ana Lima'").get().id;

// ---- lote pelo digitador: envia com avisos, grupo e conferência de repetidas ----
r = await call('/api/itens/digitador', { method: 'POST', token: tAna, body: { disciplina: 'Física', dados: Q('Questão fictícia enviada pela digitadora no lote'), avisos: [{ onde: 'Comando', problema: 'Erro de digitação', sugestao: 'Corrigir', trecho: 'fictícia' }] } });
const xAna = r.data?.item?.codigo;
ok('Digitador: envia a questão do lote', r.status === 200 && /^X\d{7}$/.test(xAna), JSON.stringify(r.data).slice(0, 150));
const evAna = JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao='item_enviado' AND item_id=(SELECT id FROM itens WHERE codigo=?)").get(xAna).detalhe);
ok('Digitador: os avisos da importação ficam gravados no envio', evAna.por === 'digitador' && Array.isArray(evAna.avisos) && evAna.avisos[0].trecho === 'fictícia', JSON.stringify(evAna));
ok('Digitador: a questão é dele e fica em análise, como Acervo', (() => { const l = db.prepare("SELECT i.autor_id, i.situacao, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id WHERE i.codigo=?").get(xAna); return l.autor_id === anaId && l.situacao === 'analise' && JSON.parse(l.dados).origem === 'acervo'; })());
r = await call('/api/itens/digitador/grupo', { method: 'POST', token: tAna, body: { disciplina: 'História', texto: { 'texto-base': '<p>Texto fictício dividido por duas questões da digitadora.</p>', referencia: 'FONTE FICTÍCIA. Exemplo, 2026.' },
  itens: [{ dados: Q('Primeira fictícia do grupo da digitadora', { gabarito: 'A' }), avisos: [{ onde: 'Gabarito', problema: 'Conferir', sugestao: '', trecho: '' }] }, { dados: Q('Segunda fictícia do grupo da digitadora', { gabarito: 'C' }), avisos: [] }] } });
ok('Digitador: envia duas questões como grupo (testlet)', r.status === 200 && /^G/.test(r.data.grupo.codigo) && r.data.grupo.itens.length === 2, JSON.stringify(r.data).slice(0, 150));
r = await call('/api/itens/digitador/repetidas', { method: 'POST', token: tAna, body: { itens: [{ n: 1, disciplina: 'Física', dados: Q('Questão fictícia enviada pela digitadora no lote') }, { n: 2, disciplina: 'Física', dados: Q('Outra que ninguém mandou ainda no banco') }] } });
ok('Digitador: confere quais do lote já estão no banco', r.status === 200 && r.data.repetidas['1'] && !r.data.repetidas['2'], JSON.stringify(r.data).slice(0, 150));
r = await call('/api/itens/digitador/repetidas', { method: 'POST', token: tEdi, body: { itens: [] } });
ok('Professor comum não usa as rotas do lote do digitador', r.status >= 400, r.status);
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAna, body: { prova: 'PROVA_X', n: 1, disciplina: 'Física', motivo: 'Questão com erro grave' } });
ok('Digitador NÃO elimina (rota só do ADM)', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/pendencias', { token: tAna });
ok('Digitador NÃO vê as pendências do ADM', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/conferencia', { token: tAna });
ok('Digitador NÃO distribui questões aos professores', r.status === 401 || r.status === 403, r.status);
r = await call('/api/itens', { method: 'POST', token: tAna, body: { dados: Q('tentativa de envio como professor') } });
ok('Digitador continua sem as rotas do professor', r.status === 403, r.status);

// ---- o que o digitador reprova chega ao ADM sozinho ----
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_X', itens: [
  { n: 4, disciplina: 'Matemática', tipo: 'manual', motivo: 'equação do MathType' }, { n: 9, disciplina: 'Química', tipo: 'reprovada', motivo: 'reprovada na conferência; vai para o ADM inserir' }] } });
ok('Digitador: registra as questões para inserir à mão', r.status === 200 && Array.isArray(r.data.eliminadas) && r.data.eliminadas.length === 0, JSON.stringify(r.data));
r = await call('/api/adm/pendencias', { token: tAdm });
let pl = r.data.pendencias.find(p => p.chave === 'lote:PROVA_X');
ok('Pendências: as manuais e reprovadas do lote aparecem para o ADM, com quem reprovou', r.status === 200 && pl && pl.itens.length === 2 && pl.pede === 'acao' && /2 questões para inserir à mão/.test(pl.titulo) && pl.sub.includes('Ana Lima') && pl.sub.includes('Q04, Q09'), JSON.stringify(pl).slice(0, 260));
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_X', itens: [{ n: 9, disciplina: 'Química', tipo: 'reprovada', motivo: 'x' }] } });
r = await call('/api/adm/pendencias', { token: tAdm });
pl = r.data.pendencias.find(p => p.chave === 'lote:PROVA_X');
ok('Pendências: a questão que saiu da lista (foi montada e enviada) deixa de ser pendência', pl.itens.length === 1 && pl.itens[0].n === 9, JSON.stringify(pl.itens));
r = await call('/api/adm/lote/pendencias', { method: 'POST', token: tAdm, body: { prova: 'PROVA_Y', itens: [{ n: 3, disciplina: 'Biologia', tipo: 'manual', motivo: 'imagem nas alternativas' }] } });
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_Y', itens: [] } });
ok('Digitador não apaga a pendência registrada pelo ADM', db.prepare("SELECT COUNT(*) n FROM lote_pendencias WHERE prova='PROVA_Y'").get().n === 1);
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: '', itens: [] } });
ok('Pendências do lote: sem o nome da prova é recusado', r.status === 400, r.status);
r = await call('/api/adm/lote/pendencias', { method: 'POST', body: { prova: 'PROVA_Y', itens: [] } });
ok('Pendências do lote: sem login é recusado', r.status === 401 || r.status === 403, r.status);

// ---- Eliminar: só o ADM, com motivo ----
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 24, disciplina: 'Química', motivo: 'Porque sim' } });
ok('Eliminar: motivo fora da lista é recusado', r.status === 400, r.status);
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 24, disciplina: 'Química', motivo: 'Outro', detalhe: '' } });
ok('Eliminar: "Outro" exige a explicação', r.status === 400, r.status);
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 24, disciplina: 'Química', motivo: 'Questão com erro grave', detalhe: 'alternativas sem o 0,' } });
ok('Eliminar: o ADM elimina com motivo', r.status === 200, JSON.stringify(r.data));
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 9, disciplina: 'Química', motivo: 'Fora do padrão da escola' } });
ok('Eliminar: a reprovada pelo digitador pode ser eliminada pelo ADM', r.status === 200 && db.prepare("SELECT tipo FROM lote_pendencias WHERE prova='PROVA_X' AND n=9").get().tipo === 'eliminada');
r = await call('/api/adm/pendencias', { token: tAdm });
ok('Eliminadas: ficam registradas na área do ADM, com o motivo, e não contam como pendência', r.data.eliminadas.length === 2 && r.data.eliminadas.some(e => e.n === 24 && e.motivo === 'Questão com erro grave' && e.detalhe.includes('0,')) && !r.data.pendencias.some(p => p.chave === 'lote:PROVA_X'), JSON.stringify(r.data.eliminadas).slice(0, 200));
ok('Eliminar: fica no registro de eventos', !!db.prepare("SELECT 1 FROM eventos WHERE acao='lote_questao_eliminada'").get());
// 07/12/2026: a questão vai junto com a eliminação, para o ADM ver depois nas Pendências
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 24, disciplina: 'Química', motivo: 'Questão com erro grave', detalhe: 'alternativas sem o 0,', dados: { etapa: 'em', comando: '<p>Qual o pH da solução?</p>', 'alt-a': '1', 'alt-b': '2', 'alt-c': '3', 'alt-d': '4', 'alt-e': '5', gabarito: 'C' } } });
r = await call('/api/adm/lote/eliminar', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', n: 24, disciplina: 'Química', motivo: 'Questão com erro grave', detalhe: 'alternativas sem o 0,', dados: 'quebrado' } });
ok('Eliminar: dados inválidos não impedem a eliminação', r.status === 200, JSON.stringify(r.data));
r = await call('/api/adm/pendencias', { token: tAdm });
const e24 = r.data.eliminadas.find(e => e.n === 24), e9 = r.data.eliminadas.find(e => e.n === 9);
ok('Eliminadas: o "Ver questão" recebe a questão guardada (e a eliminada de novo sem questão não a perde)', r.data.eliminadas.length === 2 && e24 && e24.dados && e24.dados.comando.includes('pH') && e24.dados.gabarito === 'C' && e9 && 'dados' in e9, JSON.stringify(e24).slice(0, 200));
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_X', itens: [{ n: 9, disciplina: 'Química', tipo: 'reprovada', motivo: 'x' }] } });
ok('A tela do digitador fica sabendo quais o ADM eliminou (e não as traz de volta)', JSON.stringify(r.data.eliminadas) === '[9,24]' && db.prepare("SELECT tipo FROM lote_pendencias WHERE prova='PROVA_X' AND n=9").get().tipo === 'eliminada', JSON.stringify(r.data));
const idElim = db.prepare("SELECT id FROM lote_pendencias WHERE prova='PROVA_X' AND n=24").get().id;
r = await call('/api/adm/pendencias/lote/' + idElim + '/desfazer', { method: 'POST', token: tAdm, body: {} });
ok('Eliminadas: o ADM pode desfazer', r.status === 200 && !db.prepare('SELECT 1 FROM lote_pendencias WHERE id=?').get(idElim));
{ // "Marcar como visto": sai do quadro, mas a questão continua eliminada (02/12/2026)
  const id24 = db.prepare("SELECT id FROM lote_pendencias WHERE prova='PROVA_X' AND n=9 AND tipo='eliminada'").get()?.id;   // a 24 foi desfeita logo acima
  let v = await call('/api/adm/pendencias/lote/' + id24 + '/visto', { method: 'POST', token: tAdm, body: {} });
  const lista = (await call('/api/adm/pendencias', { token: tAdm })).data;
  ok('Eliminada vista: sai do quadro e continua eliminada', v.status === 200 && !lista.eliminadas.some(e => e.id === id24) && db.prepare('SELECT tipo FROM lote_pendencias WHERE id=?').get(id24)?.tipo === 'eliminada', JSON.stringify(lista.eliminadas));
  v = await call('/api/adm/lote/pendencias', { method: 'POST', token: tAdm, body: { prova: 'PROVA_X', itens: [] } });
  ok('Eliminada vista: a tela do lote continua escondendo a questão', v.status === 200 && (v.data.eliminadas || []).includes(9), JSON.stringify(v.data));
  v = await call('/api/adm/pendencias/eliminadas/visto', { method: 'POST', token: tAdm, body: {} });
  ok('"Marcar todas como vistas": o quadro das eliminadas fica vazio', v.status === 200 && (await call('/api/adm/pendencias', { token: tAdm })).data.eliminadas.length === 0, JSON.stringify(v.data));
  v = await call('/api/adm/pendencias/eliminadas/visto', { method: 'POST', body: {} });
  ok('"Marcar todas como vistas": sem login do ADM é recusado', v.status === 401 || v.status === 403, v.status);
}
const idY = db.prepare("SELECT id FROM lote_pendencias WHERE prova='PROVA_Y' AND n=3").get().id;
r = await call('/api/adm/pendencias/lote/' + idY + '/resolver', { method: 'POST', token: tAdm, body: {} });
ok('"Já inseri": a questão sai das pendências', r.status === 200 && !(await call('/api/adm/pendencias', { token: tAdm })).data.pendencias.some(p => p.chave === 'lote:PROVA_Y'));
r = await call('/api/adm/lote/pendencias', { method: 'POST', token: tAdm, body: { prova: 'PROVA_Y', itens: [{ n: 3, disciplina: 'Biologia', tipo: 'manual', motivo: 'imagem nas alternativas' }] } });
ok('Recarregar o lote não traz de volta a que o ADM já inseriu', !(await call('/api/adm/pendencias', { token: tAdm })).data.pendencias.some(p => p.chave === 'lote:PROVA_Y'));
r = await call('/api/adm/pendencias/lote/' + idY + '/resolver', { method: 'POST', token: tAdm, body: {} });
ok('Resolver duas vezes: a segunda diz que não existe mais', r.status === 404, r.status);

// ---- nenhum e-mail ao ADM: o que ia por e-mail vira pendência ----
db.exec("UPDATE usuarios SET papel='supervisor' WHERE nome='Márcio Alex'");
const tMarcio = await tok('marcio.alex@grupoideal.com.br');
r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: { ...Q('Questão fictícia aprovada para o conserto'), origem: 'autoral', dificuldade: 'Média', assunto: 'Barroco', bloom: 'Aplicar', tags: ['teste', 'automatico'] }, confirmar_repetida: true } });
const codConserto = r.data?.item?.codigo;
r = await call('/api/supervisor/itens/' + codConserto + '/decisao', { method: 'POST', token: tMarcio, body: { decisao: 'aprovar', versao: 1 } });
const codAprovado = r.data?.item?.codigo || codConserto;
const antesMails = mails.length;
r = await call('/api/supervisor/itens/' + codAprovado + '/conserto', { method: 'POST', token: tMarcio, body: { motivo: 'A alternativa C tem erro de digitação.' } });
ok('Supervisor pede conserto: aceito', r.status === 200, JSON.stringify(r.data) + ' ' + codAprovado);
ok('Conserto: NENHUM e-mail ao ADM', mails.length === antesMails && paraAdm().length === 0, JSON.stringify(mails.slice(antesMails)).slice(0, 200));
r = await call('/api/adm/pendencias', { token: tAdm });
const pc = r.data.pendencias.find(p => p.tipo === 'conserto');
ok('Conserto: aparece nas Pendências do ADM, pedindo ação', pc && pc.pede === 'acao' && pc.titulo.includes(codAprovado) && pc.sub.includes('erro de digitação') && pc.link === 'admin-questoes.html', JSON.stringify(pc));
// aviso gravado no lugar do e-mail (seleção recebida, prova enviada ao Diagramador, ano da Redação encerrado)
db.exec("INSERT INTO adm_avisos (tipo, titulo, texto, link) VALUES ('prova', 'Prova 1ª série REG fechada e enviada ao Diagramador', 'Caderno enviado.', 'admin-avaliacoes.html')");
// retirada com o prazo vencido e impasse (estados do banco)
db.exec("INSERT INTO retiradas (usuario_id, motivo, itens, total, prazo_em, criado_por) SELECT id, 'desligado', '[]', 3, '2026-01-01', 'adm' FROM usuarios WHERE nome='Telma Paes'");
r = await call('/api/adm/pendencias', { token: tAdm });
const pa = r.data.pendencias.find(p => p.tipo === 'aviso'), pr = r.data.pendencias.find(p => p.tipo === 'retirada');
ok('Pendências: o aviso aparece com "Marcar como visto"', pa && pa.pede === 'aviso' && pa.botao === 'Marcar como visto' && /Diagramador/.test(pa.titulo), JSON.stringify(pa));
ok('Pendências: a retirada com prazo vencido pede decisão (antes era e-mail)', pr && pr.pede === 'decisao' && pr.titulo.includes('Telma Paes'), JSON.stringify(pr));
ok('Pendências: o total conta tudo o que está aberto', r.data.total === r.data.pendencias.length && r.data.total >= 3, r.data.total);
r = await call('/api/adm/pendencias/avisos/' + pa.aviso_id + '/visto', { method: 'POST', token: tAdm, body: {} });
ok('"Marcar como visto": o aviso some', r.status === 200 && !(await call('/api/adm/pendencias', { token: tAdm })).data.pendencias.some(p => p.tipo === 'aviso'));
r = await call('/api/adm/pendencias', {});
ok('Pendências: sem login do ADM é recusado', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/pendencias', { token: tMarcio });
ok('Pendências: supervisor não vê', r.status === 401 || r.status === 403, r.status);
{ const src = fs.readFileSync(REPO + '_cloudflare/atlas-api/worker.js', 'utf8') + fs.readFileSync(REPO + '_cloudflare/atlas-api/avaliacoes.js', 'utf8') + fs.readFileSync(REPO + '_cloudflare/atlas-api/provas.js', 'utf8') + fs.readFileSync(REPO + '_cloudflare/atlas-api/redacao-encerrar.js', 'utf8');
ok('Código: nenhuma chamada de e-mail para o ADMIN_EMAIL', !/avisar\(\s*env\s*,\s*env\.ADMIN_EMAIL/.test(src));
ok('Código: o envio de avisos recusa o endereço do ADM', /String\(para\)\.toLowerCase\(\) === String\(env\.ADMIN_EMAIL\)\.toLowerCase\(\)\) return;/.test(src)); }

// ---- questão para consertar: o digitador manda a questão inteira, com o motivo (02/12/2026) ----
const MOTIVO_Z = 'a figura saiu cortada e não consegui ver o ângulo';
const corpoZ = extra => ({ prova: 'PROVA_Z', n: 7, total: 70, disciplina: 'Física', motivo: MOTIVO_Z, arquivo: 'PROVA_Z', avisos: [{ onde: 'Imagem', problema: 'Figura pode estar cortada', sugestao: '', trecho: '' }], ...extra });
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ dados: Q('Enunciado fictício para consertar', { 'texto-base': '<p><img src="data:image/png;base64,' + PNG + '"></p>' }) }) });
ok('Consertar: imagem que não foi guardada no ATLAS (data URI) é recusada', r.status === 400 && /não foi guardada/.test(r.data.error || r.data.erro || JSON.stringify(r.data)), JSON.stringify(r.data));
const upZ = await (await worker.fetch(new Request('https://atlas-api.test/api/imagens', { method: 'POST', headers: { Origin: ORIGIN, Authorization: 'Bearer ' + tAna, 'Content-Type': 'image/png' }, body: Buffer.from(PNG, 'base64') }), env)).json();
const dadosZ = Q('Enunciado fictício para consertar', { 'texto-base': '<p>Bloco fictício no plano inclinado.</p><p><img src="' + upZ.url + '"></p>' });
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ dados: dadosZ, motivo: 'oi' }) });
ok('Consertar: sem motivo de verdade é recusado', r.status === 400, r.status);
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ dados: { ...dadosZ, comando: '<p onclick="x()">oi</p>' } }) });
ok('Consertar: conteúdo proibido é recusado', r.status === 400, r.status);
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tEdi, body: corpoZ({ dados: dadosZ }) });
ok('Consertar: professor comum não usa a rota', r.status >= 400, r.status);
r = await call('/api/itens/digitador/consertar', { method: 'POST', body: corpoZ({ dados: dadosZ }) });
ok('Consertar: sem login é recusado', r.status === 401 || r.status === 403, r.status);
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ dados: dadosZ }) });
const linhaZ = db.prepare("SELECT * FROM lote_pendencias WHERE prova='PROVA_Z' AND n=7").get();
ok('Consertar: a questão fica guardada inteira, com o motivo, sem data URI e sem link (só atlas:img)', r.status === 200 && linhaZ && linhaZ.tipo === 'reprovada' && linhaZ.motivo === MOTIVO_Z && linhaZ.total === 70 && linhaZ.autor_id === anaId
  && /atlas:img\/[0-9a-f]{32}/.test(linhaZ.dados) && !/data:image|https:/.test(linhaZ.dados) && JSON.parse(linhaZ.avisos).length === 1, JSON.stringify(r.data) + ' ' + String(linhaZ && linhaZ.dados).slice(0, 120));
r = await call('/api/adm/pendencias', { token: tAdm });
const pz = r.data.pendencias.find(p => p.chave === 'consertar:' + linhaZ.id);
ok('Pendências: vira "Questão para consertar", com a prova, o número, quem mandou e o motivo', pz && pz.tipo === 'consertar' && pz.titulo === 'Q07 · Física · PROVA_Z' && pz.problema === 'Reprovada pelo digitador' && pz.sub.includes('Enviada por Ana Lima')
  && pz.conserto.motivo === MOTIVO_Z && pz.conserto.total === 70 && pz.conserto.por === 'Ana Lima' && pz.link === 'admin-enviar-lote.html?consertar=' + linhaZ.id, JSON.stringify(pz).slice(0, 300));
ok('Pendências: traz a questão montada (gabarito e imagem com link assinado) e o caminho do Word', pz.conserto.dados.gabarito === 'B' && /https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?e=\d+&s=[0-9a-f]{64}/.test(pz.conserto.dados['texto-base'])
  && pz.conserto.arquivo === 'INSERIR QUESTÕES ATLAS\\Ana Lima\\PROVA_Z.docx', pz.conserto.arquivo);
ok('Pendências: a questão para consertar não entra na lista "para inserir à mão"', !r.data.pendencias.some(p => p.chave === 'lote:PROVA_Z'));
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_Z', itens: [] } });
ok('Consertar: reabrir o lote não apaga a questão que está com o ADM, e a tela fica sabendo', !!db.prepare("SELECT 1 FROM lote_pendencias WHERE id=?").get(linhaZ.id) && JSON.stringify(r.data.com_adm) === '[7]' && r.data.resolvidas.length === 0, JSON.stringify(r.data));
r = await call('/api/adm/pendencias/lote/' + linhaZ.id, { token: tAna });
ok('Consertar: o digitador não lê a pendência pela rota do ADM', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/pendencias/lote/' + linhaZ.id, { token: tAdm });
ok('Consertar: o ADM abre a questão para editar', r.status === 200 && r.data.conserto.n === 7 && r.data.conserto.dados.comando.includes('para consertar'), JSON.stringify(r.data).slice(0, 160));
r = await call('/api/itens/digitador', { method: 'POST', token: tAna, body: { disciplina: 'Física', dados: Q('Outra fictícia da digitadora tentando fechar a pendência'), avisos: [], pendencia: linhaZ.id } });
ok('Consertar: o envio do digitador NÃO resolve pendência (só o do ADM)', r.status === 200 && db.prepare("SELECT resolvida_em FROM lote_pendencias WHERE id=?").get(linhaZ.id).resolvida_em === null);

// 10/12/2026: quando é a digitadora que abre o lote, a manual também sobe com o rascunho (o ADM abre direto nas Pendências)
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_DR', itens: [{ n: 4, disciplina: 'Física', tipo: 'manual', motivo: 'só 4 alternativas' }] } });
ok('Lote da digitadora: a manual entra nas Pendências', r.status === 200 && !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DR' AND n=4 AND dados IS NULL").get(), JSON.stringify(r.data));
r = await call('/api/itens/digitador/rascunho', { method: 'POST', token: tAna, body: { prova: 'PROVA_DR', n: 4, total: 6, disciplina: 'Física', motivo: 'só 4 alternativas', dados: Q('Rascunho fictício da digitadora'), avisos: [] } });
ok('Lote da digitadora: a manual sobe com o rascunho', r.status === 200 && r.data.guardado === true && !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DR' AND n=4 AND tipo='manual' AND dados IS NOT NULL AND resolvida_em IS NULL").get(), JSON.stringify(r.data));
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_DR', itens: [] } });
ok('Lote da digitadora: reabrir o arquivo que já traz a questão completa tira o rascunho da leitura (PR 255, 12/12/2026)', !db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DR' AND n=4 AND resolvida_em IS NULL").get());
r = await call('/api/itens/digitador/rascunho', { method: 'POST', token: tAdm, body: { prova: 'PROVA_DR', n: 4, dados: Q('ADM pela rota do digitador') } });
ok('Rascunho: a rota do digitador não aceita o ADM', r.status === 401 || r.status === 403 || r.status === 404, r.status);
db.prepare("DELETE FROM lote_pendencias WHERE prova='PROVA_DR'").run();   // não interfere nos cartões conferidos adiante

// 06/12/2026: a manual montada na própria tela do lote resolve a pendência ao entrar no banco (antes ficava nas Pendências)
r = await call('/api/adm/lote/rascunho', { method: 'POST', token: tAdm, body: { prova: 'PROVA_W', n: 3, total: 5, disciplina: 'Física', motivo: 'imagem nas alternativas', dados: Q('Rascunho fictício do dipolo'), avisos: [] } });
ok('Lote do ADM: a manual sobe com o rascunho', r.status === 200 && !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_W' AND n=3 AND tipo='manual' AND dados IS NOT NULL AND resolvida_em IS NULL").get(), JSON.stringify(r.data));
r = await call('/api/itens/digitador', { method: 'POST', token: tAna, body: { disciplina: 'Física', dados: Q('Digitadora tentando fechar a pendência do ADM pelo lote'), avisos: [], lote: { prova: 'PROVA_W', n: 3 } } });
ok('Lote: o envio da digitadora não resolve a pendência que é do ADM', r.status === 200 && db.prepare("SELECT resolvida_em FROM lote_pendencias WHERE prova='PROVA_W' AND n=3").get().resolvida_em === null);
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Física', dados: Q('Dipolo fictício montado na tela do lote'), avisos: [], lote: { prova: 'PROVA_W', n: 3 } } });
const linhaW = db.prepare("SELECT resolvida_em, item_codigo FROM lote_pendencias WHERE prova='PROVA_W' AND n=3").get();
ok('Lote: a montada enviada pelo ADM resolve a pendência, com o código', r.status === 200 && linhaW.resolvida_em && linhaW.item_codigo === r.data.item.codigo, JSON.stringify(linhaW));
r = await call('/api/adm/lote/pendencias', { method: 'POST', token: tAdm, body: { prova: 'PROVA_W', itens: [] } });
ok('Lote: reabrir o arquivo mostra a questão como resolvida', r.data.resolvidas.some(x => x.n === 3 && x.codigo === linhaW.item_codigo), JSON.stringify(r.data));
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Física', dados: Q('Outra fictícia com lote estranho'), avisos: [], lote: { prova: '', n: 'x' } } });
ok('Lote: dado de lote inválido não atrapalha o envio', r.status === 200, JSON.stringify(r.data));

// ================= telas =================
const server = http.createServer(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); const request = new Request('https://atlas-api.test' + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks) }); const response = await worker.fetch(request, env); res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8798);
const K = S + 'katexpkg/package/dist/';
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const tipoDe = f => f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'application/javascript' : f.endsWith('.json') ? 'application/json' : f.endsWith('.css') ? 'text/css' : 'image/png';
await ctx.route('https://atlas.provasideal.com.br/**', route => { let f = new URL(route.request().url()).pathname.replace(/^\//, ''); if (f.endsWith('/') || f === '') f += 'index.html'; const p = REPO + f; if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) return route.fulfill({ status: 404, body: 'nf' }); route.fulfill({ status: 200, contentType: tipoDe(f), body: fs.readFileSync(p) }); });
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2 => { const p = new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/', ''); r2.fulfill({ status: 200, headers: { 'content-type': p.endsWith('.js') ? 'application/javascript' : p.endsWith('.css') ? 'text/css' : 'font/' + p.split('.').pop(), 'access-control-allow-origin': '*' }, body: fs.readFileSync(K + p) }); });
await ctx.route('https://accounts.google.com/**', r2 => r2.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}' }));
await ctx.route('https://script.google.com/**', r2 => r2.fulfill({ status: 200, contentType: 'text/html', body: '' }));
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route => { const u = route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev', 'http://localhost:8798'); const resp = await route.fetch({ url: u, headers: { ...route.request().headers(), origin: ORIGIN } }); route.fulfill({ response: resp }); });
const loteTela = {
  formato: 'atlas-lote-1', prova: 'PROVA_DO_DIGITADOR', manuais: [{ n: 3, disciplina: 'Matemática', motivo: 'equação do MathType' }],
  questoes: [
    { n: 1, disciplina: 'Literatura', situacao: 'direto', titulo: 'Fictícia um', dados: Q('Enunciado fictício da questão um do digitador', { 'texto-base': '<p>Texto-base fictício</p><p><img src="data:image/png;base64,' + PNG + '"></p>', referencia: 'Disponível em: http://exemplo.test. Acesso em: 1 jan. 2026.' }), avisos: [] },
    { n: 2, disciplina: 'Geografia', situacao: 'direto', titulo: 'Fictícia dois', dados: Q('Enunciado fictício da questão dois do digitador', { 'texto-base': '<p>Figura fictícia da dois</p><p><img src="data:image/png;base64,' + PNG + '"></p>', 'alt-a': '<p><span class="atlas-equation" data-latex="x^2">x^2</span></p>' }), avisos: [] },
    { n: 3, disciplina: 'Matemática', situacao: 'manual', titulo: 'Fictícia manual', motivo: 'equação do MathType', previa: '<p>Enunciado fictício da questão três, com equação.</p>' },
    { n: 4, disciplina: 'Filosofia', situacao: 'direto', titulo: 'Fictícia quatro', dados: Q('Enunciado fictício da questão quatro do digitador', { 'alt-a': '<p>Sócrates</p>', 'alt-b': '<p>Platão</p>', 'alt-c': '<p>Aristóteles</p>', 'alt-d': '<p>Kant</p>', 'alt-e': '<p>Hegel</p>' }), avisos: [] },
    { n: 5, disciplina: 'Química', situacao: 'direto', titulo: 'Fictícia cinco', dados: Q('Enunciado fictício da questão cinco do digitador', { 'alt-a': '<p>Sódio</p>', 'alt-b': '<p>Cloro</p>', 'alt-c': '<p>Ferro</p>', 'alt-d': '<p>Cobre</p>', 'alt-e': '<p>Zinco</p>' }), avisos: [] }
  ]
};
const arquivoLote = { name: 'PROVA_DO_DIGITADOR.lote.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(loteTela), 'utf8') };
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
const foto = async (pg, nome) => { if (process.env.ATLAS_PRINTS) await pg.screenshot({ path: process.env.ATLAS_PRINTS + '/' + nome + '.png', fullPage: true }); };   // prints para conferir a olho
// --- digitador entra pelo cartão Professor e cai na área dele ---
db.exec('DELETE FROM login_rate_limits'); await page.goto('https://atlas.provasideal.com.br/atlas/'); await page.click('[data-role="Professor"]'); await page.fill('#email', 'ana.lima'); await page.click('#loginButton'); await page.waitForSelector('#code-step:not([hidden])'); await page.fill('#code', lastCode()); await page.click('#verifyButton');
await page.waitForURL(/digitador-lote\.html/); await page.waitForSelector('#box-arquivo');
ok('Tela Dig: cai direto na área do lote, com as duas abas', page.url().endsWith('digitador-lote.html') && (await page.$$eval('.abas-dig a', as => as.map(a => a.textContent).join('|'))) === 'Enviar lote de provas antigas|Enviar questões (uma por vez)' && (await page.textContent('#usuario-nome')) === 'Ana Lima');
ok('Tela Dig: não tem "Eliminar" nem "Distribuir as questões aos professores"', await page.isHidden('#i-eliminar') && !(await page.content()).includes('admin-conferir.html') && !(await page.content()).includes('Distribuir'));
await page.setInputFiles('#arquivo', arquivoLote);
await page.waitForSelector('#box-previa:not([hidden])');
await page.waitForFunction(() => /banco/.test(document.querySelector('#app-status').textContent));
ok('Tela Dig: confere as repetidas e conta o lote', (await page.textContent('#c-direto')) === '4' && (await page.textContent('#c-manual')) === '1' && (await page.textContent('#t-manual')).includes('para o ADM inserir'), await page.textContent('#app-status'));
await page.waitForFunction(() => true); await page.waitForTimeout(300);
ok('Tela Dig: a manual da rotina já foi para as pendências do ADM', db.prepare("SELECT tipo, autor_id FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3").get()?.autor_id === anaId);
await page.click('#conferir'); await page.waitForSelector('#insp:not([hidden])');
ok('Tela Dig: o botão devolve a questão ao ADM', (await page.textContent('#i-tirar')).includes('Devolver ao ADM'), await page.textContent('#i-tirar'));
await foto(page, '1-digitador-lote');
await page.click('#i-aprovar');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('02'));
await page.click('#i-tirar'); await page.waitForSelector('#i-repr:not([hidden])');
await page.click('#repr-ok'); await page.waitForTimeout(100);
ok('Tela Dig: reprovar pede o motivo antes de mandar', (await page.textContent('#repr-erro')).includes('não conseguiu fazer') && !db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=2").get());
await foto(page, '5-digitador-reprovar');
await page.fill('#repr-texto', 'A figura fictícia saiu cortada e não consegui ajustar.'); await page.click('#repr-ok');
await page.waitForFunction(() => /devolvida ao Administrador/.test(document.querySelector('#app-status').textContent));
const linha2 = db.prepare("SELECT * FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=2").get();
ok('Tela Dig: reprovar manda a questão inteira para o ADM na hora, com o motivo', linha2?.tipo === 'reprovada' && linha2.motivo.includes('saiu cortada') && linha2.total === 5 && linha2.arquivo === 'PROVA_DO_DIGITADOR' && (await page.textContent('#c-manual')) === '2', JSON.stringify(linha2).slice(0, 200));
ok('Tela Dig: a imagem da questão reprovada subiu para o ATLAS (nada de data URI no banco)', /atlas:img\/[0-9a-f]{32}/.test(linha2.dados) && !/data:image/.test(linha2.dados) && linha2.dados.includes('atlas-equation'));
await page.click('#i-editar'); await page.waitForSelector('#i-edit:not([hidden])');
await page.evaluate(() => { RICH.write('comando', 'Enunciado fictício da quatro, corrigido pela digitadora'); });
await page.click('#i-salvar'); await page.waitForTimeout(150);
await page.click('#i-aprovar'); await page.waitForTimeout(150);
await page.click('#i-aprovar'); await page.waitForTimeout(200);
ok('Tela Dig: três aprovadas prontas para enviar', (await page.textContent('#enviar')).includes('3 questões aprovadas'), await page.textContent('#enviar'));
await page.click('#enviar');
await page.waitForSelector('#resultado:not([hidden])', { timeout: 20000 });
ok('Tela Dig: o resumo diz que as manuais já foram para o ADM', (await page.textContent('#resultado')).includes('3 questões enviadas') && (await page.textContent('#resultado')).includes('já foram para o ADM'), (await page.textContent('#resultado')).slice(0, 200));
const doDig = db.prepare("SELECT i.codigo, i.autor_id, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE json_extract(v.dados,'$.comando') LIKE '%do digitador%' OR json_extract(v.dados,'$.comando') LIKE '%corrigido pela digitadora%'").all();
ok('Tela Dig: as três chegaram ao banco no nome da digitadora', doDig.length === 3 && doDig.every(l => l.autor_id === anaId), JSON.stringify(doDig.map(l => l.codigo)));
ok('Tela Dig: a imagem do lote virou arquivo do ATLAS', doDig.some(l => /atlas:img\/[0-9a-f]{32}/.test(JSON.parse(l.dados)['texto-base'])));
{ const ed = doDig.find(l => l.dados.includes('corrigido pela digitadora')); const avs = JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao='item_enviado' AND item_id=(SELECT id FROM itens WHERE codigo=?)").get(ed.codigo).detalhe).avisos || [];
// 04/12/2026: "o digitador corrigiu esta questão" é aviso sem ação: não vai mais ao Supervisor (AtlasRich.avisosUteis)
ok('Tela Dig: a correção do digitador não vira aviso ao Supervisor (aviso sem ação)', !avs.some(a => /corrigiu esta quest/i.test(a.problema || '')), JSON.stringify(avs)); }
await page.click('.abas-dig a[href="digitador.html"]'); await page.waitForURL(/digitador\.html/); await page.waitForSelector('#es-form');
ok('Tela Dig: a segunda aba é a tela de enviar uma questão por vez, com a volta para o lote', (await page.$$eval('.abas-dig a.on', as => as.map(a => a.textContent).join(''))) === 'Enviar questões (uma por vez)');
await page.goto('https://atlas.provasideal.com.br/atlas/professor.html'); await page.waitForURL(/digitador-lote\.html/);
ok('Tela Dig: fora das duas páginas dele, volta para a área do lote', page.url().endsWith('digitador-lote.html'));
ok('Tela Dig: sem erros de JavaScript', errors.length === 0, errors.join(' | '));

// --- ADM: o lote com o botão Eliminar ---
const padm = await ctx.newPage(); const errosAdm = []; padm.on('pageerror', e => errosAdm.push(e.message)); padm.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
await padm.goto('https://atlas.provasideal.com.br/atlas/admin-enviar-lote.html');
await padm.evaluate(t => sessionStorage.setItem('atlas_adm_token', t), tAdm);
await padm.reload(); await padm.waitForSelector('#box-arquivo');
await padm.setInputFiles('#arquivo', arquivoLote);
await padm.waitForSelector('#box-previa:not([hidden])');
await padm.waitForSelector('#box-repetidas:not([hidden])');
ok('Tela ADM: as que a digitadora já enviou aparecem como "já estão no banco"', (await padm.textContent('#c-repetida')) === '2' /* a 1 e a 5; a 4 foi corrigida por ela e o texto mudou */, await padm.textContent('#c-repetida'));
ok('Tela ADM: a reprovada pela digitadora continua pendente depois de o ADM abrir o lote', !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=2 AND tipo='reprovada'").get());
await padm.evaluate(() => { abrirInspecao(4); });;
ok('Tela ADM: o botão "Eliminar — não entra no banco" existe', await padm.isVisible('#i-eliminar') && (await padm.textContent('#i-eliminar')).includes('não entra no banco'));
await padm.click('#i-eliminar'); await padm.waitForSelector('#i-elim:not([hidden])');
ok('Tela ADM: eliminar pede o motivo, numa lista', (await padm.$$eval('input[name="elim-motivo"]', rs => rs.map(x => x.value).join('|'))) === 'Questão com erro grave|Fora do padrão da escola|Conteúdo desatualizado|Outro' && (await padm.textContent('#elim-tit')).includes('04'));
await foto(padm, '2-adm-eliminar');
await padm.check('input[name="elim-motivo"][value="Outro"]'); await padm.click('#elim-ok'); await padm.waitForTimeout(100);
ok('Tela ADM: "Outro" sem explicação não elimina', (await padm.textContent('#elim-erro')).includes('Explique') && await padm.isVisible('#i-elim'));
await padm.fill('#elim-detalhe', 'A prova inteira está sem o zero antes da vírgula.'); await padm.click('#elim-ok');
await padm.waitForFunction(() => /eliminada/.test(document.querySelector('#app-status').textContent));
await padm.click('.lote .f[data-f="faltam"]'); ok('Tela ADM: em "Faltam" a eliminada some da lista', !(await padm.$$eval('#tbody tr', ls => ls.some(l => l.children[0].textContent.trim() === '04'))));
await padm.click('.lote .f[data-f="eliminadas"]'); await padm.waitForTimeout(50);
ok('Tela ADM: a eliminada sai da conferência e aparece marcada na tabela', (await padm.$$eval('#tbody tr', ls => ls.filter(l => l.children[0].textContent.trim() === '04').map(l => l.children[3].textContent.trim()).join(''))) === 'eliminada' && await padm.evaluate(() => enviaveis().every(q => q.n !== 4)));
await padm.click('.lote .f[data-f="faltam"]');
ok('Tela ADM: a eliminação ficou gravada com o motivo', (() => { const l = db.prepare("SELECT tipo, motivo, detalhe FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=4").get(); return l.tipo === 'eliminada' && l.motivo === 'Outro' && l.detalhe.includes('zero antes'); })());
await padm.setInputFiles('#arquivo', []); await padm.click('#trocar'); await padm.setInputFiles('#arquivo', arquivoLote); await padm.waitForSelector('#box-previa:not([hidden])');
await padm.waitForFunction(() => typeof LOTE === 'object' && LOTE && LOTE.questoes.some(q => q.eliminada));
ok('Tela ADM: ao recarregar o lote, a eliminada continua fora', await padm.evaluate(() => LOTE.questoes.find(q => q.n === 4).eliminada === true && visiveis().every(q => q.n !== 4)));
ok('Tela ADM (lote): sem erros de JavaScript', errosAdm.length === 0, errosAdm.join(' | '));

// --- ADM: o quadro de Pendências na área do Administrador ---
await padm.goto('https://atlas.provasideal.com.br/atlas/admin.html'); await padm.waitForSelector('#pendencias-box');
const textoBox = await padm.textContent('#pendencias-box');
ok('Área do ADM: o quadro de Pendências aparece no topo, com a contagem', (await padm.textContent('#pendencias-box h2')).startsWith('Pendências') && Number(await padm.textContent('#pendencias-box .pend-n')) >= 3, textoBox.slice(0, 160));
ok('Área do ADM: mostra a questão que a leitura não completou, o conserto e a retirada', textoBox.includes('Q03 · Matemática · PROVA_DO_DIGITADOR') && textoBox.includes('equação do MathType') && textoBox.includes('PROVA_DO_DIGITADOR') && textoBox.includes('Pedido de conserto da questão ' + codAprovado) && textoBox.includes('Telma Paes'), textoBox.slice(0, 300));
// 04/12/2026: a questão que a rotina não leu sobe com o rascunho quando o ADM abre o lote, e vira cartão próprio
const SEL3 = '.pend-linha[data-tipo="consertar"]:has-text("Q03")';
ok('Área do ADM: a não lida vem com o problema em destaque', (await padm.textContent(SEL3 + ' .pend-prob')).includes('equação do MathType') && !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3 AND tipo='manual' AND dados IS NOT NULL").get(), await padm.textContent(SEL3));
await padm.click(SEL3 + ' button.pend-btn'); await padm.waitForSelector('.pend-aberta .pend-motivo');
await foto(padm, '3-adm-pendencias');
ok('Área do ADM: abrir mostra "O que falta" e quem mandou é a leitura automática', (await padm.textContent('.pend-aberta .pend-motivo')).startsWith('O que falta: ') && (await padm.textContent('.pend-aberta .pend-origem')).includes('leitura automática'), await padm.textContent('.pend-aberta .pend-origem'));
ok('Área do ADM: "Abrir a questão" leva ao editor do lote com a questão', /admin-enviar-lote\.html\?consertar=\d+$/.test(await padm.getAttribute('.pend-aberta a.pend-btn', 'href')) && (await padm.textContent('.pend-aberta a.pend-btn')).includes('Abrir a questão'));
await padm.click('.pend-aberta button.pend-btn:has-text("Já inseri por fora")');
await padm.waitForFunction(() => !document.querySelector('.pend-linha[data-tipo="consertar"]') || ![...document.querySelectorAll('.pend-linha[data-tipo="consertar"]')].some(l => l.textContent.includes('Q03')));
ok('Área do ADM: "Já inseri por fora" tira a questão das pendências', !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3 AND resolvida_em IS NOT NULL").get());
// 11/12/2026: na lista do lote, um botão só ("Ver questão"); "Já inseri por fora" fica dentro da questão, com confirmação
db.exec("UPDATE lote_pendencias SET resolvida_em = NULL, dados = NULL WHERE prova = 'PROVA_DO_DIGITADOR' AND n = 3");
await padm.reload(); await padm.waitForSelector('.pend-linha[data-tipo="lote"]');
await padm.locator('.pend-linha[data-tipo="lote"]', { hasText: 'PROVA_DO_DIGITADOR' }).locator('button.pend-btn').click();
await padm.waitForSelector('.pend-lista li');
{ const li = padm.locator('.pend-lista li', { hasText: 'Q03' });
  const href = await li.locator('a.pend-btn').getAttribute('href');
  ok('Lista do lote: um botão só, "Ver questão", que leva à questão com a pendência', (await li.locator('a.pend-btn').textContent()) === 'Ver questão' && /admin-enviar-lote\.html\?prova=PROVA_DO_DIGITADOR&n=3&pend=\d+$/.test(href) && (await padm.locator('.pend-lista button:has-text("Já inseri")').count()) === 0, href);
  await padm.addInitScript(conteudo => { window.showDirectoryPicker = async () => {
    const arq = { kind: 'file', name: 'PROVA_DO_DIGITADOR.lote.json', getFile: async () => new File([conteudo], 'PROVA_DO_DIGITADOR.lote.json', { type: 'application/json' }) };
    const sub = { kind: 'directory', name: 'JÁ NO BANCO', getFileHandle: async n => { if (n === arq.name) return arq; throw new Error('nf'); }, values: async function* () {} };
    return { kind: 'directory', name: 'INSERIR QUESTÕES ATLAS', getFileHandle: async () => { throw new Error('nf'); }, values: async function* () { yield sub; } }; }; }, JSON.stringify(loteTela));
  await padm.goto('https://atlas.provasideal.com.br/atlas/' + href); await padm.waitForSelector('#box-arquivo');
  ok('Vindo das Pendências: quadro grande pede o arquivo, com o nome dele', await padm.isVisible('#alvo-box') && (await padm.textContent('#alvo-box .alvo-nome')) === 'PROVA_DO_DIGITADOR.lote.json' && (await padm.textContent('#alvo-box .alvo-tit')).includes('Q03'), await padm.textContent('#alvo-box'));
  await foto(padm, '9-adm-quadro-arquivo');
  // 11/12/2026: com a pasta INSERIR QUESTÕES ATLAS ligada, um clique acha o arquivo (aqui numa subpasta)
  ok('Vindo das Pendências: o quadro tem o botão que abre o arquivo da pasta', await padm.isVisible('#alvo-abrir'));
  await padm.click('#alvo-abrir'); await padm.waitForSelector('#insp:not([hidden])');
  ok('Vindo das Pendências: escolhido o arquivo, o quadro some e a questão abre', await padm.isHidden('#alvo-box'));
  ok('Dentro da questão: aparece "Já inseri por fora"', await padm.isVisible('#i-fora') && (await padm.textContent('#i-tit')).includes('03'), await padm.textContent('#i-tit'));
  await padm.click('#i-fora'); await padm.waitForSelector('#i-fora-box:not([hidden])');
  ok('Dentro da questão: "Já inseri por fora" pede confirmação antes', !db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3 AND resolvida_em IS NOT NULL").get() && await padm.isDisabled('#i-aprovar'));
  await foto(padm, '8-adm-ja-inseri');
  await padm.click('#fora-ok'); await padm.waitForFunction(() => /já inserida por fora/.test(document.querySelector('#app-status').textContent));
  ok('Dentro da questão: confirmado, a questão sai das Pendências', !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3 AND resolvida_em IS NOT NULL").get() && await padm.isHidden('#insp'));
  await padm.goto('https://atlas.provasideal.com.br/atlas/admin.html'); await padm.waitForSelector('#pendencias-box'); }
ok('Área do ADM: o conserto leva à página das questões', (await padm.getAttribute('.pend-linha[data-tipo="conserto"] a.pend-btn', 'href')) === 'admin-questoes.html');
db.exec("INSERT INTO adm_avisos (tipo, titulo, texto, link) VALUES ('selecao', 'Seleção de Literatura recebida (1ª série REG)', 'Com 10 questões.', 'admin-selecoes.html?id=1')");
await padm.reload(); await padm.waitForSelector('.pend-linha[data-tipo="aviso"]');
await padm.click('.pend-linha[data-tipo="aviso"] button.pend-btn');
await padm.waitForFunction(() => !document.querySelector('.pend-linha[data-tipo="aviso"]'));
ok('Área do ADM: "Marcar como visto" some com o aviso', !!db.prepare("SELECT 1 FROM adm_avisos WHERE titulo LIKE 'Seleção de Literatura%' AND visto_em IS NOT NULL").get());
await padm.click('.pend-elim summary');
ok('Área do ADM: as eliminadas ficam num registro, com o motivo e o "Desfazer"', (await padm.textContent('.pend-elim')).includes('PROVA_DO_DIGITADOR') && (await padm.textContent('.pend-elim')).includes('zero antes') && (await padm.textContent('.pend-elim')).includes('Desfazer'), (await padm.textContent('.pend-elim')).slice(0, 200));
// --- Questão para consertar: ver a questão e a prova ali mesmo; editar e enviar ao banco ---
const SEL2 = '.pend-linha[data-tipo="consertar"]:has-text("PROVA_DO_DIGITADOR")';
ok('Área do ADM: a reprovada pela digitadora aparece como "Questão para consertar"', (await padm.textContent(SEL2)).includes('Q02 · Geografia · PROVA_DO_DIGITADOR') && (await padm.textContent(SEL2)).includes('Reprovada pelo digitador') && (await padm.textContent(SEL2)).includes('Enviada por Ana Lima'), await padm.textContent(SEL2));
await padm.click(SEL2 + ' button.pend-btn'); const AB = '.pend-aberta[data-conserto="' + linha2.id + '"]'; await padm.waitForSelector(AB);
await padm.waitForSelector(AB + ' .katex', { timeout: 10000 }).catch(() => {});
const txAb = await padm.textContent(AB);
ok('Consertar: mostra a prova, "2 de 5", a disciplina e quem mandou', (await padm.$$eval(AB + ' .pend-origem div', ds => ds.map(d => d.textContent).join('|'))) === 'ProvaPROVA_DO_DIGITADOR|Questão2 de 5|DisciplinaGeografia|Quem mandouAna Lima', await padm.textContent(AB + ' .pend-origem'));
ok('Consertar: o motivo do digitador aparece em destaque', (await padm.textContent(AB + ' .pend-motivo')) === 'Motivo do digitador: A figura fictícia saiu cortada e não consegui ajustar.', await padm.textContent(AB + ' .pend-motivo'));
ok('Consertar: mostra o caminho do Word na pasta do digitador, com "Copiar o caminho"', (await padm.textContent(AB + ' .pend-arq code')) === 'INSERIR QUESTÕES ATLAS\\Ana Lima\\PROVA_DO_DIGITADOR.docx' && (await padm.textContent(AB + ' .pend-arq button')) === 'Copiar o caminho', await padm.textContent(AB + ' .pend-arq'));
ok('Consertar: a questão aparece montada, com a imagem e o gabarito marcado', txAb.includes('Enunciado fictício da questão dois do digitador') && (await padm.textContent(AB + ' li.certa')).replace(/\s+/g, ' ').includes('B)dois— gabarito') && (await padm.$$eval(AB + ' .pend-questao li', ls => ls.length)) === 5
  && /^https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?/.test(await padm.getAttribute(AB + ' .pend-questao img', 'src')), (await padm.textContent(AB + ' .pend-questao')).slice(0, 200));
ok('Consertar: a equação é desenhada (KaTeX carregado só quando precisa)', (await padm.$$eval(AB + ' .pend-questao .katex', xs => xs.length)) >= 1);
ok('Consertar: os três botões do mockup', (await padm.$$eval(AB + ' > .pend-acoes .pend-btn', bs => bs.map(b => b.textContent).join('|'))) === 'Abrir a questão — ajustar ou confirmar|Eliminar — não entra no banco|Deixar para depois');
await foto(padm, '6-adm-consertar');
await padm.click(AB + ' > .pend-acoes button:has-text("Eliminar")'); await padm.waitForSelector(AB + ' .pend-elimina');
ok('Consertar: Eliminar pede o motivo, na mesma lista do lote', (await padm.$$eval(AB + ' .pend-elimina input[type=radio]', rs => rs.map(x => x.value).join('|'))) === 'Questão com erro grave|Fora do padrão da escola|Conteúdo desatualizado|Outro');
await padm.check(AB + ' .pend-elimina input[value="Outro"]'); await padm.click(AB + ' .pend-elimina button.pend-btn'); await padm.waitForTimeout(100);
ok('Consertar: "Outro" sem explicação não elimina', (await padm.textContent(AB + ' .pend-elimina .pend-erro')).includes('Explique') && db.prepare("SELECT tipo FROM lote_pendencias WHERE id=?").get(linha2.id).tipo === 'reprovada');
await padm.click(AB + ' > .pend-acoes button:has-text("Deixar para depois")'); await padm.waitForFunction(() => !document.querySelector('.pend-aberta'));
ok('Consertar: "Deixar para depois" fecha e a pendência continua', (await padm.textContent(SEL2 + ' button.pend-btn')) === 'Ver a questão' && db.prepare("SELECT resolvida_em FROM lote_pendencias WHERE id=?").get(linha2.id).resolvida_em === null);
// eliminar de verdade a da PROVA_Z2 (criada só para isto)
await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ prova: 'PROVA_Z2', n: 3, dados: dadosZ }) });
await padm.reload(); const SELZ2 = '.pend-linha[data-tipo="consertar"]:has-text("PROVA_Z2")'; await padm.waitForSelector(SELZ2);
await padm.click(SELZ2 + ' button.pend-btn'); await padm.click('.pend-aberta > .pend-acoes button:has-text("Eliminar")'); await padm.click('.pend-elimina button.pend-btn');
await padm.waitForFunction(() => !document.querySelector('.pend-aberta'));
ok('Consertar: Eliminar tira a questão das Pendências e deixa o registro, com o motivo', (() => { const l = db.prepare("SELECT tipo, motivo FROM lote_pendencias WHERE prova='PROVA_Z2' AND n=3").get(); return l.tipo === 'eliminada' && l.motivo === 'Questão com erro grave'; })() && !(await padm.$(SELZ2)));
r = await call('/api/itens/digitador/consertar', { method: 'POST', token: tAna, body: corpoZ({ prova: 'PROVA_Z2', n: 3, dados: dadosZ }) });
ok('Consertar: o digitador não reabre uma questão que o ADM eliminou', r.status === 409, r.status);
// editar e enviar ao banco
await padm.click(SEL2 + ' button.pend-btn'); await padm.waitForSelector(AB);
ok('Consertar: "Editar e enviar ao banco" leva à tela do lote com esta questão', (await padm.getAttribute(AB + ' > .pend-acoes a.pend-btn', 'href')) === 'admin-enviar-lote.html?consertar=' + linha2.id);
await padm.click(AB + ' > .pend-acoes a.pend-btn'); await padm.waitForSelector('#insp:not([hidden])');
ok('Editar: abre a questão com quem mandou, o motivo e a prova', (await padm.textContent('#i-manual')).includes('Mandada por Ana Lima para consertar · questão 2 de 5') && (await padm.textContent('#i-manual')).includes('saiu cortada') && (await padm.textContent('#i-manual')).includes('PROVA_DO_DIGITADOR.docx') && (await padm.textContent('#l-sub')).includes('Questão 2 de 5'), await padm.textContent('#i-manual'));
ok('Editar: a imagem já guardada no ATLAS aparece na questão', (await padm.$$eval('#i-base img', xs => xs.length)) === 1 && (await padm.textContent('#i-cmd')).includes('questão dois do digitador'));
await padm.click('#i-editar'); await padm.waitForSelector('#i-edit:not([hidden])');
await padm.evaluate(() => { RICH.write('comando', 'Enunciado fictício da dois, consertado pelo Administrador'); });
await padm.click('#i-salvar'); await padm.waitForTimeout(150);
await foto(padm, '7-adm-consertar-editar');
await padm.click('#i-aprovar'); await padm.waitForTimeout(150);
ok('Editar: uma questão pronta para enviar', (await padm.textContent('#enviar')).includes('1 questão aprovada'), await padm.textContent('#enviar'));
await padm.click('#enviar');
// 11/12/2026: depois de enviar, a próxima questão das Pendências abre sozinha
await padm.waitForFunction(id => location.search === '?consertar=' + id && /Agora a próxima/.test(document.querySelector('#app-status').textContent), linhaZ.id, { timeout: 15000 }).catch(() => {});
ok('Editar: depois de enviar, abre sozinha a próxima questão para consertar', padm.url().endsWith('?consertar=' + linhaZ.id) && await padm.isVisible('#insp') && (await padm.textContent('#app-status')).includes('Agora a próxima') && await padm.isHidden('#resultado'), padm.url() + ' | ' + await padm.textContent('#app-status'));
const feita = db.prepare("SELECT resolvida_em, item_codigo FROM lote_pendencias WHERE id=?").get(linha2.id);
const noBanco = db.prepare("SELECT i.situacao, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?").get(feita.item_codigo);
ok('Editar: a questão entra no banco, em análise, com o conserto e a imagem', /^X\d{7}$/.test(feita.item_codigo) && noBanco?.situacao === 'analise' && noBanco.dados.includes('consertado pelo Administrador') && /atlas:img\/[0-9a-f]{32}/.test(noBanco.dados), JSON.stringify(feita));
ok('Editar: ao enviar, a pendência sai sozinha', !!feita.resolvida_em && (await padm.textContent('#app-status')).includes('saiu das suas Pendências'), await padm.textContent('#app-status'));
ok('Editar: o lote do ADM não foi mexido (consertar não sincroniza a lista da prova)', !!db.prepare("SELECT 1 FROM lote_pendencias WHERE prova='PROVA_DO_DIGITADOR' AND n=3").get());
r = await call('/api/adm/pendencias/lote/' + linha2.id, { token: tAdm });
ok('Editar: a questão resolvida não abre de novo', r.status === 404, r.status);
r = await call('/api/itens/digitador/pendencias', { method: 'POST', token: tAna, body: { prova: 'PROVA_DO_DIGITADOR', itens: [{ n: 2, disciplina: 'Geografia', tipo: 'reprovada', motivo: 'reprovada: x' }] } });
ok('Digitador fica sabendo que o ADM resolveu, com o código', r.data.resolvidas.some(x => x.n === 2 && x.codigo === feita.item_codigo) && !r.data.com_adm.includes(2), JSON.stringify(r.data));
// a digitadora abre o arquivo de novo: a resolvida aparece como resolvida, fora da conferência
await page.goto('https://atlas.provasideal.com.br/atlas/digitador-lote.html'); await page.waitForSelector('#box-arquivo'); await page.setInputFiles('#arquivo', arquivoLote);
await page.waitForFunction(() => typeof LOTE === 'object' && LOTE && LOTE.questoes.some(q => q.resolvida !== undefined));
await page.click('.lote .f[data-f="eliminadas"]'); await page.waitForTimeout(50);
ok('Tela Dig: ao reabrir o lote, a questão que o ADM resolveu aparece como "resolvida pelo ADM", com o código', (await page.$$eval('#tbody tr', ls => ls.filter(l => l.children[0].textContent.trim() === '02').map(l => l.children[3].textContent.trim() + '|' + l.children[5].textContent.trim()).join(''))) === 'resolvida pelo ADM|O ADM consertou e enviou ao banco: código ' + feita.item_codigo + '.' && await page.evaluate(() => visiveis().every(q => q.n !== 2)));
await page.click('.lote .f[data-f="faltam"]');
ok('Tela Dig: sem erros de JavaScript depois de reabrir', errors.length === 0, errors.join(' | '));
await padm.goto('https://atlas.provasideal.com.br/atlas/admin.html'); await padm.waitForSelector('#pendencias-box');
ok('Área do ADM: a questão enviada saiu do quadro; a outra continua', !(await padm.$(SEL2)) && !!(await padm.$('.pend-linha[data-tipo="consertar"]:has-text("PROVA_Z ")')));
ok('Área do ADM: sem erros de JavaScript', errosAdm.length === 0, errosAdm.join(' | '));
// --- o mesmo quadro no painel /adm/ ---
await padm.goto('https://atlas.provasideal.com.br/atlas/adm/');  // 13/12/2026: Pendências ficam no ADM do ATLAS
 await padm.waitForSelector('#pendencias-box', { timeout: 15000 });
await foto(padm, '4-painel-adm');
ok('ADM do ATLAS: o mesmo quadro de Pendências aparece', (await padm.textContent('#pendencias-box')).includes('Pedido de conserto') && (await padm.getAttribute('.pend-linha[data-tipo="conserto"] a.pend-btn', 'href')) === '../admin-questoes.html');
ok('Painel /adm/: a questão para consertar abre na tela de editar (o painel não carrega as imagens do ATLAS)', (await padm.getAttribute('.pend-linha[data-tipo="consertar"] a.pend-btn', 'href')) === '../admin-enviar-lote.html?consertar=' + linhaZ.id && !(await padm.$('.pend-aberta')));
ok('Painel /adm/: sem erros de JavaScript', errosAdm.length === 0, errosAdm.join(' | '));
ok('Nenhum e-mail foi para o Gmail do ADM em todo o teste', paraAdm().length === 0, JSON.stringify(paraAdm()).slice(0, 200));
ok('Telas: nenhum alert/confirm', dialogs.length === 0, dialogs.join('|'));
await browser.close(); server.close();

for (const [s, n, e] of results) console.log(s, n, e ? '— ' + e : '');
console.log(results.filter(r => r[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
