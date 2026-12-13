// Catálogo do Portal das Olimpíadas no ATLAS (etapa 1 da saída do Google, 13/12/2026): migração 0032, cadastro pelo
// ADM das Olimpíadas, regras de situação (abertura, prazo às 21h de Belém, manual), valor do grupo, leitura pública,
// e as rotas servidor a servidor (série, elegíveis pelo RA, Literatura pela idade). Alunos fictícios; banco em memória.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const worker = (await import('../worker.js')).default;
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
const env = { DB: { prepare: q => stmt(q), batch: async ops => { for (const o of ops) await o.run(); } }, ADMIN_EMAIL: 'adm@example.com',
  ATLAS_HOJE_TESTE: '2027-02-10', ATLAS_AGORA_TESTE: '2027-02-10T15:00:00Z', PORTAL_ATLAS_SECRET: SEGREDO };
const hash = t => createHash('sha256').update(t).digest('hex');
db.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, ?)').run(hash('adm-olimp'), 'adm', 'adm@example.com', null, '2099-01-01T00:00:00Z', 'olimpiadas');
db.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, ?)').run(hash('adm-atlas'), 'adm', 'adm@example.com', null, '2099-01-01T00:00:00Z', 'atlas');
const OLIMP = 'https://idealolimpico.com.br', ATLAS = 'https://atlas.provasideal.com.br';
async function api(path, method = 'GET', body, { token = 'adm-olimp', origem = OLIMP } = {}) {
  const h = { Origin: origem, Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  const r = await worker.fetch(new Request('https://atlas-api.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
async function servidor(path, body, { segredo = SEGREDO, origem = null } = {}) {
  const h = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + segredo, ...(origem ? { Origin: origem } : {}) };
  const r = await worker.fetch(new Request('https://atlas-api.example' + path, { method: 'POST', headers: h, body: JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
async function publico(origem = OLIMP) {
  const r = await worker.fetch(new Request('https://atlas-api.example/api/portal/catalogo', { headers: origem ? { Origin: origem } : {} }), env, { waitUntil() {} });
  return { status: r.status, data: await r.json() };
}
const comp = (lista, id) => lista.find(c => c.id === id);

/* ---------- migração ---------- */
ok('Schema 33', db.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '33');
{ const m = new DatabaseSync(':memory:');
  m.exec('PRAGMA foreign_keys = ON;');
  m.exec(sql.split('-- ---------- v33 ----------')[0]);
  m.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, ano) VALUES ('99999','Aluno Fictício','BC','7º ANO','7EFA','EF2',2026)").run();
  m.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/migrations/0033_olimpiadas_catalogo.sql', 'utf8'));
  ok('Migração 0033 sobre o schema anterior: cria as 4 tabelas, os 5 grupos e marca a versão 33, sem tocar nos alunos',
    m.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'olimp_%'").get().n === 4 &&
    m.prepare('SELECT COUNT(*) AS n FROM olimp_grupos').get().n === 5 && m.prepare('SELECT COUNT(*) AS n FROM alunos').get().n === 1 &&
    m.prepare("SELECT valor FROM meta WHERE chave='schema_versao'").get().valor === '33'); }
ok('Cópia de segurança inclui as tabelas do catálogo', /'olimp_grupos', 'olimp_olimpiadas', 'olimp_competicoes', 'olimp_elegiveis'/.test(fs.readFileSync(repo + '_cloudflare/atlas-api/worker.js', 'utf8')));

/* ---------- acesso ---------- */
let r = await api('/api/adm/olimpiadas');
ok('ADM das Olimpíadas lê o catálogo: 5 grupos, nada cadastrado', r.status === 200 && r.data.grupos.length === 5 && r.data.olimpiadas.length === 0 && r.data.competicoes.length === 0, JSON.stringify(r.data).slice(0, 200));
r = await api('/api/adm/olimpiadas', 'GET', undefined, { token: 'adm-atlas', origem: ATLAS });
ok('ADM do ATLAS não mexe no catálogo das Olimpíadas (403)', r.status === 403, r.status);
r = await api('/api/adm/olimpiadas', 'GET', undefined, { token: 'adm-olimp', origem: ATLAS });
ok('Sessão das Olimpíadas não vale vinda do ATLAS (401)', r.status === 401, r.status);
r = await api('/api/adm/olimpiadas', 'GET', undefined, { token: 'nada' });
ok('Sem sessão: 401', r.status === 401);

/* ---------- cadastro ---------- */
r = await api('/api/adm/olimpiadas/grupos/SELETA', 'PUT', { nome: 'Seleta Educação', subtitulo: 'Olimpíadas da Seleta', filtro: 'SERIE', exibir: 1, ordem: 1, valor_padrao: '25,00' });
ok('Valor do grupo SELETA = R$ 25,00 (vírgula aceita)', r.status === 200 && r.data.grupos.find(g => g.id === 'SELETA').valor_padrao === 25, r.data.error);
r = await api('/api/adm/olimpiadas/grupos/SELETA', 'PUT', { nome: 'Seleta', valor_padrao: '0' });
ok('Valor zero é recusado', r.status === 400);
r = await api('/api/adm/olimpiadas/grupos/XPTO', 'PUT', { nome: 'Novo' });
ok('Grupo inexistente: 404', r.status === 404);
r = await api('/api/adm/olimpiadas/olimpiadas', 'POST', { novo: true, grupo_id: 'SELETA', sigla: 'obmf', nome: 'Olimpíada Brasileira de Matemática Financeira' });
ok('Cadastra olimpíada SELETA-OBMF (código montado do grupo + sigla)', r.status === 200 && r.data.olimpiadas.some(o => o.id === 'SELETA-OBMF' && o.sigla === 'OBMF'), r.data.error);
r = await api('/api/adm/olimpiadas/olimpiadas', 'POST', { novo: true, grupo_id: 'SELETA', sigla: 'OBMF', nome: 'Repetida' });
ok('Olimpíada repetida: 409', r.status === 409);
await api('/api/adm/olimpiadas/olimpiadas', 'POST', { novo: true, grupo_id: 'SELETA', sigla: 'OBNE', nome: 'Olimpíada Brasileira de Neurociências' });
await api('/api/adm/olimpiadas/olimpiadas', 'POST', { novo: true, grupo_id: 'LITERATURA', sigla: 'OLIT', nome: 'Olimpíada de Literatura' });
await api('/api/adm/olimpiadas/olimpiadas', 'POST', { novo: true, grupo_id: 'OBF', sigla: 'OBF', nome: 'Olimpíada Brasileira de Física' });

const base = { novo: true, olimpiada_id: 'SELETA-OBMF', nome: 'OBMF 2027', edicao: '2027', ano: 2027, serie_min: 6, serie_max: 12 };
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { ...base, abertura: '01/02/2027', prazo_oficial: '20/02/2027', data_prova: '15/03/2027' });
ok('Cadastra OBMF 2027 (datas DD/MM/AAAA, código montado)', r.status === 200 && r.data.salvo === 'SELETA-OBMF-2027', r.data.error || r.data.salvo);
let c = r.data.competicoes.find(x => x.id === 'SELETA-OBMF-2027');
ok('Datas guardadas em AAAA-MM-DD; sem valor próprio usa o do grupo (R$ 25); situação ABERTA', c.prazo_oficial === '2027-02-20' && c.valor === null && c.valor_efetivo === 25 && c.status === 'ABERTA', JSON.stringify(c));
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { ...base, nome: 'Outra', abertura: '01/02/2027' });
ok('Mesmo código de novo: 409', r.status === 409);
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { ...base, id: 'X1', serie_min: 9, serie_max: 6 });
ok('Série mínima depois da máxima: 400', r.status === 400 && /série mínima/i.test(r.data.error), r.data.error);
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { ...base, id: 'X2', abertura: '25/02/2027', prazo_oficial: '20/02/2027' });
ok('Abertura depois do prazo: 400', r.status === 400);
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { ...base, id: 'X3', prazo_oficial: '31/02/2027' });
ok('Data impossível (31/02): 400', r.status === 400);
await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'SELETA-OBNE-2027', olimpiada_id: 'SELETA-OBNE', nome: 'OBNE 2027', ano: 2027, abertura: '01/03/2027', prazo_oficial: '30/03/2027', valor: 15 });
await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'OBF-2027-F2', olimpiada_id: 'OBF-OBF', nome: 'OBF 2027 — 2ª fase', ano: 2027, fase: '2ª fase', abertura: '01/02/2027', prazo_oficial: '28/02/2027', valor: 30, exige_classificacao: 1, serie_min: 6, serie_max: 12 });
await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'LIT-CANDURA', olimpiada_id: 'LITERATURA-OLIT', nome: 'Candura 2027', ano: 2027, categoria: 'Candura', abertura: '01/02/2027', prazo_oficial: '28/02/2027', data_prova: '20/03/2027', valor: 20 });
await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'LIT-JUNIOR', olimpiada_id: 'LITERATURA-OLIT', nome: 'Júnior 2027', ano: 2027, categoria: 'Júnior', abertura: '01/02/2027', prazo_oficial: '28/02/2027', data_prova: '20/03/2027', valor: 20 });
await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'LIT-POESIA', olimpiada_id: 'LITERATURA-OLIT', nome: 'Poesia 2027', ano: 2027, categoria: 'Poesia', abertura: '01/02/2027', prazo_oficial: '28/02/2027', data_prova: '20/03/2027', valor: 20 });
r = await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, id: 'SELETA-VELHA', olimpiada_id: 'SELETA-OBMF', nome: 'OBMF prova passada', ano: 2027, abertura: '05/01/2027', prazo_oficial: '20/01/2027', data_prova: '09/02/2027' });
c = r.data.competicoes.find(x => x.id === 'SELETA-OBNE-2027');
ok('Antes da abertura: EM BREVE; valor próprio vence o do grupo', c.status === 'EM BREVE' && c.valor_efetivo === 15, JSON.stringify(c));
ok('Prazo vencido: ENCERRADA; prova de ontem: não aparece hoje ao aluno', r.data.competicoes.find(x => x.id === 'SELETA-VELHA').status === 'ENCERRADA' && r.data.competicoes.find(x => x.id === 'SELETA-VELHA').visivel_hoje === false);

