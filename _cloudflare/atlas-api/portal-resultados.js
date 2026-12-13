// Portal das Olimpíadas no ATLAS, bloco E (13/12/2026): Meu desempenho, Certificados e Minhas conquistas.
// Desempenho e certificados já estavam no ATLAS (o Apps Script só repassava); aqui o RA vem da sessão do aluno.
// Conquistas: o conquistas_portal.json (gerado no PC por ATUALIZAR_CONQUISTAS.bat) é enviado pelo ADM em
// /adm/olimpiadas.html e fica no R2 (conquistas/conquistas_portal.json). Antes ficava no Google Drive.
import { RedacaoError } from './redacao-cadastros.js';
import { rotaDesempenhoPortal } from './desempenho.js';
import { rotaCertificadosPortal } from './certificados.js';

const erro = mensagem => { throw new RedacaoError(400, mensagem); };
export const CONQUISTAS_CHAVE = 'conquistas/conquistas_portal.json';
const SHAREPOINT = /^https:\/\/grupoideal\.sharepoint\.com\//;

/* Erros das rotas antigas (HttpError com status) viram as mensagens que o Apps Script mostrava. */
async function chamar(nome, f) {
  try { return await f(); }
  catch (e) {
    if (e instanceof RedacaoError) throw e;
    if (e && e.status === 404) erro('Documento não encontrado.');
    console.error('portal ' + nome, e && e.message);
    erro('Não foi possível abrir o ' + nome + ' agora. Tente de novo em instantes.');
  }
}

async function meuDesempenho(ctx, [t]) {
  const { aluno } = await ctx.sessao(t);
  const d = await chamar('Meu desempenho', () => rotaDesempenhoPortal(ctx.env, '/api/portal/desempenho', { ra: aluno.ra }, ctx.hojeSP));
  return { ano: d.ano, provas: d.provas,
    documentos: (d.documentos || []).map(x => ({ id: x.id, bimestre: x.bimestre, prova: x.prova, paginas: x.paginas, liberado_em: x.liberado_em })) };
}
async function paginasDesempenho(ctx, [t, id]) {
  const { aluno } = await ctx.sessao(t);
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > 1e9) erro('Documento não encontrado.');
  const d = await chamar('Meu desempenho', () => rotaDesempenhoPortal(ctx.env, '/api/portal/desempenho/paginas', { ra: aluno.ra, id: n }, ctx.hojeSP));
  const links = (d.links || []).filter(l => SHAREPOINT.test(String(l)));
  if (!links.length) erro('Não foi possível abrir agora. Tente de novo em instantes.');
  return { bimestre: d.bimestre, prova: d.prova, titulo: d.titulo, links, cartao: d.cartao || null };
}
async function meusCertificados(ctx, [t]) {
  const { aluno } = await ctx.sessao(t);
  const d = await chamar('Certificados', () => rotaCertificadosPortal(ctx.env, { ra: aluno.ra }));
  const certificados = (d.certificados || []).filter(x => x && Number.isInteger(Number(x.ano)) && typeof x.nome === 'string')
    .map(x => ({ ano: Number(x.ano), nome: String(x.nome).slice(0, 120), tamanho: Number(x.tamanho) || 0, url: SHAREPOINT.test(String(x.url || '')) ? String(x.url) : '' }));
  return { certificados, anos: (d.anos || []).map(Number).filter(Number.isInteger) };
}

/* ---------- conquistas ---------- */
/* Confere o JSON da ferramenta ({ formato: 1, linhas: [[ano, '#CAT', {...}], [ano, ra, [[id, tipo, rotulo, fase], ...]]], participantes }),
   com as mesmas regras do Apps Script, e devolve o resumo já montado para o portal. */
