// Área da Coordenação (22/12/2026, pedido do Marinho): o coordenador vê e inclui professores, liga cada um às suas
// turmas e define as aulas por semana. Usa as mesmas tabelas da aba Horários do ADM: o que ele lança aparece lá.
// Também cria, altera e desativa turmas, como o ADM (pedido do Marinho em 22/12/2026: "as mesmas informações minhas").
// Cada coordenador só mexe nas próprias turmas; as aulas do professor nas outras aparecem só como total.
// O que conta na CH é decidido aqui no servidor (contaNaCh, em horarios.js) e nunca vai para a tela do coordenador
// (pedido do Marinho em 22/12/2026). A CH não muda aqui: continua mudando só quando o ADM confirma na aba Horários.
import { retrato, conferirAulas, lerTurma, criarTurma, alterarTurma, contaNaCh } from './horarios.js';
import { salvarPessoa } from './pessoas.js';
import { RedacaoError } from './redacao-cadastros.js';

const erro = (status, mensagem, extra) => { const e = new RedacaoError(status, mensagem); if (extra) e.extra = extra; throw e; };

/* MED, MIL, REG, EIXO (convênio, coordenação própria: 22/12/2026) ou '' (ex.: 3U). A mesma regra do filtro da aba Horários (admin-horarios.html). */
export const tipoDaTurma = c => /MED/.test(c) ? 'MED' : /MIL|AFA|ITA|IME/.test(c) ? 'MIL' : /EIXO/.test(c) ? 'EIXO' : /^\d(EF|EM)/.test(c) ? 'REG' : '';
/* Turma sem tipo (3U) é de quem cuida de MED ou MIL; a coordenação só de REG não a vê (decisão do Marinho em 22/12/2026). */
export function turmaDaCoordenacao(t, linhas) {
  const tipo = tipoDaTurma(t.codigo);
  /* Só em BC: a 9MIL é do Fundamental, mas é da coordenação do MIL do Médio (Marcilene), que a cadastra, e a coordenação do
     Fundamental não a vê. Nas outras unidades nada muda (pedido do Marinho em 22/12/2026). Não conta na CH (contaNaCh, em horarios.js). */
  if (t.unidade === 'BC' && t.segmento === 'EF2' && tipo === 'MIL')
    return linhas.some(c => c.unidade === 'BC' && c.segmento === 'EM' && c.turmas.includes('MIL'));
  return linhas.some(c => c.unidade === t.unidade && c.segmento === t.segmento && Number.parseInt(c.serie, 10) === t.serie &&
    (!c.turmas.length || (tipo ? c.turmas.includes(tipo) : c.turmas.includes('MED') || c.turmas.includes('MIL'))));
}

export async function ehCoordenador(env, usuarioId, email = '') {
  return !!await env.DB.prepare(
    "SELECT 1 AS ok FROM coordenadores c JOIN usuarios u ON u.id = c.usuario_id WHERE u.ativo = 1 AND (u.id = ? OR u.email = ? COLLATE NOCASE) " +
    "AND (u.acesso_ate IS NULL OR u.acesso_ate >= date('now','-3 hours')) LIMIT 1").bind(usuarioId || 0, email || '').first();
}

async function painel(env, eu) {
  const r = await retrato(env);
  const todas = r.turmas.filter(t => turmaDaCoordenacao(t, eu.linhas)), turmas = todas.filter(t => t.ativa);
  const minhas = new Set(turmas.map(t => t.id));
  const emails = new Map((await env.DB.prepare('SELECT id, email FROM usuarios').all()).results.map(u => [u.id, u.email]));
  const professores = r.professores.map(p => {
    const aulas = p.aulas.filter(a => minhas.has(a.turma_id));
    return { id: p.id, nome: p.nome, email: emails.get(p.id), disciplina: p.disciplina, tambem: p.tambem, aulas, total: p.total, outras: p.total - aulas.reduce((s, a) => s + a.aulas, 0) };
  });
  const semCh = ({ conta_ch, ...t }) => t;
  return { ok: true, usuario: { id: eu.id, nome: eu.nome }, coordenacao: eu.linhas, ano: r.ano, turmas: turmas.map(semCh), desativadas: todas.filter(t => !t.ativa).map(semCh), professores };
}

