// Confere no servidor a sessão institucional antes de abrir uma área do ATLAS.
document.documentElement.style.visibility = 'hidden';
// 11/12/2026, pedido do Marinho: o "Inserir questão" da área do Professor fica fechado até ele pedir o contrário
// (os professores devem catalogar as questões das provas antigas). Para voltar a mostrar, trocar o false por true.
// (nos testes automáticos, que usam o formulário, ele continua aparecendo; o teste de login desliga com window.ATLAS_INSERIR_PROFESSOR = false)
const ATLAS_INSERIR_PROFESSOR = false || (navigator.webdriver === true && window.ATLAS_INSERIR_PROFESSOR !== false);
// 17/12/2026, pedido do Marinho: o item volta ao menu com cadeado e a página abre só para olhar
// (o professor vê o formulário, mas não preenche nem envia; ele vai inserir questões no futuro).
if (!ATLAS_INSERIR_PROFESSOR) {
  const st = document.createElement('style');
  st.textContent = 'a#aba-nova::after{content:" \\1F512";font-size:13px}#questao-form.atlas-so-olhar{pointer-events:none;user-select:none;opacity:.62;filter:grayscale(.35)}#atlas-so-olhar-aviso{margin:0 0 18px;padding:14px 18px;border-radius:12px;background:#fff4dc;border:1px solid #f2c46a;color:#5a3b00;font-weight:700}';
  document.head.appendChild(st);
  if (/\/professor(\.html)?$/.test(location.pathname)) {
    const travar = () => {
      const f = document.getElementById('questao-form'); if (!f) return;
      // só mexe no que ainda não está certo: senão o observador abaixo se chamaria sem parar
      if (!f.classList.contains('atlas-so-olhar')) f.classList.add('atlas-so-olhar');
      if (!f.hasAttribute('inert')) { f.setAttribute('aria-disabled', 'true'); f.setAttribute('inert', ''); }
      if (!document.getElementById('atlas-so-olhar-aviso')) {
        const av = document.createElement('p'); av.id = 'atlas-so-olhar-aviso'; av.setAttribute('role', 'note');
        av.textContent = '🔒 Inserir questão está fechado por enquanto: dá para ver como vai ser, mas ainda não dá para preencher nem enviar.';
        f.parentNode.insertBefore(av, f);
      }
      const av = document.getElementById('atlas-so-olhar-aviso'); const esconder = f.hidden || document.body.classList.contains('aba-resumo');
      if (av && av.hidden !== esconder) av.hidden = esconder;
    };
    document.addEventListener('submit', e => { if (e.target && e.target.id === 'questao-form') { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    document.addEventListener('DOMContentLoaded', () => { travar(); new MutationObserver(travar).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class'] }); });
  }
}
window.ATLAS_AUTH_READY = (async () => {
  // quem abre professor.html sem marca (o login) vai para "Catalogar questões"; "Meu resumo" e o "Inserir questão" do menu (#nova, só olhar) continuam abrindo.
  // 16/12/2026: no atlas.provasideal.com.br a página é servida sem ".html" (/professor), por isso o sufixo é opcional aqui e abaixo.
  if (!ATLAS_INSERIR_PROFESSOR && /\/professor(\.html)?$/.test(location.pathname) && location.hash !== '#resumo' && location.hash !== '#nova') { location.replace('professor-conferir.html'); return new Promise(() => {}); }
  const perfil = window.ATLAS_AREA ? 'Disponibilidade' : /\/supervisor[\w-]*(\.html)?$/.test(location.pathname) ? 'Supervisor' : 'Professor';
  const fail = () => {
    sessionStorage.removeItem('atlas_user_auth');
    localStorage.removeItem('atlas_user_auth');
    location.replace('index.html?perfil=' + encodeURIComponent(perfil));
    throw new Error('Sessão indisponível');
  };
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem('atlas_user_auth') || localStorage.getItem('atlas_user_auth') || 'null'); }
  catch { return fail(); }
  if (!saved?.token || !saved?.expira_em || Date.parse(saved.expira_em) <= Date.now()) return fail();
  let response, data;
  try {
    response = await fetch('https://atlas-api.marinhomalcher.workers.dev/api/login/sessao' + (window.ATLAS_AREA ? '?area=' + window.ATLAS_AREA : ''), {   // disponibilidade.html abre também no recesso
      headers: { Authorization: 'Bearer ' + saved.token }, cache: 'no-store'
    });
    data = await response.json();
  } catch {
    location.replace('index.html?perfil=' + encodeURIComponent(perfil) + '&erro=conexao');
    throw new Error('Sem conexão');
  }
  if (response.status === 423 && data?.ferias) { window.ATLAS_FERIAS(data.reabre, false); return new Promise(() => {}); }
  if (!response.ok || data?.ok !== true || !data.usuario) return fail();
  // Digitador só usa as duas páginas dele (lote e digitação); os outros não usam as páginas do digitador.
  const naPaginaDigitador = /\/digitador(-lote)?(\.html)?$/.test(location.pathname);
  if (data.usuario.papel === 'digitador' && !naPaginaDigitador) { location.replace('digitador-lote.html'); return new Promise(() => {}); }
  if (data.usuario.papel !== 'digitador' && naPaginaDigitador) { location.replace(data.usuario.papel === 'supervisor' ? 'supervisor.html' : 'professor.html'); return new Promise(() => {}); }
  // Professor que tentar abrir a área do Supervisor vai para a sua própria área (sem perder o login).
  if (perfil === 'Supervisor' && data.usuario.papel !== 'supervisor') {
    location.replace('professor.html');
    throw new Error('Área restrita ao Professor Revisor');
  }
  window.ATLAS_USER = data.usuario;
  // Disponibilidade no menu do professor (23/12/2026) e do professor revisor (28/12/2026); na própria página ela já vem escrita.
  if (perfil !== 'Disponibilidade' && data.usuario.papel !== 'digitador') {
    const por = () => { const m = document.querySelector('aside.menu-institucional'); if (!m || m.querySelector('#aba-disponibilidade')) return;
      const a = document.createElement('a'); a.id = 'aba-disponibilidade'; a.href = 'disponibilidade.html';
      a.innerHTML = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h22v20H5z M5 13h22 M11 4v5 M21 4v5"/><path stroke="var(--icone-acento, #a07736)" d="M11 20l4 4 7-7"/></svg>Disponibilidade'; m.append(a); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', por); else por();
  }
  // Quem dá aula de uma disciplina e também corrige redação acha a Redação no menu (22/12/2026: não há mais cartão dela no início).
  if (data.usuario.redacao) {
    const por = () => { const m = document.querySelector('aside.menu-institucional'); if (!m || m.querySelector('#aba-redacao')) return;
      const a = document.createElement('a'); a.id = 'aba-redacao'; a.href = 'redacao.html'; a.textContent = 'Redação'; m.append(a); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', por); else por();
  }
  document.documentElement.style.visibility = '';
  return data.usuario;
})();
window.ATLAS_SAIR = async function () {
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem('atlas_user_auth') || localStorage.getItem('atlas_user_auth') || 'null'); } catch {}
  sessionStorage.removeItem('atlas_user_auth');
  localStorage.removeItem('atlas_user_auth');
  if (saved?.token) {
    try {
      await fetch('https://atlas-api.marinhomalcher.workers.dev/api/login/sair', {
        method: 'POST', headers: { Authorization: 'Bearer ' + saved.token }, cache: 'no-store'
      });
    } catch {}
  }
  location.href = 'index.html';
};

// Chamada ao servidor do ATLAS com a sessão do usuário. Sessão vencida volta para o login.
window.ATLAS_API = async function (path, { method = 'GET', body, raw } = {}) {
  const perfil = window.ATLAS_AREA ? 'Disponibilidade' : /\/supervisor[\w-]*(\.html)?$/.test(location.pathname) ? 'Supervisor' : 'Professor';
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem('atlas_user_auth') || localStorage.getItem('atlas_user_auth') || 'null'); } catch {}
  const headers = {};
  if (saved?.token) headers.Authorization = 'Bearer ' + saved.token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = raw.type || 'application/octet-stream';
  let response;
  try {
    response = await fetch('https://atlas-api.marinhomalcher.workers.dev' + path, {
      method, headers, body: raw ? raw : body === undefined ? undefined : JSON.stringify(body), cache: 'no-store'
    });
  } catch { throw new Error('Sem conexão com o servidor do ATLAS. Seus dados continuam na tela; tente novamente.'); }
  const data = await response.json().catch(() => ({}));
  if (response.status === 423 && data.ferias) { window.ATLAS_FERIAS(data.reabre, false); throw new Error(data.error || 'FÉRIAS'); }
  if (response.status === 401) {
    try { if (typeof window.ATLAS_ANTES_DE_SAIR === 'function') window.ATLAS_ANTES_DE_SAIR(); } catch {}
    sessionStorage.removeItem('atlas_user_auth');
    localStorage.removeItem('atlas_user_auth');
    location.replace('index.html?perfil=' + encodeURIComponent(perfil));
    throw new Error('Sessão expirada. Entre novamente.');
  }
  if (!response.ok || data.ok !== true) { const erro = new Error(data.error || 'A operação falhou. Tente novamente.'); erro.dados = data; erro.status = response.status; throw erro; }
  return data;
};

// Imagens coladas no editor vão para o armazenamento do ATLAS (R2); a questão guarda só o endereço.
window.ATLAS_ENVIAR_IMAGEM = async function (blob) {
  return (await window.ATLAS_API('/api/imagens', { method: 'POST', raw: blob })).url;
};
// Troca links de imagem vencidos (rascunhos antigos) por links novos.
window.ATLAS_RENOVAR_IMAGENS = async function (dados) {
  const re = /https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?e=\d{1,12}(?:&amp;|&)s=[0-9a-f]{64}/g;
  const links = [...new Set(Object.values(dados || {}).filter(v => typeof v === 'string').flatMap(v => v.match(re) || []))];
  if (!links.length) return dados;
  const pedido = links.map(l => l.replace(/&amp;/g, '&'));
  const { links: novos } = await window.ATLAS_API('/api/imagens/links', { method: 'POST', body: { links: pedido } });
  const out = { ...dados };
  for (const k of Object.keys(out)) if (typeof out[k] === 'string') out[k] = out[k].replace(re, l => {
    const n = novos[l.replace(/&amp;/g, '&')]; return n ? (l.includes('&amp;') ? n.replace(/&/g, '&amp;') : n) : l;
  });
  return out;
};
