// Pedidos, Pix e comprovante do portal no ATLAS (etapa 2, bloco C, 13/12/2026): migração 0035 e as operações
// de portal-pedidos.js, de ponta a ponta pelo proxy do portal (virada ligada). Banco em memória, R2 e e-mail
// simulados. Alunos fictícios (RA 99999 e 99998). Chave Pix fictícia.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const atlas = (await import('../worker.js')).default;
const { crc16, payloadPix } = await import('../portal-pedidos.js');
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
  IMAGENS: { put: async (k, v, o) => { r2.set(k, { bytes: new Uint8Array(v), o }); }, delete: async k => { r2.delete(k); }, get: async k => r2.get(k) || null } };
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

/* ---------- migração ---------- */
ok('Schema 37', db.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '37');
{ const m = new DatabaseSync(':memory:');
  m.exec(sql.split('-- ---------- v35 ----------')[0]);
  m.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/migrations/0035_portal_pedidos.sql', 'utf8'));
  ok('Migração 0035 sobre o schema anterior: portal_pedidos e versão 35', !!m.prepare("SELECT 1 FROM sqlite_master WHERE name='portal_pedidos'").get() &&
    m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '35'); }

/* ---------- Pix: CRC16 e BR Code ---------- */
ok('CRC16-CCITT do vetor padrão "123456789" = 29B1', crc16('123456789') === '29B1');
{ const p = payloadPix('chave-ficticia-0000', 'João Ficção da Silva Teste Longo', 'Belém', 15, 'PED20270210120000ABC');
  ok('BR Code: campos na ordem, nome e cidade sem acento e cortados, valor 15.00, CRC no fim',
    p.startsWith('000201') && p.includes('0014br.gov.bcb.pix0119chave-ficticia-0000') && p.includes('540515.00') && p.includes('5925Joao Ficcao da Silva Tes') &&
    p.includes('6005Belem') && p.includes('62240520PED20270210120000ABC') && p.slice(-8, -4) === '6304' && crc16(p.slice(0, -4)) === p.slice(-4), p); }

/* ---------- dados fictícios ---------- */
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano, email_pessoal) VALUES ('99999','Aluno Fictício Sete','BC','7º ANO','7EFA','EF2','10/05/2014','',2027,'familia@example.com')").run();
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('99998','Aluna Fictícia Médio','BC','2ª SÉRIE','2EMA','EM','01/03/2010','52998224725',2027)").run();
db.exec(`INSERT INTO olimp_olimpiadas (id, grupo_id, sigla, nome) VALUES ('OBMEP-T','SELETA','OBT','Olimpíada Teste'), ('OBF-T','OBF','OBFT','Física Teste');
  INSERT INTO olimp_competicoes (id, olimpiada_id, nome, edicao, ano, fase, serie_min, serie_max, data_prova, abertura, prazo_oficial, valor) VALUES
    ('OBT-2027-1','OBMEP-T','OBT 2027 1ª fase','1ª',2027,'1ª fase',6,9,'2027-05-01','2027-02-01','2027-03-01',15),
    ('OBT-2027-B','OBMEP-T','OBT 2027 fase B','1ª',2027,'1ª fase',6,9,'2027-05-01','2027-02-01','2027-03-01',25),
    ('OBF-2027-2','OBF-T','OBF 2027 2ª fase','2ª',2027,'2ª fase',6,12,'2027-06-01','2027-02-01','2027-03-01',20),
    ('OBT-2027-F','OBMEP-T','OBT 2027 fechada','1ª',2027,'1ª fase',6,9,'2027-05-01','2027-01-01','2027-01-20',15),
    ('OBT-2027-EM','OBMEP-T','OBT 2027 só médio','1ª',2027,'1ª fase',10,12,'2027-05-01','2027-02-01','2027-03-01',15);
  UPDATE olimp_competicoes SET exige_classificacao = 1 WHERE id = 'OBF-2027-2';`);
const t1 = sessao('99999'), t2 = sessao('99998');

