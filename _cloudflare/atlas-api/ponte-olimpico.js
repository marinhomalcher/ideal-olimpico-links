// Ligação interna com o servidor do Ideal Olímpico (olimpico-api). O Olímpico chama; o ATLAS nunca chama o Olímpico.
// Não tem endereço na internet: só um servidor da mesma conta Cloudflare, com a ligação declarada, chega aqui
// (entrada.js). Por isso não há segredo; em troca, tudo o que entra é conferido como se viesse de fora.
// São dois assuntos e nada mais:
//   1. a lista de alunos da Redação (EF2 e EM), que o Olímpico atualiza quando importa a planilha da escola;
//   2. as redações já corrigidas, só para leitura, de onde o Olímpico monta os espelhos do "Meu desempenho".
// Respostas: { ok: true, ... } ou { ok: false, status, error }. Nunca lança erro com detalhe interno.
import { importarAlunosRedacao, RedacaoError } from './redacao-cadastros.js';

const anoAtual = env => {
  const teste = env && env.ATLAS_HOJE_TESTE;
  const hoje = teste && /^\d{4}-\d{2}-\d{2}$/.test(teste) ? teste : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  return Number(hoje.slice(0, 4));
};
const recusa = (status, error) => ({ ok: false, status, error });
/* O ano é sempre o corrente: o Olímpico não lê nem grava anos passados por aqui. */
function conferirAno(env, ano) { return Number.isInteger(ano) && ano === anoAtual(env); }
const idValido = id => Number.isInteger(id) && id >= 1 && id <= 1000000000;
async function registrar(env, acao, detalhe) {
  await env.DB.prepare('INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (NULL, ?, ?)').bind(acao, JSON.stringify(detalhe)).run();
}
async function protegido(nome, f) {
  try { return await f(); }
  catch (e) {
    if (e instanceof RedacaoError) return recusa(e.status || 400, e.message);
    console.error('ATLAS ponte do Olímpico (' + nome + '):', e && e.message);
    return recusa(500, 'O ATLAS não conseguiu atender. Tente de novo em instantes.');
  }
}
/* Só os seis campos da lista da Redação passam adiante, mesmo que chegue mais coisa. */
function soCamposDaRedacao(alunos) {
  if (!Array.isArray(alunos) || alunos.length < 1 || alunos.length > 3000) throw new RedacaoError(400, 'A planilha deve conter de 1 a 3000 alunos.');
  return alunos.map(a => (a && typeof a === 'object' && !Array.isArray(a)
    ? { ra: a.ra, nome: a.nome, unidade: a.unidade, segmento: a.segmento, serie: a.serie, codigo: a.codigo } : a));
}

