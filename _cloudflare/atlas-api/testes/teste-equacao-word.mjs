// Equação no Word (16/12/2026): a que veio por lote guarda só o LaTeX e precisa sair como fórmula, não como código.
import { equacaoOmml, analisar } from '../prova-word.js';
let falhas = 0;
const ok = (nome, v) => { console.log((v ? 'ok      ' : 'FALHOU  ') + nome); if (!v) falhas++; };
const eq = latex => equacaoOmml(analisar('<span class="atlas-equation" data-latex="' + latex.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '">x</span>').children[0]);
ok('fração', /<m:f>/.test(eq('\\frac{1}{2}')) && !/\\frac/.test(eq('\\frac{1}{2}')));
ok('índice', /<m:sSub>/.test(eq('T_B=T_C')));
ok('segmento com traço', /<m:bar>/.test(eq('\\overline{AE}')));
ok('chapéu combinante', eq('\\hat{E}').includes('\u0302'));
ok('chave da função por partes', /<m:begChr m:val="{"\/><m:endChr m:val=""\/>/.test(eq('\\begin{cases}a&b\\\\c&d\\end{cases}')));
ok('matriz dentro de overset', /<m:m>/.test(eq('\\overset{X}{\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}}')));
ok('grau do MathType', /<m:sup><m:r>.*∘/.test(eq('E\u200b^{^\\circ}')) && !/<m:e><\/m:e>/.test(eq('E\u200b^{^\\circ}')));
ok('cos em pé', /<m:sty m:val="p"\/><\/m:rPr><m:t xml:space="preserve">cos/.test(eq('3\\cos x')));
ok('espaço em sen x, não em cos(x)', eq('\\sen x').includes('\u2009') && !eq('\\cos(x)').includes('\u2009'));
ok('LaTeX com erro continua como texto', eq('\\frac{1}').includes('\\frac{1}'));
console.log(falhas ? falhas + ' falha(s)' : 'TODOS OS TESTES PASSARAM');
process.exit(falhas ? 1 : 0);
