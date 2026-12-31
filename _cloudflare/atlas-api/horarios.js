// Aba Horários do ADM (22/12/2026): turmas do ano e as aulas de cada professor em cada turma.
// A CH (usada para dividir a catalogação) só muda quando o ADM manda atualizar: enquanto os horários estão
// pela metade, a CH atual continua valendo. Só entram na CH as turmas marcadas.
import { RedacaoError } from './redacao-cadastros.js';

export const ANO_HORARIOS = 2027;

/* Disciplinas que existem na escola, mas não no banco de questões (pedido do Marinho em 23/12/2026): Ciências é do 6º ao
   8º ano (no 9º vira Biologia, Física e Química) e os laboratórios têm professor próprio. Valem no cadastro de pessoas,
   na Coordenação e nos Horários; quem é só delas não entra no banco de questões. */
export const DISCIPLINAS_SO_HORARIO = Object.freeze(['Ciências', 'Laboratório de Física', 'Laboratório de Química']);
export const soHorario = disciplina => DISCIPLINAS_SO_HORARIO.includes(disciplina);

/* Aulas por semana de cada matéria. A matriz é a mesma nas três unidades, no Fundamental e no Médio (Marinho, 23/12/2026);
   a exceção é o Laboratório do 9º ano regular, que só existe na BC (AM e CN ainda não têm nome para uma aula equivalente). */
const EF6A8 = { 'Português': 4, 'Matemática': 6, 'História': 3, 'Geografia': 3, 'Ciências': 3, 'Inglês': 2, 'Artes': 2, 'Educação Física': 2, 'Redação': 2, 'Socioemocional': 1 };
const EF9 = { 'Português': 4, 'Matemática': 6, 'História': 3, 'Geografia': 3, 'Biologia': 2, 'Física': 2, 'Química': 2, 'Inglês': 2, 'Artes': 2, 'Educação Física': 2, 'Redação': 2, 'Socioemocional': 1 };
const LAB = { 'Laboratório Física/Química': 1 };
const EF9_MIL = { ...EF9, 'Português': 5, 'Matemática': 8, 'Biologia': 3, 'Física': 4, 'Química': 3, ...LAB };   // só a BC tem matriz; vale para AM e CN
const EF9_MED = { ...EF9, 'Português': 5, 'Matemática': 7, 'Biologia': 3, 'Física': 3, 'Química': 3, 'Redação': 4, ...LAB };   // 9º regular + retorno do 9MED
/* Médio regular (1EM, 2EM, 3EM): 34, 38 e 40 aulas (na BC, 36, 40 e 40, por causa do Laboratório). As aulas dos itinerários têm linha própria, porque a matriz não diz
   qual professor as dá. Redação é a Produção Textual; Socioemocional inclui o Projeto de Vida;
   Educação Física da 2ª série é a aula de Práticas Esportivas da matriz (Marinho, 23/12/2026).
   Na 1ª série, Aprofundamento em Humanas é a aula de Caminhos Humanísticos e Aprofundamento em Natureza junta Explorando
   a Física e Sustentabilidade: pedido do Marinho em 23/12/2026 para as duas aparecerem na 1ª série, sem mudar o total de aulas.
   Educação Financeira: 1 aula na 1ª e 1 na 2ª série. Na 1ª, no lugar de Minhas Finanças, ficam 1 de Educação
   Financeira e 1 de Raciocínio Lógico (Marinho, 23/12/2026). */
const EM_COMUM = { 'Português': 2, 'Redação': 3, 'Inglês': 1, 'História': 2, 'Geografia': 2, 'Sociologia': 1, 'Filosofia': 1, 'Biologia': 3, 'Física': 3, 'Química': 3, 'Socioemocional': 1 };
/* Convênio MED e Regular em 2027: duas aulas de Literatura e uma de Artes, nas três unidades. No Regular,
   elas ocupam o lugar do Aprofundamento em Linguagens, e a semana fecha em 40 aulas (Marinho, 23/12/2026). */