export const ponteOlimpico = {
  /* Prévia: o que mudaria na lista da Redação. Não grava nada. */
  conferirAlunos: (env, alunos, ano) => protegido('conferirAlunos', async () => {
    if (!conferirAno(env, ano)) return recusa(400, 'A lista de alunos deve ser do ano atual.');
    return await importarAlunosRedacao(env, soCamposDaRedacao(alunos), ano, { gravar: false });
  }),
  /* Grava a lista da Redação. "quem" é o e-mail do ADM do Olímpico, só para o registro. */
  gravarAlunos: (env, alunos, ano, quem) => protegido('gravarAlunos', async () => {
    if (!conferirAno(env, ano)) return recusa(400, 'A lista de alunos deve ser do ano atual.');
    const email = typeof quem === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(quem) ? quem.toLowerCase() : 'olimpico';
    return await importarAlunosRedacao(env, soCamposDaRedacao(alunos), ano, { gravar: true, sessao: { email }, registrar });
  }),
  /* Turmas da Redação do ano, para os filtros da tela Alunos do Olímpico. */
  turmasRedacao: (env, ano) => protegido('turmasRedacao', async () => {
    if (!conferirAno(env, ano)) return recusa(400, 'Ano inválido.');
    const turmas = (await env.DB.prepare('SELECT unidade, segmento, serie, codigo FROM redacao_turmas WHERE ano = ? ORDER BY unidade, segmento, serie, codigo').bind(ano).all()).results;
    return { ok: true, turmas };
  }),
  /* Lotes de redação do ano, com quantas folhas têm e quantas já foram corrigidas. */
  lotesCorrigidos: (env, ano) => protegido('lotesCorrigidos', async () => {
    if (!conferirAno(env, ano)) return recusa(400, 'Ano inválido.');
    const lotes = (await env.DB.prepare(
      'SELECT l.id, l.bimestre, t.unidade, t.segmento, t.serie, t.codigo, ' +
      "(SELECT COUNT(*) FROM redacao_paginas p WHERE p.lote_id = l.id AND p.situacao = 'aluno') AS folhas, " +
      "(SELECT COUNT(*) FROM redacao_correcoes c JOIN redacao_paginas p ON p.lote_id = c.lote_id AND p.pagina = c.pagina AND p.situacao = 'aluno' WHERE c.lote_id = l.id AND c.condenada = 0 AND c.enviada_em IS NOT NULL) AS corrigidas " +
      'FROM redacao_lotes l JOIN redacao_turmas t ON t.id = l.turma_id WHERE l.ano = ? AND l.cancelado_em IS NULL ORDER BY l.bimestre, t.unidade, t.codigo'
    ).bind(ano).all()).results;
    return { ok: true, lotes };
  }),
  /* Folhas corrigidas e enviadas de um lote: notas, observação e marcações, para o espelho. */
  folhasDoLote: (env, loteId, ano) => protegido('folhasDoLote', async () => {
    if (!conferirAno(env, ano) || !idValido(loteId)) return recusa(400, 'Lote inválido.');
    const lote = await env.DB.prepare('SELECT l.id, l.bimestre, l.ano, t.unidade, t.serie, t.codigo FROM redacao_lotes l JOIN redacao_turmas t ON t.id = l.turma_id WHERE l.id = ? AND l.ano = ? AND l.cancelado_em IS NULL').bind(loteId, ano).first();
    if (!lote) return recusa(404, 'Lote não encontrado.');
    const folhas = (await env.DB.prepare(
      'SELECT p.pagina, p.aluno_ra AS ra, a.nome, p.angulo, p.invertida, c.c1, c.c2, c.c3, c.c4, c.c5, c.total, c.zero_motivo, c.c5_motivo, c.observacao, c.marcacoes ' +
      'FROM redacao_paginas p JOIN redacao_correcoes c ON c.lote_id = p.lote_id AND c.pagina = p.pagina LEFT JOIN redacao_alunos a ON a.ra = p.aluno_ra ' +
      "WHERE p.lote_id = ? AND p.situacao = 'aluno' AND c.condenada = 0 AND c.enviada_em IS NOT NULL ORDER BY p.pagina"
    ).bind(loteId).all()).results.map(f => { let m = []; try { m = JSON.parse(f.marcacoes || '[]'); } catch {} return { ...f, marcacoes: Array.isArray(m) ? m : [] }; });
    return { ok: true, lote, folhas };
  }),
  /* O PDF digitalizado do lote (o mesmo que o professor corrige). Devolve uma Response com o arquivo. */
  pdfDoLote: (env, loteId, ano) => protegido('pdfDoLote', async () => {
    if (!conferirAno(env, ano) || !idValido(loteId)) return recusa(400, 'Lote inválido.');
    const lote = await env.DB.prepare('SELECT r2_key FROM redacao_lotes WHERE id = ? AND ano = ? AND cancelado_em IS NULL').bind(loteId, ano).first();
    if (!lote) return recusa(404, 'Lote não encontrado.');
    const objeto = env.IMAGENS ? await env.IMAGENS.get(lote.r2_key) : null;
    if (!objeto) return recusa(404, 'PDF indisponível.');
    return new Response(objeto.body, { status: 200, headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  })
};