export function resumirConquistas(json) {
  if (!json || json.formato !== 1 || !Array.isArray(json.linhas)) return { erro: 'o formato não é o esperado (formato 1).' };
  const catalogo = {}, catAno = {}, participou = {}, porRa = {}, primeiro = {}, anos = new Set(), comps = new Set();
  let premios = 0;
  for (let i = 0; i < json.linhas.length; i++) {
    const l = json.linhas[i];
    if (!Array.isArray(l)) return { erro: 'linha ' + (i + 1) + ' fora do padrão.' };
    const ano = Number(l[0]), ra = String(l[1] || ''), d = l[2];
    if (!(ano >= 2000 && ano <= 2100)) return { erro: 'linha ' + (i + 1) + ' sem ano válido.' };
    anos.add(ano);
    if (ra === '#CAT') {
      if (!d || typeof d !== 'object' || Array.isArray(d)) return { erro: 'catálogo de ' + ano + ' inválido.' };
      participou[ano] = Object.keys(d);
      for (const id of Object.keys(d)) {
        comps.add(ano + ':' + id);
        const velho = catalogo[id];
        // Nome e sigla do ano mais recente; área conhecida nunca é trocada por "Outras".
        if (!velho || ano > catAno[id]) { catalogo[id] = Object.assign({}, d[id], velho && d[id] && d[id].a === 'Outras' ? { a: velho.a } : {}); catAno[id] = ano; }
        else if (velho.a === 'Outras' && d[id] && d[id].a !== 'Outras') velho.a = d[id].a;
      }
    } else {
      if (!/^\d{5}$/.test(ra) || !Array.isArray(d)) return { erro: 'linha ' + (i + 1) + ' (' + ano + ') sem RA de 5 dígitos ou sem lista de premiações.' };
      if (!d.every(x => Array.isArray(x) && x.length === 4 && ['ouro', 'prata', 'bronze', 'mencao'].includes(x[1]))) return { erro: 'premiações do RA ' + ra + ' em ' + ano + ' fora do padrão.' };
      (porRa[ra] = porRa[ra] || []).push(...d.map(x => [ano, ...x]));
      premios += d.length;
    }
  }
  if (json.participantes && typeof json.participantes === 'object') {
    for (const anoTxt of Object.keys(json.participantes)) {
      const ano = Number(anoTxt), lista = json.participantes[anoTxt];
      if (!(ano >= 2000 && ano <= 2100) || !Array.isArray(lista)) return { erro: 'lista de participantes de ' + anoTxt + ' inválida.' };
      anos.add(ano);
      for (const r of lista.map(String).filter(r => /^\d{5}$/.test(r))) if (!primeiro[r] || ano < primeiro[r]) primeiro[r] = ano;
    }
  }
  const alunos = Object.keys(porRa).length;
  return { premios, alunos, competicoes: comps.size,
    dados: { anos: [...anos].sort((a, b) => b - a), catalogo, participou, porRa, primeiro } };
}

let cacheConq = null;   // { etag, dados, atualizadoEm } por isolado do Worker
async function lerConquistas(env) {
  if (!env.IMAGENS) return null;
  const cab = await env.IMAGENS.head(CONQUISTAS_CHAVE);
  if (!cab) return null;
  if (cacheConq && cacheConq.etag === cab.etag) return cacheConq;
  const obj = await env.IMAGENS.get(CONQUISTAS_CHAVE);
  if (!obj) return null;
  const r = resumirConquistas(JSON.parse(await obj.text()));
  if (r.erro) return null;
  cacheConq = { etag: cab.etag, dados: r.dados, atualizadoEm: (cab.customMetadata && cab.customMetadata.atualizadoEm) || '' };
  return cacheConq;
}
async function minhasConquistas(ctx, [t]) {
  const { aluno } = await ctx.sessao(t);
  const c = await lerConquistas(ctx.env);
  const b = c ? c.dados : { anos: [], catalogo: {}, participou: {}, porRa: {}, primeiro: {} };
  const anoAtual = ctx.ano();
  const primeiroAno = b.primeiro[aluno.ra] || null;
  const anosAluno = [];
  for (let a = anoAtual; a >= (primeiroAno || anoAtual); a--) anosAluno.push(a);
  return { atualizadoEm: c ? c.atualizadoEm : '', anos: b.anos, catalogo: b.catalogo, participou: b.participou,
    conquistas: b.porRa[aluno.ra] || [], primeiroAno, anosAluno, anoAtual };
}

/* ADM: envia o JSON novo (substitui o anterior) e consulta o atual. Chamado de rotaOlimpiadasAdm. */
export async function conquistasAdm(env, metodo, corpoTexto, quem, registrar, agoraTxt) {
  if (!env.IMAGENS) throw new RedacaoError(503, 'Armazenamento indisponível.');
  if (metodo === 'GET') {
    const cab = await env.IMAGENS.head(CONQUISTAS_CHAVE);
    return { ok: true, arquivo: cab ? { atualizadoEm: cab.customMetadata?.atualizadoEm || '', por: cab.customMetadata?.por || '', resumo: cab.customMetadata?.resumo || '' } : null };
  }
  let json;
  try { json = JSON.parse(corpoTexto); } catch { erro('O arquivo não é um JSON válido. Gere-o de novo com ATUALIZAR_CONQUISTAS.bat.'); }
  const r = resumirConquistas(json);
  if (r.erro) erro('Não consegui usar o arquivo: ' + r.erro + ' O portal continua com os dados anteriores.');
  const resumo = r.premios + ' premiações de ' + r.alunos + ' alunos em ' + r.competicoes + ' competições. Anos: ' + (r.dados.anos.join(', ') || 'nenhum') + '.';
  await env.IMAGENS.put(CONQUISTAS_CHAVE, corpoTexto, { httpMetadata: { contentType: 'application/json' }, customMetadata: { atualizadoEm: agoraTxt, por: quem, resumo } });
  cacheConq = null;
  await registrar(env, 'olimpiadas_conquistas', { adm: quem, resumo });
  return { ok: true, arquivo: { atualizadoEm: agoraTxt, por: quem, resumo } };
}

export const OPERACOES_RESULTADOS = {
  meuDesempenho: [1, meuDesempenho], paginasDesempenho: [2, paginasDesempenho], meusCertificados: [1, meusCertificados], minhasConquistas: [1, minhasConquistas]
};