const CONVENIO = { 'Literatura': 2, 'Artes': 1 };
const EM_REGULAR = {
  1: { ...EM_COMUM, 'Literatura': 1, 'Matemática': 3, 'Artes': 1, 'Educação Física': 1, 'Raciocínio Lógico': 1, 'Educação Financeira': 1, 'Aprofundamento em Humanas': 2, 'Aprofundamento em Natureza': 2 },
  2: { ...EM_COMUM, 'Literatura': 2, 'Matemática': 4, 'Educação Física': 1, 'Educação Financeira': 1, 'Aprofundamento em Humanas': 4, 'Aprofundamento em Natureza': 2, 'Aprofundamento em Matemática': 1, 'Aprofundamento em Linguagens': 1 },
  3: { ...EM_COMUM, ...CONVENIO, 'Matemática': 5, 'Aprofundamento em Humanas': 4, 'Aprofundamento em Natureza': 5, 'Aprofundamento em Matemática': 1 }
};
/* MED, MIL, EIXO e as outras turmas especiais do Médio ainda não têm matriz: lista geral, sem o número certo de aulas. */
export const semMatriz = t => t.segmento === 'EM' && !/^[123]EM/.test(t.codigo);
const MATERIAS_EM = ['Artes', 'Biologia', 'Educação Física', 'Filosofia', 'Física', 'Geografia', 'História', 'Inglês', 'Literatura', 'Matemática', 'Português', 'Química', 'Redação', 'Sociologia'];
const MAX_SEM_MATRIZ = 10;
const ITINERARIOS_1 = { 'Raciocínio Lógico': 1, 'Aprofundamento em Humanas': MAX_SEM_MATRIZ, 'Aprofundamento em Natureza': MAX_SEM_MATRIZ };   // 1MED e 1MIL

/* Só na BC, a 1ª e a 2ª série do Médio (regular, MED e MIL) têm 2 aulas de Laboratório de Física e 2 de Química; o convênio não tem.
   As duas ocorrem no MESMO horário, com a turma dividida: cada professor tem 2 aulas, mas a grade da turma só conta 2, não 4.
   O mapa da turma (coordenacao.html) desconta isso no total (Marinho, 23/12/2026). */
const labMedio = t => t.unidade === 'BC' && t.serie <= 2 ? { 'Laboratório de Física': 2, 'Laboratório de Química': 2 } : {};

/* Socioemocional nas turmas especiais do Médio: 1 aula em todo MED e no MIL da 1ª e da 2ª série. AFA/CIA e ITA/IME não têm;
   a 3U ainda não foi decidida e fica sem (Marinho, 23/12/2026). */
const temSocio = t => /^[123]MED|^[12]MIL/.test(t.codigo);

/* CH por série (admin-ch.html, pedido do Marinho em 25/12/2026): o que o ADM salvou vale nas três unidades e no lugar do
   padrão acima. Física e Química do laboratório são uma linha só, porque ocorrem no mesmo horário, e só a BC tem. */
