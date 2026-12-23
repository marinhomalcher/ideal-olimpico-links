// Conteúdo da prova (pedido do Marinho em 17/12/2026; mockups mockup-conteudo-da-prova*.png aprovados no mesmo dia).
// Antes de cada prova, o professor marca até onde do livro do Poliedro vai cobrar (um ponto futuro: o que ele terá dado
// até a data da prova). A árvore de cada livro fica em atlas/conteudo-poliedro*.json (série → frente → capítulo → subtópico),
// e cada marcação guarda o item, a posição na sequência do livro ("ordem") e o rótulo para os relatórios.
// Por série e frente, vale o professor mais atrasado (menor ordem): nenhum aluno é cobrado no que a turma ainda não viu.
// O conteúdo só cresce ao longo do ano (pedido do Marinho em 17/12/2026): o que ele marcou num bimestre vira conteúdo dado
// e fica travado; no bimestre seguinte ele só marca daí para a frente. Depois que existe marcação num bimestre posterior,
// a do anterior não muda nem é apagada.
// Matemática desde 17/12/2026; as outras disciplinas entraram com os sumários de 22/12/2026. Ficam fora, por decisão do
// Marinho: Educação Física, Espanhol e Produção de Texto. Artes não existe na 2ª série: o livro dela vale na 3ª.
// Ainda não feito (combinado para depois): ligar ao formato da prova em Avaliações, travar o supervisor nos assuntos
// marcados e pintar o planejamento oficial (modelo de 2027) com o que cada professor marcou.
import { RedacaoError } from './redacao-cadastros.js';

const erro = (status, mensagem) => { throw new RedacaoError(status, mensagem); };
/* Frentes de cada livro, por série (as mesmas dos arquivos em atlas/; o teste confere). */
const AB12 = { 1: ['A', 'B'], 2: ['A', 'B'], 3: ['1', '2'] }, AB123 = { ...AB12, 3: ['1', '2', '3'] }, UNICA = { 1: ['U'], 2: ['U'], 3: ['U'] };
export const FRENTES = Object.freeze({
  'Artes': { 1: ['U'], 3: ['U'] },
  'Biologia': AB123, 'Filosofia': UNICA, 'Física': AB123, 'Geografia': AB12, 'História': AB12, 'Inglês': UNICA,
  'Literatura': { 1: ['B'], 2: ['B'], 3: ['U'] },
  'Matemática': { 1: ['A', 'B', 'C', 'D'], 2: ['A', 'B', 'C', 'D'], 3: ['1', '2', '3', '4'] },
  'Português': { 1: ['A'], 2: ['A'], 3: ['G', 'T'] },
  'Química': AB123, 'Sociologia': UNICA
});
export const DISCIPLINAS_CONTEUDO = Object.freeze(Object.keys(FRENTES));
const agora = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

function periodo(src, hojeSP) {
  const anoHoje = Number(hojeSP.slice(0, 4));
  const ano = Number(src.ano), bimestre = Number(src.bimestre);
  if (!Number.isInteger(ano) || ano < anoHoje - 1 || ano > anoHoje + 1) erro(400, 'Ano inválido.');
  if (![1, 2, 3, 4].includes(bimestre)) erro(400, 'Escolha o bimestre.');
  return { ano, bimestre };
}

