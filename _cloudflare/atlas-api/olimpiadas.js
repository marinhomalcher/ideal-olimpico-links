// Catálogo do Portal das Olimpíadas (etapa 1 da saída do Google, 13/12/2026).
// Substitui as abas GRUPOS_PORTAL, OLIMPIADAS, COMPETICOES e ELEGIVEIS da planilha do Apps Script, com as mesmas
// regras (Código.js do Apps Script: normalizarCompeticao_, valorEfetivo_, validarCompeticaoSerie, getOpcoesLiteratura,
// nivelPorGrupo_, faixaLiteratura_, serieRank_). Diferença: os elegíveis são conferidos pelo RA, não pelo nome.
// Rotas: /api/adm/olimpiadas* (ADM do portal das Olimpíadas), /api/portal/catalogo (público, só leitura) e
// /api/portal/catalogo/validar e /literatura (servidor a servidor, com o segredo do portal; usadas nas próximas etapas).
import { RedacaoError } from './redacao-cadastros.js';
import { conquistasAdm } from './portal-resultados.js';

const erro = (status, mensagem) => { throw new RedacaoError(status, mensagem); };
const SITUACOES = ['AUTO', 'ABERTA', 'ENCERRADA', 'EM BREVE'];
const SERIES = ['1º ano', '2º ano', '3º ano', '4º ano', '5º ano', '6º ano', '7º ano', '8º ano', '9º ano', '1ª série', '2ª série', '3ª série'];

const semAcento = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = s => semAcento(s).trim().toUpperCase();
const texto = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const textoLongo = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);

/* Série do aluno (texto da planilha da escola) → 1 a 12; o mesmo mapa do Apps Script, aceitando também "6º ANO", "1ª SÉRIE EM". */
export function serieRank(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number' && Number.isFinite(v)) { const n = Math.trunc(v); return n >= 1 && n <= 12 ? n : null; }
  const s = norm(v).replace(/[ªº°]/g, '').replace(/\s+/g, '').replace(/\.$/, '');
  let m = /^(\d{1,2})(EF|ANO|ANOEF|ANOS)?$/.exec(s);
  if (m) { const n = Number(m[1]); return n >= 1 && n <= 9 ? n : null; }
  m = /^([123])(EM|SERIE|SERIEEM)$/.exec(s);
  if (m) return 9 + Number(m[1]);
  return null;
}
export const nomeSerie = n => (Number.isInteger(n) && n >= 1 && n <= 12 ? SERIES[n - 1] : '');

/* Data AAAA-MM-DD (aceita DD/MM/AAAA); vazio vira null. */
function data(v, campo) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) { const b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (b) m = [s, b[3], b[2].padStart(2, '0'), b[1].padStart(2, '0')]; }
  if (!m) erro(400, campo + ': use a data no formato DD/MM/AAAA.');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || +m[1] < 2026 || +m[1] > 2100) erro(400, campo + ': data inválida.');
  return `${m[1]}-${m[2]}-${m[3]}`;
}
const br = iso => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
function inteiro(v, min, max, campo) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) erro(400, `${campo}: use um número de ${min} a ${max}.`);
  return n;
}
function valorReais(v, campo) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n > 99999.99 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-7) erro(400, campo + ': informe um valor entre R$ 0,01 e R$ 99.999,99.');
  return Math.round(n * 100) / 100;
}
const simNao = v => (v === true || v === 1 || v === '1' || norm(v) === 'SIM' ? 1 : 0);
function id(v, campo, max) {
  const s = norm(v).replace(/\s+/g, '-');
  if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(s) || s.length < 2 || s.length > max) erro(400, `${campo}: use letras, números, ponto ou hífen (2 a ${max}).`);
  return s;
}

/* Código montado (grupo + sigla, olimpíada + ano + fase + categoria): "2ª fase" vira "2A-FASE". */
const codigoAuto = (partes, max) => id(semAcento(partes.filter(Boolean).join('-')).toUpperCase().replace(/ª/g, 'A').replace(/º/g, 'O').replace(/[^A-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, max), 'Código', max);

/* Horário de Belém (UTC−3, sem horário de verão). O teste fixa a hora com ATLAS_AGORA_TESTE (ISO). */
function agoraMs(env) {
  const t = env && env.ATLAS_AGORA_TESTE;
  if (t && !Number.isNaN(Date.parse(t))) return Date.parse(t);
  return Date.now();
}
const inicioDoDia = iso => Date.parse(iso + 'T00:00:00-03:00');
const fechamento21h = iso => Date.parse(iso + 'T21:00:00-03:00');
const hojeBelem = ms => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);

