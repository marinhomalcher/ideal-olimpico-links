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
// 01/01/2027: trecho que não começa na linha 1 (atributo start)
const TRECHO = '<ol class="atlas-linhas" start="150"><li>Linha A</li><li>Linha B</li></ol>';
const w150 = htmlParaParagrafos(TRECHO, { imagens: () => null }).join('');
ok('Word: trecho que começa na linha 150', w150.includes('>150</w:t>') && w150.includes('>151</w:t>') && !w150.includes('>1</w:t>'), w150.slice(0, 160));
const { motivoHtmlRecusado } = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/html-permitido.js').href);
ok('Servidor: aceita o início da numeração só na lista e só com número', !motivoHtmlRecusado(TRECHO) && !!motivoHtmlRecusado('<ol start="1x"><li>a</li></ol>') && !!motivoHtmlRecusado('<p start="3">a</p>'));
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

// 16/12/2026: PNG com a marca "atlas-largura" sai na largura da imagem antiga; sem a marca, pelos próprios pixels
const { gerarCadernoDocx } = await import(pathToFileURL(REPO + '_cloudflare/atlas-api/prova-word.js').href);
const { inflateRawSync } = require('node:zlib');
const bloco = (tipo, dados) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length, 0); b.write(tipo, 4, 'latin1'); dados.copy(b, 8); return b; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1500, 0); ihdr.writeUInt32BE(750, 4);
const larguraNoWord = async (extra, lados = [1500, 750]) => {
  ihdr.writeUInt32BE(lados[0], 0); ihdr.writeUInt32BE(lados[1], 4);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), bloco('IHDR', ihdr), ...extra, bloco('IDAT', Buffer.alloc(4))]);
  const z = Buffer.from(await gerarCadernoDocx({ serie: 1, tipo: 'REG', bimestre: 1, modalidade: 'PART', ano: 2026, aplicacao: '2026-12-16' },
    [{ disciplina: 'Física', itens: [{ codigo: 'X1', dados: { 'texto-base': '<img src="atlas:img/' + 'a'.repeat(32) + '">', comando: 'c' } }] }], async () => new Uint8Array(png)));
  for (let i = 0; (i = z.indexOf('PK\x03\x04', i, 'latin1')) >= 0; i += 4) {
    const n = z.readUInt16LE(i + 26), ini = i + 30 + n + z.readUInt16LE(i + 28);
    if (z.toString('latin1', i + 30, i + 30 + n) !== 'word/document.xml') continue;
    const d = z.subarray(ini, ini + z.readUInt32LE(i + 18)), x = (z.readUInt16LE(i + 8) ? inflateRawSync(d) : d).toString();
    return Number((x.match(/<wp:extent cx="(\d+)"/) || [])[1]) / 360000;
  }
};
const marcada = await larguraNoWord([bloco('tEXt', Buffer.from('atlas-largura\0' + '300', 'latin1'))]), comum = await larguraNoWord([]);
const emPe = await larguraNoWord([], [1600, 2400]), emPeAntiga = await larguraNoWord([], [800, 1200]);
ok('Word: imagem em pé de 2400 px sai do mesmo tamanho da de 1200 px (cabe na página)', Math.abs(emPe - emPeAntiga) < 0.05 && emPe * 1.5 < 21, emPe + ' / ' + emPeAntiga);
ok('Word: imagem redesenhada sai do tamanho da antiga', Math.abs(marcada - 5.08) < 0.05 && Math.abs(comum - 17) < 0.05, marcada + ' / ' + comum);

// tela: página mínima com o editor do ATLAS
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/t.html') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/atlas/atlas-marca.css"><label for="texto-base">Texto</label><textarea id="texto-base"></textarea><div id="ver"></div><dialog id="equation-dialog"><b id="eq-title"></b><textarea id="equation-input"></textarea><div id="equation-preview"></div><p id="equation-error"></p><button id="equation-insert"></button></dialog><p id="status"></p><script src="/atlas/atlas-editor.js"></script><script>window.API=AtlasRich.setup();API.adicionar&&API.adicionar("texto-base")</script>'); }
  if (u === '/favicon.ico') { res.statusCode = 204; return res.end(); }   // o navegador pede sozinho; não é erro da tela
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
ok('Tela: o número da linha aparece à esquerda', num === 'counter(list-item)' || num === '"2"' || /2/.test(num), num);
await page.evaluate(() => { const li = document.querySelector('#texto-base li'); const r = document.createRange(); r.setStart(li.firstChild, 1); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); });
await page.click('.atlas-barra button[data-cmd="linhas"]');
const volta = await page.$eval('#texto-base', e => e.innerHTML);
ok('Editar: clicar de novo volta ao texto corrido', volta === '<p>Linha um<br>linha dois</p><p>Novo parágrafo</p>', volta);
const limpo150 = await page.evaluate(t => AtlasRich.clean(t), TRECHO);
ok('Editar: a limpeza guarda o início da numeração', limpo150 === TRECHO, limpo150);
const larguras = await page.evaluate(t => { const v = document.getElementById('ver'); const mede = h => { v.innerHTML = h; const li = v.querySelector('li:nth-child(2)'); return getComputedStyle(li, '::before').content; }; return mede(t); }, TRECHO);
ok('Tela: o número usa o contador da lista', larguras === 'counter(list-item)' || /151/.test(larguras), larguras);
await page.evaluate(t => { document.getElementById('texto-base').innerHTML = '<ol class="atlas-linhas"><li>Um</li><li>Dois</li></ol>' + t; }, TRECHO);
if (process.env.FOTO) await page.locator('#texto-base').screenshot({ path: process.env.FOTO });
ok('Tela: sem erros de JavaScript', !erros.length, erros.join(' | '));
await b.close(); srv.close();
for (const r of results) console.log(r[0], r[1], r[2]);
const f = results.filter(r => r[0] !== 'OK  ').length;
console.log(f + ' falha(s) de ' + results.length);
process.exit(f ? 1 : 0);