r = await api('/api/adm/olimpiadas/competicoes', 'POST', { novo: true, olimpiada_id: 'SELETA-OBMF', nome: 'OBMF 2ª fase', ano: 2028, fase: '2ª Fase', categoria: 'Júnior' });
ok('Código montado tira acento e ª: SELETA-OBMF-2028-2A-FASE-JUNIOR', r.status === 200 && r.data.salvo === 'SELETA-OBMF-2028-2A-FASE-JUNIOR', r.data.error || r.data.salvo);

/* ---------- situação: manual, 21h do prazo, retirar ---------- */
r = await api('/api/adm/olimpiadas/competicoes/SELETA-OBNE-2027/situacao', 'POST', { situacao: 'ABERTA' });
ok('Abrir agora: manual ABERTA vence a abertura futura', r.status === 200 && r.data.competicoes.find(x => x.id === 'SELETA-OBNE-2027').status === 'ABERTA');
r = await api('/api/adm/olimpiadas/competicoes/SELETA-OBMF-2027/situacao', 'POST', { situacao: 'ENCERRADA' });
ok('Encerrar: manual ENCERRADA', r.data.competicoes.find(x => x.id === 'SELETA-OBMF-2027').status === 'ENCERRADA');
await api('/api/adm/olimpiadas/competicoes/SELETA-OBMF-2027/situacao', 'POST', { situacao: 'AUTO' });
r = await api('/api/adm/olimpiadas/competicoes/SELETA-OBMF-2027/situacao', 'POST', { situacao: 'FECHADA' });
ok('Situação desconhecida: 400', r.status === 400);
env.ATLAS_AGORA_TESTE = '2027-02-20T23:59:00Z';   // 20h59 em Belém
r = await api('/api/adm/olimpiadas');
ok('No dia do prazo, às 20h59 de Belém, ainda ABERTA', r.data.competicoes.find(x => x.id === 'SELETA-OBMF-2027').status === 'ABERTA');
env.ATLAS_AGORA_TESTE = '2027-02-21T00:00:00Z';   // 21h00 em Belém
await api('/api/adm/olimpiadas/competicoes/SELETA-OBMF-2027/situacao', 'POST', { situacao: 'ABERTA' });
r = await api('/api/adm/olimpiadas');
ok('Às 21h de Belém do prazo encerra, mesmo com "Abrir agora"', r.data.competicoes.find(x => x.id === 'SELETA-OBMF-2027').status === 'ENCERRADA');
env.ATLAS_AGORA_TESTE = '2027-02-10T15:00:00Z';
await api('/api/adm/olimpiadas/competicoes/SELETA-OBMF-2027/situacao', 'POST', { situacao: 'AUTO' });