/* Situação no portal: a regra do Apps Script (V2.27). A manual vence, mas passou das 21h do prazo, encerra sempre. */
export function situacao(c, ms) {
  const fecha = c.prazo_oficial ? fechamento21h(c.prazo_oficial) : null;
  const abre = c.abertura ? inicioDoDia(c.abertura) : null;
  let status;
  if (c.situacao && c.situacao !== 'AUTO') status = c.situacao;
  else if (abre !== null && ms < abre) status = 'EM BREVE';
  else if (fecha !== null && ms >= fecha) status = 'ENCERRADA';
  else if (fecha !== null || abre !== null) status = 'ABERTA';
  else status = 'EM BREVE';
  if (fecha !== null && ms >= fecha) status = 'ENCERRADA';
  return status;
}
/* Some da área do aluno no dia seguinte à prova (o Apps Script fazia o mesmo com a DATA_REFERÊNCIA). */
const visivelHoje = (c, ms) => !c.data_prova || hojeBelem(ms) <= c.data_prova;
const valorEfetivo = (c, grupo) => (c.valor > 0 ? c.valor : grupo && grupo.valor_padrao > 0 ? grupo.valor_padrao : 0);

/* Nível pela série (tabelas do Apps Script). */
export function nivelPorGrupo(grupoId, serie, sigla) {
  const o = norm(sigla);
  const faixa = (pares) => { for (const [a, b, nome] of pares) if (serie >= a && serie <= b) return nome; return ''; };
  if (grupoId === 'SELETA') {
    if (o.includes('OBNE')) return faixa([[8, 9, '8º e 9º anos'], [10, 12, 'Nível Médio']]);
    return faixa([[4, 5, 'Nível Júnior'], [6, 7, 'Nível 1'], [8, 9, 'Nível 2'], [10, 12, 'Nível 3']]);
  }
  if (grupoId === 'LIGMAT') return faixa([[6, 7, 'Nível 1'], [8, 9, 'Nível 2'], [10, 12, 'Nível 3']]);
  if (grupoId === 'MANDACARU') return faixa([[4, 5, 'Cajuína'], [6, 7, 'Luiz Gonzaga'], [8, 9, 'Zumbi dos Palmares'], [10, 12, 'Lampião']]);
  if (grupoId === 'OBF') return faixa([[6, 7, 'Júnior'], [8, 9, 'Nível I'], [10, 11, 'Nível II'], [12, 12, 'Nível III']]);
  return '';
}
export function faixaLiteratura(categoria) {
  const c = norm(categoria);
  if (c === 'CANDURA') return { min: 0, max: 9 };
  if (c === 'MIRIM') return { min: 10, max: 12 };
  if (c === 'JUNIOR') return { min: 13, max: 16 };
  return { min: null, max: null };
}
const ORDEM_CATEGORIA = { CANDURA: 1, MIRIM: 2, JUNIOR: 3, SENIOR: 4, CINEMA: 5, OURO: 6, PENSAMENTO: 7, POESIA: 8, POP: 9, INTERPRETACAO: 10, INGLES: 11, ESPANHOL: 12 };
/* Idade em anos completos numa data AAAA-MM-DD (nascimento DD/MM/AAAA, como no cadastro de alunos). */
export function idadeEm(nascimento, refIso) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(nascimento || '');
  if (!m || !refIso) return null;
  const [a, mes, d] = refIso.split('-').map(Number);
  let n = a - Number(m[3]);
  if (mes < Number(m[2]) || (mes === Number(m[2]) && d < Number(m[1]))) n--;
  return n >= 0 && n < 120 ? n : null;
}