// O que o professor já deu antes deste bimestre (o maior ponto marcado nos bimestres anteriores do mesmo ano) e se já
// existe marcação dele num bimestre posterior (aí este fica travado).
async function travas(env, usuarioId, ano, bimestre, disciplina, serie, frente) {
  const antes = await env.DB.prepare(
    'SELECT ordem, rotulo, bimestre FROM conteudo_marcacoes WHERE usuario_id = ? AND ano = ? AND bimestre < ? AND disciplina = ? AND serie = ? AND frente = ? ORDER BY ordem DESC LIMIT 1'
  ).bind(usuarioId, ano, bimestre, disciplina, serie, frente).first();
  const depois = await env.DB.prepare(
    'SELECT bimestre FROM conteudo_marcacoes WHERE usuario_id = ? AND ano = ? AND bimestre > ? AND disciplina = ? AND serie = ? AND frente = ? ORDER BY bimestre LIMIT 1'
  ).bind(usuarioId, ano, bimestre, disciplina, serie, frente).first();
  return { antes, depois };
}
/* Rotas do professor (e do supervisor, que também dá aula): GET, PUT e DELETE em /api/conteudo. */
export async function rotaConteudoProfessor(request, env, path, user, h) {
  if (path !== '/api/conteudo') return null;
  const url = new URL(request.url);
  const liberada = DISCIPLINAS_CONTEUDO.includes(user.disciplina);
  if (request.method === 'GET') {
    const { ano, bimestre } = periodo(Object.fromEntries(url.searchParams), h.hojeSP());
    if (!liberada) return { ok: true, liberada: false, disciplina: user.disciplina, ano, bimestre, minhas: [], outros: [] };
    const { results } = await env.DB.prepare(
      'SELECT m.usuario_id, u.nome, m.serie, m.frente, m.item, m.ordem, m.rotulo, m.atualizado_em FROM conteudo_marcacoes m JOIN usuarios u ON u.id = m.usuario_id ' +
      'WHERE m.ano = ? AND m.bimestre = ? AND m.disciplina = ? AND u.ativo = 1 ORDER BY m.serie, m.frente, m.ordem, u.nome COLLATE NOCASE'
    ).bind(ano, bimestre, user.disciplina).all();
    const series = (await env.DB.prepare('SELECT serie FROM professor_series WHERE usuario_id = ? ORDER BY serie').bind(user.id).all()).results.map(r => r.serie);
    // Por série e frente: o ponto já dado nos bimestres anteriores (travado) e se este bimestre já está travado por um posterior.
    const { results: outrosBim } = await env.DB.prepare(
      'SELECT serie, frente, bimestre, ordem, rotulo FROM conteudo_marcacoes WHERE usuario_id = ? AND ano = ? AND disciplina = ? AND bimestre <> ? ORDER BY bimestre'
    ).bind(user.id, ano, user.disciplina, bimestre).all();
    const anteriores = {}, travadas = {};
    for (const o of outrosBim) {
      const k = o.serie + '|' + o.frente;
      if (o.bimestre < bimestre && (!anteriores[k] || o.ordem > anteriores[k].ordem)) anteriores[k] = { ordem: o.ordem, rotulo: o.rotulo, bimestre: o.bimestre };
      if (o.bimestre > bimestre && !travadas[k]) travadas[k] = o.bimestre;
    }
    return { ok: true, liberada: true, disciplina: user.disciplina, ano, bimestre, series, anteriores, travadas,
      minhas: results.filter(r => r.usuario_id === user.id).map(({ usuario_id, nome, ...r }) => r),
      outros: results.filter(r => r.usuario_id !== user.id).map(({ usuario_id, ...r }) => r) };
  }
  if (!liberada) erro(403, 'Esta disciplina não marca o conteúdo da prova no ATLAS.');
  if (request.method === 'PUT') {
    const body = await h.readJson(request);
    const { ano, bimestre } = periodo(body, h.hojeSP());
    const serie = Number(body.serie), frente = String(body.frente || '');
    const frentes = FRENTES[user.disciplina][serie];
    if (!frentes) erro(400, 'Escolha a série.');
    if (!frentes.includes(frente)) erro(400, 'Escolha a frente.');
    const item = String(body.item || ''), ordem = Number(body.ordem), rotulo = String(body.rotulo || '').replace(/\s+/g, ' ').trim();
    if (!new RegExp('^' + serie + frente + '-\\d{2}(-\\d{1,2})?$').test(item)) erro(400, 'Item do livro inválido.');
    if (!Number.isInteger(ordem) || ordem < 1 || ordem > 999) erro(400, 'Posição no livro inválida.');
    if (!rotulo || rotulo.length > 300) erro(400, 'Descrição do item inválida.');
    const t = await travas(env, user.id, ano, bimestre, user.disciplina, serie, frente);
    if (t.depois) erro(409, 'Este bimestre já fechou: você já marcou o ' + t.depois.bimestre + 'º bimestre desta frente. O conteúdo dado não muda mais.');
    if (t.antes && ordem <= t.antes.ordem) erro(409, 'Até ' + t.antes.rotulo + ' já é conteúdo dado (' + t.antes.bimestre + 'º bimestre). Marque um ponto mais adiante no livro.');
    await env.DB.prepare(
      'INSERT INTO conteudo_marcacoes (usuario_id, ano, bimestre, disciplina, serie, frente, item, ordem, rotulo, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(usuario_id, ano, bimestre, disciplina, serie, frente) DO UPDATE SET item = excluded.item, ordem = excluded.ordem, rotulo = excluded.rotulo, atualizado_em = excluded.atualizado_em'
    ).bind(user.id, ano, bimestre, user.disciplina, serie, frente, item, ordem, rotulo, agora()).run();
    await h.registrar(env, 'conteudo_marcado', { ano, bimestre, serie, frente, item, ordem }, user.id);
    return { ok: true };
  }
  if (request.method === 'DELETE') {
    const { ano, bimestre } = periodo(Object.fromEntries(url.searchParams), h.hojeSP());
    const serie = Number(url.searchParams.get('serie')), frente = String(url.searchParams.get('frente') || '');
    if (!FRENTES[user.disciplina][serie]?.includes(frente)) erro(400, 'Escolha a série e a frente.');
    const t = await travas(env, user.id, ano, bimestre, user.disciplina, serie, frente);
    if (t.depois) erro(409, 'Este bimestre já fechou: você já marcou o ' + t.depois.bimestre + 'º bimestre desta frente. O conteúdo dado não muda mais.');
    await env.DB.prepare('DELETE FROM conteudo_marcacoes WHERE usuario_id = ? AND ano = ? AND bimestre = ? AND disciplina = ? AND serie = ? AND frente = ?')
      .bind(user.id, ano, bimestre, user.disciplina, serie, frente).run();
    await h.registrar(env, 'conteudo_limpo', { ano, bimestre, serie, frente }, user.id);
    return { ok: true };
  }
  erro(405, 'Método não permitido.');
}

