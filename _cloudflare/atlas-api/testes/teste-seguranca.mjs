// Segurança (17/12/2026): repete os três ataques graves da inspeção e confere que as portas fecharam.
// 1) aviso de repetida mostrava a questão alheia com gabarito; 2) matrícula inventada travava o login de todos os alunos;
// 3) cópia de segurança montada na memória, sem aviso quando falha, e travando o encerramento de 31/12.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const S = (process.env.ATLAS_TESTE_TMP || '/tmp/atlas-testes') + '/';   // dependências (katex, exceljs) e prints
const REPO = fileURLToPath(new URL('../../../', import.meta.url));   // raiz do repositório
const worker = (await import(pathToFileURL(REPO + '_cloudflare/atlas-api/worker.js').href + '?' + Date.now())).default;
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 160)]);

// ---- D1 falso (SQLite real) ----
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(REPO + '_cloudflare/atlas-api/schema.sql', 'utf8'));
function stmt(sql, args = []) {
  return {
    bind: (...a) => { if (a.length > 100) throw new Error('D1_ERROR: too many SQL variables'); return stmt(sql, a); },   // limite real do D1
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) })
  };
}
const DB = { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
const CLIENT = '432003570373-cscu1nvoldack2luihm9lnlsi9q2p115.apps.googleusercontent.com';
const env = { ATLAS_HOJE_TESTE: '2026-11-13' /* data fixa (dia de aula): não depende do relógio real */, DB, GOOGLE_CLIENT_ID: CLIENT, ADMIN_EMAIL: 'marinhomalcher@gmail.com', ATLAS_MAILER_URL: 'https://mailer.test/exec', ATLAS_MAILER_SECRET: 'segredo-de-teste', ATLAS_AVISOS_ATIVOS: '1' };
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

const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token, origin = ORIGIN, ctype = 'application/json' } = {}) {
  /*__tagsAuto*/ if (body&&body.dados&&typeof body.dados==='object'&&body.dados.tags===undefined&&/^\/api\/itens(\/[A-Z]\d{7})?$/.test(path)) body={...body,dados:{...body.dados,tags:['teste','automatico']}};
  if (body&&Array.isArray(body.itens)&&path==='/api/itens/grupo') body={...body,itens:body.itens.map(d=>d&&d.tags===undefined?{...d,tags:['teste','grupo']}:d)};
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = ctype;
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}



db.exec("UPDATE usuarios SET papel='supervisor' WHERE nome='Márcio Alex'");
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Sup Química','sup.quimica@grupoideal.com.br','Química','supervisor')");
const lastCode=()=>mails.at(-1)?.codigo;
async function entrar(email){ db.exec('DELETE FROM login_rate_limits'); await call('/api/login/codigo',{method:'POST',body:{email}}); const r=await call('/api/login/verificar',{method:'POST',body:{email,codigo:lastCode()}}); return r.data.token; }


const tEdi=await (async()=>{db.exec('DELETE FROM login_rate_limits');await call('/api/login/codigo',{method:'POST',body:{email:'edi.franco@grupoideal.com.br'}});return (await call('/api/login/verificar',{method:'POST',body:{email:'edi.franco@grupoideal.com.br',codigo:lastCode()}})).data.token})();
async function tok(email){db.exec('DELETE FROM login_rate_limits');await call('/api/login/codigo',{method:'POST',body:{email}});return (await call('/api/login/verificar',{method:'POST',body:{email,codigo:lastCode()}})).data.token}
const tMarcio=await tok('marcio.alex@grupoideal.com.br'), tSupQ=await tok('sup.quimica@grupoideal.com.br');
const L=(await import('node:assert')).default;
const tAdm=(await call('/api/adm/login',{method:'POST',body:{credential:await jwt({})}})).data.token;

const dadosDe=(c,v)=>JSON.parse(db.prepare('SELECT v.dados FROM item_versoes v JOIN itens i ON i.id=v.item_id WHERE i.codigo=?'+(v?' AND v.versao='+v:' AND v.versao=i.versao_atual')).get(c).dados);

