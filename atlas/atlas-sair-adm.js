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