/* ---------- leitura ---------- */
async function carregar(env) {
  const [g, o, c] = await Promise.all([
    env.DB.prepare('SELECT * FROM olimp_grupos ORDER BY ordem, id').all(),
    env.DB.prepare('SELECT * FROM olimp_olimpiadas ORDER BY grupo_id, ordem, nome COLLATE NOCASE').all(),
    env.DB.prepare('SELECT c.*, (SELECT COUNT(*) FROM olimp_elegiveis e WHERE e.competicao_id = c.id) AS elegiveis FROM olimp_competicoes c ORDER BY c.ano DESC, c.olimpiada_id, c.nome COLLATE NOCASE').all()
  ]);
  return { grupos: g.results, olimpiadas: o.results, competicoes: c.results };
}
/* Formato que o portal já entende (o mesmo publicComp_ do Apps Script, mais sigla e nome completo). */
function paraPortal(c, olimp, grupo, ms) {
  const status = situacao(c, ms);
  const valor = valorEfetivo(c, grupo);
  return { id: c.id, grupoId: grupo.id, olimpiadaId: olimp.id, organizadora: grupo.nome, olimpiada: olimp.sigla, sigla: olimp.sigla, nomeCompleto: olimp.nome,
    competicao: c.nome, categoria: c.categoria, edicao: c.edicao, ano: String(c.ano), fase: c.fase, obraTema: c.obra_tema, autoria: c.autoria,
    dataReferencia: br(c.data_prova), prazoOficial: c.prazo_oficial ? br(c.prazo_oficial) + ' 21:00' : '', fechamentoInterno: c.prazo_oficial ? br(c.prazo_oficial) + ' 21:00' : '',
    valor, status, permiteInscricao: status === 'ABERTA', valorPendente: !(valor > 0), tipoInscricao: c.equipe ? 'EQUIPE' : 'INDIVIDUAL',
    exigeClassificacao: !!c.exige_classificacao, observacoes: c.observacoes };
}
/* Catálogo visível no portal: grupos exibidos, olimpíadas exibidas, competições não retiradas e com prova ainda por vir. */
export async function catalogoPublico(env) {
  const ms = agoraMs(env);
  const [grupos, olimpiadas, competicoes] = await Promise.all([
    env.DB.prepare('SELECT id, nome, subtitulo, filtro, ordem, valor_padrao FROM olimp_grupos WHERE exibir = 1 ORDER BY ordem, id').all(),
    env.DB.prepare('SELECT o.id, o.grupo_id, o.sigla, o.nome FROM olimp_olimpiadas o JOIN olimp_grupos g ON g.id = o.grupo_id WHERE o.exibir = 1 AND g.exibir = 1').all(),
    env.DB.prepare(`SELECT c.* FROM olimp_competicoes c
      JOIN olimp_olimpiadas o ON o.id = c.olimpiada_id JOIN olimp_grupos g ON g.id = o.grupo_id
      WHERE c.retirada_em IS NULL AND o.exibir = 1 AND g.exibir = 1 AND (c.data_prova IS NULL OR c.data_prova >= ?)`).bind(hojeBelem(ms)).all()
  ]);
  const gMap = new Map(grupos.results.map(g => [g.id, g]));
  const oMap = new Map(olimpiadas.results.filter(o => gMap.has(o.grupo_id)).map(o => [o.id, o]));
  const itens = competicoes.results.filter(c => oMap.has(c.olimpiada_id))
    .map(c => { const o = oMap.get(c.olimpiada_id); return paraPortal(c, o, gMap.get(o.grupo_id), ms); });
  const home = [...gMap.values()].map(g => {
    const l = itens.filter(c => c.grupoId === g.id);
    return { id: g.id, nome: g.nome, subtitulo: g.subtitulo, tipoFiltro: g.filtro, ordem: g.ordem, total: l.length,
      abertas: l.filter(c => c.status === 'ABERTA').length, emBreve: l.filter(c => c.status === 'EM BREVE').length, encerradas: l.filter(c => c.status === 'ENCERRADA').length };
  });
  itens.sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt-BR') || b.competicao.localeCompare(a.competicao, 'pt-BR', { numeric: true }));
  return { ok: true, home, competicoes: itens };
}