const LAB_JUNTO = 'Laboratório de Física e Química';
const LAB_EF = 'Laboratório Física/Química';   // no 9º ano regular, só a BC tem
/* Do 6º ao 8º ano, a 3ª aula de Inglês é a do bilíngue e só a BC tem (Marinho, 31/12/2026). */
const BILINGUE = 'Inglês (Bilíngue)';
/* No Fundamental a matéria 'Redação' aparece como Redação; a BC tem, além dela, 1 aula de Produção Textual (Marinho, 31/12/2026). */
const PRODUCAO = 'Produção Textual';
/* Itinerário de Natureza da 1ª série que só a AM tem (Marinho, 31/12/2026). */
const MUNDO = 'Mundo Sustentável';
const GRUPOS = { '6EF': 6, '7EF': 7, '8EF': 8, '9EF': 9, '9MED': 9, '9MIL': 9, '1EM': 1, '2EM': 2, '3EM': 3, '1MED': 1, '2MED': 2, '3MED': 3, '3EIXO': 3, '1MIL': 1, '2MIL': 2, '3U': 3, '3AFACIA': 3, '3ITAIME': 3 };
export function grupoDaTurma(t) {
  if (t.segmento !== 'EM') {
    const g = (/^(9MED|9MIL)/.exec(t.codigo) || [])[1] || (/^[6-9]EF/.exec(t.codigo) || [])[0];
    return g && Object.hasOwn(GRUPOS, g) ? g : null;
  }
  const c = t.codigo, g = /^3AFA/.test(c) ? '3AFACIA' : /^3ITA/.test(c) ? '3ITAIME' : (/^(3EIXO|3U|[123]MED|[12]MIL|[123]EM)/.exec(c) || [])[1];
  return g && Object.hasOwn(GRUPOS, g) ? g : null;
}
async function matrizesSalvas(env) {
  const linhas = (await env.DB.prepare('SELECT grupo, materias, versao, salva_em FROM horario_matrizes WHERE ano = ?').bind(ANO_HORARIOS).all()).results;
  return new Map(linhas.map(l => [l.grupo, { ...l, materias: JSON.parse(l.materias) }]));
}
function matrizSalva(t, materias) {
  const m = {};
  for (const [nome, n] of Object.entries(materias)) {
    if (nome === LAB_EF && t.unidade !== 'BC' && grupoDaTurma(t) === '9EF') continue;
    if ((nome === BILINGUE || nome === PRODUCAO) && t.unidade !== 'BC') continue;
    if (nome === MUNDO && t.unidade !== 'AM') continue;
    if (nome === 'Aprofundamento em Linguagens' && t.serie === 1 && t.segmento === 'EM' && t.unidade !== 'AM') continue;
    /* No 9º MIL, Português são 5 na AM e na CN, 6 na BC (Marinho, 31/12/2026). */
    if (nome === 'Português' && t.codigo === '9MIL' && t.unidade !== 'BC') m[nome] = Math.min(n ?? 5, 5);
    else if (nome !== LAB_JUNTO) m[nome] = n ?? MAX_SEM_MATRIZ;
    else if (t.unidade === 'BC') m['Laboratório de Física'] = m['Laboratório de Química'] = n ?? MAX_SEM_MATRIZ;
  }
  return m;
}

/* { matéria: máximo de aulas } da turma, no padrão do código. */
export function matrizDaTurma(t) {
  if (t.segmento === 'EM' && !semMatriz(t)) return { ...EM_REGULAR[t.serie], ...labMedio(t) };
  // Convênio (3ª série) não tem Educação Física em nenhuma unidade (Marinho, 23/12/2026).
  if (t.segmento === 'EM') return { ...Object.fromEntries(MATERIAS_EM.filter(m => t.serie !== 3 || m !== 'Educação Física').map(m => [m, MAX_SEM_MATRIZ])), ...(/^3MED/.test(t.codigo) ? CONVENIO : {}), ...(t.serie === 1 ? ITINERARIOS_1 : {}), ...(t.serie <= 2 ? { 'Educação Financeira': 1 } : {}), ...(temSocio(t) ? { 'Socioemocional': 1 } : {}), ...labMedio(t) };
  if (t.serie <= 8) return t.unidade === 'BC' ? { ...EF6A8, [BILINGUE]: 1, [PRODUCAO]: 1 } : EF6A8;
  if (/MIL/.test(t.codigo)) return EF9_MIL;
  if (/MED/.test(t.codigo)) return { ...EF9_MED, 'Redação': 2, [PRODUCAO]: 1 };
  return t.unidade === 'BC' ? { ...EF9, ...LAB, [PRODUCAO]: 1 } : EF9;
}
/* Matéria que já vem escolhida: a disciplina do professor ou a equivalente no Fundamental. */
export function materiaPadrao(disciplina, matriz) {
  if (matriz[disciplina]) return disciplina;
  if (['Biologia', 'Física', 'Química'].includes(disciplina) && matriz['Ciências']) return 'Ciências';
  if (disciplina === 'Literatura' && matriz['Português']) return 'Português';
  if (disciplina === 'Educação Física' && matriz['Práticas Esportivas']) return 'Práticas Esportivas';
  if (/^Laboratório/.test(disciplina) && matriz['Laboratório Física/Química']) return 'Laboratório Física/Química';
  return null;
}
const erro = (status, mensagem) => { throw new RedacaoError(status, mensagem); };

/* Turmas que contam na CH, porque fazem provas no modelo ENEM: MED e REG do Médio e, desde 22/12/2026 (decisão do
   Marinho), 1MIL, 2MIL e EIXO. O Fundamental (9MED e 9MIL também) nunca conta: a CH é do Ensino Médio. A mesma regra sugere a marca em admin-horarios.html. */
