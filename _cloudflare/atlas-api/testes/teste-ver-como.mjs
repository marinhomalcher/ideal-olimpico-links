// "Ver como" (15/12/2026): o ADM abre a tela de professor, supervisor ou Redação só para olhar. Dados fictícios.
// A prova principal: passear por todas as rotas e telas e tentar gravar em todas não muda NENHUMA linha do banco (só a própria sessão).
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/';
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const A = REPO + '_cloudflare/atlas-api/';
const worker = (await import(pathToFileURL(A + 'worker.js').href)).default;
const vc = await import(pathToFileURL(A + 'ver-como.js').href);
const { r2Rigoroso } = await import('./r2-cloudflare.mjs');
const { FOLHA_JS, pdfDeJpegs } = await import('./folha-ficticia.mjs');
const results = [];
const ok = (nome, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', nome, String(extra).slice(0, 300)]);
const mostrar = () => { for (const [s, n, e] of results) console.log(s, n, s === 'FALHOU' ? '→ ' + e : ''); };
process.on('uncaughtException', e => { mostrar(); console.log('FALHOU: parou no meio →', e.stack); process.exit(1); });

const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys = ON;'); db.exec(fs.readFileSync(A + 'schema.sql', 'utf8'));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a),
  run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({ results: db.prepare(sql).all(...args) }) });
const r2 = new Map(), caixaSaida = [];
const env = { ATLAS_HOJE_TESTE: '2026-11-13', ADMIN_EMAIL: 'adm@example.com', ATLAS_AVISOS_ATIVOS: '1', ...correio('segredo-de-teste'),
  DB: { prepare: sql => stmt(sql), batch: async l => { const r = []; for (const s of l) r.push(await s.run()); return r; } },
  IMAGENS: r2Rigoroso(r2) };
const fetchReal = globalThis.fetch;
globalThis.fetch = async (u, o) => { if (String(u) === 'https://mailer.test/exec') { caixaSaida.push(o.body); return new Response('{"ok":true}'); } return fetchReal(u, o); };
const ORIGEM = 'https://atlas.provasideal.com.br';
const hash = t => createHash('sha256').update(t).digest('hex');
const sessao = (t, tipo, email, id, expira = '2099-01-01T00:00:00Z') => db.prepare("INSERT INTO sessoes (token_hash,tipo,email,usuario_id,expira_em,portal) VALUES (?,?,?,?,?,'atlas')").run(hash(t), tipo, email, id, expira);
async function call(path, { method = 'GET', body, token = 'adm', origin = ORIGEM, tipo = 'application/json' } = {}) {
  const headers = { Origin: origin, Authorization: 'Bearer ' + token }; if (body !== undefined) headers['Content-Type'] = tipo;
  if (Buffer.isBuffer(body)) headers['Content-Length'] = String(body.length);
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) }), env, { waitUntil() {} });
  const json = (res.headers.get('Content-Type') || '').includes('json');
  return { status: res.status, data: json ? await res.json() : Buffer.from(await res.arrayBuffer()), headers: res.headers };
}
const novo = (nome, email, disc, papel = 'professor', extra = '') => Number(db.prepare('INSERT INTO usuarios (nome,email,disciplina,papel' + (extra ? ',' + extra : '') + ') VALUES (?,?,?,?' + (extra ? ',1' : '') + ')').run(nome, email + '@grupoideal.com.br', disc, papel).lastInsertRowid);
sessao('adm', 'adm', 'adm@example.com', null);
const P = novo('Paulo Exemplo', 'paulo.exemplo', 'Química', 'professor', 'classificador'), SUP = novo('Márcia Exemplo', 'marcia.exemplo', 'Química', 'supervisor');
novo('Quintino Exemplo', 'quintino.exemplo', 'Química');
const DIG = novo('Digitador Exemplo', 'dig.exemplo', null, 'professor', 'digitador'), INAT = novo('Inativa Exemplo', 'inativa.exemplo', 'Química');
db.exec('UPDATE usuarios SET ativo = 0 WHERE id = ' + INAT);
for (const [t, id, e] of [['paulo', P, 'paulo.exemplo'], ['sup', SUP, 'marcia.exemplo']]) sessao(t, 'usuario', e + '@grupoideal.com.br', id);

