// Ligação interna com o servidor do Ideal Olímpico (ponte-olimpico.js + entrada.js): lista de alunos da Redação
// (prévia e gravação), turmas, lotes corrigidos, folhas e PDF do lote. Confere também o que a ligação recusa.
// Banco em memória; alunos e professores fictícios.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const { ponteOlimpico: P } = await import('../ponte-olimpico.js');
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(repo + '_cloudflare/atlas-api/schema.sql', 'utf8'));
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK' : 'FALHOU', name, String(extra ?? '').slice(0, 300)]);
function stmt(q, args = []) {
  return { bind: (...a) => stmt(q, a),
    run: async () => { const r = db.prepare(q).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    first: async () => db.prepare(q).get(...args) ?? null,
    all: async () => ({ results: db.prepare(q).all(...args) }) };
}
const r2 = new Map();
const env = { DB: { prepare: q => stmt(q), batch: async ops => { for (const o of ops) await o.run(); } }, ATLAS_HOJE_TESTE: '2027-03-10',
  IMAGENS: { get: async k => (r2.has(k) ? { body: new Response(r2.get(k)).body } : null) } };
const conta = (q, ...a) => db.prepare(q).get(...a).n;

const lista = [
  { ra: '30001', nome: 'Aluna Médio', unidade: 'BC', segmento: 'EM', serie: '3ª Série', codigo: 'XEMA', cpf: '52998224725', nascimento: '01/10/2008', email_pessoal: 'x@example.com', telefone: '91999990000' },
  { ra: '30002', nome: 'Aluno Fund2', unidade: 'BC', segmento: 'EF2', serie: '7º ANO', codigo: '7EFA' },
  { ra: '30003', nome: 'Aluna Fund1', unidade: 'AM', segmento: 'EF1', serie: '4º ANO', codigo: '4EFA' }
];
const turmasAntes = conta('SELECT COUNT(*) AS n FROM redacao_turmas');   // o schema já traz turmas cadastradas
let r = await P.conferirAlunos(env, lista, 2027);
ok('Prévia: 2 novos, 1 do EF1 ignorado, 2 turmas novas, sem conflito', r.ok && r.novos === 2 && r.ignorados_ef1 === 1 && r.novas_turmas.length >= 1 && r.conflitos.length === 0, JSON.stringify(r));
ok('Prévia não grava nada', conta('SELECT COUNT(*) AS n FROM redacao_alunos') === 0 && conta('SELECT COUNT(*) AS n FROM redacao_turmas') === turmasAntes);
r = await P.gravarAlunos(env, lista, 2027, 'ADM@Example.com');
ok('Gravação: 2 alunos e 2 turmas na Redação; o EF1 fica de fora', r.ok && conta('SELECT COUNT(*) AS n FROM redacao_alunos') === 2 && conta('SELECT COUNT(*) AS n FROM redacao_turmas') === turmasAntes + r.novas_turmas.length && !db.prepare("SELECT 1 FROM redacao_alunos WHERE ra = '30003'").get(), JSON.stringify(r));
ok('Registro com o e-mail de quem importou (em minúsculas)', db.prepare("SELECT administrador FROM redacao_importacoes").get().administrador === 'adm@example.com' &&
  /adm@example\.com/.test(db.prepare("SELECT detalhe FROM eventos WHERE acao = 'redacao_alunos_importados'").get().detalhe));
ok('CPF, nascimento, e-mail e telefone não ficam em lugar nenhum do ATLAS', !/52998224725|01\/10\/2008|x@example\.com|91999990000/.test(JSON.stringify([db.prepare('SELECT * FROM redacao_alunos').all(), db.prepare('SELECT * FROM eventos').all(), db.prepare('SELECT * FROM redacao_importacoes').all()])));
r = await P.gravarAlunos(env, lista, 2027, 'adm@example.com');
ok('Gravar a mesma lista de novo não duplica', r.ok && r.novos === 0 && conta('SELECT COUNT(*) AS n FROM redacao_alunos') === 2, JSON.stringify(r));
r = await P.gravarAlunos(env, [{ ...lista[0], serie: '2ª Série' }], 2027, 'adm@example.com');
ok('Mudança de série no mesmo ano: recusa 409 e não altera', r.ok === false && r.status === 409 && db.prepare("SELECT serie FROM redacao_alunos WHERE ra = '30001'").get().serie === '3ª Série', JSON.stringify(r));
r = await P.gravarAlunos(env, lista, 2027, '<script>');
ok('"quem" fora do formato de e-mail vira "olimpico" no registro', r.ok && db.prepare('SELECT administrador FROM redacao_importacoes ORDER BY id DESC LIMIT 1').get().administrador === 'olimpico');

/* o que a ligação recusa */
r = await P.conferirAlunos(env, lista, 2026);
ok('Ano que não é o atual: recusado', r.ok === false && r.status === 400, JSON.stringify(r));
r = await P.gravarAlunos(env, lista, '2027', 'adm@example.com');
ok('Ano como texto: recusado', r.ok === false && r.status === 400);
for (const [nome, ruim] of [['não é lista', 'x'], ['lista vazia', []], ['RA inválido', [{ ...lista[0], ra: "1' OR 1=1" }]], ['linha que não é objeto', [null]], ['mais de 3000', Array.from({ length: 3001 }, (_, i) => ({ ...lista[1], ra: String(40000 + i) }))]]) {
  r = await P.gravarAlunos(env, ruim, 2027, 'adm@example.com');
  ok('Lista ruim (' + nome + '): recusa 400 sem erro interno', r.ok === false && r.status === 400 && typeof r.error === 'string', JSON.stringify(r).slice(0, 200));
}
ok('Nenhuma lista ruim gravou aluno', conta('SELECT COUNT(*) AS n FROM redacao_alunos') === 2);

r = await P.turmasRedacao(env, 2027);
ok('Turmas do ano: só unidade, segmento, série e código', r.ok && r.turmas.length === conta('SELECT COUNT(*) AS n FROM redacao_turmas WHERE ano = 2027') && r.turmas.some(x => x.codigo === 'XEMA') && Object.keys(r.turmas[0]).sort().join() === 'codigo,segmento,serie,unidade', JSON.stringify(r));
r = await P.turmasRedacao(env, 2026);
ok('Turmas de outro ano: recusado', r.ok === false);

/* lotes, folhas e PDF */
db.prepare("INSERT INTO usuarios (id, nome, email, papel) VALUES (1, 'Professor Fictício', 'prof@example.com', 'professor')").run();
const turma = db.prepare("SELECT id FROM redacao_turmas WHERE codigo = 'XEMA'").get().id, turma2 = db.prepare("SELECT id FROM redacao_turmas WHERE codigo = '7EFA'").get().id;
const lote = (id, ano, bim, t, chave, cancelado = null) => db.prepare('INSERT INTO redacao_lotes (id, ano, bimestre, turma_id, digitalizador_id, r2_key, nome_arquivo, bytes, enviado_em, cancelavel_ate, cancelado_em) VALUES (?, ?, ?, ?, 1, ?, ?, 10, ?, ?, ?)')
  .run(id, ano, bim, t, chave, 'lote.pdf', '2027-03-01T12:00:00Z', '2027-03-01T12:30:00Z', cancelado);
lote(1, 2027, 1, turma, 'redacao/2027/1.pdf'); lote(2, 2027, 1, turma2, 'redacao/2027/2.pdf', '2027-03-02T00:00:00Z'); lote(3, 2027, 2, turma, 'redacao/2027/3.pdf');
r2.set('redacao/2027/1.pdf', '%PDF-1.4 lote um'); r2.set('redacao/2027/2.pdf', '%PDF-1.4 cancelado');
const pagina = (l, p, sit, ra) => db.prepare("INSERT INTO redacao_paginas (lote_id, pagina, situacao, aluno_ra) VALUES (?, ?, ?, ?)").run(l, p, sit, ra);
pagina(1, 1, 'aluno', '30001'); pagina(1, 2, 'aluno', '30002'); pagina(1, 3, 'descartada', null); pagina(1, 4, 'aluno', '30001');
const colunas = db.prepare("SELECT name FROM pragma_table_info('redacao_correcoes')").all().map(x => x.name);
const correcao = (l, p, ra, extra) => { const d = { lote_id: l, pagina: p, aluno_ra: ra, professor_id: 1, c1: 160, c2: 160, c3: 120, c4: 160, c5: 120, total: 720, condenada: 0, ...extra };
  const k = Object.keys(d).filter(x => colunas.includes(x)); db.prepare('INSERT INTO redacao_correcoes (' + k.join(',') + ') VALUES (' + k.map(() => '?').join(',') + ')').run(...k.map(x => d[x])); };
correcao(1, 1, '30001', { enviada_em: '2027-03-05T10:00:00Z', observacao: 'Boa redação.', marcacoes: '[{"x":1}]' });
// a página 2 ainda não foi corrigida (sem linha em redacao_correcoes)
correcao(1, 4, '30001', { enviada_em: '2027-03-05T10:00:00Z', condenada: 1 });      // condenada
r = await P.lotesCorrigidos(env, 2027);
ok('Lotes do ano: sem o cancelado; folhas de aluno e corrigidas contadas; sem contagem de espelhos (é do Olímpico)', r.ok && r.lotes.map(l => l.id).join() === '1,3' && r.lotes[0].folhas === 3 && r.lotes[0].corrigidas === 1 && !('espelhos' in r.lotes[0]) && r.lotes[0].codigo === 'XEMA', JSON.stringify(r));
r = await P.folhasDoLote(env, 1, 2027);
ok('Folhas: só a corrigida e enviada, não condenada, com nome, notas e marcações já como lista', r.ok && r.folhas.length === 1 && r.folhas[0].ra === '30001' && r.folhas[0].nome === 'Aluna Médio' && r.folhas[0].total === 720 && Array.isArray(r.folhas[0].marcacoes) && r.folhas[0].marcacoes.length === 1 && r.lote.codigo === 'XEMA', JSON.stringify(r));
ok('Folhas não trazem quem corrigiu', !('professor_id' in r.folhas[0]) && !/prof@example/.test(JSON.stringify(r)));
for (const [nome, args] of [['cancelado', [2, 2027]], ['inexistente', [99, 2027]], ['outro ano', [1, 2026]], ['id texto', ['1', 2027]], ['id negativo', [-1, 2027]]]) {
  r = await P.folhasDoLote(env, ...args);
  const p = await P.pdfDoLote(env, ...args);
  ok('Lote ' + nome + ': folhas e PDF recusados', r.ok === false && !(p instanceof Response) && p.ok === false, JSON.stringify([r, p]));
}
r = await P.pdfDoLote(env, 1, 2027);
ok('PDF do lote: Response com application/pdf e o arquivo', r instanceof Response && r.headers.get('Content-Type') === 'application/pdf' && (await r.text()) === '%PDF-1.4 lote um');
r = await P.pdfDoLote(env, 3, 2027);
ok('PDF que sumiu do armazenamento: 404', r.ok === false && r.status === 404);
{ const quebrado = { ...env, DB: { prepare: () => { throw new Error('D1_ERROR: tabela secreta x'); } } };
  r = await P.lotesCorrigidos(quebrado, 2027);
  ok('Falha interna: resposta genérica, sem detalhe do banco', r.ok === false && r.status === 500 && !/D1_ERROR|secreta/.test(JSON.stringify(r)), JSON.stringify(r)); }

/* entrada.js: a classe expõe exatamente as funções da ponte, e a configuração aponta para ela */
const entrada = fs.readFileSync(repo + '_cloudflare/atlas-api/entrada.js', 'utf8');
const expostos = [...entrada.matchAll(/^  (\w+)\([^)]*\) \{ return ponteOlimpico\.(\w+)\(this\.env/gm)].map(m => [m[1], m[2]]);
ok('entrada.js expõe as 6 funções da ponte, cada uma com o mesmo nome', expostos.length === 6 && expostos.every(([a, b]) => a === b) && expostos.map(x => x[0]).sort().join() === Object.keys(P).sort().join(), JSON.stringify(expostos));
ok('entrada.js mantém o servidor de sempre como padrão', /export default worker;/.test(entrada) && /import worker from '\.\/worker\.js'/.test(entrada));
ok('wrangler.toml usa entrada.js', /^main = "entrada\.js"/m.test(fs.readFileSync(repo + '_cloudflare/atlas-api/wrangler.toml', 'utf8')));
ok('A ponte não tem rota na internet (worker.js não a conhece)', !/ponte-olimpico|PonteOlimpico/.test(fs.readFileSync(repo + '_cloudflare/atlas-api/worker.js', 'utf8')));

for (const x of results) console.log(x[0].padEnd(7), x[1], x[2]);
const falhas = results.filter(x => x[0] !== 'OK').length;
console.log(falhas ? `${falhas} falha(s)` : `TODOS: ${results.length} verificações passaram`);
process.exit(falhas ? 1 : 0);