/* [{ turma_id, materia, aulas }] conferido: só turmas dele, matéria da turma, dentro do máximo e sem repetir. */
function lerAulas(lista, turmas) {
  if (!Array.isArray(lista) || lista.length > 200) erro(400, 'Aulas inválidas.');
  const porId = new Map(turmas.map(t => [t.id, t])), vistos = new Set();
  return lista.map(a => {
    const t = porId.get(Number(a?.turma_id)), materia = String(a?.materia || ''), n = Number(a?.aulas);
    if (!t) erro(403, 'Esta turma não é da sua coordenação.');
    conferirAulas(t, materia, n);
    const k = t.id + '|' + materia;
    if (vistos.has(k)) erro(400, 'A disciplina ' + materia + ' está repetida em ' + t.codigo + '.');
    vistos.add(k);
    return { turma_id: t.id, materia, aulas: n };
  });
}
/* Troca as aulas do professor nas turmas deste coordenador; as das outras turmas não são tocadas. */
async function gravarAulas(env, usuarioId, aulas, turmas) {
  const ids = turmas.map(t => t.id);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM horario_aulas WHERE usuario_id = ? AND turma_id IN (${ids.map(() => '?').join(',')})`).bind(usuarioId, ...ids),
    ...aulas.map(a => env.DB.prepare('INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, ?, ?)').bind(usuarioId, a.turma_id, a.materia, a.aulas))
  ]);
}

export async function rotaCoordenacao(request, env, path, h) {
  const sessao = await h.sessaoAtual(request, env, 'usuario');
  const u = await env.DB.prepare(
    "SELECT id, nome, email FROM usuarios WHERE id = ? AND ativo = 1 AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))").bind(sessao.usuario_id).first();
  if (!u) erro(401, 'Acesso desativado. Entre novamente.');
  const linhas = (await env.DB.prepare('SELECT unidade, segmento, serie, turmas FROM coordenadores WHERE usuario_id = ? ORDER BY unidade, segmento, serie').bind(u.id).all())
    .results.map(c => ({ ...c, turmas: c.turmas ? c.turmas.split(',') : [] }));
  if (!linhas.length) erro(403, 'Seu cadastro não é de Coordenação. Fale com o ADM do ATLAS.');
  const eu = { ...u, linhas };

  if (path === '/api/coordenacao' && request.method === 'GET') return await painel(env, eu);

  if (path === '/api/coordenacao/aulas' && request.method === 'PUT') {
    const b = await h.readJson(request), atual = await painel(env, eu);
    const p = atual.professores.find(x => x.id === Number(b.usuario_id));
    if (!p) erro(404, 'Professor não encontrado.');
    const aulas = lerAulas(b.aulas, atual.turmas);
    if (atual.turmas.length) await gravarAulas(env, p.id, aulas, atual.turmas);
    await h.registrar(env, 'coordenacao_aulas', { usuario_id: p.id, antes: p.aulas, aulas }, u.id);
    return await painel(env, eu);
  }

  if (path === '/api/coordenacao/turmas' && request.method === 'POST') {
    const t = lerTurma(await h.readJson(request));
    if (!turmaDaCoordenacao(t, linhas)) erro(403, 'A turma ' + t.codigo + ' não é da sua coordenação. Confira a unidade, a série e o tipo (MED, MIL, regular ou EIXO).');
    t.conta_ch = contaNaCh(t.segmento, t.codigo) ? 1 : 0;
    await criarTurma(env, t);
    await h.registrar(env, 'coordenacao_turma_criada', { turma: t }, u.id);
    return await painel(env, eu);
  }
  const m = path.match(/^\/api\/coordenacao\/turmas\/(\d+)$/);
  if (m && request.method === 'PUT') {
    const b = await h.readJson(request), atual = await painel(env, eu), id = Number(m[1]);
    const t = [...atual.turmas, ...atual.desativadas].find(x => x.id === id);
    if (!t) erro(403, 'Esta turma não é da sua coordenação.');
    await h.registrar(env, 'coordenacao_turma_alterada', await alterarTurma(env, id, { ativa: b.ativa }), u.id);
    return await painel(env, eu);
  }

  if (path === '/api/coordenacao/professores' && request.method === 'POST') {
    const b = await h.readJson(request), atual = await painel(env, eu);
    const nome = h.limparNome(b.nome), email = h.limparEmail(b.email), disciplina = String(b.disciplina || '');
    if (disciplina !== 'Redação' && !h.DISCIPLINAS.includes(disciplina)) erro(400, 'Escolha a disciplina.');
    const aulas = lerAulas(b.aulas, atual.turmas);   // tudo conferido antes de criar o cadastro
    const existe = await env.DB.prepare('SELECT id, ativo FROM usuarios WHERE email = ? COLLATE NOCASE').bind(email).first();
    if (existe) {
      const p = atual.professores.find(x => x.id === existe.id);
      if (p) erro(409, p.nome + ' já está no ATLAS, em ' + p.disciplina + '.', { existente: p.id });
      erro(409, existe.ativo ? 'Este e-mail já é de alguém que não é professor no ATLAS. Fale com o ADM.' : 'Este e-mail é de um cadastro desativado. Fale com o ADM.');
    }
    // Só nome, e-mail e disciplina: nenhuma outra função pode ser dada por aqui.
    const id = await salvarPessoa(env, null, { nome, email,
      ...(disciplina === 'Redação' ? { redacao: { professor: { turmas: [] } } } : { banco: { tipo: 'professor', disciplina } }) },
    { ...h, sessao: { email: u.email } });
    if (aulas.length) await gravarAulas(env, id, aulas, atual.turmas);
    await h.registrar(env, 'coordenacao_professor_incluido', { id, nome, disciplina, aulas }, u.id);
    return { ...await painel(env, eu), incluido: id };
  }
  erro(404, 'Rota não encontrada.');
}