// ===== 1) aviso de questão repetida =====
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel) VALUES ('Prof Química','prof.quimica@grupoideal.com.br','Química','professor')");
db.exec("INSERT INTO usuarios (nome,email,disciplina,papel,digitador) VALUES ('Digitadora Um','digitadora.um@grupoideal.com.br',NULL,'professor',1)");
const tProfQ = await tok('prof.quimica@grupoideal.com.br');
const alvo = { etapa: 'em', origem: 'autoral', dificuldade: '', assunto: 'Estequiometria', bloom: 'Aplicar',
  'texto-base': '<p>Em um laboratório fictício, um técnico dissolveu 58,5 g de cloreto de sódio em água suficiente para completar 2 litros de solução. Considere a massa molar do sal igual a 58,5 g/mol.</p>',
  comando: '<p>De acordo com o texto, assinale a alternativa correta sobre a concentração da solução obtida.</p>',
  'alt-a': '2,0 mol/L, porque a massa foi dobrada.', 'alt-b': '1,0 mol/L, porque há um mol de sal.', 'alt-c': '0,25 mol/L, um quarto do valor.', 'alt-d': '0,5 mol/L, um mol em dois litros.', 'alt-e': '4,0 mol/L, o dobro do dobro.', gabarito: 'D', resolucao: 'n = 1 mol; 1/2 = 0,5 mol/L.' };
let r = await call('/api/itens', { method: 'POST', token: tProfQ, body: { dados: alvo, confirmar_repetida: true } });
const codAlvo = r.data.item.codigo;
ok('Questão de Química gravada', r.status === 200 && /^Q\d{7}$/.test(codAlvo), codAlvo);

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sobe = async t => (await (await worker.fetch(new Request('https://atlas-api.test/api/imagens', { method: 'POST', headers: { Origin: ORIGIN, Authorization: 'Bearer ' + t, 'Content-Type': 'image/png' }, body: png }), env)).json()).url;
const img = async t => '<p><img src="' + await sobe(t) + '"></p>';
const isca = async t => ({ etapa: 'em', origem: 'autoral', dificuldade: '', assunto: 'Barroco', bloom: 'Lembrar', 'texto-base': '',
  comando: '<p>De acordo com o texto, assinale a alternativa correta sobre</p>',
  'alt-a': await img(t), 'alt-b': await img(t), 'alt-c': await img(t), 'alt-d': await img(t), 'alt-e': await img(t), gabarito: 'A' });
const vazou = x => /cloreto|mol\/L|58,5/.test(JSON.stringify(x || ''));

r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: await isca(tEdi) } });
let rep = r.data.repetidas && r.data.repetidas[0];
ok('Professor de outra disciplina: o aviso continua, com código e percentuais', r.status === 409 && rep && rep.codigo === codAlvo && rep.enunciado >= 60, JSON.stringify(r.data).slice(0, 150));
ok('Professor de outra disciplina: não recebe texto, alternativas nem gabarito', rep && rep.dados === undefined && !vazou(r.data), JSON.stringify(r.data).slice(0, 150));
ok('O aviso fica registrado nos eventos, no nome de quem tentou', db.prepare("SELECT e.detalhe FROM eventos e JOIN usuarios u ON u.id = e.usuario_id WHERE e.acao = 'repetida_avisada' AND u.nome = 'Edi Franco'").all().some(e => e.detalhe.includes(codAlvo)));