/* ---------- leitura pública ---------- */
r = await publico();
ok('Catálogo público (origem das Olimpíadas): 200, com a tela inicial dos grupos', r.status === 200 && r.data.home.length === 5, r.status);
let p = r.data;
const sel = p.home.find(g => g.id === 'SELETA');
ok('Contagem da SELETA: 2 abertas (OBMF e OBNE aberta à mão), 1 em breve (2028); a prova passada não conta', sel.abertas === 2 && sel.emBreve === 1 && sel.total === 3, JSON.stringify(sel));
c = comp(p.competicoes, 'SELETA-OBMF-2027');
ok('Formato do portal: sigla, nome completo, prazo às 21:00, valor do grupo, ABERTA, permite inscrição', c.sigla === 'OBMF' && c.nomeCompleto.startsWith('Olimpíada Brasileira') && c.prazoOficial === '20/02/2027 21:00' && c.valor === 25 && c.status === 'ABERTA' && c.permiteInscricao === true, JSON.stringify(c));
ok('Catálogo público não traz dados internos (elegíveis, retirada)', !('elegiveis' in c) && !('retirada_em' in c));
r = await publico(ATLAS);
ok('Catálogo público recusa a origem do ATLAS (403)', r.status === 403);
r = await publico(null);
ok('Catálogo público responde sem origem (servidor do portal)', r.status === 200);
await api('/api/adm/olimpiadas/competicoes/SELETA-OBNE-2027/retirar', 'POST', {});
p = (await publico()).data;
ok('Retirada some do portal e fica no ADM como RETIRADA', !comp(p.competicoes, 'SELETA-OBNE-2027') && (await api('/api/adm/olimpiadas')).data.competicoes.find(x => x.id === 'SELETA-OBNE-2027').status === 'RETIRADA');
r = await api('/api/adm/olimpiadas/competicoes/SELETA-OBNE-2027/situacao', 'POST', { situacao: 'ABERTA' });
ok('Retirada não muda de situação (409)', r.status === 409);
await api('/api/adm/olimpiadas/competicoes/SELETA-OBNE-2027/restaurar', 'POST', {});
ok('Restaurar volta ao portal', !!comp((await publico()).data.competicoes, 'SELETA-OBNE-2027'));
await api('/api/adm/olimpiadas/grupos/OBF', 'PUT', { nome: 'Olimpíada Brasileira de Física', exibir: 0, ordem: 5 });
p = (await publico()).data;
ok('Grupo oculto some da tela inicial com as suas competições', !p.home.some(g => g.id === 'OBF') && !comp(p.competicoes, 'OBF-2027-F2'));
await api('/api/adm/olimpiadas/grupos/OBF', 'PUT', { nome: 'Olimpíada Brasileira de Física', exibir: 1, ordem: 5 });