export const contaNaCh = (segmento, codigo) => segmento === 'EM' && /MED|^[123]EM|^[12]MIL|EIXO/.test(codigo);

export async function retrato(env) {
  const salvas = await matrizesSalvas(env);
  const turmas = (await env.DB.prepare(
    'SELECT id, unidade, segmento, serie, codigo, conta_ch, ativa FROM horario_turmas WHERE ano = ? ORDER BY unidade, segmento DESC, serie, codigo'
  ).bind(ANO_HORARIOS).all()).results.map(t => ({ ...t, conta_ch: t.conta_ch === 1, ativa: t.ativa === 1 })).map(t => {
    const m = salvas.get(grupoDaTurma(t))?.materias;
    return m ? { ...t, matriz: matrizSalva(t, m), sem_matriz: Object.values(m).includes(null) } : { ...t, matriz: matrizDaTurma(t), sem_matriz: semMatriz(t) };
  });
  const pessoas = (await env.DB.prepare(
    `SELECT u.id, u.nome, u.disciplina, u.carga_horaria FROM usuarios u
      WHERE u.papel IN ('professor','supervisor') AND u.ativo = 1
        AND (u.disciplina IS NOT NULL OR EXISTS (SELECT 1 FROM redacao_equipe e WHERE e.usuario_id = u.id AND e.professor = 1))
      `
  ).all()).results.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));   // o banco poria Álvaro depois do Z
  const aulas = (await env.DB.prepare(
    'SELECT a.usuario_id, a.turma_id, a.materia, a.aulas FROM horario_aulas a JOIN horario_turmas t ON t.id = a.turma_id WHERE t.ano = ?'
  ).bind(ANO_HORARIOS).all()).results;
  const porTurma = new Map(turmas.map(t => [t.id, t]));
  const professores = pessoas.map(p => {
    const minhas = aulas.filter(a => a.usuario_id === p.id).map(({ turma_id, materia, aulas: n }) => ({ turma_id, materia, aulas: n }));
    const total = minhas.reduce((s, a) => s + a.aulas, 0);
    const chHorarios = minhas.length ? minhas.reduce((s, a) => s + (porTurma.get(a.turma_id).conta_ch ? a.aulas : 0), 0) : null;
    // Quem dá mais de uma disciplina (ex.: Português e Redação): as que não são a do cadastro, em qualquer turma.
    const disciplina = p.disciplina || 'Redação';
    const tambem = [...new Set(minhas.filter(a => a.materia !== materiaPadrao(disciplina, porTurma.get(a.turma_id).matriz)).map(a => a.materia))].filter(m => m !== disciplina && !(disciplina === 'Inglês' && m === BILINGUE) && !(disciplina === 'Redação' && m === PRODUCAO)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return { id: p.id, nome: p.nome, disciplina, tambem, carga_horaria: p.carga_horaria ?? null, aulas: minhas, total, ch_horarios: chHorarios };
  });
  return { ok: true, ano: ANO_HORARIOS, turmas, professores };
}

/* Recusa matéria que a turma não tem e número de aulas fora do máximo da matriz. */
export function conferirAulas(t, materia, n) {
  if (!Number.isInteger(n) || n < 1 || n > 40) erro(400, 'Aulas por semana: número inteiro de 1 a 40.');
  const maximo = materia && Object.hasOwn(t.matriz, materia) ? t.matriz[materia] : 0;
  if (!materia) erro(400, 'Escolha a disciplina.');
  if (!maximo) erro(400, materia + ' não está na matriz de ' + t.codigo + '.');
  if (n > maximo) erro(400, materia + ' tem no máximo ' + maximo + ' aulas por semana em ' + t.codigo + '.');
}

export function lerTurma(b) {
  const unidade = String(b.unidade || ''), segmento = String(b.segmento || '');
  const codigo = String(b.codigo || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!['BC', 'AM', 'CN'].includes(unidade)) erro(400, 'Escolha a unidade.');
  if (!['EF2', 'EM'].includes(segmento)) erro(400, 'Escolha Fundamental ou Médio.');
  if (!/^[1-9][A-Z0-9-]{0,11}$/.test(codigo)) erro(400, 'Nome da turma: comece pelo ano ou série e use só letras e números (ex.: 7EFB, 2MED).');
  const serie = Number(codigo[0]);
  if (segmento === 'EM' ? serie > 3 : serie < 6) erro(400, segmento === 'EM' ? 'No Médio a turma começa com 1, 2 ou 3.' : 'No Fundamental a turma começa com 6, 7, 8 ou 9.');
  return { unidade, segmento, serie, codigo, conta_ch: segmento === 'EM' && b.conta_ch === true ? 1 : 0 };
}

