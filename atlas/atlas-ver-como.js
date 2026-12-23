// "Ver como" (15/12/2026): o ADM passeia pela tela de um professor, supervisor ou pessoa da Redação, só para olhar.
// A trava de verdade está no servidor (_cloudflare/atlas-api/ver-como.js). Aqui ficam: o painel do ADM, a faixa amarela,
// os cadeados e uma segunda barreira no navegador (nenhum pedido que grava sai desta aba nesse modo).
(() => {
  if (window.AtlasVerComo) return;
  const API = 'https://atlas-api.marinhomalcher.workers.dev', CHAVE = 'atlas_user_auth', PREFIXO = 'ver_';
  const NOMES = { professor: 'Professor', supervisor: 'Professor Revisor', redacao: 'Redação', coordenacao: 'Coordenação' };
  const PAGINAS = { professor: 'professor-conferir.html', supervisor: 'supervisor.html', redacao: 'redacao.html', coordenacao: 'coordenacao.html' };
  const SEM_DISCIPLINA = ['redacao', 'coordenacao'];
  const ler = () => { try { const s = JSON.parse(sessionStorage.getItem(CHAVE) || 'null'); return s && String(s.token || '').startsWith(PREFIXO) ? s : null; } catch { return null; } };
  const limpar = () => { try { if (ler()) sessionStorage.removeItem(CHAVE); } catch {} };
  const el = (tag, cls, txt) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt !== undefined) x.textContent = txt; return x; };
  const buscar = window.fetch.bind(window);

  const descricao = v => v.funcao === 'redacao'
    ? 'Redação (' + v.pessoa.redacao.map(r => r === 'professor' ? 'correção' : 'digitalização').join(' e ') + ')'
    : v.funcao === 'coordenacao' ? NOMES.coordenacao
    : NOMES[v.funcao] + ' de ' + v.pessoa.disciplina;

  async function chamarAdm(path, { method = 'GET', body } = {}) {
    let token = ''; try { token = sessionStorage.getItem('atlas_adm_token') || ''; } catch {}
    const headers = { Authorization: 'Bearer ' + token }; if (body) headers['Content-Type'] = 'application/json';
    let r, d; try { r = await buscar(API + path, { method, headers, body: body && JSON.stringify(body), cache: 'no-store' }); d = await r.json(); }
    catch { throw new Error('Sem conexão com o servidor do ATLAS.'); }
    if (!r.ok || !d.ok) throw new Error(d.error || 'A operação falhou.');
    return d;
  }
  // Encerra a sessão só leitura anterior, se houver. Falhar aqui não atrapalha: ela vence sozinha em até 60 min.
  async function encerrar() {
    const s = ler(); limpar(); if (!s) return;
    try { await buscar(API + '/api/login/sair', { method: 'POST', headers: { Authorization: 'Bearer ' + s.token }, cache: 'no-store', keepalive: true }); } catch {}
  }
  async function abrir(api, base, pessoaId, funcao) {
    const d = await api('/api/adm/ver-como', { method: 'POST', body: { usuario_id: pessoaId, funcao } });
    await encerrar();
    sessionStorage.setItem(CHAVE, JSON.stringify({ token: d.token, expira_em: d.expira_em, usuario: { nome: d.pessoa.nome }, ver_como: { pessoa: d.pessoa, funcao: d.funcao } }));
    location.href = base + PAGINAS[d.funcao];
  }

  /* Escolha de função, disciplina e pessoa (painel do ADM e "Trocar pessoa" da faixa). */
  function seletor(caixa, { api, base, inicial }) {
    caixa.classList.add('vc-sel');
    const gf = el('div', 'vc-campo'), ops = el('div', 'vc-ops'); gf.append(el('span', 'vc-rot', 'Função'), ops);
    const campo = (rotulo, id) => { const c = el('div', 'vc-campo'), l = el('label', 'vc-rot', rotulo), s = el('select'); s.id = id; l.htmlFor = id; c.append(l, s); return [c, s]; };
    const [cd, disc] = campo('Disciplina', 'vc-disciplina'), [cp, pes] = campo('Pessoa', 'vc-pessoa');
    const ir = el('button', 'vc-abrir', 'Entrar como ghost'); ir.type = 'button'; ir.id = 'vc-abrir'; ir.disabled = true;
    const st = el('p', 'vc-status'); st.setAttribute('role', 'status');
    const linha = el('div', 'vc-linha'); linha.append(gf, cd, cp, ir); caixa.append(linha, st);
    let pessoas = [], funcao = (inicial && inicial.funcao) || 'professor';
    const daFuncao = () => pessoas.filter(p => p.funcoes.includes(funcao));
    function desenharPessoas(id) {
      const lista = daFuncao().filter(p => SEM_DISCIPLINA.includes(funcao) || p.disciplina === disc.value);
      pes.replaceChildren(...lista.map(p => new Option(p.nome + (funcao === 'redacao' ? ' (' + p.redacao.map(r => r === 'professor' ? 'correção' : 'digitalização').join(' e ') + ')' : ''), String(p.id))));
      if (id && lista.some(p => p.id === id)) pes.value = String(id);
      ir.disabled = !lista.length; st.textContent = lista.length ? '' : 'Ninguém ativo nessa função.';
    }
    function desenhar(ini) {
      for (const b of ops.children) b.setAttribute('aria-pressed', String(b.dataset.funcao === funcao));
      cd.hidden = SEM_DISCIPLINA.includes(funcao);
      const ds = [...new Set(daFuncao().map(p => p.disciplina).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const antes = (ini && ini.pessoa.disciplina) || disc.value;
      disc.replaceChildren(...ds.map(d => new Option(d, d))); if (ds.includes(antes)) disc.value = antes;
      desenharPessoas(ini && ini.pessoa.id);
    }
    for (const f of Object.keys(NOMES)) { const b = el('button', 'vc-op', NOMES[f]); b.type = 'button'; b.dataset.funcao = f; b.addEventListener('click', () => { funcao = f; desenhar(); }); ops.append(b); }
    disc.addEventListener('change', () => desenharPessoas());
    ir.addEventListener('click', async () => { ir.disabled = true; st.textContent = 'Abrindo…'; try { await abrir(api, base, Number(pes.value), funcao); } catch (e) { if (e.message !== '__sessao__') st.textContent = e.message; ir.disabled = false; } });
    st.textContent = 'Carregando as pessoas…';
    return api('/api/adm/ver-como').then(d => { pessoas = d.pessoas; desenhar(inicial); }).catch(e => { if (e.message !== '__sessao__') st.textContent = e.message; });
  }

  const CSS = `
.vc-linha{display:grid;grid-template-columns:minmax(390px,1.5fr) minmax(150px,.8fr) minmax(200px,1.3fr) auto;gap:14px;align-items:end}
.vc-campo[hidden]{display:none}.vc-rot{display:block;font-size:12px;font-weight:bold;color:#6b4e12;margin:0 0 5px}
.vc-ops{display:grid;grid-template-columns:repeat(4,auto);gap:7px}
.vc-sel .vc-op{min-height:42px;border:1px solid #e3cf9c;border-radius:10px;background:#fff;color:#2a2326;font:bold 14px Arial;padding:8px;cursor:pointer}
.vc-sel .vc-op[aria-pressed="true"]{background:#3d2700;border-color:#3d2700;color:#fff}
.vc-sel select{width:100%;min-height:42px;border:1px solid #e3cf9c;border-radius:10px;padding:8px 10px;font:14px Arial;background:#fff;color:#2a2326}
.vc-sel .vc-abrir{min-height:42px;border:0;border-radius:10px;background:#3d2700;color:#fff;font:bold 14px Arial;padding:8px 22px;cursor:pointer}.vc-sel .vc-abrir:disabled{opacity:.5}
.vc-status{margin:8px 0 0;font-size:13px;color:#6f6468;min-height:16px}
@media(max-width:900px){.vc-linha{grid-template-columns:1fr}}
.vc-faixa{background:#f2b01e;color:#3d2700;font:bold 14px Arial;flex:none;width:100%;grid-column:1/-1;box-sizing:border-box}
.vc-topo{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 22px}.vc-topo>span{flex:1 1 320px}
.vc-faixa .vc-b,.vc-pilula .vc-b{border:0;border-radius:999px;padding:8px 16px;font:bold 13px Arial;cursor:pointer;background:#3d2700;color:#fff}.vc-faixa .vc-b.claro{background:#fff;color:#3d2700}
.vc-troca{background:#fff6dc;padding:14px 22px;border-bottom:1px solid #e4dcdf}.vc-troca[hidden]{display:none}
.vc-pilula{position:fixed;right:14px;bottom:14px;z-index:2147483000;background:#f2b01e;color:#3d2700;font:bold 13px Arial;border-radius:999px;padding:7px 8px 7px 16px;display:flex;gap:12px;align-items:center;box-shadow:0 4px 16px #0005}.vc-pilula[hidden]{display:none}.vc-pilula.aviso{pointer-events:none;padding-right:16px}.vc-pilula.aviso .vc-b{display:none}
body:has(>.vc-pilula){padding-bottom:72px}   /* o fim da página não fica escondido atrás do botão */
@media print{.vc-faixa,.vc-pilula{display:none!important}}`;
  const estilo = txt => { const s = el('style'); s.textContent = txt; (document.head || document.documentElement).append(s); };
  estilo(CSS);

  window.AtlasVerComo = {
    ativo: false,
    montar(caixa, { api, base = '../' }) { limpar(); caixa.replaceChildren(); caixa.hidden = false; return seletor(caixa, { api, base }); }
  };
  const sessao = ler();
  if (!sessao || /\/adm\//.test(location.pathname)) return;

  // ===== daqui para baixo: só quando a aba está em "Ver como" =====
  window.AtlasVerComo.ativo = true;
  const MSG = 'Modo ghost: só leitura. Nada foi gravado.';   // "modo ghost": nome dado pelo Marinho em 17/12/2026
  const PODE = ['/api/imagens/links', '/api/login/sair'];
  window.fetch = async function (alvo, op) {
    const url = new URL(String((alvo && alvo.url) || alvo), location.href), metodo = String((op && op.method) || (alvo && alvo.method) || 'GET').toUpperCase();
    if (url.pathname.startsWith('/api/') && metodo !== 'GET' && !PODE.includes(url.pathname))
      return new Response(JSON.stringify({ ok: false, error: MSG }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    const r = await buscar(alvo, op);
    if (r.status === 401 && url.pathname.startsWith('/api/')) { limpar(); location.replace('adm/index.html#pessoas'); return new Promise(() => {}); }   // passou dos 60 min
    return r;
  };

  // O que fica travado em cada tela. Todo o resto (menus, abas, filtros, rolar, avançar e voltar, zoom, ver) continua livre.
  const BOTOES = [
    '#incluir', '#dlg #salvar', '#nova-turma', '#t-salvar', '#t-desativar', '#outra',                                                                                                  // Coordenação
    '#b-certa', '#b-corrigir', '#b-problema', '#b-descarte', '#b-devolver', '#devolver-ok', '#motivo-ok', '#editar-ok',                 // Catalogar questões
    '#b-concordo', '#b-pedir', '#b-enviar-pedido', '#b-finalizar', '#b-aceito', '#b-nao', '#b-enviar-treplica', '[data-tipo]',           // Avaliar provas
    '#ivs button', '#uns button', '.disp button',                                                                                                         // Disponibilidade
    '#enviar', '#repetida-enviar', '#grupo-adicionar',                                                                                   // Inserir questão / Finalizar prova
    '#approve', '#edit-item', '#request-adjustment', '#discard-item', '#request-fix', '#devolver-adm', '#rep-descartar', '#rep-nao',      // Supervisor: análise
    '#nova', '#add', '#excluir', '#confirmar-envio', '#confirmar-exclusao', '#enviar-diagramador', '.pc-enviar', '.pc-ajustar', '[data-r]', '#escolhidas .btns button:not(:first-child)',   // Supervisor: provas
    '#cl-proxima', '#cl-salvar', '#cl-devolver', '#cl-devolver-confirmar', '#cl-parar',                                                  // Classificar
    '#send-file', '#lot-list .danger',                                                                                                        // Redação: digitalização
    '#btn-concluir', '#btn-condenar', '#cond-ok', '.notas button', '.mt-dock button'                                                     // Redação: correção
  ];
  const CAMPOS = ['#dlg input', '#dlg select', '#dlg-t input', '#dlg-t select', '#q-catalogo input', '#q-catalogo select', '#q-catalogo textarea', '#q-catalogo button', '#sel-serie', '#sel-tipo', '#sel-nome',
    '#zero', '#obs', '#c5-motivo', '#pdf-file', '#turma-pilha', '#pedido-texto', '#treplica-texto', '.pc-texto', '#questao-form input', '#questao-form select', '#questao-form textarea', '#questao-form [contenteditable]'];
  const TRAVADOS = [...BOTOES, ...CAMPOS].join(',');
  const semIcone = '#ivs button,#uns button,.disp button,.notas button,.mt-dock button,#escolhidas .btns button:not(:first-child)';
  estilo(`:is(${TRAVADOS}){cursor:not-allowed!important;filter:grayscale(1)!important;opacity:.55!important}
:is(${BOTOES.join(',')}):not(${semIcone})::before{content:"🔒 "!important;font-size:.9em}`);
  const alvoTravado = e => e.target && e.target.closest && e.target.closest(TRAVADOS);
  for (const tipo of ['click', 'dblclick', 'mousedown', 'pointerdown', 'touchstart', 'beforeinput', 'input', 'change', 'paste', 'drop'])
    window.addEventListener(tipo, e => { if (e.isTrusted && alvoTravado(e)) { e.preventDefault(); e.stopImmediatePropagation(); if (tipo === 'click') avisar(); } }, { capture: true, passive: false });
  window.addEventListener('keydown', e => {
    if (alvoTravado(e) && e.key !== 'Tab' && e.key !== 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); return; }
    // atalho "A" do supervisor (adiciona ou retira a questão da prova)
    if (/supervisor-selecoes/.test(location.pathname) && /^a$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); e.stopImmediatePropagation(); avisar(); }
  }, true);
  window.addEventListener('submit', e => { e.preventDefault(); e.stopImmediatePropagation(); avisar(); }, true);
  // "Sair" da própria tela volta para o ADM, sem mexer em outro login guardado neste navegador.
  window.addEventListener('click', e => { if (e.target.closest && e.target.closest('[onclick*="ATLAS_SAIR"],#logout,.sessao-ativa button')) { e.preventDefault(); e.stopImmediatePropagation(); voltar(); } }, true);

  async function voltar() { await encerrar(); location.href = 'adm/index.html#pessoas'; }
  let faixaTxt, some;
  function avisar() { if (!faixaTxt) return; const p = document.querySelector('.vc-pilula'), t = p.querySelector('span'); p.hidden = false; p.classList.add('aviso'); t.textContent = '🔒 ' + MSG;   // o aviso não recebe clique: não pode cobrir um botão e levar ao ADM sem querer
     clearTimeout(some); some = setTimeout(() => { t.textContent = faixaTxt; p.classList.remove('aviso'); pilula(); }, 2500); }
  // O botão de sair fica sempre à vista, embaixo à direita, acompanhando a tela (17/12/2026; antes só aparecia ao rolar).
  const pilula = () => { const p = document.querySelector('.vc-pilula'); if (p) p.hidden = false; };
  function marcar() { for (const b of document.querySelectorAll(TRAVADOS)) if (b.getAttribute('aria-disabled') !== 'true') b.setAttribute('aria-disabled', 'true'); }
  function montarFaixa() {
    const v = sessao.ver_como, f = el('div', 'vc-faixa'), topo = el('div', 'vc-topo'); f.dataset.b3d = 'nao';
    faixaTxt = '👻 ' + v.pessoa.nome + ' · só leitura';
    const troca = el('div', 'vc-troca'); troca.hidden = true;
    const bt = el('button', 'vc-b claro', 'Trocar pessoa ▾'), bv = el('button', 'vc-b', 'Voltar ao ADM'); bt.type = bv.type = 'button'; bt.id = 'vc-trocar'; bv.id = 'vc-voltar';
    bt.setAttribute('aria-expanded', 'false');
    bt.addEventListener('click', () => { troca.hidden = !troca.hidden; bt.setAttribute('aria-expanded', String(!troca.hidden)); if (!troca.childElementCount) seletor(troca, { api: chamarAdm, base: '', inicial: v }); });
    bv.addEventListener('click', voltar);
    topo.append(el('span', '', '👻 Modo ghost: você está vendo como ' + v.pessoa.nome + ' · ' + descricao(v) + '. Só leitura: nada é gravado.'), bt, bv);
    f.append(topo, troca); document.body.prepend(f);
    const p = el('div', 'vc-pilula'); p.dataset.b3d = 'nao'; p.hidden = false; const b2 = el('button', 'vc-b', 'Sair do modo ghost'); b2.type = 'button'; b2.id = 'vc-sair'; b2.addEventListener('click', voltar);
    p.append(el('span', '', faixaTxt), b2); document.body.append(p);
    marcar(); new MutationObserver(marcar).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarFaixa); else montarFaixa();
})();
