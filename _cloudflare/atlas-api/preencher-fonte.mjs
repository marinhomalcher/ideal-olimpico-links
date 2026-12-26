// Preenche fonte e ano das questões que já estavam no banco (migração 0046). Só LÊ o banco e GRAVA um arquivo .sql;
// nada é alterado aqui. Uso, nesta pasta, depois de a migração estar aplicada e sem envio de lote em andamento:
//   node preencher-fonte.mjs "<pasta JÁ NO BANCO>" preencher.sql
//   npx wrangler d1 execute atlas-teste --remote --file preencher.sql     (só com o "pode fazer")
// Opções: --salvar linhas.json (guarda o que leu do banco); --banco linhas.json (usa o que já foi guardado).
// De onde vem cada questão, nesta ordem:
//   1) item_origem (lote e arquivo da prova, registrados no banco);
//   2) o mesmo texto num .lote.json (comando + alternativas; texto-base para desempatar);
//   3) medida do INEP gravada na questão ("ENEM 2015 ...").
// Se dois lotes com fonte ou ano diferentes têm o mesmo texto, a questão fica sem preencher e sai no relatório.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { fonteEAno } from './fonte.js';

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
export function limpo(html) {
  const s = String(html || '');
  const equacoes = [...s.matchAll(/data-(?:latex|tex|eq)="([^"]*)"/g)].map(m => m[1]).join(' ');
  return (s.replace(/<[^>]*>/g, ' ') + ' ' + equacoes).replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e) => ENTIDADES[e])
    .normalize('NFKC').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu, '');
}
const chaveCurta = d => ['comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'].map(k => limpo(d[k])).join('|');
const chaveCheia = d => chaveCurta(d) + '|' + limpo(d['texto-base']);
const MINIMO = 60;   // texto curto demais ("assinale a correta" + figuras) não identifica a questão

export function preparar(lotes) {
  const porProva = new Map(), cheia = new Map(), curta = new Map();
  const juntar = (mapa, chave, v) => { if (!mapa.has(chave)) mapa.set(chave, new Map()); mapa.get(chave).set(v.fonte + '/' + v.ano, v); };
  for (const lote of lotes) for (const q of lote.questoes || []) {
    const d = q.dados || q.rascunho || q.comparar;
    const caminho = q.original && q.original.caminho;
    const v = fonteEAno({ tags: d && d.tags, caminho, prova: lote.prova });
    if (!v.fonte && !v.ano) continue;
    if (!porProva.has(lote.prova)) porProva.set(lote.prova, v);
    if (!d || !d.comando) continue;
    juntar(cheia, chaveCheia(d), v);
    if (chaveCurta(d).length >= MINIMO) juntar(curta, chaveCurta(d), v);
  }
  return { porProva, cheia, curta };
}

export function casar(linha, idx) {
  if (linha.prova) {
    const doLote = idx.porProva.get(linha.prova) || {};
    const doArquivo = fonteEAno({ caminho: linha.caminho, prova: linha.prova });
    const v = { fonte: doArquivo.fonte || doLote.fonte || null, ano: doArquivo.ano || doLote.ano || null };
    if (v.fonte || v.ano) return { ...v, por: 'item_origem' };
  }
  const d = { ...linha, 'alt-a': linha.a, 'alt-b': linha.b, 'alt-c': linha.c, 'alt-d': linha.d, 'alt-e': linha.e, 'texto-base': linha.texto };
  for (const achado of [idx.cheia.get(chaveCheia(d)), idx.curta.get(chaveCurta(d))]) {
    if (!achado) continue;
    return achado.size === 1 ? { ...[...achado.values()][0], por: 'texto' } : { conflito: [...achado.keys()] };
  }
  const inep = /^ENEM[ _](\d{4})/i.exec(linha.medida || '');
  return inep ? { fonte: 'ENEM', ano: Number(inep[1]), por: 'inep' } : null;
}