/* Criar e alterar turma: as mesmas regras para o ADM e para a Coordenação (coordenacao.js). */
export async function criarTurma(env, t) {
  const r = await env.DB.prepare('INSERT OR IGNORE INTO horario_turmas (ano, unidade, segmento, serie, codigo, conta_ch) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(ANO_HORARIOS, t.unidade, t.segmento, t.serie, t.codigo, t.conta_ch).run();
  if (!r.meta?.changes) erro(409, 'Esta turma já existe nesta unidade. Se estiver desativada, reative.');
  return t;
}
export async function alterarTurma(env, id, b) {
  const t = await env.DB.prepare('SELECT id, segmento, conta_ch, ativa FROM horario_turmas WHERE id = ?').bind(id).first();
  if (!t) erro(404, 'Turma não encontrada.');
  if (b.conta_ch === true && t.segmento !== 'EM') erro(400, 'Turma do Fundamental não entra na CH: ela é só do Ensino Médio.');
  const conta = typeof b.conta_ch === 'boolean' ? Number(b.conta_ch) : t.conta_ch;
  const ativa = typeof b.ativa === 'boolean' ? Number(b.ativa) : t.ativa;
  if (!ativa && await env.DB.prepare('SELECT 1 AS n FROM horario_aulas WHERE turma_id = ? LIMIT 1').bind(t.id).first()) {
    erro(409, 'Há professores nesta turma. Retire as aulas deles antes de desativar.');
  }
  await env.DB.prepare('UPDATE horario_turmas SET conta_ch = ?, ativa = ? WHERE id = ?').bind(conta, ativa, t.id).run();
  return { turma_id: t.id, conta_ch: conta, ativa };
}

/* A linha da tela e a matéria do banco: o laboratório é uma linha e duas matérias. */
const naTela = materia => ['Laboratório de Física', 'Laboratório de Química'].includes(materia) ? LAB_JUNTO : materia;
const disciplinasPadrao = grupo => {
  const t = { unidade: 'BC', segmento: GRUPOS[grupo] > 3 ? 'EF2' : 'EM', serie: GRUPOS[grupo], codigo: /(EM|EF)$/.test(grupo) ? grupo + 'A' : grupo }, d = {};
  for (const [materia, n] of Object.entries(matrizDaTurma(t))) d[naTela(materia)] = n === MAX_SEM_MATRIZ ? null : n;
  return d;
};

async function matrizes(env) {
  const salvas = await matrizesSalvas(env), r = await retrato(env);
  const series = Object.keys(GRUPOS).map(grupo => {
    const turmas = r.turmas.filter(t => t.ativa && grupoDaTurma(t) === grupo), s = salvas.get(grupo);
    let disciplinas = s ? s.materias : disciplinasPadrao(grupo), sugerida = false;
    /* Turma já toda lançada (3EIXO): a CH que falta vem do que a coordenação lançou, como sugestão, e só vale depois de salvar. */
    if (!s && turmas.length === 1) {
      const soma = {};
      for (const p of r.professores) for (const a of p.aulas) if (a.turma_id === turmas[0].id) soma[a.materia] = (soma[a.materia] || 0) + a.aulas;
      const faltam = Object.keys(disciplinas).filter(d => disciplinas[d] === null);
      if (faltam.length && faltam.every(d => soma[d])) { sugerida = true; disciplinas = { ...disciplinas, ...Object.fromEntries(faltam.map(d => [d, soma[d]])) }; }
    }
    return { grupo, disciplinas, sugerida, versao: s ? s.versao : 0, salva_em: s ? s.salva_em : null, turmas: turmas.map(t => t.unidade + ' ' + t.codigo) };
  });
  return { ok: true, ano: ANO_HORARIOS, series };
}

function lerDisciplinas(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) erro(400, 'Disciplinas inválidas.');
  const pares = Object.entries(d), vistos = new Set();
  if (!pares.length || pares.length > 40) erro(400, 'A série precisa ter de 1 a 40 disciplinas.');
  return Object.fromEntries(pares.map(([bruto, n]) => {
    const nome = bruto.normalize('NFC').replace(/\s+/g, ' ').trim(), chave = nome.toLowerCase();
    if (!/^\p{L}[\p{L}\p{N} .,/()-]{1,59}$/u.test(nome) || nome in {}) erro(400, 'Nome de disciplina inválido: use letras e números, até 60 caracteres.');
    if (naTela(nome) !== nome) erro(400, 'Use ' + LAB_JUNTO + ', que já conta os dois professores.');
    if (vistos.has(chave)) erro(400, nome + ' está repetida.');
    vistos.add(chave);
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 20)) erro(400, nome + ': use de 1 a 20 aulas por semana.');
    return [nome, n];
  }));
}

