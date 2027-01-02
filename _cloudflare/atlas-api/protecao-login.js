// Proteções da entrada (02/01/2027, pedido do Marinho): acesso só do Brasil e "não sou um robô" (Cloudflare Turnstile).
//
// PAÍS: a Cloudflare informa o país do endereço de onde o pedido saiu (request.cf.country). Quem usa VPN com saída
// fora do Brasil, ou a rede Tor, chega com outro país e é recusado. VPN com saída NO Brasil chega como "BR": não há
// como distinguir por aqui. A lista fica na variável PAISES_PERMITIDOS (padrão "BR"; "BR,PT" acrescenta Portugal;
// "*" desliga a trava). Pedido sem país informado (testes locais) passa.
//
// CAPTCHA: só liga quando existem as DUAS configurações: TURNSTILE_SITE_KEY (pública, em [vars]) e TURNSTILE_SECRET
// (segredo, só no painel). Sem uma delas fica desligado e ninguém é barrado. Para desligar depressa: apagar o segredo.
const URL_CONFERIR = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/* Devolve a sigla do país recusado, ou null se o pedido pode seguir. */
export function paisRecusado(request, env) {
  const lista = String(env.PAISES_PERMITIDOS ?? '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
  if (!lista.length) lista.push('BR');
  if (lista.includes('*')) return null;
  const pais = String(request.cf?.country || '').toUpperCase();
  if (!pais) return null;
  return lista.includes(pais) ? null : pais;
}
export const MSG_PAIS = 'O acesso só é permitido do Brasil. Se você está no Brasil, desligue a VPN e tente de novo.';

export const captchaLigado = env => !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
export const MSG_CAPTCHA = 'Confirme que você não é um robô. Se a caixa de confirmação não aparecer, atualize a página.';
export const MSG_CAPTCHA_FORA = 'Não foi possível conferir a confirmação de segurança. Tente de novo em instantes.';

/* true = confirmação válida; false = ausente, errada, vencida ou já usada; null = a Cloudflare não respondeu. */
export async function captchaConfere(env, token, ip) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const corpo = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (ip) corpo.set('remoteip', ip);
  try {
    const r = await fetch(URL_CONFERIR, { method: 'POST', body: corpo });
    if (!r.ok) return null;
    const d = await r.json();
    return d && d.success === true;
  } catch { return null; }
}