/* ---------- servidor a servidor: série, elegíveis, Literatura ---------- */
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, ano) VALUES ('99999','Aluno Fictício Sete','BC','7º ANO','7EFA','EF2','10/05/2014',2027)").run();
db.prepare("INSERT INTO alunos (ra, nome, unidade, serie, turma, segmento, nascimento, ano) VALUES ('99998','Aluna Fictícia Quatro','AM','4ANO','4EFA','EF1','01/03/2018',2027)").run();
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'SELETA-OBMF-2027' });
ok('7º ano na OBMF (6º a 3ª série): pode, Nível 1', r.status === 200 && r.data.pode === true && r.data.nivel === 'Nível 1' && r.data.selecionavel === true, JSON.stringify(r.data).slice(0, 200));
r = await servidor('/api/portal/catalogo/validar', { ra: '99998', competicao: 'SELETA-OBMF-2027' });
ok('4º ano na OBMF: fora da série', r.data.pode === false && /série/.test(r.data.mensagem));
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'OBF-2027-F2' });
ok('Fase restrita sem estar na lista: não pode', r.data.pode === false && /elegíveis/.test(r.data.mensagem));
r = await api('/api/adm/olimpiadas/competicoes/OBF-2027-F2/elegiveis', 'POST', { ras: '99999, 12345' });
ok('Lista de elegíveis recusa matrícula fora do cadastro', r.status === 400 && /12345/.test(r.data.error), r.data.error);
r = await api('/api/adm/olimpiadas/competicoes/OBF-2027-F2/elegiveis', 'POST', { ras: '99999\n99999' });
ok('Lista de elegíveis grava pelo RA (repetido conta uma vez)', r.status === 200 && r.data.competicoes.find(x => x.id === 'OBF-2027-F2').elegiveis === 1);
r = await api('/api/adm/olimpiadas/competicoes/OBF-2027-F2/elegiveis');
ok('ADM vê a lista com o nome do aluno', r.status === 200 && r.data.elegiveis[0].nome === 'Aluno Fictício Sete');
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'OBF-2027-F2' });
ok('Na lista: pode, Júnior da OBF, com aviso de classificação', r.data.pode === true && r.data.nivel === 'Júnior' && /Classificação confirmada/.test(r.data.aviso), JSON.stringify(r.data).slice(0, 200));
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'LIT-CANDURA' });
ok('Validação por série não vale para a Literatura (400)', r.status === 400);
r = await servidor('/api/portal/catalogo/literatura', { ra: '99999' });
const tipos = Object.fromEntries((r.data.opcoes || []).map(o => [o.id, o.tipoDisponibilidade]));
ok('Literatura, 12 anos na prova: Candura (até 9) some, Júnior é superior, Poesia aberta', r.status === 200 && !tipos['LIT-CANDURA'] && tipos['LIT-JUNIOR'] === 'superior' && tipos['LIT-POESIA'] === 'aberta', JSON.stringify(tipos));
r = await servidor('/api/portal/catalogo/literatura', { ra: '99998' });
ok('Literatura, 9 anos: Candura indicada vem primeiro', r.data.opcoes[0].id === 'LIT-CANDURA' && r.data.opcoes[0].tipoDisponibilidade === 'compativel', JSON.stringify(r.data.opcoes.map(o => o.id)));
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'SELETA-OBMF-2027' }, { segredo: 'errado-errado-errado-errado-errado-00' });
ok('Sem o segredo do portal: 401', r.status === 401);
r = await servidor('/api/portal/catalogo/validar', { ra: '99999', competicao: 'SELETA-OBMF-2027' }, { origem: OLIMP });
ok('Validação recusa chamada do navegador (403)', r.status === 403);
r = await servidor('/api/portal/catalogo/validar', { ra: '55555', competicao: 'SELETA-OBMF-2027' });
ok('Aluno fora do cadastro: 404', r.status === 404);

