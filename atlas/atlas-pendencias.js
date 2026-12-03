/* Pendências do Administrador (02/12/2026) — o quadro que substitui os e-mails ao ADM.
   Aparece no topo da área do Administrador e do painel /adm/. O que pede ação só sai da lista quando a
   ação é feita; os avisos saem com "Marcar como visto". Nada aqui usa innerHTML com dado do servidor.
     AtlasPendencias.montar(caixa, { api, base })   // base: '' nas páginas do ATLAS, '../atlas/' no /adm/ */
window.AtlasPendencias = (function () {
  const CSS = '.pend{border:2px solid #d9480f;border-radius:14px;background:#fff;padding:16px 20px 8px;margin:0 0 22px;box-shadow:0 6px 20px #d9480f1a;text-align:left}' +
    '.pend h2{margin:0 0 6px;font-size:18px;color:#a8320a;display:flex;align-items:center;gap:10px}.pend .pend-n{background:#d9480f;color:#fff;border-radius:999px;font-size:13px;padding:1px 10px}' +
    '.pend-linha{display:flex;gap:14px;align-items:center;border-top:1px solid #f0e6e8;padding:11px 0}.pend-ic{flex:0 0 26px;font-size:19px;text-align:center}' +
    '.pend-txt{flex:1;min-width:0}.pend-txt b{color:#30282b}.pend-txt small{display:block;color:#6b5f62;font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}' +
    '.pend-tag{display:inline-block;margin-left:8px;border-radius:999px;padding:1px 9px;font-size:11.5px;font-weight:700}.pend-tag.acao,.pend-tag.decisao{background:#ffe3d3;color:#a8320a}.pend-tag.aviso{background:#ece7e8;color:#5b4a4d}' +
    '.pend-btn{flex:0 0 auto;border-radius:8px;padding:9px 16px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;text-align:center;border:1px solid #98151d;background:#98151d;color:#fff;min-width:130px}' +
    '.pend-btn.leve{background:#fff;color:#30282b;border-color:#cbbfc2}.pend-btn[disabled]{opacity:.5;cursor:default}' +
    '.pend-lista{margin:0 0 6px 40px;padding:0;list-style:none}.pend-lista li{display:flex;gap:12px;align-items:center;border-top:1px dashed #eadfe2;padding:7px 0;font-size:13.5px}.pend-lista li span{flex:1;min-width:0}' +
    '.pend-lista .pend-btn{min-width:0;padding:5px 12px;font-size:13px}' +
    '.pend-nota{color:#6b5f62;font-size:12.5px;margin:8px 0 6px}.pend-elim{border-top:1px solid #f0e6e8;padding:8px 0}.pend-elim summary{cursor:pointer;color:#5b4a4d;font-weight:700;font-size:13.5px}' +
    '.pend-erro{color:#a21923;font-weight:700;font-size:13px;margin:6px 0}@media(max-width:640px){.pend-linha{flex-wrap:wrap}.pend-btn{min-width:0}.pend-lista{margin-left:0}}';
  const ICONES = { mao: '✍️', conserto: '🔧', impasse: '⚖️', prova: '📄', retirada: '🗑️', selecao: '📥', redacao: '📝' };
  const ROTULO = { acao: 'pede ação', decisao: 'pede decisão', aviso: 'aviso' };
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const q2 = n => 'Q' + String(n).padStart(2, '0');
  const dataBR = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/');

  function montar(caixa, { api, base = '' }) {
    if (!document.getElementById('pend-css')) { const st = el('style'); st.id = 'pend-css'; st.textContent = CSS; document.head.append(st); }
    const abertas = new Set();          // listas de lote que o ADM abriu
    let erro = '';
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
      l.append(el('span', 'pend-ic', ICONES[p.icone] || '🔔'));
      const t = el('div', 'pend-txt');
      const b = el('b', '', p.titulo);
      t.append(b, el('span', 'pend-tag ' + p.pede, ROTULO[p.pede] || p.pede), el('small', '', p.sub || ''));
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
            const ok = el('button', 'pend-btn leve', 'Já inseri'); ok.type = 'button';
            ok.addEventListener('click', () => agir(ok, '/api/adm/pendencias/lote/' + i.id + '/resolver'));
            li.append(ok); ul.append(li);
          }
          frag.append(ul);
        }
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
          const det = el('details', 'pend-elim');
          det.append(el('summary', '', 'Questões eliminadas dos lotes (' + d.eliminadas.length + ') — registro'));
          // "Marcar como visto": a eliminação continua valendo; a questão só sai deste quadro (02/12/2026)
          const todas = el('button', 'pend-btn leve', 'Marcar todas como vistas'); todas.type = 'button';
          todas.addEventListener('click', () => agir(todas, '/api/adm/pendencias/eliminadas/visto'));
          const topo = el('p', 'pend-nota'); topo.append(todas); det.append(topo);
          const ul = el('ul', 'pend-lista');
          for (const e of d.eliminadas) {
            const li = el('li');
            li.append(el('span', '', e.prova + ' · ' + q2(e.n) + ' · ' + (e.disciplina || '—') + ' · ' + e.motivo + (e.detalhe ? ' — ' + e.detalhe : '') + ' · ' + dataBR(e.criado_em)));
            const vis = el('button', 'pend-btn leve', 'Marcar como visto'); vis.type = 'button';
            vis.addEventListener('click', () => agir(vis, '/api/adm/pendencias/lote/' + e.id + '/visto'));
            const des = el('button', 'pend-btn leve', 'Desfazer'); des.type = 'button';
            des.addEventListener('click', () => agir(des, '/api/adm/pendencias/lote/' + e.id + '/desfazer'));
            li.append(vis, des); ul.append(li);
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
