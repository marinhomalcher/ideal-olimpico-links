// Enviar lote de provas antigas: caminho do servidor (uma chamada por questão, com avisos e imagem) e páginas.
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


// ---- Enviar lote de provas antigas (28/11/2026) ----
// Mesmo caminho da tela admin-enviar-lote.html: uma chamada por questão, com avisos e imagem embutida (data URI).
const ORIGIN = 'https://atlas.provasideal.com.br';
async function call(path, { method = 'GET', body, token, origin = ORIGIN } = {}) {
  const headers = { Origin: origin };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request('https://atlas-api.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: res.status, data: await res.json().catch(() => null) };
}
const tAdm = (await call('/api/adm/login', { method: 'POST', body: { credential: await jwt({}) } })).data.token;
ok('ADM entra', !!tAdm);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const Q = (cmd, extra = {}) => ({ etapa: 'em', comando: '<p>' + cmd + '</p>', 'alt-a': '<p>um</p>', 'alt-b': '<p>dois</p>', 'alt-c': '<p>três</p>', 'alt-d': '<p>quatro</p>', 'alt-e': '<p>cinco</p>', gabarito: 'B', ...extra });
const lote = {
  formato: 'atlas-lote-1', prova: 'PROVA_FICTICIA', manuais: [{ n: 4, disciplina: 'Matemática', motivo: 'equação do MathType' }],
  questoes: [
    { n: 1, disciplina: 'Literatura', situacao: 'direto', titulo: 'Só texto', dados: Q('Questão fictícia só de texto', { 'texto-base': '<p>Texto-base fictício</p>', referencia: 'Disponível em: http://exemplo.test. Acesso em: 1 jan. 2026.' }), avisos: [] },
    { n: 2, disciplina: 'Geografia', situacao: 'aviso', titulo: 'Com imagem', dados: Q('Questão fictícia com imagem', { 'texto-base': '<p><img src="data:image/png;base64,' + PNG + '"></p>' }), avisos: [{ onde: 'Imagem', problema: 'Espaço duplo no enunciado (pode faltar uma palavra)', sugestao: 'Conferir', trecho: '' }] },
    { n: 3, disciplina: 'Física', situacao: 'aviso', titulo: 'Com aviso de texto', dados: Q('Questão fictícia com erro de digitação'), avisos: [{ onde: 'Comando', problema: 'Erro', sugestao: 'Corrigir', trecho: 'fictícia' }] },
    { n: 4, disciplina: 'Matemática', situacao: 'manual', titulo: 'Manual', motivo: 'equação do MathType' }
  ]
};
const enviadas = [];
for (const q of lote.questoes.filter(x => x.situacao !== 'manual')) {
  const r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: q.disciplina, dados: q.dados, avisos: q.avisos } });
  ok('Lote: questão ' + q.n + ' (' + q.disciplina + ') enviada em análise', r.status === 200 && r.data.item.situacao === 'analise' && /^X\d{7}$/.test(r.data.item.codigo), JSON.stringify(r.data));
  enviadas.push(r.data.item.codigo);
}
const [x1, x2, x3] = enviadas;
const linha = c => db.prepare('SELECT i.disciplina, i.situacao, v.dados FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual WHERE i.codigo = ?').get(c);
ok('Lote: origem vira Acervo Ideal e a disciplina é a da questão', JSON.parse(linha(x1).dados).origem === 'acervo' && linha(x1).disciplina === 'Literatura' && linha(x3).disciplina === 'Física');
ok('Lote: texto-base e referência chegam', JSON.parse(linha(x1).dados)['texto-base'].includes('Texto-base fictício') && JSON.parse(linha(x1).dados).referencia.includes('Acesso em'));
// ADM corrige a referência de uma questão do acervo ainda sem classificação (30/11/2026): grava; para APROVAR continua exigindo.
{const d1 = JSON.parse(linha(x1).dados); const it1 = (await call('/api/adm/itens/' + x1, { token: tAdm })).data.item;
const rp = await call('/api/adm/itens/' + x1, { method: 'PUT', token: tAdm, body: { dados: { ...d1, referencia: 'Disponível em: https://exemplo.test. Acesso em: 2 set. 2025.' }, versao: it1.versao_atual } });
ok('ADM salva a correção de uma questão do acervo sem classificação', rp.status === 200 && rp.data.item.versao === it1.versao_atual + 1, JSON.stringify(rp.data));
ok('A referência nova ficou na versão nova e a situação não mudou', /^Disponível em: https:\/\/exemplo\.test\.\s*Acesso em: 2 set\. 2025\.$/.test(JSON.parse(linha(x1).dados).referencia) && linha(x1).situacao === 'analise', JSON.parse(linha(x1).dados).referencia);
const rq2 = await call('/api/adm/itens/' + x1, { method: 'PUT', token: tAdm, body: { dados: JSON.parse(linha(x1).dados), versao: it1.versao_atual + 1, aprovar: true } });
ok('Aprovar sem classificação continua recusado', rq2.status === 400 && /cognitivo|assunto/i.test((rq2.data && rq2.data.error) || ''), JSON.stringify(rq2.data));
ok('A recusa não criou versão nova', (await call('/api/adm/itens/' + x1, { token: tAdm })).data.item.versao_atual === it1.versao_atual + 1);}
// a tela sobe a imagem antes (POST /api/adm/imagens) e manda o link assinado, como o editor do professor
async function raw(path,{token,type='image/png',bytes}={}){const headers={Origin:ORIGIN,'Content-Type':type};if(token)headers.Authorization='Bearer '+token;
  const res=await worker.fetch(new Request('https://atlas-api.test'+path,{method:'POST',headers,body:bytes}),env);return {status:res.status,data:await res.json().catch(()=>null)}}
