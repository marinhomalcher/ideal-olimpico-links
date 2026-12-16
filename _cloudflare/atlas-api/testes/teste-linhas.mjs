// Texto com as linhas numeradas (12/12/2026): Editar (botão "Numerar as linhas"), CSS das telas e Word do Diagramador.
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'OK  ' : 'FALHOU', name, String(extra).slice(0, 160)]);

// Word: só o número (cinza), sem ponto; começo de parágrafo recuado
const { htmlParaParagrafos } = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/prova-word.js').href);
const w = htmlParaParagrafos('<ol class="atlas-linhas"><li class="recuo">Primeira linha</li><li>segunda linha</li></ol><ol><li>item</li></ol>', { imagens: () => null }).join('');
ok('Word: linha numerada leva o número em cinza, sem ponto', w.includes('<w:color w:val="808285"/>') && w.includes('>1</w:t>') && w.includes('>2</w:t>') && w.includes('Primeira linha'), w.slice(0, 160));
ok('Word: lista comum continua com "1."', w.includes('>1.</w:t>'));
// 13/12/2026: tabela em LaTeX (array com \hline) vira tabela do Word; fração montada com array continua fração
const lt = 'x \\begin{array}{|c|c|}\\hline \\textbf{Dia} & \\textbf{Horas} \\\\ \\hline \\text{Segunda} & 1{,}5 \\\\ \\hline \\end{array}';
const wt = htmlParaParagrafos('<p><span class="atlas-equation" data-latex="' + lt.replace(/&/g, '&amp;') + '"></span></p>', { imagens: () => null }).join('');
ok('Word: tabela em LaTeX vira tabela com cabeçalho em negrito e vírgula', wt.includes('<w:tbl>') && wt.includes('<w:b/>') && wt.includes('>1,5</w:t>') && wt.includes('>Segunda</w:t>'), wt.slice(0, 160));
// 16/12/2026: R$ e itálico dentro da tabela em LaTeX
const lr = '\\begin{array}{|c|c|}\\hline \\textbf{Custo (R\\$)} & \\textit{T}\\text{ < 0} \\\\ \\hline \\text{a} & \\text{10\\%} \\\\ \\hline \\end{array}';
const wr = htmlParaParagrafos('<p><span class="atlas-equation" data-latex="' + lr.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '"></span></p>', { imagens: () => null }).join('');
ok('Word: tabela em LaTeX aceita R$ e itálico', wr.includes('>Custo (R$)</w:t>') && wr.includes('<w:i/>') && wr.includes('10%') && !wr.includes('textit'), wr.slice(0, 160));
const wf = htmlParaParagrafos('<p><span class="atlas-equation" data-latex="\\begin{array}{c}a\\\\ \\hline b\\end{array}"></span></p>', { imagens: () => null }).join('');
ok('Word: array de uma coluna (fração) não vira tabela', !wf.includes('<w:tbl>'));

// tela: página mínima com o editor do ATLAS
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/t.html') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/atlas/atlas-marca.css"><label for="texto-base">Texto</label><textarea id="texto-base"></textarea><div id="ver"></div><dialog id="equation-dialog"><b id="eq-title"></b><textarea id="equation-input"></textarea><div id="equation-preview"></div><p id="equation-error"></p><button id="equation-insert"></button></dialog><p id="status"></p><script src="/atlas/atlas-editor.js"></script><script>window.API=AtlasRich.setup();API.adicionar&&API.adicionar("texto-base")</script>'); }
  const f = REPO + u.slice(1);
  if (!fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', f.endsWith('.css') ? 'text/css' : 'application/javascript'); res.end(fs.readFileSync(f));
}).listen(0);
const porta = srv.address().port;
const b = await chromium.launch();
const page = await b.newPage();
const erros = []; page.on('pageerror', e => erros.push(e.message)); page.on('console', m => m.type() === 'error' && erros.push(m.text()));
await page.goto('http://127.0.0.1:' + porta + '/t.html');
await page.waitForSelector('#texto-base[contenteditable]');
const barra = await page.evaluate(() => (document.querySelector('.atlas-barra')?.outerHTML || 'sem barra'));
ok('Editar: a barra tem o botão "Numerar as linhas"', barra.includes('data-cmd="linhas"'), barra + ' ' + erros.join(' | '));
if (!barra.includes('data-cmd="linhas"')) { console.log(results); process.exit(1); }
await page.evaluate(() => { const ed = document.getElementById('texto-base'); ed.innerHTML = '<p>Linha um<br>linha dois</p><p>Novo parágrafo</p>'; ed.focus();
  const r = document.createRange(); r.setStart(ed.firstChild.firstChild, 2); r.setEnd(ed.lastChild.firstChild, 3); getSelection().removeAllRanges(); getSelection().addRange(r); });
await page.click('.atlas-barra button[data-cmd="linhas"]');
const html = await page.$eval('#texto-base', e => e.innerHTML);
ok('Editar: o trecho vira linhas numeradas, uma por linha', html === '<ol class="atlas-linhas"><li class="recuo">Linha um</li><li>linha dois</li><li class="recuo">Novo parágrafo</li></ol>', html);
const limpo = await page.evaluate(() => AtlasRich.clean(document.getElementById('texto-base').innerHTML));
ok('Editar: a limpeza do texto guarda as linhas numeradas', limpo.includes('<ol class="atlas-linhas">') && limpo.includes('<li class="recuo">'), limpo);
const num = await page.$eval('#texto-base ol.atlas-linhas li:nth-child(2)', li => getComputedStyle(li, '::before').content);
ok('Tela: o número da linha aparece à esquerda', num === 'counter(lin)' || num === '"2"' || /2/.test(num), num);
await page.evaluate(() => { const li = document.querySelector('#texto-base li'); const r = document.createRange(); r.setStart(li.firstChild, 1); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); });
await page.click('.atlas-barra button[data-cmd="linhas"]');
const volta = await page.$eval('#texto-base', e => e.innerHTML);
ok('Editar: clicar de novo volta ao texto corrido', volta === '<p>Linha um<br>linha dois</p><p>Novo parágrafo</p>', volta);
ok('Tela: sem erros de JavaScript', !erros.length, erros.join(' | '));
await b.close(); srv.close();
for (const r of results) console.log(r[0], r[1], r[2]);
const f = results.filter(r => r[0] !== 'OK  ').length;
console.log(f + ' falha(s) de ' + results.length);
process.exit(f ? 1 : 0);
