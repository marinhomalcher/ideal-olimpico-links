/* Pendências do Administrador (02/12/2026) — o quadro que substitui os e-mails ao ADM.
   Aparece no topo da área do Administrador e do painel /adm/. O que pede ação só sai da lista quando a
   ação é feita; os avisos saem com "Marcar como visto". Nada aqui usa innerHTML com dado do servidor.
     AtlasPendencias.montar(caixa, { api, base })   // base: '' nas páginas do ATLAS, '../atlas/' no /adm/ */
window.AtlasPendencias = (function () {
  const CSS = '.pend{border:2px solid #d9480f;border-radius:14px;background:#fff;padding:16px 20px 8px;margin:0 0 22px;box-shadow:0 6px 20px #d9480f1a;text-align:left}' +
    '.pend h2{margin:0 0 6px;font-size:18px;color:#a8320a;display:flex;align-items:center;gap:10px}.pend .pend-n{background:#d9480f;color:#fff;border-radius:999px;font-size:13px;padding:1px 10px}' +
    '.pend-linha{display:flex;gap:14px;align-items:center;border-top:1px solid #f0e6e8;padding:11px 0}.pend-ic{flex:0 0 26px;font-size:19px;text-align:center}' +
    '.pend-txt{flex:1;min-width:0}.pend-txt b{color:#30282b}.pend-txt small{display:block;color:#6b5f62;font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}' +
    '.pend-tag{display:inline-block;margin-left:8px;border-radius:999px;padding:1px 9px;font-size:11.5px;font-weight:700}.pend-tag.acao,.pend-tag.decisao{background:#ffe3d3;color:#a8320a}.pend-tag.aviso{background:#ece7e8;color:#5b4a4d}.pend-tag.pend-prob{background:#fde3d6;color:#8a2d07}' +
    '.pend-btn{flex:0 0 auto;border-radius:8px;padding:9px 16px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;text-align:center;border:1px solid #98151d;background:#98151d;color:#fff;min-width:130px}' +
    '.pend-btn.leve{background:#fff;color:#30282b;border-color:#cbbfc2}.pend-btn[disabled]{opacity:.5;cursor:default}' +
    '.pend-lista{margin:0 0 6px 40px;padding:0;list-style:none}.pend-lista>li{display:flex;gap:12px;align-items:center;border-top:1px dashed #eadfe2;padding:7px 0;font-size:13.5px}.pend-lista>li>span{flex:1;min-width:0}' +
    '.pend-lista .pend-btn{min-width:0;padding:5px 12px;font-size:13px}.pend-lista>li.pend-elim-q{display:block;border-top:0;padding:2px 0 12px}' +
    '.pend-nota{color:#6b5f62;font-size:12.5px;margin:8px 0 6px}.pend-elim{border-top:1px solid #f0e6e8;padding:8px 0}.pend-elim summary{cursor:pointer;color:#5b4a4d;font-weight:700;font-size:13.5px}' +
    '.pend-aberta{background:#fffaf7;border:1px solid #f0d9cf;border-radius:12px;padding:16px 18px;margin:0 0 10px 40px}' +
    '.pend-origem{display:grid;grid-template-columns:repeat(4,auto);gap:6px 26px;font-size:13.5px;margin:0 0 12px}.pend-origem span{display:block;color:#8b7c80;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em}' +
    '.pend-motivo{background:#fff4e0;border-left:4px solid #c58a00;border-radius:8px;padding:9px 12px;font-size:14px;margin:0 0 12px;overflow-wrap:anywhere}' +
    '.pend-arq{display:flex;align-items:center;gap:10px;background:#f3eeef;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 14px}.pend-arq code{flex:1;min-width:0;font-size:12.5px;overflow-wrap:anywhere}.pend-arq .pend-btn{min-width:0;padding:6px 12px;font-size:13px}' +
    '.pend-questao{background:#fff;border:1px solid #e6dcdf;border-radius:10px;padding:14px 18px;font-family:Georgia,serif;font-size:15px;line-height:1.5;overflow-wrap:anywhere}.pend-questao p{margin:0 0 8px}.pend-questao img{max-width:100%;height:auto;display:block;margin:8px 0}' +
    '.pend-questao .pq-ref{font-size:12px;color:#6b5f62;text-align:right}.pend-questao .pq-tit{font-weight:700;font-size:13px;margin:10px 0 4px;font-family:Arial,Helvetica,sans-serif}' +
    '.pend-questao ol{list-style:none;padding:0;margin:8px 0 0}.pend-questao li{display:flex;gap:8px;padding:4px 8px;border-radius:6px}.pend-questao li.certa{background:#e8f5ec}.pend-questao li p{margin:0}.pend-questao li em{color:#1f6b3a;font-style:normal;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;white-space:nowrap}' +
    '.pend-leitura{font-size:12.5px;color:#6b5f62;margin:10px 0 0}.pend-acoes{display:flex;gap:10px;margin:14px 0 0;flex-wrap:wrap}.pend-acoes .pend-btn{min-width:0}' +
    '.pend-elimina{border:1px solid #e3a9ad;border-radius:10px;background:#fff;padding:12px 14px;margin:12px 0 0;font-size:14px}.pend-elimina label{display:block;margin:3px 0}.pend-elimina textarea{width:100%;box-sizing:border-box;border:1px solid #cbbfc2;border-radius:8px;padding:8px 10px;font:inherit;margin:6px 0 0}' +
    '@media(max-width:800px){.pend-origem{grid-template-columns:repeat(2,auto)}.pend-aberta{margin-left:0}}' +
    '.pend-erro{color:#a21923;font-weight:700;font-size:13px;margin:6px 0}@media(max-width:640px){.pend-linha{flex-wrap:wrap}.pend-btn{min-width:0}.pend-lista{margin-left:0}}';
  const ICONES = { mao:'lapis', conserto:'chave', impasse:'balanca', prova:'provas', retirada:'arquivo', selecao:'lotes', redacao:'lapis' };
  function iconePendencia(tipo, base) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', base + 'icones-a.svg#' + (ICONES[tipo] || 'sino'));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '22');
    svg.setAttribute('height', '22');
    svg.append(use);
    const caixa = el('span', 'pend-ic');
    caixa.append(svg);
    return caixa;
  }
  const ROTULO = { acao: 'pede ação', decisao: 'pede decisão', aviso: 'aviso' };
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const q2 = n => 'Q' + String(n).padStart(2, '0');
  const dataBR = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/');
  const MOTIVOS_ELIMINAR = ['Questão com erro grave', 'Fora do padrão da escola', 'Conteúdo desatualizado', 'Outro'];
  // ---- a questão que o digitador mandou para consertar, mostrada sem innerHTML: só as marcas que o ATLAS grava ----
  const TAGS_OK = { P: 1, BR: 1, B: 1, I: 1, EM: 1, STRONG: 1, U: 1, SUP: 1, SUB: 1, IMG: 1, DIV: 1, SPAN: 1, UL: 1, OL: 1, LI: 1, TABLE: 1, TBODY: 1, TR: 1, TD: 1, TH: 1 };
  const IMG_DO_ATLAS = /^https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?e=\d{1,12}&s=[0-9a-f]{64}$/;
  const KATEX = 'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min';
  let katexPedido = false;
  let SEM_IMAGENS = false;           // no painel /adm/ a página não deixa carregar as imagens do ATLAS
  function pedirKatex(depois) {      // as fórmulas só são desenhadas se a página deixar carregar o KaTeX; sem ele, aparece o LaTeX
    if (katexPedido || window.katex) return; katexPedido = true;
    const css = el('link'); css.rel = 'stylesheet'; css.href = KATEX + '.css'; css.crossOrigin = 'anonymous';
    css.integrity = 'sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG';
    const js = el('script'); js.src = KATEX + '.js'; js.crossOrigin = 'anonymous';
    js.integrity = 'sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE';
    js.addEventListener('load', depois);
    document.head.append(css, js);
  }
  function rico(html, destino, redesenhar) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const copia = no => {
      if (no.nodeType === 3) return document.createTextNode(no.nodeValue);
      if (no.nodeType !== 1 || !TAGS_OK[no.tagName]) return null;
      if (no.tagName === 'IMG') {
        if (SEM_IMAGENS) return el('em', 'pq-ref', '[imagem: veja na área do Administrador do ATLAS]');
        const src = no.getAttribute('src') || '';
        if (!IMG_DO_ATLAS.test(src)) return null;
        const im = el('img'); im.src = src; im.alt = 'Imagem da questão';
        const w = /(?:^|;)\s*width\s*:\s*([\d.]+(?:%|px))/i.exec(no.getAttribute('style') || '');
        if (w) im.style.width = w[1]; else im.style.maxWidth = '560px';
        return im;
      }
      if (no.tagName === 'SPAN' && no.classList.contains('atlas-equation')) {
        const latex = no.getAttribute('data-latex') || no.textContent || '';
        const f = el('span', 'atlas-equation');
        if (window.katex) { try { window.katex.render(latex, f, { throwOnError: false }); return f; } catch { /* mostra o texto */ } }
        else pedirKatex(redesenhar);
        f.textContent = latex; return f;
      }
      const e = document.createElement(no.tagName.toLowerCase());
      if (no.tagName === 'OL' && no.classList.contains('atlas-linhas')) { e.className = 'atlas-linhas'; const ini = no.getAttribute('start'); if (/^[1-9]\d{0,3}$/.test(ini || '')) e.setAttribute('start', ini); }   // linhas numeradas
      if (no.tagName === 'LI' && no.classList.contains('recuo')) e.className = 'recuo';
      for (const filho of no.childNodes) { const c = copia(filho); if (c) e.append(c); }
      return e;
    };
    for (const no of doc.body.childNodes) { const c = copia(no); if (c) destino.append(c); }
    return destino;
  }
  function questao(d, redesenhar) {
    const cx = el('div', 'pend-questao');
    const textos = [{ texto: d['texto-base'] || '', referencia: d.referencia || '' }].concat((d.textos_extras || []).map(t => ({ texto: (t && t.texto) || '', referencia: (t && t.referencia) || '' })))
      .filter(t => t.texto || t.referencia);
    textos.forEach((t, k) => {
      if (textos.length > 1) cx.append(el('p', 'pq-tit', 'TEXTO ' + (['I', 'II', 'III', 'IV', 'V'][k] || k + 1)));
      if (t.texto) cx.append(rico(t.texto, el('div'), redesenhar));
      if (t.referencia) cx.append(el('p', 'pq-ref', t.referencia));
    });
    cx.append(rico(d.comando, el('div', 'pq-cmd'), redesenhar));
    const ol = el('ol');
    for (const L of 'ABCDE') {
      const li = el('li'); if (d.gabarito === L) li.className = 'certa';
      li.append(el('span', '', L + ')'), rico(d['alt-' + L.toLowerCase()], el('span'), redesenhar));
      if (d.gabarito === L) li.append(el('em', '', '— gabarito'));
      ol.append(li);
    }
    cx.append(ol);
    return cx;
  }

  function montar(caixa, { api, base = '' }) {
    SEM_IMAGENS = !!base;
    if (!document.getElementById('pend-css')) { const st = el('style'); st.id = 'pend-css'; st.textContent = CSS; document.head.append(st); }
    const abertas = new Set();          // listas de lote e questões para consertar que o ADM abriu
    const eliminando = new Set();       // questões para consertar com a caixa do Eliminar aberta
    let erro = '';
    let elimAberta = false;             // a lista de eliminadas continua aberta quando o quadro é redesenhado
    async function agir(botao, caminho) {
      botao.disabled = true; erro = '';
      try { await api(caminho, { method: 'POST', body: {} }); }
      catch (e) { if (e.message === '__sessao__') return; erro = e.message; }
      await carregar();
    }
    function linha(p) {
      const frag = document.createDocumentFragment();
      const l = el('div', 'pend-linha');
      l.dataset.tipo = p.tipo;
      l.append(iconePendencia(p.icone, base));
      const t = el('div', 'pend-txt');
      const b = el('b', '', p.titulo);
      t.append(b, el('span', 'pend-tag ' + p.pede, ROTULO[p.pede] || p.pede));
      if (p.problema) t.append(el('span', 'pend-tag pend-prob', p.problema));
      t.append(el('small', '', p.sub || ''));
      l.append(t);
      if (p.tipo === 'lote') {
        const bt = el('button', 'pend-btn', abertas.has(p.chave) ? 'Fechar lista' : 'Abrir lista'); bt.type = 'button';
        bt.addEventListener('click', () => { abertas.has(p.chave) ? abertas.delete(p.chave) : abertas.add(p.chave); desenhar(ULTIMO); });
        l.append(bt); frag.append(l);
        if (abertas.has(p.chave)) {
          const ul = el('ul', 'pend-lista');
          for (const i of p.itens) {
            const li = el('li');
            li.append(el('span', '', q2(i.n) + ' · ' + (i.disciplina || '—') + ' · ' + (i.tipo === 'reprovada' ? 'reprovada por ' + i.por : 'não lida pela rotina') + (i.motivo ? ' — ' + i.motivo : '')));
            // 11/12/2026: um botão só. "Já inseri por fora" fica lá dentro, junto da questão, com confirmação.
            const ver = el('a', 'pend-btn', 'Ver questão'); ver.href = base + 'admin-enviar-lote.html?prova=' + encodeURIComponent(p.chave.slice(5)) + '&n=' + i.n + '&pend=' + i.id;
            li.append(ver); ul.append(li);
          }
          frag.append(ul);
        }
        return frag;
      }
      if (p.tipo === 'consertar') {
        const c = p.conserto;
        if (base || !c || !c.dados) {   // no painel /adm/ a página não deixa carregar as imagens do ATLAS: abre na tela de consertar
          const a = el('a', 'pend-btn', p.botao || 'Abrir'); a.href = base + p.link; l.append(a); frag.append(l); return frag;
        }
        const bt = el('button', 'pend-btn' + (abertas.has(p.chave) ? ' leve' : ''), abertas.has(p.chave) ? 'Fechar' : 'Ver a questão'); bt.type = 'button';
        const alternar = () => { abertas.has(p.chave) ? abertas.delete(p.chave) : abertas.add(p.chave); eliminando.delete(p.chave); desenhar(ULTIMO); };
        bt.addEventListener('click', alternar);
        l.append(bt); frag.append(l);
        if (!abertas.has(p.chave)) return frag;
        const cx = el('div', 'pend-aberta'); cx.dataset.conserto = c.id;
        const og = el('div', 'pend-origem');
        for (const [rot, val] of [['Prova', c.prova], ['Questão', c.n + (c.total ? ' de ' + c.total : '')], ['Disciplina', c.disciplina || '—'], ['Quem mandou', c.por]]) {
          const d = el('div'); d.append(el('span', '', rot), document.createTextNode(val)); og.append(d);
        }
        const daLeitura = c.origem === 'leitura';
        const mot = el('div', 'pend-motivo'); mot.append(el('b', '', daLeitura ? 'O que falta: ' : 'Motivo do digitador: '), document.createTextNode(c.motivo));
        // 12/12/2026: "D:\...\prova.docx · questão 54" → só o caminho para copiar; o número vai escrito à parte
        const mArq = String(c.arquivo || '').match(/^(.*?\.docx)\s*·\s*questão\s*(.+)$/i);
        const caminho = mArq ? mArq[1] : c.arquivo;
        const arq = el('div', 'pend-arq'); const copiar = el('button', 'pend-btn leve', 'Copiar o caminho'); copiar.type = 'button';
        copiar.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(caminho); copiar.textContent = 'Copiado'; } catch { copiar.textContent = 'Selecione e copie'; }
          setTimeout(() => { copiar.textContent = 'Copiar o caminho'; }, 2500);
        });
        arq.append(document.createTextNode('📄 Documento em: '), el('code', '', caminho), ...(mArq ? [el('b', '', ' — questão ' + mArq[2])] : []), copiar);
        cx.append(og, mot, arq, questao(c.dados, () => desenhar(ULTIMO)));
        if (c.avisos && c.avisos.length) cx.append(el('p', 'pend-leitura', 'Avisos da leitura automática: ' + c.avisos.map(a => (a.onde ? a.onde + ' — ' : '') + a.problema).join(' · ')));
        const acoes = el('div', 'pend-acoes');
        const editar = el('a', 'pend-btn', 'Abrir a questão — ajustar ou confirmar'); editar.href = base + p.link;
        const elim = el('button', 'pend-btn leve', 'Eliminar — não entra no banco'); elim.type = 'button'; elim.style.color = '#98151d';
        elim.addEventListener('click', () => { eliminando.has(p.chave) ? eliminando.delete(p.chave) : eliminando.add(p.chave); desenhar(ULTIMO); });
        const depois = el('button', 'pend-btn leve', 'Deixar para depois'); depois.type = 'button'; depois.addEventListener('click', alternar);
        acoes.append(editar, elim, depois);
        if (daLeitura) {   // caso raro: já foi inserida à mão por outro caminho
          const fora = el('button', 'pend-btn leve', 'Já inseri por fora'); fora.type = 'button'; fora.style.fontSize = '13px';
          fora.addEventListener('click', () => agir(fora, '/api/adm/pendencias/lote/' + c.id + '/resolver'));
          acoes.append(fora);
        }
        cx.append(acoes);
        if (eliminando.has(p.chave)) {
          const fe = el('div', 'pend-elimina'); fe.append(el('b', '', 'Eliminar a questão ' + q2(c.n) + '? Ela não entra no banco; fica só o registro.'));
          MOTIVOS_ELIMINAR.forEach((m, k) => { const lb = el('label'); const r = el('input'); r.type = 'radio'; r.name = 'pend-elim-' + c.id; r.value = m; if (!k) r.checked = true; lb.append(r, document.createTextNode(' ' + m)); fe.append(lb); });
          const det = el('textarea'); det.rows = 2; det.maxLength = 400; det.placeholder = 'Detalhe (opcional; obrigatório em "Outro")'; det.setAttribute('aria-label', 'Detalhe do motivo');
          const er = el('p', 'pend-erro'); const okb = el('button', 'pend-btn', 'Eliminar'); okb.type = 'button';
          okb.addEventListener('click', async () => {
            const marcado = fe.querySelector('input[type=radio]:checked'), motivo = marcado ? marcado.value : '', detalhe = det.value.replace(/\s+/g, ' ').trim();
            if (motivo === 'Outro' && detalhe.length < 3) { er.textContent = 'Explique o motivo.'; return; }
            okb.disabled = true;
            try { await api('/api/adm/lote/eliminar', { method: 'POST', body: { prova: c.prova, n: c.n, disciplina: c.disciplina, motivo, detalhe, dados: c.dados || undefined } }); }
            catch (e) { if (e.message !== '__sessao__') er.textContent = e.message; okb.disabled = false; return; }
            eliminando.delete(p.chave); abertas.delete(p.chave); await carregar();
          });
          const ac2 = el('div', 'pend-acoes'); ac2.append(okb); fe.append(det, er, ac2); cx.append(fe);
        }
        cx.append(el('p', 'pend-nota', daLeitura ? 'O que a leitura conseguiu ler já vem preenchido: complete o que falta (ou confira e aprove como está) e envie. A questão entra em análise e sai das Pendências sozinha.' : 'Ao enviar, a questão entra em análise como as outras do lote e sai das Pendências. O digitador vê na tela dele que você resolveu.'));
        frag.append(cx);
        return frag;
      }
      if (p.tipo === 'aviso') {
        if (p.link) { const a = el('a', 'pend-btn leve', 'Abrir'); a.href = base + p.link; l.append(a); }
        const bt = el('button', 'pend-btn leve', 'Marcar como visto'); bt.type = 'button';
        bt.addEventListener('click', () => agir(bt, '/api/adm/pendencias/avisos/' + p.aviso_id + '/visto'));
        l.append(bt);
      } else {
        const a = el('a', 'pend-btn', p.botao || 'Abrir'); a.href = base + (p.link || 'admin.html'); l.append(a);
      }
      frag.append(l);
      return frag;
    }
    let ULTIMO = null;
    function desenhar(d) {
      ULTIMO = d;
      caixa.replaceChildren();
      const vazio = !d || (!d.pendencias.length && !d.eliminadas.length);
      caixa.hidden = vazio && !erro;
      if (caixa.hidden) return;
      const box = el('section', 'pend'); box.id = 'pendencias-box';
      const h = el('h2', '', 'Pendências');
      h.append(el('span', 'pend-n', String(d ? d.pendencias.length : 0)));
      box.append(h);
      if (erro) box.append(el('p', 'pend-erro', erro));
      if (d) {
        if (!d.pendencias.length) box.append(el('p', 'pend-nota', 'Nenhuma pendência agora.'));
        for (const p of d.pendencias) box.append(linha(p));
        if (d.eliminadas.length) {
          const det = el('details', 'pend-elim'); det.open = elimAberta;
          det.addEventListener('toggle', () => { elimAberta = det.open; });
          det.append(el('summary', '', 'Questões eliminadas dos lotes (' + d.eliminadas.length + ') — registro'));
          // "Marcar como visto": a eliminação continua valendo; a questão só sai deste quadro (02/12/2026)
          const todas = el('button', 'pend-btn leve', 'Marcar todas como vistas'); todas.type = 'button';
          todas.addEventListener('click', () => agir(todas, '/api/adm/pendencias/eliminadas/visto'));
          const topo = el('p', 'pend-nota'); topo.append(todas); det.append(topo);
          const ul = el('ul', 'pend-lista');
          for (const e of d.eliminadas) {
            const li = el('li');
            li.append(el('span', '', e.prova + ' · ' + q2(e.n) + ' · ' + (e.disciplina || '—') + ' · ' + e.motivo + (e.detalhe ? ' — ' + e.detalhe : '') + ' · ' + dataBR(e.criado_em)));
            // 07/12/2026: ver a questão antes de marcar como visto ou desfazer
            const chave = 'elim:' + e.id, aberta = abertas.has(chave);
            const ver = el('button', 'pend-btn' + (aberta ? ' leve' : ''), aberta ? 'Fechar' : 'Ver questão'); ver.type = 'button';
            ver.addEventListener('click', () => { aberta ? abertas.delete(chave) : abertas.add(chave); desenhar(ULTIMO); });
            const vis = el('button', 'pend-btn leve', 'Marcar como visto'); vis.type = 'button';
            vis.addEventListener('click', () => agir(vis, '/api/adm/pendencias/lote/' + e.id + '/visto'));
            const des = el('button', 'pend-btn leve', 'Desfazer'); des.type = 'button';
            des.addEventListener('click', () => agir(des, '/api/adm/pendencias/lote/' + e.id + '/desfazer'));
            li.append(ver, vis, des); ul.append(li);
            if (aberta) {
              const cx = el('li', 'pend-elim-q'); cx.dataset.eliminada = e.id;
              if (e.dados) cx.append(questao(e.dados, () => desenhar(ULTIMO)));
              else cx.append(el('p', 'pend-nota', 'O texto desta questão não ficou guardado no ATLAS. Ela é a ' + q2(e.n) + ' da prova ' + e.prova + ', no Word.'));
              ul.append(cx);
            }
          }
          det.append(ul); box.append(det);
        }
        box.append(el('p', 'pend-nota', 'Os que pedem ação só saem da lista quando a ação é feita. Os avisos e as eliminadas saem com "Marcar como visto" (a eliminada continua eliminada). Nenhum e-mail é enviado a você.'));
      }
      caixa.append(box);
    }
    async function carregar() {
      try { desenhar(await api('/api/adm/pendencias')); }
      catch (e) { if (e.message !== '__sessao__') { erro = 'Não foi possível carregar as pendências: ' + e.message; desenhar(ULTIMO); } }
    }
    carregar();
    return { recarregar: carregar };
  }
  return { montar };
})();