const tDig = await tok('digitadora.um@grupoideal.com.br');
r = await call('/api/itens/digitador', { method: 'POST', token: tDig, body: { disciplina: 'Literatura', dados: await isca(tDig) } });
ok('Digitador: aviso sem o conteúdo', r.status === 409 && r.data.repetidas?.[0]?.codigo === codAlvo && !vazou(r.data), r.status + ' ' + JSON.stringify(r.data).slice(0, 150));
r = await call('/api/itens/digitador/repetidas', { method: 'POST', token: tDig, body: { itens: [{ n: 1, disciplina: 'Química', dados: { ...alvo, 'texto-base': '<p>Outro enunciado, inventado para o teste, sobre uma solução salina preparada em sala de aula por estudantes.</p>', comando: '<p>Qual é a concentração obtida?</p>' } }] } });
ok('Digitador, conferência do lote: parecida sem o conteúdo', r.status === 200 && r.data.repetidas?.['1']?.[0]?.tipo === 'parecida' && !vazou(r.data), JSON.stringify(r.data).slice(0, 200));
r = await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: [{ n: 1, disciplina: 'Química', dados: { ...alvo, 'texto-base': '<p>Outro enunciado, inventado para o teste, sobre uma solução salina preparada em sala de aula por estudantes.</p>', comando: '<p>Qual é a concentração obtida?</p>' } }] } });
ok('ADM, conferência do lote: continua vendo lado a lado', r.status === 200 && r.data.repetidas?.['1']?.[0]?.dados?.gabarito === 'D', JSON.stringify(r.data).slice(0, 200));

r = await call('/api/itens', { method: 'POST', token: tProfQ, body: { dados: { ...alvo, resolucao: 'outra' } } });
ok('O próprio autor continua vendo a comparação lado a lado', r.status === 409 && r.data.repetidas?.[0]?.dados?.gabarito === 'D', JSON.stringify(r.data).slice(0, 150));

// Supervisor: vê a comparação só quando a outra questão é da disciplina dele.
r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: await isca(tEdi), confirmar_repetida: true } });
const codIsca = r.data.item.codigo;
r = await call('/api/itens/' + codIsca, { token: tMarcio });
ok('Supervisor de Literatura abre a isca: vê que parece a de Química, sem o conteúdo', r.status === 200 && r.data.item?.repetidas?.[0]?.codigo === codAlvo && !vazou(r.data.item.repetidas), JSON.stringify(r.data.item && r.data.item.repetidas).slice(0, 150));
r = await call('/api/itens', { method: 'POST', token: tProfQ, body: { dados: { ...alvo, resolucao: 'mais uma' }, confirmar_repetida: true } });
ok('Trava de reenvio continua: questão igual não sobe', r.status === 409 && !r.data.item, r.status);
const quase = { ...alvo, comando: '<p>De acordo com o texto, assinale a alternativa correta sobre a concentração da solução que foi obtida pelo técnico.</p>' };
r = await call('/api/itens', { method: 'POST', token: tProfQ, body: { dados: quase, confirmar_repetida: true } });
const codQuase = r.data.item && r.data.item.codigo;
r = await call('/api/adm/itens/' + codIsca, { token: tAdm });
ok('ADM: continua vendo lado a lado', r.status === 200 && r.data.item?.repetidas?.[0]?.dados?.gabarito === 'D', JSON.stringify(r.data.item && r.data.item.repetidas).slice(0, 120));
db.prepare("UPDATE itens SET situacao = 'descartado' WHERE codigo = ?").run(codIsca);   // a isca sai: sobra a repetida de Química
r = await call('/api/itens/' + codQuase, { token: tSupQ });
ok('Supervisor de Química: continua vendo lado a lado a repetida da disciplina dele', r.status === 200 && r.data.item?.repetidas?.[0]?.dados?.gabarito === 'D', JSON.stringify(r.data.item && r.data.item.repetidas).slice(0, 150));

