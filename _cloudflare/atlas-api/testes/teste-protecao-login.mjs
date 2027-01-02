// Proteções da entrada (02/01/2027): no máximo 3 tentativas por código, acesso só do Brasil e captcha (Turnstile).
// Banco em memória, e-mail e Cloudflare simulados; nada sai para a internet. Só dados fictícios.
import { correio } from './correio.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 200)]);

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8'));
function stmt(sql, args = []) {
  return { bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }) };
}
const DB = { prepare: sql => stmt(sql), batch: async l => { for (const s of l) await s.run(); } };
const env = { ATLAS_HOJE_TESTE: '2026-11-13', DB, GOOGLE_CLIENT_ID: 'x', ADMIN_EMAIL: 'adm@example.com', ...correio('segredo-de-teste') };
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Professora Fictícia','prof.ficticia@grupoideal.com.br','Física','professor')");
const EMAIL = 'prof.ficticia@grupoideal.com.br';

const mails = [], conferencias = []; let turnstile = 'normal';
globalThis.fetch = async (url, opts) => {
  if (String(url) === 'https://mailer.test/exec') { mails.push(JSON.parse(opts.body)); return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }); }
  if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const p = new URLSearchParams(String(opts.body)); conferencias.push(Object.fromEntries(p));
    if (turnstile === 'fora') return new Response('erro', { status: 500 });
    const certo = p.get('secret') === 'segredo-turnstile' && p.get('response') === 'confirmacao-boa';
    return new Response(JSON.stringify(certo ? { success: true } : { success: false, 'error-codes': ['invalid-input-response'] }), { headers: { 'Content-Type': 'application/json' } });
  }
  throw new Error('teste: saída inesperada para ' + url);
};
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, pais, origin = ORIGIN } = {}) {
  const req = new Request('https://atlas-api.test' + path, { method, headers: { Origin: origin, 'CF-Connecting-IP': '203.0.113.7', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (pais) Object.defineProperty(req, 'cf', { value: { country: pais } });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}
const liberar = () => db.exec('DELETE FROM login_rate_limits');
const pedir = async (extra = {}) => { liberar(); return call('/api/login/codigo', { method: 'POST', body: { email: EMAIL, ...extra } }); };
const entrar = codigo => call('/api/login/verificar', { method: 'POST', body: { email: EMAIL, codigo } });
const errado = c => c === '000000' ? '111111' : '000000';

/* ---------- 3 tentativas por código ---------- */
let r = await pedir(); let c = mails.at(-1).codigo;
ok('Pede o código: e-mail enviado', r.status === 200 && /^\d{6}$/.test(c), JSON.stringify(r.data));
r = await entrar(errado(c)); const r2 = await entrar(errado(c));
ok('1ª e 2ª erradas: recusadas, com o aviso das 3 tentativas', r.status === 401 && r2.status === 401 && /3 tentativas/.test(r.data.error), r.data.error);
r = await entrar(c);
ok('3ª tentativa com o código certo: entra', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 120));

await pedir(); c = mails.at(-1).codigo;
for (let i = 0; i < 3; i++) r = await entrar(errado(c));
ok('3ª errada: recusada com a mesma mensagem', r.status === 401 && /3 tentativas/.test(r.data.error));
ok('Depois de 3 erros o código é apagado', !db.prepare('SELECT 1 FROM login_codigos').get());
r = await entrar(c);
ok('4ª tentativa, mesmo com o código certo: recusada', r.status === 401, JSON.stringify(r.data));
await pedir(); c = mails.at(-1).codigo; r = await entrar(c);
ok('Destravar = pedir um novo código: o novo entra', r.status === 200 && !!r.data.token);

await pedir(); c = mails.at(-1).codigo;
const varias = await Promise.all(Array.from({ length: 8 }, () => entrar(errado(c))));
r = await entrar(c);
ok('8 palpites simultâneos: o código morre (no máximo 3 contam)', varias.every(x => x.status === 401) && r.status === 401);
r = await call('/api/login/verificar', { method: 'POST', body: { email: 'nao.existe@grupoideal.com.br', codigo: '123456' } });
ok('E-mail sem cadastro: mesma mensagem (não revela cadastro)', r.status === 401 && /3 tentativas/.test(r.data.error));

/* ---------- só do Brasil ---------- */
liberar();
r = await call('/api/estado', { pais: 'BR' });
ok('Brasil: passa', r.status === 200 && r.data.ok === true);
r = await call('/api/estado');
ok('Sem país informado (teste local): passa', r.status === 200);
r = await call('/api/estado', { pais: 'US' });
ok('Fora do Brasil: 403 com aviso e CORS (a página consegue ler)', r.status === 403 && r.data.pais === true && /Brasil/.test(r.data.error) && r.headers.get('Access-Control-Allow-Origin') === ORIGIN, JSON.stringify(r.data));
const antes = mails.length;
r = await call('/api/login/codigo', { method: 'POST', body: { email: EMAIL }, pais: 'US' });
ok('Fora do Brasil: não pede código (nenhum e-mail, nenhum contador gasto)', r.status === 403 && mails.length === antes && !db.prepare('SELECT 1 FROM login_rate_limits').get());
r = await call('/api/adm/login', { method: 'POST', body: { credential: 'x' }, pais: 'DE' });
ok('Fora do Brasil: login do ADM também recusado', r.status === 403 && r.data.pais === true);
r = await call('/api/login/sessao', { pais: 'PT' });
ok('Fora do Brasil: sessão já aberta também não vale', r.status === 403 && r.data.pais === true);
r = await call('/api/estado', { pais: 'T1' });
ok('Rede Tor (T1): recusada', r.status === 403);
r = await call('/api/estado', { method: 'OPTIONS', pais: 'US' });
ok('Pré-consulta do navegador (OPTIONS) responde, para o aviso poder aparecer', r.status === 204);
env.PAISES_PERMITIDOS = 'BR, PT';
r = await call('/api/estado', { pais: 'PT' }); const rUs = await call('/api/estado', { pais: 'US' });
ok('PAISES_PERMITIDOS="BR, PT": Portugal passa, EUA não', r.status === 200 && rUs.status === 403);
env.PAISES_PERMITIDOS = '*';
r = await call('/api/estado', { pais: 'US' });
ok('PAISES_PERMITIDOS="*": trava desligada', r.status === 200);
env.PAISES_PERMITIDOS = '';
r = await call('/api/estado', { pais: 'US' });
ok('Variável vazia: vale o padrão (só Brasil)', r.status === 403);
delete env.PAISES_PERMITIDOS;

/* ---------- captcha ---------- */
r = await call('/api/estado');
ok('Sem configuração: captcha desligado', r.data.captcha === undefined);
env.TURNSTILE_SITE_KEY = 'chave-publica';
r = await call('/api/estado'); let n = mails.length; const semSegredo = await pedir();
ok('Só a chave pública, sem o segredo: continua desligado e o código sai', r.data.captcha === undefined && semSegredo.status === 200 && mails.length === n + 1 && conferencias.length === 0);
env.TURNSTILE_SECRET = 'segredo-turnstile';
r = await call('/api/estado');
ok('Com chave e segredo: a página recebe a chave pública (nunca o segredo)', r.data.captcha === 'chave-publica' && !JSON.stringify(r.data).includes('segredo-turnstile'));
n = mails.length; r = await pedir();
ok('Sem confirmação: recusado, devolve a chave para a tela mostrar a caixa, nenhum e-mail', r.status === 403 && r.data.captcha === 'chave-publica' && /robô/.test(r.data.error) && mails.length === n, JSON.stringify(r.data));
ok('Sem confirmação: nenhum contador do professor é gasto', !db.prepare('SELECT 1 FROM login_rate_limits').get());
r = await pedir({ captcha: 'confirmacao-falsa' });
ok('Confirmação falsa: recusado, nenhum e-mail', r.status === 403 && mails.length === n);
r = await pedir({ captcha: 'confirmacao-boa' });
ok('Confirmação boa: código enviado', r.status === 200 && mails.length === n + 1, JSON.stringify(r.data));
ok('Conferência manda o segredo, a confirmação e o IP para a Cloudflare', conferencias.at(-1).secret === 'segredo-turnstile' && conferencias.at(-1).response === 'confirmacao-boa' && conferencias.at(-1).remoteip === '203.0.113.7');
r = await entrar(mails.at(-1).codigo);
ok('Digitar o código não pede captcha de novo', r.status === 200 && !!r.data.token);
turnstile = 'fora'; n = mails.length;
r = await pedir({ captcha: 'confirmacao-boa' });
ok('Cloudflare sem responder: 503, nenhum e-mail (não libera sem conferir)', r.status === 503 && mails.length === n, JSON.stringify(r.data));
turnstile = 'normal';
r = await pedir({ captcha: 'x'.repeat(3000) });
ok('Confirmação grande demais: recusada sem consultar', r.status === 403);

for (const x of results) if (x[0] !== 'OK  ' || process.env.TESTE_VERBOSO) console.log(...x);
const falhas = results.filter(x => x[0] !== 'OK  ').length;
console.log(falhas ? `${falhas} falha(s) em ${results.length}` : `TODOS: ${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