async function salvarMatriz(env, grupo, b, registrar, adm) {
  if (!Object.hasOwn(GRUPOS, grupo)) erro(404, 'Série não encontrada.');
  const disciplinas = lerDisciplinas(b.disciplinas);
  const atual = (await matrizes(env)).series.find(s => s.grupo === grupo);
  if (Number(b.versao) !== atual.versao) erro(409, 'Esta série foi alterada em outra tela. Abra de novo para ver a versão atual.');
  /* Disciplina retirada que já tem professor: só com confirmação, e as aulas lançadas saem junto (senão a turma ficaria com
     aulas que nenhuma tela mostra e a coordenação não conseguiria salvar o professor). */
  const r = await retrato(env), porId = new Map(r.turmas.filter(t => grupoDaTurma(t) === grupo).map(t => [t.id, t]));
  const orfas = r.professores.flatMap(p => p.aulas.filter(a => porId.has(a.turma_id) && !Object.hasOwn(disciplinas, naTela(a.materia)))
    .map(a => ({ usuario_id: p.id, nome: p.nome, turma_id: a.turma_id, turma: porId.get(a.turma_id).unidade + ' ' + porId.get(a.turma_id).codigo, materia: a.materia, aulas: a.aulas })));
  const conferidas = l => JSON.stringify(l.map(x => [x.usuario_id, x.turma_id, x.materia, x.aulas]));
  if (orfas.length && conferidas(orfas) !== conferidas(Array.isArray(b.retirar_aulas) ? b.retirar_aulas : [])) {
    const e = new RedacaoError(409, 'Há professores com aula na disciplina retirada.'); e.extra = { aulas_lancadas: orfas }; throw e;
  }
  const salvaEm = new Date().toISOString();
  const [g] = await env.DB.batch([
    env.DB.prepare('INSERT INTO horario_matrizes (ano, grupo, materias, versao, salva_em) VALUES (?, ?, ?, 1, ?) ' +
      'ON CONFLICT (ano, grupo) DO UPDATE SET materias = excluded.materias, versao = versao + 1, salva_em = excluded.salva_em')
      .bind(ANO_HORARIOS, grupo, JSON.stringify(disciplinas), salvaEm),
    ...orfas.map(o => env.DB.prepare('DELETE FROM horario_aulas WHERE usuario_id = ? AND turma_id = ? AND materia = ?').bind(o.usuario_id, o.turma_id, o.materia))
  ]);
  if (!g.meta?.changes) erro(500, 'Não foi possível salvar.');
  await registrar(env, 'horario_matriz_salva', { adm, grupo, antes: atual.disciplinas, depois: disciplinas, aulas_retiradas: orfas.map(({ nome, turma, ...o }) => o) });
  /* CH diminuída abaixo do que já foi lançado: nada é apagado, só avisa quais turmas a coordenação precisa acertar. */
  const agora = await retrato(env), soma = new Map(), acima = [];
  for (const p of agora.professores) for (const a of p.aulas) { const k = a.turma_id + '|' + a.materia; soma.set(k, (soma.get(k) || 0) + a.aulas); }
  for (const t of agora.turmas) if (t.ativa && grupoDaTurma(t) === grupo) for (const [materia, max] of Object.entries(t.matriz)) {
    const n = (soma.get(t.id + '|' + materia) || 0) / (materia === LAB_EF ? 2 : 1);   // turma dividida: cada professor vale metade
    if (n > max) acima.push(materia + ' na ' + t.unidade + ' ' + t.codigo + ' (' + n + ' lançadas, CH ' + max + ')');
  }
  return { ...await matrizes(env), acima };
}