/* ---------- servidor a servidor: o aluno pode se inscrever? (para as etapas 2 e 3) ---------- */
export async function rotaCatalogoPortal(env, path, body) {
  const ra = String(body?.ra ?? '').trim();
  if (!/^\d{1,15}$/.test(ra)) erro(400, 'Matrícula inválida.');
  const aluno = await env.DB.prepare('SELECT ra, nome, serie, nascimento FROM alunos WHERE ra = ?').bind(ra).first();
  if (!aluno) erro(404, 'Aluno não encontrado na lista do ATLAS.');
  const { competicoes: lista } = await catalogoPublico(env);
  if (path === '/api/portal/catalogo/literatura') {
    const opcoes = [];
    const classificadas = await env.DB.prepare('SELECT competicao_id FROM olimp_elegiveis WHERE ra = ?').bind(ra).all();
    const elegivel = new Set(classificadas.results.map(e => e.competicao_id));
    for (const c of lista.filter(x => x.grupoId === 'LITERATURA')) {
      if (c.exigeClassificacao && !elegivel.has(c.id)) continue;
      const linha = await env.DB.prepare('SELECT data_prova, prazo_oficial, idade_max FROM olimp_competicoes WHERE id = ?').bind(c.id).first();
      const idade = idadeEm(aluno.nascimento, linha.data_prova || linha.prazo_oficial || hojeBelem(agoraMs(env)));
      if (idade === null) erro(400, 'A data de nascimento cadastrada não pôde ser validada.');
      const faixa = faixaLiteratura(c.categoria);
      const max = linha.idade_max ?? faixa.max;
      if (max !== null && idade > max) continue;
      let tipo = 'aberta', destaque = 'Categoria aberta — participação livre';
      if (faixa.max !== null) {
        if (faixa.min !== null && idade < faixa.min) { tipo = 'superior'; destaque = 'Categoria superior — você também pode participar'; }
        else { tipo = 'compativel'; destaque = 'Categoria indicada para sua idade'; }
      }
      opcoes.push({ ...c, idadeAluno: idade, tipoDisponibilidade: tipo, destaque, selecionavel: c.status === 'ABERTA' && c.valor > 0 });
    }
    const ordem = { compativel: 0, superior: 1, aberta: 2 };
    opcoes.sort((a, b) => ordem[a.tipoDisponibilidade] - ordem[b.tipoDisponibilidade] || (ORDEM_CATEGORIA[norm(a.categoria)] || 99) - (ORDEM_CATEGORIA[norm(b.categoria)] || 99) ||
      a.competicao.localeCompare(b.competicao, 'pt-BR', { numeric: true }));
    return { ok: true, nome: aluno.nome, opcoes };
  }
  if (path === '/api/portal/catalogo/validar') {
    const comp = lista.find(c => c.id === String(body?.competicao ?? ''));
    if (!comp) erro(404, 'Esta competição não está disponível no portal.');
    if (comp.grupoId === 'LITERATURA') erro(400, 'Esta validação não se aplica à Olimpíada de Literatura.');
    if (comp.status !== 'ABERTA') return { ok: true, pode: false, mensagem: 'As inscrições para esta edição não estão abertas.' };
    const linha = await env.DB.prepare('SELECT serie_min, serie_max FROM olimp_competicoes WHERE id = ?').bind(comp.id).first();
    const rank = serieRank(aluno.serie);
    if (rank === null) erro(400, 'A série cadastrada para este aluno não pôde ser identificada.');
    if ((linha.serie_min !== null && rank < linha.serie_min) || (linha.serie_max !== null && rank > linha.serie_max)) {
      return { ok: true, pode: false, mensagem: 'Esta competição não está disponível para sua série.' };
    }
    if (comp.exigeClassificacao) {
      const e = await env.DB.prepare('SELECT 1 FROM olimp_elegiveis WHERE competicao_id = ? AND ra = ?').bind(comp.id, ra).first();
      if (!e) return { ok: true, pode: false, mensagem: 'Esta fase é restrita a alunos classificados. Sua matrícula não está na lista de elegíveis.' };
    }
    let aviso = '';
    if (comp.tipoInscricao === 'EQUIPE') aviso = 'Esta é uma inscrição por equipe. Uma única pessoa fará a inscrição e informará os outros integrantes.';
    if (comp.exigeClassificacao) aviso = (aviso ? aviso + ' ' : '') + 'Classificação confirmada para esta fase.';
    return { ok: true, pode: true, nome: aluno.nome, serie: aluno.serie, nivel: nivelPorGrupo(comp.grupoId, rank, comp.sigla), aviso, competicao: comp, selecionavel: comp.valor > 0 };
  }
  erro(404, 'Rota indisponível.');
}