// ===== 2) login dos alunos: matrícula inventada não gasta o teto geral =====
const SEGREDO = 'segredo-do-portal-para-os-testes-0123456789', emails = [];
Object.assign(env, { PORTAL_ATLAS_SECRET: SEGREDO, EMAIL_ALUNOS_CLOUDFLARE: 'true', EMAIL: { send: async m => { emails.push(m); } }, ATLAS_HOJE_TESTE: '2027-02-10', ATLAS_AGORA_TESTE: '2027-02-10T15:00:00Z' });
for (let k = 0; k < 40; k++) db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, cpf, ano) VALUES (?, ?, 'BC','7º ANO','7EFA','EF2','10/05/2014','',2027)").run(String(90000 + k), 'Aluno Fictício ' + k);
async function rpc(method, ...args) {
  const fundo = [];
  const res = await worker.fetch(new Request('https://atlas-api.test/api/portal/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SEGREDO }, body: JSON.stringify({ method, args }) }), env, { waitUntil(p) { fundo.push(p); } });
  const corpo = await res.json(); await Promise.all(fundo); return corpo;
}
db.exec('DELETE FROM login_rate_limits');
let recusados = 0;
for (let k = 0; k < 40; k++) { const x = await rpc('solicitarCodigoAluno', String(10000 + k)); if (!x.ok) recusados++; }
ok('Ataque: 40 pedidos com matrículas inventadas em um minuto não enviam nada', emails.length === 0 && recusados === 0, emails.length + ' e-mails, ' + recusados + ' recusados');
let x = await rpc('solicitarCodigoAluno', '90000');
ok('Depois do ataque, o aluno de verdade pede o código e recebe', x.ok === true && emails.length === 1 && /\d{6}/.test(emails[0].text || ''), JSON.stringify(x).slice(0, 120) + ' ' + emails.length);
const inventada = await rpc('solicitarCodigoAluno', '10999');
const semRa = v => JSON.stringify(v).replace(/\d{5}/g, '#');
ok('A resposta é igual para matrícula que existe e que não existe', x.ok === true && inventada.ok === true && semRa(x) === semRa(inventada), semRa(x).slice(0, 120));
// O teto de verdade continua valendo: a caixa envia no máximo 30 e-mails por minuto.
let enviados = emails.length, barrados = 0;
for (let k = 1; k < 40; k++) { const y = await rpc('solicitarCodigoAluno', String(90000 + k)); if (!y.ok && /Muitos alunos/.test(y.error || '')) barrados++; }
ok('Teto geral continua: no máximo 25 códigos por minuto para alunos de verdade', emails.length === 25 && barrados === 15, emails.length + ' enviados, ' + barrados + ' barrados');
const fora = await rpc('solicitarCodigoAluno', '10777');
ok('Com o teto cheio, matrícula inventada recebe a mesma recusa (não dá para descobrir quem existe)', fora.ok === false && /Muitos alunos/.test(fora.error || ''), JSON.stringify(fora));

// ===== 3) cópia de segurança em partes, aviso quando falha e encerramento independente =====
const MIN = 5 * 1024 * 1024; const envios = [];
env.IMAGENS.createMultipartUpload = async (key, o) => {
  const e = { key, partes: [], completo: false, abortado: false };
  envios.push(e);
  return { uploadPart: async (n, b) => { e.partes.push({ n, bytes: new Uint8Array(b).slice() }); return { partNumber: n, etag: 'e' + n }; },
    complete: async lista => {
      const tam = e.partes.map(p => p.bytes.length);
      if (lista.length !== e.partes.length || tam.slice(0, -1).some(t => t !== tam[0] || t < MIN)) throw new Error('R2: partes de tamanho diferente ou menores que 5 MiB');
      const tudo = new Uint8Array(tam.reduce((a, b) => a + b, 0)); let pos = 0; for (const p of e.partes) { tudo.set(p.bytes, pos); pos += p.bytes.length; }
      r2store.set(key, { bytes: tudo, o, up: new Date() }); e.completo = true; },
    abort: async () => { e.abortado = true; } };
};
// banco grande de mentira: 20 MB de eventos
const grande = 'ç'.repeat(5000);
db.exec('BEGIN'); const ins = db.prepare("INSERT INTO eventos (acao, detalhe) VALUES ('teste_volume', ?)"); for (let k = 0; k < 2000; k++) ins.run(grande + k); db.exec('COMMIT');
r = await call('/api/adm/backups', { method: 'POST', token: tAdm, body: {} });
const chave = [...r2store.keys()].find(k => k.startsWith('backups/'));
const arq = r2store.get(chave);
let copia = null; try { copia = JSON.parse(new TextDecoder().decode(arq.bytes)); } catch { /* fica null */ }
ok('Cópia manual sai em partes iguais (mais de uma)', r.status === 200 && envios[0].completo && envios[0].partes.length >= 3 && r.data.backup.bytes === arq.bytes.length, r.status + ' partes ' + (envios[0] && envios[0].partes.length));
ok('O arquivo final é um JSON inteiro, no formato de antes', copia && copia.atlas_backup === 1 && copia.origem.startsWith('manual:') && Array.isArray(copia.tabelas.itens) && copia.tabelas.itens.length === r.data.backup.itens);
ok('Nenhuma linha se perde nem se repete', copia && copia.tabelas.eventos.filter(e => e.acao === 'teste_volume').length === 2000 && copia.tabelas.eventos.at(-1).detalhe.startsWith('ç') && copia.tabelas.usuarios.length === db.prepare('SELECT COUNT(*) n FROM usuarios').get().n);
ok('Tabelas que ficavam de fora agora entram', copia && ['conferencias', 'item_medidas', 'adm_avisos', 'lote_pendencias', 'portal_pedidos'].every(t => Array.isArray(copia.tabelas[t])));
ok('Sessões e códigos de login continuam fora da cópia', copia && !['sessoes', 'login_codigos', 'portal_codigos', 'portal_sessoes_aluno', 'login_rate_limits'].some(t => t in copia.tabelas));

// falha na cópia diária: aviso ao ADM e as outras rotinas rodam
const boa = env.IMAGENS.createMultipartUpload;
env.IMAGENS.createMultipartUpload = async () => ({ uploadPart: async () => { throw new Error('armazenamento fora do ar (teste)'); }, complete: async () => {}, abort: async () => { envios.push({ abortado: true }); } });
db.exec("INSERT INTO redacao_turmas (ano, unidade, segmento, serie, codigo) VALUES (2026, 'BC', 'EM', '3ª SÉRIE', '3EMA')");
env.ATLAS_HOJE_TESTE = '2026-12-31';
const antesAvisos = db.prepare('SELECT COUNT(*) n FROM adm_avisos').get().n;
const cctx = { p: [], waitUntil(p) { this.p.push(p); } };
const erroAntigo = console.error; console.error = () => {};
await worker.scheduled({ cron: '17 6 * * *' }, env, cctx); await Promise.all(cctx.p);
console.error = erroAntigo;
const avisos = db.prepare('SELECT titulo, texto FROM adm_avisos ORDER BY id').all().slice(antesAvisos);
ok('Cópia diária falhou: o ADM recebe um aviso dentro do ATLAS', avisos.some(a => /Falhou hoje: cópia de segurança diária/.test(a.titulo) && /fora do ar/.test(a.texto)), JSON.stringify(avisos.map(a => a.titulo)));
ok('Envio pela metade é cancelado no armazenamento', envios.some(e => e.abortado === true));
ok('Em 31/12, o encerramento da Redação roda mesmo com a cópia falhando', db.prepare('SELECT COUNT(*) n FROM redacao_turmas WHERE ano = 2026').get().n === 0 && db.prepare("SELECT COUNT(*) n FROM eventos WHERE acao = 'redacao_ano_encerrado'").get().n === 1);
const rel = avisos.find(a => /Redação encerrado/.test(a.titulo));
ok('O relatório do encerramento avisa que a cópia nova falhou e que as antigas ficaram', rel && /cópia nova falhou/.test(rel.texto) && r2store.has(chave), rel && rel.texto.slice(0, 80));
env.IMAGENS.createMultipartUpload = boa; env.ATLAS_HOJE_TESTE = '2026-11-13';
const c2 = { p: [], waitUntil(p) { this.p.push(p); } };
await worker.scheduled({ cron: '17 6 * * *' }, env, c2); await Promise.all(c2.p);
ok('Dia normal: cópia automática feita, sem aviso de falha', db.prepare("SELECT COUNT(*) n FROM eventos WHERE acao = 'backup_feito' AND detalhe LIKE '%automatico%'").get().n === 1 && db.prepare("SELECT COUNT(*) n FROM adm_avisos WHERE titulo LIKE 'Falhou hoje%'").get().n === 1);

// ===== 4) lote B: segredo próprio dos links, renovação de imagem e rota de saúde =====
const { createHmac } = await import('node:crypto');
const assina = (segredo, texto) => createHmac('sha256', segredo).update(texto).digest('hex');
const status = async url => (await worker.fetch(new Request(url), env)).status;
const corpo = async url => { const x = await worker.fetch(new Request(url), env); return x.status + ' ' + (await x.text()).slice(0, 80); };
const idImg = [...r2store.keys()].find(k => k.startsWith('img/')).slice(4);
const daqui = seg => Math.floor(Date.now() / 1000) + seg;
const linkImg = (segredo, exp) => 'https://atlas-api.marinhomalcher.workers.dev/img/' + idImg + '?e=' + exp + '&s=' + assina(segredo, 'img:' + idImg + ':' + exp);
env.ATLAS_HOJE_TESTE = '2026-12-20';
// sem o segredo novo, tudo continua como antes
ok('Sem ATLAS_LINK_SECRET: link assinado com o segredo antigo continua valendo', await status(linkImg('segredo-de-teste', daqui(3600))) === 200);
// com o segredo novo
env.ATLAS_LINK_SECRET = 'segredo-novo-so-dos-links-0123456789'; env.ATLAS_LINK_ANTIGO_ATE = '2027-01-20';
const novoLink = await sobe(tEdi);
ok('Com ATLAS_LINK_SECRET: os links novos saem assinados com ele', novoLink.endsWith(assina(env.ATLAS_LINK_SECRET, 'img:' + novoLink.match(/img\/([0-9a-f]{32})\?e=(\d+)/).slice(1).join(':'))) && await status(novoLink) === 200);
ok('Transição: link antigo ainda abre até a data marcada', await status(linkImg('segredo-de-teste', daqui(3600))) === 200);
env.ATLAS_HOJE_TESTE = '2027-01-21';
ok('Depois da data: link fabricado com o segredo do enviador de e-mails é recusado (imagem)', await status(linkImg('segredo-de-teste', daqui(3600))) === 404);
const linkProvaCom = (segredo, exp) => 'https://atlas-api.test/provas/1/prova.docx?e=' + exp + '&s=' + assina(segredo, 'prova:1:' + exp);
const pAntigo = await corpo(linkProvaCom('segredo-de-teste', daqui(3600))), pNovo = await corpo(linkProvaCom(env.ATLAS_LINK_SECRET, daqui(3600)));
ok('Depois da data: link de prova fabricado com o segredo antigo é recusado', /^404 .*Link inválido/.test(pAntigo) && !/Link inválido/.test(pNovo), pAntigo + ' / ' + pNovo);
ok('Sem a data de transição nas variáveis, o segredo antigo não vale', await (async () => { env.ATLAS_HOJE_TESTE = '2026-12-20'; delete env.ATLAS_LINK_ANTIGO_ATE; const st = await status(linkImg('segredo-de-teste', daqui(3600))); env.ATLAS_LINK_ANTIGO_ATE = '2027-01-20'; return st === 404; })());

// renovação de link de imagem
const renova = async links => (await call('/api/imagens/links', { method: 'POST', token: tEdi, body: { links } })).data.links || {};
let rv = await renova(['atlas:img/' + idImg]);
ok('Ataque: código cru da imagem não ganha mais link novo', Object.keys(rv).length === 0, JSON.stringify(rv).slice(0, 100));
const vencidoOntem = linkImg(env.ATLAS_LINK_SECRET, daqui(-86400)), vencidoVelho = linkImg(env.ATLAS_LINK_SECRET, daqui(-9 * 86400));
rv = await renova([vencidoOntem, vencidoVelho, vencidoOntem.slice(0, -1) + (vencidoOntem.endsWith('0') ? '1' : '0'), 'x' + vencidoOntem, vencidoOntem + '&a=1']);
ok('Link assinado e vencido ontem é renovado (rascunho guardado no navegador)', !!rv[vencidoOntem] && await status(rv[vencidoOntem]) === 200);
ok('Link vencido há mais de 8 dias, adulterado ou com sobra não é renovado', Object.keys(rv).length === 1, Object.keys(rv).length);
rv = await renova([linkImg('segredo-de-teste', daqui(-3600))]);
ok('Na transição, link antigo vencido ainda é renovado, já com o segredo novo', Object.values(rv).length === 1 && Object.values(rv)[0].endsWith(assina(env.ATLAS_LINK_SECRET, 'img:' + idImg + ':' + Object.values(rv)[0].match(/e=(\d+)/)[1])));
// questão salva com link antigo continua sendo aceita na transição
r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: { etapa: 'em', origem: 'autoral', dificuldade: '', assunto: 'Barroco', bloom: 'Lembrar', 'texto-base': '<p>Texto fictício com figura, inventado só para o teste dos links assinados de imagem.</p><p><img src="' + linkImg('segredo-de-teste', daqui(3600)) + '"></p>', comando: '<p>A figura acima representa principalmente o</p>', 'alt-a': 'primeiro caso.', 'alt-b': 'segundo caso.', 'alt-c': 'terceiro caso.', 'alt-d': 'quarto caso.', 'alt-e': 'quinto caso.', gabarito: 'A' }, confirmar_repetida: true } });
ok('Na transição, questão com link antigo de imagem é salva normalmente', r.status === 200, r.status + ' ' + (r.data.error || ''));

