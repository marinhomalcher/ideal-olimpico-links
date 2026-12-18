// E-mails programados às 8h de Belém (cron "0 11 * * *"), 18/12/2026. Dados fictícios.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 160)]);
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8'));
function stmt(sql, args = []) {
  return { bind: (...a) => stmt(sql, a), run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes } }; },
    first: async () => db.prepare(sql).get(...args) ?? null, all: async () => ({ results: db.prepare(sql).all(...args) }) };
}
const r2 = new Map();
const env = { DB: { prepare: sql => stmt(sql) }, MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', MS_REMETENTE: 'remetente@exemplo.test',
  IMAGENS: { put: async (k, b) => r2.set(k, typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b)),
    get: async k => r2.has(k) ? { body: r2.get(k) } : null,
    list: async ({ prefix = '' } = {}) => ({ objects: [...r2.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }) } };
const enviados = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith('https://login.microsoftonline.com/')) return new Response(JSON.stringify({ access_token: 'tk', expires_in: 3600 }), { status: 200 });
  if (String(url).includes('/sendMail')) { enviados.push(JSON.parse(opts.body).message); return new Response(null, { status: 202 }); }
  throw new Error('fetch inesperado ' + url);
};
const rodar = async (cron, quando) => {
  const real = Date; const fixo = new real(quando).getTime();
  globalThis.Date = class extends real { constructor(...a) { super(...(a.length ? a : [fixo])); } static now() { return fixo; } };
  const ctx = { p: [], waitUntil(x) { this.p.push(x); } };
  try { await worker.scheduled({ cron }, env, ctx); await Promise.allSettled(ctx.p); } finally { globalThis.Date = real; }
};
await env.IMAGENS.put('programados/anexos/exemplo.xlsx', new Uint8Array([80, 75, 3, 4]));
await env.IMAGENS.put('programados/anexos/aba1.png', new Uint8Array([137, 80, 78, 71]));
await env.IMAGENS.put('programados/apresentacao.json', JSON.stringify({ quando: '2026-12-21T08:00', para: ['a@exemplo.test', 'b@exemplo.test'],
  assunto: 'Apresentação fictícia', html: '<p>Olá</p><img src="cid:aba1">', anexos: [{ nome: 'exemplo.xlsx', tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', chave: 'programados/anexos/exemplo.xlsx' }, { nome: 'aba1.png', tipo: 'image/png', chave: 'programados/anexos/aba1.png', cid: 'aba1' }] }));
await env.IMAGENS.put('programados/velho.json', JSON.stringify({ quando: '2026-12-10T08:00', para: ['c@exemplo.test'], assunto: 'Velho fictício', html: '<p>x</p>' }));

await rodar('0 11 * * *', '2026-12-20T11:00:00Z');
ok('Antes do dia: nada sai (só o velho é avisado, sem envio)', enviados.length === 0, enviados.length);
const aviso = db.prepare("SELECT titulo FROM adm_avisos WHERE titulo LIKE '%não saiu%'").get();
ok('Envio perdido há mais de 3 dias vira aviso ao ADM', !!aviso, aviso && aviso.titulo);
await rodar('17 6 * * *', '2026-12-21T06:17:00Z');
ok('Rotina da madrugada não manda os programados', enviados.length === 0, enviados.length);
await rodar('0 11 * * *', '2026-12-21T11:00:00Z');
ok('Segunda às 8h: sai um e-mail', enviados.length === 1, enviados.length);
const m = enviados[0] || {};
ok('Vai para os destinatários do arquivo', (m.toRecipients || []).map(r => r.emailAddress.address).join() === 'a@exemplo.test,b@exemplo.test');
ok('Corpo em HTML', m.body && m.body.contentType === 'HTML' && m.body.content.includes('cid:aba1'));
const anx = m.attachments || [];
ok('Excel anexo e imagem dentro do texto', anx.length === 2 && !anx[0].isInline && anx[1].isInline === true && anx[1].contentId === 'aba1', JSON.stringify(anx.map(a => [a.name, a.isInline])));
ok('Marcado como enviado', !!db.prepare("SELECT valor FROM meta WHERE chave='programado_apresentacao'").get());
await rodar('0 11 * * *', '2026-12-22T11:00:00Z');
ok('Não repete no dia seguinte', enviados.length === 1, enviados.length);
ok('O velho nunca foi mandado', !enviados.some(e => e.subject === 'Velho fictício'));
for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length; console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