/* ---------- ADM do portal das Olimpíadas ---------- */
function lerGrupo(b) {
  return { nome: texto(b.nome, 80) || erro(400, 'Informe o nome do grupo.'), subtitulo: texto(b.subtitulo, 120),
    filtro: b.filtro === 'IDADE' ? 'IDADE' : 'SERIE', exibir: simNao(b.exibir ?? 1), ordem: inteiro(b.ordem, 0, 999, 'Ordem') ?? 99,
    valor_padrao: valorReais(b.valor_padrao, 'Valor do grupo') };
}
async function lerOlimpiada(env, b) {
  const grupo = norm(b.grupo_id);
  if (!(await env.DB.prepare('SELECT 1 FROM olimp_grupos WHERE id = ?').bind(grupo).first())) erro(400, 'Escolha um grupo do portal.');
  const sigla = texto(b.sigla, 20).toUpperCase() || erro(400, 'Informe a sigla da olimpíada.');
  return { id: b.id ? id(b.id, 'Código', 40) : codigoAuto([grupo, sigla], 40), grupo_id: grupo, sigla,
    nome: texto(b.nome, 160) || erro(400, 'Informe o nome da olimpíada.'), ordem: inteiro(b.ordem, 0, 999, 'Ordem') ?? 99,
    exibir: simNao(b.exibir ?? 1), observacoes: textoLongo(b.observacoes, 1000) };
}
async function lerCompeticao(env, b) {
  const olimp = await env.DB.prepare('SELECT * FROM olimp_olimpiadas WHERE id = ?').bind(String(b.olimpiada_id ?? '')).first();
  if (!olimp) erro(400, 'Escolha a olimpíada.');
  const ano = inteiro(b.ano, 2026, 2100, 'Ano') ?? erro(400, 'Informe o ano.');
  const c = { olimpiada_id: olimp.id, nome: texto(b.nome, 160) || erro(400, 'Informe o nome que o aluno vê.'), edicao: texto(b.edicao, 30), ano,
    fase: texto(b.fase, 30), categoria: texto(b.categoria, 40), obra_tema: texto(b.obra_tema, 200), autoria: texto(b.autoria, 160),
    idade_min: inteiro(b.idade_min, 0, 99, 'Idade mínima'), idade_max: inteiro(b.idade_max, 0, 99, 'Idade máxima'),
    serie_min: inteiro(b.serie_min, 1, 12, 'Série mínima'), serie_max: inteiro(b.serie_max, 1, 12, 'Série máxima'),
    data_prova: data(b.data_prova, 'Data da prova'), abertura: data(b.abertura, 'Abertura no portal'), prazo_oficial: data(b.prazo_oficial, 'Prazo oficial'),
    valor: valorReais(b.valor, 'Valor'), exige_classificacao: simNao(b.exige_classificacao), equipe: simNao(b.equipe), observacoes: textoLongo(b.observacoes, 1000) };
  if (c.serie_min !== null && c.serie_max !== null && c.serie_min > c.serie_max) erro(400, 'A série mínima está depois da máxima.');
  if (c.idade_min !== null && c.idade_max !== null && c.idade_min > c.idade_max) erro(400, 'A idade mínima está acima da máxima.');
  if (c.abertura && c.prazo_oficial && c.abertura > c.prazo_oficial) erro(400, 'A abertura no portal está depois do prazo oficial.');
  c.id = b.id ? id(b.id, 'Código', 60) : codigoAuto([olimp.id, ano, c.fase, c.categoria], 60);
  return c;
}
function paraAdm(dados, ms) {
  const gMap = new Map(dados.grupos.map(g => [g.id, g]));
  const oMap = new Map(dados.olimpiadas.map(o => [o.id, o]));
  return { ok: true, series: SERIES, grupos: dados.grupos, olimpiadas: dados.olimpiadas,
    competicoes: dados.competicoes.map(c => { const o = oMap.get(c.olimpiada_id); const g = o && gMap.get(o.grupo_id);
      return { ...c, grupo_id: o ? o.grupo_id : '', status: c.retirada_em ? 'RETIRADA' : situacao(c, ms), valor_efetivo: valorEfetivo(c, g), visivel_hoje: visivelHoje(c, ms) }; }) };
}