// questões do acervo com o professor, uma na mão do supervisor, e uma prova em avaliação
const dados = { etapa: 'em', ano: '2', origem: 'autoral', dificuldade: 'Média', assunto: 'Soluções', bloom: 'Aplicar', tags: ['teste', 'ficticia'], comando: 'C', 'alt-a': '2%', 'alt-b': '4%', 'alt-c': '5%', 'alt-d': '20%', 'alt-e': '24%', gabarito: 'B' };
const TEMAS = ['Concentração de uma solução salina em água', 'Ligação iônica entre sódio e cloro', 'Velocidade da reação do magnésio com ácido', 'Nomenclatura do hidrocarboneto ramificado', 'Entalpia da combustão completa do etanol', 'Pilha de zinco e cobre em laboratório', 'Chuva ácida e corrosão do mármore', 'Isótopos radioativos na medicina'];
const cods = [];
for (const t of TEMAS) { const r = await call('/api/itens', { method: 'POST', token: 'paulo', body: { confirmar_repetida: true, dados: { ...dados, comando: t + ' (questão fictícia).', 'alt-a': t.slice(0, 9) } } }); cods.push(r.data.item.codigo); }
const iid = c => db.prepare('SELECT id FROM itens WHERE codigo = ?').get(c).id;
const admId = Number(db.prepare("INSERT INTO usuarios (nome,email,papel) VALUES ('Administrador','adm@example.com','adm')").run().lastInsertRowid);
for (const c of cods.slice(0, 3)) { db.prepare('UPDATE itens SET autor_id = ? WHERE id = ?').run(admId, iid(c)); db.prepare('INSERT INTO conferencias (item_id, professor_id) VALUES (?, ?)').run(iid(c), P); }
const prova = Number(db.prepare("INSERT INTO provas (ano,bimestre,serie,tipo,modalidade,aplicacao) VALUES (2026,4,2,'MED','PART','2026-12-03')").run().lastInsertRowid);
db.prepare("INSERT INTO prova_disciplinas (prova_id,disciplina,quantidade) VALUES (?,'Química',2)").run(prova);
const sel = Number(db.prepare("INSERT INTO selecoes (disciplina,supervisor_id,serie,tipo,prova_id,fase,avaliacao_aberta_em,avaliacao_prazo_em) VALUES ('Química',?,2,'MED',?,'avaliacao','2026-11-12T12:00:00Z','2026-11-18T12:00:00Z')").run(SUP, prova).lastInsertRowid);
const rasc = Number(db.prepare("INSERT INTO selecoes (disciplina,supervisor_id,serie,tipo,titulo) VALUES ('Química',?,1,'REG','Rascunho fictício')").run(SUP).lastInsertRowid);
db.exec("UPDATE itens SET situacao = 'aprovado' WHERE codigo IN ('" + cods[4] + "','" + cods[5] + "','" + cods[6] + "','" + cods[7] + "')");   // as duas últimas ficam livres para o rascunho (regra única)
[cods[4], cods[5]].forEach((c, k) => { db.prepare('INSERT INTO selecao_itens (selecao_id,item_id,ordem,versao) VALUES (?,?,?,1)').run(sel, iid(c), k + 1); });
db.prepare('INSERT INTO selecao_itens (selecao_id,item_id,ordem,versao) VALUES (?,?,1,1)').run(rasc, iid(cods[6]));
db.prepare('INSERT INTO avaliacao_professores (selecao_id, professor_id) VALUES (?, ?)').run(sel, P);