/* ---------- registro ---------- */
ok('Mudanças ficam no registro de eventos', db.prepare("SELECT COUNT(*) AS n FROM eventos WHERE acao LIKE 'olimpiadas_%'").get().n >= 10);

db.prepare("UPDATE olimp_competicoes SET exige_classificacao=1 WHERE id='LIT-POESIA'").run();
await api('/api/adm/olimpiadas/competicoes/LIT-POESIA/elegiveis', 'POST', { ras: '99999' });
for (const ras of [null, undefined]) {
  r = await api('/api/adm/olimpiadas/competicoes/LIT-POESIA/elegiveis', 'POST', { ras });
  ok('Lista ausente ou nula é rejeitada', r.status === 400);
}
for (const ra of ['99998', '99999']) {
  r = await servidor('/api/portal/catalogo/literatura', { ra });
  ok('Literatura respeita classificação: ' + ra, r.status === 200 && r.data.opcoes.some(c => c.id === 'LIT-POESIA') === (ra === '99999'));
}
const listaGrande = Array.from({length: 5000}, (_, i) => String(100000000000000 + i));
const inserirAluno = db.prepare("INSERT INTO alunos (ra,nome,unidade,serie,turma,segmento,ano) VALUES (?, 'Fictício','BC','7º ANO','7EFA','EF2',2027)");
for (const ra of listaGrande) inserirAluno.run(ra);
const caminhoLista = '/api/adm/olimpiadas/competicoes/LIT-POESIA/elegiveis';
r = await api(caminhoLista, 'POST', {ras: listaGrande.join('\n')});
ok('5.000 RAs de 15 dígitos substituem a lista inteira', r.status === 200 && db.prepare("SELECT COUNT(*) AS n FROM olimp_elegiveis WHERE competicao_id='LIT-POESIA'").get().n === 5000);
r = await api(caminhoLista, 'POST', {ras: 'é'.repeat(50000)});
ok('Limite do corpo conta bytes UTF-8', r.status === 413);
const falhas = results.filter(x => x[0] !== 'OK');
for (const [s, n, e] of results) console.log(s, n, s === 'OK' ? '' : e);
console.log(falhas.length ? `${falhas.length} falha(s)` : `TODOS OK (${results.length})`);
process.exit(falhas.length ? 1 : 0);
