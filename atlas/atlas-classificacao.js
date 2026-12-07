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
  const BLOOM = ['Lembrar', 'Compreender', 'Aplicar', 'Analisar', 'Avaliar'];
  const DIFICULDADE = ['Fácil', 'Média', 'Difícil'];
  const filhos = n => (n && typeof n === 'object' ? Object.keys(n) : []);
  function estilo() {
    if (document.getElementById('atlas-classif-css')) return;
    const css = document.createElement('style'); css.id = 'atlas-classif-css';
    css.textContent = '.atlas-classif{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 16px;margin:6px 0 4px}@media(max-width:720px){.atlas-classif{grid-template-columns:1fr}}' +
      '.atlas-classif select{max-width:100%!important;width:100%}.atlas-classif .wide{grid-column:1/-1}.atlas-classif [hidden]{display:none!important}' +
      // Dificuldade medida pelos alunos (07/12/2026): quadro travado no lugar do campo
      '.atlas-medida{grid-column:1/-1;border:1px solid #b9dcc5;border-left:6px solid #1f7a3d;background:#eef8f1;border-radius:12px;padding:11px 14px;margin-top:10px}' +
      '.atlas-medida .am-top{display:flex;align-items:center;gap:9px;flex-wrap:wrap;font-weight:700}.atlas-medida .am-v{font-size:17px;color:#1f5f33}' +
      '.atlas-medida .am-selo{background:#1f7a3d;color:#fff;border-radius:999px;font-size:11.5px;padding:2px 10px;letter-spacing:.03em}' +
      '.atlas-medida .am-barra{height:8px;border-radius:99px;background:linear-gradient(90deg,#7fc79a 0 36%,#f2c14e 36% 57%,#e8506a 57%);position:relative;margin:10px 0 2px}' +
      '.atlas-medida .am-barra i{position:absolute;top:-5px;width:4px;height:18px;margin-left:-2px;background:#30282b;border-radius:2px}' +
      '.atlas-medida .am-escala{display:flex;justify-content:space-between;font-size:11.5px;color:#6b5f62}.atlas-medida p{margin:6px 0 0;font-size:13.5px;color:#30443a}' +
      '.atlas-medida .am-nota{font-size:12.5px;color:#6b5f62}.atlas-palpite{grid-column:1/-1;font-size:12.5px;color:#70676b;margin:4px 0 0}';
    document.head.append(css);
  }
  // Monta os campos dentro de "caixa". Devolve { ler(), faltando() }.
  // Quadro da dificuldade medida pelos alunos (só leitura). Montado sem innerHTML com dado do servidor.
  function quadroMedida(m) {
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
    const box = el('div', 'atlas-medida'); box.setAttribute('role', 'note');
    const top = el('div', 'am-top'); top.append(el('span', '', '🔒'), el('span', '', 'Dificuldade:'), el('span', 'am-v', m.dificuldade), el('span', 'am-selo', 'MEDIDA PELOS ALUNOS'));
    const barra = el('div', 'am-barra'); const marca = el('i');
    const pos = Number.isFinite(m.regua) ? (m.regua + 3) / 6 : 1 - (Number(m.acerto) || 0);
    marca.style.left = Math.round(Math.max(0.02, Math.min(0.98, pos)) * 100) + '%'; barra.append(marca);
    const esc = el('div', 'am-escala'); esc.append(el('span', '', 'Fácil'), el('span', '', 'Média'), el('span', '', 'Difícil'));
    const info = Math.round(100 * (Number(m.acerto) || 0)) + '% de acerto · ' + m.alunos + (m.alunos === 1 ? ' aluno' : ' alunos') + (m.origem ? ' · ' + m.origem : '');
    box.append(top, barra, esc, el('p', '', info), el('p', 'am-nota', 'Não pode ser mudada aqui: vem das respostas dos alunos e é refeita a cada nova aplicação.'));
    return box;
  }
  async function montar(caixa, { disciplina, dados = {}, comDificuldade = false, prefixo = 'cl', medida = null }) {
    estilo();
    const catalogo = await carregar();
    const arvore = catalogo[disciplina] || {};
    caixa.classList.add('atlas-classif');
    const id = n => prefixo + '-' + n;
    caixa.innerHTML =
      '<div class="wide"><label for="' + id('assunto') + '">Assunto principal</label><select id="' + id('assunto') + '"></select></div>' +
      '<div class="wide" data-linha="subtema"><label for="' + id('subtema') + '">Subtema</label><select id="' + id('subtema') + '"></select></div>' +
      '<div data-linha="nivel4"><label for="' + id('nivel4') + '">Detalhamento do subtema</label><select id="' + id('nivel4') + '"></select></div>' +
      '<div data-linha="nivel5"><label for="' + id('nivel5') + '">Detalhamento adicional</label><select id="' + id('nivel5') + '"></select></div>' +
      '<div><label for="' + id('bloom') + '">Nível cognitivo (Bloom)</label><select id="' + id('bloom') + '"></select></div>' +
      (comDificuldade && !medida ? '<div><label for="' + id('dificuldade') + '">Dificuldade prevista</label><select id="' + id('dificuldade') + '"></select></div>' +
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
      preencher(sel('subtema'), subs, 'Selecione o subtema', atualSub);
      caixa.querySelector('[data-linha="subtema"]').hidden = !subs.length && !sel('subtema').value;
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
    sel('assunto').addEventListener('change', () => niveis('', '', ''));
    sel('subtema').addEventListener('change', () => niveis(sel('subtema').value, '', ''));
    sel('nivel4').addEventListener('change', () => niveis(sel('subtema').value, sel('nivel4').value, ''));
    return {
      ler() {
        const r = { assunto: sel('assunto').value, subtema: sel('subtema').value, nivel4: sel('nivel4').value, nivel5: sel('nivel5').value, bloom: sel('bloom').value };
        if (medida) r.dificuldade = medida.dificuldade;          // o servidor também trava
        else if (comDificuldade) r.dificuldade = sel('dificuldade').value;
        return r;
      },
      faltando() {
        if (!sel('assunto').value) return 'Escolha o assunto principal.';
        // Subtema obrigatório quando o assunto mudou ou a questão já tinha subtema (questões antigas sem subtema não travam).
        if (!caixa.querySelector('[data-linha="subtema"]').hidden && !sel('subtema').value && (sel('assunto').value !== (dados.assunto || '') || dados.subtema)) return 'Escolha o subtema.';
        if (!sel('bloom').value) return 'Escolha o nível cognitivo (Bloom).';
        if (comDificuldade && !medida && !sel('dificuldade').value) return 'Escolha a dificuldade prevista.';
        return null;
      }
    };
  }
  window.AtlasClassificacao = { carregar, montar };
})();