export async function rotaHorariosAdm(request, env, path, { readJson, registrar, sessao }) {
  if (path !== '/api/adm/horarios' && !path.startsWith('/api/adm/horarios/')) return null;
  const metodo = request.method;
  if (path === '/api/adm/horarios' && metodo === 'GET') return await retrato(env);

  if (path === '/api/adm/horarios/turmas' && metodo === 'POST') {
    const turma = await criarTurma(env, lerTurma(await readJson(request)));
    await registrar(env, 'horario_turma_criada', { adm: sessao.email, turma });
    return await retrato(env);
  }
  if (path === '/api/adm/horarios/matrizes' && metodo === 'GET') return await matrizes(env);
  const mz = path.match(/^\/api\/adm\/horarios\/matrizes\/([A-Z0-9]{2,8})$/);
  if (mz && metodo === 'PUT') return await salvarMatriz(env, mz[1], await readJson(request), registrar, sessao.email);

  const m = path.match(/^\/api\/adm\/horarios\/turmas\/(\d+)$/);
  if (m && metodo === 'PUT') {
    const mudanca = await alterarTurma(env, Number(m[1]), await readJson(request));
    await registrar(env, 'horario_turma_alterada', { adm: sessao.email, ...mudanca });
    return await retrato(env);
  }

  if (path === '/api/adm/horarios/aulas' && metodo === 'PUT') {
    const b = await readJson(request);
    const usuario = Number(b.usuario_id), turma = Number(b.turma_id), n = Number(b.aulas);
    if (!Number.isInteger(n) || n < 0 || n > 40) erro(400, 'Aulas por semana: número inteiro de 1 a 40.');
    const atual = await retrato(env);
    const prof = atual.professores.find(p => p.id === usuario);
    if (!prof) erro(404, 'Professor não encontrado.');
    const t = atual.turmas.find(x => x.id === turma);
    if (!t) erro(404, 'Turma não encontrada.');
    const materia = b.materia ? String(b.materia) : materiaPadrao(prof.disciplina, t.matriz);
    if (n === 0) await env.DB.prepare('DELETE FROM horario_aulas WHERE usuario_id = ? AND turma_id = ? AND materia = ?').bind(usuario, turma, materia || '').run();
    else {
      if (!t.ativa) erro(409, 'Turma desativada.');
      conferirAulas(t, materia, n);
      await env.DB.prepare('INSERT INTO horario_aulas (usuario_id, turma_id, materia, aulas) VALUES (?, ?, ?, ?) ON CONFLICT (usuario_id, turma_id, materia) DO UPDATE SET aulas = excluded.aulas')
        .bind(usuario, turma, materia, n).run();
    }
    await registrar(env, 'horario_aulas', { adm: sessao.email, usuario_id: usuario, turma_id: turma, materia, aulas: n });
    return await retrato(env);
  }

  /* Grava na CH só o que o ADM viu e confirmou: [{ id, ch }]. Se algo mudou no meio, nada é gravado. */
  if (path === '/api/adm/horarios/ch' && metodo === 'POST') {
    const b = await readJson(request);
    const pedidos = Array.isArray(b.mudancas) ? b.mudancas : [];
    if (!pedidos.length) erro(400, 'Nada para atualizar.');
    const atual = await retrato(env);
    for (const x of pedidos) {
      const p = atual.professores.find(y => y.id === Number(x.id));
      if (!p || p.ch_horarios === null || p.ch_horarios !== Number(x.ch)) erro(409, 'Os horários mudaram. Confira a lista de novo.');
    }
    await env.DB.batch(pedidos.map(x => env.DB.prepare('UPDATE usuarios SET carga_horaria = ? WHERE id = ?').bind(Number(x.ch), Number(x.id))));
    await registrar(env, 'horario_ch_atualizada', { adm: sessao.email, mudancas: pedidos.map(x => ({ id: Number(x.id), ch: Number(x.ch) })) });
    return await retrato(env);
  }
  erro(404, 'Rota não encontrada.');
}