// rota de saúde
r = await call('/api/saude');
ok('Saúde, sem login: só o básico', r.status === 200 && r.data.ok === true && r.data.schema && Object.keys(r.data).sort().join() === 'banco,ok,schema', Object.keys(r.data).join());
r = await call('/api/saude', { token: tEdi });
ok('Saúde, professor logado: só o básico', Object.keys(r.data).sort().join() === 'banco,ok,schema', Object.keys(r.data).join());
r = await call('/api/saude', { token: tAdm });
ok('Saúde, ADM logado: detalhes da configuração', r.data.envio === 'apps-script' && r.data.portal_aluno === true && r.data.segredo_links === 'proprio' && 'codigo_supervisor' in r.data, JSON.stringify(r.data));

// ---- Lote D (17/12/2026): o servidor só guarda o HTML que o editor produz (lista permitida) ----
const literaria = (comando, extra = {}) => ({ etapa: 'em', origem: 'autoral', dificuldade: '', assunto: 'Barroco', bloom: 'Lembrar', 'texto-base': '',
  comando, 'alt-a': 'Primeira alternativa fictícia do teste de filtro.', 'alt-b': 'Segunda alternativa fictícia do teste de filtro.', 'alt-c': 'Terceira alternativa fictícia do teste de filtro.',
  'alt-d': 'Quarta alternativa fictícia do teste de filtro.', 'alt-e': 'Quinta alternativa fictícia do teste de filtro.', gabarito: 'B', ...extra });
