// Botões em 3D (pedido do Marinho, mockup aprovado em 10/12/2026: mockups-visual-novo/decisoes/botoes-3d.png).
// Vale para TODOS os botões do ATLAS (Professor, Supervisor, ADM, Redação, colaborador e o painel /adm/):
//  1. parado: o botão tem uma "base" embaixo e parece saltado;
//  2. no clique: ele afunda (desce e a base some);
//  3. esperando o servidor: fica meio afundado, com uma rodinha girando, e os outros botões do mesmo grupo
//     ficam apagados (só visual: o "disabled" de cada tela continua com a própria tela).
// Só ganham a base os botões que têm fundo ou borda (links e "← Voltar" sem moldura ficam como estão).
(function () {
  if (window.__atlasBotoes) return; window.__atlasBotoes = true;
  const css = `
.b3d{transition:transform .08s ease,box-shadow .08s ease,filter .08s ease;box-shadow:0 4px 0 rgba(40,10,20,.22),0 6px 12px rgba(40,10,20,.10)!important;position:relative}
.b3d:not(:disabled):not([aria-disabled="true"]):active,.b3d.b3d-apertado{transform:translateY(3px)!important;box-shadow:0 1px 0 rgba(40,10,20,.22),0 2px 3px rgba(40,10,20,.08)!important;filter:brightness(.95)}
.b3d:disabled{box-shadow:0 2px 0 rgba(40,10,20,.10)!important}
.b3d.b3d-ocupado{transform:translateY(2px)!important;box-shadow:0 2px 0 rgba(40,10,20,.22)!important;cursor:progress!important}
.b3d.b3d-ocupado::before{content:"";display:inline-block;width:.85em;height:.85em;margin-right:.5em;vertical-align:-.1em;border:2.5px solid currentColor;border-right-color:transparent;border-radius:50%;animation:b3d-gira .7s linear infinite}
.b3d-grupo-ocupado>.b3d:not(.b3d-ocupado){opacity:.5;pointer-events:none}
@keyframes b3d-gira{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.b3d{transition:none}.b3d.b3d-ocupado::before{animation-duration:2s}}`;
  const st = document.createElement('style'); st.id = 'atlas-botoes-css'; st.textContent = css;
  (document.head || document.documentElement).append(st);

  const SEL = 'button, input[type="submit"], input[type="button"], a.primary, a.secondary, a.pend-btn, a.btn, a.botao';
  const transparente = c => !c || c === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(c);
  function temMoldura(el) {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return null;   // ainda escondido: decide quando aparecer
    const borda = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && !transparente(s.borderTopColor);
    const fundo = !transparente(s.backgroundColor) || (s.backgroundImage && s.backgroundImage !== 'none');
    return borda || fundo;
  }
  function marcar(el) {
    if (el.classList.contains('b3d') || el.dataset.b3d === 'nao' || el.closest('[data-b3d="nao"]')) return;
    if (el.closest('.rich-toolbar, .toolbar, [role="toolbar"], .atlas-img-menu')) return;   // barras do editor: pequenas demais
    const m = temMoldura(el);
    if (m === true) el.classList.add('b3d');
    else if (m === false) el.dataset.b3d = 'nao';
  }
  let fila = false;
  function varrer() { fila = false; document.querySelectorAll(SEL).forEach(marcar); }
  function agendar() { if (!fila) { fila = true; requestAnimationFrame(varrer); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', varrer); else varrer();
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  // botão que aparece ao passar o mouse ou ao ser clicado (antes de o observador passar)
  document.addEventListener('pointerdown', e => { const b = e.target.closest && e.target.closest(SEL); if (b) marcar(b); }, true);

  // Esperando o servidor: o botão clicado por último fica "ocupado" enquanto houver pedido ao servidor aberto.
  let ultimo = null, quando = 0;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest(SEL); if (b) { ultimo = b; quando = Date.now(); } }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && document.activeElement && document.activeElement.matches && document.activeElement.matches(SEL)) { ultimo = document.activeElement; quando = Date.now(); } }, true);
  document.addEventListener('submit', e => { const b = e.submitter || (e.target.querySelector && e.target.querySelector('[type="submit"]')); if (b) { ultimo = b; quando = Date.now(); } }, true);
  const abertos = new Map();   // botão -> pedidos em andamento
  function ligar(b) {
    const n = (abertos.get(b) || 0) + 1; abertos.set(b, n);
    if (n === 1) setTimeout(() => {   // só mostra se demorar (evita piscar em respostas rápidas)
      if (!abertos.get(b) || !b.isConnected || !b.classList.contains('b3d')) return;
      b.classList.add('b3d-ocupado'); b.setAttribute('aria-busy', 'true');
      const pai = b.parentElement; if (pai && pai.querySelectorAll(':scope > .b3d').length > 1) pai.classList.add('b3d-grupo-ocupado');
    }, 150);
  }
  function desligar(b) {
    const n = (abertos.get(b) || 1) - 1;
    if (n > 0) { abertos.set(b, n); return; }
    abertos.delete(b); b.classList.remove('b3d-ocupado'); b.removeAttribute('aria-busy');
    const pai = b.parentElement; if (pai) pai.classList.remove('b3d-grupo-ocupado');
  }
  const fetchOriginal = window.fetch;
  if (typeof fetchOriginal === 'function') {
    window.fetch = function () {
      const alvo = String(arguments[0] && arguments[0].url || arguments[0] || '');
      const b = ultimo && Date.now() - quando < 1500 && ultimo.isConnected && !/versao\.json/.test(alvo) ? ultimo : null;
      const p = fetchOriginal.apply(this, arguments);
      if (!b) return p;
      ligar(b);
      const fim = () => desligar(b);
      p.then(fim, fim);
      return p;
    };
  }
})();
