// Disponibilidade do professor para o ano letivo (23/12/2026, pedido do Marinho; desenho aprovado em 22/12/2026).
// É a única tela do professor aberta no recesso: a entrada dela é à parte (area=disponibilidade no login e na sessão) e
// não abre nenhuma outra rota. O professor marca os horários em que pode dar aula, de manhã e à tarde, e o intervalo.
import { retrato, ANO_HORARIOS } from './horarios.js';
import { RedacaoError } from './redacao-cadastros.js';

const erro = (status, mensagem) => { throw new RedacaoError(status, mensagem); };
export const AREA_DISPONIBILIDADE = 'disponibilidade';

/* Cada horário guarda a unidade em que o professor pode dar aula: "0" = não pode; B, A ou C = BC, AM ou CN (pedido do
   Marinho, 23/12/2026). Como é uma letra só, o mesmo horário nunca fica em duas unidades. "1" = envio antigo, sem unidade. */
const UNIDADE_DA_LETRA = Object.freeze({ B: 'BC', A: 'AM', C: 'CN' });
export const unidadesMarcadas = h => [...new Set([...h.m, ...h.t].join(''))].map(x => UNIDADE_DA_LETRA[x]).filter(Boolean).sort();

/* Intervalos da manhã: 0 = 9h, 1 = 9h45, 2 = 10h30. Travas do Marinho (22/12/2026): só Fundamental escolhe entre os dois
   primeiros; só 1ª e 2ª séries, 9h45; só Convênio (3ª série), 10h30. Turmas de mais de um tipo, ou nenhuma lançada: os três. */
export function intervalosDe(turmas) {
  const tipos = [...new Set(turmas.map(t => t.segmento === 'EF2' ? 'ef' : t.serie === 3 ? 'conv' : 'em'))];
  const tipo = !tipos.length ? 'nenhum' : tipos.length > 1 ? 'varios' : tipos[0];
  return { tipo, livres: { ef: [0, 1], em: [1], conv: [2] }[tipo] || [0, 1, 2] };
}

export function lerDisponibilidade(b, livres) {
  const intervalo = b.intervalo, h = b.horarios || {};
  if (!Number.isInteger(intervalo) || !livres.includes(intervalo)) erro(400, 'Escolha um dos intervalos liberados para você.');
  const turno = (v, aulas) => Array.isArray(v) && v.length === 5 && v.every(d => typeof d === 'string' && d.length === aulas && /^[0BAC]+$/.test(d));
  if (!turno(h.m, 8) || !turno(h.t, 5)) erro(400, 'Horários inválidos. Atualize a página e tente de novo.');
  const horarios = { m: h.m, t: h.t };
  if (!contar(horarios)) erro(400, 'Marque pelo menos um horário em que você pode dar aula.');
  const obs = String(b.obs ?? '').replace(/\s+/g, ' ').trim();
  if (obs.length > 200) erro(400, 'O aviso tem no máximo 200 letras.');
  return { intervalo, horarios, obs };
}
export const contar = h => [...h.m, ...h.t].join('').replaceAll('0', '').length;

const publica = r => r && { intervalo: r.intervalo, horarios: JSON.parse(r.horarios), obs: r.obs, enviado_em: r.enviado_em };

/* Professor: ver e enviar a própria. */
export async function rotaDisponibilidade(request, env, h) {
  const sessao = await h.sessaoAtual(request, env, 'usuario');
  // As mesmas pessoas da aba Horários do ADM: quem tem disciplina (também Ciências e laboratórios) ou corrige redação.
  const u = await env.DB.prepare(
    "SELECT id, nome, digitador, (disciplina IS NOT NULL OR EXISTS (SELECT 1 FROM redacao_equipe e WHERE e.usuario_id = usuarios.id AND e.professor = 1 AND e.ativo = 1)) AS professor " +
    "FROM usuarios WHERE id = ? AND ativo = 1 AND papel IN ('professor','supervisor') AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))").bind(sessao.usuario_id).first();
  if (!u) erro(401, 'Acesso desativado. Entre novamente.');
  if (u.digitador === 1 || !u.professor) erro(403, 'Esta tela é só para professores. Fale com a sua coordenação.');
  const turmas = (await env.DB.prepare('SELECT DISTINCT t.unidade, t.segmento, t.serie FROM horario_aulas a JOIN horario_turmas t ON t.id = a.turma_id WHERE a.usuario_id = ? AND t.ano = ?')
    .bind(u.id, ANO_HORARIOS).all()).results;
  const { tipo, livres } = intervalosDe(turmas);
  if (request.method === 'PUT') {
    const d = lerDisponibilidade(await h.readJson(request), livres);
    await env.DB.prepare('INSERT INTO disponibilidades (usuario_id, ano, intervalo, horarios, obs, enviado_em) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (usuario_id, ano) DO UPDATE SET intervalo = excluded.intervalo, horarios = excluded.horarios, obs = excluded.obs, enviado_em = excluded.enviado_em')
      .bind(u.id, ANO_HORARIOS, d.intervalo, JSON.stringify(d.horarios), d.obs, new Date().toISOString()).run();
    await h.registrar(env, 'disponibilidade_enviada', { ano: ANO_HORARIOS, intervalo: d.intervalo, horarios: d.horarios }, u.id);
  } else if (request.method !== 'GET') erro(405, 'Operação indisponível.');
  const minha = await env.DB.prepare('SELECT intervalo, horarios, obs, enviado_em FROM disponibilidades WHERE usuario_id = ? AND ano = ?').bind(u.id, ANO_HORARIOS).first();
  return { ok: true, ano: ANO_HORARIOS, tipo, livres, unidades: [...new Set(turmas.map(t => t.unidade))].sort(), enviada: publica(minha) };
}

/* ADM: quem já enviou, quem falta e o que cada um marcou. unidades = as turmas lançadas pela coordenação; marcadas = as
   que o professor escolheu nos horários. */
export async function rotaDisponibilidadeAdm(request, env, path) {
  if (path !== '/api/adm/horarios/disponibilidade') return null;
  if (request.method !== 'GET') erro(405, 'Operação indisponível.');
  const { professores, turmas } = await retrato(env), porTurma = new Map(turmas.map(t => [t.id, t]));
  const linhas = (await env.DB.prepare('SELECT usuario_id, intervalo, horarios, obs, enviado_em FROM disponibilidades WHERE ano = ?').bind(ANO_HORARIOS).all()).results;
  const de = new Map(linhas.map(l => [l.usuario_id, publica(l)]));
  return { ok: true, ano: ANO_HORARIOS, professores: professores.map(p => ({ id: p.id, nome: p.nome, disciplina: [p.disciplina, ...p.tambem].join(' e '),
    unidades: [...new Set(p.aulas.map(a => porTurma.get(a.turma_id).unidade))].sort(), enviada: de.get(p.id) || null, marcadas: de.has(p.id) ? unidadesMarcadas(de.get(p.id).horarios) : [] })) };
}
