// Olimpíadas e edições (etapa 1 da saída do Google, 13/12/2026): o catálogo que o aluno vê no portal, no ATLAS.
// Usa a sessão do painel /adm/ das Olimpíadas (mesma chave no sessionStorage). Sem confirm/alert/prompt:
// retirar pede um segundo clique no mesmo botão.
(() => {
  'use strict';
  const API = 'https://atlas-api.marinhomalcher.workers.dev';
  const TOKEN_KEY = 'atlas_adm_token';
  const $ = s => document.querySelector(s);
  const el = (tag, props = {}, ...filhos) => { const e = document.createElement(tag); Object.assign(e, props); for (const f of filhos) e.append(f); return e; };
  const money = v => (Number(v) > 0 ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—');
  const br = iso => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—');
  let dados = null, editando = null, editandoOlimp = null;

  function token() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } }
  async function api(path, { method = 'GET', body } = {}) {
    const headers = { Authorization: 'Bearer ' + token() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let r;
    try { r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' }); }
    catch { throw new Error('Sem conexão com o servidor.'); }
    let d = {};
    try { d = await r.json(); } catch {}
    if (r.status === 401) { $('#app').hidden = true; $('#semSessao').hidden = false; throw new Error(d.error || 'Sessão expirada.'); }
    if (!r.ok || !d.ok) throw new Error(d.error || 'A operação falhou.');
    return d;
  }
  function msg(alvo, texto, tipo = '') { const m = $(alvo); m.textContent = texto || ''; m.className = 'msg' + (tipo ? ' ' + tipo : ''); }

  /* ---------- minhas conquistas (o JSON fica no ATLAS; antes, no Google Drive) ---------- */
  function mostrarConquistas(a) {
    $('#conqAtual').textContent = a ? 'Atual: enviado em ' + a.atualizadoEm + (a.por ? ' por ' + a.por : '') + '. ' + a.resumo : 'Nenhum arquivo enviado ainda.';
  }
  async function carregarConquistas() {
    try { mostrarConquistas((await api('/api/adm/olimpiadas/conquistas')).arquivo); } catch (e) { msg('#conqMsg', e.message, 'erro'); }
  }
  $('#conqEnviar').addEventListener('click', () => $('#conqArquivo').click());
  $('#conqArquivo').addEventListener('change', async ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    const b = $('#conqEnviar'); b.disabled = true; msg('#conqMsg', 'Enviando…');
    try {
      let r;
      try { r = await fetch(API + '/api/adm/olimpiadas/conquistas', { method: 'POST', headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: await f.text(), cache: 'no-store' }); }
      catch { throw new Error('Sem conexão com o servidor.'); }
      let d = {}; try { d = await r.json(); } catch {}
      if (!r.ok || !d.ok) throw new Error(d.error || 'O envio falhou.');
      mostrarConquistas(d.arquivo); msg('#conqMsg', 'Conquistas atualizadas no portal.', 'ok');
    } catch (e) { msg('#conqMsg', e.message, 'erro'); }
    finally { b.disabled = false; }
  });

  /* ---------- grupos (lateral) ---------- */
  function desenharGrupos() {
    const box = $('#grupos'); box.replaceChildren();
    for (const g of dados.grupos) {
      const input = el('input', { value: g.valor_padrao ? Number(g.valor_padrao).toFixed(2).replace('.', ',') : '', placeholder: 'R$', inputMode: 'decimal' });
      input.setAttribute('aria-label', 'Valor padrão de ' + g.nome);
      input.addEventListener('change', async () => {
        try { dados = await api('/api/adm/olimpiadas/grupos/' + g.id, { method: 'PUT', body: { ...g, valor_padrao: input.value.trim() } }); msg('#msg', 'Valor de ' + g.nome + ' salvo.', 'ok'); desenhar(); }
        catch (e) { msg('#msg', e.message, 'erro'); }
      });
      box.append(el('div', { className: 'grupo-linha' }, el('div', {}, el('b', { textContent: g.nome }), el('small', { textContent: (g.exibir ? '' : 'oculto no portal · ') + (g.filtro === 'IDADE' ? 'por idade' : 'por série') })), input));
    }
    const sel = $('#fGrupo'), atual = sel.value;
    sel.replaceChildren(el('option', { value: '', textContent: 'Todos os grupos' }), ...dados.grupos.map(g => el('option', { value: g.id, textContent: g.nome })));
    sel.value = atual;
  }
  function desenharOlimpiadas() {
    const box = $('#olimpiadas'); box.replaceChildren();
    if (!dados.olimpiadas.length) box.append(el('p', { className: 'vazio', textContent: 'Nenhuma olimpíada cadastrada.' }));
    for (const o of dados.olimpiadas) {
      const b = el('button', { type: 'button', textContent: 'Editar' });
      b.addEventListener('click', () => abrirOlimp(o));
      box.append(el('div', { className: 'olimp' }, el('span', {}, el('b', { textContent: o.sigla }), ' · ' + o.nome + (o.exibir ? '' : ' (oculta)')), b));
    }
  }

  /* ---------- lista das edições ---------- */
  function desenharAnos() {
    const anos = [...new Set(dados.competicoes.map(c => c.ano))].sort((a, b) => b - a);
    const atual = new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0);
    if (!anos.includes(atual)) anos.unshift(atual);
    const sel = $('#fAno'), antes = sel.value;
    sel.replaceChildren(...anos.map(a => el('option', { value: String(a), textContent: String(a) })), el('option', { value: '', textContent: 'Todos os anos' }));
    sel.value = antes && [...sel.options].some(o => o.value === antes) ? antes : String(anos[0]);
  }
  function botao(texto, acao, desligado) {
    const b = el('button', { type: 'button', className: 'mini', textContent: texto, disabled: !!desligado });
    b.addEventListener('click', () => acao(b));
    return b;
  }
  async function mudar(c, rota, body) {
    try { dados = await api('/api/adm/olimpiadas/competicoes/' + encodeURIComponent(c.id) + '/' + rota, { method: 'POST', body: body || {} }); msg('#msg', c.nome + ': ' + ({ situacao: 'situação alterada', retirar: 'retirada do portal', restaurar: 'restaurada' })[rota] + '.', 'ok'); desenhar(); }
    catch (e) { msg('#msg', e.message, 'erro'); }
  }
  function desenharLista() {
    const ano = $('#fAno').value, grupo = $('#fGrupo').value, sit = $('#fSituacao').value;
    const oMap = new Map(dados.olimpiadas.map(o => [o.id, o]));
    const lista = dados.competicoes.filter(c => (!ano || String(c.ano) === ano) && (!grupo || c.grupo_id === grupo) && (!sit || c.status === sit));
    const tb = $('#lista'); tb.replaceChildren();
    if (!lista.length) { tb.append(el('tr', {}, el('td', { colSpan: 6, className: 'vazio', textContent: 'Nenhuma edição com esses filtros. Use “+ Nova edição”.' }))); return; }
    for (const c of lista) {
      const o = oMap.get(c.olimpiada_id) || {};
      const chip = el('span', { className: 'chip ' + c.status.replace(' ', ''), textContent: c.status });
      const sitTd = el('td', { className: 'num' }, chip);
      if (c.situacao !== 'AUTO' && !c.retirada_em) sitTd.append(el('span', { className: 'manual', textContent: 'definida à mão' }));
      else if (!c.visivel_hoje && !c.retirada_em) sitTd.append(el('span', { className: 'manual', textContent: 'prova já passou' }));
      const retirada = !!c.retirada_em;
      const bRet = botao(retirada ? 'Restaurar' : 'Retirar', b => {
        if (retirada) return mudar(c, 'restaurar');
        if (b.dataset.conf) return mudar(c, 'retirar');
        b.dataset.conf = '1'; b.textContent = 'Confirmar'; setTimeout(() => { if (b.isConnected) { delete b.dataset.conf; b.textContent = 'Retirar'; } }, 4000);
      });
      const acoes = el('div', { className: 'acoes' },
        botao('Editar', () => abrirComp(c)),
        botao('Abrir', () => mudar(c, 'situacao', { situacao: 'ABERTA' }), retirada || c.situacao === 'ABERTA'),
        botao('Encerrar', () => mudar(c, 'situacao', { situacao: 'ENCERRADA' }), retirada || c.situacao === 'ENCERRADA'),
        botao('Datas', () => mudar(c, 'situacao', { situacao: 'AUTO' }), retirada || c.situacao === 'AUTO'),
        bRet);
      const nome = el('td', {}, el('b', { textContent: c.nome }), el('div', { style: 'color:var(--muted);font-size:12px', textContent: [c.fase, c.categoria, c.exige_classificacao ? 'classificados: ' + c.elegiveis : ''].filter(Boolean).join(' · ') }));
      const tr = el('tr', {}, nome, el('td', { textContent: o.sigla || c.olimpiada_id }), el('td', { className: 'num', textContent: br(c.prazo_oficial) }),
        el('td', { className: 'num', textContent: money(c.valor_efetivo) + (c.valor ? '' : (c.valor_efetivo ? ' (grupo)' : '')) }), sitTd, el('td', {}, acoes)); tr.dataset.id = c.id; tb.append(tr);
    }
  }
  function desenhar() { desenharGrupos(); desenharOlimpiadas(); desenharAnos(); desenharLista(); }

  /* ---------- formulário da edição ---------- */
  function opcoesSerie(sel) { sel.replaceChildren(el('option', { value: '', textContent: '—' }), ...dados.series.map((s, i) => el('option', { value: String(i + 1), textContent: s }))); }
  let leituraEdicao = 0, elegiveisOriginais = '';
  async function abrirComp(c) {
    const leitura = ++leituraEdicao;
    if (!dados.olimpiadas.length) { msg('#msg', 'Cadastre primeiro a olimpíada (lateral, “+ Nova olimpíada”).', 'erro'); return; }
    editando = c || null;
    $('#dlgCompTitulo').textContent = c ? 'Editar edição · ' + c.id : 'Nova edição';
    $('#cOlimp').replaceChildren(...dados.olimpiadas.map(o => el('option', { value: o.id, textContent: o.sigla + ' · ' + o.nome })));
    opcoesSerie($('#cSerieMin')); opcoesSerie($('#cSerieMax'));
    const v = (id, val) => { $(id).value = val ?? ''; };
    v('#cOlimp', c ? c.olimpiada_id : dados.olimpiadas[0].id); v('#cAno', c ? c.ano : $('#fAno').value || new Date().getFullYear());
    v('#cEdicao', c && c.edicao); v('#cNome', c && c.nome); v('#cFase', c && c.fase); v('#cCategoria', c && c.categoria);
    v('#cAbertura', c && c.abertura); v('#cPrazo', c && c.prazo_oficial); v('#cProva', c && c.data_prova);
    v('#cValor', c && c.valor ? String(c.valor).replace('.', ',') : ''); v('#cSerieMin', c && c.serie_min); v('#cSerieMax', c && c.serie_max);
    v('#cIdadeMin', c && c.idade_min); v('#cIdadeMax', c && c.idade_max); v('#cObra', c && c.obra_tema); v('#cAutoria', c && c.autoria); v('#cObs', c && c.observacoes);
    $('#cClassif').checked = !!(c && c.exige_classificacao); $('#cEquipe').checked = !!(c && c.equipe);
    let lista = '';
    if (c) {
      try {
        const r = await api('/api/adm/olimpiadas/competicoes/' + encodeURIComponent(c.id) + '/elegiveis');
        lista = r.elegiveis.map(e => e.ra).join('\n');
      } catch {
        if (leitura === leituraEdicao) msg('#msg', 'Não foi possível carregar os elegíveis. Abra a edição novamente.', 'erro');
        return;
      }
    }
    if (leitura !== leituraEdicao) return;
    elegiveisOriginais = lista;
    $('#cEleg').value = lista;
    $('#cElegBox').hidden = !$('#cClassif').checked;
    msg('#cMsg', '');
    $('#dlgComp').showModal();
  }
  $('#cClassif').addEventListener('change', () => { $('#cElegBox').hidden = !$('#cClassif').checked; });
  $('#cSalvar').addEventListener('click', async () => {
    const b = $('#cSalvar'); b.disabled = true; msg('#cMsg', 'Salvando…');
    const corpo = { novo: !editando, id: editando ? editando.id : undefined, olimpiada_id: $('#cOlimp').value, ano: $('#cAno').value, edicao: $('#cEdicao').value, nome: $('#cNome').value,
      fase: $('#cFase').value, categoria: $('#cCategoria').value, abertura: $('#cAbertura').value, prazo_oficial: $('#cPrazo').value, data_prova: $('#cProva').value,
      valor: $('#cValor').value.trim(), serie_min: $('#cSerieMin').value, serie_max: $('#cSerieMax').value, idade_min: $('#cIdadeMin').value, idade_max: $('#cIdadeMax').value,
      obra_tema: $('#cObra').value, autoria: $('#cAutoria').value, observacoes: $('#cObs').value, exige_classificacao: $('#cClassif').checked ? 1 : 0, equipe: $('#cEquipe').checked ? 1 : 0 };
    try {
      dados = await api('/api/adm/olimpiadas/competicoes', { method: 'POST', body: corpo });
      const salvo = dados.salvo;
      editando = dados.competicoes.find(x => x.id === salvo) || editando; desenhar();
      if (corpo.exige_classificacao && $('#cEleg').value !== elegiveisOriginais) dados = await api('/api/adm/olimpiadas/competicoes/' + encodeURIComponent(salvo) + '/elegiveis', { method: 'POST', body: { ras: $('#cEleg').value } });
      $('#dlgComp').close(); msg('#msg', 'Edição ' + salvo + ' salva.', 'ok'); desenhar();
    } catch (e) { msg('#cMsg', e.message, 'erro'); }
    finally { b.disabled = false; }
  });

  /* ---------- formulário da olimpíada ---------- */
  function abrirOlimp(o) {
    editandoOlimp = o || null;
    $('#dlgOlimpTitulo').textContent = o ? 'Editar olimpíada · ' + o.id : 'Nova olimpíada';
    $('#oGrupo').replaceChildren(...dados.grupos.map(g => el('option', { value: g.id, textContent: g.nome })));
    $('#oGrupo').value = o ? o.grupo_id : dados.grupos[0].id; $('#oGrupo').disabled = !!o;
    $('#oSigla').value = o ? o.sigla : ''; $('#oSigla').disabled = !!o;
    $('#oNome').value = o ? o.nome : ''; $('#oOrdem').value = o ? o.ordem : ''; $('#oExibir').checked = o ? !!o.exibir : true; $('#oObs').value = o ? o.observacoes : '';
    msg('#oMsg', '');
    $('#dlgOlimp').showModal();
  }
  $('#oSalvar').addEventListener('click', async () => {
    const b = $('#oSalvar'); b.disabled = true;
    try {
      dados = await api('/api/adm/olimpiadas/olimpiadas', { method: 'POST', body: { novo: !editandoOlimp, id: editandoOlimp ? editandoOlimp.id : undefined, grupo_id: $('#oGrupo').value,
        sigla: $('#oSigla').value, nome: $('#oNome').value, ordem: $('#oOrdem').value, exibir: $('#oExibir').checked ? 1 : 0, observacoes: $('#oObs').value } });
      $('#dlgOlimp').close(); msg('#msg', 'Olimpíada salva.', 'ok'); desenhar();
    } catch (e) { msg('#oMsg', e.message, 'erro'); }
    finally { b.disabled = false; }
  });

  document.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  $('#novaComp').addEventListener('click', () => abrirComp(null));
  $('#novaOlimp').addEventListener('click', () => abrirOlimp(null));
  ['#fAno', '#fGrupo', '#fSituacao'].forEach(s => $(s).addEventListener('change', desenharLista));

  (async () => {
    if (!token()) { $('#semSessao').hidden = false; return; }
    try { dados = await api('/api/adm/olimpiadas'); $('#app').hidden = false; desenhar(); carregarConquistas(); }
    catch (e) { if (!$('#semSessao').hidden) return; $('#semSessao').hidden = false; }
  })();
})();
