// Questões repetidas com margem (01/12/2026): regra, envio do professor, fila e decisões do Supervisor, lote do ADM e telas.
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
const decidir=(c,decisao,versao=1,motivo='')=>call('/api/supervisor/itens/'+c+'/decisao',{method:'POST',token:tMarcio,body:{decisao,motivo,versao}});

// ===== regra (semelhanca.js) =====
const M = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/semelhanca.js').href);
const TB = '<p>A mitocôndria é a organela responsável pela respiração celular. Em células musculares, que gastam muita energia, essas organelas aparecem em grande número.</p>';
const CMD = '<p>A principal molécula produzida nesse processo é o</p>';
const ALTS = { 'alt-a': 'NADPH.', 'alt-b': 'ATP.', 'alt-c': 'glicogênio.', 'alt-d': 'amido.', 'alt-e': 'oxigênio.' };
const Q = (extra = {}) => ({ etapa: 'em', origem: 'autoral', dificuldade: 'Média', assunto: 'Barroco', bloom: 'Aplicar', 'texto-base': TB, comando: CMD, ...ALTS, gabarito: 'B', ...extra });
const ver = (a, b) => { const c = M.procurar(a, [{ id: 1, codigo: 'L1', situacao: 'analise', busca: M.indiceDe(b) }]); return c[0] ? c[0].tipo : null; };
ok('Regra: a mesma questão é repetida', ver(Q(), Q()) === 'repetida');
ok('Regra: referência colada no fim do texto não esconde a repetida', ver(Q({ 'texto-base': TB + '<p>ALBERTS, B. Biologia Molecular da Célula. Porto Alegre: Artmed, 2017.</p>' }), Q()) === 'repetida');
ok('Regra: palavras trocadas no texto ("muita" → "grande quantidade de") continuam repetida', ver(Q({ 'texto-base': TB.replace('muita', 'grande quantidade de') }), Q()) === 'repetida');
ok('Regra: "1,0 hora" e "1 hora" são a mesma alternativa', M.alternativasParecidas('1 0 hora', '1 hora') && M.alternativasParecidas('3horas', '3 horas') && !M.alternativasParecidas('2 horas', '20 minutos'));
ok('Regra: alternativas em outra ordem continuam repetida', ver(Q({ 'alt-a': 'amido.', 'alt-d': 'NADPH.' }), Q()) === 'repetida');
ok('Regra: mesmo texto com outra pergunta e outras alternativas NÃO é repetida',
  ver(Q({ comando: '<p>Que tipo de célula tem mais mitocôndrias?</p>', 'alt-a': 'hemácia madura', 'alt-b': 'fibra muscular cardíaca', 'alt-c': 'célula da epiderme', 'alt-d': 'neurônio sensorial', 'alt-e': 'adipócito' }), Q()) === null);
ok('Regra: só as alternativas iguais (texto e pergunta outros, alternativas longas) é "parecida"',
  ver(Q({ 'texto-base': '<p>Observe o gráfico do consumo de oxigênio de um atleta durante a corrida.</p>', comando: '<p>Qual substância a célula fabrica para guardar a energia liberada?</p>', 'alt-a': 'NADPH produzido na fotossíntese', 'alt-b': 'ATP produzido na respiração', 'alt-c': 'glicogênio armazenado no fígado', 'alt-d': 'amido armazenado nas raízes', 'alt-e': 'oxigênio liberado pelas folhas' }),
    Q({ 'alt-a': 'NADPH produzido na fotossíntese', 'alt-b': 'ATP produzido na respiração', 'alt-c': 'glicogênio armazenado no fígado', 'alt-d': 'amido armazenado nas raízes', 'alt-e': 'oxigênio liberado pelas folhas' })) === 'parecida');
ok('Regra: alternativas genéricas iguais ("I e II", números) não bastam', ver(Q({ 'texto-base': '<p>Outro texto qualquer sobre ecologia de populações.</p>', comando: '<p>Estão corretas:</p>', 'alt-a': 'I', 'alt-b': 'II', 'alt-c': 'I e II', 'alt-d': 'II e III', 'alt-e': 'I, II e III' }),
  Q({ comando: '<p>Estão corretas as afirmativas</p>', 'alt-a': 'I', 'alt-b': 'II', 'alt-c': 'I e II', 'alt-d': 'II e III', 'alt-e': 'I, II e III' })) === null);
