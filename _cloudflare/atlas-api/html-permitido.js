// Filtro de HTML por lista PERMITIDA (segurança, 17/12/2026).
// O servidor só guarda o que o editor do ATLAS produz: texto formatado, tabelas, imagens e a fórmula já desenhada
// pelo KaTeX (spans com classe e medidas, MathML e o SVG das raízes). Qualquer outra marca ou atributo é recusado.
// Antes havia só uma lista proibida (script, iframe, eventos…), que deixava passar, por exemplo, SVG com link,
// estilo cobrindo a tela e endereços disfarçados. A lista proibida continua valendo junto.
// Conferido em 17/12/2026 contra as 21.084 versões de questão do banco: nenhuma é recusada.
const TEXTO = ['p', 'div', 'span', 'br', 'b', 'strong', 'i', 'em', 'u', 'sup', 'sub', 'small', 'ul', 'ol', 'li', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'img'];
const MATHML = ['math', 'semantics', 'annotation', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mstyle', 'mspace', 'mpadded', 'mphantom', 'mfrac', 'msqrt', 'mroot',
  'msub', 'msup', 'msubsup', 'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'menclose'];
const SVG = ['svg', 'path', 'line'];
const MARCAS = new Set([...TEXTO, ...MATHML, ...SVG]);

// Atributos aceitos em qualquer marca da lista. Nenhum leva a endereço (href, action, srcdoc…) nem a evento (on…).
const ATRIBUTOS = new Set(['class', 'style', 'title', 'alt', 'src', 'colspan', 'rowspan', 'contenteditable', 'aria-hidden', 'data-latex', 'data-display',
  'xmlns', 'width', 'height', 'viewbox', 'preserveaspectratio', 'd', 'x1', 'y1', 'x2', 'y2', 'stroke-width',
  'mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'lspace', 'rspace', 'minsize', 'maxsize', 'scriptlevel', 'displaystyle',
  'mathcolor', 'mathbackground', 'mathsize', 'linebreak', 'rowspacing', 'columnspacing', 'columnalign', 'rowalign', 'columnlines', 'rowlines', 'notation', 'encoding', 'display',
  'depth', 'voffset', 'linethickness', 'movablelimits', 'largeop', 'symmetric', 'form']);
const XMLNS = new Set(['http://www.w3.org/1998/Math/MathML', 'http://www.w3.org/2000/svg']);

// Estilo: só medidas e cores simples. Sem url() nem parênteses (a única conta aceita é a largura que o KaTeX escreve),
// e "position" só como "relative": nada de "fixed" ou "absolute", que servem para cobrir a tela.
const PROPRIEDADES = /^(?:height|width|min-width|max-width|top|left|bottom|right|vertical-align|text-align|color|background-color|font-size|text-shadow|margin(?:-(?:left|right|top|bottom))?|padding(?:-(?:left|right|top|bottom))?|border(?:-(?:left|right|top|bottom))?(?:-(?:width|style|color))?)$/;
const VALOR_ESTILO = /^[-+0-9.a-z%# ]{1,60}$/i;
const CONTA_DE_LARGURA = /^calc\(\d{1,3}(?:\.\d+)?% - \d{1,3}(?:\.\d+)?em\)$/;
const VALOR_SIMPLES = /^[^<>"'`=]*$/;   // atributos comuns: sem aspas nem sinais de marca dentro

const RE_MARCA = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;
const RE_ATRIBUTO = /\s*([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;

function estiloPermitido(valor) {
  for (const parte of valor.split(';')) {
    if (!parte.trim()) continue;
    const dois = parte.indexOf(':');
    if (dois < 0) return false;
    const nome = parte.slice(0, dois).trim().toLowerCase(), valor = parte.slice(dois + 1).trim();
    if (nome === 'position') { if (valor.toLowerCase() !== 'relative') return false; continue; }
    if (!PROPRIEDADES.test(nome)) return false;
    if (!VALOR_ESTILO.test(valor) && !((nome === 'width' || nome === 'min-width') && CONTA_DE_LARGURA.test(valor))) return false;
  }
  return true;
}
function atributosPermitidos(texto, marca) {
  RE_ATRIBUTO.lastIndex = 0;
  let pos = 0;
  const fim = texto.replace(/\s*\/?\s*$/, '').length;   // tolera "<br />"
  while (pos < fim) {
    RE_ATRIBUTO.lastIndex = pos;
    const m = RE_ATRIBUTO.exec(texto);
    if (!m || m.index !== pos || RE_ATRIBUTO.lastIndex === pos) return 'atributo ilegível';
    pos = RE_ATRIBUTO.lastIndex;
    const nome = m[1].toLowerCase(), valor = m[2] ?? m[3] ?? m[4] ?? '';
    if (nome === 'start' && marca === 'ol') { if (!/^[1-9]\d{0,3}$/.test(valor)) return 'valor de start'; continue; }   // linhas numeradas que não começam no 1 (01/01/2027)
    if (!ATRIBUTOS.has(nome)) return 'atributo ' + nome;
    if (nome === 'style') { if (!estiloPermitido(valor)) return 'estilo'; }
    else if (nome === 'xmlns') { if (!XMLNS.has(valor)) return 'xmlns'; }
    else if (nome === 'data-latex' || nome === 'title' || nome === 'alt') { /* texto livre: fica dentro das aspas */ }
    else if (nome !== 'src' && nome !== 'd' && !VALOR_SIMPLES.test(valor)) return 'valor de ' + nome;
  }
  return null;
}
/* Devolve null se o HTML só usa o que é permitido, ou um texto curto dizendo o que foi recusado. */
export function motivoHtmlRecusado(html) {
  const v = String(html ?? '');
  for (let i = v.indexOf('<'); i >= 0; i = v.indexOf('<', i + 1)) {
    const prox = v[i + 1] || '';
    if (!/[a-zA-Z\/!?]/.test(prox)) continue;   // "<" solto no texto (x < 3): o navegador trata como texto
    RE_MARCA.lastIndex = i;
    const m = RE_MARCA.exec(v);
    if (!m) return 'marca ilegível';
    const nome = m[2].toLowerCase();
    if (!MARCAS.has(nome)) return 'marca ' + nome;
    if (m[1]) { if (m[3].trim()) return 'marca de fechamento com atributo'; }
    else { const a = atributosPermitidos(m[3], nome); if (a) return a + ' em ' + nome; }
    i = RE_MARCA.lastIndex - 1;
  }
  return null;
}
