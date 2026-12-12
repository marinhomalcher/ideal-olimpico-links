// Campos de classificação (assunto, subtema, detalhamentos, Bloom e, opcionalmente, dificuldade)
// para as telas de edição do Supervisor e da Administração. Usa o mesmo catálogo da tela do Professor.
(function () {
  let catalogoPromessa = null;
  function carregar() {
    if (!catalogoPromessa) {
      const versao = document.querySelector('meta[name="atlas-versao"]')?.content || '';
      const comVersao = arquivo => arquivo + (versao ? '?v=' + encodeURIComponent(versao) : '');
      catalogoPromessa = Promise.all([
        fetch(comVersao('catalogo-assuntos.json')).then(r => { if (!r.ok) throw Error('Catálogo indisponível'); return r.json(); }),
        fetch(comVersao('catalogo-literatura.json')).then(r => (r.ok ? r.json() : null)).catch(() => null)
      ]).then(([cat, lit]) => ({ ...(lit?.disciplines || {}), ...cat.disciplines }))
        .catch(e => { catalogoPromessa = null; throw e; });
    }
    return catalogoPromessa;
  }
  // Matriz de Referência do ENEM (12/12/2026): competência e habilidade, opcionais, só da área da disciplina.
  let matrizPromessa = null;
  function carregarMatriz() {
    if (!matrizPromessa) {
      const versao = document.querySelector('meta[name="atlas-versao"]')?.content || '';
      matrizPromessa = fetch('catalogo-matriz-enem.json' + (versao ? '?v=' + encodeURIComponent(versao) : ''))
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
        .then(m => { if (!m) matrizPromessa = null; return m; });
    }
    return matrizPromessa;
  }
  async function competencias(disciplina) {
    const m = await carregarMatriz();
    const area = m?.disciplinas?.[disciplina];
    return area ? { area, nomeArea: m.areas[area], lista: m.competencias[area] || [] } : null;
  }
  const curto = t => (t.length > 110 ? t.slice(0, 107).replace(/\s+\S*$/, '') + '…' : t);
  // Liga os dois selects (competência → habilidade). Devolve uma função que marca as cores.
  function ligarMatriz(selC, selH, info, dados = {}) {
    estilo();
    const lista = info ? info.lista : [];
    const opc = (cod, texto) => { const o = new Option(cod + ' — ' + curto(texto), cod); o.title = cod + ' — ' + texto; return o; };
    selC.replaceChildren(new Option(info ? 'Selecione a competência' : 'Sem matriz para esta disciplina', ''), ...lista.map(c => opc(c.c, c.texto)));
    let comp = dados.competencia || '';
    if (!comp && dados.habilidade) comp = (lista.find(c => c.habilidades.some(h => h.h === dados.habilidade)) || {}).c || '';
    if (comp && !lista.some(c => c.c === comp)) selC.append(new Option(comp, comp));
    selC.value = comp;
    function habs(atual) {
      const c = lista.find(x => x.c === selC.value);
      selH.replaceChildren(new Option(c ? 'Selecione a habilidade' : 'Escolha a competência primeiro', ''), ...(c ? c.habilidades.map(h => opc(h.h, h.texto)) : []));
      if (atual && ![...selH.options].some(o => o.value === atual)) selH.append(new Option(atual, atual));
      selH.value = atual || '';
      selH.disabled = !c && !atual;
    }
    // Texto completo da competência e da habilidade escolhidas, logo abaixo do campo (e ao passar o mouse).
    function textoCompleto(s) {
      let p = s.nextElementSibling;
      if (!p || !p.classList.contains('atlas-matriz-txt')) { p = document.createElement('p'); p.className = 'atlas-matriz-txt'; s.after(p); }
      const t = s.selectedOptions[0]?.title || '';
      p.textContent = t; p.hidden = !t; s.title = t;
    }
    const mostrar = () => { textoCompleto(selC); textoCompleto(selH); };
    habs(dados.habilidade || '');
    selC.disabled = !info && !comp;
    mostrar();
    selC.onchange = () => { habs(''); mostrar(); };
    selH.onchange = mostrar;
  }
  // Cor dos campos (12/12/2026): obrigatório vazio = vermelho clarinho; opcional = verde clarinho.
  function pintar(caixa) {
    estilo();
    for (const s of caixa.querySelectorAll('select[data-obrig]')) { s.classList.toggle('atlas-vazio', !s.value && !s.disabled); s.classList.toggle('atlas-ok', !!s.value); }
  }
  const BLOOM = ['Lembrar', 'Compreender', 'Aplicar', 'Analisar', 'Avaliar'];
  const DIFICULDADE = ['Fácil', 'Média', 'Difícil'];
  const filhos = n => (n && typeof n === 'object' ? Object.keys(n) : []);
  function estilo() {
    if (document.getElementById('atlas-classif-css')) return;
    const css = document.createElement('style'); css.id = 'atlas-classif-css';
    css.textContent = 'select.atlas-vazio{background-color:#fdeef0!important;border-color:#efb9c2!important}select.atlas-ok,select.atlas-opc{background-color:#eef9f1!important;border-color:#bfe3c9!important}' +
      '.atlas-selo{display:inline-block;font-weight:normal;font-size:10.5px;border-radius:99px;padding:1px 7px;margin-left:6px;vertical-align:1px}.atlas-selo.o{background:#fbe1e5;color:#8a2434}.atlas-selo.p{background:#dff3e5;color:#1f6b3a}' +
      '.atlas-matriz-txt{margin:5px 2px 0;font-size:12.5px;line-height:1.35;color:#1f5f33;background:#f6fcf8;border-left:3px solid #7fc79a;padding:5px 8px;border-radius:0 6px 6px 0}' +
      '.atlas-col1{grid-column:1}@media(max-width:720px){.atlas-col1{grid-column:auto}}' +
      '.atlas-classif{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 16px;margin:6px 0 4px}@media(max-width:720px){.atlas-classif{grid-template-columns:1fr}}' +
      '.atlas-classif select{max-width:100%!important;width:100%}.atlas-classif .wide{grid-column:1/-1}.atlas-classif [hidden]{display:none!important}' +
      // Dificuldade medida pelos alunos (07/12/2026): quadro travado no lugar do campo
      '.atlas-medida{grid-column:1/-1;border:1px solid #d9d2cf;border-left:6px solid #7a6f72;background:#fbf9f8;border-radius:12px;padding:12px 16px;margin-top:10px}' +
      '.atlas-medida.am-facil{border-left-color:#3f8f5a}.atlas-medida.am-media{border-left-color:#d9a43a}.atlas-medida.am-dificil{border-left-color:#c8553d}' +
      '.atlas-medida .am-top{display:flex;align-items:center;gap:9px;flex-wrap:wrap;font-weight:700}.atlas-medida .am-v{font-size:17px}' +
      '.atlas-medida.am-facil .am-v{color:#2f7a48}.atlas-medida.am-media .am-v{color:#a87414}.atlas-medida.am-dificil .am-v{color:#b44a35}' +
      '.atlas-medida .am-selo{background:#1f7a3d;color:#fff;border-radius:999px;font-size:11.5px;padding:2px 10px;letter-spacing:.03em}.atlas-medida .am-selo.am-inep{background:#4f6d8f}' +
      '.atlas-medida .am-pts{font-weight:400;color:#6b5f62;font-size:13px;margin-left:auto}' +
      '.atlas-medida .am-barra{height:12px;border-radius:99px;position:relative;margin:14px 0 4px;background:linear-gradient(90deg,#3f8f5a 0%,#79b46a 14%,#c9d36a 25%,#f1dc7a 38%,#f5cf6b 50%,#f3b562 62%,#ee9a5c 75%,#e58468 87%,#d9736f 100%)}' +
      '.atlas-medida .am-barra b{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.85)}' +
      '.atlas-medida .am-barra i{position:absolute;top:-6px;width:5px;height:24px;margin-left:-2.5px;background:#30282b;border-radius:3px;box-shadow:0 0 0 2px #fff}' +
      '.atlas-medida .am-escala{position:relative;height:18px;font-size:12px;color:#5b5053;font-weight:600}.atlas-medida .am-escala span{position:absolute;transform:translateX(-50%)}' +
      '.atlas-medida p{margin:6px 0 0;font-size:13.5px;color:#30443a}' +
      '.atlas-medida .am-nota{font-size:12.5px;color:#6b5f62}.atlas-palpite{grid-column:1/-1;font-size:12.5px;color:#70676b;margin:4px 0 0}';
    document.head.append(css);
  }
  // Monta os campos dentro de "caixa". Devolve { ler(), faltando() }.
  // Quadro da dificuldade medida pelos alunos (só leitura). Montado sem innerHTML com dado do servidor.
  // 12/12/2026: régua em degradê (verde → amarelo → laranja → vermelho claro) com Fácil, Média e Difícil escritos
  // embaixo, nas faixas de 25%, 50% e 25%. Questão do ENEM: medida pelo INEP (posição entre as da área do ENEM).
  // Questão da escola: medida pelos alunos (régua de Rasch; Fácil até -0,85, Difícil acima de 0,41).
  function posicaoDaMedida(m) {
    if (m.escala === 'inep' && Number.isFinite(Number(m.posicao)) && m.posicao !== null) return Number(m.posicao);
    if (m.regua !== null && Number.isFinite(Number(m.regua))) {
      const b = Number(m.regua), lim = (x, a, z) => Math.max(a, Math.min(z, x));
      if (b <= -0.85) return 0.25 * lim((b + 3) / 2.15, 0, 1);
      if (b <= 0.41) return 0.25 + 0.5 * (b + 0.85) / 1.26;
      return 0.75 + 0.25 * lim((b - 0.41) / 2.59, 0, 1);
    }
    const ac = Number(m.acerto) || 0;          // sem régua: pelo acerto (Fácil ≥ 70%, Difícil < 40%)
    if (ac >= 0.7) return 0.25 * (1 - ac) / 0.3;
    if (ac >= 0.4) return 0.25 + 0.5 * (0.7 - ac) / 0.3;
    return 0.75 + 0.25 * (0.4 - ac) / 0.4;
  }
  function quadroMedida(m) {
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
    const inep = m.escala === 'inep';
    const tom = { 'Fácil': 'am-facil', 'Média': 'am-media', 'Difícil': 'am-dificil' }[m.dificuldade] || '';
    const box = el('div', 'atlas-medida ' + tom); box.setAttribute('role', 'note');
    const info = inep ? '≈ ' + Math.round(Number(m.pontos) || 0) + ' pontos na escala do ENEM'
      : Math.round(100 * (Number(m.acerto) || 0)) + '% de acerto · ' + m.alunos + (m.alunos === 1 ? ' aluno' : ' alunos');
    const top = el('div', 'am-top'); top.append(el('span', '', '🔒'), el('span', '', 'Dificuldade:'), el('span', 'am-v', m.dificuldade),
      el('span', 'am-selo' + (inep ? ' am-inep' : ''), inep ? 'MEDIDA PELO INEP' : 'MEDIDA PELOS ALUNOS'), el('span', 'am-pts', info));
    const barra = el('div', 'am-barra'); const marca = el('i');
    const pos = posicaoDaMedida(m);
    for (const x of [25, 75]) { const t = el('b'); t.style.left = x + '%'; barra.append(t); }
    marca.style.left = (Math.round(Math.max(0.01, Math.min(0.99, pos)) * 1000) / 10) + '%'; barra.append(marca);
    const esc = el('div', 'am-escala');
    for (const [x, n] of [[12.5, 'Fácil'], [50, 'Média'], [87.5, 'Difícil']]) { const t = el('span', '', n); t.style.left = x + '%'; esc.append(t); }
    const txt = inep ? 'Mais difícil que ' + Math.round(100 * pos) + '% das questões da mesma área do ENEM (2015 a 2025).' + (m.origem ? ' ' + m.origem + '.' : '')
      : (m.origem ? 'Medida em: ' + m.origem + '.' : '');
    box.append(top, barra, esc);
    if (txt) box.append(el('p', '', txt));
    box.append(el('p', 'am-nota', inep ? 'Não pode ser mudada aqui: vem dos parâmetros oficiais do INEP.' : 'Não pode ser mudada aqui: vem das respostas dos alunos e é refeita a cada nova aplicação.'));
    return box;
  }
  async function montar(caixa, { disciplina, dados = {}, comDificuldade = false, prefixo = 'cl', medida = null }) {
    estilo();
    const catalogo = await carregar();
    const arvore = catalogo[disciplina] || {};
    caixa.classList.add('atlas-classif');
    const id = n => prefixo + '-' + n;
    const info = await competencias(disciplina);
    const OB = '<span class="atlas-selo o">obrigatório</span>', OP = '<span class="atlas-selo p">opcional</span>';
    caixa.innerHTML =
      '<div><label for="' + id('assunto') + '">Assunto principal' + OB + '</label><select data-obrig id="' + id('assunto') + '"></select></div>' +
      '<div data-linha="competencia"><label for="' + id('competencia') + '">Competência (Matriz do ENEM)' + OP + '</label><select class="atlas-opc" id="' + id('competencia') + '"></select></div>' +
      '<div data-linha="subtema"><label for="' + id('subtema') + '">Subtema' + OB + '</label><select data-obrig id="' + id('subtema') + '"></select></div>' +
      '<div data-linha="habilidade"><label for="' + id('habilidade') + '">Habilidade (Matriz do ENEM)' + OP + '</label><select class="atlas-opc" id="' + id('habilidade') + '"></select></div>' +
      '<div data-linha="nivel4"><label for="' + id('nivel4') + '">Detalhamento do subtema</label><select id="' + id('nivel4') + '"></select></div>' +
      '<div data-linha="nivel5"><label for="' + id('nivel5') + '">Detalhamento adicional</label><select id="' + id('nivel5') + '"></select></div>' +
      '<div class="atlas-col1"><label for="' + id('bloom') + '">Nível cognitivo (Bloom)' + OB + '</label><select data-obrig id="' + id('bloom') + '"></select></div>' +
      (comDificuldade && !medida ? '<div><label for="' + id('dificuldade') + '">Dificuldade prevista' + OB + '</label><select data-obrig id="' + id('dificuldade') + '"></select></div>' +
        '<p class="atlas-palpite">É um palpite. Depois que a questão cair em prova, o ATLAS troca pela dificuldade medida pelos alunos.</p>' : '');
    if (medida) caixa.append(quadroMedida(medida));
    const sel = n => caixa.querySelector('#' + id(n));
    // Mantém um valor antigo que não está mais no catálogo, para não apagar a classificação sem querer.
    function preencher(s, itens, vazio, atual) {
      const lista = itens.slice();
      if (atual && !lista.includes(atual)) lista.unshift(atual);
      s.replaceChildren(new Option(vazio, ''), ...lista.map(v => new Option(v, v)));
      s.value = atual && lista.includes(atual) ? atual : '';
    }
    function niveis(atualSub, atual4, atual5) {
      const t2 = arvore[sel('assunto').value] || {};
      const subs = filhos(t2);
      // O subtema fica sempre à vista (ao lado da habilidade); sem opções, fica travado.
      preencher(sel('subtema'), subs, sel('assunto').value ? (subs.length ? 'Selecione o subtema' : 'Este assunto não tem subtema') : 'Selecione o assunto primeiro', atualSub);
      sel('subtema').disabled = !subs.length && !sel('subtema').value;
      const t3 = t2[sel('subtema').value] || {};
      const n4 = filhos(t3);
      preencher(sel('nivel4'), n4, 'Selecione o detalhamento', atual4);
      caixa.querySelector('[data-linha="nivel4"]').hidden = !n4.length && !sel('nivel4').value;
      const t4 = t3[sel('nivel4').value] || {};
      const n5 = filhos(t4);
      preencher(sel('nivel5'), n5, 'Selecione o detalhamento adicional', atual5);
      caixa.querySelector('[data-linha="nivel5"]').hidden = !n5.length && !sel('nivel5').value;
    }
    preencher(sel('assunto'), filhos(arvore), 'Selecione o assunto', dados.assunto || '');
    niveis(dados.subtema || '', dados.nivel4 || '', dados.nivel5 || '');
    preencher(sel('bloom'), BLOOM, 'Selecione', dados.bloom || '');
    if (comDificuldade && !medida) preencher(sel('dificuldade'), DIFICULDADE, 'Selecione', dados.dificuldade || '');
    ligarMatriz(sel('competencia'), sel('habilidade'), info, dados);
    // Sem matriz (disciplina sem área): os dois campos somem.
    if (!info && !dados.competencia && !dados.habilidade) for (const n of ['competencia', 'habilidade']) caixa.querySelector('[data-linha="' + n + '"]').hidden = true;
    pintar(caixa);
    caixa.addEventListener('change', () => pintar(caixa));
    sel('assunto').addEventListener('change', () => niveis('', '', ''));
    sel('subtema').addEventListener('change', () => niveis(sel('subtema').value, '', ''));
    sel('nivel4').addEventListener('change', () => niveis(sel('subtema').value, sel('nivel4').value, ''));
    return {
      ler() {
        const r = { assunto: sel('assunto').value, subtema: sel('subtema').value, nivel4: sel('nivel4').value, nivel5: sel('nivel5').value, bloom: sel('bloom').value,
          competencia: sel('competencia').value, habilidade: sel('habilidade').value };
        if (medida) r.dificuldade = medida.dificuldade;          // o servidor também trava
        else if (comDificuldade) r.dificuldade = sel('dificuldade').value;
        return r;
      },
      faltando() {
        if (!sel('assunto').value) return 'Escolha o assunto principal.';
        // Subtema obrigatório quando o assunto mudou ou a questão já tinha subtema (questões antigas sem subtema não travam).
        if (!sel('subtema').disabled && !sel('subtema').value && (sel('assunto').value !== (dados.assunto || '') || dados.subtema)) return 'Escolha o subtema.';
        if (!sel('bloom').value) return 'Escolha o nível cognitivo (Bloom).';
        if (comDificuldade && !medida && !sel('dificuldade').value) return 'Escolha a dificuldade prevista.';
        return null;
      }
    };
  }
  window.AtlasClassificacao = { carregar, montar, competencias, ligarMatriz, pintar, quadroMedida };
})();