const bytesPng=Uint8Array.from(Buffer.from(PNG,'base64'));
let ri=await raw('/api/adm/imagens',{token:tAdm,bytes:bytesPng});
ok('Lote: a tela sobe a imagem pelo ADM e recebe link assinado', ri.status===200&&/\/img\/[0-9a-f]{32}\?e=\d+&s=[0-9a-f]{64}/.test(ri.data.url), JSON.stringify(ri.data).slice(0,120));
let rq=await call('/api/adm/itens/enviar',{method:'POST',token:tAdm,body:{disciplina:'Biologia',dados:Q('Questão fictícia com imagem já enviada',{'texto-base':'<p><img src="'+ri.data.url+'"></p>'}),avisos:[],confirmar_repetida:true}});  // alternativas fictícias iguais às de outra disciplina (repetidas em todas, 12/12/2026)
ok('Lote: questão com imagem subida é aceita', rq.status===200, JSON.stringify(rq.data).slice(0,120));
ok('Lote: no banco a imagem fica como arquivo do ATLAS, não como data URI', /atlas:img\/[0-9a-f]{32}/.test(JSON.parse(linha(rq.data.item.codigo).dados)['texto-base']));
// 12/12/2026: a mesma questão reenviada com OUTRA disciplina também é recusada como repetida.
{const dd=Q('Questão fictícia que muda de disciplina no reenvio',{});
const a=await call('/api/adm/itens/enviar',{method:'POST',token:tAdm,body:{disciplina:'História',dados:dd,avisos:[],confirmar_repetida:true}});
const b=await call('/api/adm/itens/enviar',{method:'POST',token:tAdm,body:{disciplina:'Geografia',dados:dd,avisos:[]}});
ok('Repetida em outra disciplina é recusada', a.status===200&&b.status===409, JSON.stringify(b.data).slice(0,160));}
ok('Lote: a imagem foi guardada no R2', [...r2store.keys()].some(k=>k.startsWith('img/')));
rq=await call('/api/adm/itens/enviar',{method:'POST',token:tAdm,body:{disciplina:'Biologia',dados:Q('Questão com imagem de fora',{'texto-base':'<p><img src="https://exemplo.test/a.png"></p>'}),avisos:[]}});
ok('Lote: imagem de endereço estranho é recusada', rq.status===400, rq.status);
const av = c => JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao = 'item_enviado' AND item_id = (SELECT id FROM itens WHERE codigo = ?)").get(c).detalhe).avisos;
ok('Lote: os avisos ficam guardados no envio', av(x2).length === 1 && av(x3)[0].trecho === 'fictícia' && av(x1) === undefined, JSON.stringify([av(x2), av(x3), av(x1)]));
// segunda vez: o servidor recusa a repetida e a tela a mostra como "repetida"
const q1 = lote.questoes[0];
let r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: q1.disciplina, dados: q1.dados, avisos: q1.avisos } });
ok('Lote: reenviar a mesma questão é recusado como repetida (409)', r.status === 409 && Array.isArray(r.data.repetidas) && r.data.repetidas[0].codigo === x1, JSON.stringify(r.data).slice(0, 200));
// 15/12/2026: o lote do ADM já chega com o nível de Bloom; o resto da classificação continua com o professor
for (const [bloom, espera] of [['Analisar', 'Analisar'], ['Nível inventado', '']]) {
  const rb = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Física', dados: { ...Q('Questão fictícia com nível ' + bloom), bloom, assunto: 'Não vale', dificuldade: 'Fácil' }, avisos: [], confirmar_repetida: true } });
  const g = rb.status === 200 ? JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(rb.data.item.codigo).dados) : {};
  ok('Lote: nível de Bloom "' + bloom + '" entra como "' + espera + '"', rb.status === 200 && g.bloom === espera && g.assunto === 'Não vale' && !g.dificuldade, JSON.stringify([rb.status, rb.data, g.bloom]));
}
// 18/12/2026: o lote do ADM já chega com tema, subtema, competência e habilidade; o tema fica como sugestão
{
  const rc = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Física', dados: { ...Q('Questão fictícia já classificada no lote'), bloom: 'Aplicar', assunto: 'Mecânica', subtema: 'Cinemática', nivel4: 'Movimento Uniforme', competencia: 'C6', habilidade: 'H20' }, avisos: [] } });
  const it = rc.status === 200 ? db.prepare('SELECT i.id, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(rc.data.item.codigo) : null;
  const g = it ? JSON.parse(it.dados) : {};
  const ev = it ? db.prepare("SELECT detalhe FROM eventos WHERE acao = 'assunto_sugerido' AND item_id = ?").get(it.id) : null;
  ok('Lote: tema, subtema, competência e habilidade ficam na questão', g.assunto === 'Mecânica' && g.subtema === 'Cinemática' && g.nivel4 === 'Movimento Uniforme' && g.competencia === 'C6' && g.habilidade === 'H20', JSON.stringify([rc.status, g.assunto, g.subtema, g.nivel4, g.competencia, g.habilidade]));
  ok('Lote: o tema do lote fica como sugestão (continua indo ao professor)', !!ev && JSON.parse(ev.detalhe).versao === 1, JSON.stringify(ev));
}
// proteções
r = await call('/api/adm/itens/enviar', { method: 'POST', body: { disciplina: 'Física', dados: Q('Sem login') } });
ok('Lote: sem login do ADM é recusado', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'Espanhol', dados: Q('Disciplina fora da lista') } });
ok('Lote: disciplina fora da lista é recusada', r.status === 400, r.status);

// ---- grupo (testlet): questões que dividem o mesmo texto ----
const TEXTO_GRUPO = { 'texto-base': '<p>TEXTO PARA AS QUESTÕES 01 E 02</p><p>Texto fictício dividido por duas questões.</p>', referencia: 'AUTOR FICTÍCIO, A. Exemplo. Belém: Editora, 2026.' };
const itemGrupo = (cmd, gab, avisos = []) => ({ dados: Q(cmd, { gabarito: gab }), avisos });
r = await call('/api/adm/itens/grupo', { method: 'POST', token: tAdm, body: { disciplina: 'História', texto: TEXTO_GRUPO,
  itens: [itemGrupo('Primeira questão fictícia do grupo', 'B', [{ onde: 'Comando', problema: 'Conferir', sugestao: '', trecho: '' }]), itemGrupo('Segunda questão fictícia do grupo', 'D')] } });
ok('Grupo: o ADM envia duas questões que dividem o texto', r.status === 200 && /^GX\d{6}$/.test(r.data.grupo.codigo) && r.data.grupo.itens.length === 2, JSON.stringify(r.data));
const codsG = r.data.grupo.itens;
{
  const linhas = db.prepare("SELECT i.codigo, i.ordem_grupo, i.situacao, i.disciplina, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.grupo_id=(SELECT id FROM grupos WHERE codigo=?) ORDER BY i.ordem_grupo").all(r.data.grupo.codigo);
  ok('Grupo: as duas questões ficam ligadas ao grupo, em análise', linhas.length === 2 && linhas.every(l => l.situacao === 'analise' && l.disciplina === 'História') && linhas[0].ordem_grupo === 1 && linhas[1].ordem_grupo === 2, JSON.stringify(linhas.map(l => [l.codigo, l.ordem_grupo])));
  ok('Grupo: o texto não se repete dentro de cada questão', linhas.every(l => !JSON.parse(l.dados)['texto-base'] && !JSON.parse(l.dados).referencia));
  const gv = db.prepare('SELECT dados FROM grupo_versoes WHERE grupo_id=(SELECT id FROM grupos WHERE codigo=?)').get(r.data.grupo.codigo);
  ok('Grupo: o texto fica guardado uma vez só, no grupo', !!gv && JSON.parse(gv.dados)['texto-base'].includes('dividido por duas questões') && JSON.parse(gv.dados).referencia.includes('AUTOR FICTÍCIO'));
  ok('Grupo: a origem é Acervo Ideal e não exige classificação', linhas.every(l => { const d = JSON.parse(l.dados); return d.origem === 'acervo' && !d.assunto && !d.bloom && (d.tags || []).length === 0; }));
  const ev = JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao='item_enviado' AND item_id=(SELECT id FROM itens WHERE codigo=?)").get(codsG[0]).detalhe);
  ok('Grupo: o aviso de cada questão vai junto', ev.grupo === r.data.grupo.codigo && (ev.avisos || []).length === 1, JSON.stringify(ev));
}
r = await call('/api/adm/itens/grupo', { method: 'POST', token: tAdm, body: { disciplina: 'História', texto: TEXTO_GRUPO, itens: [itemGrupo('Sozinha no grupo', 'A')] } });
ok('Grupo: com uma questão só é recusado', r.status === 400, r.status);
r = await call('/api/adm/itens/grupo', { method: 'POST', token: tAdm, body: { disciplina: 'História', texto: { 'texto-base': '' }, itens: [itemGrupo('Uma', 'A'), itemGrupo('Outra', 'B')] } });
ok('Grupo: sem texto compartilhado é recusado', r.status === 400, r.status);
r = await call('/api/adm/itens/grupo', { method: 'POST', body: { disciplina: 'História', texto: TEXTO_GRUPO, itens: [itemGrupo('Uma', 'A'), itemGrupo('Outra', 'B')] } });
ok('Grupo: sem login do ADM é recusado', r.status === 401 || r.status === 403, r.status);

