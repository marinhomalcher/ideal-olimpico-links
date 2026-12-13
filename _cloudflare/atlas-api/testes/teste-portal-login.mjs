// Login do aluno no ATLAS (etapa 2 da saída do Google, 13/12/2026): migração 0034, /api/portal/rpc e a virada
// no proxy do portal (PORTAL_BACKEND = "atlas"). O proxy de produção fala com o atlas-api de verdade (banco em
// memória); o e-mail é capturado. Alunos fictícios (RA 99999 e 99998).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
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
const emails = [];
const envAtlas = { DB: { prepare: q => stmt(q), batch: async ops => { for (const o of ops) await o.run(); } }, ADMIN_EMAIL: 'adm@example.com',
  ATLAS_HOJE_TESTE: '2027-02-10', ATLAS_AGORA_TESTE: '2027-02-10T15:00:00Z', PORTAL_ATLAS_SECRET: SEGREDO, EMAIL_ALUNOS_CLOUDFLARE: 'true',
  EMAIL: { send: async m => { emails.push(m); } } };
function limitador(teto) { const usos = new Map(); return { async limit({ key }) { const n = (usos.get(key) || 0) + 1; usos.set(key, n); return { success: n <= teto }; } }; }
const envProxy = { PORTAL_BACKEND: 'atlas', ATLAS_API_URL: 'https://atlas-api.exemplo.workers.dev', PORTAL_ATLAS_SECRET: SEGREDO, PORTAL_RATE_KEY_SECRET: 'rate-teste',
  PORTAL_LOGIN_LIMITER: limitador(50), PORTAL_LOGIN_IP_LIMITER: limitador(500), PORTAL_SESSION_LIMITER: limitador(500), PORTAL_CATALOG_LIMITER: limitador(500), PORTAL_UPLOAD_LIMITER: limitador(5) };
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
const codigoDoEmail = () => (/é: (\d{6})/.exec(emails.at(-1)?.text || '') || [])[1];
// Os limites de pedidos usam o relógio real; entre etapas do teste, o "minuto de espera" é liberado assim.
const liberar = () => db.exec('DELETE FROM login_rate_limits');
const avancar = segundos => { envAtlas.ATLAS_AGORA_TESTE = new Date(Date.parse(envAtlas.ATLAS_AGORA_TESTE) + segundos * 1000).toISOString(); };

/* ---------- migração ---------- */
ok('Schema 35', db.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '35');
{ const m = new DatabaseSync(':memory:');
  m.exec(sql.split('-- ---------- v34 ----------')[0]);
  m.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/migrations/0034_portal_login_aluno.sql', 'utf8'));
  ok('Migração 0034 sobre o schema anterior: 4 tabelas portal_* e versão 34', m.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('portal_codigos','portal_sessoes_aluno','portal_solicitacoes','portal_config')").get().n === 4 &&
    m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '34'); }
ok('Cópia de segurança inclui solicitações e configurações (não sessões nem códigos)', /'portal_solicitacoes', 'portal_config'\]/.test(fs.readFileSync(repo + '_cloudflare/atlas-api/worker.js', 'utf8')) && !/'portal_sessoes_aluno'|'portal_codigos'/.test(fs.readFileSync(repo + '_cloudflare/atlas-api/worker.js', 'utf8')));

db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('99999','Aluno Fictício Sete','BC','7º ANO','7EFA','EF2','10/05/2014','',2027)").run();
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES ('99998','Aluna Fictícia Médio','BC','2ª SÉRIE','2EMA','EM','01/03/2010','52998224725',2027)").run();

