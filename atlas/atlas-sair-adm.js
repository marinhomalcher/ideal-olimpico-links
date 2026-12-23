// "Sair" das páginas do ADM (13/12/2026): no endereço do ATLAS vai para /api/adm/sair do próprio endereço, que apaga
// também o lembrete de 30 dias (cookie HttpOnly). Devolve true só quando o servidor confirmou.
window.atlasSairAdm = async function () {
  const proprio = location.hostname === 'atlas.provasideal.com.br';
  const base = proprio ? '' : 'https://atlas-api.marinhomalcher.workers.dev';
  const headers = { 'Content-Type': 'application/json' };
  let token = ''; try { token = sessionStorage.getItem('atlas_adm_token') || ''; } catch {}
  if (token) headers.Authorization = 'Bearer ' + token;
  try {
    const r = await fetch(base + '/api/adm/sair', { method: 'POST', headers, body: '{}', cache: 'no-store', credentials: 'same-origin' });
    const d = await r.json().catch(() => ({}));
    if (!(r.ok && d.ok) && !(!proprio && r.status === 401)) return false;
  } catch { return false; }
  try { sessionStorage.removeItem('atlas_adm_token'); } catch {}
  return true;
};

// "Manter conectado por 30 dias" nas páginas do ADM abertas direto (22/12/2026), igual ao painel /adm/.
// O lembrete é o cookie HttpOnly do próprio endereço do ATLAS; aqui só passa o token de 8 h da aba.
(() => {
  const PROPRIO = location.hostname === 'atlas.provasideal.com.br';
  const BASE = PROPRIO ? '' : 'https://atlas-api.marinhomalcher.workers.dev';
  async function enviar(caminho, corpo) {
    let r;
    try { r = await fetch(BASE + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), cache: 'no-store', credentials: 'same-origin' }); }
    catch { throw new Error('Sem conexão com o servidor do ATLAS.'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || 'A operação falhou.');
    return d;
  }
  window.atlasEntrarAdm = credential => enviar('/api/adm/login', { credential, lembrar: !!document.getElementById('lembrar-adm')?.checked });
  // Com o lembrete válido, guarda uma sessão nova na aba e devolve true.
  window.atlasRetomarAdm = async () => {
    if (!PROPRIO) return false;
    try { const d = await enviar('/api/adm/retomar', {}); sessionStorage.setItem('atlas_adm_token', d.token); return true; } catch { return false; }
  };
  document.addEventListener('DOMContentLoaded', () => {
    const botao = document.querySelector('#login-view #google-button');
    if (!botao || document.getElementById('lembrar-adm')) return;
    const l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.id = 'lembrar-adm'; c.style.cssText = 'width:auto;margin:0';
    l.style.cssText = 'display:flex;gap:8px;align-items:center;justify-content:center;font-size:14px;margin:10px 0;color:#70676b;cursor:pointer';
    l.append(c, 'Manter conectado neste computador por 30 dias'); botao.after(l);
  });
})();