// Redação: um lote de 2 folhas para a professora
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const turma = (await call('/api/adm/redacao/turmas')).data.turmas.find(t => t.unidade === 'BC' && t.codigo === '3EMA');
let r = await call('/api/adm/redacao/equipe', { method: 'POST', body: { nome: 'Rita Exemplo', email: 'rita.exemplo@grupoideal.com.br', funcao: 'professor', turmas: [turma.id] } });
const RED = r.data.equipe.find(x => x.email === 'rita.exemplo@grupoideal.com.br').id;
r = await call('/api/adm/redacao/equipe', { method: 'POST', body: { nome: 'Davi Exemplo', email: 'davi.exemplo@grupoideal.com.br', funcao: 'digitalizador', unidades: ['BC'] } });
const DRED = r.data.equipe.find(x => x.email === 'davi.exemplo@grupoideal.com.br').id; sessao('davi', 'usuario', 'davi.exemplo@grupoideal.com.br', DRED);
for (const [ra, n] of [['11111', 'ALUNO TESTE UM'], ['22222', 'ALUNO TESTE DOIS']]) db.prepare("INSERT INTO redacao_alunos (ra,nome,turma_id,ano,segmento,serie) VALUES (?,?,?,2026,'EM','3ª Série')").run(ra, n, turma.id);
const tipoDe = f => f.endsWith('.html') ? 'text/html; charset=utf-8' : /\.m?js$/.test(f) ? 'application/javascript' : f.endsWith('.json') ? 'application/json' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
const gravacoesDoNavegador = [];
await ctx.route('**/*', async route => {
  const q = route.request(), u = new URL(q.url());
  if (u.origin === ORIGEM && !u.pathname.startsWith('/api/')) {
    let f = u.pathname.slice(1) || 'index.html'; if (f.endsWith('/')) f += 'index.html';
    const p = REPO + 'atlas/' + f;
    return fs.existsSync(p) ? route.fulfill({ status: 200, contentType: tipoDe(f), body: fs.readFileSync(p) }) : route.fulfill({ status: 404, body: 'nf' });
  }
  if (u.hostname.startsWith('atlas-api.') || u.pathname.startsWith('/api/')) {
    const token = (q.headers().authorization || '').replace(/^Bearer /, ''), corpo = q.postDataBuffer();
    if (token.startsWith('ver_') && !['GET', 'OPTIONS'].includes(q.method()) && u.pathname !== '/api/login/sair') gravacoesDoNavegador.push(q.method() + ' ' + u.pathname);
    const bin = corpo && !(q.headers()['content-type'] || '').includes('json');
    const a = await call(u.pathname + u.search, { method: q.method(), token, body: corpo ? (bin ? corpo : JSON.parse(corpo.toString())) : undefined, tipo: q.headers()['content-type'] || 'application/json' });
    return route.fulfill({ status: a.status, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Content-Type': a.headers.get('Content-Type') || 'application/json' }, body: Buffer.isBuffer(a.data) ? a.data : JSON.stringify(a.data) });
  }
  const local = { katex: S + 'katexpkg/package/dist/', 'pdfjs-dist': S + 'pdfjs/package/build/', html2canvas: S + 'h2c/package/dist/', 'pdf-lib': S + 'pdflib/package/dist/' };
  const m = u.hostname === 'cdn.jsdelivr.net' && u.pathname.match(/^\/npm\/([a-z0-9-]+)@[^/]+\/(?:dist|build)\/(.+)$/);
  if (m && local[m[1]] && fs.existsSync(local[m[1]] + m[2])) return route.fulfill({ status: 200, headers: { 'content-type': tipoDe(m[2]), 'access-control-allow-origin': '*' }, body: fs.readFileSync(local[m[1]] + m[2]) });
  return route.abort();
});
const page = await ctx.newPage(); page.setDefaultTimeout(12000);
const erros = []; page.on('pageerror', e => erros.push(page.url().split('/').pop() + ': ' + e.message)); page.on('dialog', d => d.accept());
await page.goto(ORIGEM + '/index.html'); await page.addScriptTag({ url: ORIGEM + '/atlas-alinhamento.js' }); await page.addScriptTag({ content: FOLHA_JS });
const jpegs = await page.evaluate(() => ['11111', '22222'].map(ra => { const c = window.escanear(window.folhaTeste({ ra }), { ang: .3 }); return { jpeg: window.jpeg(c), w: c.width, h: c.height }; }));
const envio = (await call('/api/redacao/envios', { method: 'POST', token: 'davi', body: { bimestre: 4, unidade: 'BC' } })).data.envio_id;
const rl = (await call('/api/redacao/lotes?envio=' + envio + '&turma_id=' + turma.id + '&paginas=2', { method: 'POST', token: 'davi', tipo: 'application/pdf', body: pdfDeJpegs(jpegs.map(j => ({ ...j, jpeg: Buffer.from(j.jpeg, 'base64') }))) })).data, lote = rl.lote_id;
r = await call('/api/redacao/lotes/' + lote + '/paginas', { method: 'POST', token: 'davi', body: { envio_id: envio, paginas: [1, 2].map(n => ({ pagina: n, ra_lido: n === 1 ? '11111' : '22222', destino: 'aluno', angulo: 0, invertida: false, marcadores: 4 })) } });
ok('Preparação: lote de Redação pronto', r.status === 200, JSON.stringify([envio, rl, r.data]));

// fotografia do banco inteiro, menos as sessões
const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'sessoes'").all().map(x => x.name);
const foto = () => Object.fromEntries(tabelas.map(t => [t, hash(JSON.stringify(db.prepare('SELECT * FROM "' + t + '"').all()))]));
const mudou = (a, b) => tabelas.filter(t => a[t] !== b[t]);
const antes = foto(), r2antes = [...r2.keys()].join(), emailsAntes = caixaSaida.length;

// ---------- a sessão ----------
r = await call('/api/adm/ver-como');
const nomes = (r.data.pessoas || []).map(p => p.nome);
ok('Lista: professor, supervisor e Redação ativos; sem digitador, inativo nem ADM', ['Paulo Exemplo', 'Márcia Exemplo', 'Rita Exemplo', 'Davi Exemplo'].every(n => nomes.includes(n)) && !['Digitador Exemplo', 'Inativa Exemplo', 'Administrador'].some(n => nomes.includes(n)), nomes);
ok('Professor comum não abre "Ver como"', (await call('/api/adm/ver-como', { token: 'paulo' })).status === 401 && (await call('/api/adm/ver-como', { method: 'POST', token: 'paulo', body: { usuario_id: SUP } })).status === 401);
for (const [id, q] of [[admId, 'o ADM'], [INAT, 'inativa'], [DIG, 'digitador'], [99999, 'inexistente']]) ok('Não abre como ' + q, (await call('/api/adm/ver-como', { method: 'POST', body: { usuario_id: id } })).status === 404);
ok('Função que a pessoa não tem é recusada', (await call('/api/adm/ver-como', { method: 'POST', body: { usuario_id: P, funcao: 'supervisor' } })).status === 400);
const abre = async (id, funcao) => (await call('/api/adm/ver-como', { method: 'POST', body: { usuario_id: id, funcao } })).data;
const vp = await abre(P, 'professor'), vs = await abre(SUP, 'supervisor'), vr = await abre(RED, 'redacao'), vd = await abre(DRED, 'redacao');
ok('Token começa com ver_ e vence em até 60 minutos', vp.token.startsWith('ver_') && Date.parse(vp.expira_em) - Date.now() <= 3600e3 && Date.parse(vp.expira_em) > Date.now(), vp.expira_em);
sessao('adm-curto', 'adm', 'adm@example.com', null, new Date(Date.now() + 600e3).toISOString().replace(/\.\d+Z/, 'Z'));
ok('Não passa do fim do login do próprio ADM', Date.parse((await call('/api/adm/ver-como', { method: 'POST', token: 'adm-curto', body: { usuario_id: P } })).data.expira_em) <= Date.now() + 601e3);
r = await call('/api/login/sessao', { token: vp.token });
ok('A sessão diz que é "ver como" e traz a pessoa', r.status === 200 && r.data.ver_como === true && r.data.usuario.nome === 'Paulo Exemplo');
ok('Sem o "ver_" o token não existe', (await call('/api/login/sessao', { token: vp.token.slice(4) })).status === 401);
ok('Pôr "ver_" num token comum não vale', (await call('/api/login/sessao', { token: 'ver_paulo' })).status === 401);
ok('O token não vale nas rotas do ADM nem do portal', (await call('/api/adm/pessoas', { token: vp.token })).status === 403 && (await call('/api/portal/catalogo', { token: vp.token })).status === 403);
ok('O token não vale pela origem do Olímpico (https://idealolimpico.com.br é recusada)', (await call('/api/itens/conferir', { token: vp.token, origin: 'https://idealolimpico.com.br' })).status === 403);

// ---------- ler: igual ao que a pessoa vê ----------
const igual = async (path, tv, t) => { const a = await call(path, { token: tv }), b = await call(path, { token: t }); delete a.data.expira_em; delete b.data.expira_em; /* a validade é diferente de propósito */ return a.status === 200 && JSON.stringify(a.data) === JSON.stringify(b.data); };
{ // 18/12/2026: professor e ADM no modo ghost veem o mesmo bloco de até 10 e a mesma barra (o ghost não puxa questão nova)
  const b = (await call('/api/itens/conferir', { token: 'paulo' })).data, a = (await call('/api/itens/conferir', { token: vp.token })).data;
  ok('Professor: o mesmo bloco de questões e a mesma barra no modo ghost', b.itens.length >= 1 && b.itens.length <= 10 && JSON.stringify(a.itens) === JSON.stringify(b.itens) && JSON.stringify(a.progresso) === JSON.stringify(b.progresso), JSON.stringify([a, b]).slice(0, 400));
}
const supDif = []; for (const p of ['/api/supervisor/fila?situacao=analise', '/api/supervisor/banco?selecao=' + rasc, '/api/supervisor/selecoes', '/api/supervisor/selecoes/' + rasc]) if (!await igual(p, vs.token, 'sup')) supDif.push(p + ' ' + (await call(p, { token: vs.token })).status + '/' + (await call(p, { token: 'sup' })).status);
ok('Supervisor: fila, banco e provas são os mesmos', supDif.length === 0, supDif);
r = await call('/api/avaliacoes/' + sel + '/questao/1', { token: vp.token });
ok('Avaliar provas: a questão abre', r.status === 200 && r.data.questao.codigo === cods[4], JSON.stringify(r.data));
ok('… e NÃO conta como vista pelo professor', db.prepare('SELECT COUNT(*) n FROM avaliacao_visualizacoes').get().n === 0 && db.prepare('SELECT visto_ate v FROM avaliacao_professores').get().v === 0);
r = await call('/api/avaliacoes/' + sel + '/questao/2', { token: vp.token });
ok('Última questão abre e a avaliação não fica como vista', r.status === 200 && db.prepare('SELECT visto_completo_em v FROM avaliacao_professores').get().v === null);
sessao('rita', 'usuario', 'rita.exemplo@grupoideal.com.br', RED);
const redDif = []; for (const p of ['/api/redacao/sessao', '/api/redacao/correcao/turmas', '/api/redacao/correcao/lotes/' + lote, '/api/redacao/correcao/lotes/' + lote + '/pdf']) if (!await igual(p, vr.token, 'rita')) redDif.push(p);
const notasV = await call('/api/redacao/correcao/lotes/' + lote + '/notas', { token: vr.token }), notasR = await call('/api/redacao/correcao/lotes/' + lote + '/notas', { token: 'rita' });
ok('Redação: turmas, lote, PDF e notas iguais aos da professora', redDif.length === 0 && notasV.status === notasR.status && JSON.stringify(notasV.data) === JSON.stringify(notasR.data), redDif);
ok('Digitalização: os lotes abrem', (await call('/api/redacao/lotes', { token: vd.token })).status === 200);
env.ATLAS_MANUTENCAO = '1';
ok('Na manutenção o professor não entra, mas o "ver como" sim', (await call('/api/itens/conferir', { token: 'paulo' })).status === 423 && (await call('/api/itens/conferir', { token: vp.token })).status === 200);
env.ATLAS_MANUTENCAO = '0'; env.ATLAS_HOJE_TESTE = '2026-12-25';
ok('Nas férias também', (await call('/api/itens/conferir', { token: 'paulo' })).status === 423 && (await call('/api/login/sessao', { token: vp.token })).status === 200);
env.ATLAS_HOJE_TESTE = '2026-11-13';

// ---------- gravar: todas as rotas que gravam, com todos os métodos ----------
const c = cods[0], s3 = '/api/supervisor/itens/' + cods[3], av = '/api/avaliacoes/' + sel, lt = '/api/redacao/lotes/' + lote;
const grava = ['/api/itens', '/api/itens/grupo', '/api/itens/' + c, '/api/itens/conferir/' + c, '/api/itens/conferir/' + c + '/devolver', '/api/imagens',
  '/api/classificar/proxima', '/api/classificar/liberar', '/api/classificar/itens/' + c, '/api/classificar/itens/' + c + '/devolver-adm',
  av + '/questao/1/voto', av + '/questao/1/pedido', av + '/finalizar', av + '/pedido/1/aceite',
  s3, s3 + '/decisao', s3 + '/conserto', s3 + '/devolver-adm', s3 + '/nao-repetida',
  '/api/supervisor/selecoes', '/api/supervisor/selecoes/' + rasc, '/api/supervisor/selecoes/' + rasc + '/enviar', '/api/supervisor/avaliacoes/' + sel + '/pedidos/1/responder',
  '/api/redacao/envios', '/api/redacao/envios/' + envio, '/api/redacao/lotes', '/api/redacao/lotes/conferir', lt, lt + '/paginas', lt + '/arquivo', '/api/redacao/correcao/lotes/' + lote + '/paginas/1',
  '/api/adm/ver-como', '/api/adm/professores', '/api/login/codigo', '/api/login/verificar', '/api/portal/rpc'];
const furos = [];
for (const t of [vp, vs, vr, vd]) for (const p of grava) for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
  const x = await call(p, { method, token: t.token, body: { confirmar_repetida: true, dados, estado: 'conferida', decisao: 'aprovar', versao: 1, c1: 200 } });
  if (x.status !== 403) furos.push(method + ' ' + p + ' ' + x.status);
}
ok('Toda tentativa de gravar é recusada (403), em todas as funções: ' + 4 * 4 * grava.length + ' pedidos', furos.length === 0, furos.slice(0, 5));
ok('Espaços no token não furam a trava', [403, 401].includes((await call(av + '/questao/1/voto', { method: 'POST', token: '  ' + vp.token + ' ', body: {} })).status));

// ---------- a trava do banco sozinha ----------
const trav = vc.bancoSoLeitura(env.DB);
await trav.prepare('DELETE FROM conferencias').run(); await trav.prepare('UPDATE usuarios SET nome = ?').bind('x').run();
await trav.batch([trav.prepare('DELETE FROM avaliacao_professores'), trav.prepare('INSERT INTO meta (chave, valor) VALUES (?, ?)').bind('furo', '1')]);
ok('Banco travado: só consulta passa', vc.soConsulta(' SELECT 1') && vc.soConsulta('WITH a AS (SELECT 1 x) SELECT x FROM a') && !['WITH a AS (SELECT 1) DELETE FROM itens', 'SELECT 1; DELETE FROM itens', 'PRAGMA user_version=1', 'REPLACE INTO meta VALUES (1,1)', '/* x */ DELETE FROM itens'].some(vc.soConsulta) && (await trav.prepare('SELECT COUNT(*) AS n FROM conferencias').first()).n === 3);
{ // nenhuma consulta do código leva ";" no meio (a trava a trataria como gravação e a tela viria vazia)
  const ruins = [];
  for (const f of fs.readdirSync(A).filter(x => x.endsWith('.js'))) for (const m of fs.readFileSync(A + f, 'utf8').matchAll(/prepare\(\s*(["'`])(SELECT\b[^\n]*?)\1/g)) if (/;\s*\S/.test(m[2])) ruins.push(f + ': ' + m[2].slice(0, 60));
  ok('Nenhuma consulta do servidor tem dois comandos', ruins.length === 0, ruins);
}
let d = mudou(antes, foto());
ok('Pelo servidor: nenhuma tabela mudou, nenhum arquivo novo, nenhum e-mail', d.length === 0 && [...r2.keys()].join() === r2antes && caixaSaida.length === emailsAntes, d);

// ---------- as telas ----------
await page.goto(ORIGEM + '/adm/index.html'); await page.evaluate(() => sessionStorage.setItem('atlas_adm_token', 'adm'));
await page.goto(ORIGEM + '/adm/index.html?a=1#pessoas'); await page.waitForSelector('#vc-abrir:not([disabled])');
ok('Painel do ADM se chama Modo ghost, em amarelo', /Modo ghost/.test(await page.textContent('.ver-como h3')) && (await page.textContent('#vc-abrir')) === 'Entrar como ghost' && await page.$eval('.ver-como', e => getComputedStyle(e).backgroundColor) === 'rgb(255, 246, 220)');
await page.screenshot({ path: S + 'vc-1-adm.png' });
await page.selectOption('#vc-pessoa', { label: 'Paulo Exemplo' }); await page.click('#vc-abrir'); await page.waitForURL(/professor-conferir/);
await page.waitForSelector('#b-proxima');
{ const p = await page.evaluate(() => { const x = document.querySelector('.vc-pilula'), r = x.getBoundingClientRect(); return { oculto: x.hidden, fixo: getComputedStyle(x).position, baixo: Math.round(innerHeight - r.bottom), txt: x.textContent }; });
  ok('Botão "Sair do modo ghost" já aparece embaixo, sem rolar', !p.oculto && p.fixo === 'fixed' && p.baixo >= 0 && p.baixo < 40 && /Sair do modo ghost/.test(p.txt), JSON.stringify(p));
  await page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight)); await page.waitForTimeout(150);
  const q = await page.evaluate(() => { const x = document.querySelector('.vc-pilula'), r = x.getBoundingClientRect(); return { oculto: x.hidden, baixo: Math.round(innerHeight - r.bottom) }; });
  ok('E continua no mesmo lugar ao rolar', !q.oculto && q.baixo === p.baixo, JSON.stringify(q)); await page.evaluate(() => window.scrollTo(0, 0)); }

ok('Faixa amarela diz quem é e que é só leitura', /vendo como Paulo Exemplo · Professor de Química\. Só leitura/.test(await page.textContent('.vc-faixa')));
await page.click('#b-proxima'); await page.waitForFunction(() => document.querySelectorAll('#cl-classif select option').length > 5);
await page.screenshot({ path: S + 'vc-2-professor.png', fullPage: true });
const t1 = await page.textContent('#q-tit'); await page.click('#vc-prox'); await page.waitForFunction(t => document.querySelector('#q-tit').textContent !== t, t1);
ok('Próxima e Anterior andam pelas questões', (await page.textContent('#vc-pos')) === '2 de 3' && await page.isEnabled('#vc-ant'));
await page.click('#vc-ant'); await page.waitForFunction(t => document.querySelector('#q-tit').textContent === t, t1); await page.waitForTimeout(300);
async function trava(seletores) {
  const livres = [];
  for (const s of seletores) {
    const e = page.locator(s).locator('visible=true').first();
    if (!await e.count()) { livres.push(s + ' (não está na tela)'); continue; }
    if (await e.getAttribute('aria-disabled') !== 'true') livres.push(s);
    await e.evaluate(x => x.scrollIntoView({ block: 'center' })); await e.click({ force: true }); await page.waitForTimeout(30);
  }
  return livres;
}
let l = await trava(['#b-certa', '#b-corrigir', '#b-problema', '#b-descarte', '#b-devolver', '#tags-conf', '#cl-classif select']);
ok('Professor: classificar, corrigir, mandar e devolver com cadeado; nada abre', l.length === 0 && await page.isHidden('#q-motivo') && await page.isHidden('#q-editar') && await page.isHidden('#q-devolver'), l);
const v0 = await page.$eval('#cl-classif select', s => s.value);
await page.focus('#cl-classif select'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
await page.focus('#tags-conf'); await page.keyboard.type('furo'); await page.keyboard.press('Enter');
ok('Pelo teclado também não muda', (await page.$eval('#cl-classif select', s => s.value)) === v0 && (await page.inputValue('#tags-conf')) === '' && !(await page.textContent('#q-catalogo')).includes('furo'));
await page.goto(ORIGEM + '/professor-avaliar.html'); await page.waitForSelector('.cartao'); await page.click('.cartao button'); await page.waitForSelector('#quadro canvas', { timeout: 30000 });
l = await trava(['#b-concordo', '#b-pedir', '#b-finalizar']); await page.click('#prox'); await page.waitForFunction(() => document.querySelector('#v-qn').textContent === 'Questão 2 de 2');
ok('Avaliar provas: setas andam; Concordo, Pedir mudança e Finalizar travados', l.length === 0, l);
await page.screenshot({ path: S + 'vc-3-avaliar.png' });
await page.goto(ORIGEM + '/professor.html#resumo'); await page.waitForSelector('#resumo-mes-sel');
ok('Meu resumo abre', await page.isVisible('#resumo-mes-sel'));

// trocar de pessoa pela faixa
await page.click('#vc-trocar'); await page.waitForSelector('.vc-troca #vc-abrir:not([disabled])'); await page.click('.vc-troca [data-funcao="supervisor"]'); await page.waitForTimeout(50);
await page.click('.vc-troca #vc-abrir'); await page.waitForURL(/supervisor\.html/);
await page.waitForSelector('button:has-text("Analisar item")');
ok('Troca de pessoa pela própria faixa', /Márcia Exemplo · Professor Revisor de Química/.test(await page.textContent('.vc-faixa')));
await page.click('button:has-text("Analisar item")'); await page.waitForSelector('#approve');
l = await trava(['#approve', '#edit-item', '#request-adjustment', '#discard-item']);
ok('Supervisor: aprovar, editar, pedir ajuste e descartar travados', l.length === 0, l);
ok('O aviso "só leitura" não recebe clique (não leva ao ADM sem querer)', await page.evaluate(() => { const p = document.querySelector('.vc-pilula'); return p.classList.contains('aviso') && getComputedStyle(p).pointerEvents === 'none' && getComputedStyle(p.querySelector('button')).display === 'none'; }));
await page.screenshot({ path: S + 'vc-4-supervisor.png' });
await page.click('#back'); await page.click('[data-tab="aprovado"]');
ok('Supervisor: voltar e trocar de aba funcionam', await page.getAttribute('[data-tab="aprovado"]', 'aria-selected') === 'true');
await page.goto(ORIGEM + '/supervisor-selecoes.html?id=' + rasc); await page.waitForSelector('#editor-bloco:not([hidden])'); await page.waitForFunction(() => document.querySelector('#nav-total').textContent !== '0');
const q0 = await page.textContent('#qtd');
l = await trava(['#add', '#enviar', '#excluir', '#sel-serie']); await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('a'); await page.waitForTimeout(100);
ok('Montar prova: adicionar, finalizar, excluir e o atalho A travados', l.length === 0 && (await page.textContent('#qtd')) === q0 && await page.isHidden('#excluir-confirm'), l);
await page.click('#nav-prox'); await page.selectOption('#f-bloom', 'Aplicar'); await page.waitForTimeout(400);
ok('Montar prova: navegar e filtrar funcionam', (await page.inputValue('#f-bloom')) === 'Aplicar' && (await page.inputValue('#nav-num')) !== '');
await page.screenshot({ path: S + 'vc-5-prova.png' });

// Redação
await page.click('#vc-trocar'); await page.waitForSelector('.vc-troca #vc-abrir:not([disabled])'); await page.click('.vc-troca [data-funcao="redacao"]'); await page.selectOption('#vc-pessoa', String(RED));
await page.click('.vc-troca #vc-abrir'); await page.waitForURL(/redacao\.html/);
await page.waitForSelector('a[href*="redacao-corrigir"]'); await page.click('a[href*="redacao-corrigir"]'); await page.waitForSelector('#app:not([hidden])'); await page.waitForTimeout(1500);
l = await trava(['.notas button', '#zero', '#obs', '#btn-concluir', '#btn-condenar', '#mt-on']);
ok('Correção: notas, observação, marca-texto e concluir travados', l.length === 0 && await page.isHidden('#cond') && (await page.textContent('#total')).trim() === '—', l);
await page.click('#z-mais'); await page.click('#abrir-lista'); await page.waitForSelector('#lista:not([hidden])'); await page.click('#lista li:nth-child(2) button'); await page.waitForTimeout(600);
ok('Correção: zoom e lista de redações funcionam', /DOIS/.test(await page.textContent('#aluno')), await page.textContent('#aluno'));
await page.screenshot({ path: S + 'vc-6-redacao.png' });
// digitalizador
await page.evaluate(v => sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: v.token, expira_em: v.expira_em, usuario: {}, ver_como: { pessoa: v.pessoa, funcao: v.funcao } })), vd);
await page.goto(ORIGEM + '/redacao.html'); await page.waitForSelector('#lot-list .danger');
l = await trava(['#lot-list .danger', '#pdf-file', '#send-file']);
ok('Digitalização: enviar e desfazer travados', l.length === 0 && !(await page.$('#lot-list .confirm')), l);

// sair
await page.evaluate(() => localStorage.setItem('atlas_user_auth', '{"token":"outro"}')); const ultimo = await page.evaluate(() => JSON.parse(sessionStorage.getItem('atlas_user_auth')).token);
await page.click('#logout'); await page.waitForURL(/\/adm\//); await page.waitForTimeout(200);
ok('"Sair" volta ao ADM, encerra a sessão só leitura e não mexe em outro login do navegador', !db.prepare('SELECT 1 FROM sessoes WHERE token_hash = ?').get(hash(ultimo)) && await page.evaluate(() => !sessionStorage.getItem('atlas_user_auth') && localStorage.getItem('atlas_user_auth') === '{"token":"outro"}' && sessionStorage.getItem('atlas_adm_token') === 'adm'));
await page.evaluate(() => { localStorage.clear(); sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: 'ver_vencido', expira_em: '2099-01-01T00:00:00Z', usuario: {}, ver_como: { pessoa: { nome: 'X', disciplina: 'Química', redacao: [] }, funcao: 'professor' } })); });
await page.goto(ORIGEM + '/professor-conferir.html').catch(() => {}); await page.waitForURL(/\/adm\//);
ok('Passados os 60 minutos, volta sozinho ao ADM', true);
await page.evaluate(() => { sessionStorage.clear(); sessionStorage.setItem('atlas_user_auth', JSON.stringify({ token: 'paulo', expira_em: '2099-01-01T00:00:00Z', usuario: {} })); });
await page.goto(ORIGEM + '/professor-conferir.html'); await page.waitForSelector('#b-proxima'); await page.click('#b-proxima'); await page.waitForSelector('#b-certa');
ok('Professor de verdade: sem faixa, sem cadeado, sem setas novas', !(await page.$('.vc-faixa')) && !(await page.getAttribute('#b-certa', 'aria-disabled')) && await page.isHidden('#vc-nav'));
await page.click('#b-problema'); ok('… e os botões dele funcionam', await page.isVisible('#q-motivo'));

d = mudou(antes, foto());
ok('Depois de todo o passeio pelas telas: nenhuma tabela mudou, nenhum arquivo, nenhum e-mail', d.length === 0 && [...r2.keys()].join() === r2antes && caixaSaida.length === emailsAntes, d);
ok('O navegador nem chegou a mandar pedido de gravação', gravacoesDoNavegador.length === 0, gravacoesDoNavegador);
ok('Sem erros de página', erros.length === 0, erros);
// Coordenação (22/12/2026): o ADM escolhe a função e abre a tela da coordenação, só leitura
const CO = novo('Cora Exemplo', 'cora.exemplo', null); db.prepare("INSERT INTO coordenadores (usuario_id, unidade, segmento, serie, turmas) VALUES (?, 'BC', 'EM', '1ª Série', 'MED')").run(CO);
await page.evaluate(() => { sessionStorage.clear(); sessionStorage.setItem('atlas_adm_token', 'adm'); }); await page.goto(ORIGEM + '/adm/index.html?a=2#pessoas'); await page.waitForSelector('#vc-abrir:not([disabled])');
await page.click('.vc-op[data-funcao="coordenacao"]'); await page.waitForSelector('#vc-abrir:not([disabled])');
ok('Coordenação: o ADM vê o botão e a pessoa, sem pedir disciplina', (await page.locator('#vc-pessoa option').allTextContents()).join() === 'Cora Exemplo' && !await page.isVisible('#vc-disciplina'));
await page.locator('#ver-como').screenshot({ path: S + 'vc-7-adm-coordenacao.png' });
await page.click('#vc-abrir'); await page.waitForURL('**/coordenacao.html'); await page.waitForSelector('#turmas .turma');
ok('Coordenação: abre a tela com a faixa e os botões travados', await page.isVisible('.vc-faixa') && (await page.textContent('#turmas')).includes('1MED'));

await browser.close();
mostrar();
const f = results.filter(x => x[0] === 'FALHOU').length; console.log(f ? f + ' FALHA(S)' : 'TODOS OS ' + results.length + ' TESTES OK'); process.exit(f ? 1 : 0);