ok('Regra: alternativas só de fórmula: decide pelo enunciado e pelo comando',
  ver(Q({ 'alt-a': '<span class="atlas-equation" data-latex="x^2">x</span>', 'alt-b': '<span class="atlas-equation" data-latex="x^3">x</span>', 'alt-c': '', 'alt-d': '', 'alt-e': '' }),
    Q({ 'alt-a': '<span class="atlas-equation" data-latex="y">y</span>', 'alt-b': '', 'alt-c': '', 'alt-d': '', 'alt-e': '' })) === 'repetida');
// Questão que "fica para inserir à mão": o texto veio em bloco, com as alternativas dentro dele (01/12/2026)
const BLOCO = (alts, cmd = 'A principal molécula produzida nesse processo é o') => ({ etapa: 'em',
  'texto-base': TB + '<p>' + cmd + '</p>' + alts.map((a, k) => '<p>' + 'abcde'[k] + ') ' + a + '</p>').join(''),
  comando: '<p>Disponível em: https://exemplo.test. Acesso em: 1 jan. 2026.</p>' });
const CINCO = ['NADPH.', 'ATP.', 'glicogênio.', 'amido.', 'oxigênio.'];
ok('Regra: questão em bloco é reconhecida pelas alternativas da outra dentro do texto', ver(BLOCO(CINCO), Q()) === 'repetida');
ok('Regra: …e também quando a que está no banco é a do bloco', ver(Q(), BLOCO(CINCO)) === 'repetida');
ok('Regra: bloco com o mesmo texto mas outras alternativas não é repetida',
  ver(BLOCO(['hemácia madura.', 'fibra muscular cardíaca.', 'célula da epiderme.', 'neurônio sensorial.', 'adipócito.'], 'Que célula tem mais mitocôndrias?'), Q()) === null);
ok('Regra: no bloco, alternativas curtas demais não bastam ("um", "dois", "três")',
  ver(BLOCO(['um', 'dois', 'três', 'quatro', 'cinco']), Q({ 'alt-a': 'um', 'alt-b': 'dois', 'alt-c': 'três', 'alt-d': 'quatro', 'alt-e': 'cinco' })) === null);
ok('Regra: bloco de outra questão, com alternativas iguais, não é repetida',
  ver(BLOCO(CINCO, 'Em qual organela acontece a fotossíntese nas plantas verdes?'), Q({ 'texto-base': '<p>O cloroplasto guarda a clorofila, pigmento que capta a luz do sol nas folhas das plantas.</p>' })) === null);
ok('Regra: fórmula com os spans do KaTeX dentro não deixa sobra de texto', M.palavras('<p>Valor <span class="atlas-equation" data-latex="x"><span class="katex"><span>x</span><span>2</span></span></span> final</p>').join(' ') === 'valor final');

// ===== servidor =====
const tTelma = await tok('telma.paes@grupoideal.com.br');
let r = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: Q() } });
const orig = r.data?.item?.codigo;
ok('Professor envia a original', r.status === 200 && /^L\d{7}$/.test(orig), JSON.stringify(r.data));
// professora corrige a original (referência sai do texto): continua sendo encontrada
r = await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q({ 'texto-base': TB.replace('muita', 'grande quantidade de') + '<p>Fonte: livro didático.</p>' }) } });
ok('Envio da quase igual é parado com 409 e o tipo "repetida"', r.status === 409 && r.data.repetidas?.[0]?.codigo === orig && r.data.repetidas[0].tipo === 'repetida' && r.data.repetidas[0].alternativas === 5, JSON.stringify(r.data).slice(0, 200));
// Segurança (17/12/2026): o texto da outra questão só vai para quem já poderia abri-la; a colega recebe código e percentuais.
ok('O 409 não traz o texto da questão de uma colega', r.data.repetidas[0].dados === undefined && !JSON.stringify(r.data).includes('molécula'));
{ const rr = await call('/api/itens', { method: 'POST', token: tEdi, body: { dados: Q({ 'texto-base': TB.replace('muita', 'grande quantidade de') + '<p>Fonte: livro didático.</p>' }) } });
  ok('O 409 traz o texto para o próprio autor comparar (sem classificação)', rr.status === 409 && rr.data.repetidas[0].dados && rr.data.repetidas[0].dados.comando.includes('molécula') && rr.data.repetidas[0].dados.assunto === undefined, JSON.stringify(rr.data).slice(0, 160)); }
