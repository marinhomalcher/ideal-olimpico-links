// Cota mensal de catalogação (18/12/2026, decisões do Marinho com mockups aprovados).
// - Cota = CH × 5,25, arredondada, no mínimo 30 e no máximo 150. CH zero fica fora; sem CH, a média da disciplina.
// - O "mês" vai de sexta a quinta: vira na noite da última quinta-feira de cada mês para a sexta.
// - O professor vê só uma barra (avanço em degraus de 5%), nunca números.
// - Ao virar o mês, a foto do mês fica guardada (meta "catalogacao_mes_AAAA-MM") e não muda mais.
// - Na segunda seguinte ao fechamento, às 8h, o relatório em Excel vai aos destinatários guardados no R2
//   (programados/destinatarios-relatorio.json, fora do repositório público).
import { zipar } from './prova-word.js';

export const COTA_POR_AULA = 5.25, COTA_MINIMA = 30, COTA_MAXIMA = 150;
export function cotaDaCh(ch) { return Math.min(COTA_MAXIMA, Math.max(COTA_MINIMA, Math.round(Number(ch) * COTA_POR_AULA))); }

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const dia = d => d.toISOString().slice(0, 10);
const br = s => s.slice(8, 10) + '/' + s.slice(5, 7);
export function ultimaQuinta(ano, mes) {          // mes 1..12
  const d = new Date(Date.UTC(ano, mes, 0));
  while (d.getUTCDay() !== 4) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}