export async function rotaOlimpiadasAdm(request, env, path, { readJson, registrar, sessao }) {
  if (!path.startsWith('/api/adm/olimpiadas')) return null;
  const ms = agoraMs(env);
  if (path === '/api/adm/olimpiadas' && request.method === 'GET') return paraAdm(await carregar(env), ms);
  if (path === '/api/adm/olimpiadas/coordenador' && request.method === 'GET') {
    const r = await env.DB.prepare(`SELECT p.id, p.ra, a.nome, a.unidade, a.serie, a.turma, p.competicao_id, p.competicao, p.olimpiada,
      p.edicao, p.nivel, p.valor, p.comprovante_chave, p.comprovante_nome, p.comprovante_mime, p.comprovante_bytes, p.comprovante_em
      FROM portal_pedidos p LEFT JOIN alunos a ON a.ra = p.ra WHERE p.status = 'AGUARDANDO CONFERÊNCIA'
      ORDER BY p.comprovante_em DESC, p.id DESC LIMIT 1000`).all();
    const competicoes = await env.DB.prepare("SELECT c.id, c.nome, c.edicao, c.ano, o.grupo_id FROM olimp_competicoes c JOIN olimp_olimpiadas o ON o.id = c.olimpiada_id WHERE c.retirada_em IS NULL ORDER BY c.ano DESC, c.nome COLLATE NOCASE, c.id").all();
    return { ok: true, atualizadoEm: new Date(ms).toISOString(), pendentes: r.results.map(p => ({
      pagamentoId: p.id, pedidoId: p.id, nome: p.nome || '', matricula: p.ra, unidade: p.unidade || '', serie: p.serie || '', turma: p.turma || '',
      competicoes: [p.competicao || p.olimpiada || p.competicao_id], valor: p.valor, arquivo: p.comprovante_nome || 'comprovante',
      mimeType: p.comprovante_mime || 'application/octet-stream', tamanhoBytes: p.comprovante_bytes || 0, enviadoEm: p.comprovante_em || '',
      comprovanteDisponivel: !!p.comprovante_chave
    })), competicoes: competicoes.results.map(c => ({ id: c.id, nome: [c.nome, c.edicao, c.ano].filter(Boolean).join(' · '), grupoId: c.grupo_id || '' })) };
  }
  if (path === '/api/adm/olimpiadas/coordenador/csv' && request.method === 'GET') {
    const id = String(new URL(request.url).searchParams.get('competicao') || '').trim();
    if (!id || id.length > 100) erro(400, 'Selecione uma competição.');
    const r = await env.DB.prepare(`SELECT p.id, p.ra, a.nome, a.unidade, a.serie, a.turma, p.olimpiada, p.competicao, p.edicao, p.nivel, p.valor, p.status
      FROM portal_pedidos p LEFT JOIN alunos a ON a.ra = p.ra WHERE p.competicao_id = ? AND p.status NOT IN ('CANCELADO', 'INVÁLIDO')
      ORDER BY a.nome COLLATE NOCASE, p.ra`).bind(id).all();
    const cell = value => { let s = String(value ?? ''); if (/^[\t\r\n]|^\s*[=+@-]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const rows = [['Matrícula','Nome','Unidade','Série','Turma','Olimpíada','Competição','Edição','Nível','Valor','Status','Pedido'],
      ...r.results.map(p => [p.ra,p.nome,p.unidade,p.serie,p.turma,p.olimpiada,p.competicao,p.edicao,p.nivel,Number(p.valor).toFixed(2),p.status,p.id])];
    const csv = '\ufeff' + rows.map(row => row.map(cell).join(';')).join('\r\n');
    await registrar(env, 'portal_coordenador_csv', { adm: sessao.email, competicao: id, quantidade: r.results.length });
    return { __arquivo: true, tipo: 'text/csv; charset=utf-8', nome: 'inscritos-' + id.replace(/[^A-Za-z0-9_-]/g, '-') + '.csv', corpo: csv };
  }
  let coordenador = /^\/api\/adm\/olimpiadas\/coordenador\/([A-Za-z0-9_-]{1,100})(?:\/(comprovante|aprovar|rejeitar))?$/.exec(path);
  if (coordenador) {
    const pedidoId = coordenador[1], acao = coordenador[2] || '';
    const pedido = await env.DB.prepare('SELECT * FROM portal_pedidos WHERE id = ?').bind(pedidoId).first();
    if (!pedido) erro(404, 'Pedido não localizado.');
    if (acao === 'comprovante' && request.method === 'GET') {
      if (!pedido.comprovante_chave || !env.IMAGENS) erro(404, 'Comprovante não localizado.');
      const arquivo = await env.IMAGENS.get(pedido.comprovante_chave);
      if (!arquivo) erro(404, 'Comprovante não localizado no armazenamento.');
      return { __arquivo: true, tipo: pedido.comprovante_mime || 'application/octet-stream', nome: String(pedido.comprovante_nome || 'comprovante').replace(/[\r\n"\\]/g, '_'), corpo: arquivo.body };
    }
    if (acao === 'aprovar' && request.method === 'POST') {
      if (pedido.status !== 'AGUARDANDO CONFERÊNCIA' || !pedido.comprovante_chave) erro(409, 'Este pedido não está aguardando conferência.');
      if (!env.IMAGENS || !(await env.IMAGENS.head(pedido.comprovante_chave))) erro(409, 'O comprovante não está disponível no armazenamento.');
      const agora = new Date(ms).toISOString();
      const r = await env.DB.prepare("UPDATE portal_pedidos SET status = 'INSCRIÇÃO OFICIAL CONCLUÍDA', motivo_rejeicao = '', atualizado_em = ?, observacoes = TRIM(observacoes || char(10) || ?) WHERE id = ? AND status = 'AGUARDANDO CONFERÊNCIA'")
        .bind(agora, 'Pagamento e inscrição oficial confirmados por ' + sessao.email + ' em ' + agora + '.', pedidoId).run();
      if (!r.meta.changes) erro(409, 'Este pedido já foi analisado. Atualize a fila.');
      await registrar(env, 'portal_coordenador_aprovar', { adm: sessao.email, pedido: pedidoId, ra: pedido.ra });
      return { ok: true, inscricoes: 1, emailAvisoEnviado: false };
    }
    if (acao === 'rejeitar' && request.method === 'POST') {
      const body = await readJson(request, 4096), motivo = String(body.motivo || '').trim();
      if (motivo.length < 3 || motivo.length > 1000) erro(400, 'Informe um motivo entre 3 e 1.000 caracteres.');
      if (pedido.status !== 'AGUARDANDO CONFERÊNCIA') erro(409, 'Este comprovante já foi analisado ou não está pendente.');
      const agora = new Date(ms).toISOString();
      const r = await env.DB.prepare("UPDATE portal_pedidos SET status = 'AGUARDANDO COMPROVANTE', motivo_rejeicao = ?, atualizado_em = ?, observacoes = TRIM(observacoes || char(10) || ?) WHERE id = ? AND status = 'AGUARDANDO CONFERÊNCIA'")
        .bind(motivo, agora, 'Comprovante rejeitado por ' + sessao.email + ' em ' + agora + ': ' + motivo, pedidoId).run();
      if (!r.meta.changes) erro(409, 'Este comprovante já foi analisado. Atualize a fila.');
      await registrar(env, 'portal_coordenador_rejeitar', { adm: sessao.email, pedido: pedidoId, ra: pedido.ra, motivo });
      return { ok: true, emailAvisoEnviado: false };
    }
  }
  if (path === '/api/adm/olimpiadas/conquistas' && (request.method === 'GET' || request.method === 'POST')) {
    // Minhas conquistas: o ADM envia o conquistas_portal.json gerado no PC (até 20 MB); fica no R2.
    const tam = Number(request.headers.get('Content-Length') || 0);
    if (tam > 20 * 1024 * 1024) erro(413, 'Arquivo grande demais (máximo 20 MB).');
    const texto = request.method === 'POST' ? await request.text() : '';
    if (texto.length > 20 * 1024 * 1024) erro(413, 'Arquivo grande demais (máximo 20 MB).');
    return conquistasAdm(env, request.method, texto, sessao.email, registrar, new Date(ms - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' '));
  }
  let m = /^\/api\/adm\/olimpiadas\/grupos\/([A-Z]{2,20})$/.exec(path);
  if (m && request.method === 'PUT') {
    const g = lerGrupo(await readJson(request, 8192));
    const r = await env.DB.prepare("UPDATE olimp_grupos SET nome = ?, subtitulo = ?, filtro = ?, exibir = ?, ordem = ?, valor_padrao = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?")
      .bind(g.nome, g.subtitulo, g.filtro, g.exibir, g.ordem, g.valor_padrao, m[1]).run();
    if (!r.meta.changes) erro(404, 'Grupo não encontrado.');
    await registrar(env, 'olimpiadas_grupo', { adm: sessao.email, grupo: m[1], valor: g.valor_padrao });
    return paraAdm(await carregar(env), ms);
  }
  if (path === '/api/adm/olimpiadas/olimpiadas' && request.method === 'POST') {
    const b = await readJson(request, 8192);
    const o = await lerOlimpiada(env, b);
    const existe = await env.DB.prepare('SELECT 1 FROM olimp_olimpiadas WHERE id = ?').bind(o.id).first();
    if (b.novo && existe) erro(409, 'Já existe uma olimpíada com o código ' + o.id + '.');
    if (!b.novo && !existe) erro(404, 'Olimpíada não encontrada.');
    await env.DB.prepare("INSERT INTO olimp_olimpiadas (id, grupo_id, sigla, nome, ordem, exibir, observacoes) VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET grupo_id = excluded.grupo_id, sigla = excluded.sigla, nome = excluded.nome, ordem = excluded.ordem, exibir = excluded.exibir, " +
      "observacoes = excluded.observacoes, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
      .bind(o.id, o.grupo_id, o.sigla, o.nome, o.ordem, o.exibir, o.observacoes).run();
    await registrar(env, 'olimpiadas_olimpiada', { adm: sessao.email, olimpiada: o.id, novo: !existe });
    return paraAdm(await carregar(env), ms);
  }
  if (path === '/api/adm/olimpiadas/competicoes' && request.method === 'POST') {
    const b = await readJson(request, 16384);
    const c = await lerCompeticao(env, b);
    const existe = await env.DB.prepare('SELECT retirada_em FROM olimp_competicoes WHERE id = ?').bind(c.id).first();
    if (b.novo && existe) erro(409, 'Já existe uma competição com o código ' + c.id + '. Mude a fase, a categoria ou o código.');
    if (!b.novo && !existe) erro(404, 'Competição não encontrada.');
    await env.DB.prepare('INSERT INTO olimp_competicoes (id, olimpiada_id, nome, edicao, ano, fase, categoria, obra_tema, autoria, idade_min, idade_max, serie_min, serie_max, ' +
      'data_prova, abertura, prazo_oficial, valor, exige_classificacao, equipe, observacoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET olimpiada_id = excluded.olimpiada_id, nome = excluded.nome, edicao = excluded.edicao, ano = excluded.ano, fase = excluded.fase, ' +
      'categoria = excluded.categoria, obra_tema = excluded.obra_tema, autoria = excluded.autoria, idade_min = excluded.idade_min, idade_max = excluded.idade_max, ' +
      'serie_min = excluded.serie_min, serie_max = excluded.serie_max, data_prova = excluded.data_prova, abertura = excluded.abertura, prazo_oficial = excluded.prazo_oficial, ' +
      "valor = excluded.valor, exige_classificacao = excluded.exige_classificacao, equipe = excluded.equipe, observacoes = excluded.observacoes, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
      .bind(c.id, c.olimpiada_id, c.nome, c.edicao, c.ano, c.fase, c.categoria, c.obra_tema, c.autoria, c.idade_min, c.idade_max, c.serie_min, c.serie_max,
        c.data_prova, c.abertura, c.prazo_oficial, c.valor, c.exige_classificacao, c.equipe, c.observacoes).run();
    await registrar(env, 'olimpiadas_competicao', { adm: sessao.email, competicao: c.id, novo: !existe });
    return { ...paraAdm(await carregar(env), ms), salvo: c.id };
  }
  m = /^\/api\/adm\/olimpiadas\/competicoes\/([A-Z0-9._-]{2,60})\/(situacao|retirar|restaurar|elegiveis)$/.exec(path);
  if (m) {
    const comp = await env.DB.prepare('SELECT * FROM olimp_competicoes WHERE id = ?').bind(m[1]).first();
    if (!comp) erro(404, 'Competição não encontrada.');
    if (m[2] === 'elegiveis' && request.method === 'GET') {
      const r = await env.DB.prepare('SELECT e.ra, a.nome, a.serie, a.turma, a.unidade FROM olimp_elegiveis e LEFT JOIN alunos a ON a.ra = e.ra WHERE e.competicao_id = ? ORDER BY a.nome COLLATE NOCASE, e.ra').bind(comp.id).all();
      return { ok: true, competicao: comp.id, elegiveis: r.results };
    }
    if (request.method !== 'POST') erro(405, 'Método não permitido.');
    const b = await readJson(request, m[2] === 'elegiveis' ? 96 * 1024 : 64 * 1024);
    if (m[2] === 'situacao') {
      if (!SITUACOES.includes(b.situacao)) erro(400, 'Situação inválida.');
      if (comp.retirada_em) erro(409, 'Restaure a competição antes de mudar a situação.');
      await env.DB.prepare("UPDATE olimp_competicoes SET situacao = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(b.situacao, comp.id).run();
    } else if (m[2] === 'retirar') {
      await env.DB.prepare("UPDATE olimp_competicoes SET retirada_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND retirada_em IS NULL").bind(comp.id).run();
    } else if (m[2] === 'restaurar') {
      await env.DB.prepare('UPDATE olimp_competicoes SET retirada_em = NULL WHERE id = ?').bind(comp.id).run();
    } else {
      /* Lista de classificados: RAs separados por espaço, vírgula ou linha; substitui a lista anterior. */
      if (typeof b.ras !== 'string') erro(400, 'Informe a lista de matrículas.');
      const ras = [...new Set(b.ras.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))];
      if (ras.length > 5000) erro(400, 'No máximo 5.000 matrículas por competição.');
      const invalidos = ras.filter(r => !/^\d{1,15}$/.test(r));
      if (invalidos.length) erro(400, 'Matrícula inválida: ' + invalidos.slice(0, 5).join(', ') + '.');
      const conhecidos = new Set();
      for (let i = 0; i < ras.length; i += 90) {
        const parte = ras.slice(i, i + 90);
        const r = await env.DB.prepare(`SELECT ra FROM alunos WHERE ra IN (${parte.map(() => '?').join(',')})`).bind(...parte).all();
        r.results.forEach(x => conhecidos.add(x.ra));
      }
      const fora = ras.filter(r => !conhecidos.has(r));
      if (fora.length) erro(400, 'Matrícula fora do cadastro de alunos: ' + fora.slice(0, 5).join(', ') + (fora.length > 5 ? ` e mais ${fora.length - 5}` : '') + '.');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM olimp_elegiveis WHERE competicao_id = ?').bind(comp.id),
        env.DB.prepare('INSERT INTO olimp_elegiveis (competicao_id, ra) SELECT ?, value FROM json_each(?)')
          .bind(comp.id, JSON.stringify(ras))
      ]);
    }
    await registrar(env, 'olimpiadas_' + m[2], { adm: sessao.email, competicao: comp.id, situacao: b.situacao });
    return paraAdm(await carregar(env), ms);
  }
  erro(404, 'Rota indisponível.');
}