/* ---------- catálogo e validação ---------- */
let r = await portal('getCatalogoGrupo', 'SELETA');
ok('Catálogo do grupo vem do ATLAS', r.ok && r.data.some(c => c.id === 'OBT-2027-1' && c.valor === 15 && c.status === 'ABERTA'), JSON.stringify(r).slice(0, 300));
r = await portal('getCatalogoGrupo', 'NADA');
ok('Grupo inexistente: recusado', !r.ok && /Grupo inválido/.test(r.error));
r = await portal('validarCompeticaoSerie', 'OBT-2027-1', t1);
ok('Validar série: 7º ano pode, com nível', r.ok && r.data.ok === true && r.data.nome === 'Aluno Fictício Sete', JSON.stringify(r));
r = await portal('validarCompeticaoSerie', 'OBT-2027-EM', t1);
ok('Validar série: 7º ano não pode a do médio', r.ok && r.data.ok === false && /sua série/.test(r.data.mensagem), JSON.stringify(r));
r = await portal('validarCompeticaoSerie', 'OBF-2027-2', t1);
ok('Fase de classificados: fora da lista de elegíveis, recusa', r.ok && r.data.ok === false && /elegíveis/.test(r.data.mensagem), JSON.stringify(r));
r = await portal('validarCompeticaoSerie', 'OBT-2027-1', 'f'.repeat(64));
ok('Sessão inválida: recusa', !r.ok && /sessão expirou/.test(r.error));
r = await portal('verificarCarrinhoAluno', t1, ['OBT-2027-1', 'OBT-2027-B']);
ok('Carrinho válido sem conflitos', r.ok && r.data.ok === true && r.data.conflitos.length === 0, JSON.stringify(r));
r = await portal('verificarCarrinhoAluno', t1, ['OBT-2027-F']);
ok('Carrinho com competição encerrada: recusa', !r.ok && /não está disponível/.test(r.error), JSON.stringify(r));

/* ---------- criar pedido: um Pix por inscrição ---------- */
r = await portal('criarPedido', t1, ['OBT-2027-1', 'OBT-2027-B']);
ok('Dois itens viram dois pedidos (R$ 15 e R$ 25, total 40)', r.ok && r.data.quantidade === 2 && r.data.totalGeral === 40 && r.data.pedidos.every(p => /^PED-\d{8}-\d{6}-[0-9A-F]{6}$/.test(p.pedidoId)), JSON.stringify(r));
const [pA, pB] = r.ok ? r.data.pedidos.map(p => p.pedidoId) : [];
ok('Aviso por e-mail ao responsável, um por pedido', emails.filter(e => e.to === 'familia@example.com').length === 2 && /aguardando comprovante/.test(emails[0]?.text || ''), JSON.stringify(emails[0]).slice(0, 300));
ok('Nível gravado no pedido', db.prepare('SELECT nivel FROM portal_pedidos WHERE id = ?').get(pA)?.nivel !== undefined);
r = await portal('criarPedido', t1, ['OBT-2027-1']);
ok('Pedido repetido para a mesma competição: recusado', !r.ok && /já possui um pedido/.test(r.error), JSON.stringify(r));
r = await portal('verificarInscricaoExistente', t1, 'OBT-2027-1');
ok('Inscrição existente: aguardando comprovante', r.ok && r.data.existe === true && r.data.status === 'AGUARDANDO COMPROVANTE', JSON.stringify(r));
r = await portal('validarCompeticaoSerie', 'OBT-2027-1', t1);
ok('Validar série de competição já pedida: duplicada', r.ok && r.data.duplicada === true, JSON.stringify(r));
r = await portal('criarPedido', t1, ['OBF-2027-2']);
ok('Criar pedido de fase restrita sem estar na lista: recusado', !r.ok && /elegíveis/.test(r.error), JSON.stringify(r));
db.prepare("INSERT INTO olimp_elegiveis (competicao_id, ra) VALUES ('OBF-2027-2','99999')").run();
r = await portal('criarPedido', t1, ['OBF-2027-2', 'OBT-2027-EM']);
ok('Um item inválido no carrinho: nada é gravado', !r.ok && db.prepare("SELECT COUNT(*) AS n FROM portal_pedidos WHERE competicao_id = 'OBF-2027-2'").get().n === 0, JSON.stringify(r));

/* ---------- listar e cancelar ---------- */
r = await portal('listarPedidosAluno', t1);
ok('Meus pedidos: os dois, só do aluno', r.ok && r.data.quantidade === 2 && r.data.pedidos.every(p => p.itens.length === 1), JSON.stringify(r).slice(0, 300));
r = await portal('listarPedidosAluno', t2);
ok('Outro aluno não vê os pedidos', r.ok && r.data.quantidade === 0);
r = await portal('cancelarPedidoAluno', t2, pB);
ok('Outro aluno não cancela', !r.ok && /não pertence/.test(r.error));
r = await portal('cancelarPedidoAluno', t1, pB);
ok('Cancelar pedido aguardando comprovante', r.ok && db.prepare('SELECT status FROM portal_pedidos WHERE id = ?').get(pB).status === 'CANCELADO', JSON.stringify(r));
r = await portal('cancelarPedidoAluno', t1, pB);
ok('Cancelar de novo: já estava removido', r.ok && /já estava removido/.test(r.data.mensagem));
r = await portal('listarPedidosAluno', t1);
ok('Cancelado some da lista', r.ok && r.data.quantidade === 1);
r = await portal('criarPedido', t1, ['OBT-2027-B']);
ok('Depois de cancelar, pode pedir de novo', r.ok && r.data.quantidade === 1, JSON.stringify(r));