// ---- conferir, antes da conferência, o que já está no banco ----
r = await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: [
  { n: 1, disciplina: 'Literatura', dados: lote.questoes[0].dados },
  { n: 9, disciplina: 'Literatura', dados: Q('Questão fictícia que ninguém mandou ainda') },
  { n: 10, disciplina: 'História', dados: { ...Q('Primeira questão fictícia do grupo', { gabarito: 'B' }), 'texto-base': TEXTO_GRUPO['texto-base'] } } ] } });
ok('Repetidas: diz quais do lote já estão no banco', r.status === 200 && r.data.repetidas['1'] && r.data.repetidas['1'][0].situacao === 'analise', JSON.stringify(r.data).slice(0, 160));
ok('Repetidas: a que ninguém mandou não aparece', !r.data.repetidas['9']);
ok('Repetidas: acha também a que foi enviada dentro de um grupo', !!r.data.repetidas['10'], JSON.stringify(r.data.repetidas['10'] || null));
ok('Repetidas: a imagem não entra na comparação', (await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: [
  { n: 1, disciplina: 'Literatura', dados: { ...lote.questoes[0].dados, 'texto-base': lote.questoes[0].dados['texto-base'] + '<p><img src=""></p>' } } ] } })).data.repetidas['1'] !== undefined);
// a questão que "fica para você inserir à mão" vai sem alternativas separadas: a tela manda o texto
// em bloco (campo "comparar" do arquivo) e o ATLAS acha as alternativas da outra dentro dele (01/12/2026)
const TEXTO_BLOCO = '<p>Texto fictício sobre o Antigo Regime e as revoluções do século XVIII na Europa.</p>';
const LONGAS = { 'alt-a': '<p>monarquia absolutista francesa</p>', 'alt-b': '<p>república parlamentar inglesa</p>', 'alt-c': '<p>império colonial português</p>', 'alt-d': '<p>federação suíça moderna</p>', 'alt-e': '<p>confederação alemã</p>' };
r = await call('/api/adm/itens/enviar', { method: 'POST', token: tAdm, body: { disciplina: 'História', avisos: [], dados: Q('O regime que o texto descreve é a', { 'texto-base': TEXTO_BLOCO, ...LONGAS }) } });
const xBloco = r.data.item.codigo;
const emBloco = (alts) => ({ 'texto-base': TEXTO_BLOCO + '<p>O regime que o texto descreve é a</p>' + alts.map((a, k) => '<p>' + 'abcde'[k] + ') ' + a + '</p>').join(''),
  comando: '<p>Disponível em: http://exemplo.test. Acesso em: 1 jan. 2026.</p>' });
r = await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: [
  { n: 58, disciplina: 'História', dados: emBloco(['monarquia absolutista francesa', 'república parlamentar inglesa', 'império colonial português', 'federação suíça moderna', 'confederação alemã']) },
  { n: 59, disciplina: 'História', dados: emBloco(['cidade-estado grega', 'califado de Córdoba', 'xogunato japonês', 'reino de Gana', 'império asteca']) } ] } });
ok('Repetidas: a manual que veio em bloco também é achada no banco', r.data.repetidas['58'] && r.data.repetidas['58'][0].codigo === xBloco, JSON.stringify(r.data.repetidas).slice(0, 200));
ok('Repetidas: bloco com o mesmo texto mas outras alternativas não é dada como repetida', !r.data.repetidas['59'], JSON.stringify(r.data.repetidas['59'] || null));
r = await call('/api/adm/itens/repetidas', { method: 'POST', body: { itens: [] } });
ok('Repetidas: sem login do ADM é recusado', r.status === 401 || r.status === 403, r.status);
r = await call('/api/adm/itens/repetidas', { method: 'POST', token: tAdm, body: { itens: Array.from({ length: 301 }, (_, k) => ({ n: k, disciplina: 'Literatura', dados: Q('x' + k) })) } });
ok('Repetidas: lote grande demais é recusado', r.status === 400, r.status);