/* ADM: todas as marcações do bimestre (para o Excel), com os professores da disciplina e as séries de cada um. */
export async function rotaConteudoAdm(request, env, path, h) {
  if (path !== '/api/adm/conteudo') return null;
  if (request.method !== 'GET') erro(405, 'Método não permitido.');
  const url = new URL(request.url);
  const { ano, bimestre } = periodo(Object.fromEntries(url.searchParams), h.hojeSP());
  const { results: marcacoes } = await env.DB.prepare(
    'SELECT m.usuario_id, u.nome, u.email, m.disciplina, m.serie, m.frente, m.item, m.ordem, m.rotulo, m.atualizado_em FROM conteudo_marcacoes m JOIN usuarios u ON u.id = m.usuario_id ' +
    'WHERE m.ano = ? AND m.bimestre = ? ORDER BY m.disciplina, m.serie, m.frente, m.ordem, u.nome COLLATE NOCASE'
  ).bind(ano, bimestre).all();
  const lista = DISCIPLINAS_CONTEUDO.map(() => '?').join(',');
  const { results: professores } = await env.DB.prepare(
    "SELECT u.id, u.nome, u.email, u.disciplina, (SELECT group_concat(ps.serie) FROM professor_series ps WHERE ps.usuario_id = u.id) AS series FROM usuarios u " +
    "WHERE u.ativo = 1 AND u.papel IN ('professor','supervisor') AND u.disciplina IN (" + lista + ") ORDER BY u.nome COLLATE NOCASE"
  ).bind(...DISCIPLINAS_CONTEUDO).all();
  return { ok: true, ano, bimestre, disciplinas: DISCIPLINAS_CONTEUDO, marcacoes,
    professores: professores.map(p => ({ ...p, series: p.series ? String(p.series).split(',').map(Number).sort() : [] })) };
}