r = await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q({ 'texto-base': TB.replace('muita', 'grande quantidade de') }), confirmar_repetida: true } });
const nova = r.data?.item?.codigo;
ok('"Enviar assim mesmo": a questão entra', r.status === 200 && !!nova);
ok('Grava a suspeita nas duas pontas', (() => { const a = db.prepare('SELECT suspeita_id, suspeita FROM itens WHERE codigo=?').get(nova); const b = db.prepare('SELECT suspeita_id FROM itens WHERE codigo=?').get(orig); return a.suspeita_id && JSON.parse(a.suspeita).tipo === 'repetida' && b.suspeita_id; })());
r = await call('/api/supervisor/fila?situacao=analise', { token: tMarcio });
const fNova = r.data.itens.find(i => i.codigo === nova);
ok('Fila: selo com o tipo e a porcentagem, e o código da outra', fNova?.tem_repetida == 1 && JSON.parse(fNova.suspeita).enunciado >= 60 && fNova.suspeita_codigo === orig, JSON.stringify(fNova).slice(0, 200));
r = await call('/api/itens/' + nova, { token: tMarcio });
ok('Detalhe do Supervisor: repetida com notas e o texto da outra', r.data.item.repetidas[0].codigo === orig && r.data.item.repetidas[0].dados?.comando && r.data.item.repetidas[0].enunciado >= 60);
r = await call('/api/itens/' + nova, { token: tTelma });
ok('A professora (autora) não recebe o texto da outra no detalhe', r.status === 200 && !r.data.item.repetidas[0]?.dados, JSON.stringify(r.data.item.repetidas).slice(0, 160));
// descartar por repetição
r = await call('/api/supervisor/itens/' + nova + '/decisao', { method: 'POST', token: tMarcio, body: { decisao: 'descartar', repetida_de: nova, versao: 1 } });
ok('Descartar por repetição de si mesma: recusado', r.status === 400);
const mAntes = mails.length;
r = await call('/api/supervisor/itens/' + nova + '/decisao', { method: 'POST', token: tMarcio, body: { decisao: 'descartar', repetida_de: orig, motivo: 'Pode ser o mesmo assunto, com outra abordagem.', versao: 1 } });
ok('Descartar por repetição: aceito', r.status === 200 && r.data.item.situacao === 'descartado', JSON.stringify(r.data));
const mail = mails.slice(mAntes).find(m => JSON.stringify(m).includes(nova));
ok('A professora recebe e-mail pedindo outra questão, com a observação', !!mail && JSON.stringify(mail).includes('Envie outra questão') && JSON.stringify(mail).includes(orig) && JSON.stringify(mail).includes('outra abordagem'), JSON.stringify(mail || mails.slice(mAntes)).slice(0, 300));
r = await call('/api/itens/meus', { token: tTelma });
const meu = r.data.itens.find(i => i.codigo === nova);
ok('"Minhas questões": descartada com repetida_de e o motivo', meu?.situacao === 'descartado' && meu.repetida_de === orig && meu.ultimo_motivo.includes('Envie outra questão'), JSON.stringify(meu).slice(0, 200));
r = await call('/api/supervisor/fila?situacao=analise', { token: tMarcio });
ok('Na fila, a original não fica mais marcada (a outra foi descartada)', !r.data.itens.find(i => i.codigo === orig)?.tem_repetida);
// "não é repetida"
r = await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q({ comando: '<p>A principal molécula produzida nesse processo, segundo o texto, é o</p>' }), confirmar_repetida: true } });
const n2 = r.data.item.codigo;
r = await call('/api/supervisor/itens/' + n2 + '/nao-repetida', { method: 'POST', token: tSupQ, body: { outra: orig } });
ok('"Não é repetida": Supervisor de outra disciplina não pode', r.status === 404 || r.status === 403, r.status);
r = await call('/api/supervisor/itens/' + n2 + '/nao-repetida', { method: 'POST', token: tMarcio, body: { outra: orig } });
ok('"Não é repetida": gravado', r.status === 200 && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === 1);
r = await call('/api/supervisor/fila?situacao=analise', { token: tMarcio });
ok('Depois de "não é repetida", a dupla sai da fila', !r.data.itens.find(i => i.codigo === n2)?.tem_repetida && !r.data.itens.find(i => i.codigo === orig)?.tem_repetida, JSON.stringify(r.data.itens.map(i => [i.codigo, i.tem_repetida])));
r = await call('/api/itens/' + n2, { token: tMarcio });
ok('…e o detalhe não aponta mais a original', !r.data.item.repetidas.some(x => x.codigo === orig));
// "Não é repetida" pelo ADM (20/12/2026)
r = await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q({ comando: '<p>A principal molécula produzida nesse processo, segundo o texto, é o</p>', 'alt-a': 'Gabarito do ADM' }), confirmar_repetida: true } });
const n4 = r.data.item.codigo; const nrAntes = db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n;
r = await call('/api/adm/itens/' + n4 + '/repetidas', { token: tAdm });
ok('ADM: antes da decisão a repetida é apontada', r.status === 200 && r.data.repetidas.length >= 1, JSON.stringify(r.data));
r = await call('/api/adm/itens/' + n4 + '/nao-repetida', { method: 'POST', body: { outra: orig } });
ok('ADM: "não é repetida" sem login é recusado', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/itens/' + n4 + '/nao-repetida', { method: 'POST', token: tAdm, body: { outra: n4 } });
ok('ADM: a questão não pode ser "não repetida" dela mesma', r.status === 400, r.status);
r = await call('/api/adm/itens/' + n4 + '/nao-repetida', { method: 'POST', token: tAdm, body: { outra: 'Z0000000' } });
ok('ADM: outra questão que não existe é recusada', r.status === 404 || r.status === 400, r.status);
r = await call('/api/adm/itens/' + n4 + '/nao-repetida', { method: 'POST', token: tAdm, body: { outra: orig } });
ok('ADM: "não é repetida" grava a dupla e registra o evento', r.status === 200 && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === nrAntes + 1 && db.prepare("SELECT COUNT(*) n FROM eventos WHERE acao = 'repetida_ignorada' AND detalhe LIKE ?").get('%' + n4 + '%').n === 1, JSON.stringify(r.data));
r = await call('/api/adm/itens/' + n4 + '/repetidas', { token: tAdm });
ok('ADM: depois da decisão a dupla não é mais apontada', r.status === 200 && !r.data.repetidas.some(x => x.codigo === orig), JSON.stringify(r.data));
r = await call('/api/adm/itens/' + n4 + '/nao-repetida', { method: 'POST', token: tAdm, body: { outra: orig } });
ok('ADM: repetir a decisão não duplica o registro', r.status === 200 && db.prepare('SELECT COUNT(*) n FROM repetidas_ignoradas').get().n === nrAntes + 1);
// edição que muda o texto: recalcula
const n3 = (await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q({ 'texto-base': '<p>Texto inteiramente novo sobre fotossíntese nas plantas C4 do cerrado brasileiro.</p>', comando: '<p>Qual é a vantagem dessas plantas?</p>', 'alt-a': 'Menor fotorrespiração', 'alt-b': 'Maior transpiração', 'alt-c': 'Folhas maiores', 'alt-d': 'Raízes rasas', 'alt-e': 'Flores grandes' }) } })).data.item.codigo;
ok('Questão nova de verdade entra sem aviso', /^L\d{7}$/.test(n3) && !db.prepare('SELECT suspeita_id FROM itens WHERE codigo=?').get(n3).suspeita_id);
db.prepare("UPDATE item_versoes SET dados=? WHERE item_id=(SELECT id FROM itens WHERE codigo=?)").run(JSON.stringify(Q({ tags: ['a', 'b'] })), n3);
db.prepare("UPDATE itens SET assinatura=NULL WHERE codigo=?").run(n3);
r = await call('/api/supervisor/fila?situacao=analise', { token: tMarcio });
ok('Texto mudou (assinatura zerada): a fila recalcula e passa a apontar', r.data.itens.find(i => i.codigo === n3)?.tem_repetida == 1, JSON.stringify(r.data.itens.find(i => i.codigo === n3)).slice(0, 200));
// banco antigo, sem índice (como depois da migração)
db.exec('UPDATE itens SET busca=NULL, suspeita_id=NULL, suspeita=NULL');
r = await call('/api/supervisor/fila?situacao=analise', { token: tMarcio });
ok('Questões sem índice (antes da migração) são indexadas e comparadas na primeira fila', db.prepare('SELECT COUNT(*) n FROM itens WHERE busca IS NULL').get().n === 0 && r.data.itens.find(i => i.codigo === n3)?.tem_repetida == 1);
// 16/12/2026: mais de 50 questões alteradas de uma vez na mesma disciplina (correção do banco): o envio do lote dava "Erro interno"
{
  const autor = db.prepare("SELECT id FROM usuarios WHERE email='telma.paes@grupoideal.com.br'").get().id, ids = [];
  for (const [d, letra] of [['História', 'H'], ['Geografia', 'G']]) for (let k = 0; k < 60; k++) {
    const id = Number(db.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao, versao_atual) VALUES (?, ?, ?, 'analise', 1)").run('X' + (letra === 'H' ? 81 : 82) + String(10000 + k), d, autor).lastInsertRowid);
    db.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, 1, ?, ?)').run(id, JSON.stringify(Q({ 'texto-base': '<p>' + letra + k + '</p>', comando: '<p>' + letra + 'c' + k + '</p>' })), autor); ids.push(id);
  }
  r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Literatura', dados: Q({ 'texto-base': '<p>Texto que só este teste manda, sobre a maré do rio Guamá em março.</p>', comando: '<p>O que faz a maré subir?</p>', 'alt-a': 'Lua', 'alt-b': 'Vento', 'alt-c': 'Chuva', 'alt-d': 'Barco', 'alt-e': 'Peixe' }) } });
  ok('Lote: entra de primeira mesmo com 120 questões sem índice', r.status === 200 && r.data.ok, r.status + ' ' + JSON.stringify(r.data).slice(0, 120));
  ok('…e todas ganharam índice', db.prepare('SELECT COUNT(*) n FROM itens WHERE busca IS NULL').get().n === 0);
  if (r.data.item) { const x = db.prepare('SELECT id FROM itens WHERE codigo=?').get(r.data.item.codigo).id; ids.push(x); db.prepare('DELETE FROM eventos WHERE item_id=?').run(x); }
  const lista = ids.join(',');
  db.exec('UPDATE itens SET suspeita_id=NULL, suspeita=NULL WHERE suspeita_id IN (' + lista + ')');
  db.exec('DELETE FROM item_versoes WHERE item_id IN (' + lista + '); DELETE FROM itens WHERE id IN (' + lista + ')');
}
// lote do ADM
r = await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: [
  { n: 1, disciplina: 'Literatura', dados: Q({ 'texto-base': TB + '<p>(UFPA 2019, adaptado)</p>' }) },
  { n: 2, disciplina: 'Literatura', dados: Q({ 'texto-base': '<p>Observe o gráfico do consumo de oxigênio de um atleta durante a corrida.</p>', comando: '<p>Qual substância a célula fabrica para guardar a energia?</p>' }) },
  { n: 3, disciplina: 'Literatura', dados: Q({ 'texto-base': '<p>Um texto que ninguém mandou ainda, sobre o ciclo do nitrogênio.</p>', comando: '<p>Pergunta inédita</p>', 'alt-a': 'Rhizobium', 'alt-b': 'Nitrossomonas', 'alt-c': 'Nitrobacter', 'alt-d': 'Pseudomonas', 'alt-e': 'Azotobacter' }) }] } });