// ---- as páginas ----
const html = fs.readFileSync(REPO + 'atlas/admin-enviar-lote.html', 'utf8') + fs.readFileSync(REPO + 'atlas/atlas-lote.js', 'utf8');   // a tela é a página mais o arquivo que ela divide com o digitador
ok('Página: aceita o formato atlas-lote-1 e envia pelo mesmo caminho do ADM', html.includes("'atlas-lote-1'") && html.includes("/api/adm/itens/enviar"));
ok('Página: não usa alert/confirm e não escreve HTML com texto da prova', !/\b(alert|confirm)\(/.test(html) && !/innerHTML\s*=\s*[^;]*(q\.|r\.|LOTE)/.test(html));
ok('Página de envio simples tem o atalho para o lote', fs.readFileSync(REPO + 'atlas/admin-enviar.html', 'utf8').includes('admin-enviar-lote.html'));
{const sup = fs.readFileSync(REPO + 'atlas/supervisor.html', 'utf8');
ok('Supervisor: a linha da ressalva do ADM sai em destaque', /\/\^Ressalva\/i\.test/.test(sup) && sup.includes('tr.ress td'));}
const server = http.createServer(async (req, res) => { const chunks=[]; for await (const c of req) chunks.push(c); const request=new Request('https://atlas-api.test'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}); const response=await worker.fetch(request,env); res.writeHead(response.status,Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); }).listen(8796);
const K=S+'katexpkg/package/dist/';
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1280,height:900}});
await ctx.route('https://atlas.provasideal.com.br/atlas/**', route=>{const f=new URL(route.request().url()).pathname.replace('/atlas/','')||'index.html';const p=REPO+'atlas/'+f;if(!fs.existsSync(p))return route.fulfill({status:404,body:'nf'});route.fulfill({status:200,contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.css')?'text/css':'image/png',body:fs.readFileSync(p)})});
await ctx.route('https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/**', r2=>{const p=new URL(r2.request().url()).pathname.replace('/npm/katex@0.19.1/dist/','');r2.fulfill({status:200,headers:{'content-type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'font/'+p.split('.').pop(),'access-control-allow-origin':'*'},body:fs.readFileSync(K+p)})});
await ctx.route('https://accounts.google.com/**', r2=>r2.fulfill({status:200,contentType:'application/javascript',body:'window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}}'}));
await ctx.route('https://atlas-api.marinhomalcher.workers.dev/**', async route=>{const u=route.request().url().replace('https://atlas-api.marinhomalcher.workers.dev','http://localhost:8796');const resp=await route.fetch({url:u,headers:{...route.request().headers(),origin:ORIGIN}});route.fulfill({response:resp})});

// ================= tela =================
// O lote da tela é outro (outras questões), para não bater com as que já foram enviadas acima.
const loteTela = {
  formato: 'atlas-lote-1', prova: 'PROVA_DA_TELA', manuais: [{ n: 3, disciplina: 'Matemática', motivo: 'equação do MathType' }],
  questoes: [
    { n: 1, disciplina: 'Literatura', situacao: 'direto', titulo: 'Fictícia só de texto', dados: Q('Enunciado fictício da questão um', { 'texto-base': '<p>Texto-base fictício da tela</p>', referencia: 'Disponível em: http://exemplo.test. Acesso em: 1 jan. 2026.' }), avisos: [] },
    { n: 2, disciplina: 'Geografia', situacao: 'aviso', titulo: 'Fictícia com imagem', dados: Q('Enunciado fictício da questão dois', { 'texto-base': '<p><img src="data:image/png;base64,' + PNG + '"></p>', referencia: 'Disponível em: http://exemplo.test/figura. Acesso em: 1 jan. 2026.',
      textos_extras: [{ texto: '<p>Segundo texto fictício, com imagem.</p><p><img src="data:image/png;base64,' + PNG + '"></p>', referencia: 'OUTRO AUTOR, B. Exemplo. Belém: Editora, 2026.' }] }), avisos: [{ onde: 'Imagem', problema: 'Espaço duplo no enunciado (pode faltar uma palavra)', sugestao: 'Conferir se está legível', trecho: '' }] },
    { n: 3, disciplina: 'Matemática', situacao: 'manual', titulo: 'Fictícia manual', motivo: 'equação do MathType', previa: '<p>Enunciado fictício da questão três, com equação.</p>' },
    // manual (sem gabarito) que JÁ está no banco: tem de ser reconhecida, senão o ADM a insere à toa
    { n: 8, disciplina: 'História', situacao: 'manual', titulo: 'Manual que já está no banco', motivo: 'gabarito não encontrado (sem marca de pincel e sem a linha "Gabarito:")',
      previa: '<p>Primeira questão fictícia do grupo</p>',
      comparar: { ...Q('Primeira questão fictícia do grupo', { gabarito: '' }), 'texto-base': TEXTO_GRUPO['texto-base'], referencia: TEXTO_GRUPO.referencia } },
    { n: 4, disciplina: 'Filosofia', situacao: 'direto', titulo: 'Fictícia para tirar do lote', dados: Q('Enunciado fictício da questão quatro'), avisos: [] },
    { n: 5, disciplina: 'Biologia', situacao: 'direto', titulo: 'Fictícia que divide o texto', grupo: 'g05', dados: Q('Enunciado fictício da questão cinco', { 'texto-base': '<p>Texto fictício dividido pelas questões cinco e seis.</p>', referencia: 'FONTE FICTÍCIA, B. Exemplo, 2026.' }), avisos: [] },
    { n: 6, disciplina: 'Biologia', situacao: 'direto', titulo: 'A outra que divide o texto', grupo: 'g05', dados: Q('Enunciado fictício da questão seis', { 'texto-base': '<p>Texto fictício dividido pelas questões cinco e seis.</p>', referencia: 'FONTE FICTÍCIA, B. Exemplo, 2026.' }), avisos: [] },
    { n: 7, disciplina: 'História', situacao: 'direto', titulo: 'Já está no banco', dados: { ...Q('Primeira questão fictícia do grupo', { gabarito: 'B' }), 'texto-base': TEXTO_GRUPO['texto-base'] }, avisos: [] }
  ]
};
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
await page.goto('https://atlas.provasideal.com.br/atlas/admin-enviar-lote.html');
await page.evaluate(t => sessionStorage.setItem('atlas_adm_token', t), tAdm);
await page.reload();
await page.waitForSelector('#box-arquivo');
ok('Tela: abre direto no passo 1 (escolher o arquivo)', await page.isVisible('#arquivo') && await page.isHidden('#box-previa'));
await page.setInputFiles('#arquivo', { name: 'PROVA_DA_TELA.lote.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(loteTela), 'utf8') });
await page.waitForSelector('#box-previa:not([hidden])');
await page.waitForSelector('#box-repetidas:not([hidden])');
ok('Tela: avisa, antes da conferência, o que já está no banco', (await page.textContent('#c-repetida')) === '2' && (await page.textContent('#app-status')).includes('já estão no banco'), await page.textContent('#app-status'));
ok('Tela: a repetida nem aparece na tabela', !(await page.textContent('#tbody')).includes('Já está no banco') && !(await page.$$eval('#tbody tr', ls => ls.some(l => l.children[0].textContent.trim() === '07'))));
ok('Tela: o filtro "já no banco" mostra quais são', await page.evaluate(async () => { document.querySelector('#f-repetida').click(); await new Promise(r => setTimeout(r, 120));
  const ls = [...document.querySelectorAll('#tbody tr')]; const nums = ls.map(l => l.children[0].textContent.trim()).sort().join(','); const so7 = nums === '07,08';
  [...document.querySelectorAll('.lote .f')].find(b => b.dataset.f === 'todas').click(); await new Promise(r => setTimeout(r, 120)); return so7; }));
ok('Tela: o filtro "só as diretas" mostra só elas, e a conferência anda dentro dele',
  await page.evaluate(async () => {
    [...document.querySelectorAll('.lote .f')].find(b => b.dataset.f === 'direto').click();
    await new Promise(r => setTimeout(r, 120));
    const linhas = [...document.querySelectorAll('#tbody tr')];
    const tags = linhas.map(l => (l.querySelector('.tag') || {}).textContent || '');
    const soDiretas = linhas.length === 4 && tags.every(t => t === 'direto');
    const naFila = paraConferir().every(q => q.situacao === 'direto');
    [...document.querySelectorAll('.lote .f')].find(b => b.dataset.f === 'todas').click();
    await new Promise(r => setTimeout(r, 120));
    return soDiretas && naFila;
  }));
ok('Tela: a manual que já está no banco sai da conta das manuais e da lista para baixar',
  (await page.textContent('#c-manual')) === '1' &&
  await page.evaluate(()=>!document.querySelector('#tbody').textContent.includes('Manual que já está no banco')),
  await page.textContent('#c-manual'));
ok('Tela: prévia conta direto, com aviso e manual', (await page.textContent('#c-direto')) === '4' && (await page.textContent('#c-aviso')) === '1' && (await page.textContent('#c-manual')) === '1',
  [await page.textContent('#c-direto'), await page.textContent('#c-aviso'), await page.textContent('#c-manual')].join('/'));
ok('Tela: sem conferir, o botão de enviar fica travado', await page.isDisabled('#enviar') && (await page.textContent('#conf-n')) === '0', await page.textContent('#enviar'));
await page.click('#conferir');
await page.waitForSelector('#insp:not([hidden])');
ok('Tela: a inspeção mostra a questão com o texto, o comando e as 5 alternativas', (await page.textContent('#i-base')).includes('Texto-base fictício da tela') && (await page.textContent('#i-cmd')).includes('questão um') && (await page.$$('#i-alts li')).length === 5);
ok('Tela: a equação aparece desenhada na inspeção, não como código',
  await page.evaluate(()=>{const d=document.createElement('div');
    renderSeguro('<p>Entao <span class="atlas-equation" data-latex="S_{A}">S_{A}</span> vale</p>',d);
    const eq=d.querySelector('.atlas-equation');
    const desenho=eq&&eq.querySelector('.katex-html');
    return !!desenho && !desenho.textContent.includes('_')}),
  await page.evaluate(()=>{const d=document.createElement('div');
    renderSeguro('<p><span class="atlas-equation" data-latex="S_{A}">S_{A}</span></p>',d);return d.innerHTML.slice(0,120)}));
// 07/12/2026: tabela e versos aparecem na inspeção (antes a tela descartava a tabela e juntava as células numa linha)
const tab = await page.evaluate(() => { const d = document.createElement('div');
  renderSeguro('<table><thead><tr><th>Ano</th><th>Valor</th></tr></thead><tbody><tr><td colspan="2">Linha cheia</td></tr><tr><td onclick="x()">2025</td><td>10</td></tr></tbody></table><div class="versos"><p>Verso um</p><p>Verso dois</p></div><ul><li>item</li></ul><script>alert(1)</script>', d);
  return { tds: d.querySelectorAll('td').length, ths: d.querySelectorAll('th').length, colspan: d.querySelector('td').getAttribute('colspan'),
    onclick: !!d.querySelector('[onclick]'), versos: !!d.querySelector('div.versos'), li: d.querySelectorAll('li').length, script: !!d.querySelector('script') }; });
ok('Tela: tabela aparece na inspeção com cabeçalho, células e colspan', tab.tds === 3 && tab.ths === 2 && tab.colspan === '2', JSON.stringify(tab));
ok('Tela: bloco de versos e lista aparecem; script e onclick continuam fora', tab.versos && tab.li === 1 && !tab.script && !tab.onclick, JSON.stringify(tab));
ok('Tela: o gabarito aparece marcado em verde', (await page.textContent('#i-alts li.certa')).includes('B'), await page.textContent('#i-alts li.certa'));
await page.click('#i-editar');
await page.waitForSelector('#i-edit:not([hidden])');
ok('Tela: "Editar" abre os campos já preenchidos e trava os outros botões', (await page.textContent('#i-edit #comando')).includes('questão um') && await page.isDisabled('#i-aprovar'));
ok('Tela: numa questão de um texto só, não há bloco de outro texto', await page.evaluate(() => document.querySelector('#i-edit label[for="texto-base"]').textContent === 'Texto de apoio' && document.querySelectorAll('#i-edit .texto-extra').length === 0));
ok('Tela: o botão "+ Adicionar outro texto" está no Editar, como no Professor', await page.evaluate(() => { const b = document.querySelector('#i-edit .btn-mais'); return !!b && b.textContent.includes('Adicionar outro texto'); }));
await page.evaluate(() => { document.querySelector('#i-edit #comando').innerHTML = '<p>Enunciado corrigido no teste</p>'; });
await page.selectOption('#ed-gabarito', 'C');
await page.click('#i-salvar');
await page.waitForFunction(() => document.querySelector('#i-edit').hidden);
ok('Tela: salvar aplica a correção e marca a questão como editada', (await page.textContent('#i-cmd')).includes('corrigido no teste') && (await page.textContent('#i-sub')).includes('editada por você'), await page.textContent('#i-sub'));
ok('Tela: a correção não gera mais aviso (04/12/2026)', !(await page.textContent('#i-avisos')).includes('O ADM corrigiu esta questão'));
ok('Tela: o gabarito escolhido na edição passa a valer', (await page.textContent('#i-alts li.certa')).startsWith('C)'), await page.textContent('#i-alts li.certa'));
await page.click('#i-aprovar');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('02'));
ok('Tela: aprovar leva à próxima e conta 1 conferida', (await page.textContent('#conf-n')) === '1', await page.textContent('#conf-n'));
// setas do teclado (12/12/2026): ← volta, → avança; dentro de um campo de texto não fazem nada
await page.keyboard.press('ArrowLeft');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('01'));
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('02'));
ok('Tela: as setas do teclado voltam e avançam entre as questões', (await page.textContent('#i-tit')).includes('02'));
// 12/12/2026: na área do ADM, em tela larga, os botões ficam fixos na lateral
{await page.setViewportSize({width:1400,height:900});
const pos=await page.$eval('#i-acoes',e=>getComputedStyle(e).position);
ok('Tela: botões da conferência fixos na lateral (ADM, tela larga)', pos==='fixed', pos);
await page.screenshot({path:process.env.PRINT_LOTE||'lote_botoes.png'});}
// 12/12/2026: a disciplina pode ser trocada só dentro da mesma área, e fica marcada
{const ops=await page.$$eval('#i-disc option',o=>o.map(x=>x.value)); const atual=await page.$eval('#i-disc',s=>s.value);
const AREAS=[['Português','Literatura','Inglês','Artes','Educação Física'],['História','Geografia','Filosofia','Sociologia'],['Física','Química','Biologia','Matemática']];
const area=AREAS.find(a=>a.includes(atual));
ok('Tela: a lista de disciplinas mostra só a área da questão', area&&ops.length===area.length&&ops.every(o=>area.includes(o)), JSON.stringify(ops));
const outra=area.find(d=>d!==atual); await page.selectOption('#i-disc',outra);
await page.waitForFunction(v=>document.querySelector('#i-disc')&&document.querySelector('#i-disc').value===v,outra);
ok('Tela: a troca de disciplina aparece marcada', (await page.textContent('#i-tit')).includes('trocada por você'));
await page.selectOption('#i-disc',atual); await page.waitForFunction(v=>document.querySelector('#i-disc').value===v,atual);
ok('Tela: voltar à disciplina original tira a marca', !(await page.textContent('#i-tit')).includes('trocada'));}
ok('Tela: a questão com aviso mostra o aviso na inspeção, em frase direta (Verifique …)', await page.isVisible('#i-avisos') && (await page.textContent('#i-avisos')).includes('Verifique a imagem: espaço duplo no enunciado (pode faltar uma palavra).'));
ok('Tela: com dois textos de apoio, aparecem TEXTO I e TEXTO II', await page.$$eval('#i-base .texto-tit', t => t.map(x => x.textContent).join(',') === 'TEXTO I,TEXTO II'), await page.$$eval('#i-base .texto-tit', t => t.map(x => x.textContent).join(',')));
ok('Tela: cada texto fica com a sua referência', await page.$$eval('#i-base .ref', r => r.length === 2 && r[0].textContent.includes('exemplo.test/figura') && r[1].textContent.includes('OUTRO AUTOR')), await page.$$eval('#i-base .ref', r => r.map(x => x.textContent.slice(0, 30))));
ok('Tela: a imagem da questão aparece na inspeção', await page.$eval('#i-base img', im => im.naturalWidth > 0 || im.complete));
ok('Tela: imagem sem largura escolhida entra num tamanho de coluna de prova', await page.$eval('#i-base img', im => im.style.maxWidth === '560px' && !im.style.width));
await page.click('#i-editar');
await page.waitForSelector('#i-edit:not([hidden])');
await page.evaluate(() => { document.querySelector('#i-edit #texto-base img').style.width = '45%'; });
ok('Tela: com dois textos, o Editar abre os dois, cada um com a sua referência', await page.evaluate(() => {
  const blocos = document.querySelectorAll('#i-edit .texto-extra');
  if (blocos.length !== 1) return false;
  const ref = blocos[0].querySelector('textarea, input');
  return document.querySelector('#i-edit label[for="texto-base"]').textContent === 'Texto I'
    && blocos[0].querySelector('.rich-editor').querySelectorAll('img').length === 1
    && (ref ? ref.value : '').includes('OUTRO AUTOR');
}));
await page.evaluate(() => { const b = document.querySelector('#i-edit .texto-extra');
  b.querySelector('.rich-editor').innerHTML += '<p>Segundo texto trocado no teste</p>';
  b.querySelector('textarea, input').value = 'FONTE NOVA, C. Exemplo, 2026.'; });
await page.click('#i-salvar');
await page.waitForFunction(() => document.querySelector('#i-edit').hidden);
ok('Tela: a largura escolhida no Editar continua valendo depois de salvar', await page.$eval('#i-base img', im => im.style.width === '45%'), await page.$eval('#i-base img', im => im.getAttribute('style')));
// a questão 2 é aprovada com ressalva: o Supervisor recebe o aviso do ADM
await page.click('#i-ressalva');
await page.waitForSelector('#i-ress:not([hidden])');
ok('Tela: a ressalva já vem escrita com o que a rotina achou', (await page.inputValue('#ress-texto')).includes('Espaço duplo no enunciado (pode faltar uma palavra)'), await page.inputValue('#ress-texto'));
await page.fill('#ress-texto', '');
await page.click('#ress-ok');
ok('Tela: ressalva vazia é recusada', (await page.textContent('#ress-erro')).includes('Escreva'), await page.textContent('#ress-erro'));
await page.fill('#ress-texto', 'A figura pode estar cortada; não consegui conferir.');
await page.click('#ress-ok');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('04'));
ok('Tela: aprovar com ressalva conta como aprovada e marca o selo', (await page.textContent('#conf-n')) === '2' && (await page.textContent('#tbody')).includes('com ressalva'), await page.textContent('#conf-n'));
ok('Tela: texto, enunciado e alternativas saem justificados, como no Word do Diagramador', await page.evaluate(() => {
  const g = e => e && getComputedStyle(e).textAlign;
  const t = document.querySelector('#i-base p');   // questão sem texto de apoio não tem parágrafo aqui
  return (!t || g(t) === 'justify') && g(document.querySelector('#i-cmd')) === 'justify' && g(document.querySelector('#i-alts .txt')) === 'justify';
}));
ok('Tela: a referência fica à direita, como no Word', await page.evaluate(() => { const r = document.querySelector('#i-base .ref'); return !r || getComputedStyle(r).textAlign === 'right'; }));
ok('Tela: o enunciado e as letras não ficam em negrito', await page.evaluate(() => getComputedStyle(document.querySelector('#i-cmd')).fontWeight === '400' && getComputedStyle(document.querySelector('#i-alts .let')).fontWeight === '400'));
ok('Tela: o texto da alternativa fica colado na letra, na mesma linha', await page.evaluate(() => [...document.querySelectorAll('#i-alts li')].every(l => { const a = l.querySelector('.let').getBoundingClientRect(), b = l.querySelector('.txt').getBoundingClientRect(); return b.left - a.right < 20 && Math.abs(b.top - a.top) < 4; })));
ok('Tela: a questão manual é pulada na conferência', (await page.textContent('#i-tit')).includes('Filosofia'), await page.textContent('#i-tit'));
// a questão manual agora pode ser vista e montada à mão
await page.evaluate(() => abrirInspecao(3));
await page.waitForSelector('#i-manual:not([hidden])');
ok('Tela: a manual pode ser vista, com o motivo e o que a rotina leu', (await page.textContent('#i-manual')).includes('equação do MathType') && (await page.textContent('#i-base')).includes('questão três') && await page.isDisabled('#i-aprovar'));
await page.click('#i-editar');
await page.waitForSelector('#i-edit:not([hidden])');
await page.evaluate(() => { document.querySelector('#i-edit #comando').innerHTML = '<p>Montada à mão no teste</p>';
  for (const l of 'abcde') document.querySelector('#i-edit #alt-' + l).innerHTML = '<p>alternativa ' + l + '</p>'; });
await page.selectOption('#ed-gabarito', 'D');
await page.click('#i-salvar');
await page.waitForFunction(() => document.querySelector('#i-edit').hidden);
ok('Tela: montada à mão, a questão sai das manuais e passa a poder ser aprovada', (await page.textContent('#c-manual')) === '0' && !(await page.isDisabled('#i-aprovar')) && (await page.textContent('#i-avisos')).includes('montou esta questão à mão'), await page.textContent('#c-manual'));
await page.click('#i-aprovar');
await page.waitForTimeout(200);
await page.evaluate(() => abrirInspecao(4));
await page.waitForSelector('#insp:not([hidden])');
await page.click('#i-tirar');
// com questões ainda por conferir, reprovar abre a próxima em vez de fechar
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('05'));
// a questão 1 virou "com aviso" ao ser editada; a 4 foi reprovada: sobram 2 com aviso e 2 manuais
ok('Tela: "Reprovar" manda a questão para inserir à mão', (await page.textContent('#c-manual')) === '1' && (await page.textContent('#c-aviso')) === '3' && (await page.textContent('#c-direto')) === '2', [await page.textContent('#c-manual'), await page.textContent('#c-aviso'), await page.textContent('#c-direto')].join('/'));
// 13/12/2026: Desfazer — a reprovação volta atrás, com o texto, e a questão abre de novo
ok('Tela: depois de reprovar aparece "Desfazer"', await page.isVisible('#desfazer') && (await page.textContent('#desfazer-txt')).includes('04'));
ok('Tela: "Faltam" é o filtro de começo', await page.evaluate(() => { const f = document.querySelector('.lote .f[data-f="faltam"]'); return f && f.parentElement.firstElementChild === f; }));
await page.click('.lote .f[data-f="faltam"]'); await page.waitForTimeout(50);
ok('Tela: "Faltam" esconde as aprovadas', await page.evaluate(() => FILTRO === 'faltam' && ![...document.querySelectorAll('#tbody tr')].some(l => CONFERIDA[Number(l.children[0].textContent)])) && /Faltam \(\d+\)/.test(await page.textContent('#f-faltam')), await page.evaluate(() => FILTRO + '|' + JSON.stringify(CONFERIDA) + '|' + [...document.querySelectorAll('#tbody tr')].map(l => l.children[0].textContent).join(',')) + '|' + await page.textContent('#f-faltam'));
await page.click('#desfazer-btn');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('04'));
ok('Tela: "Desfazer" devolve a questão reprovada como estava', (await page.textContent('#c-manual')) === '0' && await page.evaluate(() => { const q = LOTE.questoes.find(x => x.n === 4); return q.situacao !== 'manual' && !!q.dados; }) && await page.isHidden('#desfazer'));
await page.click('#i-tirar');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('05'));
ok('Tela: reprovada de novo, o texto fica guardado para eliminar depois', await page.evaluate(() => !!LOTE.questoes.find(x => x.n === 4).antes_reprovar));
ok('Tela: a inspeção avisa que a questão divide o texto com outra', (await page.textContent('#i-sub')).includes('grupo com a questão 06'), await page.textContent('#i-sub'));
await page.click('#i-aprovar');
await page.waitForFunction(() => document.querySelector('#i-tit').textContent.includes('06'));
await page.click('#i-aprovar');
await page.waitForTimeout(200);
ok('Tela: a repetida não aparece na conferência', await page.evaluate(() => visiveis().every(q => q.n !== 7)));
ok('Tela: o botão de enviar conta só as aprovadas', (await page.textContent('#enviar')).includes('5 questões aprovadas') && !(await page.isDisabled('#enviar')), await page.textContent('#enviar'));
await page.click('#enviar');
await page.waitForSelector('#resultado:not([hidden])', { timeout: 20000 });
ok('Tela: o resumo diz quantas foram enviadas', (await page.textContent('#resultado')).includes('5 questões enviadas'), (await page.textContent('#resultado')).slice(0, 120));
// 07/12/2026: "Atualizar" confere de novo com o banco, sem escolher o arquivo outra vez
await page.evaluate(() => document.querySelector('#atualizar').click());
await page.waitForFunction(() => Number(document.querySelector('#c-repetida').textContent) > 2, null, { timeout: 15000 }).catch(() => {});
ok('Tela: "Atualizar" mostra as recém-enviadas como já no banco, sem escolher o arquivo de novo', Number(await page.textContent('#c-repetida')) >= 6 && (await page.textContent('#app-status')).length > 0, await page.textContent('#c-repetida') + ' | ' + await page.textContent('#app-status'));
ok('Tela: a questão editada foi enviada com o texto corrigido', !!db.prepare("SELECT 1 FROM item_versoes WHERE json_extract(dados,'$.comando') LIKE '%corrigido no teste%' AND json_extract(dados,'$.gabarito') = 'C'").get());
const naTela = db.prepare("SELECT i.codigo, i.disciplina, i.situacao FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual WHERE json_extract(v.dados,'$.comando') LIKE '%fictício da questão%' OR json_extract(v.dados,'$.comando') LIKE '%corrigido no teste%'").all();
ok('Tela: as aprovadas chegaram ao banco, em análise', naTela.length === 4   /* 1 e 2, mais as 5 e 6 do grupo */ && naTela.every(r => r.situacao === 'analise') && naTela.some(r => r.disciplina === 'Literatura') && naTela.some(r => r.disciplina === 'Geografia'), JSON.stringify(naTela));
ok('Tela: a questão tirada do lote não foi enviada', !db.prepare("SELECT 1 FROM item_versoes WHERE json_extract(dados,'$.comando') LIKE '%questão quatro%'").get());
ok('Tela: a que já estava no banco não foi enviada de novo', db.prepare("SELECT COUNT(*) n FROM item_versoes WHERE json_extract(dados,'$.comando') LIKE '%Primeira questão fictícia do grupo%'").get().n === 1);
ok('Tela: a montada à mão chegou ao banco com o gabarito escolhido', !!db.prepare("SELECT 1 FROM item_versoes WHERE json_extract(dados,'$.comando') LIKE '%Montada à mão no teste%' AND json_extract(dados,'$.gabarito') = 'D'").get());
const codTela = naTela.find(r => r.disciplina === 'Geografia').codigo;
{const dTela = JSON.parse(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(codTela).dados);
ok('Tela: os dois textos de apoio chegam ao banco, cada um com a sua referência', (dTela.textos_extras || []).length === 1 && dTela.referencia.includes('exemplo.test/figura') && dTela.textos_extras[0].referencia.includes('FONTE NOVA'), JSON.stringify(dTela.textos_extras || []).slice(0, 120));
ok('Tela: a imagem do segundo texto também virou arquivo do ATLAS', /atlas:img\/[0-9a-f]{32}/.test(dTela.textos_extras[0].texto) && !dTela.textos_extras[0].texto.includes('base64'), dTela.textos_extras[0].texto.slice(0, 90));
ok('Tela: o segundo texto corrigido no Editar é o que chega ao banco', dTela.textos_extras[0].texto.includes('trocado no teste') && dTela.textos_extras[0].referencia.includes('FONTE NOVA'), JSON.stringify(dTela.textos_extras[0]).slice(0, 120));}
{const avs = JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao='item_enviado' AND item_id=(SELECT id FROM itens WHERE codigo=?)").get(codTela).detalhe).avisos || [];
ok('Tela: a ressalva do ADM chega ao Supervisor junto da questão', avs.some(a => a.onde === 'Ressalva do ADM' && a.problema.includes('pode estar cortada')), JSON.stringify(avs));}
const avTela = JSON.parse(db.prepare("SELECT detalhe FROM eventos WHERE acao='item_enviado' AND item_id=(SELECT id FROM itens WHERE codigo=?)").get(codTela).detalhe).avisos;
ok('Tela: o aviso foi junto para o Supervisor', Array.isArray(avTela) && avTela[0].problema === 'Espaço duplo no enunciado (pode faltar uma palavra)', JSON.stringify(avTela));
ok('Tela: a imagem da questão virou arquivo do ATLAS', /atlas:img\/[0-9a-f]{32}/.test(db.prepare('SELECT v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?').get(codTela).dados));
{const g = db.prepare("SELECT codigo, disciplina FROM grupos WHERE disciplina='Biologia'").get();
ok('Tela: as duas que dividem o texto viraram um grupo só', !!g, JSON.stringify(g));
const doGrupo = db.prepare("SELECT i.codigo, i.ordem_grupo, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.grupo_id=(SELECT id FROM grupos WHERE codigo=?) ORDER BY i.ordem_grupo").all(g.codigo);
ok('Tela: o grupo tem as duas questões, sem repetir o texto', doGrupo.length === 2 && doGrupo.every(l => !JSON.parse(l.dados)['texto-base']) && JSON.parse(db.prepare('SELECT dados FROM grupo_versoes WHERE grupo_id=(SELECT id FROM grupos WHERE codigo=?)').get(g.codigo).dados)['texto-base'].includes('cinco e seis'), JSON.stringify(doGrupo.map(l => l.codigo)));}
// Questão 40 de Química: valida o ciclo local sem enviar o lote real ao servidor.
const altQuimica='<p>C<sub>62,75%</sub> H<sub>7,19%</sub> N<sub>9,15%</sub> O<sub>20,92%</sub></p>';
const q40={n:40,disciplina:'Química',situacao:'direto',titulo:'Questão 40 de Química',dados:Q('Composição percentual',{'alt-a':'<p>C₆₂,₇₅% H₇,₁₉% N₉,₁₅% O₂₀,₉₂%</p>'}),avisos:[]};
await page.evaluate(q=>{LOTE={formato:'atlas-lote-1',prova:'VALIDACAO_LOCAL',questoes:[q],manuais:[]};CONFERIDA={};RESULTADO={};mostrarPrevia();abrirInspecao(40)},q40);
await page.click('#i-editar');
await page.evaluate(html=>{const ed=document.querySelector('#i-edit #alt-a');ed.focus();ed.replaceChildren();const data=new DataTransfer();data.setData('text/plain','C62,75% H7,19% N9,15% O20,92%');data.setData('text/html',html);ed.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))},altQuimica);
ok('Questão 40: editor mantém algarismos comuns, vírgulas e % em subscrito',await page.evaluate(html=>RICH.read('alt-a')===html,altQuimica),await page.evaluate(()=>RICH.read('alt-a')));
await page.click('#i-salvar');
ok('Questão 40: prévia mostra os quatro percentuais inteiros abaixo das letras',await page.evaluate(()=>{const a=[...document.querySelectorAll('#i-alts li')][0];return [...a.querySelectorAll('sub')].map(x=>x.textContent).join('|')==='62,75%|7,19%|9,15%|20,92%'&&[...a.querySelectorAll('sub')].every(x=>getComputedStyle(x).verticalAlign==='sub')}));
await page.click('#i-fechar');await page.evaluate(()=>abrirInspecao(40));await page.click('#i-editar');
ok('Questão 40: salvar e reabrir preserva a Alternativa A',await page.evaluate(html=>RICH.read('alt-a')===html,altQuimica),await page.evaluate(()=>RICH.read('alt-a')));
await page.click('#i-cancelar');
await page.evaluate(()=>{
  fecharInspecao();LOTE={formato:'atlas-lote-1',prova:'MANUAL_SEM_PREVIA',questoes:[{n:24,disciplina:'Matemática',situacao:'manual',titulo:'Só quatro alternativas',motivo:'No Word há quatro alternativas'}],manuais:[{n:24,disciplina:'Matemática'}]};
  CONFERIDA={};RESULTADO={};FILTRO='manual';mostrarPrevia();
});
await page.getByRole('button',{name:'Montar',exact:true}).click();
ok('Manual sem prévia abre a inspeção e explica a falta do conteúdo',await page.isVisible('#insp')&&(await page.textContent('#i-manual')).includes('O lote não trouxe o conteúdo'));
await page.click('#i-editar');
ok('Manual sem prévia abre os campos para montagem',await page.isVisible('#i-edit')&&await page.isDisabled('#i-aprovar'));
await page.click('#i-salvar');
ok('Montagem incompleta não vira questão enviável',await page.evaluate(()=>LOTE.questoes[0].situacao==='manual')&&(await page.textContent('#i-edit-erro')).includes('Preencha'));
await page.evaluate(()=>{for(const id of ['comando','alt-a','alt-b','alt-c','alt-d','alt-e'])RICH.write(id,'<p>Conteúdo '+id+'</p>')});
await page.click('#i-salvar');
ok('Manual montada passa à conferência e preserva o número',await page.evaluate(()=>LOTE.questoes[0].n===24&&LOTE.questoes[0].situacao==='aviso'&&LOTE.manuais.length===0));
await page.click('#i-editar');
ok('Montagem salva reabre com o conteúdo',(await page.textContent('#comando')).includes('Conteúdo comando'));
await page.screenshot({ path: S + 'enviar-lote.png', fullPage: true });
// ---- ENEM do PDF original (12/12/2026): a repetida aparece lado a lado e o ADM decide ----
{
  const um = db.prepare("SELECT i.codigo, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE json_extract(v.dados,'$.comando') LIKE '%corrigido no teste%'").get();
  const base = JSON.parse(um.dados);
  const loteEnem = { formato: 'atlas-lote-1', prova: 'ENEM_TESTE_TELA', manuais: [], questoes: [
    { n: 91, disciplina: 'Literatura', situacao: 'direto', titulo: 'ENEM repetida', dados: { ...base, gabarito: 'C', 'alt-e': '<p>cinco ENEM</p>', origem: 'enem', habilidade: 'H5' }, avisos: [],
      medida_inep: { escala: 'inep', dificuldade: 'Média', gabarito: 'C', pontos: 580, posicao: 0.5 } },
    { n: 92, disciplina: 'Geografia', situacao: 'direto', titulo: 'ENEM nova', dados: { ...Q('Questão inédita do ENEM sobre bacias hidrográficas brasileiras'), origem: 'enem' }, avisos: [],
      medida_inep: { escala: 'inep', dificuldade: 'Difícil', gabarito: 'B', pontos: 700, posicao: 0.9 } } ] };
  await page.evaluate(() => document.querySelector('#trocar').click());
  await page.setInputFiles('#arquivo', { name: 'ENEM_TESTE_TELA.lote.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(loteEnem), 'utf8') });
  await page.waitForSelector('#box-previa:not([hidden])');
  await page.waitForFunction(() => /lado a lado/.test(document.querySelector('#app-status').textContent), null, { timeout: 15000 }).catch(() => {});
  ok('ENEM: a repetida continua na lista, marcada', (await page.textContent('#tbody')).includes('parece repetida') && (await page.$$eval('#tbody tr', ls => ls.some(l => l.children[0].textContent.trim() === '91'))), await page.textContent('#app-status'));
  await page.evaluate(() => abrirInspecao(91));
  await page.waitForSelector('.rep-enem .atlas-rep-lado', { timeout: 15000 });
  ok('ENEM: mostra as duas lado a lado, com a do banco', (await page.textContent('.rep-enem')).includes(um.codigo) && await page.isDisabled('#i-aprovar'));
  await page.screenshot({ path: S + 'lote-enem-repetida.png', fullPage: true });
  await page.click('.rep-enem .btn.v');
  await page.waitForSelector('#insp:not([hidden])');
  if (await page.evaluate(() => ATUAL) === 92) await page.click('#i-aprovar');
  ok('ENEM: decisão "trocar" fica marcada', await page.evaluate(() => CONFERIDA[91] === 'trocar'));
  await page.waitForFunction(() => !document.querySelector('#enviar').disabled, null, { timeout: 5000 }).catch(() => {});
  await page.click('#enviar');
  await page.waitForSelector('#resultado:not([hidden])', { timeout: 20000 });
  const dep = db.prepare("SELECT i.codigo, i.versao_atual, v.dados FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE i.codigo=?").get(um.codigo);
  const dd = JSON.parse(dep.dados);
  ok('ENEM: a do banco foi trocada (mesmo código, gabarito e origem da nova)', dd.gabarito === 'C' && dd.origem === 'enem' && dd.habilidade === 'H5', dep.dados.slice(0, 160));
  const nova = db.prepare("SELECT i.codigo FROM itens i JOIN item_versoes v ON v.item_id=i.id AND v.versao=i.versao_atual WHERE json_extract(v.dados,'$.comando') LIKE '%bacias hidrográficas%'").get();
  ok('ENEM: a não repetida entrou como nova, com origem ENEM', !!nova);
  const meds = db.prepare("SELECT i.codigo, m.escala, m.pontos FROM item_medidas m JOIN itens i ON i.id=m.item_id WHERE m.escala='inep'").all();
  ok('ENEM: a dificuldade do INEP foi gravada para as duas', meds.length === 2 && meds.some(m => m.codigo === um.codigo) && meds.some(m => m.codigo === nova?.codigo), JSON.stringify(meds));
}
ok('Tela: sem erros de JavaScript', errors.length === 0, errors.join(' | '));
ok('Tela: nenhum alert/confirm', dialogs.length === 0, dialogs.join('|'));
await browser.close(); server.close();

for (const [s, n, e] of results) console.log(s, n, e ? '— ' + e : '');
console.log(results.filter(r => r[0] !== 'OK  ').length + ' falha(s) de ' + results.length);
