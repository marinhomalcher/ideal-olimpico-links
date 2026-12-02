// Questões repetidas com margem (01/12/2026, decisão do Marinho).
//
// A comparação letra por letra deixava passar a mesma questão depois de qualquer correção
// (referência tirada do texto, "1,0 hora" virando "1 hora", um "1." apagado do comando).
// Regra única, usada no envio do professor, do digitador e do lote do ADM e na fila do Supervisor:
//
//   REPETIDA  = enunciado (texto-base + textos extras + comando) com 60% ou mais em comum
//               E pelo menos 3 das 5 alternativas iguais (em qualquer ordem).
//               Se as alternativas não têm texto (só equação ou imagem) nas duas:
//               enunciado E comando com 60% ou mais em comum.
//               Se só uma das duas tem as alternativas separadas (a outra veio em bloco, das que
//               ficam para inserir à mão): enunciado em comum E 3 das 5 alternativas achadas
//               dentro do bloco, somando 25 letras ou mais.
//   PARECIDA  = as 5 alternativas iguais (e com texto de verdade: 60 letras ou mais somadas), mas o enunciado
//               é outro. Não trava o envio: aparece para o Supervisor e no lote do ADM, que decidem.
//               Alternativas genéricas ("I e II", "0, 1, 2, 3, 4") não contam.
//
// Não basta o texto-base ser igual: várias questões usam o mesmo texto com perguntas diferentes.
// Ficam de fora: equações, imagens, formatação, acentos, pontuação, maiúsculas e a referência.
// Medido no banco real em 01/12/2026: 340 repetidas com enunciado 89% a 100% igual; as novas, no máximo 50%.
// A mesma regra, em Python, está em importar-provas/semelhanca.py (fora do repositório).

export const MARGEM = 0.6;

// Tira as fórmulas (span.atlas-equation com os spans do KaTeX dentro) e as imagens.
function semFormulas(html) {
  html = String(html || '');
  let s = '', i = 0, m;
  const abre = /<span\b[^>]*class="[^"]*atlas-equation[^"]*"[^>]*>|<img\b[^>]*>/gi;
  while ((m = abre.exec(html))) {
    s += html.slice(i, m.index) + ' ';
    let fim = m.index + m[0].length;
    if (m[0][1] === 's' || m[0][1] === 'S') {
      const tag = /<span\b[^>]*>|<\/span>/gi; tag.lastIndex = fim; let nivel = 1, t;
      while (nivel > 0 && (t = tag.exec(html))) { nivel += t[0][1] === '/' ? -1 : 1; fim = t.index + t[0].length; }
    }
    i = fim; abre.lastIndex = fim;
  }
  return s + html.slice(i);
}

export function palavras(html) {
  return semFormulas(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().match(/[a-z0-9]+/g) || [];
}

// Índice guardado em itens.busca: as palavras de cada parte, já limpas.
export function indiceDe(dados) {
  const d = dados || {};
  const enun = [...palavras(d['texto-base'])];
  for (const t of Array.isArray(d.textos_extras) ? d.textos_extras : []) enun.push(...palavras(t && t.texto));
  const cmd = palavras(d.comando);
  enun.push(...cmd);
  return { e: enun.join(' '), c: cmd.join(' '), a: ['a', 'b', 'c', 'd', 'e'].map(l => palavras(d['alt-' + l]).join(' ')) };
}

function pares(texto) {
  const w = texto ? texto.split(' ') : [];
  if (w.length < 2) return new Set(w);
  const s = new Set();
  for (let i = 0; i < w.length - 1; i++) s.add(w[i] + ' ' + w[i + 1]);
  return s;
}

// Parte em comum de dois conjuntos de pares de palavras. Sobre o MENOR, para que a referência colada
// no fim de um dos textos não derrube a nota; com textos muito curtos (menos de 4 pares) vale a média
// dos dois tamanhos, senão uma palavra solta bastaria.
function emComum(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  const [p, g] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of p) if (g.has(x)) n++;
  return p.size < 4 ? 2 * n / (a.size + b.size) : n / p.size;
}

function levenshtein(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = cur;
  }
  return ant[b.length];
}
function trigramas(s) { const t = new Set(); for (let i = 0; i < s.length - 2; i++) t.add(s.slice(i, i + 3)); return t; }

