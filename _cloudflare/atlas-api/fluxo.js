// Fluxo de preparo das provas (28/12/2026, regras do Marinho). Aba "Fluxo de preparo" em Avaliações bimestrais.
// Etapas: el = professor elabora, ap = professores aprovam, di = diagramador, gr = gráfica imprime. As contas andam de trás para a
// frente: a prova vai às unidades na segunda-feira da semana dela e tudo tem de estar impresso antes.
// - Quem elabora conta sábado e domingo; as outras etapas, só dias úteis. Dia marcado em dias_nao_uteis não conta para ninguém.
// - 2ª chamada: sem aprovação dos professores e sem distribuição; a coordenação imprime, até a véspera da prova.
// - provas.fluxo guarda {"d":{dias},"g":{folga depois da etapa}}; vazio = padrão do tipo. A tela (atlas/atlas-fluxo.js) faz a mesma conta.
import { RedacaoError } from './redacao-cadastros.js';
import { diasNaoUteis, ehDiaUtil, prazoEmDiasUteis } from './diasuteis.js';

export const ETAPAS = Object.freeze(['el', 'ap', 'di', 'gr']);
const ZERO = { el: 0, ap: 0, di: 0, gr: 0 }, MAX_DIAS = 20;
const erro = (s, m) => { throw new RedacaoError(s, m); };
const somar = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const semana = iso => new Date(iso + 'T00:00:00Z').getUTCDay();

export function padraoDoFluxo(p) {
  if (Number(p.chamada) === 2) return { d: { el: 5, ap: 5, di: 5, gr: 5 }, g: { ...ZERO, el: 2 } };
  return { d: p.formato === 'SEMANAL' ? { el: 2, ap: 3, di: 4, gr: 3 } : { el: 5, ap: 5, di: 5, gr: 5 }, g: { ...ZERO } };
}
export function fluxoDaProva(p) {
  const f = padraoDoFluxo(p); let g = null; try { g = JSON.parse(p.fluxo || 'null'); } catch { /* fica o padrão */ }
  if (g) for (const c of ['d', 'g']) for (const k of ETAPAS) if (Number.isInteger(g[c]?.[k])) f[c][k] = g[c][k];
  return f;
}
export function planoDaProva(p, naoUteis) {
  const f = fluxoDaProva(p), segunda = Number(p.chamada) === 2, conta = (k, d) => k === 'el' ? !naoUteis.has(d) : ehDiaUtil(d, naoUteis);
  const vai = segunda ? null : somar(p.aplicacao, -((semana(p.aplicacao) + 6) % 7)), etapas = {};
  let t = vai || p.aplicacao;
  for (const k of ['gr', 'di', 'ap', 'el']) {
    if (k === 'ap' && segunda) continue;
    let folga = f.g[k], n = f.d[k], fim = null;
    while (folga > 0) { t = somar(t, -1); if (conta(k, t)) folga--; }
    while (n > 0) { t = somar(t, -1); if (conta(k, t)) { fim ??= t; n--; } }
    etapas[k] = [t, fim];
  }
  return { vai, etapas };
}
/* Prazo dos professores: o fim da aprovação no fluxo (23h59 de Belém). Se o professor revisor enviar em cima da hora ou atrasado,
   vale o número de dias úteis da etapa contado do envio: ninguém recebe menos tempo do que o combinado. */
export async function prazoDosProfessores(env, prova, instante) {
  const naoUteis = await diasNaoUteis(env), p = await env.DB.prepare('SELECT * FROM provas WHERE id = ?').bind(prova.id).first();
  const doFluxo = somar(planoDaProva(p, naoUteis).etapas.ap[1], 1) + 'T02:59:00Z', minimo = prazoEmDiasUteis(instante, fluxoDaProva(p).d.ap, naoUteis);
  return doFluxo > minimo ? doFluxo : minimo;
}

/* PUT /api/adm/provas/fluxo  { itens: [{ ids: [1, 2], d: {el,ap,di,gr}, g: {el,ap,di,gr} }] }: tudo ou nada. */
export async function salvarFluxo(env, corpo, h) {
  const itens = Array.isArray(corpo?.itens) ? corpo.itens : []; if (!itens.length || itens.length > 100) erro(400, 'Nada para salvar.');
  const ops = [], ids = [];
  for (const it of itens) {
    const f = { d: {}, g: {} };
    for (const k of ETAPAS) {
      const d = it?.d?.[k], g = it?.g?.[k];
      if (!Number.isInteger(d) || d < 1 || d > MAX_DIAS) erro(400, 'Cada etapa tem de 1 a ' + MAX_DIAS + ' dias.');
      if (!Number.isInteger(g) || g < 0 || g > MAX_DIAS) erro(400, 'A folga vai de 0 a ' + MAX_DIAS + ' dias.');
      f.d[k] = d; f.g[k] = g;
    }
    if (!Array.isArray(it.ids) || !it.ids.length || it.ids.length > 10 || !it.ids.every(Number.isInteger)) erro(400, 'Prova inválida.');
    for (const id of it.ids) { ids.push(id); ops.push(env.DB.prepare('UPDATE provas SET fluxo = ? WHERE id = ?').bind(JSON.stringify(f), id)); }
  }
  const { results } = await env.DB.prepare('SELECT id FROM provas WHERE id IN (' + ids.map(() => '?').join(',') + ')').bind(...ids).all();
  if (results.length !== new Set(ids).size) erro(409, 'Uma das provas não existe mais. Atualize a página.');
  await env.DB.batch(ops);
  await h.registrar(env, 'fluxo_salvo', { adm: h.sessao.email, provas: ids });
  return { ok: true, salvas: ids.length };
}