function cicloDoMes(ano, mes) {
  const fim = ultimaQuinta(ano, mes);
  const anterior = ultimaQuinta(mes === 1 ? ano - 1 : ano, mes === 1 ? 12 : mes - 1);
  const inicio = new Date(anterior.getTime() + 864e5);
  const segunda = new Date(fim.getTime() + 4 * 864e5);
  return { mes: ano + '-' + String(mes).padStart(2, '0'), rotulo: MESES[mes - 1] + '/' + ano, inicio: dia(inicio), fim: dia(fim), envio: dia(segunda),
    // em UTC: o dia de Belém começa às 03h UTC
    inicioUtc: dia(inicio) + 'T03:00:00Z', fimUtc: dia(new Date(fim.getTime() + 864e5)) + 'T03:00:00Z' };
}
// Ciclo que contém o dia (AAAA-MM-DD, hora de Belém).
export function cicloDe(hoje) {
  const ano = Number(hoje.slice(0, 4)), mes = Number(hoje.slice(5, 7));
  const c = cicloDoMes(ano, mes);
  if (hoje <= c.fim) return c;
  return mes === 12 ? cicloDoMes(ano + 1, 1) : cicloDoMes(ano, mes + 1);
}
export function cicloAnterior(c) {
  const ano = Number(c.mes.slice(0, 4)), mes = Number(c.mes.slice(5, 7));
  return mes === 1 ? cicloDoMes(ano - 1, 12) : cicloDoMes(ano, mes - 1);
}
export function cicloPorMes(mesTexto) {
  const m = String(mesTexto || '').match(/^(\d{4})-(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return cicloDoMes(Number(m[1]), Number(m[2]));
}

// Professores que entram na cota: ativos, com acesso, não digitadores, CH > 0 ou sem CH (média da disciplina).
const SQL_PROFESSORES = "SELECT u.id, u.nome, u.disciplina, u.carga_horaria AS ch, " +
  "(SELECT AVG(m.carga_horaria) FROM usuarios m WHERE m.papel = 'professor' AND m.ativo = 1 AND m.disciplina = u.disciplina AND m.carga_horaria > 0) AS media " +
  "FROM usuarios u WHERE u.papel = 'professor' AND u.ativo = 1 AND u.digitador = 0 " +
  "AND (u.acesso_ate IS NULL OR u.acesso_ate >= date('now','-3 hours')) AND (u.carga_horaria IS NULL OR u.carga_horaria > 0)";
export function chEfetiva(r) {
  const ch = Number(r && r.ch);
  if (r && r.ch !== null && r.ch !== undefined && ch === 0) return 0;
  return ch > 0 ? ch : Math.round(Number(r && r.media) || 0);
}
export async function cotaDe(env, userId) {
  const r = await env.DB.prepare("SELECT u.carga_horaria AS ch, (SELECT AVG(m.carga_horaria) FROM usuarios m WHERE m.papel = 'professor' AND m.ativo = 1 " +
    "AND m.disciplina = u.disciplina AND m.carga_horaria > 0) AS media FROM usuarios u WHERE u.id = ?").bind(userId).first();
  const ch = chEfetiva(r);
  if (r && r.ch !== null && r.ch !== undefined && Number(r.ch) === 0) return 0;   // CH zero: fora da catalogação
  return ch > 0 ? cotaDaCh(ch) : COTA_MINIMA;
}

// Números do mês, professor por professor (ao vivo).
export async function linhasDoCiclo(env, c) {
  const { results: profs } = await env.DB.prepare(SQL_PROFESSORES + ' ORDER BY u.disciplina, u.nome').all();
  const { results: contas } = await env.DB.prepare(
    "SELECT c.professor_id AS id, u.nome, u.disciplina, u.carga_horaria AS ch, c.estado, COUNT(*) AS n FROM conferencias c JOIN usuarios u ON u.id = c.professor_id " +
    "WHERE c.estado <> 'esperando' AND c.respondido_em >= ? AND c.respondido_em < ? GROUP BY c.professor_id, c.estado").bind(c.inicioUtc, c.fimUtc).all();
  const linhas = new Map();
  for (const p of profs) {
    const ch = chEfetiva(p);
    linhas.set(p.id, { id: p.id, nome: p.nome, disciplina: p.disciplina, ch, cota: ch > 0 ? cotaDaCh(ch) : COTA_MINIMA, conferida: 0, problema: 0, descarte: 0 });
  }
  for (const r of contas) {   // quem respondeu no mês e já saiu continua no relatório daquele mês
    if (!linhas.has(r.id)) { const ch = Number(r.ch) || 0; linhas.set(r.id, { id: r.id, nome: r.nome, disciplina: r.disciplina, ch, cota: ch > 0 ? cotaDaCh(ch) : COTA_MINIMA, conferida: 0, problema: 0, descarte: 0 }); }
    linhas.get(r.id)[r.estado] = Number(r.n) || 0;
  }
  return [...linhas.values()].map(l => {
    const feitas = l.conferida + l.problema + l.descarte;
    return { ...l, feitas, pct: l.cota ? Math.min(1, feitas / l.cota) : 0 };
  }).sort((a, b) => a.disciplina.localeCompare(b.disciplina, 'pt') || a.nome.localeCompare(b.nome, 'pt'));
}

const chaveMes = c => 'catalogacao_mes_' + c.mes;
export async function fotoDoMes(env, c) {
  const r = await env.DB.prepare('SELECT valor FROM meta WHERE chave = ?').bind(chaveMes(c)).first();
  return r ? JSON.parse(r.valor) : null;
}
// Guarda a foto do mês que acabou (uma vez só). Devolve a foto.
export async function fecharMes(env, c, agora = new Date()) {
  const ja = await fotoDoMes(env, c);
  if (ja) return ja;
  const foto = { mes: c.mes, rotulo: c.rotulo, inicio: c.inicio, fim: c.fim, fechado_em: agora.toISOString(), linhas: await linhasDoCiclo(env, c) };
  await env.DB.prepare('INSERT OR IGNORE INTO meta (chave, valor) VALUES (?, ?)').bind(chaveMes(c), JSON.stringify(foto)).run();
  return (await fotoDoMes(env, c)) || foto;
}
// Os meses do ano até "ate" (ciclo). O "atual" (se vier) é contado ao vivo; os outros vêm da foto guardada.
// Mês sem foto (antes da cota mensal ou fechamento que falhou) é contado na hora, se for de 2027 em diante ou o pedido.
export const PRIMEIRO_MES = '2027-01';
export async function mesesDoAno(env, ano, ate, atual = null, pedido = null) {
  const meses = [];
  for (let m = 1; m <= 12; m++) {
    const c = cicloDoMes(ano, m);
    if (c.mes > ate.mes) break;
    if (atual && c.mes === atual.mes) { meses.push({ ...c, aberto: true, linhas: await linhasDoCiclo(env, c) }); continue; }
    const f = await fotoDoMes(env, c);
    if (f) meses.push({ ...c, aberto: false, fechado_em: f.fechado_em, linhas: f.linhas });
    else if (c.mes >= PRIMEIRO_MES || (pedido && c.mes === pedido.mes)) meses.push({ ...c, aberto: false, fechado_em: null, linhas: await linhasDoCiclo(env, c) });
  }
  return meses;
}
export function fimDoAno(ano) { return cicloDoMes(ano, 12); }

// ---------- Excel (sem fórmulas: os números já vêm prontos, e o arquivo abre igual em qualquer programa) ----------
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = n => { let s = ''; n++; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
// estilos: 1 título, 2 subtítulo, 3 cabeçalho, 4 texto, 5 número, 6 negrito, 7 número negrito, 8..12 % colorida, 13 % negrito, 14 seção
const pctEstilo = p => p < 0.25 ? 8 : p < 0.5 ? 9 : p < 0.75 ? 10 : p < 1 ? 11 : 12;
function planilha(linhas, larguras, mesclas = []) {
  const rows = linhas.map((cels, i) => cels ? '<row r="' + (i + 1) + '"' + (cels.alto ? ' ht="' + cels.alto + '" customHeight="1"' : '') + '>' + cels.map((c, j) => {
    if (c === null || c === undefined) return '';
    const v = typeof c === 'object' ? c : { v: c };
    const ref = col(j) + (i + 1), s = v.s ? ' s="' + v.s + '"' : '';
    if (v.v === '' || v.v === null || v.v === undefined) return v.s ? '<c r="' + ref + '"' + s + '/>' : '';
    return typeof v.v === 'number' ? '<c r="' + ref + '"' + s + '><v>' + v.v + '</v></c>' : '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v.v) + '</t></is></c>';
  }).join('') + '</row>' : '').join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    '<cols>' + larguras.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>' +
    '<sheetData>' + rows + '</sheetData>' + (mesclas.length ? '<mergeCells count="' + mesclas.length + '">' + mesclas.map(m => '<mergeCell ref="' + m + '"/>').join('') + '</mergeCells>' : '') + '</worksheet>';
}
const ESTILOS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="6"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF6E2026"/><name val="Arial"/></font>' +
  '<font><i/><sz val="10"/><color rgb="FF70676B"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FF6E2026"/><name val="Arial"/></font></fonts>' +
  '<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  ['98151D', 'E8A09A', 'F2C38B', 'F7D774', 'BFDF95', '8FD19E'].map(c => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + c + '"/><bgColor indexed="64"/></patternFill></fill>').join('') + '</fills>' +
  '<borders count="2"><border/><border><bottom style="thin"><color rgb="FFE4DCDF"/></bottom></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="15">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  [3, 4, 5, 6, 7].map(f => '<xf numFmtId="9" fontId="0" fillId="' + f + '" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>').join('') +
  '<xf numFmtId="9" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>';

export async function gerarXlsx(mes, meses, ano) {
  const L = mes.linhas;
  const soma = k => L.reduce((t, l) => t + (Number(l[k]) || 0), 0);
  const cota = soma('cota'), feitas = soma('feitas');
  const sub = mes.rotulo + ' (sexta ' + br(mes.inicio) + ' a quinta ' + br(mes.fim) + ')' + (mes.fechado_em ? '. Fechado em ' + br(dia(new Date(new Date(mes.fechado_em).getTime() - 3 * 3600e3))) + '.' : '. Mês em andamento.');
  const discs = [...new Set(L.map(l => l.disciplina))].sort((a, b) => a.localeCompare(b, 'pt'));
  const resumo = [
    [{ v: 'ATLAS · Relatório mensal de catalogação de questões', s: 1 }], [{ v: sub, s: 2 }], null,
    [{ v: 'Visão geral', s: 14 }],
    [{ v: 'Professores na catalogação', s: 4 }, { v: L.length, s: 7 }],
    [{ v: 'Cota somada do mês', s: 4 }, { v: cota, s: 7 }],
    [{ v: 'Questões catalogadas', s: 4 }, { v: feitas, s: 7 }],
    [{ v: '% da cota atingido', s: 4 }, { v: cota ? Math.min(1, feitas / cota) : 0, s: 13 }],
    [{ v: 'Professores com 100% da cota', s: 4 }, { v: L.filter(l => l.pct >= 1).length, s: 7 }],
    [{ v: 'Professores abaixo de 50%', s: 4 }, { v: L.filter(l => l.pct < 0.5).length, s: 7 }],
    null, [{ v: 'Por disciplina', s: 14 }],
    Object.assign(['Disciplina', 'Professores', 'Cota', 'Feitas', '% da cota'].map(v => ({ v, s: 3 })), { alto: 28 }),
    ...discs.map(d => { const ls = L.filter(l => l.disciplina === d), c = ls.reduce((t, l) => t + l.cota, 0), f = ls.reduce((t, l) => t + l.feitas, 0), p = c ? Math.min(1, f / c) : 0;
      return [{ v: d, s: 4 }, { v: ls.length, s: 5 }, { v: c, s: 5 }, { v: f, s: 5 }, { v: p, s: pctEstilo(p) }]; })
  ];
  const profs = [
    [{ v: 'Catalogação de questões · ' + mes.rotulo, s: 1 }], [{ v: 'Cota = CH × 5,25, arredondada, de 30 a 150. Feitas = conferida + com problema + descarte.', s: 2 }], null,
    Object.assign(['Professor', 'Disciplina', 'CH no mês', 'Cota do mês', 'Conferida', 'Com problema', 'Descarte', 'Feitas', '% da cota'].map(v => ({ v, s: 3 })), { alto: 30 }),
    ...L.map(l => [{ v: l.nome, s: 4 }, { v: l.disciplina, s: 4 }, { v: l.ch, s: 5 }, { v: l.cota, s: 5 }, { v: l.conferida, s: 5 }, { v: l.problema, s: 5 }, { v: l.descarte, s: 5 }, { v: l.feitas, s: 5 }, { v: l.pct, s: pctEstilo(l.pct) }]),
    [{ v: 'Total', s: 6 }, null, { v: soma('ch'), s: 7 }, { v: cota, s: 7 }, { v: soma('conferida'), s: 7 }, { v: soma('problema'), s: 7 }, { v: soma('descarte'), s: 7 }, { v: feitas, s: 7 }, { v: cota ? Math.min(1, feitas / cota) : 0, s: 13 }]
  ];
  const pessoas = new Map();
  for (const m of meses) for (const l of m.linhas) if (!pessoas.has(l.id)) pessoas.set(l.id, { nome: l.nome, disciplina: l.disciplina });
  const lista = [...pessoas.entries()].sort((a, b) => a[1].disciplina.localeCompare(b[1].disciplina, 'pt') || a[1].nome.localeCompare(b[1].nome, 'pt'));
  const porMes = Object.fromEntries(meses.map(m => [Number(m.mes.slice(5, 7)), Object.fromEntries(m.linhas.map(l => [l.id, l.pct]))]));
  const anoAba = [
    [{ v: '% da cota em cada mês de ' + ano, s: 1 }], [{ v: 'Meses fechados vêm da foto guardada pelo ATLAS no fechamento; o mês em andamento muda até a quinta.', s: 2 }], null,
    Object.assign(['Professor', 'Disciplina', ...MESES_CURTOS, 'Média'].map(v => ({ v, s: 3 })), { alto: 24 }),
    ...lista.map(([id, p]) => { const vals = MESES_CURTOS.map((_, i) => porMes[i + 1] && porMes[i + 1][id] !== undefined ? porMes[i + 1][id] : null);
      const tem = vals.filter(v => v !== null), media = tem.length ? tem.reduce((a, b) => a + b, 0) / tem.length : null;
      return [{ v: p.nome, s: 4 }, { v: p.disciplina, s: 4 }, ...vals.map(v => v === null ? { v: '', s: 5 } : { v, s: pctEstilo(v) }), media === null ? { v: '', s: 5 } : { v: media, s: pctEstilo(media) }]; })
  ];
  const ler = ['Como ler este relatório', '',
    'Mês da catalogação: vai de sexta a quinta e vira na noite da última quinta-feira de cada mês.',
    'Cota: CH (aulas semanais nas turmas que fazem provas no modelo ENEM) × 5,25, arredondada, no mínimo 30 e no máximo 150. Professor com CH 0 fica fora; sem CH cadastrada, vale a média da disciplina.',
    'Feitas: questões que o professor catalogou no mês (conferida, com problema ou descarte).',
    '% da cota: feitas ÷ cota. O professor vê só uma barra de avanço, sem números.',
    'Os números de cada mês são guardados pelo ATLAS no fechamento e não mudam depois, mesmo que a CH mude.',
    'O relatório chega na segunda-feira seguinte ao fechamento, às 8h.'].map((t, i) => [{ v: t, s: i === 0 ? 1 : 0 }]);
  const abas = [['Resumo', planilha(resumo, [34, 13, 10, 10, 11])], ['Professores', planilha(profs, [32, 16, 10, 11, 11, 12, 10, 9, 10])],
    ['Ano ' + ano, planilha(anoAba, [32, 16, ...MESES_CURTOS.map(() => 7), 8])], ['Como ler', planilha(ler, [130])]];
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zipar([
    { nome: '[Content_Types].xml', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      abas.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
    { nome: '_rels/.rels', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { nome: 'xl/workbook.xml', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' +
      abas.map(([n], i) => '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
    { nome: 'xl/_rels/workbook.xml.rels', dados: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      abas.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (abas.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>' },
    { nome: 'xl/styles.xml', dados: ESTILOS },
    ...abas.map(([, x], i) => ({ nome: 'xl/worksheets/sheet' + (i + 1) + '.xml', dados: x }))
  ]);
}

export const nomeXlsx = mes => 'ATLAS_catalogacao_' + mes.mes + '.xlsx';
export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Texto do e-mail mensal (HTML simples, sem imagens).
export function htmlDoEmail(mes) {
  const L = mes.linhas, cota = L.reduce((t, l) => t + l.cota, 0), feitas = L.reduce((t, l) => t + l.feitas, 0);
  const pc = x => Math.round(x * 100) + '%';
  const discs = [...new Set(L.map(l => l.disciplina))].sort((a, b) => a.localeCompare(b, 'pt')).map(d => {
    const ls = L.filter(l => l.disciplina === d), c = ls.reduce((t, l) => t + l.cota, 0), f = ls.reduce((t, l) => t + l.feitas, 0);
    return '<tr><td style="padding:3px 16px 3px 0">' + esc(d) + '</td><td style="padding:3px 16px 3px 0;text-align:center">' + f + '</td><td style="text-align:center">' + pc(c ? Math.min(1, f / c) : 0) + '</td></tr>';
  }).join('');
  return '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.6;color:#2a2326;max-width:760px">' +
    '<p>Bom dia a todos!</p><p>Segue o relatório da catalogação de questões de <b>' + esc(mes.rotulo) + '</b> (sexta, ' + br(mes.inicio) + ', a quinta, ' + br(mes.fim) + '), fechado pelo ATLAS.</p>' +
    '<p style="color:#6e2026;font-weight:bold;font-size:16px;margin:18px 0 4px">Resumo do mês</p><table style="font-size:14px;border-collapse:collapse">' +
    '<tr><td style="padding:3px 16px 3px 0">Professores na catalogação</td><td><b>' + L.length + '</b></td></tr>' +
    '<tr><td style="padding:3px 16px 3px 0">Questões catalogadas</td><td><b>' + feitas.toLocaleString('pt-BR') + '</b> de ' + cota.toLocaleString('pt-BR') + ' da cota somada (<b>' + pc(cota ? Math.min(1, feitas / cota) : 0) + '</b>)</td></tr>' +
    '<tr><td style="padding:3px 16px 3px 0">Professores com 100% da cota</td><td><b>' + L.filter(l => l.pct >= 1).length + '</b></td></tr>' +
    '<tr><td style="padding:3px 16px 3px 0">Professores abaixo de 50%</td><td><b>' + L.filter(l => l.pct < 0.5).length + '</b></td></tr></table>' +
    '<p style="color:#6e2026;font-weight:bold;font-size:16px;margin:18px 0 4px">Por disciplina</p><table style="font-size:14px;border-collapse:collapse"><tr style="color:#70676b;font-size:12px"><td>DISCIPLINA</td><td style="text-align:center;padding:0 16px">FEITAS</td><td>% DA COTA</td></tr>' + discs + '</table>' +
    '<p>O detalhe por professor e o histórico do ano estão no arquivo em anexo.</p>' +
    '<p style="border-top:1px solid #eee;padding-top:12px;color:#555;font-size:14px">Atenciosamente,<br><b>ATLAS</b> · Grupo Educacional Ideal<br><span style="font-size:12px;color:#888">Mensagem automática, enviada na segunda-feira seguinte ao fechamento de cada mês. Por favor, não responda a este e-mail.</span></p></div>';
}