// Duas alternativas são a mesma se, sem espaços, 80% batem: "1,0 hora" = "1 hora", "3horas" = "3 horas".
export function alternativasParecidas(x, y) {
  const a = x.replace(/ /g, ''), b = y.replace(/ /g, '');
  if (!a || !b) return false;
  if (a === b) return true;
  const maior = Math.max(a.length, b.length);
  if (maior - Math.min(a.length, b.length) > 0.2 * maior) return false;
  if (maior <= 40) return 1 - levenshtein(a, b) / maior >= 0.8;
  const ta = trigramas(a), tb = trigramas(b);
  let n = 0; for (const t of ta) if (tb.has(t)) n++;
  return 2 * n / (ta.size + tb.size) >= 0.8;
}

function preparar(ind) {
  return { ...ind, pe: pares(ind.e), pc: pares(ind.c), comTexto: ind.a.filter(Boolean).length,
    letras: ind.a.reduce((n, a) => n + a.replace(/ /g, '').length, 0) };
}

export function comparar(x, y) {
  const usados = new Set(); let iguais = 0;
  for (const a of x.a) {
    if (!a) continue;
    for (let j = 0; j < 5; j++) if (!usados.has(j) && alternativasParecidas(a, y.a[j])) { usados.add(j); iguais++; break; }
  }
  return { enunciado: emComum(x.pe, y.pe), comando: emComum(x.pc, y.pc), alternativas: iguais };
}

// Uma das duas veio em bloco: a questão que "fica para inserir à mão" porque as alternativas não
// foram separadas do texto (estão dentro de imagens, por exemplo). Aí as alternativas da outra são
// procuradas dentro do bloco: 3 das 5 achadas, com o enunciado em comum, é a mesma questão.
// Alternativa curta ("I e II", "dez") não conta, e as achadas têm de somar 25 letras: texto curto
// aparece em qualquer lugar.
const MIN_LETRAS_ALT = 4, MIN_LETRAS_ACHADAS = 25;
function dentroDoTexto(bloco, outra) {
  const e = ' ' + bloco.e + ' ';
  let n = 0, letras = 0;
  for (const a of outra.a) {
    const tam = a ? a.replace(/ /g, '').length : 0;
    if (tam >= MIN_LETRAS_ALT && e.includes(' ' + a + ' ')) { n++; letras += tam; }
  }
  return n >= 3 && letras >= MIN_LETRAS_ACHADAS;
}

export function veredito(x, y, c) {
  if (x.comTexto >= 3 && y.comTexto >= 3) {
    if (c.enunciado >= MARGEM && c.alternativas >= 3) return 'repetida';
    if (c.alternativas === 5 && x.letras >= 60 && y.letras >= 60) return 'parecida';
    return null;
  }
  if (c.enunciado < MARGEM) return null;
  const noBloco = y.comTexto >= 3 ? dentroDoTexto(x, y) : x.comTexto >= 3 ? dentroDoTexto(y, x) : false;
  return (noBloco || c.comando >= MARGEM) ? 'repetida' : null;
}

// candidatos: [{ id, codigo, situacao, busca (JSON do índice) }]. Devolve as repetidas primeiro, depois as parecidas,
// cada grupo da mais parecida para a menos; no máximo `limite`.
export function procurar(dados, candidatos, { excluirId = null, ignorar = new Set(), limite = 5 } = {}) {
  const x = preparar(indiceDe(dados));
  if (!x.e && !x.comTexto) return [];
  const achadas = [];
  for (const c of candidatos) {
    if (c.id === excluirId || ignorar.has(c.id)) continue;
    let y;
    try { y = preparar(typeof c.busca === 'string' ? JSON.parse(c.busca) : c.busca); } catch { continue; }
    const nota = comparar(x, y), tipo = veredito(x, y, nota);
    if (tipo) achadas.push({ id: c.id, codigo: c.codigo, situacao: c.situacao, tipo,
      enunciado: Math.round(nota.enunciado * 100), alternativas: nota.alternativas });
  }
  achadas.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'repetida' ? -1 : 1) || b.enunciado - a.enunciado || b.alternativas - a.alternativas);
  return achadas.slice(0, limite);
}