/* ---------- Pix ---------- */
r = await portal('obterPixPedido', t1, pA);
ok('Pix sem configuração: aviso, sem payload', !r.ok && /não está configurado/.test(r.error), JSON.stringify(r));
db.exec("INSERT INTO portal_config (chave, valor, atualizado_em) VALUES ('PIX_CHAVE','chave-ficticia-0000','x'),('PIX_RECEBEDOR','Recebedor Fictício','x'),('PIX_CIDADE','Belém','x'),('PIX_INSTITUICAO','Banco Fictício','x')");
r = await portal('obterPixPedido', t1, pA);
ok('Pix do pedido: valor 15, txid do pedido, CRC certo', r.ok && r.data.total === 15 && r.data.txid === pA.replace(/[^A-Z0-9]/g, '').slice(0, 25) && r.data.instituicao === 'Banco Fictício' &&
  r.data.pixCopiaCola.includes('540515.00') && crc16(r.data.pixCopiaCola.slice(0, -4)) === r.data.pixCopiaCola.slice(-4), JSON.stringify(r));
r = await portal('obterPixPedido', t2, pA);
ok('Pix de pedido de outro aluno: recusado', !r.ok && /não pertence/.test(r.error));
r = await portal('obterPixPedido', t1, pB);
ok('Pix de pedido cancelado: recusado', !r.ok && /não está disponível/.test(r.error));

/* ---------- comprovante ---------- */
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.from('comprovante ficticio 1')]);
r = await portal('enviarComprovantePedido', t1, pA, { nome: 'comp.png', mimeType: 'application/pdf', base64: png.toString('base64') });
ok('Tipo declarado diferente do conteúdo: recusado', !r.ok && /não corresponde/.test(r.error), JSON.stringify(r));
r = await portal('enviarComprovantePedido', t1, pA, { nome: 'comp.txt', mimeType: 'text/plain', base64: Buffer.from('texto').toString('base64') });
ok('Arquivo que não é PDF/JPG/PNG: recusado', !r.ok && /Formato inválido/.test(r.error));
r = await portal('enviarComprovantePedido', t2, pA, { nome: 'comp.png', mimeType: 'image/png', base64: png.toString('base64') });
ok('Comprovante em pedido de outro aluno: recusado', !r.ok && /não pertence/.test(r.error) && r2.size === 0);
r = await portal('enviarComprovantePedido', t1, pA, { nome: 'comp<>.png', mimeType: 'image/png', base64: png.toString('base64') });
const linha = db.prepare('SELECT * FROM portal_pedidos WHERE id = ?').get(pA);
ok('Comprovante aceito: vai para o R2, pedido aguarda conferência', r.ok && r.data.status === 'AGUARDANDO CONFERÊNCIA' && r2.size === 1 && r2.has(linha.comprovante_chave) &&
  linha.comprovante_hash === crypto.createHash('sha256').update(png).digest('hex') && linha.comprovante_nome === 'comp__.png' && linha.comprovante_mime === 'image/png', JSON.stringify(r));
r = await portal('enviarComprovantePedido', t1, pA, { nome: 'comp.png', mimeType: 'image/png', base64: png.toString('base64') });
ok('Segundo envio no mesmo pedido: já aguarda conferência', !r.ok && /aguardando conferência/.test(r.error));
const pC = db.prepare("SELECT id FROM portal_pedidos WHERE ra='99999' AND status='AGUARDANDO COMPROVANTE'").get().id;
r = await portal('enviarComprovantePedido', t1, pC, { nome: 'comp.png', mimeType: 'image/png', base64: png.toString('base64') });
ok('Mesmo comprovante em outro pedido: recusado, nada fica no R2', !r.ok && /já foi utilizado/.test(r.error) && r2.size === 1, JSON.stringify(r));
r = await portal('cancelarPedidoAluno', t1, pA);
ok('Pedido com comprovante: aluno não cancela', !r.ok && /não pode mais ser removida/.test(r.error));
r = await portal('obterPixPedido', t1, pA);
ok('Pix de pedido em conferência: recusado', !r.ok);
const grande = Buffer.alloc(5 * 1024 * 1024 + 10, 1); grande[0] = 0x25; grande[1] = 0x50; grande[2] = 0x44; grande[3] = 0x46; grande[4] = 0x2D;
r = await portal('enviarComprovantePedido', t1, pC, { nome: 'g.pdf', mimeType: 'application/pdf', base64: grande.toString('base64') });
ok('Comprovante acima de 5 MB: recusado', !r.ok && /5 MB/.test(r.error), JSON.stringify(r).slice(0, 200));

ok('Nenhuma operação foi ao Apps Script', paraAppsScript.length === 0, paraAppsScript.join(','));

const falhas = results.filter(x => x[0] !== 'OK');
for (const [s, n, e] of results) console.log(s, n, s === 'OK' ? '' : e);
console.log(falhas.length ? `${falhas.length} falha(s)` : `TODOS OK (${results.length})`);
process.exit(falhas.length ? 1 : 0);