const ATAQUES = {
  'desenho vetorial com link': '<p>Texto</p><svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><a href="https://exemplo.invalid/"><path d="M0 0h9v9H0z"></path></a></svg>',
  'link comum': '<p>Veja <a href="https://exemplo.invalid/">aqui</a> a resposta.</p>',
  'link com endereço disfarçado': '<p><a href="&#106;avascript&#58;alert(1)">clique</a></p>',
  'estilo que cobre a tela': '<div style="position:fixed;top:0;left:0;width:100%;height:100%">Sessão expirada</div>',
  'estilo com endereço': '<span style="background-image:url(https://exemplo.invalid/x.png)">a</span>',
  'estilo com conta escondida': '<span style="width:calc(100% - 1em);height:expression(alert(1))">a</span>',
  'campo de formulário': '<p>Senha: <input type="password" name="s"></p>',
  'botão': '<button type="button">Entrar</button>',
  'áudio com endereço': '<audio src="https://exemplo.invalid/a.mp3"></audio>',
  'desenho com conteúdo de fora': '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><use href="https://exemplo.invalid/a.svg#x"></use></svg>',
  'desenho com HTML dentro': '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><foreignObject><p>x</p></foreignObject></svg>',
  'fórmula com ação': '<math xmlns="http://www.w3.org/1998/Math/MathML"><maction actiontype="statusline"><mi>x</mi></maction></math>',
  'fórmula com link': '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi href="https://exemplo.invalid/">x</mi></math>',
  'atributo de arrastar': '<p draggable="true">texto</p>',
  'identificador repetido de tela': '<p id="entrar">texto</p>',
  'marca desconhecida': '<marquee>texto</marquee>',
  'comentário condicional': '<!--[if IE]><p>x</p><![endif]-->',
  'marca que não fecha': '<p>texto <span class="a',
  'animação de desenho': '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"><animate attributeName="d" values="M0 0"></animate></svg>'
};
const passaram = [];
for (const [nome, html] of Object.entries(ATAQUES)) {
  r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: literaria('<p>Sobre o texto fictício do filtro, assinale a opção adequada.</p>' + html), confirmar_repetida: true } });
  if (!(r.status === 400 && /não permitido/.test(r.data.error || ''))) passaram.push(nome + ' → ' + r.status);
}
ok('Servidor recusa os ' + Object.keys(ATAQUES).length + ' conteúdos fora do que o editor produz (link, estilo que cobre a tela, formulário, desenho com link…)', passaram.length === 0, passaram.join('; '));
r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: literaria('<p>Assinale a opção adequada sobre o poema fictício do filtro.</p>', { 'alt-c': 'Terceira <a href="https://exemplo.invalid/">alternativa</a> fictícia do teste de filtro.' }), confirmar_repetida: true } });
ok('A recusa vale também nas alternativas', r.status === 400 && /alt-c/.test(r.data.error || ''), r.status + ' ' + r.data.error);
const FORMULA = '<span class="atlas-equation" data-latex="\\frac{a}{b} &lt; 2" contenteditable="false" title="Fórmula"><span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><mfrac><mi>a</mi><mi>b</mi></mfrac><mo>&lt;</mo><mn>2</mn></mrow><annotation encoding="application/x-tex">\\frac{a}{b} &lt; 2</annotation></semantics></math></span>' +
  '<span class="katex-html" aria-hidden="true"><span class="base"><span class="strut" style="height:1.0404em;vertical-align:-0.345em;"></span><span class="mord"><span class="mfrac"><span class="vlist-t vlist-t2"><span class="vlist-r"><span class="vlist" style="height:0.6954em;"><span style="top:-2.655em;"><span class="pstrut" style="height:3em;"></span><span class="mord mathnormal mtight">b</span></span><span style="top:-3.23em;"><span class="frac-line" style="border-bottom-width:0.04em;"></span></span></span></span></span></span></span>' +
  '<span class="svg-align" style="position:relative;width:calc(100% - 0.5em);min-width:1em;"><svg xmlns="http://www.w3.org/2000/svg" width="400em" height="1.08em" viewBox="0 0 400000 1080" preserveAspectRatio="xMinYMin slice"><path d="M95,702 c-2.7,0,-7.17,-2.7,-13.5,-8z"></path></svg></span></span></span></span></span>';
const LEGITIMO = '<p class="al-just">Leia o poema <em>fictício</em> e a tabela, com x &lt; 3 e 2 > 1, e considere ' + FORMULA + '.</p><div class="versos centro">Verso um<br>Verso dois</div>' +
  '<table><tbody><tr><th colspan="2">Dados</th></tr><tr><td>a</td><td><strong>b</strong><sup>2</sup><sub>i</sub></td></tr></tbody></table><ol class="atlas-linhas"><li>Linha um</li><li class="recuo">Linha dois</li></ol><p>Assinale a opção que interpreta o conjunto.</p>';
r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: literaria(LEGITIMO), confirmar_repetida: true } });
ok('O que o editor produz continua entrando: fórmula desenhada, tabela, versos, linhas numeradas, sinal de menor no texto', r.status === 200 && !!r.data.item, r.status + ' ' + (r.data.error || ''));

for (const x of results) console.log(x.join(' | '));
const bad = results.filter(x => x[0] !== 'OK  ').length; console.log(bad ? `\n${bad} FALHA(S)` : `\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
