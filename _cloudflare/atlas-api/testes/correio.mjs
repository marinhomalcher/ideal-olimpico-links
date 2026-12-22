// Correio de mentira dos testes. Desde 21/12/2026 o servidor só envia e-mail pela Microsoft (o enviador antigo saiu).
// correio(segredo) devolve as variáveis de login e de e-mail; cada envio é entregue ao fetch do próprio teste, em
// https://mailer.test/exec, no formato que as suítes já conferem: { email, codigo } ou { tipo:'aviso', email, assunto, texto }.
// Nada sai para a internet. Suíte que define as próprias MS_* continua tratando a Microsoft por conta dela.
const TENANT = 'correio-de-teste', REMETENTE = 'correio@teste.test';
const URL_TOKEN = 'https://login.microsoftonline.com/' + TENANT + '/oauth2/v2.0/token';
const URL_ENVIO = 'https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(REMETENTE) + '/sendMail';
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
const semTags = h => h.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

function embrulhar(interno) {
  return async (url, opcoes) => {
    if (String(url) === URL_TOKEN) return json({ access_token: 'token-de-teste', expires_in: 3600 });
    if (String(url) !== URL_ENVIO) return interno(url, opcoes);
    const m = JSON.parse(opcoes.body).message;
    const texto = m.body.contentType === 'HTML' ? semTags(m.body.content) : m.body.content;
    const codigo = m.subject === 'Seu código de acesso ao ATLAS' && texto.match(/é: (\d+)/)?.[1];
    for (const r of m.toRecipients) {
      const email = r.emailAddress.address;
      const resp = await interno('https://mailer.test/exec', { method: 'POST', body: JSON.stringify(codigo ? { email, codigo } : { tipo: 'aviso', email, assunto: m.subject, texto }) });
      const dados = await resp.json().catch(() => null);
      if (!resp.ok || dados?.ok !== true) return json({ error: { code: 'recusado' } }, 500);
    }
    return new Response(null, { status: 202 });
  };
}
let atual = globalThis.fetch, embrulhado = embrulhar(atual);
Object.defineProperty(globalThis, 'fetch', { configurable: true, get: () => embrulhado, set: f => { atual = f; embrulhado = embrulhar(f); } });

export const correio = segredo => ({
  ATLAS_LOGIN_SECRET: segredo, ATLAS_LINK_LEGACY_SECRET: segredo,
  MS_TENANT_ID: TENANT, MS_CLIENT_ID: 'correio-de-teste', MS_CLIENT_SECRET: 'segredo-do-correio', MS_REMETENTE: REMETENTE
});