ok('Lote: a corrigida (com a fonte colada) é reconhecida como já no banco', r.data.repetidas['1']?.[0]?.tipo === 'repetida', JSON.stringify(r.data.repetidas['1']).slice(0, 160));
ok('Lote: a nova não aparece', !r.data.repetidas['3']);
// envio do ADM (lote) não trava parecida, trava repetida
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Literatura', dados: Q() } });
ok('Envio do ADM: repetida volta 409', r.status === 409 && r.data.repetidas[0].tipo === 'repetida');
// Trava de reenvio (14/12/2026): questão IGUAL não entra de novo nem com "enviar mesmo assim".
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Literatura', dados: Q(), confirmar_repetida: true } });
ok('Trava: ADM com "mesmo assim" e questão igual volta 409 com o código', r.status === 409 && r.data.repetidas?.[0]?.codigo === orig && /não pode subir de novo/.test(r.data.error || r.data.erro || JSON.stringify(r.data)), JSON.stringify(r.data).slice(0, 200));
r = await call('/api/itens', { method: 'POST', token: tTelma, body: { dados: Q(), confirmar_repetida: true } });
ok('Trava: professor com "mesmo assim" e questão igual também volta 409', r.status === 409 && r.data.repetidas?.[0]?.codigo === orig, JSON.stringify(r.data).slice(0, 200));
r = await call('/api/adm/itens/grupo', { method: 'POST', token: tAdm, body: { disciplina: 'Literatura', texto: { 'texto-base': TB }, itens: [{ dados: { ...Q(), 'texto-base': '' } }, { dados: { ...Q({ comando: '<p>Outra pergunta, inédita, sobre o mesmo texto.</p>', 'alt-a': 'Rhizobium', 'alt-b': 'Nitrossomonas', 'alt-c': 'Nitrobacter', 'alt-d': 'Pseudomonas', 'alt-e': 'Azotobacter' }), 'texto-base': '' } }], confirmar_repetida: true } });
ok('Trava: grupo com uma questão igual volta 409', r.status === 409, r.status + ' ' + JSON.stringify(r.data).slice(0, 160));