export function gerarSql(linhas, idx) {
  const grupos = new Map(), rel = { total: linhas.length, item_origem: 0, texto: 0, inep: 0, sem: [], conflito: [], fontes: {} };
  for (const l of linhas) {
    const v = casar(l, idx);
    if (!v) { rel.sem.push(l.codigo); continue; }
    if (v.conflito) { rel.conflito.push(l.codigo + ' (' + v.conflito.join(' x ') + ')'); continue; }
    rel[v.por]++;
    const nome = (v.fonte || '(sem fonte)') + ' ' + (v.ano || '(sem ano)');
    rel.fontes[nome] = (rel.fontes[nome] || 0) + 1;
    const k = JSON.stringify([v.fonte, v.ano]);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(Number(l.id));
  }
  const texto = s => s === null ? 'NULL' : "'" + String(s).replace(/'/g, "''") + "'";
  const sql = [];
  for (const [k, ids] of grupos) {
    const [fonte, ano] = JSON.parse(k);
    for (let i = 0; i < ids.length; i += 500) {
      sql.push('UPDATE itens SET fonte = ' + texto(fonte) + ', ano_prova = ' + (ano || 'NULL') + ' WHERE fonte IS NULL AND ano_prova IS NULL AND id IN (' + ids.slice(i, i + 500).join(',') + ');');
    }
  }
  return { sql: sql.join('\n') + '\n', rel };
}

function baixarBanco() {
  const linhas = [];
  // O D1 recusa resposta acima de 50 MB (há questões antigas com imagem dentro do texto): a página encolhe quando precisa.
  for (let desde = 0, pagina = 1500; ;) {
    const sql = "SELECT i.id, i.codigo, o.prova, o.caminho, md.origem AS medida, " +
      ['comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e', 'texto-base'].map((c, k) => semImagem(c) + ' AS ' + ['comando', 'a', 'b', 'c', 'd', 'e', 'texto'][k]).join(', ') +
      ' FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = 1 ' +
      'LEFT JOIN item_origem o ON o.item_id = i.id LEFT JOIN item_medidas md ON md.item_id = i.id WHERE i.id > ' + desde + ' ORDER BY i.id LIMIT ' + pagina;
    let parte;
    try {
      const saida = execSync('npx wrangler d1 execute atlas-teste --remote --json --command "' + sql + '"',
        { cwd: path.dirname(fileURLToPath(import.meta.url)), encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
      parte = JSON.parse(saida.slice(saida.indexOf('[')))[0].results;
    } catch (e) {
      if (pagina > 1 && /maximum response size/.test(String(e.stdout) + String(e.stderr))) { pagina = Math.ceil(pagina / 4); continue; }
      throw new Error('Falha ao ler o banco: ' + String(e.stdout || e.message).slice(0, 600));
    }
    linhas.push(...parte);
    if (parte.length < pagina) return linhas;
    desde = parte[parte.length - 1].id;
    pagina = Math.min(1500, pagina * 2);
    console.log('  lidas ' + linhas.length + ' questões…');
  }
}
// Campo com imagem embutida (base64) volta só até a imagem: não entra na comparação de qualquer jeito.
function semImagem(campo) {
  const v = "json_extract(v.dados,'$." + campo + "')";
  return "CASE WHEN length(" + v + ") > 30000 THEN substr(" + v + ", 1, 30000) ELSE " + v + " END";
}

function lerLotes(pasta) {
  return fs.readdirSync(pasta, { recursive: true }).map(String).filter(n => /\.lote(\.v\d+)?\.json$/i.test(n))
    .map(n => JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8').replace(/^\uFEFF/, '')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--banco');
  const banco = i >= 0 ? args.splice(i, 2)[1] : null;
  const j = args.indexOf('--salvar');
  const guardar = j >= 0 ? args.splice(j, 2)[1] : null;
  const [pasta, saida] = args;
  if (!pasta || !saida) { console.error('Uso: node preencher-fonte.mjs "<pasta dos lotes>" preencher.sql [--salvar linhas.json | --banco linhas.json]'); process.exit(1); }
  const lotes = lerLotes(pasta);
  const linhas = banco ? JSON.parse(fs.readFileSync(banco, 'utf8')) : baixarBanco();
  if (guardar) fs.writeFileSync(guardar, JSON.stringify(linhas));
  const { sql, rel } = gerarSql(linhas, preparar(lotes));
  fs.writeFileSync(saida, sql);
  const preenchidas = rel.item_origem + rel.texto + rel.inep;
  console.log(lotes.length + ' lotes lidos; ' + rel.total + ' questões no banco.');
  console.log('Preenchidas: ' + preenchidas + ' (item_origem ' + rel.item_origem + ', texto ' + rel.texto + ', INEP ' + rel.inep + '). Sem origem: ' + rel.sem.length + '. Em conflito: ' + rel.conflito.length + '.');
  console.log(Object.entries(rel.fontes).sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => '  ' + k + ': ' + n).join('\n'));
  fs.writeFileSync(saida.replace(/\.sql$/i, '') + '.relatorio.json', JSON.stringify(rel, null, 1));
}
