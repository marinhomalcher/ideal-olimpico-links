// ADM do ATLAS (atlas/adm/, em atlas.provasideal.com.br/adm/), separado do ADM das Olimpíadas desde 13/12/2026.
// Hub de administração: confere a sessão do administrador do ATLAS (/api/adm/sessao);
// sem sessão, mostra o botão "Entrar com Google" do ATLAS. O token fica no sessionStorage, na mesma
// chave das páginas admin do ATLAS (atlas_adm_token), então elas abrem já conectadas na mesma aba.
(() => {
  const API = 'https://atlas-api.marinhomalcher.workers.dev';
  const GOOGLE_CLIENT_ID = '432003570373-cscu1nvoldack2luihm9lnlsi9q2p115.apps.googleusercontent.com';
  const TOKEN_KEY = 'atlas_adm_token';
  const ABAS = ['questoes', 'redacao', 'pessoas', 'sistema'];
  const $ = s => document.querySelector(s);
  const loginSec = $('#loginSec'), appSec = $('#appSec'), badge = $('#admBadge'), loginStatus = $('#loginStatus');

  // 13/12/2026: no endereço próprio do portal, login, retomar e sair vão para /api/ do mesmo endereço (cookie HttpOnly
  // de 30 dias, só se marcar "Manter conectado"). O resto continua no servidor de sempre, com o token da aba.
  const PROPRIO = location.hostname === 'atlas.provasideal.com.br';   // idealolimpico.com.br entra quando o DNS dele estiver na Cloudflare
  const LOCAIS = ['/api/adm/login', '/api/adm/retomar', '/api/adm/sair'];
  function base(path) { return PROPRIO && LOCAIS.includes(path) ? '' : API; }
  function getToken() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } }
  function setToken(t) { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch {} }
  function status(text, isError) { loginStatus.textContent = text || ''; loginStatus.classList.toggle('error', !!isError); }

  async function api(path, { method = 'GET', body } = {}) {
    const headers = {};
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try { response = await fetch(base(path) + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', credentials: 'same-origin' }); }
    catch { throw new Error('Sem conexão com o servidor do ATLAS.'); }
    let data = {};
    try { data = await response.json(); } catch {}
    if (response.status === 401 && path !== '/api/adm/login' && path !== '/api/adm/retomar') { setToken(''); showLogin(data.error || 'Sessão expirada. Entre novamente.'); throw new Error('__sessao__'); }
    if (!response.ok || !data.ok) throw new Error(data.error || 'A operação falhou.');
    return data;
  }

  function loadGoogle() {
    return new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Não foi possível carregar o login do Google.'));
      document.head.appendChild(s);
    });
  }

  async function showLogin(message = '', isError = true) {
    appSec.classList.add('hidden'); badge.classList.add('hidden'); loginSec.classList.remove('hidden');
    status(message, isError && !!message);
    try {
      await loadGoogle();
      google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onCredential, auto_select: false, ux_mode: 'popup' });
      $('#googleBtn').replaceChildren();
      google.accounts.id.renderButton($('#googleBtn'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR' });
    } catch (e) { status(e.message, true); }
  }

  async function onCredential(resp) {
    status('Confirmando login…');
    try { const lembrar = !!document.querySelector('#lembrar')?.checked; const data = await api('/api/adm/login', { method: 'POST', body: { credential: resp.credential, lembrar } }); setToken(data.token); showApp(data.email); }
    catch (e) { if (e.message !== '__sessao__') status(e.message, true); }
  }

  function showApp(email) {
    loginSec.classList.add('hidden'); appSec.classList.remove('hidden'); badge.classList.remove('hidden');
    $('#admEmail').textContent = email || '';
    abrirAba(abaDoEndereco(), false);
    // Pendências do ADM (no lugar dos e-mails): o mesmo quadro da área do Administrador do ATLAS.
    if (window.AtlasPendencias) window.AtlasPendencias.montar($('#pendencias'), { api, base: '../' });
    // "Ver como": a tela de qualquer professor, supervisor ou pessoa da Redação, só leitura.
    if (window.AtlasVerComo) window.AtlasVerComo.montar($('#ver-como'), { api, base: '../' });
  }

  // Abas: a escolhida fica no endereço (#atlas), para favorito e para voltar do navegador.
  function abaDoEndereco() { const h = location.hash.replace('#', ''); return ABAS.includes(h) ? h : ABAS[0]; }
  function abrirAba(id, gravar = true) {
    for (const aba of ABAS) {
      const atual = aba === id;
      $('#tab-' + aba).setAttribute('aria-selected', atual ? 'true' : 'false');
      $('#aba-' + aba).classList.toggle('hidden', !atual);
    }
    if (gravar && location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => abrirAba(b.dataset.aba)));
  window.addEventListener('hashchange', () => abrirAba(abaDoEndereco(), false));

  $('#sairBtn').addEventListener('click', async () => {
    // 13/12/2026: só diz "Você saiu" depois que o servidor confirmou (no endereço do ATLAS isso apaga também o lembrete de 30 dias)
    try { await api('/api/adm/sair', { method: 'POST', body: {} }); }
    catch (e) { if (e.message !== '__sessao__') status('Não foi possível sair agora. Tente de novo.', true); return; }   // 401 já mostrou o login; nunca dizer "Você saiu" sem confirmação
    setToken('');
    try { google.accounts.id.disableAutoSelect(); } catch {}
    showLogin('Você saiu da administração.', false);
  });

  (async () => {
    if (!getToken() && PROPRIO) {   // "Manter conectado": o cookie do próprio endereço devolve uma sessão nova de 8 h
      try { const r = await api('/api/adm/retomar', { method: 'POST', body: {} }); setToken(r.token); return showApp(r.email); } catch {}
    }
    if (!getToken()) return showLogin();
    try { const s = await api('/api/adm/sessao'); showApp(s.email); }
    catch (e) { if (e.message !== '__sessao__') showLogin(e.message); }
  })();
})();