// ===== telas =====
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8791);
const K=S+'katexpkg/package/dist/';
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1280,height:900}});
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route=>{const f=new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2=>{const p=new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/','');r2.fulfill({status:200,headers:{'content-type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'font/'+p.split('.').pop(),'access-control-allow-origin':'*'},body:fs.readFileSync(K+p)})});
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8791');const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message)); const dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});
const paste=(sel,text)=>page.evaluate(([sel,text])=>{const el=document.querySelector(sel);el.focus();const dt=new DataTransfer();dt.setData('text/plain',text);el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))},[sel,text]);
async function login(card,user){db.exec('DELETE FROM login_rate_limits');await page.goto('https://atlas.provasideal.com.br/atlas/');await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('atlas_user_auth')});await page.goto('https://atlas.provasideal.com.br/atlas/');await page.click(`[data-role="${card}"]`);await page.fill('#email',user);await page.click('#loginButton');await page.waitForSelector('#code-step:not([hidden])');await page.fill('#code',lastCode());await page.click('#verifyButton');}
const tags=()=>page.evaluate(()=>{try{if(typeof tagsCampo!=='undefined'&&tagsCampo.get().length<2)tagsCampo.set(['teste','ui'])}catch{}});
// 1) professora envia uma questão quase igual a uma do banco
// a original é da própria professora: só o autor vê as duas lado a lado (segurança, 17/12/2026)
const base2=(await call('/api/itens',{method:'POST',token:tTelma,body:{dados:Q({'texto-base':'<p>O soneto de Gregório de Matos trata da fugacidade da vida e do arrependimento do pecador diante de Deus.</p>',comando:'<p>A característica barroca mais evidente no poema é o</p>','alt-a':'cultismo exagerado','alt-b':'conflito entre fé e pecado','alt-c':'nacionalismo ufanista','alt-d':'bucolismo árcade','alt-e':'objetividade realista'})}})).data.item.codigo;
await login('Professor','telma.paes');await page.waitForURL(/professor\.html/);await page.waitForFunction(()=>!document.querySelector('#questao-form').hidden);
await page.selectOption('#assunto','Romantismo');{const subs=await page.$$eval('#subtema option',o=>o.map(x=>x.value).filter(Boolean));if(subs.length)await page.selectOption('#subtema',subs[0]);}
await page.selectOption('#origem','autoral');await page.selectOption('#bloom','Lembrar');
await paste('#texto-base','O soneto de Gregório de Matos trata da fugacidade da vida e do arrependimento do pecador perante Deus.');
await paste('#comando','A característica barroca mais evidente no poema é o');
for(const [l,t] of [['a','cultismo exagerado'],['b','conflito entre fé e pecado'],['c','nacionalismo ufanista'],['d','bucolismo árcade'],['e','objetividade realista']])await paste('#alt-'+l,t);
await page.selectOption('#gabarito','B');await tags();
const antes=db.prepare('SELECT COUNT(*) n FROM itens').get().n;
await page.click('#enviar');await tags();await page.click('#enviar');await page.waitForSelector('#repetida-box:not([hidden])');
const txtRep=await page.textContent('#repetida-texto');
ok('Tela Prof: alerta diz com qual questão, a % e as alternativas', txtRep.includes(base2)&&/enunciado \d+% igual/.test(txtRep)&&txtRep.includes('5 de 5 alternativas'), txtRep);
ok('Tela Prof: as duas questões lado a lado, com a diferença grifada', await page.$$eval('#repetida-comparar .atlas-rep-q',l=>l.length)===2 && (await page.$$eval('#repetida-comparar mark',l=>l.map(x=>x.textContent))).some(t=>/perante|diante/.test(t)));
ok('Tela Prof: botões com o texto combinado', (await page.textContent('#repetida-cancelar')).includes('vou escrever outra')&&(await page.textContent('#repetida-enviar')).includes('o Supervisor decide'));
await page.locator('#repetida-box').screenshot({path:S+'repetida-professor.png',timeout:5000}).catch(()=>{});
await page.click('#repetida-cancelar');
ok('Tela Prof: "Não enviar" não envia nada', db.prepare('SELECT COUNT(*) n FROM itens').get().n===antes);
await tags();await page.click('#enviar');await tags();await page.click('#enviar');await page.waitForSelector('#repetida-box:not([hidden])');await page.click('#repetida-enviar');
await page.waitForFunction(()=>/Código: L\d{7}/.test(document.querySelector('#status').textContent),null,{timeout:8000}).catch(()=>{});
const enviada=((await page.textContent('#status')).match(/L\d{7}/)||[])[0];
ok('Tela Prof: "Enviar assim mesmo" envia', !!enviada&&db.prepare('SELECT COUNT(*) n FROM itens').get().n===antes+1, await page.textContent('#status'));
// 2) Supervisor: selo, comparação e "Descartar por repetição"
await login('Supervisor','marcio.alex');await page.waitForURL(/supervisor\.html/);await page.waitForFunction(()=>document.querySelectorAll('#list tbody tr').length>0);
const linha=page.locator('#list tr',{hasText:enviada}).first();
ok('Tela Sup: fila com selo "Repetida? N%"', /Repetida\? \d+%/.test(await linha.textContent()), await linha.textContent());
await linha.locator('button').click();await page.waitForSelector('#rep-cmp');
ok('Tela Sup: título e comparação lado a lado', (await page.textContent('#rep-cmp .rep-tit')).includes('parece repetida de '+base2) && await page.$$eval('#rep-cmp .atlas-rep-q',l=>l.length)===2);
await page.click('#rep-descartar');await page.waitForSelector('#rep-form:not([hidden])');
ok('Tela Sup: o diálogo mostra a mensagem que a professora vai receber', (await page.textContent('#rep-form')).includes('Envie outra questão no lugar desta'));
await page.fill('#rep-obs','Pode ser sobre o mesmo poema, com outra pergunta.');
await page.locator('#rep-cmp').screenshot({path:S+'repetida-supervisor.png',timeout:5000}).catch(()=>{});
const mA=mails.length;
await page.click('#rep-confirmar');await page.waitForSelector('#details',{state:'hidden'});
ok('Tela Sup: descartada por repetição e professora avisada', db.prepare('SELECT situacao s, repetida_de_id r FROM itens WHERE codigo=?').get(enviada).s==='descartado' && mails.slice(mA).some(m=>JSON.stringify(m).includes('outra pergunta')));
// 3) professora vê o pedido em Minhas questões
await login('Professor','telma.paes');await page.waitForURL(/professor\.html/);await page.waitForFunction(()=>document.querySelector('#meus-lista table'));
const lm=page.locator('#meus-lista tr',{hasText:enviada}).first();
ok('Tela Prof: "Descartada por repetição" no topo, com o botão "Enviar outra questão"', (await lm.textContent()).includes('Descartada por repetição') && await lm.locator('.enviar-outra').count()===1 && (await page.locator('#meus-lista tbody tr').first().textContent()).includes(enviada));
await lm.screenshot({path:S+'repetida-minhas.png',timeout:5000}).catch(()=>{});
ok('Sem erros de JavaScript nem caixas do navegador', errors.length===0 && dialogs.length===0, errors.join(' | '));
await browser.close(); server.close();
for (const x of results) console.log(x.join(' | '));
const bad=results.filter(x=>x[0]!=='OK  ').length; console.log(bad?`\n${bad} FALHA(S)`:`\nTODOS OS TESTES PASSARAM (${results.length})`); process.exit(0);
