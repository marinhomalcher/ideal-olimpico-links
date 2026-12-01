/* ATLAS · Questões repetidas (01/12/2026)
   Comparação lado a lado de duas questões, com as palavras diferentes grifadas.
   Usado pelo professor (ao enviar), pelo Supervisor (na análise) e pelo ADM (no lote).
   Só texto: fórmulas e imagens aparecem como [fórmula] e [imagem]. Tudo é montado com textContent. */
(function () {
  const css = `
.atlas-rep-lado{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px}
@media(max-width:720px){.atlas-rep-lado{grid-template-columns:1fr}}
.atlas-rep-q{background:#fff;color:#30282b;border:1px solid #e6dadd;border-radius:9px;padding:10px 12px;font-size:13.5px;line-height:1.5;max-height:420px;overflow:auto;text-align:left}
.atlas-rep-q h4{margin:0 0 6px;font-size:12px;color:#70676b;text-transform:uppercase;letter-spacing:.04em}
.atlas-rep-q p{margin:0 0 6px}
.atlas-rep-q .atlas-rep-alt{margin:2px 0}
.atlas-rep-q .atlas-rep-alt.certa{color:#1f7a3f;font-weight:bold}
.atlas-rep-q mark{background:#ffe08a;color:inherit;padding:0 2px;border-radius:2px}
.atlas-rep-selos{margin:6px 0 0;display:flex;flex-wrap:wrap;gap:6px}
.atlas-rep-selo{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:bold;background:#fde2d6;color:#a8320a}
.atlas-rep-selo.cinza{background:#eee6e8;color:#5b5054}
.atlas-rep-selo.amarelo{background:#fff2c2;color:#7a5a00}
.atlas-rep-nota{font-size:12px;color:#70676b;margin:6px 0 0}
.repetida-box .atlas-rep-nota{color:#fff3ec}`;
  if (!document.getElementById('atlas-repetidas-css')) {
    const st = document.createElement('style'); st.id = 'atlas-repetidas-css'; st.textContent = css; document.head.append(st);
  }

  // HTML guardado da questão -> texto simples (sem executar nada: DOMParser não roda scripts).
  function texto(html) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    doc.querySelectorAll('.atlas-equation').forEach(n => n.replaceWith(' [fórmula] '));
    doc.querySelectorAll('img').forEach(n => n.replaceWith(' [imagem] '));
    doc.querySelectorAll('p,div,br,li,tr').forEach(n => n.after(' '));
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }
  const norm = w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // Palavras de "a" que não estão na sequência comum com "b" (LCS por palavra).
  function diferentes(a, b) {
    const x = a.map(norm), y = b.map(norm), n = x.length, m = y.length;
    if (n * m > 400000) return new Set();   // texto enorme: não grifa
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const marcadas = new Set(); let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) { if (x[i]) marcadas.add(i); i++; } else j++;
    }
    for (; i < n; i++) if (x[i]) marcadas.add(i);
    return marcadas;
  }
  function paragrafo(el, txt, outro, tag = 'p', classe = '') {
    const p = document.createElement(tag); if (classe) p.className = classe;
    const a = txt ? txt.split(' ') : [], marc = diferentes(a, outro ? outro.split(' ') : []);
    let buf = '';
    const solta = () => { if (buf) { p.append(buf); buf = ''; } };
    a.forEach((w, k) => {
      const sep = k ? ' ' : '';
      if (marc.has(k)) { buf += sep; solta(); const mk = document.createElement('mark'); mk.textContent = w; p.append(mk); }
      else buf += sep + w;
    });
    solta(); el.append(p); return p;
  }
  function partes(d) {
    d = d || {};
    const base = [texto(d['texto-base']), ...(Array.isArray(d.textos_extras) ? d.textos_extras.map(t => texto(t && t.texto)) : [])].filter(Boolean).join(' ');
    return { base, comando: texto(d.comando), alts: ['a', 'b', 'c', 'd', 'e'].map(l => texto(d['alt-' + l])), gabarito: String(d.gabarito || '').toLowerCase() };
  }
  function coluna(titulo, x, y) {
    const box = document.createElement('div'); box.className = 'atlas-rep-q';
    const h = document.createElement('h4'); h.textContent = titulo; box.append(h);
    if (x.base) paragrafo(box, x.base, y.base);
    if (x.comando) paragrafo(box, x.comando, y.comando);
    x.alts.forEach((t, k) => {
      const l = 'abcde'[k];
      const p = paragrafo(box, t || '—', y.alts[k] || '', 'div', 'atlas-rep-alt' + (x.gabarito === l ? ' certa' : ''));
      p.prepend(l + ') ');
    });
    return box;
  }
  function rotulo(r) {
    if (!r) return '';
    return 'enunciado ' + r.enunciado + '% igual · ' + r.alternativas + ' de 5 alternativas iguais';
  }
  const nomeSituacao = { analise: 'em análise', ajustes: 'aguardando ajuste', aprovado: 'aprovada', rascunho: 'rascunho', descartado: 'descartada' };
  // Painel: duas colunas (a minha e a do banco) + selos com as notas.
  function painel(minha, outra, { tituloMinha = 'A sua', tituloOutra = 'No banco', rep = null } = {}) {
    const wrap = document.createElement('div');
    if (rep) {
      const s = document.createElement('div'); s.className = 'atlas-rep-selos';
      const a = document.createElement('span'); a.className = 'atlas-rep-selo' + (rep.tipo === 'parecida' ? ' amarelo' : ''); a.textContent = 'enunciado ' + rep.enunciado + '% igual';
      const b = document.createElement('span'); b.className = 'atlas-rep-selo' + (rep.tipo === 'parecida' ? ' amarelo' : ''); b.textContent = rep.alternativas + ' de 5 alternativas iguais';
      const c = document.createElement('span'); c.className = 'atlas-rep-selo cinza'; c.textContent = rep.codigo + ' · ' + (nomeSituacao[rep.situacao] || rep.situacao);
      s.append(a, b, c); wrap.append(s);
    }
    const x = partes(minha), y = partes(outra);
    const lado = document.createElement('div'); lado.className = 'atlas-rep-lado';
    lado.append(coluna(tituloMinha, x, y), coluna(tituloOutra, y, x));
    const nota = document.createElement('p'); nota.className = 'atlas-rep-nota'; nota.textContent = 'As diferenças estão grifadas. Fórmulas e imagens não entram na comparação.';
    wrap.append(lado, nota);
    return wrap;
  }
  window.AtlasRepetidas = { painel, rotulo, texto, nomeSituacao };
})();