/* ---------- acesso direto ao /api/portal/rpc ---------- */
let d = await atlas.fetch(new Request('https://atlas-api.example/api/portal/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer errado-errado-errado-errado-errado-errado' }, body: '{"method":"encerrarSessaoAluno","args":[""]}' }), envAtlas, { waitUntil() {} });
ok('RPC sem o segredo: 401', d.status === 401);
d = await atlas.fetch(new Request('https://atlas-api.example/api/portal/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://idealolimpico.com.br', Authorization: 'Bearer ' + SEGREDO }, body: '{"method":"encerrarSessaoAluno","args":[""]}' }), envAtlas, { waitUntil() {} });
ok('RPC pelo navegador (com Origin): 403', d.status === 403);
d = await atlas.fetch(new Request('https://atlas-api.example/api/portal/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SEGREDO }, body: '{"method":"getHome","args":["a"]}' }), envAtlas, { waitUntil() {} });
ok('Operação desconhecida: recusada', (await d.json()).error === 'Operação não permitida.');

/* ---------- código por e-mail ---------- */
let r = await portal('solicitarCodigoAluno', '55555');
ok('Matrícula fora da lista: mesma resposta, nenhum e-mail', r.ok && /Se a matrícula estiver cadastrada/.test(r.data.mensagem) && emails.length === 0, JSON.stringify(r));
r = await portal('solicitarCodigoAluno', '99999');
const c1 = codigoDoEmail();
ok('Pede o código: e-mail para RA@aluno.grupoideal.com.br, pela Cloudflare', r.ok && emails.length === 1 && emails[0].to === '99999@aluno.grupoideal.com.br' && /^\d{6}$/.test(c1) && emails[0].from.email === 'codigo@idealolimpico.com.br', JSON.stringify(emails[0]));
ok('Banco guarda só o hash do código', db.prepare("SELECT codigo_hash FROM portal_codigos WHERE ra='99999'").get().codigo_hash !== c1 && !JSON.stringify(db.prepare('SELECT * FROM portal_codigos').all()).includes(c1));
r = await portal('solicitarCodigoAluno', '99999');
ok('Segundo pedido no mesmo minuto: recusado', !r.ok && /Aguarde 1 minuto/.test(r.error));
ok('Nenhuma operação foi ao Apps Script', paraAppsScript.length === 0, paraAppsScript.join(','));
const errado = c1 === '000000' ? '111111' : '000000';
r = await portal('autenticarAlunoCodigo', '99999', errado);
ok('Código errado: mensagem genérica', !r.ok && r.error === 'Código inválido ou expirado. Confira o código ou peça um novo.');
r = await portal('autenticarAlunoCodigo', '99999', 'abc');
ok('Código fora do formato: pede 6 dígitos', !r.ok && /6 dígitos/.test(r.error));
r = await portal('autenticarAlunoCodigo', '99999', c1);
ok('Código certo: abre a sessão com os dados do ATLAS', r.ok && r.data.status === 'OK' && /^[0-9a-f]{64}$/.test(r.data.sessao) && r.data.aluno.nome === 'Aluno Fictício Sete' && r.data.aluno.cpfPendente === true && r.data.aluno.atlas === true, JSON.stringify(r).slice(0, 300));
const sessao = r.data.sessao;
ok('Banco guarda só o hash da sessão', !JSON.stringify(db.prepare('SELECT * FROM portal_sessoes_aluno').all()).includes(sessao));
r = await portal('autenticarAlunoCodigo', '99999', c1);
ok('O mesmo código não vale duas vezes', !r.ok);

// cinco erros apagam o código
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const c2 = codigoDoEmail();
for (let i = 0; i < 5; i++) await portal('autenticarAlunoCodigo', '99998', c2 === '000000' ? '111111' : '000000');
r = await portal('autenticarAlunoCodigo', '99998', c2);
ok('Depois de 5 erros o código deixa de valer', !r.ok);
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const c4 = codigoDoEmail(), errado4 = c4 === '000000' ? '111111' : '000000';
await Promise.all(Array.from({ length: 8 }, () => portal('autenticarAlunoCodigo', '99998', errado4)));
r = await portal('autenticarAlunoCodigo', '99998', c4);
ok('8 palpites simultâneos esgotam o código (no máximo 5 contam)', !r.ok);
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const c3 = codigoDoEmail();
avancar(601);
r = await portal('autenticarAlunoCodigo', '99998', c3);
ok('Código vencido (10 min): recusado', !r.ok);

// Provedor de e-mail fora: a resposta continua igual à de uma matrícula inexistente.
liberar(); avancar(61);
const enviarOriginal = envAtlas.EMAIL.send;
envAtlas.EMAIL.send = async () => { throw new Error('fora'); };
const rFora = await portal('solicitarCodigoAluno', '99998');
const rInexistente = await portal('solicitarCodigoAluno', '55554');
envAtlas.EMAIL.send = enviarOriginal;
ok('Envio falhou: mesma resposta de matrícula inexistente e o código daquela emissão é apagado', rFora.ok && rInexistente.ok && rFora.data.mensagem.replace('99998', 'X') === rInexistente.data.mensagem.replace('55554', 'X') && !db.prepare("SELECT 1 FROM portal_codigos WHERE ra='99998'").get(), JSON.stringify([rFora, rInexistente]).slice(0, 300));

/* ---------- sessão, confirmação e sair ---------- */
r = await portal('confirmarCadastroAluno', sessao, { emailPessoal: 'familia@example.com', cpf: '', whatsappAluno: '', responsavelNome: 'Responsável Fictício', responsavelVinculo: 'Mãe', responsavelWhatsapp: '(91) 99999-0000' });
ok('Aluno sem CPF na lista: confirmação exige o CPF', !r.ok && /CPF/.test(r.error), r.error);
r = await portal('confirmarCadastroAluno', sessao, { emailPessoal: 'familia@example.com', cpf: '529.982.247-25', whatsappAluno: '', responsavelNome: 'Responsável Fictício', responsavelVinculo: 'Mãe', responsavelWhatsapp: '(91) 99999-0000', atlas: { ra: '99999', prova: 'x' } });
ok('Confirma os dados: grava no ATLAS e devolve a tela inicial do catálogo', r.ok && Array.isArray(r.data.home) && r.data.home.length === 5, JSON.stringify(r).slice(0, 200));
const a = db.prepare("SELECT * FROM alunos WHERE ra='99999'").get();
ok('Dados confirmados no cadastro do aluno', a.cpf === '52998224725' && a.email_pessoal === 'familia@example.com' && a.responsavel === 'Responsável Fictício' && a.confirmado_em.startsWith('2027'));
ok('Sessão marcada como confirmada', db.prepare("SELECT cadastro_confirmado FROM portal_sessoes_aluno WHERE ra='99999'").get().cadastro_confirmado === 1);

/* ---------- lembrar 10 dias ---------- */
r = await portal('lembrarAcessoAluno', sessao);
const chave = r.data && r.data.chave;
ok('Lembrar: chave no formato do portal, 10 dias', r.ok && /^L\d{5}[0-9a-f]{72}$/.test(chave) && Math.round((r.data.ate - Date.parse(envAtlas.ATLAS_AGORA_TESTE)) / 86400000) === 10, JSON.stringify(r));
avancar(1801);
r = await portal('confirmarCadastroAluno', sessao, {});
ok('Sessão vence em 30 minutos parada', !r.ok && /sessão expirou/.test(r.error), r.error);
r = await portal('retomarSessaoAluno', chave);
ok('Retoma pelo acesso lembrado: nova sessão', r.ok && r.data.status === 'OK' && r.data.sessao !== sessao && r.data.aluno.contatosConfirmadosNesteAno === true);
const sessao2 = r.data.sessao;
r = await portal('lembrarAcessoAluno', sessao2);
ok('Sessão aberta pelo lembrete não cria nova chave (não estende os 10 dias)', !r.ok && /código enviado/.test(r.error), r.error);
r = await portal('retomarSessaoAluno', 'L99998' + chave.slice(6));
ok('Chave com outra matrícula na frente: recusada', !r.ok);
r = await portal('retomarSessaoAluno', chave.slice(0, -1) + (chave.endsWith('0') ? '1' : '0'));
ok('Chave adulterada: recusada', !r.ok && /acesso lembrado expirou/.test(r.error));

/* ---------- correção de cadastro ---------- */
db.prepare("INSERT INTO portal_config (chave, valor) VALUES ('WHATSAPP_OLIMPIADAS', '91988887777')").run();
r = await portal('solicitarAlteracaoCadastral', sessao2, 'Meu nome está errado');
ok('Pedido de correção: protocolo, link do WhatsApp da equipe', r.ok && /^SC-\d{8}-\d{6}-[0-9A-F]{6}$/.test(r.data.protocolo) && r.data.whatsappUrl === 'https://wa.me/5591988887777' && r.data.whatsappConfigurado === true, JSON.stringify(r).slice(0, 300));
ok('Pedido gravado como PENDENTE e sessões do aluno derrubadas', db.prepare("SELECT status FROM portal_solicitacoes WHERE ra='99999'").get().status === 'PENDENTE' && db.prepare("SELECT COUNT(*) AS n FROM portal_sessoes_aluno WHERE ra='99999'").get().n === 0);
r = await portal('retomarSessaoAluno', chave);
ok('Pedido de correção também apaga as chaves lembradas do aluno', !r.ok);
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99999');
r = await portal('autenticarAlunoCodigo', '99999', codigoDoEmail());
ok('Com correção pendente: CADASTRO_PENDENTE, sem sessão', r.ok && r.data.status === 'CADASTRO_PENDENTE' && !r.data.sessao, JSON.stringify(r));
db.prepare("UPDATE portal_solicitacoes SET status='CONCLUIDA'").run();
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99999');
r = await portal('autenticarAlunoCodigo', '99999', codigoDoEmail());
ok('Correção concluída: volta a entrar', r.ok && r.data.status === 'OK');
const sessao3 = r.data.sessao, chave3 = (await portal('lembrarAcessoAluno', sessao3)).data.chave;
ok('Chave anterior não volta a valer; a nova vale', !(await portal('retomarSessaoAluno', chave)).ok && /^L99999/.test(chave3));
r = await portal('encerrarSessaoAluno', sessao3);
const depoisSair = await portal('retomarSessaoAluno', chave3);
ok('Sair revoga a chave lembrada daquele aparelho', !depoisSair.ok);
ok('Sair apaga a sessão', r.ok && db.prepare("SELECT COUNT(*) AS n FROM portal_sessoes_aluno WHERE ra='99999'").get().n === 0);

liberar(); avancar(61); await portal('solicitarCodigoAluno', '99999');
r = await portal('autenticarAlunoCodigo', '99999', codigoDoEmail());
const chave4 = (await portal('lembrarAcessoAluno', r.data.sessao)).data.chave;
avancar(10 * 86400 + 60);
r = await portal('retomarSessaoAluno', chave4);
ok('Chave vencida (10 dias): recusada', !r.ok);

// Tentativa CERTA em paralelo com uma errada quando restam 2 vagas: o login legítimo não pode ser perdido (com 1 vaga, quem chega primeiro leva).
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const c5 = codigoDoEmail(), e5 = c5 === '000000' ? '111111' : '000000';
for (let i = 0; i < 3; i++) await portal('autenticarAlunoCodigo', '99998', e5);
const [certa, excedente] = await Promise.all([portal('autenticarAlunoCodigo', '99998', c5), portal('autenticarAlunoCodigo', '99998', e5)]);
ok('Tentativa certa em paralelo com uma errada: entra', certa.ok && certa.data.status === 'OK' && !excedente.ok, JSON.stringify([certa.ok, excedente.ok]));

// Duas emissões de lembrete simultâneas e depois Sair: nenhuma chave fica valendo.
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const s5 = (await portal('autenticarAlunoCodigo', '99998', codigoDoEmail())).data.sessao;
const [l1, l2] = await Promise.all([portal('lembrarAcessoAluno', s5), portal('lembrarAcessoAluno', s5)]);
await portal('encerrarSessaoAluno', s5);
const restantes = [l1, l2].filter(x => x.ok);
ok('Duas emissões simultâneas + Sair: nenhuma chave continua válida', restantes.length >= 1 && (await Promise.all(restantes.map(x => portal('retomarSessaoAluno', x.data.chave)))).every(x => !x.ok) &&
  db.prepare("SELECT COUNT(*) AS n FROM portal_lembretes WHERE ra='99998'").get().n === 0);

// Sair só com a chave, depois que a sessão de 30 min já sumiu.
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const s6 = (await portal('autenticarAlunoCodigo', '99998', codigoDoEmail())).data.sessao;
const k6 = (await portal('lembrarAcessoAluno', s6)).data.chave;
avancar(1801); db.exec("DELETE FROM portal_sessoes_aluno WHERE ra='99998'");
r = await portal('encerrarSessaoAluno', k6);
ok('Sair sem sessão ativa revoga a chave pelo próprio valor dela', r.ok && !(await portal('retomarSessaoAluno', k6)).ok);
r = await portal('encerrarSessaoAluno', 'L99999' + k6.slice(6));
ok('Revogar com a matrícula trocada na chave não apaga nada de outro aluno', r.ok);
liberar(); avancar(61); await portal('solicitarCodigoAluno', '99998');
const s7 = (await portal('autenticarAlunoCodigo', '99998', codigoDoEmail())).data.sessao;
const k7 = (await portal('lembrarAcessoAluno', s7)).data.chave;
await portal('encerrarSessaoAluno', 'L99999' + k7.slice(6));
ok('Chave com RA trocado preserva o vínculo com a sessão', !!db.prepare("SELECT lembrete_hash FROM portal_sessoes_aluno WHERE ra='99998' AND lembrete_hash IS NOT NULL").get());
await portal('encerrarSessaoAluno', s7);
ok('Depois, Sair pelo token revoga o lembrete certo', !(await portal('retomarSessaoAluno', k7)).ok);

{ const pj = fs.readFileSync(repo + 'inscricoes/portal.js', 'utf8');
  ok('Portal: Sair lê a chave, limpa o aparelho na hora e revoga no servidor com até 3 tentativas e aviso',
    /function sairAluno\(\)\{const l=lerAcessoLembrado\(\);apagarAcessoLembrado\(\);trocarAluno\(\);if\(l\)revogarLembradoNoServidor\(l\.chave,1\);\}/.test(pj) &&
    /withFailureHandler\(\(\)=>\{\s*if\(tentativa<3\)/.test(pj) && /não conseguimos confirmar o encerramento/.test(pj)); }
/* ---------- virada desligada ---------- */
envProxy.PORTAL_BACKEND = '';
envProxy.APPS_SCRIPT_PROD_EXEC_URL = 'https://script.google.com/macros/s/TESTE_ID/exec';
envProxy.PORTAL_PROD_PROXY_SECRET = 'segredo-proxy-teste';
await portal('solicitarCodigoAluno', '99999');
ok('Sem PORTAL_BACKEND=atlas o login continua no Apps Script', paraAppsScript.includes('solicitarCodigoAluno'));
envProxy.PORTAL_BACKEND = 'atlas';
const antes = paraAppsScript.length;
await portal('minhasConquistas', 'x');
{ const src = fs.readFileSync(repo + '_cloudflare/ideal-olimpico-producao/worker.js', 'utf8');
  const todos = [...src.match(/const METHODS = Object\.freeze\(\{([\s\S]*?)\}\);/)[1].matchAll(/(\w+):/g)].map(m => m[1]);
  const atlasLista = src.match(/const ATLAS_RPC_METODOS = Object\.freeze\(\[([\s\S]*?)\]\);/)[1];
  ok('Com a virada, as 21 operações do portal vão ao ATLAS (nenhuma ao Apps Script)', todos.length === 21 && todos.every(m => atlasLista.includes("'" + m + "'")) && paraAppsScript.length === antes, todos.filter(m => !atlasLista.includes("'" + m + "'")).join(',')); }

ok('Eventos do portal no registro', db.prepare("SELECT COUNT(*) AS n FROM eventos WHERE acao LIKE 'portal_%'").get().n >= 8);

const falhas = results.filter(x => x[0] !== 'OK');
for (const [s, n, e] of results) console.log(s, n, s === 'OK' ? '' : e);
console.log(falhas.length ? `${falhas.length} falha(s)` : `TODOS OK (${results.length})`);
process.exit(falhas.length ? 1 : 0);
