// ATLAS — servidor (Cloudflare Worker).
import { pedidoVerComo, acessoVerComo, travarEnv, rotaVerComoAdm } from './ver-como.js';
import { rotaRedacaoAdm, rotaRedacaoUsuario, limparAlunosVirada, RedacaoError } from './redacao-cadastros.js';
import { rotaLotesUsuario, rotaLotesAdm, limparPdfCancelados } from './redacao-lotes.js';
import { rotaCorrecao } from './redacao-correcao.js';
import { encerrarAnoAutomatico } from './redacao-encerrar.js';
import { rotaDesempenhoAdm, rotaDesempenhoPortal } from './desempenho.js';
import { rotaCertificadosPortal } from './certificados.js';
import { listarPessoas, salvarPessoa, excluirPessoa } from './pessoas.js';
import { tabelaDeCodigos, codificarNomes, origemDoSegredo } from './codigo-supervisor.js';
import { rotaPessoasPlanilha } from './pessoas-planilha.js';
import { rotaAlunosAdm, rotaAlunosPortal } from './alunos.js';
import { rotaOlimpiadasAdm, catalogoPublico, rotaCatalogoPortal } from './olimpiadas.js';
import { rpcPortal } from './portal-aluno.js';
import { rotaCalendarioAdm } from './calendario.js';
import { rotaProvasAdm, provaDaSelecao, provasAbertasDaDisciplina, provaParaNovaSelecao, ligarSelecao, desligarSelecao, fecharProvaSeCompleta, aoDevolverSelecao, entregarProva } from './provas.js';
import { indiceDe, procurar } from './semelhanca.js';
import { abrirAvaliacao, resumoAvaliacao, rotaAvaliacoesProfessor, rotaAvaliacoesSupervisor, rotaAvaliacoesAdm } from './avaliacoes.js';
import { rotaConteudoProfessor, rotaConteudoAdm } from './conteudo.js';
import { motivoHtmlRecusado } from './html-permitido.js';
import { cotaDe, cicloDe, cicloAnterior, cicloPorMes, linhasDoCiclo, fecharMes, fotoDoMes, mesesDoAno, fimDoAno, gerarXlsx, nomeXlsx, TIPO_XLSX, htmlDoEmail } from './catalogacao-mensal.js';
// Administração: login "Entrar com Google", liberado SOMENTE para o e-mail em ADMIN_EMAIL.
// Professores e Supervisores: login por código no e-mail institucional.
// Questões: enviadas pelo Professor e analisadas pelo Supervisor da disciplina (tabelas itens/item_versoes/revisoes).
// Nenhum segredo neste arquivo: o token de sessão é aleatório e só o hash dele fica no banco.
// 13/12/2026: o ATLAS ganha endereço próprio (atlas.provasideal.com.br); os dois endereços valem durante a transição.
const ALLOWED_ORIGINS = Object.freeze(['https://idealolimpico.com.br', 'https://www.idealolimpico.com.br', 'https://atlas.provasideal.com.br']);
const DISCIPLINAS = Object.freeze(['Artes', 'Biologia', 'Educação Física', 'Filosofia', 'Física', 'Geografia', 'História',
  'Inglês', 'Literatura', 'Matemática', 'Português', 'Química', 'Sociologia']);   // Educação Física desde 12/12/2026 (ENEM: H9 a H11)
// Regra da escola: somente @grupoideal.com.br (sem subdomínios, sem exceções).
const EMAIL_INSTITUCIONAL = /^[a-z0-9._-]+@grupoideal\.com\.br$/;
const EMAIL_LOGIN_ATLAS = /^[a-z0-9._+-]+@grupoideal\.com\.br$/;
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = Object.freeze(['accounts.google.com', 'https://accounts.google.com']);
const SESSAO_ADM_HORAS = 8;
const MAX_BODY_BYTES = 64 * 1024;

let googleKeysCache = { keys: null, expires: 0 };

function reply(body, status, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin'
  };
  if (ALLOWED_ORIGINS.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Max-Age'] = '600';
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

function comCookie(r) { return r; }
function respostaPdf(arquivo, origin) {
  const headers = {
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'inline; filename="' + arquivo.nome + '"',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin'
  };
  if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return new Response(arquivo.body, { status: 200, headers });
}

// Resposta JSON com as imagens trocadas por links assinados.
async function replyAssinado(env, body, status, origin) {
  const resp = reply(body, status, origin);
  const texto = await assinarImagensNoTexto(env, await resp.text());
  return new Response(texto, { status: resp.status, headers: resp.headers });
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- férias: ATLAS fechado para professores, supervisores e digitadores ----------
// Professor e supervisor: julho inteiro e recesso de 22 de dezembro a 4 de janeiro (horário de Brasília; decisão do Marinho em 09/12/2026: reabre em 05/01).
// Antes (18/11/2026): de 15/12 a 09/01.
// Digitador: só julho (trabalha no recesso). A Administração entra sempre.
function hojeSP(env) {
  const teste = env && env.ATLAS_HOJE_TESTE;   // só para testes automáticos (AAAA-MM-DD)
  if (teste && /^\d{4}-\d{2}-\d{2}$/.test(teste)) return teste;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
// Manutenção (15/12/2026, pedido do Marinho): fecha o ATLAS das questões para todos, menos a Administração,
// enquanto ATLAS_MANUTENCAO = "1" no wrangler.toml. A Redação continua aberta. Para reabrir: "0" e novo deploy.
// ATLAS_MANUTENCAO_ATE (17/12/2026, pedido do Marinho): data e hora de Belém ("AAAA-MM-DDTHH:MM") em que a manutenção
// acaba sozinha, sem novo deploy. Vazio = só o "0"/"1" decide.
function emManutencao(env) { if (env && env.__verComo) return false;   // o ADM em "Ver como" passeia com o ATLAS fechado
  if (String((env && env.ATLAS_MANUTENCAO) || '') !== '1') return false;
  const ate = String((env && env.ATLAS_MANUTENCAO_ATE) || '');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ate)) {
    const agoraBelem = (env && env.ATLAS_AGORA_TESTE) || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 16);   // Belém = UTC-3 o ano todo
    if (agoraBelem >= ate) return false;
  }
  return true; }
function bloquearManutencao(env) {
  if (!emManutencao(env)) return;
  const e = new HttpError(423, 'O ATLAS está fechado em virtude do recesso dos professores.');
  e.extra = { ferias: true, manutencao: true, reabre: 'manutencao' };
  throw e;
}
async function bloquearManutencaoForaDaRedacao(env, usuarioId, email) {
  if (!emManutencao(env)) return;
  const red = await env.DB.prepare(
    'SELECT 1 AS ok FROM redacao_equipe e JOIN usuarios u ON u.id = e.usuario_id WHERE e.ativo = 1 AND u.ativo = 1 AND (u.id = ? OR u.email = ? COLLATE NOCASE)'
  ).bind(usuarioId || 0, email || '').first();
  if (!red) bloquearManutencao(env);
}
function emFerias(env, digitador = false) {
  if (env && env.__verComo) return false;
  const [, m, d] = hojeSP(env).split('-').map(Number);
  return m === 7 || (!digitador && ((m === 1 && d <= 4) || (m === 12 && d >= 22)));
}
function voltaDasFerias(env) {
  const [a, m] = hojeSP(env).split('-').map(Number);
  return m === 7 ? '1º de agosto' : '5 de janeiro';
}
function bloquearFerias(env, digitador = false) {
  if (!emFerias(env, digitador)) return;
  const e = new HttpError(423, 'FÉRIAS. O ATLAS está fechado para professores e supervisores e reabre em ' + voltaDasFerias(env) + '.');
  e.extra = { ferias: true, reabre: voltaDasFerias(env) };
  throw e;
}

// No recesso de dezembro/janeiro só o digitador (ativo e no prazo) entra; por isso o login consulta o cadastro.
async function bloquearFeriasLogin(env, email) {
  await bloquearManutencaoForaDaRedacao(env, 0, email);
  if (!emFerias(env)) return;
  const dig = emFerias(env, true) ? null : await env.DB.prepare(
    "SELECT 1 AS ok FROM usuarios u LEFT JOIN redacao_equipe e ON e.usuario_id = u.id " +
    "WHERE u.email = ? COLLATE NOCASE AND u.ativo = 1 AND u.papel = 'professor' " +
    "AND (u.digitador = 1 OR (e.digitalizador = 1 AND e.ativo = 1)) " +
    "AND (u.acesso_ate IS NULL OR u.acesso_ate >= date('now','-3 hours'))"
  ).bind(email).first();
  bloquearFerias(env, !!dig);
}

// ---------- utilidades ----------
function b64urlToBytes(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
function bytesToB64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
function isoDaqui(horas) {
  return new Date(Date.now() + horas * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
function agoraIso() { return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'); }

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Formato inválido.');
  }
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw new HttpError(413, 'Dados grandes demais.');
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel();
          throw new HttpError(413, 'Dados grandes demais.');
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
  }
  let data;
  try { data = JSON.parse(text); } catch { throw new HttpError(400, 'Dados inválidos.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Dados inválidos.');
  return data;
}

// ---------- login Google (verificação do ID token) ----------
async function googleKeys(forceRefresh = false) {
  if (!forceRefresh && googleKeysCache.keys && Date.now() < googleKeysCache.expires) return googleKeysCache.keys;
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) throw new HttpError(503, 'Não foi possível confirmar o login com o Google.');
  const data = await response.json();
  const maxAge = Number((response.headers.get('Cache-Control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  googleKeysCache = { keys: Array.isArray(data.keys) ? data.keys : [], expires: Date.now() + Math.min(maxAge, 86400) * 1000 };
  return googleKeysCache.keys;
}

async function verifyGoogleIdToken(token, env) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new HttpError(401, 'Login inválido.');
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch { throw new HttpError(401, 'Login inválido.'); }
  if (header.alg !== 'RS256' || !header.kid) throw new HttpError(401, 'Login inválido.');
  let jwk = (await googleKeys()).find(k => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find(k => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'Login inválido.');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!valid) throw new HttpError(401, 'Login inválido.');
  const now = Math.floor(Date.now() / 1000);
  if (!GOOGLE_ISSUERS.includes(payload.iss) || payload.aud !== env.GOOGLE_CLIENT_ID ||
      typeof payload.exp !== 'number' || payload.exp < now - 60 ||
      (typeof payload.iat === 'number' && payload.iat > now + 300)) {
    throw new HttpError(401, 'Login inválido ou expirado. Entre novamente.');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string') throw new HttpError(403, 'Conta Google sem e-mail confirmado.');
  return payload;
}

// ---------- sessões ----------
// 13/12/2026: cada sessão fica presa ao portal onde o login foi feito (ATLAS ou Olimpíadas), pela origem do navegador.
// O token de um portal não vale no outro. Sessões antigas (sem portal) não valem mais: novo login.
function portalDaOrigem(request) {
  const o = request.headers.get('Origin') || '';
  if (o === 'https://atlas.provasideal.com.br') return 'atlas';
  if (o === 'https://idealolimpico.com.br' || o === 'https://www.idealolimpico.com.br') return 'olimpiadas';
  return null;
}
async function criarSessao(env, request, tipo, email, usuarioId, horas, expiraMax = null, prefixo = '') {
  const portal = portalDaOrigem(request);
  if (!portal) throw new HttpError(403, 'Origem não autorizada.');
  const token = prefixo + bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));   // prefixo "ver_" = sessão só leitura (ver-como.js)
  let expira = isoDaqui(horas);
  if (expiraMax && expiraMax < expira) expira = expiraMax;   // sessão retomada não passa do fim do lembrete de 30 dias
  await env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(agoraIso()).run();
  await env.DB.prepare('INSERT INTO sessoes (token_hash, tipo, email, usuario_id, expira_em, portal) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), tipo, email, usuarioId, expira, portal).run();
  return { token, expira_em: expira };
}

/* "Manter conectado por 30 dias" (13/12/2026), só para o ADM. Um cookie HttpOnly por portal (Secure, SameSite=Strict,
   sem Domain, Path=/api/adm/) guarda um lembrete; ele só serve para RETOMAR: gera uma sessão comum de 8 h no mesmo
   portal. Só vale em pedido do próprio endereço do portal (api em atlas.provasideal.com.br/api/ ou idealolimpico.com.br/api/),
   com Origin igual ao endereço. Prazo contado do login, sem renovação; sair apaga o lembrete e o cookie. */
const COOKIE_LEMBRAR = 'atlas_adm_lembrar';
const LEMBRAR_DIAS = 30;
// 13/12/2026: páginas antigas do ATLAS (idealolimpico.com.br/atlas/...) vão para atlas.provasideal.com.br.
// Só páginas (.html ou sem extensão); arquivos (.js, .css, imagens) passam. Alunos e Mapas de desempenho ficam aqui.
function redirecionarAtlasAntigo(url) {
  const caminho = url.pathname.replace(/^\/atlas(\/|$)/, '/');
  if (/\/(alunos-admin|desempenho-admin)(\.html)?$/.test(caminho)) return null;
  const ultimo = caminho.split('/').pop();
  if (ultimo.includes('.') && !ultimo.endsWith('.html')) return null;
  return new Response(null, { status: 302, headers: { Location: 'https://atlas.provasideal.com.br' + caminho + url.search, 'Cache-Control': 'no-store' } });
}
function portalDoProprioEndereco(request) {
  const u = new URL(request.url), o = request.headers.get('Origin') || '';
  if (o !== 'https://' + u.host) return null;
  return portalDaOrigem(request);
}
function lerCookie(request, nome) {
  for (const parte of (request.headers.get('Cookie') || '').split(';')) {
    const i = parte.indexOf('='); if (i < 0) continue;
    if (parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim();
  }
  return '';
}
function cookieLembrar(valor, segundos) {
  return COOKIE_LEMBRAR + '=' + valor + '; Max-Age=' + segundos + '; Path=/api/adm/; HttpOnly; Secure; SameSite=Strict';
}
async function criarLembrete(env, portal, email) {
  const token = bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('DELETE FROM adm_lembretes WHERE expira_em < ?').bind(agoraIso()).run();
  await env.DB.prepare('INSERT INTO adm_lembretes (token_hash, portal, email, expira_em) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), portal, email, isoDaqui(24 * LEMBRAR_DIAS)).run();
  return token;
}
async function retomarPeloLembrete(request, env) {
  const portal = portalDoProprioEndereco(request);
  if (!portal) throw new HttpError(403, 'Origem não autorizada.');
  const lembrete = lerCookie(request, COOKIE_LEMBRAR);
  if (!lembrete || lembrete.length > 200) throw new HttpError(401, 'Faça login para continuar.');
  const row = await env.DB.prepare('SELECT portal, email, expira_em FROM adm_lembretes WHERE token_hash = ?').bind(await sha256Hex(lembrete)).first();
  if (!row || row.portal !== portal || row.expira_em < agoraIso() || row.email.toLowerCase() !== String(env.ADMIN_EMAIL || '').toLowerCase()) {
    throw new HttpError(401, 'Faça login para continuar.');
  }
  const sessao = await criarSessao(env, request, 'adm', row.email.toLowerCase(), null, SESSAO_ADM_HORAS, row.expira_em);
  await registrar(env, 'adm_retomou', { portal });
  return { ok: true, ...sessao, email: row.email.toLowerCase(), lembrar_ate: row.expira_em };
}
async function apagarLembrete(request, env) {
  const lembrete = lerCookie(request, COOKIE_LEMBRAR);
  if (lembrete && lembrete.length <= 200) await env.DB.prepare('DELETE FROM adm_lembretes WHERE token_hash = ?').bind(await sha256Hex(lembrete)).run();
}

async function sessaoAtual(request, env, tipo) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || token.length > 200) throw new HttpError(401, 'Faça login para continuar.');
  const row = await env.DB.prepare('SELECT token_hash, tipo, email, usuario_id, expira_em, portal FROM sessoes WHERE token_hash = ?')
    .bind(await sha256Hex(token)).first();
  if (!row || row.tipo !== tipo || row.expira_em < agoraIso()) throw new HttpError(401, 'Sessão expirada. Faça login novamente.');
  if (!row.portal || row.portal !== portalDaOrigem(request)) throw new HttpError(401, 'Sessão de outro portal. Faça login novamente.');
  const path = new URL(request.url).pathname;
  const compartilhada = path === '/api/adm/sessao' || path === '/api/adm/sair' ||
    (request.method === 'GET' && path === '/api/adm/redacao/turmas') ||
    (request.method === 'GET' && /^\/api\/adm\/redacao\/lotes\/\d+\/pdf$/.test(path));
  const portalNecessario = /^\/api\/adm\/(alunos|desempenho|olimpiadas)(\/|$)/.test(path) ? 'olimpiadas' : 'atlas';
  if (!compartilhada && row.portal !== portalNecessario) {
    throw new HttpError(403, 'Operação indisponível neste portal.');
  }
  if (tipo === 'adm' && row.email.toLowerCase() !== String(env.ADMIN_EMAIL || '').toLowerCase()) {
    throw new HttpError(403, 'Acesso restrito ao administrador.');
  }
  return row;
}

async function registrar(env, acao, detalhe, usuarioId = null) {
  await env.DB.prepare('INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, ?, ?)')
    .bind(usuarioId, acao, JSON.stringify(detalhe)).run();
}

// ---------- validações de cadastro ----------
function limparNome(value) {
  const nome = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (nome.length < 2 || nome.length > 120) throw new HttpError(400, 'Informe o nome do professor (2 a 120 letras).');
  return nome;
}
function limparEmail(value) {
  let email = String(value ?? '').trim().toLowerCase();
  if (email && !email.includes('@')) email += '@grupoideal.com.br';
  if (!EMAIL_INSTITUCIONAL.test(email) || email.length > 120) throw new HttpError(400, 'Use um e-mail @grupoideal.com.br.');
  return email;
}
function limparDisciplina(value) {
  if (!DISCIPLINAS.includes(value)) throw new HttpError(400, 'Escolha uma disciplina válida.');
  return value;
}

async function listarProfessores(env) {
  const { results } = await env.DB.prepare(
    "SELECT id, nome, email, disciplina, papel, ativo, digitador, acesso_ate, classificador FROM usuarios WHERE papel IN ('professor','supervisor') AND (disciplina IS NOT NULL OR digitador = 1) ORDER BY nome COLLATE NOCASE"
  ).all();
  return results.map(r => ({ ...r, ativo: r.ativo === 1, digitador: r.digitador === 1, classificador: r.classificador === 1 }));
}
function limparAcessoAte(value) {
  if (value === undefined || value === null || value === '') return null;
  const v = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) throw new HttpError(400, 'Data de término do acesso inválida.');
  return v;
}

async function emailEmUso(env, email, exceptId = null) {
  const row = await env.DB.prepare('SELECT id FROM usuarios WHERE email = ?').bind(email).first();
  return row && row.id !== exceptId;
}


async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, '0')).join('');
}
function secureEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function gerarCodigoAcesso() {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(value[0] % 1000000).padStart(6, '0');
}
async function consultarLimiteLogin(env, key, windowSeconds, maxRequests) {
  const now = Math.floor(Date.now() / 1000);
  const sql = 'INSERT INTO login_rate_limits (chave, janela_inicio, quantidade) VALUES (?, ?, 1) ' +
    'ON CONFLICT(chave) DO UPDATE SET ' +
    'janela_inicio = CASE WHEN login_rate_limits.janela_inicio + ? <= excluded.janela_inicio ' +
    'THEN excluded.janela_inicio ELSE login_rate_limits.janela_inicio END, ' +
    'quantidade = CASE WHEN login_rate_limits.janela_inicio + ? <= excluded.janela_inicio ' +
    'THEN 1 ELSE login_rate_limits.quantidade + 1 END RETURNING quantidade, janela_inicio';
  const row = await env.DB.prepare(sql).bind(key, now, windowSeconds, windowSeconds).first();
  await env.DB.prepare('DELETE FROM login_rate_limits WHERE janela_inicio < ?')
    .bind(now - 172800).run();
  return { permitido: Number(row?.quantidade || 0) <= maxRequests, aguardeMinutos: Math.max(1, Math.ceil((Number(row?.janela_inicio || now) + windowSeconds - now) / 60)) };
}
async function contarTentativaLogin(env, key, windowSeconds, maxRequests) {
  return (await consultarLimiteLogin(env, key, windowSeconds, maxRequests)).permitido;
}
// ---------- envio de e-mail pela Microsoft (Graph), como olimpiadas@grupoideal.com.br ----------
// Configuração: MS_TENANT_ID, MS_CLIENT_ID e MS_REMETENTE em [vars]; MS_CLIENT_SECRET como segredo no painel.
// O aplicativo só tem "Application Mail.Send" restrito à caixa do remetente (RBAC for Applications no Exchange).
// Sem MS_CLIENT_SECRET, ou se a Microsoft recusar, usa o enviador antigo (Apps Script) como reserva.
let tokenMicrosoft = null; // { valor, expira } — reaproveitado entre pedidos na mesma instância
function microsoftConfigurado(env) {
  return !!(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.MS_REMETENTE);
}
async function tokenDaMicrosoft(env) {
  if (tokenMicrosoft && tokenMicrosoft.cliente === env.MS_CLIENT_ID && tokenMicrosoft.expira > Date.now() + 60000) return tokenMicrosoft.valor;
  const resp = await fetch('https://login.microsoftonline.com/' + encodeURIComponent(env.MS_TENANT_ID) + '/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.MS_CLIENT_ID, client_secret: env.MS_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }).toString()
  });
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok || !dados.access_token) throw new Error('token Microsoft recusado (' + resp.status + ' ' + (dados.error || '') + ')');
  tokenMicrosoft = { valor: dados.access_token, cliente: env.MS_CLIENT_ID, expira: Date.now() + Number(dados.expires_in || 3000) * 1000 };
  return tokenMicrosoft.valor;
}
function base64DeBytes(u) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
// para: um e-mail ou uma lista; anexos: [{ nome, tipo, bytes }] (só pela Microsoft); html: versão colorida do mesmo texto
// (aviso da avaliação aos professores), só pela Microsoft — o enviador reserva manda o texto simples.
async function enviarPelaMicrosoft(env, para, assunto, texto, anexos = [], html = null) {
  const token = await tokenDaMicrosoft(env);
  const lista = Array.isArray(para) ? para : [para];
  const resp = await fetch('https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(env.MS_REMETENTE) + '/sendMail', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: { subject: assunto, body: html ? { contentType: 'HTML', content: html } : { contentType: 'Text', content: texto }, toRecipients: lista.map(a => ({ emailAddress: { address: a } })),
        ...(anexos.length ? { attachments: anexos.map(a => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.nome, contentType: a.tipo, contentBytes: base64DeBytes(a.bytes), ...(a.cid ? { isInline: true, contentId: a.cid } : {}) })) } : {}) },
      saveToSentItems: true
    })
  });
  if (resp.status !== 202) {
    const erro = await resp.json().catch(() => ({}));
    if (resp.status === 401) tokenMicrosoft = null;
    throw new Error('envio Microsoft recusado (' + resp.status + ' ' + (erro?.error?.code || '') + ')');
  }
}
// Envios programados (18/12/2026): e-mails com hora marcada, conferidos todo dia às 8h de Belém (cron "0 11 * * *").
// Cada envio é um JSON no R2 em programados/<id>.json: { quando: "2026-12-21T08:00" (hora de Belém), para: [...], assunto,
// html, texto, anexos: [{ nome, tipo, chave (no R2), cid (imagem dentro do texto) }] }. Destinatários e texto ficam no R2,
// fora do repositório público. Envio feito fica marcado em meta "programado_<id>" e não se repete. Se o dia passou há mais
// de 3 dias (o ATLAS ficou parado), não manda atrasado: avisa o ADM.
async function enviarProgramados(env, agora = new Date()) {
  if (!env.IMAGENS || typeof env.IMAGENS.list !== 'function') return;
  const lista = await env.IMAGENS.list({ prefix: 'programados/' });
  const belem = d => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 16);
  const agoraBelem = belem(agora), limite = belem(new Date(agora.getTime() - 3 * 86400e3));
  for (const o of (lista.objects || [])) {
    if (!o.key.endsWith('.json')) continue;
    const id = o.key.slice('programados/'.length, -'.json'.length);
    const chave = 'programado_' + id;
    if (await env.DB.prepare('SELECT valor FROM meta WHERE chave = ?').bind(chave).first()) continue;
    const obj = await env.IMAGENS.get(o.key);
    const p = JSON.parse(await new Response(obj.body).text());
    if (!p.quando || p.quando > agoraBelem) continue;
    const marcar = valor => env.DB.prepare('INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)').bind(chave, JSON.stringify(valor)).run();
    if (p.quando < limite) {
      await marcar({ perdido_em: agora.toISOString() });
      await avisoAdm(env, 'sistema', 'E-mail programado não saiu: ' + p.assunto, 'Estava marcado para ' + p.quando.replace('T', ' às ') + ' e o ATLAS não enviou no dia. Ele não foi mandado atrasado.', 'admin.html');
      continue;
    }
    if (!microsoftConfigurado(env)) throw new Error('envio pela Microsoft não configurado');
    const anexos = [];
    for (const a of (p.anexos || [])) {
      const f = await env.IMAGENS.get(a.chave);
      if (!f) throw new Error('anexo não encontrado: ' + a.chave);
      anexos.push({ nome: a.nome, tipo: a.tipo, cid: a.cid || null, bytes: new Uint8Array(await new Response(f.body).arrayBuffer()) });
    }
    await enviarPelaMicrosoft(env, p.para, p.assunto, p.texto || '', anexos, p.html || null);
    await marcar({ enviado_em: agora.toISOString(), destinatarios: (p.para || []).length });
  }
}
// Fechamento do mês da catalogação (18/12/2026): na madrugada de sexta, a foto do mês que acabou fica guardada.
// Só a partir de janeiro de 2027 (início da cota mensal).
const PRIMEIRO_MES_COTA = '2027-01';   // o mesmo PRIMEIRO_MES de catalogacao-mensal.js
async function fecharMesQueAcabou(env) {
  const anterior = cicloAnterior(cicloDe(hojeSP(env)));
  if (anterior.mes < PRIMEIRO_MES_COTA) return;
  await fecharMes(env, anterior);
}
// Relatório mensal (18/12/2026): na segunda seguinte ao fechamento, às 8h, aos destinatários guardados no R2
// (programados/destinatarios-relatorio.json = { "para": [...] }). Se falhar, tenta até 3 dias depois; nunca manda duas vezes.
async function enviarRelatorioMensal(env) {
  const hoje = hojeSP(env), anterior = cicloAnterior(cicloDe(hoje));
  if (anterior.mes < PRIMEIRO_MES_COTA || hoje < anterior.envio) return;
  const limite = new Date(new Date(anterior.envio + 'T00:00:00Z').getTime() + 3 * 864e5).toISOString().slice(0, 10);
  if (hoje > limite) return;
  const chave = 'relatorio_catalogacao_' + anterior.mes;
  if (await env.DB.prepare('SELECT valor FROM meta WHERE chave = ?').bind(chave).first()) return;
  const arq = env.IMAGENS && await env.IMAGENS.get('programados/destinatarios-relatorio.json');
  const para = arq ? (JSON.parse(await new Response(arq.body).text()).para || []).filter(Boolean) : [];
  if (!para.length) throw new Error('lista de destinatários do relatório não encontrada');
  if (!microsoftConfigurado(env)) throw new Error('envio pela Microsoft não configurado');
  const foto = await fecharMes(env, anterior);
  const ano = Number(anterior.mes.slice(0, 4));
  const meses = await mesesDoAno(env, ano, anterior);
  const mes = { ...anterior, ...foto, aberto: false };
  const xlsx = await gerarXlsx(mes, meses, ano);
  await enviarPelaMicrosoft(env, para, 'ATLAS · Relatório de catalogação de ' + mes.rotulo.toLowerCase(), '', [{ nome: nomeXlsx(mes), tipo: TIPO_XLSX, bytes: xlsx }], htmlDoEmail(mes));
  await env.DB.prepare('INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)').bind(chave, JSON.stringify({ enviado_em: new Date().toISOString(), destinatarios: para.length })).run();
}

// E-mail com anexos (caderno da prova ao Diagramador). Pela Microsoft vai com o arquivo; pelo enviador reserva
// (Apps Script) vai só o texto, que já traz o link do arquivo. Devolve true se algum caminho aceitou.
async function enviarEmailComAnexos(env, para, assunto, texto, anexos) {
  const lista = (Array.isArray(para) ? para : [para]).filter(Boolean);
  if (!lista.length) return false;
  if (microsoftConfigurado(env)) {
    try { await enviarPelaMicrosoft(env, lista, assunto, texto, anexos); return true; }
    catch (error) { console.warn('ATLAS e-mail com anexo pela Microsoft falhou; tentando o enviador reserva:', error && error.message); }
  }
  if (!env.ATLAS_MAILER_URL || !env.ATLAS_MAILER_SECRET) return false;
  let algum = false;
  for (const email of lista) {
    try {
      const response = await fetch(env.ATLAS_MAILER_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segredo: env.ATLAS_MAILER_SECRET, tipo: 'aviso', email, assunto, texto }) });
      const resultado = await response.json().catch(() => null);
      if (response.ok && resultado?.ok === true) algum = true;
    } catch { /* tenta o próximo */ }
  }
  return algum;
}
// Envio único usado por códigos e avisos. Devolve true se algum caminho aceitou.
// 13/12/2026: códigos de login saem pelo envio de e-mail da Cloudflare (sem o limite de ~30/min da caixa Microsoft).
// Professores: codigo@provasideal.com.br; alunos: codigo@idealolimpico.com.br. Se falhar, segue pela Microsoft.
const REMETENTE_CODIGO_ATLAS = { email: 'codigo@provasideal.com.br', name: 'ATLAS – Avaliações Ideal' };
const REMETENTE_CODIGO_PORTAL = { email: 'codigo@idealolimpico.com.br', name: 'Portal IDEAL OLÍMPICO' };
async function enviarPelaCloudflare(env, remetente, para, assunto, texto) {
  if (!env.EMAIL || typeof env.EMAIL.send !== 'function') return false;
  try { await env.EMAIL.send({ to: para, from: remetente, subject: assunto, text: texto }); return true; }
  catch (error) { console.warn('ATLAS e-mail pela Cloudflare falhou; tentando a Microsoft:', error && error.message); return false; }
}
async function enviarEmail(env, para, assunto, texto, reservaAppsScript, html = null, remetenteCloudflare = null) {
  if (remetenteCloudflare && await enviarPelaCloudflare(env, remetenteCloudflare, para, assunto, texto)) return true;
  if (microsoftConfigurado(env)) {
    try { await enviarPelaMicrosoft(env, para, assunto, texto, [], html); return true; }
    catch (error) { console.warn('ATLAS e-mail pela Microsoft falhou; tentando o enviador reserva:', error && error.message); }
  }
  return reservaAppsScript ? await reservaAppsScript() : false;
}

async function enviarCodigoAcesso(env, email, codigo) {
  const assunto = 'Seu código de acesso ao ATLAS';
  const texto = 'Seu código para entrar no ATLAS é: ' + codigo +
    '\n\nEle expira em 10 minutos. Se você não solicitou este código, ignore esta mensagem.\n\n' + LINK_ATLAS;
  const ok = await enviarEmail(env, email, assunto, texto, async () => {
    if (!env.ATLAS_MAILER_URL) return false;
    try {
      const response = await fetch(env.ATLAS_MAILER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segredo: env.ATLAS_MAILER_SECRET, email, codigo })
      });
      const result = await response.json().catch(() => null);
      return response.ok && result?.ok === true;
    } catch { return false; }
  }, null, REMETENTE_CODIGO_ATLAS);
  if (!ok) throw new HttpError(502, 'Não foi possível enviar o código. Tente novamente mais tarde.');
}
async function solicitarCodigoAcesso(request, env) {
  if (portalDaOrigem(request) !== 'atlas') throw new HttpError(403, 'Login exclusivo do ATLAS.');
  if (!env.ATLAS_MAILER_SECRET || (!env.ATLAS_MAILER_URL && !microsoftConfigurado(env))) {
    throw new HttpError(503, 'O envio de códigos ainda não está configurado.');
  }
  const body = await readJson(request);
  const email = String(body.email || '').trim().toLowerCase();
  if (email.length > 120 || !EMAIL_LOGIN_ATLAS.test(email)) {
    if (emFerias(env)) bloquearFerias(env);
    throw new HttpError(400, 'Informe um e-mail institucional válido.');
  }
  await bloquearFeriasLogin(env, email);

  const emailKey = await hmacHex(env.ATLAS_MAILER_SECRET, 'email:' + email);
  const ip = request.headers.get('CF-Connecting-IP') || 'indisponivel';
  const ipKey = await hmacHex(env.ATLAS_MAILER_SECRET, 'ip:' + ip);
  const limiteEmail = await consultarLimiteLogin(env, emailKey, 3600, 10);
  const limiteIp = await consultarLimiteLogin(env, ipKey, 3600, 120);
  if (!limiteEmail.permitido || !limiteIp.permitido) {
    const minutos = Math.max(limiteEmail.permitido ? 0 : limiteEmail.aguardeMinutos,
      limiteIp.permitido ? 0 : limiteIp.aguardeMinutos);
    throw new HttpError(429, 'Muitas solicitações de código. Aguarde ' + minutos +
      (minutos === 1 ? ' minuto' : ' minutos') + ' e tente novamente.');
  }

  // O intervalo vale também para endereços não cadastrados, evitando revelar cadastros.
  const cooldownKey = await hmacHex(env.ATLAS_MAILER_SECRET, 'cooldown:' + email);
  const intervalo = await consultarLimiteLogin(env, cooldownKey, 60, 1);
  if (!intervalo.permitido) {
    throw new HttpError(429, 'Aguarde ' + intervalo.aguardeMinutos +
      (intervalo.aguardeMinutos === 1 ? ' minuto' : ' minutos') + ' antes de pedir outro código.');
  }

  const user = await env.DB.prepare(
    "SELECT id, nome, email, disciplina, papel, digitador, diagramador, (SELECT 1 FROM redacao_equipe e WHERE e.usuario_id = usuarios.id AND e.ativo = 1) AS redacao FROM usuarios " +
    "WHERE email = ? COLLATE NOCASE AND ativo = 1 AND papel IN ('professor','supervisor') AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))"
  ).bind(email).first();
  if (!user) return { ok: true };
  // Diagramador não entra no ATLAS: recebe os cadernos por e-mail (decisão do Marinho em 23/11/2026).
  if (user.diagramador === 1 && !user.disciplina && user.digitador !== 1 && !user.redacao) {
    throw new HttpError(403, 'O Diagramador não entra no ATLAS: ele recebe os cadernos das provas por e-mail.');
  }

  const codigo = gerarCodigoAcesso();
  const codigoHash = await hmacHex(env.ATLAS_MAILER_SECRET, 'codigo:' + user.id + ':' + codigo);
  const expira = Math.floor(Date.now() / 1000) + 600;
  await env.DB.prepare(
    'INSERT INTO login_codigos (usuario_id, codigo_hash, expira_em, tentativas) VALUES (?, ?, ?, 0) ' +
    'ON CONFLICT(usuario_id) DO UPDATE SET codigo_hash = excluded.codigo_hash, ' +
    'expira_em = excluded.expira_em, tentativas = 0'
  ).bind(user.id, codigoHash, expira).run();

  try {
    await enviarCodigoAcesso(env, email, codigo);
  } catch (error) {
    await env.DB.prepare('DELETE FROM login_codigos WHERE usuario_id = ?').bind(user.id).run();
    throw error;
  }
  return { ok: true };
}
async function verificarCodigoAcesso(request, env) {
  if (portalDaOrigem(request) !== 'atlas') throw new HttpError(403, 'Login exclusivo do ATLAS.');
  if (!env.ATLAS_MAILER_SECRET) throw new HttpError(503, 'O login ainda não está configurado.');
  const body = await readJson(request);
  const email = String(body.email || '').trim().toLowerCase();
  const codigo = body.codigo;
  if (email.length > 120 || !EMAIL_LOGIN_ATLAS.test(email) ||
      typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) {
    if (emFerias(env)) bloquearFerias(env);
    throw new HttpError(400, 'E-mail ou código inválido.');
  }
  await bloquearFeriasLogin(env, email);

  const ip = request.headers.get('CF-Connecting-IP') || 'indisponivel';
  const ipKey = await hmacHex(env.ATLAS_MAILER_SECRET || '', 'verify-ip:' + ip);
  const emailKey = await hmacHex(env.ATLAS_MAILER_SECRET || '', 'verify-email:' + email);
  const permitIp = await contarTentativaLogin(env, ipKey, 3600, 150);
  const permitEmail = await contarTentativaLogin(env, emailKey, 3600, 10);
  if (!permitIp || !permitEmail) throw new HttpError(429, 'Muitas tentativas. Aguarde e tente novamente.');

  const user = await env.DB.prepare(
    "SELECT id, nome, email, disciplina, CASE WHEN digitador = 1 THEN 'digitador' ELSE papel END AS papel, classificador FROM usuarios " +
    "WHERE email = ? COLLATE NOCASE AND ativo = 1 AND papel IN ('professor','supervisor') AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))"
  ).bind(email).first();
  if (!user) throw new HttpError(401, 'Código inválido ou expirado.');
  // O perfil NÃO é escolhido pelo navegador: a área de destino vem do papel no banco
  // (e só é revelada depois de o código ser conferido).

  const agora = Math.floor(Date.now() / 1000);
  const registro = await env.DB.prepare(
    'UPDATE login_codigos SET tentativas = tentativas + 1 ' +
    'WHERE usuario_id = ? AND expira_em > ? AND tentativas < 5 ' +
    'RETURNING codigo_hash, tentativas'
  ).bind(user.id, agora).first();
  if (!registro) throw new HttpError(401, 'Código inválido ou expirado.');

  const codigoHash = await hmacHex(env.ATLAS_MAILER_SECRET || '', 'codigo:' + user.id + ':' + codigo);
  if (!secureEqual(registro.codigo_hash, codigoHash)) {
    if (registro.tentativas >= 5) {
      await env.DB.prepare('DELETE FROM login_codigos WHERE usuario_id = ?').bind(user.id).run();
    }
    throw new HttpError(401, 'Código inválido ou expirado.');
  }

  const consumido = await env.DB.prepare(
    'DELETE FROM login_codigos WHERE usuario_id = ? AND codigo_hash = ? AND expira_em > ? ' +
    'RETURNING usuario_id'
  ).bind(user.id, codigoHash, agora).first();
  if (!consumido) throw new HttpError(401, 'Código inválido ou expirado.');

  const lembrar = body.lembrar === true;
  const sessao = await criarSessao(env, request, 'usuario', user.email.toLowerCase(), user.id, lembrar ? 24 * 7 : 8);
  await registrar(env, 'login_codigo_confirmado', { papel: user.papel }, user.id);
  return {
    ok: true,
    ...sessao,
    usuario: { id: user.id, nome: user.nome, email: user.email, disciplina: user.disciplina, papel: user.papel }
  };
}

// ---------- portal do aluno: envio do código de login (servidor a servidor) ----------
// Só o Apps Script do portal chama esta rota, com o segredo PORTAL_ATLAS_SECRET (painel da Cloudflare).
// O Apps Script gera e confere o código; o ATLAS só entrega o e-mail e não guarda o código nem o RA.
// O destino é sempre RA@aluno.grupoideal.com.br: quem chama não escolhe o endereço.
// Exceção para testes: a variável PORTAL_TESTE_ALUNO ("RA=e-mail@grupoideal.com.br", só no painel)
// desvia um único RA fictício para uma caixa da equipe. Valor inválido é ignorado.
// Sai só pela Microsoft (sem a reserva do Apps Script, cujo texto e cota são do ATLAS).
const PORTAL_SEGREDO_MINIMO = 32;
const PORTAL_DOMINIO_ALUNO = '@aluno.grupoideal.com.br';
const LINK_PORTAL = 'https://idealolimpico.com.br/inscricoes/';
function destinoCodigoPortal(env, ra) {
  const teste = typeof env.PORTAL_TESTE_ALUNO === 'string' ? env.PORTAL_TESTE_ALUNO.trim() : '';
  const m = /^(\d{1,15})=([a-z0-9._-]{1,64}@grupoideal\.com\.br)$/i.exec(teste);
  if (m && m[1] === ra) return m[2].toLowerCase();
  return ra + PORTAL_DOMINIO_ALUNO;
}
function portalConfigurado(env) {
  return typeof env.PORTAL_ATLAS_SECRET === 'string' && env.PORTAL_ATLAS_SECRET.length >= PORTAL_SEGREDO_MINIMO;
}
async function conferirSegredoPortal(request, env) {
  const segredo = env.PORTAL_ATLAS_SECRET;
  const auth = request.headers.get('Authorization') || '';
  const recebido = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  // Compara os HMACs (mesmo tamanho), para não revelar nada pelo tempo de resposta.
  if (!secureEqual(await hmacHex(segredo, 'portal-auth:' + recebido), await hmacHex(segredo, 'portal-auth:' + segredo))) {
    throw new HttpError(401, 'Não autorizado.');
  }
}
// "Meu desempenho": o Apps Script já conferiu a sessão do aluno e manda só o RA dele.
async function desempenhoPortal(request, env, path) {
  if (!portalConfigurado(env)) throw new HttpError(503, 'Indisponível.');
  await conferirSegredoPortal(request, env);
  return await rotaDesempenhoPortal(env, path, await readJson(request, 1024), hojeSP);
}
// "Certificados": o Apps Script já conferiu a sessão do aluno e manda só o RA dele; os PDFs ficam no SharePoint.
async function certificadosPortal(request, env) {
  if (!portalConfigurado(env)) throw new HttpError(503, 'Indisponível.');
  await conferirSegredoPortal(request, env);
  return await rotaCertificadosPortal(env, await readJson(request, 1024));
}
async function enviarCodigoPortalAluno(request, env) {
  if (!portalConfigurado(env) || (!microsoftConfigurado(env) && !(env.EMAIL && env.EMAIL_ALUNOS_CLOUDFLARE === 'true'))) throw new HttpError(503, 'Envio indisponível.');
  const segredo = env.PORTAL_ATLAS_SECRET;
  await conferirSegredoPortal(request, env);
  const body = await readJson(request, 1024);
  const ra = typeof body.ra === 'string' ? body.ra : '';
  const codigo = typeof body.codigo === 'string' ? body.codigo : '';
  if (!/^\d{1,15}$/.test(ra) || !/^\d{6}$/.test(codigo)) throw new HttpError(400, 'Dados inválidos.');

  // Limites próprios do ATLAS (o Apps Script tem os dele). Chaves embaralhadas: o RA não fica no banco.
  // A caixa olimpiadas@ envia no máximo 30 e-mails por minuto (limite do Exchange Online).
  const intervalo = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-intervalo:' + ra), 60, 1);
  if (!intervalo.permitido) throw new HttpError(429, 'Aguarde 1 minuto antes de pedir outro código.');
  const porRa = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-ra:' + ra), 3600, 10);
  const porMinuto = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-total-minuto'), 60, 25);
  const porHora = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-total-hora'), 3600, 1200);
  if (!porRa.permitido) throw new HttpError(429, 'Muitos códigos pedidos para esta matrícula. Aguarde ' + porRa.aguardeMinutos + ' minutos.');
  if (!porMinuto.permitido || !porHora.permitido) throw new HttpError(429, 'Muitos alunos entrando agora. Tente de novo em 1 minuto.');

  if (!await enviarCodigoAlunoEmail(env, ra, codigo)) throw new HttpError(502, 'Não foi possível enviar o código.');
  return { ok: true };
}
async function enviarCodigoAlunoEmail(env, ra, codigo) {
  const assunto = 'Seu código de acesso ao Portal IDEAL OLÍMPICO';
  const texto = 'Seu código para entrar no Portal IDEAL OLÍMPICO é: ' + codigo +
    '\n\nEle expira em 10 minutos. Não envie este código a ninguém.' +
    '\nSe você não pediu este código, ignore esta mensagem.\n\n' + LINK_PORTAL;
  return enviarEmail(env, destinoCodigoPortal(env, ra), assunto, texto, null, null, env.EMAIL_ALUNOS_CLOUDFLARE === 'true' ? REMETENTE_CODIGO_PORTAL : null);
}
// Avisos do portal ao aluno (pedido registrado, pagamento aprovado, comprovante rejeitado), no e-mail
// pessoal informado no cadastro. O texto vem pronto do Apps Script; aqui só se confere, limita e envia
// como olimpiadas@ (18/11/2026: antes saíam pelo MailApp da conta Gmail, limitado a 100 por dia).
const PORTAL_AVISO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function enviarAvisoPortalAluno(request, env) {
  if (!portalConfigurado(env) || !microsoftConfigurado(env)) throw new HttpError(503, 'Envio indisponível.');
  const segredo = env.PORTAL_ATLAS_SECRET;
  await conferirSegredoPortal(request, env);
  const body = await readJson(request, 8 * 1024);
  const ra = typeof body.ra === 'string' ? body.ra : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const assunto = typeof body.assunto === 'string' ? body.assunto.replace(/\s+/g, ' ').trim() : '';
  const texto = typeof body.texto === 'string' ? body.texto.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, '').trim() : '';
  if (!/^\d{1,15}$/.test(ra) || email.length > 254 || !PORTAL_AVISO_EMAIL.test(email) ||
      !assunto || assunto.length > 150 || !texto || texto.length > 4000) {
    throw new HttpError(400, 'Dados inválidos.');
  }
  // Limites próprios (chaves embaralhadas). O teto por minuto e por hora é o mesmo dos códigos de login,
  // porque a caixa olimpiadas@ envia no máximo 30 e-mails por minuto (Exchange Online).
  const porRa = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-aviso-ra:' + ra), 3600, 20);
  const porMinuto = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-total-minuto'), 60, 25);
  const porHora = await consultarLimiteLogin(env, await hmacHex(segredo, 'portal-total-hora'), 3600, 1200);
  if (!porRa.permitido) throw new HttpError(429, 'Muitos avisos para esta matrícula. Aguarde ' + porRa.aguardeMinutos + ' minutos.');
  if (!porMinuto.permitido || !porHora.permitido) throw new HttpError(429, 'Muitos envios agora. Tente de novo em 1 minuto.');
  const ok = await enviarEmail(env, email, 'IDEAL OLÍMPICO — ' + assunto, texto, null);
  if (!ok) throw new HttpError(502, 'Não foi possível enviar o aviso.');
  return { ok: true };
}

// ---------- questões (itens) ----------
// Código oficial: letra da disciplina + 7 dígitos aleatórios (sem zero à esquerda, nunca todos iguais).
const LETRA_DISCIPLINA = Object.freeze({
  'Artes': 'A', 'Biologia': 'B', 'Educação Física': 'E', 'Filosofia': 'F', 'Física': 'Y', 'Geografia': 'G', 'História': 'H',
  'Inglês': 'I', 'Literatura': 'L', 'Matemática': 'M', 'Português': 'P', 'Química': 'Q', 'Sociologia': 'S'
});
const MAX_ITEM_BYTES = 1500 * 1024;          // limite por questão (o D1 aceita até 2 MB por linha)
// Referência: "Acesso em: ..." fica na mesma linha (decisão de 04/12/2026).
function formatarReferencia(v) {
  return String(v || '').replace(/\r\n?/g, '\n').replace(/[ \t\u00a0]*\n?[ \t\u00a0]*(Acesso em\s*:)/gi, ' $1')
    .replace(/[ \t\u00a0]+$/gm, '').replace(/^\n+/, '').trim();
}
const CAMPOS_TEXTO = Object.freeze(['etapa', 'ano', 'origem', 'fonte', 'dificuldade', 'assunto', 'subtema',
  'nivel4', 'nivel5', 'bloom', 'competencia', 'habilidade', 'referencia', 'gabarito']);
const CAMPOS_RICOS = Object.freeze(['texto-base', 'comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e', 'resolucao']);
/* Limpeza do texto colado pelo professor (19/11/2026): espaços, tabs e espaços duros no início de cada parágrafo ou linha
   saem; espaços repetidos viram um; sobras no fim da linha saem. Quebras de parágrafo e de linha ficam. Fórmulas (.atlas-equation)
   e imagens não são tocadas. Dentro de um bloco de versos (div.versos) vale a mesma regra: o alinhamento vem do bloco, não de espaços. */
const BLOCO_RE = '(?:div|p|li|td|th|h[1-6]|blockquote)';
function limparEspacos(html) {
  if (!html) return html;
  const guardados = [];
  let s = '', i = 0;
  const abre = /<span\b[^>]*class="[^"]*atlas-equation[^"]*"[^>]*>|<img\b[^>]*>/gi;
  let m;
  while ((m = abre.exec(html))) {
    s += html.slice(i, m.index);
    let fim = m.index + m[0].length;
    if (m[0].startsWith('<span')) {   /* fecha o span da fórmula, com os spans aninhados do KaTeX */
      const tag = /<span\b[^>]*>|<\/span>/gi; tag.lastIndex = fim; let nivel = 1, t;
      while (nivel > 0 && (t = tag.exec(html))) { nivel += t[0][1] === '/' ? -1 : 1; fim = t.index + t[0].length; }
    }
    guardados.push(html.slice(m.index, fim)); s += '\u0001' + (guardados.length - 1) + '\u0001'; i = fim; abre.lastIndex = fim;
  }
  s += html.slice(i);
  s = s.replace(new RegExp('(^|<' + BLOCO_RE + '\\b[^>]*>|<br\\s*/?>)(?:\\s|&nbsp;|\u00a0)+', 'gi'), '$1');
  s = s.replace(new RegExp('(?:\\s|&nbsp;|\u00a0)+(?=</' + BLOCO_RE + '>|<br\\s*/?>|$)', 'gi'), '');
  s = s.replace(/(?:[ \t\u00a0]|&nbsp;){2,}/g, ' ');
  return s.replace(/\u0001(\d+)\u0001/g, (_, n) => guardados[Number(n)]);
}
function validarRico(nome, v) {
  if (typeof v !== 'string') throw new HttpError(400, 'Campo inválido: ' + nome + '.');
  if (htmlRecusado(v)) throw new HttpError(400, 'O campo "' + nome + '" contém conteúdo não permitido.');
  for (const img of v.match(/<img\b[^>]*>/gi) || []) {
    const src = (img.match(/\ssrc\s*=\s*"([^"]*)"/i) || [])[1] || '';
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(src) && !/^atlas:img\/[0-9a-f]{32}$/.test(src)) {
      throw new HttpError(400, 'O campo "' + nome + '" tem uma imagem de origem não permitida. Cole a imagem de novo.');
    }
  }
  return limparEspacos(v);
}
// Textos de apoio além do primeiro (Texto II, III, IV): cada um com texto (rico) e referência.
const MAX_TEXTOS_EXTRAS = 3;
function limparTextosExtras(lista) {
  if (lista === undefined || lista === null) return [];
  if (!Array.isArray(lista)) throw new HttpError(400, 'Textos de apoio inválidos.');
  const out = [];
  for (const t of lista) {
    if (!t || typeof t !== 'object') throw new HttpError(400, 'Textos de apoio inválidos.');
    const texto = validarRico('texto ' + (out.length + 2), t.texto === undefined || t.texto === null ? '' : t.texto);
    const ref = t.referencia === undefined || t.referencia === null ? '' : t.referencia;
    if (typeof ref !== 'string' || ref.length > 1000) throw new HttpError(400, 'Referência de texto inválida.');
    const vazio = !texto.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() && !/<img\b/i.test(texto);
    if (vazio && !ref.trim()) continue;
    if (vazio) throw new HttpError(400, 'O texto ' + ['II', 'III', 'IV'][out.length] + ' tem referência mas está vazio.');
    out.push({ texto, referencia: formatarReferencia(ref) });
  }
  if (out.length > MAX_TEXTOS_EXTRAS) throw new HttpError(400, 'Use no máximo 4 textos de apoio por questão.');
  return out;
}
const HTML_PROIBIDO = /<\s*\/?\s*(script|iframe|object|embed|style|link|meta|form|base)\b|\son[a-z]+\s*=|javascript\s*:|vbscript\s*:/i;
// Segurança (17/12/2026): além da lista proibida, o texto só passa se usar apenas o que o editor do ATLAS produz (html-permitido.js).
const htmlRecusado = v => HTML_PROIBIDO.test(v) || !!motivoHtmlRecusado(v);

// Código da questão: letra + 7 dígitos. Questões do ADM e do digitador nascem com "X" (provisório) e,
// na aprovação, o X vira a letra da disciplina mantendo os números. Por isso os números não se repetem
// entre letras diferentes (X4821937 e Q4821937 nunca são questões distintas).
const LETRA_PROVISORIA = 'X';
const SEM_DISCIPLINA = 'Sem disciplina';   // digitador escolheu "Não sei" ou o supervisor devolveu ao ADM
function gerarCodigoItem(disciplina) {
  const letra = disciplina === LETRA_PROVISORIA ? LETRA_PROVISORIA : LETRA_DISCIPLINA[disciplina];
  if (!letra) throw new HttpError(400, 'Disciplina sem letra definida.');
  const buf = new Uint32Array(8);
  for (;;) {
    crypto.getRandomValues(buf);
    let digitos = String(1 + (buf[0] % 9));
    for (let i = 1; i < 7; i++) digitos += String(buf[i] % 10);
    if (!/^(\d)\1{6}$/.test(digitos)) return letra + digitos;
  }
}
async function sortearCodigoLivre(env, disciplinaOuX, evitar = []) {
  for (let t = 0; t < 30; t++) {
    const codigo = gerarCodigoItem(disciplinaOuX), dig = codigo.slice(1);
    if (evitar.some(c => c.slice(1) === dig)) continue;
    if (!(await env.DB.prepare('SELECT 1 AS x FROM itens WHERE substr(codigo, 2) = ? LIMIT 1').bind(dig).first())) return codigo;
  }
  throw new HttpError(503, 'Não foi possível gerar o código da questão. Tente novamente.');
}

/* Alternativas idênticas (27/11/2026): compara o conteúdo (texto, equações e imagens), ignorando só espaços e entidades HTML.
   Devolve "B, C e D" quando há 2 ou mais iguais, ou null. */
function alternativasIguais(d) {
  const chave = v => String(v ?? '')
    .replace(/<[^>]*\bdata-latex="([^"]*)"[^>]*>/gi, ' [eq:$1] ')
    .replace(/<img\b[^>]*\bsrc="([^"]*)"[^>]*>/gi, ' [img:$1] ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  const grupos = new Map();
  for (const l of 'abcde') {
    const k = chave(d['alt-' + l]);
    if (!k) continue;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l.toUpperCase());
  }
  const iguais = [...grupos.values()].find(g => g.length > 1);
  if (!iguais) return null;
  return iguais.length === 2 ? iguais.join(' e ') : iguais.slice(0, -1).join(', ') + ' e ' + iguais[iguais.length - 1];
}

function validarDados(input, opcoes = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Dados da questão inválidos.');
  const d = { rich: true };
  for (const campo of CAMPOS_TEXTO) {
    const v = input[campo] === undefined || input[campo] === null ? '' : input[campo];
    if (typeof v !== 'string') throw new HttpError(400, 'Campo inválido: ' + campo + '.');
    const limite = campo === 'referencia' ? 1000 : 300;
    if (v.length > limite) throw new HttpError(400, 'Campo grande demais: ' + campo + '.');
    d[campo] = campo === 'referencia' ? formatarReferencia(v) : v.trim();
  }
  for (const campo of CAMPOS_RICOS) {
    const v = input[campo] === undefined || input[campo] === null ? '' : input[campo];
    if (typeof v !== 'string') throw new HttpError(400, 'Campo inválido: ' + campo + '.');
    if (htmlRecusado(v)) throw new HttpError(400, 'O campo "' + campo + '" contém conteúdo não permitido.');
    for (const img of v.match(/<img\b[^>]*>/gi) || []) {
      const src = (img.match(/\ssrc\s*=\s*"([^"]*)"/i) || [])[1] || '';
      if (!/^data:image\/(png|jpeg|webp);base64,/i.test(src) && !/^atlas:img\/[0-9a-f]{32}$/.test(src)) {
        throw new HttpError(400, 'O campo "' + campo + '" tem uma imagem de origem não permitida. Cole a imagem de novo.');
      }
    }
    d[campo] = limparEspacos(v);
  }
  d.textos_extras = limparTextosExtras(input.textos_extras);
  // Fonte (referência) da imagem de cada alternativa — opcional; sai em letra pequena.
  for (const l of 'abcde') {
    const v = input['ref-' + l] === undefined || input['ref-' + l] === null ? '' : input['ref-' + l];
    if (typeof v !== 'string' || v.length > 1000) throw new HttpError(400, 'Fonte da alternativa ' + l.toUpperCase() + ' inválida.');
    d['ref-' + l] = formatarReferencia(v);
  }
  // Formato na prova: 2 colunas (padrão) ou largura total.
  d.layout = input.layout === 'pagina' ? 'pagina' : 'coluna';
  // Tags (palavras-chave): até 12, cada uma com até 40 caracteres, minúsculas, sem repetir.
  const tagsBrutas = input.tags === undefined || input.tags === null ? [] : input.tags;
  if (!Array.isArray(tagsBrutas) && typeof tagsBrutas !== 'string') throw new HttpError(400, 'Tags inválidas.');
  const tags = [];
  for (const t of (Array.isArray(tagsBrutas) ? tagsBrutas : tagsBrutas.split(/[,;\n]/))) {
    if (typeof t !== 'string') throw new HttpError(400, 'Tags inválidas.');
    const n = t.replace(/^#+/, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!n) continue;
    if (n.length > 40) throw new HttpError(400, 'Cada tag pode ter até 40 caracteres.');
    if (/[<>]/.test(n)) throw new HttpError(400, 'Tag com caractere não permitido.');
    if (!tags.includes(n)) tags.push(n);
  }
  if (tags.length > 12) throw new HttpError(400, 'Use no máximo 12 tags por questão.');
  d.tags = tags;
  const vazio = v => !String(v).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() && !/<img\b/i.test(v);
  if (!['em', 'ef2'].includes(d.etapa)) throw new HttpError(400, 'Escolha a etapa.');
  // 'acervo' = prova antiga da escola, enviada pelo ADM ou pelo digitador. O professor só escolhe 'autoral' ou 'outros'
  // (19/11/2026); 'enem' continua aceito só para as questões de demonstração que ainda estão no banco.
  if (!['autoral', 'enem', 'outros', 'acervo'].includes(d.origem)) throw new HttpError(400, 'Escolha a origem da questão.');
  // Questões enviadas pelo ADM ou pelo digitador chegam sem classificação: o Supervisor classifica.
  const semClassificacao = opcoes.importacao === true;
  // 16/12/2026 (Marinho): ninguém escolhe mais a dificuldade. Ela só existe depois de medida (alunos ou INEP); até lá fica vazia.
  if (d.dificuldade && !['Fácil', 'Média', 'Difícil'].includes(d.dificuldade)) throw new HttpError(400, 'Dificuldade inválida.');
  if (!(semClassificacao && !d.bloom) && !['Lembrar', 'Compreender', 'Aplicar', 'Analisar', 'Avaliar'].includes(d.bloom)) throw new HttpError(400, 'Escolha o nível cognitivo.');
  if (!semClassificacao && !d.assunto) throw new HttpError(400, 'Escolha o assunto principal.');
  // Competência e habilidade da Matriz do ENEM (12/12/2026): opcionais; quando vêm, no formato C1..C9 e H1..H30.
  if (d.competencia && !/^C[1-9]$/.test(d.competencia)) throw new HttpError(400, 'Competência inválida.');
  if (d.habilidade && !/^H([1-9]|[12][0-9]|30)$/.test(d.habilidade)) throw new HttpError(400, 'Habilidade inválida.');
  // 11/12/2026 (Marinho): o ADM, o digitador e o lote mandam questão SEM gabarito; quem marca é o professor na
  // conferência ou o supervisor. Professor e supervisor não aprovam sem gabarito (conferir, aprovar e o ADM aprovar exigem).
  const semGabarito = opcoes.semGabarito === true || semClassificacao;
  if (semGabarito && !d.gabarito) d.gabarito = '';
  else if (!['A', 'B', 'C', 'D', 'E'].includes(d.gabarito)) throw new HttpError(400, 'Escolha o gabarito (A a E).');
  if (vazio(d.comando)) throw new HttpError(400, 'Preencha o comando da questão.');
  for (const l of 'abcde') if (vazio(d['alt-' + l])) throw new HttpError(400, 'Preencha a alternativa ' + l.toUpperCase() + '.');
  const iguais = alternativasIguais(d);
  if (iguais) throw new HttpError(400, 'As alternativas ' + iguais + ' estão idênticas. Cada alternativa precisa ser diferente das outras.');
  d.fonte = '';   /* campo retirado (19/11/2026): a prova de origem vai na tag */
  const json = JSON.stringify(d);
  if (new TextEncoder().encode(json).length > MAX_ITEM_BYTES) {
    throw new HttpError(413, 'A questão ficou grande demais (imagens pesadas). Use imagens menores ou recortes.');
  }
  return json;
}

// ---------- imagens no R2 (bucket privado "atlas-imagens", binding IMAGENS) ----------
// No banco a imagem fica como  src="atlas:img/<id>"  (id = 32 hexadecimais aleatórios).
// Nas respostas da API o servidor troca por um link assinado e temporário:
//   https://atlas-api.../img/<id>?e=<expira>&s=<assinatura>
// Ao salvar, o link assinado volta a ser "atlas:img/<id>" (a assinatura prova que o id veio do servidor).
const IMG_VALIDADE_SEG = 24 * 3600;
const MAX_IMAGEM_BYTES = 3 * 1024 * 1024;
const TIPOS_IMAGEM = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const API_PUBLICA = 'https://atlas-api.marinhomalcher.workers.dev';
const RE_IMG_CANONICA = /atlas:img\/([0-9a-f]{32})/g;
const RE_LINK_IMG_INTEIRO = /^https:\/\/[a-z0-9.-]+(?::\d+)?\/img\/([0-9a-f]{32})\?e=(\d{1,12})(?:&amp;|&)s=([0-9a-f]{64})$/;
const RENOVAR_IMG_ATE_SEG = 8 * 24 * 3600;   // link vencido há mais que isso não é renovado
const RE_IMG_ASSINADA = /https:\/\/[a-z0-9.-]+(?::\d+)?\/img\/([0-9a-f]{32})\?e=(\d{1,12})(?:&amp;|&)s=([0-9a-f]{64})/g;

// Segredo dos links assinados (imagens e Word das provas). Segurança (17/12/2026): passa a ser um segredo só para isso
// (ATLAS_LINK_SECRET). Antes era o mesmo segredo que viaja até o enviador de e-mails: quem o visse fabricava links.
// Enquanto o segredo novo não existir no painel, vale o antigo, para o servidor não parar.
function segredoImagens(env) {
  const s = env.ATLAS_LINK_SECRET || env.ATLAS_MAILER_SECRET;
  if (!s) throw new HttpError(503, 'Imagens indisponíveis: configuração ausente.');
  return s;
}
// Transição: link assinado com o segredo antigo continua aceito até ATLAS_LINK_ANTIGO_ATE (AAAA-MM-DD, em [vars]),
// para não quebrar os links de prova já enviados por e-mail (valem 30 dias) nem os rascunhos guardados no navegador.
function segredoAntigoDosLinks(env) {
  if (!env.ATLAS_LINK_SECRET || !env.ATLAS_MAILER_SECRET || env.ATLAS_LINK_SECRET === env.ATLAS_MAILER_SECRET) return null;
  const ate = String(env.ATLAS_LINK_ANTIGO_ATE || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(ate) && hojeSP(env) <= ate ? env.ATLAS_MAILER_SECRET : null;
}
// Confere a assinatura de um link (texto = 'img:<id>:<exp>' ou 'prova:<id>:<exp>'), em tempo constante.
async function assinaturaDeLinkConfere(env, texto, sig) {
  if (secureEqual(await hmacHex(segredoImagens(env), texto), sig)) return true;
  const antigo = segredoAntigoDosLinks(env);
  return !!antigo && secureEqual(await hmacHex(antigo, texto), sig);
}
async function assinaturaImagem(env, id, exp) {
  return hmacHex(segredoImagens(env), 'img:' + id + ':' + exp);
}
async function linkImagem(env, id) {
  // Expiração arredondada à hora: o mesmo link vale para várias leituras (melhor para o cache do navegador).
  const exp = (Math.floor(Date.now() / 1000 / 3600) + 1) * 3600 + IMG_VALIDADE_SEG;
  return API_PUBLICA + '/img/' + id + '?e=' + exp + '&s=' + await assinaturaImagem(env, id, exp);
}
// Troca, em todo o JSON de resposta, "atlas:img/<id>" por links assinados.
async function assinarImagensNoTexto(env, texto) {
  const ids = [...new Set([...texto.matchAll(RE_IMG_CANONICA)].map(m => m[1]))];
  if (!ids.length) return texto;
  const links = new Map();
  for (const id of ids) links.set(id, await linkImagem(env, id));
  return texto.replace(RE_IMG_CANONICA, (_, id) => links.get(id));
}
// Ao salvar: link assinado válido (mesmo vencido) -> forma canônica. Link adulterado é recusado.
async function normalizarImagens(env, texto) {
  const achados = [...String(texto).matchAll(RE_IMG_ASSINADA)];
  if (!achados.length) return texto;
  const trocas = new Map();
  for (const [link, id, exp, sig] of achados) {
    if (trocas.has(link)) continue;
    if (!(await assinaturaDeLinkConfere(env, 'img:' + id + ':' + exp, sig))) throw new HttpError(400, 'Imagem com endereço inválido. Cole a imagem de novo.');
    trocas.set(link, 'atlas:img/' + id);
  }
  return String(texto).replace(RE_IMG_ASSINADA, link => trocas.get(link));
}
async function validarDadosComImagens(env, input, opcoes = {}) {
  if (input && typeof input === 'object') {
    const copia = { ...input };
    for (const campo of CAMPOS_RICOS) if (typeof copia[campo] === 'string') copia[campo] = await normalizarImagens(env, copia[campo]);
    if (Array.isArray(copia.textos_extras)) copia.textos_extras = await Promise.all(copia.textos_extras.map(async t => (t && typeof t.texto === 'string') ? { ...t, texto: await normalizarImagens(env, t.texto) } : t));
    return validarDados(copia, opcoes);
  }
  return validarDados(input, opcoes);
}
function classificacaoCompleta(d) {
  return !!(d && d.assunto && d.bloom);   // dificuldade e tags deixaram de ser exigidas em 16/12/2026
}
function idImagemNovo() {
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function guardarImagem(env, bytes, tipo, quem) {
  if (!env.IMAGENS) throw new HttpError(503, 'Armazenamento de imagens indisponível.');
  if (!TIPOS_IMAGEM[tipo]) throw new HttpError(415, 'Use imagens PNG, JPG ou WebP.');
  if (!bytes.byteLength) throw new HttpError(400, 'Imagem vazia.');
  if (bytes.byteLength > MAX_IMAGEM_BYTES) throw new HttpError(413, 'Imagem grande demais (máximo de 3 MB).');
  const id = idImagemNovo();
  await env.IMAGENS.put('img/' + id, bytes, { httpMetadata: { contentType: tipo }, customMetadata: { por: String(quem || '') } });
  return id;
}
async function receberImagem(request, env, quem) {
  const tipo = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const tamanho = Number(request.headers.get('Content-Length') || 0);
  if (tamanho > MAX_IMAGEM_BYTES) throw new HttpError(413, 'Imagem grande demais (máximo de 3 MB).');
  const bytes = new Uint8Array(await request.arrayBuffer());
  const id = await guardarImagem(env, bytes, tipo, quem);
  return { ok: true, id, url: await linkImagem(env, id) };
}
// Entrega pública da imagem, só com link assinado e dentro do prazo.
async function entregarImagem(request, env, url) {
  const m = url.pathname.match(/^\/img\/([0-9a-f]{32})$/);
  const exp = url.searchParams.get('e') || '';
  const sig = url.searchParams.get('s') || '';
  if (!m || !/^\d{1,12}$/.test(exp) || !/^[0-9a-f]{64}$/.test(sig)) return new Response('Não encontrada', { status: 404 });
  if (Number(exp) < Date.now() / 1000) return new Response('Link vencido. Recarregue a página.', { status: 403 });
  if (!(await assinaturaDeLinkConfere(env, 'img:' + m[1] + ':' + exp, sig))) return new Response('Não encontrada', { status: 404 });
  if (!env.IMAGENS) return new Response('Indisponível', { status: 503 });
  const obj = await env.IMAGENS.get('img/' + m[1]);
  if (!obj) return new Response('Não encontrada', { status: 404 });
  const headers = {
    'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
    'Cross-Origin-Resource-Policy': 'cross-origin'
  };
  // "Copiar imagem" nas páginas do ATLAS busca a imagem com fetch (CORS): só para as origens do site.
  const origem = request.headers.get('Origin') || '';
  headers['Vary'] = 'Origin';   // sempre: a mesma figura carregada sem CORS (tag img) não pode ser reaproveitada pelo fetch do "Copiar imagem"
  if (ALLOWED_ORIGINS.includes(origem)) headers['Access-Control-Allow-Origin'] = origem;
  return new Response(obj.body, { headers });
}
// ADM: move as imagens antigas (embutidas como data:) de todas as versões para o R2, aos poucos.
async function migrarImagensAntigas(env, sessao, lote = 15) {
  const { results } = await env.DB.prepare(
    "SELECT item_id, versao, dados FROM item_versoes WHERE dados LIKE '%data:image/%' LIMIT ?"
  ).bind(lote).all();
  let imagens = 0;
  for (const row of results) {
    const dados = JSON.parse(row.dados);
    for (const campo of Object.keys(dados)) {
      if (typeof dados[campo] !== 'string' || !dados[campo].includes('data:image/')) continue;
      const partes = [];
      let resto = dados[campo];
      const re = /data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)/;
      let achado;
      while ((achado = resto.match(re))) {
        const bin = atob(achado[2]);
        const bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        const id = await guardarImagem(env, bytes, achado[1], 'migracao');
        imagens++;
        partes.push(resto.slice(0, achado.index), 'atlas:img/' + id);
        resto = resto.slice(achado.index + achado[0].length);
      }
      partes.push(resto);
      dados[campo] = partes.join('');
    }
    await env.DB.prepare('UPDATE item_versoes SET dados = ? WHERE item_id = ? AND versao = ?')
      .bind(JSON.stringify(dados), row.item_id, row.versao).run();
  }
  const faltam = await env.DB.prepare("SELECT COUNT(*) AS n FROM item_versoes WHERE dados LIKE '%data:image/%'").first();
  if (results.length) await registrar(env, 'imagens_migradas', { adm: sessao.email, versoes: results.length, imagens });
  return { ok: true, versoes: results.length, imagens, faltam: faltam.n };
}

async function usuarioDaSessao(request, env) {
  const sessao = await sessaoAtual(request, env, 'usuario');
  if (emFerias(env, true)) bloquearFerias(env);
  const user = await env.DB.prepare(
    "SELECT id, nome, email, disciplina, CASE WHEN digitador = 1 THEN 'digitador' ELSE papel END AS papel, classificador FROM usuarios WHERE id = ? AND ativo = 1 AND papel IN ('professor','supervisor') AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))"
  ).bind(sessao.usuario_id).first();
  if (!user) throw new HttpError(401, 'Acesso desativado. Entre novamente.');
  if (!user.disciplina && user.papel !== 'digitador') throw new HttpError(403, 'Seu acesso é apenas ao portal de Redação.');
  bloquearFerias(env, user.papel === 'digitador');
  bloquearManutencao(env);
  return user;
}

// Suspeita de repetida que ainda vale: a outra questão não foi descartada e a dupla não foi marcada como "não é repetida".
const SQL_SUSPEITA_VALE = "(i.suspeita_id IS NOT NULL AND EXISTS (SELECT 1 FROM itens rr WHERE rr.id = i.suspeita_id AND rr.situacao <> 'descartado') " +
  "AND NOT EXISTS (SELECT 1 FROM repetidas_ignoradas ig WHERE ig.a_id = min(i.id, i.suspeita_id) AND ig.b_id = max(i.id, i.suspeita_id)))";
/* 16/12/2026: assunto sugerido automaticamente (evento 'assunto_sugerido'). O detalhe do evento traz a versão gravada com a
   sugestão. Enquanto nenhum professor ou supervisor salvar uma versão depois dela, a questão ainda vai ao professor e conta
   como "classificar". Correção do ADM (imagem, texto) não confirma nem desfaz a confirmação. */
const SQL_SUGESTAO_PENDENTE = "EXISTS (SELECT 1 FROM eventos es WHERE es.item_id = i.id AND es.acao = 'assunto_sugerido' " +
  "AND NOT EXISTS (SELECT 1 FROM item_versoes vs JOIN usuarios us ON us.id = vs.autor_id WHERE vs.item_id = i.id " +
  "AND vs.versao > COALESCE(json_extract(es.detalhe, '$.versao'), 0) AND us.papel IN ('professor', 'supervisor') AND COALESCE(us.digitador, 0) = 0))";
/* A dificuldade só aparece quando foi medida; palpite antigo de professor, ainda guardado na questão, não é mostrado. */
const SQL_DIFICULDADE_MEDIDA = "(SELECT mm.dificuldade FROM item_medidas mm WHERE mm.item_id = i.id AND mm.dificuldade = json_extract(v.dados, '$.dificuldade'))";
const SQL_RESUMO_ITEM =
  'SELECT i.id, i.codigo, i.disciplina, i.situacao, i.versao_atual, i.criado_em, i.atualizado_em, i.grupo_id, i.ordem_grupo, (SELECT gg.codigo FROM grupos gg WHERE gg.id = i.grupo_id) AS grupo_codigo, ' +
  'u.nome AS autor, json_extract(v.dados, \'$.assunto\') AS assunto, json_extract(v.dados, \'$.tags\') AS tags, (v.autor_id <> i.autor_id AND ue.papel = \'supervisor\') AS editada_supervisor, (v.autor_id <> i.autor_id AND ue.papel = \'adm\') AS corrigida_adm, ' +
  '(SELECT r.motivo FROM revisoes r WHERE r.item_id = i.id ORDER BY r.id DESC LIMIT 1) AS ultimo_motivo, ' +
  '(COALESCE(json_extract(v.dados, \'$.assunto\'), \'\') = \'\' OR COALESCE(json_extract(v.dados, \'$.bloom\'), \'\') = \'\' OR ' + SQL_SUGESTAO_PENDENTE + ') AS classificar, ' +
  '(CASE WHEN u.papel = \'adm\' THEN \'adm\' WHEN u.digitador = 1 THEN \'digitador\' ELSE \'professor\' END) AS autor_tipo, ' +
  SQL_SUSPEITA_VALE + ' AS tem_repetida, (CASE WHEN ' + SQL_SUSPEITA_VALE + ' THEN i.suspeita END) AS suspeita, ' +
  '(SELECT rr.codigo FROM itens rr WHERE rr.id = i.suspeita_id) AS suspeita_codigo, (SELECT rd.codigo FROM itens rd WHERE rd.id = i.repetida_de_id) AS repetida_de, ' +
  '(SELECT r.decisao FROM revisoes r WHERE r.item_id = i.id ORDER BY r.id DESC LIMIT 1) AS ultima_decisao, ' +
  '(SELECT uc.nome FROM eventos ec JOIN usuarios uc ON uc.id = ec.usuario_id WHERE ec.item_id = i.id AND ec.acao = \'item_classificado\' ORDER BY ec.id DESC LIMIT 1) AS classificada_por, ' +
  '(SELECT COALESCE(json_array_length(json_extract(ea.detalhe, \'$.avisos\')), 0) FROM eventos ea WHERE ea.item_id = i.id AND ea.acao = \'item_enviado\' ORDER BY ea.id LIMIT 1) AS avisos_importacao ' +
  ', (SELECT c.estado FROM conferencias c WHERE c.item_id = i.id) AS conferencia_estado ' +
  ', (SELECT c.motivo FROM conferencias c WHERE c.item_id = i.id) AS conferencia_motivo ' +
  ', (SELECT uc2.nome FROM conferencias c JOIN usuarios uc2 ON uc2.id = c.professor_id WHERE c.item_id = i.id) AS conferida_por ' +
  'FROM itens i JOIN usuarios u ON u.id = i.autor_id ' +
  'JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual JOIN usuarios ue ON ue.id = v.autor_id ';

async function itemPorCodigo(env, codigo) {
  if (!/^[A-Z]\d{7}$/.test(codigo)) throw new HttpError(404, 'Questão não encontrada.');
  let item = await env.DB.prepare(SQL_RESUMO_ITEM + 'WHERE i.codigo = ?').bind(codigo).first();
  if (!item && codigo[0] === LETRA_PROVISORIA) {   // código provisório que já virou definitivo na aprovação
    const ev = await env.DB.prepare("SELECT item_id FROM eventos WHERE acao = 'codigo_definitivo' AND json_extract(detalhe, '$.anterior') = ? ORDER BY id DESC LIMIT 1").bind(codigo).first();
    if (ev) item = await env.DB.prepare(SQL_RESUMO_ITEM + 'WHERE i.id = ?').bind(ev.item_id).first();
  }
  if (!item) throw new HttpError(404, 'Questão não encontrada.');
  return item;
}

function podeVer(user, item, autorId, conferindo = false) {
  // o professor também abre a questão que caiu na conferência dele (acervo sem classificação)
  return autorId === user.id || conferindo || (user.papel === 'supervisor' && user.disciplina === item.disciplina);
}

// ---------- questões repetidas ----------
// Desde 01/12/2026 a comparação é com MARGEM (semelhanca.js): enunciado com 60% ou mais em comum E pelo menos
// 3 das 5 alternativas iguais. A assinatura (SHA-256 do texto) continua só como marca de "índice desatualizado":
// toda edição põe assinatura = NULL, e preencherIndices recalcula a assinatura, o índice (busca) e a suspeita.
function textoPlano(html) {
  return String(html || '')
    .replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '');
}
async function assinaturaDe(dados) {
  const partes = ['texto-base', 'comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'].map(c => textoPlano(dados && dados[c]));
  if (dados && Array.isArray(dados.textos_extras)) partes[0] += dados.textos_extras.map(t => textoPlano(t && t.texto)).join('');
  if (!partes.slice(1).join('')) return '';
  return sha256Hex(partes.join('|'));
}
const buscaDe = dados => JSON.stringify(indiceDe(dados));
const suspeitaDe = a => a ? JSON.stringify({ tipo: a.tipo, enunciado: a.enunciado, alternativas: a.alternativas }) : null;

// Duplas que o Supervisor disse que não são repetidas: Map(id -> Set(ids)).
async function ignoradas(env, ids) {
  const m = new Map();
  if (!ids.length) return m;
  // O D1 aceita no máximo 100 valores por consulta e cada id entra duas vezes: em blocos de 50. Sem isso, com mais de 50
  // questões alteradas de uma vez na mesma disciplina, o envio do lote dava "Erro interno" (16/12/2026).
  for (let k = 0; k < ids.length; k += 50) {
    const bloco = ids.slice(k, k + 50), q = bloco.map(() => '?').join(',');
    const { results } = await env.DB.prepare('SELECT a_id, b_id FROM repetidas_ignoradas WHERE a_id IN (' + q + ') OR b_id IN (' + q + ')').bind(...bloco, ...bloco).all();
    for (const r of results) {
      if (!m.has(r.a_id)) m.set(r.a_id, new Set());
      if (!m.has(r.b_id)) m.set(r.b_id, new Set());
      m.get(r.a_id).add(r.b_id); m.get(r.b_id).add(r.a_id);
    }
  }
  return m;
}

// Questões com que comparar: as da disciplina (ou o banco todo, para "Sem disciplina"), fora as descartadas.
// Repetidas em TODAS as disciplinas (12/12/2026): a mesma questão reenviada com outra disciplina passava despercebida.
async function candidatosDe(env, disciplina) {
  if (true) {
    // Só as disciplinas com questão nova ou alterada: antes era uma consulta por disciplina, em fila, a cada questão aberta.
    const { results: ds } = await env.DB.prepare('SELECT DISTINCT disciplina FROM itens WHERE assinatura IS NULL OR busca IS NULL').all();
    for (const d of ds) await preencherIndices(env, d.disciplina);
    return (await env.DB.prepare("SELECT id, codigo, situacao, busca FROM itens WHERE situacao <> 'descartado' AND busca IS NOT NULL").all()).results;
  }
  await preencherIndices(env, disciplina);
  return (await env.DB.prepare("SELECT id, codigo, situacao, busca FROM itens WHERE disciplina = ? AND situacao <> 'descartado' AND busca IS NOT NULL").bind(disciplina).all()).results;
}

// Recalcula assinatura, índice e suspeita das questões da disciplina que mudaram (ou que nunca tiveram índice).
// A suspeita é a dupla mais parecida; a outra questão da dupla, se ainda não tinha suspeita, passa a apontar para esta.
async function preencherIndices(env, disciplina) {
  const { results } = await env.DB.prepare(
    'SELECT i.id, i.grupo_id, i.situacao, v.dados FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual ' +
    'WHERE i.disciplina = ? AND (i.assinatura IS NULL OR i.busca IS NULL) LIMIT 300'
  ).bind(disciplina).all();
  if (!results.length) return;
  const novos = [];
  for (const r of results) {
    const inj = await injetarGrupo(env, r.grupo_id, JSON.parse(r.dados));
    novos.push({ id: r.id, situacao: r.situacao, dadosInj: inj.dados, busca: buscaDe(inj.dados), assinatura: await assinaturaDe(inj.dados) });
  }
  const ops = novos.map(n => env.DB.prepare('UPDATE itens SET assinatura = ?, busca = ? WHERE id = ?').bind(n.assinatura, n.busca, n.id));
  for (let k = 0; k < ops.length; k += 50) await env.DB.batch(ops.slice(k, k + 50));
  const cands = (await env.DB.prepare("SELECT id, codigo, situacao, busca, suspeita_id FROM itens WHERE disciplina = ? AND situacao <> 'descartado' AND busca IS NOT NULL").bind(disciplina).all()).results;
  const ign = await ignoradas(env, novos.map(n => n.id));
  const semSuspeita = new Set(cands.filter(c => !c.suspeita_id).map(c => c.id));
  const ops2 = [];
  for (const n of novos) {
    if (n.situacao === 'descartado') continue;
    const a = procurar(n.dadosInj, cands, { excluirId: n.id, ignorar: ign.get(n.id) || new Set(), limite: 1 })[0];
    ops2.push(env.DB.prepare('UPDATE itens SET suspeita_id = ?, suspeita = ? WHERE id = ?').bind(a ? a.id : null, suspeitaDe(a), n.id));
    if (a && semSuspeita.has(a.id) && !(ign.get(a.id) || new Set()).has(n.id)) {
      semSuspeita.delete(a.id);
      ops2.push(env.DB.prepare('UPDATE itens SET suspeita_id = ?, suspeita = ? WHERE id = ? AND suspeita_id IS NULL').bind(n.id, suspeitaDe(a), a.id));
    }
  }
  for (let k = 0; k < ops2.length; k += 50) await env.DB.batch(ops2.slice(k, k + 50));
}

// Segurança (17/12/2026): o texto e o gabarito da outra questão só vão para quem já poderia abri-la: o ADM, o autor,
// o professor que a está conferindo e o Supervisor da disciplina DELA. Antes iam para qualquer pessoa logada: como a
// comparação é com o banco todo, bastava enviar uma frase comum de comando para receber questões de outras disciplinas
// com o gabarito, sem deixar registro. Os outros recebem só o código, a situação e os percentuais.
const VE_COMO_ADM = Object.freeze({ adm: true });
async function podeComparar(env, quem, itemId) {
  if (quem === VE_COMO_ADM) return true;
  if (!quem || !quem.id) return false;
  const it = await env.DB.prepare('SELECT autor_id, disciplina FROM itens WHERE id = ?').bind(itemId).first();
  if (!it) return false;
  const confere = quem.papel === 'professor' &&
    !!(await env.DB.prepare('SELECT 1 AS x FROM conferencias WHERE item_id = ? AND professor_id = ?').bind(itemId, quem.id).first());
  return podeVer(quem, it, it.autor_id, confere);
}
// Texto da outra questão, para ver lado a lado (sem classificação nem autor). null para quem não pode abri-la.
async function dadosParaComparar(env, itemId, quem) {
  if (!(await podeComparar(env, quem, itemId))) return null;
  const r = await env.DB.prepare('SELECT i.grupo_id, v.dados FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual WHERE i.id = ?').bind(itemId).first();
  if (!r) return null;
  const d = (await injetarGrupo(env, r.grupo_id, JSON.parse(r.dados))).dados;
  const out = {};
  for (const k of ['texto-base', 'comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e', 'gabarito']) out[k] = d[k] ?? '';
  out.textos_extras = Array.isArray(d.textos_extras) ? d.textos_extras.map(t => ({ texto: (t && t.texto) || '' })) : [];
  return out;
}

// Repetidas e parecidas de uma questão (dados já com o texto do grupo): [{id, codigo, situacao, tipo, enunciado, alternativas}],
// a mais parecida primeiro. Com comDados, a primeira leva o texto para a comparação lado a lado, se `quem` puder abri-la.
async function repetidasDe(env, disciplina, dados, excluirId = null, { comDados = false, cands = null, quem = null } = {}) {
  const lista = cands || await candidatosDe(env, disciplina);
  const ign = excluirId ? ((await ignoradas(env, [excluirId])).get(excluirId) || new Set()) : new Set();
  const achadas = procurar(dados, lista, { excluirId, ignorar: ign });
  const prim = achadas.find(a => a.tipo === 'repetida') || achadas[0];
  if (comDados && prim) { const d = await dadosParaComparar(env, prim.id, quem); if (d) prim.dados = d; }
  return achadas;
}
const semId = lista => lista.map(({ id, ...r }) => r);
// Trava de reenvio (14/12/2026): questão IGUAL a uma do banco (mesmo texto do enunciado e das alternativas) nunca entra
// de novo, nem com "enviar mesmo assim" (confirmar_repetida). Este "mesmo assim" vale só para a repetida por margem,
// que o ADM ou o professor conferiu e disse que é outra questão. Em 14/12/2026 um lote do ENEM entrou 2 ou 3 vezes assim.
// Só vale para questão com texto de verdade (80 letras ou mais, juntando texto, comando e alternativas): duas questões
// curtas com alternativas em imagem podem ter o mesmo texto e ser diferentes.
async function erroSeIdentica(env, listaDados) {
  const lista = [];
  for (const d of listaDados) {
    const plano = ['texto-base', 'comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'].map(c => textoPlano(d && d[c])).join('');
    const a = plano.length >= 80 ? await assinaturaDe(d) : '';
    if (a && !lista.includes(a)) lista.push(a);
  }
  if (!lista.length) return;
  const r = await env.DB.prepare("SELECT codigo, situacao FROM itens WHERE situacao <> 'descartado' AND assinatura IN (" + lista.map(() => '?').join(',') + ') LIMIT 3').bind(...lista).all();
  if (!r.results.length) return;
  const nomes = { analise: 'em análise', ajustes: 'aguardando ajuste', aprovado: 'aprovada', rascunho: 'rascunho' };
  const e = new HttpError(409, 'Esta questão já está no banco, igual: ' + r.results.map(x => x.codigo + ' (' + (nomes[x.situacao] || x.situacao) + ')').join(', ') + '. Ela não pode subir de novo.');
  e.extra = { repetidas: r.results.map(x => ({ codigo: x.codigo, situacao: x.situacao, tipo: 'repetida', enunciado: 100, alternativas: 5 })) };
  throw e;
}
// O aviso fica registrado (17/12/2026): quem testa muitas frases contra o banco aparece nos eventos.
async function avisoDeRepetida(env, usuarioId, repetidas) {
  await registrar(env, 'repetida_avisada', { codigos: repetidas.slice(0, 5).map(r => r.codigo) }, usuarioId);
  return erroRepetida(repetidas);
}
function erroRepetida(repetidas) {
  const nomes = { analise: 'em análise', ajustes: 'aguardando ajuste', aprovado: 'aprovada', rascunho: 'rascunho' };
  const e = new HttpError(409, (repetidas[0].tipo === 'repetida' ? 'Esta questão parece já estar no banco: ' : 'Esta questão é parecida com outra do banco: ') +
    repetidas.map(r => r.codigo + ' (' + (nomes[r.situacao] || r.situacao) + ')').join(', ') + '.');
  e.extra = { repetidas: semId(repetidas) };
  return e;
}
// Ao gravar uma questão nova: a suspeita dela e, na outra questão da dupla (se ainda não tinha), a suspeita de volta.
function opsSuspeita(env, codigoNovo, achadas) {
  const a = achadas[0];
  if (!a) return [];
  return [
    env.DB.prepare('UPDATE itens SET suspeita_id = ?, suspeita = ? WHERE codigo = ?').bind(a.id, suspeitaDe(a), codigoNovo),
    env.DB.prepare('UPDATE itens SET suspeita_id = (SELECT id FROM itens WHERE codigo = ?), suspeita = ? WHERE id = ? AND suspeita_id IS NULL').bind(codigoNovo, suspeitaDe(a), a.id)
  ];
}
// Antes de apagar uma questão de vez: sai das duplas e das suspeitas.
function opsEsquecerRepetidas(env, id) {
  return [
    env.DB.prepare('DELETE FROM repetidas_ignoradas WHERE a_id = ? OR b_id = ?').bind(id, id),
    env.DB.prepare('UPDATE itens SET suspeita_id = NULL, suspeita = NULL WHERE suspeita_id = ?').bind(id),
    env.DB.prepare('UPDATE itens SET repetida_de_id = NULL WHERE repetida_de_id = ?').bind(id),
    // 07/12/2026: questão na fila de conferência de um professor ou com dificuldade medida não se excluía ("Erro interno").
    env.DB.prepare('DELETE FROM conferencias WHERE item_id = ?').bind(id),
    env.DB.prepare('DELETE FROM item_medidas WHERE item_id = ?').bind(id)
  ];
}

// ---------- envio de questões sem classificação (ADM e digitador) ----------
// Avisos da importação (28/11/2026): até 20, cada um com onde, problema, sugestão e o trecho a grifar na questão.
const MAX_AVISOS_IMPORTACAO = 20;
function limparAvisosImportacao(lista) {
  if (lista === undefined || lista === null) return [];
  if (!Array.isArray(lista)) throw new HttpError(400, 'Avisos da importação inválidos.');
  if (lista.length > MAX_AVISOS_IMPORTACAO) throw new HttpError(400, 'No máximo ' + MAX_AVISOS_IMPORTACAO + ' avisos por questão.');
  const campo = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return lista.map(a => (a && typeof a === 'object') ? { onde: campo(a.onde, 80), problema: campo(a.problema, 400), sugestao: campo(a.sugestao, 400), trecho: campo(a.trecho, 200) } : null)
    .filter(a => a && a.problema);
}
async function avisosImportacaoDe(env, itemId) {
  const ev = await env.DB.prepare("SELECT detalhe FROM eventos WHERE item_id = ? AND acao = 'item_enviado' ORDER BY id LIMIT 1").bind(itemId).first();
  try { const d = JSON.parse((ev && ev.detalhe) || '{}'); return Array.isArray(d.avisos) ? d.avisos : []; } catch { return []; }
}
// 15/12/2026 (Marinho): o lote do ADM já chega com o nível de Bloom marcado; o professor muda se quiser.
// Valor fora da lista (ou vindo do digitador) entra em branco, como antes.
function bloomDoLote(bloom, origemEnvio) {
  return origemEnvio === 'adm' && ['Lembrar', 'Compreender', 'Aplicar', 'Analisar', 'Avaliar'].includes(bloom) ? bloom : '';
}
// 18/12/2026 (Marinho): o lote do ADM já chega com tema e subtema marcados. Ficam na questão como sugestão
// (evento 'assunto_sugerido'): ela continua indo ao professor, que confirma ou troca. Do digitador, entram em branco.
const CAMPOS_ASSUNTO = ['assunto', 'subtema', 'nivel4', 'nivel5'];
function limparClassificacaoDoLote(entrada, origemEnvio) {
  const manter = origemEnvio === 'adm' && typeof entrada.assunto === 'string' && entrada.assunto.trim() !== '';
  for (const k of CAMPOS_ASSUNTO) entrada[k] = manter && typeof entrada[k] === 'string' ? entrada[k].trim() : '';
  entrada.dificuldade = ''; entrada.fonte = '';
  entrada.bloom = bloomDoLote(entrada.bloom, origemEnvio);
  return manter;
}
function opSugestaoDoLote(env, autorId, codigo, sugerido) {
  return sugerido ? [env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) SELECT ?, 'assunto_sugerido', id, ? FROM itens WHERE codigo = ?")
    .bind(autorId, JSON.stringify({ versao: 1, por: 'lote' }), codigo)] : [];
}
async function enviarSemClassificacao(env, request, autorId, origemEnvio) {
  const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
  // "Não sei a disciplina": só o digitador; a questão vai para o ADM definir.
  const disciplina = (origemEnvio === 'digitador' && body.disciplina === SEM_DISCIPLINA) ? SEM_DISCIPLINA : limparDisciplina(body.disciplina);
  const entrada = { ...(body.dados || {}) };
  const sugerido = limparClassificacaoDoLote(entrada, origemEnvio);
  // Prova antiga da escola: origem fixa "Acervo Ideal"; as tags ficam com o Supervisor.
  // Exceção (12/12/2026): lote do ADM tirado do PDF original do ENEM continua com origem "enem".
  entrada.origem = origemEnvio === 'adm' && body.dados && body.dados.origem === 'enem' ? 'enem' : 'acervo'; entrada.tags = [];
  if (!entrada.etapa) entrada.etapa = 'em';
  const dados = await validarDadosComImagens(env, entrada, { importacao: true });
  const dadosObj = JSON.parse(dados);
  const assinatura = await assinaturaDe(dadosObj);
  // Importação de prova antiga (lote do ADM ou do digitador): questionamentos da leitura automática para o Supervisor decidir.
  const avisos = limparAvisosImportacao(body.avisos);
  // Questão que o digitador mandou para consertar: ao entrar no banco, sai das Pendências do ADM (só o ADM manda este campo).
  const pendencia = origemEnvio === 'adm' && Number.isInteger(body.pendencia) && body.pendencia > 0 ? body.pendencia : null;
  // Questão de um lote (06/12/2026): a manual montada na própria tela do lote resolve a pendência dela ao entrar no banco.
  // Antes só a sincronização tirava, e ela pula a pendência que já subiu com o rascunho: a questão ficava nas Pendências.
  let doLote = null;
  if (!pendencia && body.lote && typeof body.lote === 'object') {
    try { doLote = { prova: provaDoLote(body.lote.prova), n: numeroDaQuestao(body.lote.n) }; } catch { doLote = null; }
  }
  const quem = origemEnvio === 'adm' ? VE_COMO_ADM : { id: autorId, papel: 'digitador', disciplina: null };
  const achadas = await repetidasDe(env, disciplina, dadosObj, null, { comDados: body.confirmar_repetida !== true, quem });
  if (body.confirmar_repetida !== true && achadas.some(a => a.tipo === 'repetida')) throw await avisoDeRepetida(env, autorId, achadas.filter(a => a.tipo === 'repetida'));
  await erroSeIdentica(env, [dadosObj]);
  for (let tentativa = 0; tentativa < 10; tentativa++) {
    const codigo = await sortearCodigoLivre(env, LETRA_PROVISORIA);
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao, versao_atual, assinatura, busca) VALUES (?, ?, ?, 'analise', 1, ?, ?)")
          .bind(codigo, disciplina, autorId, assinatura, buscaDe(dadosObj)),
        env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM itens WHERE codigo = ?').bind(dados, autorId, codigo),
        env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) SELECT ?, 'item_enviado', id, ? FROM itens WHERE codigo = ?")
          .bind(autorId, JSON.stringify({ codigo, versao: 1, sem_classificacao: true, por: origemEnvio, ...(avisos.length ? { avisos } : {}) }), codigo),
        ...opSugestaoDoLote(env, autorId, codigo, sugerido),
        ...opsSuspeita(env, codigo, achadas),
        ...(pendencia ? [env.DB.prepare("UPDATE lote_pendencias SET resolvida_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), item_codigo = ? WHERE id = ? AND tipo IN ('manual','reprovada') AND resolvida_em IS NULL").bind(codigo, pendencia)] : []),
        ...(doLote ? [env.DB.prepare("UPDATE lote_pendencias SET resolvida_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), item_codigo = ? WHERE prova = ? AND n = ? AND tipo = 'manual' AND resolvida_em IS NULL AND (? OR autor_id = ?)")
          .bind(codigo, doLote.prova, doLote.n, origemEnvio === 'adm' ? 1 : 0, autorId)] : [])
      ]);
      return { ok: true, item: { codigo, disciplina, situacao: 'analise' } };
    } catch (error) {
      if (!/UNIQUE/i.test(String(error && error.message))) throw error;
    }
  }
  throw new HttpError(503, 'Não foi possível gerar o código da questão. Tente novamente.');
}

// ---------- grupos de questões (testlets) ----------
// Um grupo tem um texto-base (e referência) compartilhado, com versões próprias em grupo_versoes.
// Cada questão do grupo continua com código, versões e análise próprios; no banco, o texto-base dela fica vazio
// e o servidor injeta o texto do grupo ao devolver a questão. Ao salvar, o texto volta para o grupo.
const MIN_ITENS_GRUPO = 2, MAX_ITENS_GRUPO = 10;
function gerarCodigoGrupo(disciplina) {
  const letra = LETRA_DISCIPLINA[disciplina];
  if (!letra) throw new HttpError(400, 'Disciplina sem código definido.');
  const d = new Uint32Array(1); crypto.getRandomValues(d);
  return 'G' + letra + String(100000 + (d[0] % 900000));
}
async function validarTextoGrupo(env, input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Texto-base do grupo inválido.');
  let texto = input['texto-base'];
  const ref = input.referencia === undefined || input.referencia === null ? '' : input.referencia;
  if (typeof texto !== 'string' || typeof ref !== 'string') throw new HttpError(400, 'Texto-base do grupo inválido.');
  if (ref.length > 1000) throw new HttpError(400, 'Referência grande demais.');
  texto = await normalizarImagens(env, texto);
  if (htmlRecusado(texto)) throw new HttpError(400, 'O texto-base contém conteúdo não permitido.');
  for (const img of texto.match(/<img\b[^>]*>/gi) || []) {
    const src = (img.match(/\ssrc\s*=\s*"([^"]*)"/i) || [])[1] || '';
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(src) && !/^atlas:img\/[0-9a-f]{32}$/.test(src)) {
      throw new HttpError(400, 'O texto-base tem uma imagem de origem não permitida. Cole a imagem de novo.');
    }
  }
  if (!texto.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() && !/<img\b/i.test(texto)) {
    throw new HttpError(400, 'Preencha o texto-base compartilhado do grupo.');
  }
  let extras = input.textos_extras;
  if (Array.isArray(extras)) extras = await Promise.all(extras.map(async t => (t && typeof t.texto === 'string') ? { ...t, texto: await normalizarImagens(env, t.texto) } : t));
  const json = JSON.stringify({ 'texto-base': texto, referencia: formatarReferencia(ref), textos_extras: limparTextosExtras(extras),
    layout: input.layout === 'pagina' ? 'pagina' : 'coluna' });
  if (new TextEncoder().encode(json).length > MAX_ITEM_BYTES) throw new HttpError(413, 'O texto-base ficou grande demais.');
  return json;
}
async function dadosDoGrupo(env, grupoId, versao = null) {
  const g = await env.DB.prepare('SELECT id, codigo, versao_atual FROM grupos WHERE id = ?').bind(grupoId).first();
  if (!g) return null;
  const v = await env.DB.prepare('SELECT dados FROM grupo_versoes WHERE grupo_id = ? AND versao = ?').bind(g.id, versao || g.versao_atual).first();
  const { results: membros } = await env.DB.prepare(
    'SELECT codigo, situacao, ordem_grupo AS ordem FROM itens WHERE grupo_id = ? ORDER BY ordem_grupo, id'
  ).bind(g.id).all();
  return { id: g.id, codigo: g.codigo, versao: versao || g.versao_atual, versao_atual: g.versao_atual, dados: JSON.parse(v ? v.dados : '{}'), membros };
}
// Coloca no "dados" da questão o texto-base e a referência do grupo (para exibir e editar como antes).
async function injetarGrupo(env, grupoId, dados, versao = null) {
  if (!grupoId) return { dados, grupo: null };
  const g = await dadosDoGrupo(env, grupoId, versao);
  if (!g) return { dados, grupo: null };
  return {
    dados: { ...dados, 'texto-base': g.dados['texto-base'] || '', referencia: g.dados.referencia || '',
      textos_extras: Array.isArray(g.dados.textos_extras) ? g.dados.textos_extras : [], layout: g.dados.layout === 'pagina' ? 'pagina' : 'coluna' },
    grupo: { codigo: g.codigo, versao: g.versao, versao_atual: g.versao_atual, membros: g.membros }
  };
}
// Ao salvar uma questão de grupo: separa o texto compartilhado. Se ele mudou, cria nova versão do grupo
// (Professor/Supervisor só enquanto nenhuma questão do grupo estiver aprovada; o ADM sempre).
// versaoAberta = versão do texto do grupo que a tela tinha quando abriu a questão. Se outra aba já mudou o texto por outra questão
// do mesmo grupo, gravar traria de volta o texto e as imagens antigas: barra e avisa (17/12/2026). Sem o número, vale a regra de antes.
async function gravacaoDoGrupo(env, item, dadosJson, autorId, papel, versaoAberta = null) {
  if (!item.grupo_id) return { dados: dadosJson, ops: [] };
  const d = JSON.parse(dadosJson);
  const canon = x => JSON.stringify({ t: x['texto-base'] || '', r: x.referencia || '', e: Array.isArray(x.textos_extras) ? x.textos_extras : [] });
  const textoNovo = { 'texto-base': d['texto-base'] || '', referencia: d.referencia || '', textos_extras: d.textos_extras || [], layout: d.layout === 'pagina' ? 'pagina' : 'coluna' };
  d['texto-base'] = ''; d.referencia = ''; d.textos_extras = [];
  const g = await dadosDoGrupo(env, item.grupo_id);
  if (g && Number.isInteger(versaoAberta) && versaoAberta !== g.versao_atual) {
    throw new HttpError(409, 'Nada foi salvo. O texto-base do grupo ' + g.codigo + ' foi alterado em outra aba ou por outra pessoa depois que você abriu esta questão. Abra a questão de novo e refaça a mudança.');
  }
  const ops = [];
  const textoMudou = g && canon(textoNovo) !== canon(g.dados);
  const layoutMudou = g && textoNovo.layout !== (g.dados.layout === 'pagina' ? 'pagina' : 'coluna');
  if (g && (textoMudou || layoutMudou)) {
    // Mudar só o formato (1 ou 2 colunas) é permitido mesmo com questões do grupo já aprovadas.
    if (textoMudou && papel !== 'adm' && g.membros.some(m => m.situacao === 'aprovado')) {
      throw new HttpError(409, 'O texto-base é compartilhado com questões do grupo ' + g.codigo + ' que já foram aprovadas. Para mudá-lo, peça um conserto ao administrador.');
    }
    const textoJson = await validarTextoGrupo(env, textoNovo);
    const nova = g.versao_atual + 1;
    ops.push(
      env.DB.prepare('INSERT INTO grupo_versoes (grupo_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(g.id, nova, textoJson, autorId),
      env.DB.prepare("UPDATE grupos SET versao_atual = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ?").bind(nova, g.id, g.versao_atual),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'grupo_texto_alterado', ?)").bind(autorId, JSON.stringify({ grupo: g.codigo, versao: nova, por: papel })),
      env.DB.prepare('UPDATE itens SET assinatura = NULL WHERE grupo_id = ?').bind(g.id)
    );
  }
  return { dados: JSON.stringify(d), ops };
}
// Enviar um grupo novo: texto compartilhado + 2 a 10 questões.
/* Grupo (testlet) vindo da importação de provas antigas: várias questões que dividem o mesmo texto.
   Igual ao envio simples do ADM — sem classificação, origem "Acervo Ideal", código provisório —, só que
   o texto fica no grupo e cada questão guarda os seus avisos. */
/* Antes da conferência, a tela pergunta quais questões do lote já estão no banco.
   A comparação é a mesma do envio (com margem, sem imagens nem equações), feita de uma vez para a prova inteira.
   Cada questão volta com a lista de repetidas/parecidas; a parecida leva o texto da outra para a comparação. */
const MAX_LOTE_CONFERIR = 300;
async function conferirRepetidasDoLote(env, request, quem) {
  const body = await readJson(request, MAX_ITEM_BYTES * 4);
  const lista = Array.isArray(body.itens) ? body.itens : [];
  if (lista.length > MAX_LOTE_CONFERIR) throw new HttpError(400, 'Mande no máximo ' + MAX_LOTE_CONFERIR + ' questões por vez.');
  const disciplinas = new Set();
  for (const it of lista) if (it && it.disciplina) disciplinas.add(limparDisciplina(it.disciplina));
  const cands = new Map();
  for (const d of disciplinas) cands.set(d, await candidatosDe(env, d));
  const repetidas = {};
  for (const it of lista) {
    if (!it || !it.dados || it.n === undefined || !it.disciplina) continue;
    const achadas = await repetidasDe(env, null, it.dados, null, { cands: cands.get(limparDisciplina(it.disciplina)) || [] });
    if (!achadas.length) continue;
    if (achadas[0].tipo === 'parecida') { const d = await dadosParaComparar(env, achadas[0].id, quem); if (d) achadas[0].dados = d; }
    repetidas[String(it.n)] = semId(achadas.slice(0, 3));
  }
  return { ok: true, repetidas };
}

async function criarGrupoSemClassificacao(env, request, autorId, origemEnvio) {
  const body = await readJson(request, (MAX_ITEM_BYTES + 64 * 1024) * (MAX_ITENS_GRUPO + 1));
  const disciplina = limparDisciplina(body.disciplina);
  const textoJson = await validarTextoGrupo(env, body.texto || {});
  const textoGrupo = JSON.parse(textoJson);
  const lista = Array.isArray(body.itens) ? body.itens : [];
  if (lista.length < MIN_ITENS_GRUPO || lista.length > MAX_ITENS_GRUPO) {
    throw new HttpError(400, 'Um grupo precisa ter de ' + MIN_ITENS_GRUPO + ' a ' + MAX_ITENS_GRUPO + ' questões.');
  }
  const dadosItens = [], assinaturas = [], avisosItens = [], completos = [], sugeridos = [];
  for (let k = 0; k < lista.length; k++) {
    const entrada = { ...((lista[k] || {}).dados || {}), 'texto-base': '', referencia: '', textos_extras: [], layout: textoGrupo.layout };
    sugeridos.push(limparClassificacaoDoLote(entrada, origemEnvio));
    entrada.origem = 'acervo'; entrada.tags = [];
    if (!entrada.etapa) entrada.etapa = 'em';
    try {
      const dj = await validarDadosComImagens(env, entrada, { importacao: true });
      const d = JSON.parse(dj);
      dadosItens.push(dj);
      assinaturas.push(await assinaturaDe({ ...d, 'texto-base': textoGrupo['texto-base'], textos_extras: textoGrupo.textos_extras }));
      completos.push({ ...d, 'texto-base': textoGrupo['texto-base'], textos_extras: textoGrupo.textos_extras });
      avisosItens.push(limparAvisosImportacao((lista[k] || {}).avisos));
    } catch (error) {
      if (error instanceof HttpError) throw new HttpError(error.status, 'Questão ' + (k + 1) + ' do grupo: ' + error.message);
      throw error;
    }
  }
  const candsG = await candidatosDe(env, disciplina);
  const achadasG = [];
  for (const c of completos) achadasG.push(await repetidasDe(env, disciplina, c, null, { cands: candsG }));
  await erroSeIdentica(env, completos);
  if (body.confirmar_repetida !== true) {
    const todas = [];
    for (const lista of achadasG) for (const r of lista) if (r.tipo === 'repetida' && !todas.some(t => t.codigo === r.codigo)) todas.push(r);
    if (todas.length) throw await avisoDeRepetida(env, autorId, todas);
  }
  for (let tentativa = 0; tentativa < 10; tentativa++) {
    const d = new Uint32Array(1); crypto.getRandomValues(d);
    const codigoGrupo = 'G' + LETRA_PROVISORIA + String(100000 + (d[0] % 900000));
    const codigos = new Set();
    while (codigos.size < dadosItens.length) codigos.add(await sortearCodigoLivre(env, LETRA_PROVISORIA, [...codigos]));
    const lista2 = [...codigos];
    const ops = [
      env.DB.prepare('INSERT INTO grupos (codigo, disciplina, autor_id) VALUES (?, ?, ?)').bind(codigoGrupo, disciplina, autorId),
      env.DB.prepare('INSERT INTO grupo_versoes (grupo_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM grupos WHERE codigo = ?').bind(textoJson, autorId, codigoGrupo)
    ];
    lista2.forEach((codigo, k) => ops.push(
      env.DB.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao, versao_atual, grupo_id, ordem_grupo, assinatura, busca) SELECT ?, ?, ?, 'analise', 1, id, ?, ?, ? FROM grupos WHERE codigo = ?")
        .bind(codigo, disciplina, autorId, k + 1, assinaturas[k], buscaDe(completos[k]), codigoGrupo),
      ...opsSuspeita(env, codigo, achadasG[k]),
      env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM itens WHERE codigo = ?').bind(dadosItens[k], autorId, codigo),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) SELECT ?, 'item_enviado', id, ? FROM itens WHERE codigo = ?")
        .bind(autorId, JSON.stringify({ codigo, versao: 1, sem_classificacao: true, por: origemEnvio, grupo: codigoGrupo, ...(avisosItens[k].length ? { avisos: avisosItens[k] } : {}) }), codigo),
      ...opSugestaoDoLote(env, autorId, codigo, sugeridos[k])
    ));
    try {
      await env.DB.batch(ops);
      return { ok: true, grupo: { codigo: codigoGrupo, disciplina, itens: lista2 } };
    } catch (error) {
      if (!/UNIQUE/i.test(String(error && error.message))) throw error;
    }
  }
  throw new HttpError(503, 'Não foi possível gerar os códigos. Tente novamente.');
}

async function criarGrupo(request, env, user) {
  const body = await readJson(request, (MAX_ITEM_BYTES + 64 * 1024) * 3);
  const textoJson = await validarTextoGrupo(env, body.texto || {});
  const lista = Array.isArray(body.itens) ? body.itens : [];
  if (lista.length < MIN_ITENS_GRUPO || lista.length > MAX_ITENS_GRUPO) {
    throw new HttpError(400, 'Um grupo precisa ter de ' + MIN_ITENS_GRUPO + ' a ' + MAX_ITENS_GRUPO + ' questões.');
  }
  const dadosItens = [], assinaturas = [], completos = [];
  const textoGrupo = JSON.parse(textoJson);
  for (let k = 0; k < lista.length; k++) {
    try {
      const dj = await validarDadosComImagens(env, { ...(lista[k] || {}), dificuldade: '', 'texto-base': '', referencia: '', textos_extras: [], layout: textoGrupo.layout });
      const d = JSON.parse(dj);
      dadosItens.push(JSON.stringify(d));
      assinaturas.push(await assinaturaDe({ ...d, 'texto-base': textoGrupo['texto-base'], textos_extras: textoGrupo.textos_extras }));
      completos.push({ ...d, 'texto-base': textoGrupo['texto-base'], textos_extras: textoGrupo.textos_extras });
    } catch (error) {
      if (error instanceof HttpError) throw new HttpError(error.status, 'Questão ' + (k + 1) + ' do grupo: ' + error.message);
      throw error;
    }
  }
  const candsG = await candidatosDe(env, user.disciplina);
  const achadasG = [];
  for (const c of completos) achadasG.push(await repetidasDe(env, user.disciplina, c, null, { cands: candsG }));
  await erroSeIdentica(env, completos);
  if (body.confirmar_repetida !== true) {
    const todas = [];
    for (const lista of achadasG) for (const r of lista) if (r.tipo === 'repetida' && !todas.some(t => t.codigo === r.codigo)) todas.push(r);
    if (todas.length) {
      const d = await dadosParaComparar(env, todas[0].id, user); if (d) todas[0].dados = d;
      throw await avisoDeRepetida(env, user.id, todas);
    }
  }
  for (let tentativa = 0; tentativa < 10; tentativa++) {
    const codigoGrupo = gerarCodigoGrupo(user.disciplina);
    const codigos = new Set();
    while (codigos.size < dadosItens.length) codigos.add(await sortearCodigoLivre(env, user.disciplina, [...codigos]));
    const lista2 = [...codigos];
    const ops = [
      env.DB.prepare('INSERT INTO grupos (codigo, disciplina, autor_id) VALUES (?, ?, ?)').bind(codigoGrupo, user.disciplina, user.id),
      env.DB.prepare('INSERT INTO grupo_versoes (grupo_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM grupos WHERE codigo = ?').bind(textoJson, user.id, codigoGrupo)
    ];
    lista2.forEach((codigo, k) => ops.push(
      env.DB.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao, versao_atual, grupo_id, ordem_grupo, assinatura, busca) SELECT ?, ?, ?, 'analise', 1, id, ?, ?, ? FROM grupos WHERE codigo = ?")
        .bind(codigo, user.disciplina, user.id, k + 1, assinaturas[k], buscaDe(completos[k]), codigoGrupo),
      ...opsSuspeita(env, codigo, achadasG[k]),
      env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM itens WHERE codigo = ?').bind(dadosItens[k], user.id, codigo),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) SELECT ?, 'item_enviado', id, ? FROM itens WHERE codigo = ?")
        .bind(user.id, JSON.stringify({ codigo, versao: 1, grupo: codigoGrupo }), codigo)
    ));
    try {
      await env.DB.batch(ops);
      return { ok: true, grupo: { codigo: codigoGrupo, itens: lista2 } };
    } catch (error) {
      if (!/UNIQUE/i.test(String(error && error.message))) throw error;
    }
  }
  throw new HttpError(503, 'Não foi possível gerar os códigos. Tente novamente.');
}

async function rotasItens(request, env, path) {
  const user = await usuarioDaSessao(request, env);
  if (user.papel === 'digitador') {
    if (path === '/api/itens/digitador' && request.method === 'POST') return await enviarSemClassificacao(env, request, user.id, 'digitador');
    // Lote de provas antigas (02/12/2026): o digitador confere e envia como o ADM. Eliminar e distribuir continuam só com o ADM.
    if (path === '/api/itens/digitador/grupo' && request.method === 'POST') return await criarGrupoSemClassificacao(env, request, user.id, 'digitador');
    if (path === '/api/itens/digitador/repetidas' && request.method === 'POST') return await conferirRepetidasDoLote(env, request, user);
    if (path === '/api/itens/digitador/pendencias' && request.method === 'POST') return await sincronizarPendenciasDoLote(env, request, user.id);
    if (path === '/api/itens/digitador/consertar' && request.method === 'POST') return await mandarParaConsertar(env, request, user);
    // 10/12/2026: a manual que a rotina não completou sobe com o rascunho também quando é o digitador que abre o lote (o ADM abre direto nas Pendências)
    if (path === '/api/itens/digitador/rascunho' && request.method === 'POST') return await guardarRascunhoDoLote(env, request, user.id);
    if (path === '/api/itens/meus' && request.method === 'GET') {
      const { results } = await env.DB.prepare(SQL_RESUMO_ITEM + 'WHERE i.autor_id = ? ORDER BY i.id DESC LIMIT 300').bind(user.id).all();
      return { ok: true, itens: results.map(({ id, grupo_id, tags, ...r }) => ({ ...r, tags: tags ? JSON.parse(tags) : [] })) };
    }
    throw new HttpError(403, 'Esta área é só para envio de questões pelo digitador.');
  }

  // Enviar questão nova
  if (path === '/api/itens' && request.method === 'POST') {
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    const dados = await validarDadosComImagens(env, body.dados && typeof body.dados === 'object' ? { ...body.dados, dificuldade: '' } : body.dados);
    const dadosObj = JSON.parse(dados);
    const assinatura = await assinaturaDe(dadosObj);
    const achadas = await repetidasDe(env, user.disciplina, dadosObj, null, { comDados: body.confirmar_repetida !== true, quem: user });
    if (body.confirmar_repetida !== true && achadas.some(a => a.tipo === 'repetida')) throw await avisoDeRepetida(env, user.id, achadas.filter(a => a.tipo === 'repetida'));
    await erroSeIdentica(env, [dadosObj]);
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      const codigo = await sortearCodigoLivre(env, user.disciplina);
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO itens (codigo, disciplina, autor_id, situacao, versao_atual, assinatura, busca) VALUES (?, ?, ?, 'analise', 1, ?, ?)")
            .bind(codigo, user.disciplina, user.id, assinatura, buscaDe(dadosObj)),
          env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) SELECT id, 1, ?, ? FROM itens WHERE codigo = ?')
            .bind(dados, user.id, codigo),
          env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) SELECT ?, 'item_enviado', id, ? FROM itens WHERE codigo = ?")
            .bind(user.id, JSON.stringify({ codigo, versao: 1, ...(achadas.length ? { repetida_confirmada: achadas[0].codigo } : {}) }), codigo),
          ...opsSuspeita(env, codigo, achadas)
        ]);
        return { ok: true, item: { codigo, situacao: 'analise', versao: 1, disciplina: user.disciplina } };
      } catch (error) {
        if (!/UNIQUE/i.test(String(error && error.message))) throw error;   // código repetido: sorteia outro
      }
    }
    throw new HttpError(503, 'Não foi possível gerar o código da questão. Tente novamente.');
  }

  if (path === '/api/itens/grupo' && request.method === 'POST') return await criarGrupo(request, env, user);

  // Minhas questões
  // Quadro do professor: o que ele enviou em cada mês do ano e como as questões estão hoje.
  if (path === '/api/itens/meus/resumo' && request.method === 'GET') {
    const u = new URL(request.url);
    const ano = Number(u.searchParams.get('ano')) || anoAtualSP();
    const rel = await relatorioProducao(env, new URL('https://x/?recorte=professor&valor=' + user.id + '&ano=' + ano));
    const l = rel.linhas[0] || { meses: Array(12).fill(0), total: 0, aprovado: 0, analise: 0, ajustes: 0, descartado: 0, corrigidas: 0 };
    // Situação de hoje das questões enviadas em cada mês.
    const { results: rs } = await env.DB.prepare(
      "SELECT CAST(strftime('%m', datetime(criado_em, '-3 hours')) AS INTEGER) AS mes, situacao, COUNT(*) AS n FROM itens " +
      "WHERE autor_id = ? AND strftime('%Y', datetime(criado_em, '-3 hours')) = ? GROUP BY mes, situacao"
    ).bind(user.id, String(ano)).all();
    const porMes = Array.from({ length: 12 }, () => ({ enviadas: 0, aprovado: 0, analise: 0, ajustes: 0, descartado: 0 }));
    for (const r of rs) { const m = porMes[r.mes - 1]; m.enviadas += r.n; if (r.situacao in m) m[r.situacao] += r.n; }
    return { ok: true, ano, mes_atual: Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Sao_Paulo', month: 'numeric' }).format(new Date())),
      meses: l.meses, por_mes: porMes, total: l.total, aprovado: l.aprovado, analise: l.analise, ajustes: l.ajustes, descartado: l.descartado, corrigidas: l.corrigidas };
  }
  if (path === '/api/itens/meus' && request.method === 'GET') {
    const { results } = await env.DB.prepare(SQL_RESUMO_ITEM + 'WHERE i.autor_id = ? ORDER BY i.atualizado_em DESC, i.id DESC LIMIT 300')
      .bind(user.id).all();
    return { ok: true, itens: results.map(({ id, grupo_id, tags, ...r }) => ({ ...r, tags: tags ? JSON.parse(tags) : [] })) };
  }

  const conferir = await rotasConferenciaProfessor(request, env, path, user);
  if (conferir) return conferir;

  const match = path.match(/^\/api\/itens\/([A-Z]\d{7})$/);
  if (match && request.method === 'GET') {
    const item = await itemPorCodigo(env, match[1]);
    const autorId = (await env.DB.prepare('SELECT autor_id FROM itens WHERE id = ?').bind(item.id).first()).autor_id;
    const confere = user.papel === 'professor' &&
      !!(await env.DB.prepare('SELECT 1 AS x FROM conferencias WHERE item_id = ? AND professor_id = ?').bind(item.id, user.id).first());
    if (!podeVer(user, item, autorId, confere)) throw new HttpError(404, 'Questão não encontrada.');
    const versao = await env.DB.prepare('SELECT dados, criado_em FROM item_versoes WHERE item_id = ? AND versao = ?')
      .bind(item.id, item.versao_atual).first();
    const { results: revisoes } = await env.DB.prepare(
      'SELECT r.versao, r.decisao, r.motivo, r.criado_em, u.nome AS supervisor FROM revisoes r JOIN usuarios u ON u.id = r.supervisor_id WHERE r.item_id = ? ORDER BY r.id'
    ).bind(item.id).all();
    const { results: versoes } = await env.DB.prepare(
      'SELECT v.versao, v.criado_em, u.nome AS autor, u.papel AS papel_autor, (v.autor_id <> ? AND u.papel <> \'professor\') AS pelo_supervisor, (v.autor_id <> ? AND u.papel = \'professor\') AS pelo_classificador FROM item_versoes v JOIN usuarios u ON u.id = v.autor_id WHERE v.item_id = ? ORDER BY v.versao'
    ).bind(autorId, autorId, item.id).all();
    const { results: consertos } = await env.DB.prepare(
      'SELECT c.motivo, c.situacao, c.resposta, c.criado_em, c.resolvido_em, u.nome AS solicitante FROM consertos c JOIN usuarios u ON u.id = c.solicitante_id WHERE c.item_id = ? ORDER BY c.id'
    ).bind(item.id).all();
    const { id, grupo_id, ...resumo } = item;
    const inj = await injetarGrupo(env, grupo_id, JSON.parse(versao.dados));
    const repetidas = item.situacao === 'descartado' ? [] : semId(await repetidasDe(env, item.disciplina, inj.dados, item.id, { comDados: user.papel === 'supervisor', quem: user }));
    return { ok: true, item: { ...resumo, dados: inj.dados, grupo: inj.grupo, repetidas, revisoes, versoes, consertos, classificacao: await classificacaoDe(env, item.id), e_autor: autorId === user.id, medida: await medidaDe(env, item.id, inj.dados),
      // Os avisos da importação só aparecem enquanto a questão está em análise ou em ajuste; depois ficam só no histórico.
      avisos_importacao: ['analise', 'ajustes'].includes(item.situacao) ? await avisosImportacaoDe(env, item.id) : [], em_conferencia: confere } };
  }

  // Reenviar após pedido de ajuste (só o autor; gera nova versão)
  if (match && request.method === 'PUT') {
    const item = await itemPorCodigo(env, match[1]);
    const autorId = (await env.DB.prepare('SELECT autor_id FROM itens WHERE id = ?').bind(item.id).first()).autor_id;
    if (autorId !== user.id) throw new HttpError(404, 'Questão não encontrada.');
    if (item.situacao !== 'ajustes') throw new HttpError(409, 'Esta questão não está aguardando ajuste.');
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    if (body.versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Recarregue a página.');
    await travarDificuldade(env, item.id, body.dados);
    const dadosProf = await validarDadosComImagens(env, body.dados);
    const grp = await gravacaoDoGrupo(env, item, dadosProf, user.id, 'professor');
    const dados = grp.dados;
    const nova = item.versao_atual + 1;
    try {
      await env.DB.batch([
        ...grp.ops,
        env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, dados, user.id),
        env.DB.prepare("UPDATE itens SET versao_atual = ?, situacao = 'analise', assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ? AND situacao = 'ajustes'")
          .bind(nova, item.id, item.versao_atual),
        env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_reenviado', ?, ?)")
          .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, versao: nova }))
      ]);
    } catch (error) {
      if (/UNIQUE|PRIMARY/i.test(String(error && error.message))) throw new HttpError(409, 'Esta questão já foi reenviada.');
      throw error;
    }
    return { ok: true, item: { codigo: item.codigo, situacao: 'analise', versao: nova } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

// O supervisor não vê quem enviou ou classificou a questão (decisão do Marinho, 24 e 27/11/2026): nas respostas
// das rotas do supervisor, todo nome de pessoa vira um código fixo (P-xxxx; ver codigo-supervisor.js). O tipo
// de quem enviou (professor/digitador/adm) fica. Só o ADM vê a relação código → nome.

async function rotasSupervisor(request, env, path, url) {
  const user = await usuarioDaSessao(request, env);
  if (user.papel !== 'supervisor') throw new HttpError(403, 'Área restrita ao Supervisor da disciplina.');
  const selecoes = await rotasSelecoesSupervisor(request, env, path, url, user);
  if (selecoes) return selecoes;

  if (path === '/api/supervisor/fila' && request.method === 'GET') {
    const situacao = url.searchParams.get('situacao') || 'analise';
    if (!['analise', 'ajustes', 'aprovado', 'descartado'].includes(situacao)) throw new HttpError(400, 'Situação inválida.');
    await preencherIndices(env, user.disciplina);
    // Questões do ADM/digitador já classificadas pela força-tarefa vêm primeiro ("Pronta para aprovar").
    // Enquanto está na mão do professor (primeira conferência), a questão não aparece aqui.
    // Questão do lote (ADM/digitador, sem classificação) que ainda nem foi distribuída aos professores
    // também não aparece: ela passa primeiro pelo professor (Marinho, 09/12/2026). Exceção: disciplina sem
    // nenhum professor com acesso (ex.: Sociologia) continua indo direto ao supervisor (decisão de 30/11/2026).
    const { results } = await env.DB.prepare(SQL_RESUMO_ITEM + "WHERE i.disciplina = ? AND i.situacao = ? " +
      "AND i.id NOT IN (SELECT item_id FROM conferencias WHERE estado = 'esperando') " +
      "AND NOT (i.id IN (SELECT id FROM (" + SQL_A_DISTRIBUIR + ")) AND EXISTS (SELECT 1 FROM usuarios u2 WHERE u2.papel = 'professor' " +
      "AND u2.disciplina = i.disciplina AND " + SQL_PROFESSOR_COM_ACESSO + ")) ORDER BY (classificada_por IS NOT NULL AND NOT classificar) DESC, i.atualizado_em ASC, i.id ASC LIMIT 300")
      .bind(user.disciplina, situacao).all();
    return { ok: true, disciplina: user.disciplina, itens: results.map(({ id, grupo_id, tags, ...r }) => ({ ...r, tags: tags ? JSON.parse(tags) : [] })) };
  }

  // Editar (correção pequena): nova versão feita pelo Supervisor; a questão continua em análise.
  const edicao = path.match(/^\/api\/supervisor\/itens\/([A-Z]\d{7})$/);
  if (edicao && request.method === 'PUT') {
    const item = await itemPorCodigo(env, edicao[1]);
    if (item.disciplina !== user.disciplina) throw new HttpError(404, 'Questão não encontrada.');
    if (item.situacao !== 'analise') throw new HttpError(409, 'Só é possível editar questões em análise.');
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    if (body.versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Volte à fila e abra de novo.');
    // O Supervisor ajusta conteúdo, tags e classificação (assunto, subtema, detalhamentos, Bloom);
    // etapa, origem e fonte continuam como o professor informou; a dificuldade só vem da medida.
    const atualSup = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
    if (body.dados && typeof body.dados === 'object') {
      for (const k of ['etapa', 'ano', 'origem', 'fonte']) body.dados[k] = atualSup[k] ?? '';
      await travarDificuldade(env, item.id, body.dados);
    }
    const grp = await gravacaoDoGrupo(env, item, await validarDadosComImagens(env, body.dados, { importacao: !classificacaoCompleta(atualSup), semGabarito: true }), user.id, 'supervisor');
    const dados = grp.dados;
    const nova = item.versao_atual + 1;
    try {
      await env.DB.batch([
        ...grp.ops,
        env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, dados, user.id),
        env.DB.prepare("UPDATE itens SET versao_atual = ?, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ? AND situacao = 'analise'")
          .bind(nova, item.id, item.versao_atual),
        env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_editado_supervisor', ?, ?)")
          .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, versao: nova }))
      ]);
    } catch (error) {
      if (/UNIQUE|PRIMARY/i.test(String(error && error.message))) throw new HttpError(409, 'A questão acabou de ser alterada. Abra de novo.');
      throw error;
    }
    return { ok: true, item: { codigo: item.codigo, situacao: 'analise', versao: nova } };
  }

  // Pedir conserto ao ADM (questão já aprovada).
  const pedido = path.match(/^\/api\/supervisor\/itens\/([A-Z]\d{7})\/conserto$/);
  if (pedido && request.method === 'POST') {
    const item = await itemPorCodigo(env, pedido[1]);
    if (item.disciplina !== user.disciplina) throw new HttpError(404, 'Questão não encontrada.');
    if (item.situacao !== 'aprovado') throw new HttpError(409, 'Pedidos de conserto valem só para questões aprovadas.');
    const body = await readJson(request);
    const motivo = String(body.motivo ?? '').trim();
    if (motivo.length < 3 || motivo.length > 2000) throw new HttpError(400, 'Descreva o conserto necessário.');
    const aberto = await env.DB.prepare("SELECT id FROM consertos WHERE item_id = ? AND situacao = 'pendente'").bind(item.id).first();
    if (aberto) throw new HttpError(409, 'Já existe um pedido de conserto aguardando o administrador.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO consertos (item_id, solicitante_id, motivo) VALUES (?, ?, ?)').bind(item.id, user.id, motivo),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'conserto_solicitado', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo }))
    ]);
    return { ok: true };   // o ADM vê o pedido no quadro de Pendências (sem e-mail)
  }

  // Devolver ao ADM: questão do ADM ou do digitador que não é desta disciplina. Sem sugestão nem motivo.
  const devolver = path.match(/^\/api\/supervisor\/itens\/([A-Z]\d{7})\/devolver-adm$/);
  if (devolver && request.method === 'POST') {
    const item = await itemPorCodigo(env, devolver[1]);
    if (item.disciplina !== user.disciplina) throw new HttpError(404, 'Questão não encontrada.');
    if (item.autor_tipo === 'professor') throw new HttpError(409, 'Questões de professor são sempre da disciplina dele: não podem ser devolvidas ao ADM.');
    if (item.situacao !== 'analise') throw new HttpError(409, 'Só questões em análise podem ser devolvidas ao ADM.');
    const body = await readJson(request);
    return await devolverAoAdm(env, user, item, body.versao, body.sugestao);
  }

  // "Não é repetida" (01/12/2026): o Supervisor olhou as duas lado a lado e decidiu que são questões diferentes.
  // A dupla fica gravada e não é mais apontada; a suspeita das duas é recalculada sem ela.
  const naoRep = path.match(/^\/api\/supervisor\/itens\/([A-Z]\d{7})\/nao-repetida$/);
  if (naoRep && request.method === 'POST') {
    const item = await itemPorCodigo(env, naoRep[1]);
    if (item.disciplina !== user.disciplina) throw new HttpError(404, 'Questão não encontrada.');
    const body = await readJson(request);
    const outra = await itemPorCodigo(env, String(body.outra || ''));
    if (outra.disciplina !== user.disciplina || outra.id === item.id) throw new HttpError(400, 'A outra questão não é desta disciplina.');
    const [a, b] = item.id < outra.id ? [item.id, outra.id] : [outra.id, item.id];
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO repetidas_ignoradas (a_id, b_id, usuario_id) VALUES (?, ?, ?)').bind(a, b, user.id),
      env.DB.prepare('UPDATE itens SET assinatura = NULL WHERE id IN (?, ?)').bind(a, b),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'repetida_ignorada', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, outra: outra.codigo }))
    ]);
    await preencherIndices(env, user.disciplina);
    return { ok: true };
  }

  const match = path.match(/^\/api\/supervisor\/itens\/([A-Z]\d{7})\/decisao$/);
  if (match && request.method === 'POST') {
    const item = await itemPorCodigo(env, match[1]);
    if (item.disciplina !== user.disciplina) throw new HttpError(404, 'Questão não encontrada.');
    const body = await readJson(request);
    const decisao = body.decisao;
    if (!['aprovar', 'ajuste', 'descartar'].includes(decisao)) throw new HttpError(400, 'Decisão inválida.');
    // Descarte por repetição (01/12/2026): o motivo é escrito pelo sistema; a observação do Supervisor é opcional.
    let repetidaDe = null;
    if (decisao === 'descartar' && body.repetida_de) {
      repetidaDe = await itemPorCodigo(env, String(body.repetida_de));
      if (repetidaDe.disciplina !== item.disciplina || repetidaDe.id === item.id || repetidaDe.situacao === 'descartado') {
        throw new HttpError(400, 'A questão indicada como original não serve: precisa ser outra questão da disciplina que não esteja descartada.');
      }
      const obs = String(body.motivo ?? '').trim();
      if (obs.length > 1500) throw new HttpError(400, 'A observação está longa demais.');
      body.motivo = 'Repetida: já existe no banco como ' + repetidaDe.codigo + '. Envie outra questão no lugar desta.' + (obs ? ' Observação: ' + obs : '');
    }
    const motivo = String(body.motivo ?? '').trim();
    if (decisao === 'ajuste' && (motivo.length < 3 || motivo.length > 2000)) throw new HttpError(400, 'Descreva o ajuste necessário.');
    if (decisao === 'descartar' && (motivo.length < 3 || motivo.length > 2000)) throw new HttpError(400, 'Informe o motivo do descarte.');
    if (body.versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Volte à fila e abra de novo.');
    if (decisao === 'aprovar') {
      const dv = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
      // Assunto só sugerido (16/12/2026) também não basta: o supervisor confirma salvando em "Editar item".
      if (!classificacaoCompleta(dv) || item.classificar) throw new HttpError(409, 'Classifique a questão antes de aprovar: assunto e nível cognitivo (Bloom). Use "Editar item".');
      if (!['A', 'B', 'C', 'D', 'E'].includes(dv.gabarito)) throw new HttpError(409, 'A questão está sem gabarito. Marque o gabarito em "Editar item" antes de aprovar.');
    }
    if (decisao === 'ajuste' && item.autor_tipo !== 'professor') {
      throw new HttpError(409, 'Esta questão foi enviada pela Administração/digitação: não há professor para corrigir. Use "Editar item" para ajustar você mesmo.');
    }
    // Muda a situação primeiro e só se ela ainda estiver "em análise" nesta versão (evita decisão dupla).
    const nova = { aprovar: 'aprovado', ajuste: 'ajustes', descartar: 'descartado' }[decisao];
    // Descartar vale para questões em análise ou aguardando ajuste; aprovar/ajuste só para "em análise".
    const situacoesValidas = decisao === 'descartar' ? "('analise','ajustes')" : "('analise')";
    // Aprovação de questão com código provisório: o X vira a letra da disciplina, com os mesmos números
    // (se, por acaso, o código já existir, sorteia números novos).
    let codigoFinal = item.codigo;
    if (decisao === 'aprovar' && item.codigo[0] === LETRA_PROVISORIA) {
      codigoFinal = LETRA_DISCIPLINA[item.disciplina] + item.codigo.slice(1);
      if (await env.DB.prepare('SELECT 1 AS x FROM itens WHERE codigo = ?').bind(codigoFinal).first()) codigoFinal = await sortearCodigoLivre(env, item.disciplina);
    }
    const alterado = await env.DB.prepare(
      "UPDATE itens SET situacao = ?, codigo = ?, repetida_de_id = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao IN " + situacoesValidas + " AND versao_atual = ? RETURNING id"
    ).bind(nova, codigoFinal, repetidaDe ? repetidaDe.id : null, item.id, item.versao_atual).first();
    if (!alterado) throw new HttpError(409, 'Esta questão já foi analisada.');
    if (codigoFinal !== item.codigo) {
      await env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'codigo_definitivo', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ anterior: item.codigo, codigo: codigoFinal })).run();
      item.codigo = codigoFinal;
    }
    await env.DB.batch([
      // 16/12/2026: a questão que sai da análise sai também da fila de conferência do professor (se ainda estava lá).
      env.DB.prepare("DELETE FROM conferencias WHERE item_id = ? AND estado = 'esperando'").bind(item.id),
      env.DB.prepare('INSERT INTO revisoes (item_id, versao, supervisor_id, decisao, motivo) VALUES (?, ?, ?, ?, ?)')
        .bind(item.id, item.versao_atual, user.id, decisao, motivo || null),
      env.DB.prepare('INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, ?, ?, ?)')
        .bind(user.id, { aprovar: 'item_aprovado', ajuste: 'item_ajuste_solicitado', descartar: 'item_descartado' }[decisao], item.id, JSON.stringify({ codigo: item.codigo, versao: item.versao_atual, ...(repetidaDe ? { repetida_de: repetidaDe.codigo } : {}) }))
    ]);
    const autorInfo = await emailDoAutor(env, item.id);
    const frase = repetidaDe ? 'foi descartada por repetição' : { aprovar: 'foi aprovada pelo Supervisor', ajuste: 'precisa de ajuste', descartar: 'foi descartada pelo Supervisor' }[decisao];
    if (item.autor_tipo === 'professor') avisar(env, autorInfo.email, 'ATLAS: a questão ' + item.codigo + ' ' + frase,
      'Olá, ' + (autorInfo.nome || 'professor(a)') + '.\n\nA sua questão ' + item.codigo + ' ' + frase + '.' +
      (repetidaDe ? '\n\nEla já existe no banco como ' + repetidaDe.codigo + '. Envie outra questão no lugar desta: abra o ATLAS, vá em "Minhas questões" e clique em "Enviar outra questão".' +
        (String(body.motivo).includes(' Observação: ') ? '\n\nObservação do Supervisor: ' + String(body.motivo).split(' Observação: ').slice(1).join(' Observação: ') : '')
        : (motivo ? '\n\nMotivo: ' + motivo : '')) + (decisao === 'ajuste' ? '\n\nAbra o ATLAS, vá em "Minhas questões" e clique em "Corrigir".' : '') +
      '\n\n' + LINK_ATLAS);
    return { ok: true, item: { codigo: item.codigo, situacao: nova } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

// Disciplinas que já devolveram a questão ("não é da minha disciplina", 12/12/2026): a questão nunca mais volta para elas.
async function disciplinasRecusadas(env, itemId) {
  const { results } = await env.DB.prepare(
    "SELECT DISTINCT json_extract(detalhe, '$.disciplina_anterior') AS d FROM eventos WHERE item_id = ? AND acao = 'devolvida_adm'"
  ).bind(itemId).all();
  return results.map(r => r.d).filter(Boolean);
}
const sugestaoDeDisciplina = (v, propria) => { const d = String(v || '').trim(); return DISCIPLINAS.includes(d) && d !== propria ? d : ''; };

// Supervisor ou classificador devolve ao ADM questão do ADM/digitador que não é da disciplina dele.
async function devolverAoAdm(env, user, item, versao, sugestao = '') {
  if (versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Volte e abra de novo.');
  const alterado = await env.DB.prepare(
    "UPDATE itens SET disciplina = ?, assinatura = NULL, suspeita_id = NULL, suspeita = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'analise' AND disciplina = ? AND versao_atual = ? RETURNING id"
  ).bind(SEM_DISCIPLINA, item.id, user.disciplina, item.versao_atual).first();
  if (!alterado) throw new HttpError(409, 'Esta questão acabou de ser alterada.');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'devolvida_adm', ?, ?)")
      .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, disciplina_anterior: user.disciplina, ...(sugestaoDeDisciplina(sugestao, user.disciplina) ? { sugestao: sugestaoDeDisciplina(sugestao, user.disciplina) } : {}) })),
    env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(item.id)
  ]);
  return { ok: true, item: { codigo: item.codigo, disciplina: SEM_DISCIPLINA } };
}

// ---------- classificadores (força-tarefa) ----------
// Professor marcado pelo ADM classifica as questões do ADM/digitador da sua disciplina, uma por vez:
// "Próxima questão" entrega e reserva a questão por 2 horas. Ele não aprova; o supervisor confere e aprova.
const RESERVA_SEGUNDOS = 2 * 3600;
const SQL_PARA_CLASSIFICAR =
  "FROM itens i JOIN usuarios u ON u.id = i.autor_id JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
  "WHERE i.disciplina = ? AND i.situacao = 'analise' AND (u.papel = 'adm' OR u.digitador = 1) AND (" +
  "COALESCE(json_extract(v.dados, '$.assunto'), '') = '' OR COALESCE(json_extract(v.dados, '$.bloom'), '') = '' " +
  "OR " + SQL_SUGESTAO_PENDENTE + ") " +
  "AND NOT EXISTS (SELECT 1 FROM reservas r WHERE r.item_id = i.id AND r.expira_em > ? AND r.usuario_id <> ?) ";
const CAMPOS_CONFERIR = [['texto-base', 'Texto-base'], ['referencia', 'Referência'], ['comando', 'Comando'], ['alt-a', 'Alternativa A'], ['alt-b', 'Alternativa B'],
  ['alt-c', 'Alternativa C'], ['alt-d', 'Alternativa D'], ['alt-e', 'Alternativa E'], ['gabarito', 'Gabarito'], ['resolucao', 'Resolução']];
function camposMudados(antes, depois) {
  const mudou = CAMPOS_CONFERIR.filter(([k]) => String(antes[k] ?? '') !== String(depois[k] ?? '')).map(([, nome]) => nome);
  if (JSON.stringify(antes.textos_extras || []) !== JSON.stringify(depois.textos_extras || [])) mudou.push('Outros textos');
  for (const l of 'abcde') if (String(antes['ref-' + l] ?? '') !== String(depois['ref-' + l] ?? '')) { mudou.push('Fontes das alternativas'); break; }
  return mudou;
}
async function rotasClassificar(request, env, path) {
  const user = await usuarioDaSessao(request, env);
  if (user.papel !== 'professor' || user.classificador !== 1) throw new HttpError(403, 'Área restrita aos classificadores.');
  const agora = Math.floor(Date.now() / 1000);
  const contar = async () => {
    const r = await env.DB.prepare('SELECT COUNT(*) AS n ' + SQL_PARA_CLASSIFICAR).bind(user.disciplina, agora, user.id).first();
    const m = await env.DB.prepare("SELECT COUNT(*) AS n FROM eventos WHERE usuario_id = ? AND acao = 'item_classificado'").bind(user.id).first();
    return { restantes: r.n, minhas: m.n };
  };

  if (path === '/api/classificar/proxima' && request.method === 'POST') {
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      // A que já está reservada para mim vem primeiro; depois, a mais antiga.
      const alvo = await env.DB.prepare('SELECT i.id, i.codigo ' + SQL_PARA_CLASSIFICAR +
        'ORDER BY EXISTS (SELECT 1 FROM reservas r2 WHERE r2.item_id = i.id AND r2.usuario_id = ? AND r2.expira_em > ?) DESC, i.criado_em ASC, i.id ASC LIMIT 1'
      ).bind(user.disciplina, agora, user.id, user.id, agora).first();
      if (!alvo) {
        await env.DB.prepare('DELETE FROM reservas WHERE usuario_id = ?').bind(user.id).run();
        return { ok: true, item: null, ...(await contar()) };
      }
      const r = await env.DB.prepare(
        'INSERT INTO reservas (item_id, usuario_id, expira_em) VALUES (?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET usuario_id = excluded.usuario_id, expira_em = excluded.expira_em ' +
        'WHERE reservas.usuario_id = excluded.usuario_id OR reservas.expira_em <= ?'
      ).bind(alvo.id, user.id, agora + RESERVA_SEGUNDOS, agora).run();
      if (!r.meta || !r.meta.changes) continue;   // outra pessoa pegou ao mesmo tempo: tenta a seguinte
      await env.DB.prepare('DELETE FROM reservas WHERE usuario_id = ? AND item_id <> ?').bind(user.id, alvo.id).run();
      const item = await itemPorCodigo(env, alvo.codigo);
      return { ok: true, item: await detalheCompleto(env, item, { quem: user }), reserva_ate: new Date((agora + RESERVA_SEGUNDOS) * 1000).toISOString(), ...(await contar()) };
    }
    throw new HttpError(503, 'Muita gente pegando questões ao mesmo tempo. Tente de novo.');
  }
  if (path === '/api/classificar/resumo' && request.method === 'GET') return { ok: true, disciplina: user.disciplina, ...(await contar()) };
  if (path === '/api/classificar/liberar' && request.method === 'POST') {
    await env.DB.prepare('DELETE FROM reservas WHERE usuario_id = ?').bind(user.id).run();
    return { ok: true };
  }
  const m = path.match(/^\/api\/classificar\/itens\/([A-Z]\d{7})(\/devolver-adm)?$/);
  if (!m || request.method !== 'POST') throw new HttpError(404, 'Rota indisponível.');
  const item = await itemPorCodigo(env, m[1]);
  if (item.disciplina !== user.disciplina || item.autor_tipo === 'professor') throw new HttpError(404, 'Questão não encontrada.');
  if (item.situacao !== 'analise') throw new HttpError(409, 'Esta questão já foi analisada pelo supervisor.');
  const reserva = await env.DB.prepare('SELECT usuario_id, expira_em FROM reservas WHERE item_id = ?').bind(item.id).first();
  if (!reserva || reserva.usuario_id !== user.id || reserva.expira_em <= agora) throw new HttpError(409, 'A reserva desta questão venceu. Clique em "Próxima questão".');
  const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
  if (m[2]) return await devolverAoAdm(env, user, item, body.versao, body.sugestao);

  if (body.versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Clique em "Próxima questão".');
  const atual = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
  if (!body.dados || typeof body.dados !== 'object') throw new HttpError(400, 'Dados da questão inválidos.');
  // Como o supervisor: etapa, origem e fonte ficam; a dificuldade só vem da medida.
  for (const k of ['etapa', 'ano', 'origem', 'fonte']) body.dados[k] = atual[k] ?? '';
  await travarDificuldade(env, item.id, body.dados);
  const dados = await validarDadosComImagens(env, body.dados, { importacao: true });
  const novo = JSON.parse(dados);
  if (!classificacaoCompleta(novo)) throw new HttpError(400, 'Preencha assunto e nível cognitivo (Bloom).');
  const nova = item.versao_atual + 1;
  const mudou = camposMudados(atual, novo);
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, dados, user.id),
      env.DB.prepare("UPDATE itens SET versao_atual = ?, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ? AND situacao = 'analise'")
        .bind(nova, item.id, item.versao_atual),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_classificado', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, versao: nova, mudou })),
      env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(item.id)
    ]);
  } catch (error) {
    if (/UNIQUE|PRIMARY/i.test(String(error && error.message))) throw new HttpError(409, 'A questão acabou de ser alterada. Clique em "Próxima questão".');
    throw error;
  }
  return { ok: true, item: { codigo: item.codigo, versao: nova, mudou }, ...(await contar()) };
}

// ---------- avisos por e-mail ----------
// Só envia quando ATLAS_AVISOS_ATIVOS = "1". Sai pela Microsoft (olimpiadas@) e, se falhar, pelo Apps Script.
// Uma falha no envio nunca desfaz a ação que gerou o aviso.
function avisar(env, para, assunto, texto, forcar, html = null) {
  // forcar: lembretes ao próprio ADM saem mesmo com os avisos aos professores desligados. html: versão colorida (só pela Microsoft).
  if (env.ATLAS_AVISOS_ATIVOS !== '1' && !forcar) return;
  // O ADM não recebe NENHUM e-mail do ATLAS (decisão de 02/12/2026): os avisos dele ficam nas Pendências.
  if (para && env.ADMIN_EMAIL && String(para).toLowerCase() === String(env.ADMIN_EMAIL).toLowerCase()) return;
  if (!para || (!microsoftConfigurado(env) && (!env.ATLAS_MAILER_URL || !env.ATLAS_MAILER_SECRET))) {
    console.warn('ATLAS aviso não enviado: configuração ou destinatário ausente.');
    return;
  }
  const envio = enviarEmail(env, para, assunto, texto, async () => {
    if (!env.ATLAS_MAILER_URL || !env.ATLAS_MAILER_SECRET) return false;
    try {
      const response = await fetch(env.ATLAS_MAILER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segredo: env.ATLAS_MAILER_SECRET, tipo: 'aviso', email: para, assunto, texto })
      });
      const resultado = await response.json().catch(() => null);
      if (!response.ok || resultado?.ok !== true) console.warn('ATLAS aviso recusado pelo mailer:', response.status, resultado?.erro || 'resposta inválida');
      return response.ok && resultado?.ok === true;
    } catch { console.warn('ATLAS aviso não enviado: falha de conexão com o mailer.'); return false; }
  }, html).then(ok => { if (!ok) console.warn('ATLAS aviso não enviado por nenhum caminho.'); });
  if (env.__ctx && typeof env.__ctx.waitUntil === 'function') env.__ctx.waitUntil(envio);
}
const LINK_ATLAS = 'https://atlas.provasideal.com.br/';
// Aviso ao ADM dentro do ATLAS (quadro de Pendências), no lugar do e-mail. Nunca derruba a ação que o gerou.
async function avisoAdm(env, tipo, titulo, texto = '', link = '') {
  try {
    await env.DB.prepare('INSERT INTO adm_avisos (tipo, titulo, texto, link) VALUES (?, ?, ?, ?)')
      .bind(String(tipo).slice(0, 40), String(titulo).slice(0, 300), String(texto).slice(0, 4000), String(link).slice(0, 300)).run();
  } catch (e) { console.warn('ATLAS aviso ao ADM não gravado:', e && e.message); }
}

async function emailDoAutor(env, itemId) {
  const row = await env.DB.prepare('SELECT u.email, u.nome FROM itens i JOIN usuarios u ON u.id = i.autor_id WHERE i.id = ?').bind(itemId).first();
  return row || {};
}
async function supervisorDaDisciplina(env, disciplina) {
  return await env.DB.prepare("SELECT id, nome, email FROM usuarios WHERE papel = 'supervisor' AND ativo = 1 AND disciplina = ?").bind(disciplina).first();
}

// ---------- questões na Administração ----------
const DIAS_DESFAZER_DESCARTE = 30;

async function admUsuarioId(env) {
  // O ADM entra com Google e não tem cadastro de professor; este registro serve de "autor" das correções.
  await env.DB.prepare("INSERT OR IGNORE INTO usuarios (nome, email, disciplina, papel, ativo) VALUES ('Administrador', ?, NULL, 'adm', 1)")
    .bind(String(env.ADMIN_EMAIL).toLowerCase()).run();
  const row = await env.DB.prepare("SELECT id FROM usuarios WHERE email = ? AND papel = 'adm'").bind(String(env.ADMIN_EMAIL).toLowerCase()).first();
  if (!row) throw new HttpError(500, 'Cadastro do administrador indisponível.');
  return row.id;
}

async function dataDescarte(env, itemId) {
  const row = await env.DB.prepare("SELECT criado_em FROM revisoes WHERE item_id = ? AND decisao = 'descartar' ORDER BY id DESC LIMIT 1").bind(itemId).first();
  return row ? row.criado_em : null;
}
function diasDesde(iso) {
  return (Date.now() - Date.parse(iso)) / 86400000;
}

// Última classificação feita pela força-tarefa (quem, quando e o que mudou no texto).
async function classificacaoDe(env, itemId) {
  const cl = await env.DB.prepare(
    "SELECT u.nome, e.criado_em, e.detalhe FROM eventos e JOIN usuarios u ON u.id = e.usuario_id WHERE e.item_id = ? AND e.acao = 'item_classificado' ORDER BY e.id DESC LIMIT 1"
  ).bind(itemId).first();
  return cl ? { por: cl.nome, em: cl.criado_em, mudou: (JSON.parse(cl.detalhe || '{}').mudou) || [] } : null;
}
/* Dificuldade medida pelos alunos (07/12/2026): vem da calibragem que o ADM grava (POST /api/adm/medidas).
   Enquanto a questão tem medida, ninguém muda a dificuldade pela tela: ao salvar, o servidor troca pelo valor medido.
   A medida vale para a questão como foi aplicada: se o gabarito ou as alternativas mudarem, ela deixa de valer
   (a questão virou outra) e a dificuldade fica vazia até a próxima medida. Correção de texto não mexe na medida. */
const DIFICULDADES = ['Fácil', 'Média', 'Difícil'];
// A medida só vale enquanto o gabarito e as alternativas forem os que os alunos responderam ("chave").
async function medidaDe(env, itemId, dados) {
  const m = await env.DB.prepare('SELECT dificuldade, acerto, alunos, discriminacao, regua, erro, origem, chave, escala, pontos, posicao, atualizado_em FROM item_medidas WHERE item_id = ?').bind(itemId).first();
  if (!m || !dados || m.chave !== chaveDaMedida(dados)) return null;
  const { chave, ...resto } = m;
  return resto;
}
const chaveDaMedida = d => JSON.stringify([d.gabarito || '', ...['a', 'b', 'c', 'd', 'e'].map(l => textoDaMedida(d['alt-' + l] || ''))]);
// Texto da alternativa para a chave: sem marcação, entidades, espaços e maiúsculas (a tela regrava o HTML de outro jeito);
// imagem conta só como "tem imagem" (o endereço muda entre o assinado da tela e o guardado).
function textoDaMedida(html) {
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(html || '').replace(/<img(?=[\s>\/])[^>]*>/gi, ' [img] ').replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(parseInt(e[1].toLowerCase() === 'x' ? e.slice(2) : e.slice(1), e[1].toLowerCase() === 'x' ? 16 : 10) || 32) : (ent[e.toLowerCase()] ?? m))
    .normalize('NFC').replace(/\s+/g, '').toLowerCase();
}
// Antes de gravar uma nova versão: se a questão continua a mesma (gabarito e alternativas), a dificuldade é a medida.
// Se mudou, a medida deixa de valer sozinha e a dificuldade fica vazia (medidaDe compara com a versão atual).
async function travarDificuldade(env, itemId, dados) {
  if (!dados || typeof dados !== 'object') return null;
  const m = await medidaDe(env, itemId, dados);
  dados.dificuldade = m ? m.dificuldade : '';   // sem medida, fica vazia (16/12/2026)
  return m;
}
async function gravarMedidas(env, request, sessao) {
  const body = await readJson(request, 128 * 1024);
  const lista = Array.isArray(body.medidas) ? body.medidas : [];
  // Poucas por vez: uma consulta para achar as questões e lotes de 50 gravações (limite de consultas do Worker).
  if (!lista.length || lista.length > 80) throw new HttpError(400, 'Mande de 1 a 80 medidas por vez.');
  const origem = umaLinha(body.origem, 200);
  if (origem.length < 3) throw new HttpError(400, 'Diga de onde vêm as medidas (prova e período).');
  const num = (v, min, max) => { const n = Number(v); return v !== null && v !== '' && v !== undefined && Number.isFinite(n) && n >= min && n <= max ? n : null; };
  const limpas = new Map();
  for (const m of lista) {
    const codigo = String((m && m.codigo) || '').trim().toUpperCase();
    if (!/^[A-Z]\d{7}$/.test(codigo)) throw new HttpError(400, 'Código inválido: ' + codigo.slice(0, 20) + '.');
    if (!DIFICULDADES.includes(m.dificuldade)) throw new HttpError(400, 'Dificuldade inválida na questão ' + codigo + '.');
    if (!['A', 'B', 'C', 'D', 'E'].includes(m.gabarito)) throw new HttpError(400, 'Falta o gabarito aplicado na questão ' + codigo + '.');
    // 12/12/2026: questão do ENEM vem medida pelo INEP (pontos na escala da área e posição entre as da área).
    const escala = m.escala === 'inep' ? 'inep' : 'alunos';
    if (escala === 'inep') {
      const pontos = num(m.pontos, 0, 1500), posicao = num(m.posicao, 0, 1);
      if (pontos === null || posicao === null) throw new HttpError(400, 'Faltam os pontos ou a posição (0 a 1) na questão ' + codigo + '.');
      limpas.set(codigo, { dificuldade: m.dificuldade, gabarito: m.gabarito, acerto: 0, alunos: 0, discriminacao: null, regua: null, erro: null, escala, pontos, posicao });
      continue;
    }
    const acerto = num(m.acerto, 0, 1), alunos = num(m.alunos, 1, 100000);
    if (acerto === null || alunos === null) throw new HttpError(400, 'Faltam o acerto (0 a 1) ou o número de alunos na questão ' + codigo + '.');
    limpas.set(codigo, { dificuldade: m.dificuldade, gabarito: m.gabarito, acerto, alunos: Math.trunc(alunos), discriminacao: num(m.discriminacao, -1, 1), regua: num(m.regua, -10, 10), erro: num(m.erro, 0, 10), escala, pontos: null, posicao: null });
  }
  const codigos = [...limpas.keys()];
  const { results: itens } = await env.DB.prepare(
    'SELECT i.id, i.codigo, i.situacao, i.versao_atual, v.dados FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual WHERE i.codigo IN (' + codigos.map(() => '?').join(',') + ')'
  ).bind(...codigos).all();
  const adm = await admUsuarioId(env);
  const ops = []; let novasVersoes = 0; const recusadas = [];
  for (const it of itens) {
    const m = limpas.get(it.codigo);
    const dados = JSON.parse(it.dados);
    // Segurança da ligação: o gabarito do banco tem de ser o que foi aplicado; descartada não recebe medida.
    if (it.situacao === 'descartado') { recusadas.push({ codigo: it.codigo, motivo: 'descartada' }); continue; }
    if (dados.gabarito !== m.gabarito) { recusadas.push({ codigo: it.codigo, motivo: 'gabarito do banco diferente do aplicado' }); continue; }
    ops.push(env.DB.prepare(
      'INSERT INTO item_medidas (item_id, dificuldade, acerto, alunos, discriminacao, regua, erro, origem, chave, escala, pontos, posicao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (item_id) DO UPDATE SET dificuldade = excluded.dificuldade, acerto = excluded.acerto, alunos = excluded.alunos, discriminacao = excluded.discriminacao, ' +
      "regua = excluded.regua, erro = excluded.erro, origem = excluded.origem, chave = excluded.chave, escala = excluded.escala, pontos = excluded.pontos, posicao = excluded.posicao, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
      .bind(it.id, m.dificuldade, m.acerto, m.alunos, m.discriminacao, m.regua, m.erro, origem, chaveDaMedida(dados), m.escala, m.pontos, m.posicao));
    // A dificuldade da questão passa a ser a medida (nova versão, como as correções do ADM), para filtros e provas.
    if (dados.dificuldade !== m.dificuldade) {
      dados.dificuldade = m.dificuldade; const nova = it.versao_atual + 1; novasVersoes++;
      ops.push(env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(it.id, nova, JSON.stringify(dados), adm),
        env.DB.prepare("UPDATE itens SET versao_atual = ?, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ?").bind(nova, it.id, it.versao_atual));
    }
  }
  for (let k = 0; k < ops.length; k += 50) await env.DB.batch(ops.slice(k, k + 50));
  const achados = new Set(itens.map(i => i.codigo));
  const naoAchadas = codigos.filter(c => !achados.has(c));
  const gravadas = itens.length - recusadas.length;
  await registrar(env, 'dificuldade_medida', { adm: sessao.email, origem, gravadas, novas_versoes: novasVersoes, recusadas, nao_achadas: naoAchadas }, adm);
  return { ok: true, gravadas, novas_versoes: novasVersoes, recusadas, nao_achadas: naoAchadas };
}
// As consultas que não dependem uma da outra vão juntas: em fila, cada questão aberta esperava por todas (16/12/2026).
// comRepetidas = false: a tela do ADM abre a questão na hora e pergunta pelas repetidas depois (comparar com o banco todo demora).
async function detalheCompleto(env, item, { comRepetidas = true, quem = null } = {}) {
  const { id, grupo_id, ...resumo } = item;
  const [autor, versao] = await Promise.all([
    env.DB.prepare('SELECT autor_id FROM itens WHERE id = ?').bind(item.id).first(),
    env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()
  ]);
  const [{ results: revisoes }, { results: versoes }, classificacao, { results: consertos }, inj] = await Promise.all([
    env.DB.prepare(
    'SELECT r.versao, r.decisao, r.motivo, r.criado_em, u.nome AS supervisor FROM revisoes r JOIN usuarios u ON u.id = r.supervisor_id WHERE r.item_id = ? ORDER BY r.id'
  ).bind(item.id).all(),
    env.DB.prepare(
    'SELECT v.versao, v.criado_em, u.nome AS autor, u.papel AS papel_autor, (v.autor_id <> ? AND u.papel <> \'professor\') AS pelo_supervisor, (v.autor_id <> ? AND u.papel = \'professor\') AS pelo_classificador FROM item_versoes v JOIN usuarios u ON u.id = v.autor_id WHERE v.item_id = ? ORDER BY v.versao'
  ).bind(autor.autor_id, autor.autor_id, item.id).all(),
    classificacaoDe(env, item.id),
    env.DB.prepare(
    'SELECT c.id, c.motivo, c.situacao, c.resposta, c.criado_em, c.resolvido_em, u.nome AS solicitante FROM consertos c JOIN usuarios u ON u.id = c.solicitante_id WHERE c.item_id = ? ORDER BY c.id'
  ).bind(item.id).all(),
    injetarGrupo(env, grupo_id, JSON.parse(versao.dados))
  ]);
  const [repetidas, medida] = await Promise.all([
    comRepetidas && item.situacao !== 'descartado' ? repetidasDe(env, item.disciplina, inj.dados, item.id, { comDados: true, quem }).then(semId) : [],
    medidaDe(env, item.id, inj.dados)
  ]);
  return { ...resumo, dados: inj.dados, grupo: inj.grupo, repetidas, revisoes, versoes, consertos, classificacao, autor_id: autor.autor_id, medida };
}

async function rotasAdmItens(request, env, path, sessao) {
  if (path === '/api/adm/consertos' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT c.id, c.motivo, c.criado_em, i.codigo, i.disciplina, u.nome AS solicitante FROM consertos c " +
      "JOIN itens i ON i.id = c.item_id JOIN usuarios u ON u.id = c.solicitante_id WHERE c.situacao = 'pendente' ORDER BY c.id"
    ).all();
    return { ok: true, consertos: results };
  }
  const recusa = path.match(/^\/api\/adm\/consertos\/(\d+)\/recusar$/);
  if (recusa && request.method === 'POST') {
    const body = await readJson(request);
    const resposta = String(body.resposta ?? '').trim();
    if (resposta.length < 3 || resposta.length > 2000) throw new HttpError(400, 'Explique ao Supervisor por que o conserto não será feito.');
    const c = await env.DB.prepare(
      "UPDATE consertos SET situacao = 'recusado', resposta = ?, resolvido_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'pendente' RETURNING item_id, solicitante_id"
    ).bind(resposta, Number(recusa[1])).first();
    if (!c) throw new HttpError(409, 'Este pedido já foi resolvido.');
    await registrar(env, 'conserto_recusado', { adm: sessao.email, conserto: Number(recusa[1]) });
    const sup = await env.DB.prepare('SELECT u.email, i.codigo FROM usuarios u, itens i WHERE u.id = ? AND i.id = ?').bind(c.solicitante_id, c.item_id).first();
    if (sup) avisar(env, sup.email, 'ATLAS: pedido de conserto da questão ' + sup.codigo + ' não atendido',
      'O administrador respondeu ao seu pedido de conserto da questão ' + sup.codigo + ':\n\n' + resposta + '\n\n' + LINK_ATLAS);
    return { ok: true };
  }

  // Navegar pelo banco inteiro (aba Questões → Navegar): qualquer disciplina, professor e situação.
  if (path === '/api/adm/banco' && request.method === 'GET') {
    const sp = new URL(request.url).searchParams;
    const filtros = [], args = [];
    const sit = sp.get('situacao') || 'aprovado';
    if (sit !== 'todas') {
      if (!['aprovado', 'analise', 'ajustes', 'descartado'].includes(sit)) throw new HttpError(400, 'Situação inválida.');
      filtros.push('i.situacao = ?'); args.push(sit);
    }
    const disc = (sp.get('disciplina') || '').trim().slice(0, 60);
    // Desde 05/12/2026 a disciplina deixou de ser obrigatória (era de 28/11): a lista é paginada, então abre em todo o banco.
    // Professores, assuntos e subtemas continuam só depois da disciplina (a tela os mantém desligados até lá).
    if (disc) { filtros.push('i.disciplina = ?'); args.push(disc); }
    const prof = Number(sp.get('professor') || 0);
    if (Number.isInteger(prof) && prof > 0) { filtros.push('i.autor_id = ?'); args.push(prof); }
    const etapa = sp.get('etapa');
    if (etapa === 'em' || etapa === 'ef2') { filtros.push("json_extract(v.dados, '$.etapa') = ?"); args.push(etapa); }
    for (const campo of ['assunto', 'subtema', 'dificuldade', 'origem', 'bloom']) {
      const v = (sp.get(campo) || '').trim();
      if (v) { filtros.push((campo === 'dificuldade' ? SQL_DIFICULDADE_MEDIDA : "json_extract(v.dados, '$." + campo + "')") + ' = ?'); args.push(v.slice(0, 200)); }
    }
    const q = (sp.get('q') || '').trim().slice(0, 100);
    if (q) {
      const like = '%' + q.replace(/[%_]/g, '') + '%';
      filtros.push("(i.codigo = ? OR json_extract(v.dados, '$.comando') LIKE ? OR json_extract(v.dados, '$.texto-base') LIKE ? OR json_extract(v.dados, '$.subtema') LIKE ? OR EXISTS (SELECT 1 FROM json_each(v.dados, '$.tags') jt WHERE jt.value LIKE ?))");
      args.push(q.toUpperCase(), like, like, like, like.toLocaleLowerCase('pt-BR'));
    }
    // Paginado (04/12/2026): a tela mostra uma questão por vez, então o servidor entrega só uma página de códigos
    // (50 por vez, o D1 aceita no máximo 100 parâmetros por consulta), o total real e o resumo já contado no banco.
    const POR_PAGINA = 50;
    const onde = filtros.length ? 'WHERE ' + filtros.join(' AND ') + ' ' : '';
    const doBanco = "FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual LEFT JOIN item_medidas md ON md.item_id = i.id " + onde;
    const total = Number((await env.DB.prepare('SELECT COUNT(*) AS n ' + doBanco).bind(...args).first())?.n || 0);
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const pagina = Math.min(paginas, Math.max(1, Math.trunc(Number(sp.get('pagina'))) || 1));
    const { results } = await env.DB.prepare(
      "SELECT i.id, i.codigo, i.situacao, i.disciplina, i.versao_atual, u.nome AS autor, " +
      "json_extract(v.dados, '$.assunto') AS assunto, json_extract(v.dados, '$.subtema') AS subtema, " + SQL_DIFICULDADE_MEDIDA + " AS dificuldade, " +
      "json_extract(v.dados, '$.bloom') AS bloom, json_extract(v.dados, '$.origem') AS origem, json_extract(v.dados, '$.fonte') AS fonte, json_extract(v.dados, '$.etapa') AS etapa, " +
      "(SELECT g.codigo FROM grupos g WHERE g.id = i.grupo_id) AS grupo, " +
      // 16/12/2026: o começo do comando aparece na lista da tela larga (só 300 letras, para não pesar).
      "substr(json_extract(v.dados, '$.comando'), 1, 300) AS inicio " +
      "FROM itens i JOIN usuarios u ON u.id = i.autor_id JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      onde + "ORDER BY i.disciplina COLLATE NOCASE, assunto COLLATE NOCASE, i.codigo LIMIT " + POR_PAGINA + " OFFSET " + ((pagina - 1) * POR_PAGINA)
    ).bind(...args).all();
    // Resumo da lista inteira (não só da página): situação e quantas questões há em cada disciplina.
    const contar = async (expr, limite) => (await env.DB.prepare(
      'SELECT ' + expr + ' AS v, COUNT(*) AS n ' + doBanco + 'GROUP BY v ORDER BY n DESC' + (limite ? ' LIMIT ' + limite : '')
    ).bind(...args).all()).results.map(r => [r.v, Number(r.n)]);
    // so_pagina=1: a tela só virou de página (setas / número), então não refaz resumo nem listas de filtros.
    const soPagina = sp.get('so_pagina') === '1';
    const resumo = total && !soPagina ? {
      situacao: await contar('i.situacao'),
      disciplina: await contar("COALESCE(NULLIF(i.disciplina, ''), 'Sem disciplina')")   // 19/12/2026: no lugar de dificuldade e assuntos (pedido do Marinho)
    } : { situacao: [], disciplina: [] };
    // Histórico de uso só das questões desta página.
    const ids = results.map(r => r.id);
    const { results: usosR } = ids.length ? await env.DB.prepare(
      "SELECT si.item_id, s.id, s.serie, s.tipo, s.ano, s.situacao FROM selecao_itens si JOIN selecoes s ON s.id = si.selecao_id WHERE s.situacao IN ('enviada','aplicada') AND si.item_id IN (" + ids.map(() => '?').join(',') + ')'
    ).bind(...ids).all() : { results: [] };
    const usos = new Map();
    for (const u of usosR) { if (!usos.has(u.item_id)) usos.set(u.item_id, []); usos.get(u.item_id).push({ selecao: u.id, serie: u.serie, tipo: u.tipo, ano: u.ano, situacao: u.situacao }); }
    const { results: professores } = soPagina || !disc ? { results: [] } : await env.DB.prepare(
      "SELECT DISTINCT u.id, u.nome FROM itens i JOIN usuarios u ON u.id = i.autor_id " + (disc ? 'WHERE i.disciplina = ? ' : '') + "ORDER BY u.nome COLLATE NOCASE"
    ).bind(...(disc ? [disc] : [])).all();
    const { results: assuntos } = soPagina || !disc ? { results: [] } : await env.DB.prepare(
      "SELECT DISTINCT json_extract(v.dados, '$.assunto') AS a FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      (disc ? 'WHERE i.disciplina = ? ' : '') + "ORDER BY a COLLATE NOCASE"
    ).bind(...(disc ? [disc] : [])).all();
    const assuntoSel = (sp.get('assunto') || '').trim().slice(0, 200);
    const { results: subtemas } = !soPagina && disc && assuntoSel ? await env.DB.prepare(
      "SELECT DISTINCT json_extract(v.dados, '$.subtema') AS s FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      "WHERE i.disciplina = ? AND json_extract(v.dados, '$.assunto') = ? ORDER BY s COLLATE NOCASE"
    ).bind(disc, assuntoSel).all() : { results: [] };
    return {
      ok: true, total, pagina, paginas, por_pagina: POR_PAGINA, so_pagina: soPagina, resumo, subtemas: subtemas.map(x => x.s).filter(Boolean),
      itens: results.map(({ id, ...r }) => ({ ...r, usos: usos.get(id) || [] })),
      disciplinas: [...DISCIPLINAS, SEM_DISCIPLINA], professores, assuntos: assuntos.map(x => x.a).filter(Boolean)
    };
  }

  // Questões sem disciplina (digitador escolheu "Não sei" ou o supervisor devolveu): o ADM define.
  if (path === '/api/adm/sem-disciplina' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT i.codigo, i.criado_em, i.atualizado_em, u.nome AS autor, CASE WHEN u.papel = 'adm' THEN 'adm' WHEN u.digitador = 1 THEN 'digitador' ELSE 'professor' END AS autor_tipo, " +
      "(SELECT json_extract(e.detalhe, '$.disciplina_anterior') FROM eventos e WHERE e.item_id = i.id AND e.acao = 'devolvida_adm' ORDER BY e.id DESC LIMIT 1) AS devolvida_de, " +
      "(SELECT uu.nome FROM eventos e JOIN usuarios uu ON uu.id = e.usuario_id WHERE e.item_id = i.id AND e.acao = 'devolvida_adm' ORDER BY e.id DESC LIMIT 1) AS devolvida_por, " +
      "(SELECT uu.papel FROM eventos e JOIN usuarios uu ON uu.id = e.usuario_id WHERE e.item_id = i.id AND e.acao = 'devolvida_adm' ORDER BY e.id DESC LIMIT 1) AS devolvida_papel, " +
      "(SELECT json_extract(e.detalhe, '$.sugestao') FROM eventos e WHERE e.item_id = i.id AND e.acao = 'devolvida_adm' ORDER BY e.id DESC LIMIT 1) AS sugestao, " +
      "(SELECT json_group_array(DISTINCT json_extract(e.detalhe, '$.disciplina_anterior')) FROM eventos e WHERE e.item_id = i.id AND e.acao = 'devolvida_adm') AS recusadas, " +
      "substr(json_extract(v.dados, '$.comando'), 1, 400) AS comando " +
      "FROM itens i JOIN usuarios u ON u.id = i.autor_id JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      "WHERE i.disciplina = ? AND i.situacao = 'analise' ORDER BY i.atualizado_em ASC, i.id ASC LIMIT 500"
    ).bind(SEM_DISCIPLINA).all();
    return { ok: true, itens: results.map(r => ({ ...r, recusadas: JSON.parse(r.recusadas || '[]').filter(Boolean) })), disciplinas: DISCIPLINAS };
  }
  // Questão do ENEM tirada do PDF original (12/12/2026, decisão do Marinho): quando o ADM confirma que é a mesma
  // que já está no banco, a do banco é que muda. Fica o código (provas e seleções guardam a versão congelada);
  // texto, gabarito, competência e habilidade passam a ser os da nova; a catalogação antiga sai e a questão volta
  // para a conferência (o professor cataloga de novo). A versão antiga fica no histórico.
  const substituir = path.match(/^\/api\/adm\/itens\/([A-Z]\d{7})\/substituir$/);
  if (substituir && request.method === 'POST') {
    const item = await itemPorCodigo(env, substituir[1]);
    if (item.situacao === 'descartado') throw new HttpError(409, 'A questão do banco foi descartada: envie a nova como questão nova.');
    const grupo = await env.DB.prepare('SELECT grupo_id FROM itens WHERE id = ?').bind(item.id).first();
    if (grupo && grupo.grupo_id) throw new HttpError(409, 'A questão do banco faz parte de um grupo (texto compartilhado): troque à mão.');
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    if (Number(body.versao) !== item.versao_atual) throw new HttpError(409, 'A questão do banco mudou desde que você a abriu. Abra de novo.');
    const disciplina = limparDisciplina(body.disciplina || item.disciplina);
    const entrada = { ...(body.dados || {}) };
    for (const k of ['assunto', 'subtema', 'nivel4', 'nivel5', 'dificuldade', 'fonte']) entrada[k] = '';
    entrada.bloom = bloomDoLote(entrada.bloom, 'adm');
    entrada.origem = entrada.origem === 'enem' ? 'enem' : 'acervo'; entrada.tags = [];
    if (!entrada.etapa) entrada.etapa = 'em';
    const dados = await validarDadosComImagens(env, entrada, { importacao: true });
    const dadosObj = JSON.parse(dados);
    const adm = await admUsuarioId(env);
    const nova = item.versao_atual + 1;
    const r = await env.DB.prepare(
      "UPDATE itens SET disciplina = ?, situacao = 'analise', versao_atual = ?, assinatura = ?, busca = ?, suspeita_id = NULL, suspeita = NULL, " +
      "atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ? RETURNING id"
    ).bind(disciplina, nova, await assinaturaDe(dadosObj), buscaDe(dadosObj), item.id, item.versao_atual).first();
    if (!r) throw new HttpError(409, 'A questão do banco acabou de mudar. Abra de novo.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, dados, adm),
      env.DB.prepare('DELETE FROM item_medidas WHERE item_id = ?').bind(item.id),
      env.DB.prepare('DELETE FROM conferencias WHERE item_id = ?').bind(item.id),
      env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(item.id),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_substituido', ?, ?)")
        .bind(adm, item.id, JSON.stringify({ adm: sessao.email, codigo: item.codigo, versao_antiga: item.versao_atual, situacao_antiga: item.situacao, disciplina_antiga: item.disciplina, lote: String(body.lote || '').slice(0, 120) }))
    ]);
    return { ok: true, item: { codigo: item.codigo, disciplina, situacao: 'analise', versao: nova } };
  }
  const definir = path.match(/^\/api\/adm\/itens\/([A-Z]\d{7})\/disciplina$/);
  if (definir && request.method === 'POST') {
    const item = await itemPorCodigo(env, definir[1]);
    const body = await readJson(request);
    const disciplina = limparDisciplina(body.disciplina);
    if (item.disciplina !== SEM_DISCIPLINA || item.situacao !== 'analise') throw new HttpError(409, 'Esta questão já tem disciplina.');
    if ((await disciplinasRecusadas(env, item.id)).includes(disciplina)) throw new HttpError(409, disciplina + ' já devolveu esta questão (não é da disciplina). Escolha outra.');
    // 17/12/2026: a questão devolvida vai para a disciplina nova sem o assunto da antiga (e o que depende dele).
    const atual = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
    const daDisciplina = ['assunto', 'subtema', 'nivel4', 'nivel5', 'competencia', 'habilidade'].filter(k => atual[k]);
    const nova = item.versao_atual + (daDisciplina.length ? 1 : 0);
    const alterado = await env.DB.prepare(
      "UPDATE itens SET disciplina = ?, assinatura = NULL, suspeita_id = NULL, suspeita = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND disciplina = ? AND situacao = 'analise' AND versao_atual = ? RETURNING id"
    ).bind(disciplina, item.id, SEM_DISCIPLINA, item.versao_atual).first();
    if (!alterado) throw new HttpError(409, 'Esta questão acabou de ser alterada.');
    if (daDisciplina.length) {
      for (const k of daDisciplina) atual[k] = '';
      await env.DB.batch([   // primeiro a versão, depois o ponteiro: nunca fica apontando para versão que não existe
        env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, JSON.stringify(atual), await admUsuarioId(env)),
        env.DB.prepare('UPDATE itens SET versao_atual = ? WHERE id = ? AND versao_atual = ?').bind(nova, item.id, item.versao_atual)
      ]);
    }
    await env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'disciplina_definida', ?, ?)")
      .bind(await admUsuarioId(env), item.id, JSON.stringify({ adm: sessao.email, codigo: item.codigo, disciplina })).run();
    return { ok: true, item: { codigo: item.codigo, disciplina } };
  }

  const m = path.match(/^\/api\/adm\/itens\/([A-Z]\d{7})(\/desfazer-descarte|\/repetidas|\/nao-repetida)?$/);
  if (!m) return null;
  const item = await itemPorCodigo(env, m[1]);

  // "Não é repetida" pelo ADM (20/12/2026): mesma regra do Supervisor (dupla gravada, suspeita recalculada), sem a trava de disciplina.
  if (m[2] === '/nao-repetida') {
    if (request.method !== 'POST') throw new HttpError(404, 'Rota indisponível.');
    const body = await readJson(request);
    const outra = await itemPorCodigo(env, String(body.outra || ''));
    if (outra.id === item.id) throw new HttpError(400, 'A outra questão é a mesma questão.');
    const [a, b] = item.id < outra.id ? [item.id, outra.id] : [outra.id, item.id];
    const quem = await admUsuarioId(env);
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO repetidas_ignoradas (a_id, b_id, usuario_id) VALUES (?, ?, ?)').bind(a, b, quem),
      env.DB.prepare('UPDATE itens SET assinatura = NULL WHERE id IN (?, ?)').bind(a, b),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'repetida_ignorada', ?, ?)")
        .bind(quem, item.id, JSON.stringify({ codigo: item.codigo, outra: outra.codigo, adm: sessao.email }))
    ]);
    await preencherIndices(env, item.disciplina);
    if (outra.disciplina && outra.disciplina !== item.disciplina) await preencherIndices(env, outra.disciplina);
    return { ok: true };
  }

  if (m[2] === '/repetidas') {
    if (request.method !== 'GET') throw new HttpError(404, 'Rota indisponível.');
    if (item.situacao === 'descartado') return { ok: true, repetidas: [] };
    const v = await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first();
    const inj = await injetarGrupo(env, item.grupo_id, JSON.parse(v.dados));
    return { ok: true, repetidas: semId(await repetidasDe(env, item.disciplina, inj.dados, item.id)) };
  }
  if (!m[2] && request.method === 'GET') {
    const semRepetidas = new URL(request.url).searchParams.get('repetidas') === 'depois';
    const [det, descartadoEm, ret, origem] = await Promise.all([
      detalheCompleto(env, item, { comRepetidas: !semRepetidas, quem: VE_COMO_ADM }),
      item.situacao === 'descartado' ? dataDescarte(env, item.id) : null,
      env.DB.prepare('SELECT retirada_id FROM itens WHERE id = ?').bind(item.id).first(),
      // 19/12/2026: onde a questão está na prova de origem (registro interno; só as enviadas pelos lotes têm).
      env.DB.prepare('SELECT prova, numero, pagina, caminho FROM item_origem WHERE item_id = ?').bind(item.id).first().catch(() => null)
    ]);
    return { ok: true, item: { ...det, descartado_em: descartadoEm, origem_prova: origem || null,
      retirada: !!ret?.retirada_id,
      pode_desfazer: !!descartadoEm && diasDesde(descartadoEm) <= DIAS_DESFAZER_DESCARTE && !ret?.retirada_id,
      prazo_dias: DIAS_DESFAZER_DESCARTE } };
  }

  // Excluir de vez (28/11/2026, decisão do Marinho): bloqueia se a questão já está numa seleção finalizada,
  // numa prova enviada ao Diagramador ou aplicada; em rascunho de supervisor, sai do rascunho. Questão de grupo
  // (texto-base compartilhado) só sai com o grupo inteiro ("grupo_inteiro": true). As versões ficam no evento.
  if (!m[2] && request.method === 'DELETE') {
    const body = await readJson(request);
    if (body.confirmo_exclusao !== true) throw new HttpError(400, 'Confirme que entende que a exclusão não pode ser desfeita.');
    if (String(body.codigo_confirmacao || '').trim().toUpperCase() !== item.codigo) throw new HttpError(400, 'O código digitado não confere com o da questão.');
    const linha = await env.DB.prepare('SELECT grupo_id, retirada_id, autor_id FROM itens WHERE id = ?').bind(item.id).first();
    const grupoId = linha?.grupo_id || null;
    if (grupoId && body.grupo_inteiro !== true) throw new HttpError(409, 'Esta questão faz parte de um grupo (texto-base compartilhado). Excluir só uma parte deixaria o grupo incompleto: use "Excluir o grupo inteiro".');
    const alvos = grupoId
      ? (await env.DB.prepare('SELECT id, codigo, disciplina, situacao, retirada_id, autor_id FROM itens WHERE grupo_id = ? ORDER BY ordem_grupo, id').bind(grupoId).all()).results
      : [{ id: item.id, codigo: item.codigo, disciplina: item.disciplina, situacao: item.situacao, retirada_id: linha?.retirada_id, autor_id: linha?.autor_id }];
    const travas = [], rascunhos = new Set();
    for (const a of alvos) {
      const { results: usos } = await env.DB.prepare(
        'SELECT s.id, s.situacao, s.serie, s.tipo, s.ano, p.situacao AS prova_situacao FROM selecao_itens si JOIN selecoes s ON s.id = si.selecao_id ' +
        'LEFT JOIN provas p ON p.id = s.prova_id WHERE si.item_id = ?').bind(a.id).all();
      for (const u of usos) {
        if (u.situacao !== 'rascunho' || ['enviada', 'aplicada'].includes(u.prova_situacao)) travas.push({ ...u, codigo: a.codigo });
        else rascunhos.add(u.id);
      }
    }
    if (travas.length) {
      const onde = travas.map(u => (grupoId ? u.codigo + ' na ' : '') + 'seleção #' + u.id + ' (' + u.serie + 'ª ' + u.tipo + ' ' + u.ano + ', ' + (u.situacao === 'aplicada' || u.prova_situacao === 'aplicada' ? 'aplicada' : u.prova_situacao === 'enviada' ? 'enviada ao Diagramador' : 'finalizada') + ')').join('; ');
      throw new HttpError(409, (grupoId ? 'Este grupo já está em uso e não pode ser excluído: ' : 'Esta questão já está em uso e não pode ser excluída: ') + onde + '.');
    }
    const admId = await admUsuarioId(env);
    const ops = [];
    for (const a of alvos) {
      const { results: versoes } = await env.DB.prepare('SELECT versao, dados, autor_id, criado_em FROM item_versoes WHERE item_id = ? ORDER BY versao').bind(a.id).all();
      const id = a.id;
      ops.push(
        env.DB.prepare('DELETE FROM avaliacao_mensagens WHERE pedido_id IN (SELECT id FROM avaliacao_pedidos WHERE item_id = ?)').bind(id),
        env.DB.prepare('DELETE FROM avaliacao_pedidos WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM avaliacao_visualizacoes WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM avaliacao_votos WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM selecao_itens WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(id),
        env.DB.prepare('UPDATE eventos SET item_id = NULL WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM revisoes WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM consertos WHERE item_id = ?').bind(id),
        env.DB.prepare('DELETE FROM item_versoes WHERE item_id = ?').bind(id),
        ...opsEsquecerRepetidas(env, id),
        env.DB.prepare('DELETE FROM itens WHERE id = ?').bind(id),
        env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'questao_excluida', ?)").bind(admId,
          JSON.stringify({ adm: sessao.email, codigo: a.codigo, disciplina: a.disciplina, situacao: a.situacao, autor_id: a.autor_id, retirada: a.retirada_id || null, rascunhos: [...rascunhos], grupo: grupoId ? item.grupo_codigo || grupoId : null, versoes }))
      );
    }
    if (grupoId) {
      const g = await env.DB.prepare('SELECT codigo FROM grupos WHERE id = ?').bind(grupoId).first();
      const { results: gv } = await env.DB.prepare('SELECT versao, dados, criado_em FROM grupo_versoes WHERE grupo_id = ? ORDER BY versao').bind(grupoId).all();
      ops.push(
        env.DB.prepare('DELETE FROM grupo_versoes WHERE grupo_id = ?').bind(grupoId),
        env.DB.prepare('DELETE FROM grupos WHERE id = ?').bind(grupoId),
        env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'grupo_excluido', ?)").bind(admId, JSON.stringify({ adm: sessao.email, grupo: g?.codigo || null, questoes: alvos.map(a => a.codigo), versoes: gv }))
      );
    }
    await env.DB.batch(ops);
    return { ok: true, codigo: item.codigo, codigos: alvos.map(a => a.codigo), grupo: !!grupoId, rascunhos: [...rascunhos] };
  }

  if (m[2] && request.method === 'POST') {
    if (item.situacao !== 'descartado') throw new HttpError(409, 'Esta questão não está descartada.');
    if ((await env.DB.prepare('SELECT retirada_id FROM itens WHERE id = ?').bind(item.id).first())?.retirada_id) throw new HttpError(409, 'Esta questão foi retirada junto com as do professor desligado. Para devolvê-la, use "Questões retiradas" em Professores e disciplinas.');
    const descartadoEm = await dataDescarte(env, item.id);
    if (!descartadoEm || diasDesde(descartadoEm) > DIAS_DESFAZER_DESCARTE) {
      throw new HttpError(409, 'O prazo de ' + DIAS_DESFAZER_DESCARTE + ' dias para desfazer este descarte já terminou.');
    }
    const alterado = await env.DB.prepare(
      "UPDATE itens SET situacao = 'analise', repetida_de_id = NULL, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'descartado' RETURNING id"
    ).bind(item.id).first();
    if (!alterado) throw new HttpError(409, 'Esta questão acabou de ser alterada.');
    const admId = await admUsuarioId(env);
    await env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'descarte_desfeito', ?, ?)")
      .bind(admId, item.id, JSON.stringify({ adm: sessao.email, codigo: item.codigo })).run();
    const sup = await supervisorDaDisciplina(env, item.disciplina);
    if (sup) avisar(env, sup.email, 'ATLAS: questão ' + item.codigo + ' voltou para análise',
      'O administrador desfez o descarte da questão ' + item.codigo + '. Ela voltou para a sua fila de análise.\n\n' + LINK_ATLAS);
    return { ok: true, item: { codigo: item.codigo, situacao: 'analise' } };
  }

  // Correção pelo ADM de questão aprovada (nova versão; continua aprovada).
  if (!m[2] && request.method === 'PUT') {
    // Banco de questões (28/11/2026): o ADM edita em qualquer situação, até descartadas. "aprovar: true" =
    // "Salvar e aprovar" (volta ao banco como aprovada, com código definitivo); sem ele a situação não muda.
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    if (body.versao !== item.versao_atual) throw new HttpError(409, 'A questão mudou desde que você a abriu. Busque de novo.');
    if ((await env.DB.prepare('SELECT retirada_id FROM itens WHERE id = ?').bind(item.id).first())?.retirada_id) throw new HttpError(409, 'Esta questão foi retirada junto com as do professor desligado. Para mexer nela, devolva-a em "Questões retiradas".');
    const aprovar = body.aprovar === true && item.situacao !== 'aprovado';
    // Questão do acervo que ainda não foi classificada (o professor/supervisor faz isso) pode ser corrigida pelo ADM sem
    // classificação, como o Supervisor já pode (30/11/2026: normalizar referências). Para APROVAR, a classificação continua exigida.
    const atualAdm = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
    await travarDificuldade(env, item.id, body.dados);   // nem o ADM muda pela tela: só a calibragem
    const grp = await gravacaoDoGrupo(env, item, await validarDadosComImagens(env, body.dados, { importacao: !aprovar && !classificacaoCompleta(atualAdm), semGabarito: !aprovar }), await admUsuarioId(env), 'adm', body.grupo_versao);
    const dados = grp.dados;
    if (aprovar) {
      if (item.disciplina === SEM_DISCIPLINA) throw new HttpError(409, 'Defina a disciplina da questão antes de aprovar.');
      const dv = JSON.parse(dados);
      if (!classificacaoCompleta(dv)) throw new HttpError(409, 'Para aprovar, complete a classificação: assunto e nível cognitivo (Bloom).');
      if (!['A', 'B', 'C', 'D', 'E'].includes(dv.gabarito)) throw new HttpError(409, 'Para aprovar, marque o gabarito.');
    }
    const consertoId = body.conserto_id === undefined || body.conserto_id === null ? null : Number(body.conserto_id);
    let conserto = null;
    if (consertoId !== null) {
      conserto = await env.DB.prepare("SELECT id, solicitante_id FROM consertos WHERE id = ? AND item_id = ? AND situacao = 'pendente'").bind(consertoId, item.id).first();
      if (!conserto) throw new HttpError(409, 'Pedido de conserto não encontrado ou já resolvido.');
    }
    const admId = await admUsuarioId(env);
    const nova = item.versao_atual + 1;
    const situacaoFinal = aprovar ? 'aprovado' : item.situacao;
    let codigoFinal = item.codigo;
    if (aprovar && item.codigo[0] === LETRA_PROVISORIA) {
      codigoFinal = LETRA_DISCIPLINA[item.disciplina] + item.codigo.slice(1);
      if (await env.DB.prepare('SELECT 1 AS x FROM itens WHERE codigo = ?').bind(codigoFinal).first()) codigoFinal = await sortearCodigoLivre(env, item.disciplina);
    }
    const ops = [
      ...grp.ops,
      env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, dados, admId),
      env.DB.prepare("UPDATE itens SET versao_atual = ?, situacao = ?, codigo = ?, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ? AND situacao = ?")
        .bind(nova, situacaoFinal, codigoFinal, item.id, item.versao_atual, item.situacao),
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_corrigido_adm', ?, ?)")
        .bind(admId, item.id, JSON.stringify({ adm: sessao.email, codigo: codigoFinal, versao: nova, conserto: consertoId, situacao_antes: item.situacao, aprovou: aprovar }))
    ];
    if (aprovar) {
      ops.push(env.DB.prepare("INSERT INTO revisoes (item_id, versao, supervisor_id, decisao, motivo) VALUES (?, ?, ?, 'aprovar', 'Aprovada pela Administração')").bind(item.id, nova, admId));
      ops.push(env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(item.id));
      if (codigoFinal !== item.codigo) ops.push(env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'codigo_definitivo', ?, ?)").bind(admId, item.id, JSON.stringify({ anterior: item.codigo, codigo: codigoFinal })));
    }
    if (conserto) ops.push(env.DB.prepare("UPDATE consertos SET situacao = 'feito', resolvido_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'pendente'").bind(conserto.id));
    try { await env.DB.batch(ops); }
    catch (error) {
      if (/UNIQUE|PRIMARY/i.test(String(error && error.message))) throw new HttpError(409, 'A questão acabou de ser alterada. Busque de novo.');
      throw error;
    }
    if (conserto) {
      const sup = await env.DB.prepare('SELECT email FROM usuarios WHERE id = ?').bind(conserto.solicitante_id).first();
      if (sup) avisar(env, sup.email, 'ATLAS: conserto da questão ' + item.codigo + ' realizado',
        'O administrador fez o conserto que você pediu na questão ' + item.codigo + ' (agora na versão ' + nova + ').\n\n' + LINK_ATLAS);
    }
    if (aprovar && item.autor_tipo === 'professor') {
      const autorInfo = await emailDoAutor(env, item.id);
      avisar(env, autorInfo.email, 'ATLAS: a questão ' + codigoFinal + ' foi aprovada', 'Olá, ' + (autorInfo.nome || 'professor(a)') + '.\n\nA sua questão ' + codigoFinal + ' foi aprovada pela Administração.\n\n' + LINK_ATLAS);
    }
    return { ok: true, item: { codigo: codigoFinal, situacao: situacaoFinal, versao: nova } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

// ---------- BQI: seleções de questões para provas ----------
// A série (1ª–3ª) e o tipo (REG/MED) pertencem à seleção, não à questão.
// Regra de uso: a questão não volta ao mesmo par série/tipo no mesmo ano e acompanha a turma
// nos anos seguintes (aplicada na 1ª série em X não é oferecida à 2ª em X+1 nem à 3ª em X+2, mesmo tipo).
// "Aplicada" só quando o ADM marca a prova como enviada aos alunos.
const SERIES_SELECAO = [1, 2, 3];
const TIPOS_SELECAO = ['REG', 'MED', 'MIL'];
const MAX_ITENS_SELECAO = 200;
const NOME_SERIE = s => s + 'ª série';

function anoAtualSP() {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date()));
}
// Use com .bind(..., tipo, ano, serie, ano).
const SQL_ITEM_BLOQUEADO =
  "EXISTS (SELECT 1 FROM selecao_itens bi JOIN selecoes bs ON bs.id = bi.selecao_id " +
  "WHERE bi.item_id = i.id AND bs.situacao = 'aplicada' AND bs.tipo = ? AND bs.ano <= ? AND (bs.serie - bs.ano) = (? - ?))";

// Questão de grupo só entra quando todas as questões do grupo (fora as descartadas) estão aprovadas
// e nenhuma delas já foi usada para a turma. Use com .bind(..., tipo, ano, serie, ano).
const SQL_GRUPO_DISPONIVEL =
  "(i.grupo_id IS NULL OR (NOT EXISTS (SELECT 1 FROM itens g2 WHERE g2.grupo_id = i.grupo_id AND g2.situacao NOT IN ('aprovado','descartado')) " +
  "AND NOT EXISTS (SELECT 1 FROM itens g3 WHERE g3.grupo_id = i.grupo_id AND g3.situacao = 'aprovado' AND " +
  SQL_ITEM_BLOQUEADO.replace('bi.item_id = i.id', 'bi.item_id = g3.id') + ")))";

const SQL_ITEM_BANCO =
  "SELECT i.id, i.codigo, i.versao_atual, u.nome AS autor, " +
  "json_extract(v.dados, '$.assunto') AS assunto, json_extract(v.dados, '$.subtema') AS subtema, " +
  "" + SQL_DIFICULDADE_MEDIDA + " AS dificuldade, json_extract(v.dados, '$.origem') AS origem, " +
  "json_extract(v.dados, '$.fonte') AS fonte, json_extract(v.dados, '$.bloom') AS bloom, " +
  "json_extract(v.dados, '$.gabarito') AS gabarito, json_extract(v.dados, '$.tags') AS tags, substr(json_extract(v.dados, '$.comando'), 1, 800) AS comando, " +
  "i.grupo_id, i.ordem_grupo, (SELECT gg.codigo FROM grupos gg WHERE gg.id = i.grupo_id) AS grupo_codigo " +
  "FROM itens i JOIN usuarios u ON u.id = i.autor_id JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual ";

function validarSerieTipo(body) {
  const serie = Number(body.serie);
  const tipo = String(body.tipo || '').toUpperCase();
  if (!SERIES_SELECAO.includes(serie)) throw new HttpError(400, 'Escolha a série (1ª, 2ª ou 3ª).');
  if (!TIPOS_SELECAO.includes(tipo)) throw new HttpError(400, 'Escolha a turma (REG, MED ou MIL).');
  return { serie, tipo };
}
function validarTitulo(v) {
  const t = String(v ?? '').trim();
  if (t.length > 120) throw new HttpError(400, 'O título pode ter até 120 caracteres.');
  return t || null;
}

// Usos das questões da disciplina em seleções enviadas ou aplicadas (para mostrar ao Supervisor).
async function usosDaDisciplina(env, disciplina) {
  const { results } = await env.DB.prepare(
    "SELECT si.item_id, s.id, s.serie, s.tipo, s.ano, s.situacao FROM selecao_itens si JOIN selecoes s ON s.id = si.selecao_id " +
    "WHERE s.disciplina = ? AND s.situacao IN ('enviada','aplicada')"
  ).bind(disciplina).all();
  const mapa = new Map();
  for (const r of results) {
    if (!mapa.has(r.item_id)) mapa.set(r.item_id, []);
    mapa.get(r.item_id).push({ selecao: r.id, serie: r.serie, tipo: r.tipo, ano: r.ano, situacao: r.situacao });
  }
  return mapa;
}

async function selecaoDaDisciplina(env, id, disciplina) {
  const sel = await env.DB.prepare(
    "SELECT s.*, u.nome AS supervisor FROM selecoes s JOIN usuarios u ON u.id = s.supervisor_id WHERE s.id = ?"
  ).bind(Number(id)).first();
  if (!sel || (disciplina && sel.disciplina !== disciplina)) throw new HttpError(404, 'Seleção não encontrada.');
  return sel;
}

async function itensDaSelecao(env, sel, comDados) {
  const ano = anoAtualSP();
  const { results } = await env.DB.prepare(
    "SELECT i.id, i.codigo, i.versao_atual, i.situacao AS situacao_item, si.ordem, si.versao, si.grupo_versao, i.grupo_id, u.nome AS autor, " +
    "json_extract(v.dados, '$.assunto') AS assunto, json_extract(v.dados, '$.subtema') AS subtema, " +
    "" + SQL_DIFICULDADE_MEDIDA + " AS dificuldade, json_extract(v.dados, '$.origem') AS origem, " +
    "json_extract(v.dados, '$.bloom') AS bloom, json_extract(v.dados, '$.gabarito') AS gabarito, " +
    (comDados ? "v.dados AS dados, " : "substr(json_extract(v.dados, '$.comando'), 1, 800) AS comando, ") +
    "(" + SQL_ITEM_BLOQUEADO + " AND NOT EXISTS (SELECT 1 FROM selecao_itens pi WHERE pi.selecao_id = ? AND pi.item_id = i.id AND ? = 'aplicada')) AS bloqueado " +
    "FROM selecao_itens si JOIN itens i ON i.id = si.item_id JOIN usuarios u ON u.id = i.autor_id " +
    // Rascunho mostra a versão atual; enviada/aplicada mostra a versão congelada no envio.
    "JOIN item_versoes v ON v.item_id = i.id AND v.versao = CASE WHEN ? = 'rascunho' THEN i.versao_atual ELSE si.versao END " +
    "WHERE si.selecao_id = ? ORDER BY si.ordem"
  ).bind(sel.tipo, sel.ano || ano, sel.serie, sel.ano || ano, sel.id, sel.situacao, sel.situacao, sel.id).all();
  const out = [];
  for (const { id, dados, grupo_id, grupo_versao, ...r } of results) {
    const versaoGrupo = sel.situacao === 'rascunho' ? null : grupo_versao;
    const inj = grupo_id ? await injetarGrupo(env, grupo_id, comDados ? JSON.parse(dados) : {}, versaoGrupo) : { dados: comDados ? JSON.parse(dados) : null, grupo: null };
    out.push({ ...r, ...(comDados ? { dados: inj.dados } : {}), grupo: inj.grupo ? { codigo: inj.grupo.codigo, versao: inj.grupo.versao, versao_atual: inj.grupo.versao_atual } : null });
  }
  return out;
}

async function rotasSelecoesSupervisor(request, env, path, url, user) {
  if (!path.startsWith('/api/supervisor/selecoes') && path !== '/api/supervisor/banco') return null;
  const ano = anoAtualSP();

  // Banco: questões aprovadas da disciplina, do Ensino Médio, elegíveis para a série/tipo da seleção.
  if (path === '/api/supervisor/banco' && request.method === 'GET') {
    const sel = await selecaoDaDisciplina(env, url.searchParams.get('selecao'), user.disciplina);
    const filtros = []; const args = [user.disciplina, sel.tipo, ano, sel.serie, ano, sel.tipo, ano, sel.serie, ano];
    const f = (campo, nome) => { const v = (url.searchParams.get(nome) || '').trim(); if (v) { filtros.push((campo === 'dificuldade' ? SQL_DIFICULDADE_MEDIDA : "json_extract(v.dados, '$." + campo + "')") + ' = ?'); args.push(v.slice(0, 200)); } };
    f('assunto', 'assunto'); f('subtema', 'subtema'); f('nivel4', 'nivel4'); f('nivel5', 'nivel5'); f('dificuldade', 'dificuldade'); f('origem', 'origem'); f('bloom', 'bloom');
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    if (q) {
      filtros.push("(i.codigo = ? OR json_extract(v.dados, '$.comando') LIKE ? OR json_extract(v.dados, '$.texto-base') LIKE ? OR json_extract(v.dados, '$.subtema') LIKE ? OR EXISTS (SELECT 1 FROM json_each(v.dados, '$.tags') jt WHERE jt.value LIKE ?))");
      const like = '%' + q.replace(/[%_]/g, '') + '%';
      args.push(q.toUpperCase(), like, like, like, like.toLocaleLowerCase('pt-BR'));
    }
    const tag = (url.searchParams.get('tag') || '').replace(/^#+/, '').trim().toLocaleLowerCase('pt-BR').slice(0, 40);
    if (tag) { filtros.push("EXISTS (SELECT 1 FROM json_each(v.dados, '$.tags') jt WHERE jt.value = ?)"); args.push(tag); }
    const { results } = await env.DB.prepare(
      SQL_ITEM_BANCO + "WHERE i.disciplina = ? AND i.situacao = 'aprovado' AND json_extract(v.dados, '$.etapa') = 'em' AND NOT " + SQL_ITEM_BLOQUEADO +
      " AND " + SQL_GRUPO_DISPONIVEL +
      (filtros.length ? ' AND ' + filtros.join(' AND ') : '') + " ORDER BY assunto COLLATE NOCASE, i.codigo LIMIT 301"
    ).bind(...args).all();
    // Um grupo aparece inteiro: traz as questões irmãs que o filtro não pegou.
    const vistos = new Set(results.map(r => r.id));
    for (const gid of [...new Set(results.filter(r => r.grupo_id).map(r => r.grupo_id))].slice(0, 60)) {
      const { results: irmas } = await env.DB.prepare(SQL_ITEM_BANCO + "WHERE i.grupo_id = ? AND i.situacao = 'aprovado'").bind(gid).all();
      for (const r of irmas) if (!vistos.has(r.id)) { vistos.add(r.id); results.push(r); }
    }
    const totais = {};
    for (const r of results) if (r.grupo_id) totais[r.grupo_id] = (totais[r.grupo_id] || 0) + 1;
    const { results: assuntos } = await env.DB.prepare(
      "SELECT DISTINCT json_extract(v.dados, '$.assunto') AS a FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      "WHERE i.disciplina = ? AND i.situacao = 'aprovado' ORDER BY a COLLATE NOCASE"
    ).bind(user.disciplina).all();
    const usos = await usosDaDisciplina(env, user.disciplina);
    const itens = results.slice(0, 360).map(({ id, tags, grupo_id, ordem_grupo, grupo_codigo, ...r }) => ({ ...r, tags: tags ? JSON.parse(tags) : [], usos: usos.get(id) || [],
      grupo: grupo_id ? { codigo: grupo_codigo, ordem: ordem_grupo, total: totais[grupo_id] } : null }));
    const opcoesClassificacao = {};
    const niveis = ['assunto', 'subtema', 'nivel4', 'nivel5'];
    for (const [campo, chave] of [['subtema', 'subtemas'], ['nivel4', 'niveis4'], ['nivel5', 'niveis5']]) {
      const anteriores = niveis.slice(0, niveis.indexOf(campo));
      const condicoes = [];
      const valores = [user.disciplina];
      for (const anterior of anteriores) {
        const valor = (url.searchParams.get(anterior) || '').trim();
        if (valor) {
          condicoes.push("json_extract(v.dados, '$." + anterior + "') = ?");
          valores.push(valor.slice(0, 200));
        }
      }
      const { results: opcoes } = await env.DB.prepare(
        "SELECT DISTINCT json_extract(v.dados, '$." + campo + "') AS valor FROM itens i " +
        "JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
        "WHERE i.disciplina = ? AND i.situacao = 'aprovado' " +
        (condicoes.length ? 'AND ' + condicoes.join(' AND ') : '') +
        " ORDER BY valor COLLATE NOCASE"
      ).bind(...valores).all();
      opcoesClassificacao[chave] = opcoes.map(r => r.valor).filter(Boolean);
    }
    return { ok: true, itens, mais: results.length > 300, assuntos: assuntos.map(x => x.a).filter(Boolean), ...opcoesClassificacao };
  }

  if (path === '/api/supervisor/selecoes' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT s.id, s.serie, s.tipo, s.titulo, s.situacao, s.ano, s.motivo_devolucao, s.criado_em, s.atualizado_em, s.enviada_em, s.aplicada_em, s.prova_id, s.fase, s.avaliacao_prazo_em, s.liberada_em, " +
      "u.nome AS supervisor, (SELECT COUNT(*) FROM selecao_itens si WHERE si.selecao_id = s.id) AS total, " +
      "(SELECT COUNT(*) FROM avaliacao_pedidos pe WHERE pe.selecao_id = s.id AND pe.estado IN ('aberto','treplica')) AS pedidos_abertos " +
      "FROM selecoes s JOIN usuarios u ON u.id = s.supervisor_id WHERE s.disciplina = ? " +
      "ORDER BY CASE s.situacao WHEN 'rascunho' THEN 0 WHEN 'enviada' THEN 1 ELSE 2 END, s.id DESC LIMIT 300"
    ).bind(user.disciplina).all();
    const selecoes = [];
    for (const s of results) selecoes.push({ ...s, prova: await provaDaSelecao(env, { prova_id: s.prova_id, disciplina: user.disciplina }) });
    return { ok: true, disciplina: user.disciplina, ano, selecoes, provas: await provasAbertasDaDisciplina(env, user.disciplina) };
  }

  if (path === '/api/supervisor/selecoes' && request.method === 'POST') {
    const body = await readJson(request);
    const titulo = validarTitulo(body.titulo);
    // Seleção de uma prova do bimestre (fluxo atual): série e turma vêm da prova. Sem prova, vale o fluxo antigo (série + tipo).
    const prova = body.prova_id ? await provaParaNovaSelecao(env, user.disciplina, body.prova_id) : null;
    const { serie, tipo } = prova ? { serie: prova.serie, tipo: prova.tipo } : validarSerieTipo(body);
    // Reaproveitar: a seleção de origem é conferida antes de criar a nova (para não deixar rascunho pela metade).
    const origem = body.reaproveitar ? await env.DB.prepare('SELECT id FROM selecoes WHERE id = ? AND disciplina = ?').bind(Number(body.reaproveitar), user.disciplina).first() : null;
    if (body.reaproveitar && !origem) throw new HttpError(404, 'Seleção para reaproveitar não encontrada.');
    const row = await env.DB.prepare(
      'INSERT INTO selecoes (disciplina, supervisor_id, serie, tipo, titulo, prova_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id'
    ).bind(user.disciplina, user.id, serie, tipo, titulo, prova ? prova.id : null).first();
    if (prova) await ligarSelecao(env, prova.id, user.disciplina, row.id);
    await registrar(env, 'selecao_criada', { selecao: row.id, serie, tipo, prova: prova ? prova.id : null }, user.id);
    // Reaproveitar: começa com as questões de outra seleção do supervisor (as já aplicadas para a turma nova ficam de fora).
    let copiadas = 0, ignoradas = [];
    if (origem) {
      const { results: its } = await env.DB.prepare('SELECT i.codigo FROM selecao_itens si JOIN itens i ON i.id = si.item_id WHERE si.selecao_id = ? ORDER BY si.ordem').bind(origem.id).all();
      const sel = await selecaoDaDisciplina(env, row.id, user.disciplina);
      const r = await gravarItensSelecao(env, user, sel, { serie, tipo, titulo, codigos: its.map(i => i.codigo), tolerante: true });
      copiadas = r.total; ignoradas = r.ignoradas;
      await registrar(env, 'selecao_reaproveitada', { selecao: row.id, origem: origem.id, copiadas, ignoradas }, user.id);
    }
    return { ok: true, selecao: { id: row.id }, copiadas, ignoradas };
  }

  const m = path.match(/^\/api\/supervisor\/selecoes\/(\d+)(\/enviar)?$/);
  if (!m) throw new HttpError(404, 'Rota indisponível.');
  const sel = await selecaoDaDisciplina(env, m[1], user.disciplina);

  if (!m[2] && request.method === 'GET') {
    return { ok: true, ano, selecao: { ...sel, prova: await provaDaSelecao(env, sel), itens: await itensDaSelecao(env, sel, false), avaliacao: await resumoAvaliacao(env, sel) } };
  }

  if (sel.situacao !== 'rascunho') {
    throw new HttpError(409, sel.situacao === 'enviada' ? (sel.prova_id ? 'Esta seleção já foi finalizada.' : 'Esta seleção já foi enviada ao administrador.') : 'Esta seleção já foi aplicada.');
  }
  // Em avaliação pelos professores (etapa B): a seleção fica travada até todos aprovarem (ou o prazo acabar: etapa D).
  // Exceção (etapa C): com um pedido de mudança aguardando resposta, o supervisor pode alterar a seleção (PUT) para depois responder "ajustei".
  let ajustandoPedido = false;
  if (sel.fase === 'avaliacao') {
    const abertos = await env.DB.prepare("SELECT COUNT(*) AS n FROM avaliacao_pedidos WHERE selecao_id = ? AND estado IN ('aberto','treplica')").bind(sel.id).first();
    ajustandoPedido = !m[2] && request.method === 'PUT' && abertos.n > 0;
    if (!ajustandoPedido) throw new HttpError(409, 'Esta seleção está em avaliação pelos professores e não pode ser alterada agora.');
  }
  if (sel.fase === 'liberada' && !m[2]) throw new HttpError(409, 'Os professores já aprovaram esta seleção: clique em "Enviar para o diagramador".');

  if (!m[2] && request.method === 'DELETE') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM selecao_itens WHERE selecao_id = ?').bind(sel.id),
      env.DB.prepare("DELETE FROM selecoes WHERE id = ? AND situacao = 'rascunho'").bind(sel.id)
    ]);
    await desligarSelecao(env, sel.id);
    await registrar(env, 'selecao_excluida', { selecao: sel.id }, user.id);
    return { ok: true };
  }

  if (!m[2] && request.method === 'PUT') {
    const body = await readJson(request);
    // Seleção de uma prova: série e turma são da prova e não mudam pelo corpo.
    const { serie, tipo } = sel.prova_id ? { serie: sel.serie, tipo: sel.tipo } : validarSerieTipo({ serie: body.serie ?? sel.serie, tipo: body.tipo ?? sel.tipo });
    const titulo = body.titulo === undefined ? sel.titulo : validarTitulo(body.titulo);
    const codigos = Array.isArray(body.itens) ? body.itens.map(c => String(c).toUpperCase()) : [];
    // Durante a avaliação, as versões congeladas das questões que continuam na seleção são preservadas:
    // só a resposta "ajustei" congela de novo (e é assim que o servidor sabe o que mudou).
    const congeladas = ajustandoPedido ? (await env.DB.prepare('SELECT item_id, versao, grupo_versao FROM selecao_itens WHERE selecao_id = ?').bind(sel.id).all()).results : [];
    const r = await gravarItensSelecao(env, user, sel, { serie, tipo, titulo, codigos, tolerante: false });
    if (congeladas.length) await env.DB.batch(congeladas.map(c => env.DB.prepare('UPDATE selecao_itens SET versao = ?, grupo_versao = ? WHERE selecao_id = ? AND item_id = ?').bind(c.versao, c.grupo_versao, sel.id, c.item_id)));
    if (ajustandoPedido) await registrar(env, 'selecao_ajustada_na_avaliacao', { selecao: sel.id, total: r.total }, user.id);
    return { ok: true, selecao: { id: sel.id, total: r.total } };
  }

  if (m[2] && request.method === 'POST') {
    const itens = await itensDaSelecao(env, sel, false);
    if (!itens.length) throw new HttpError(400, 'Adicione pelo menos uma questão antes de enviar.');
    const problemas = itens.filter(i => i.bloqueado || i.situacao_item !== 'aprovado').map(i => i.codigo);
    if (problemas.length) throw new HttpError(409, 'Retire da seleção as questões que não estão mais disponíveis: ' + problemas.join(', ') + '.');
    const prova = await provaDaSelecao(env, sel);
    if (sel.prova_id && !prova) throw new HttpError(409, 'A prova desta seleção não existe mais.');
    // Trava da prova: só finaliza com a quantidade exata definida pelo ADM (decisão do Marinho em 24/11/2026).
    if (prova && itens.length !== prova.quantidade) {
      throw new HttpError(409, itens.length < prova.quantidade ? 'Faltam ' + (prova.quantidade - itens.length) + ' questões: a prova pede exatamente ' + prova.quantidade + ' de ' + user.disciplina + '.'
        : 'Há ' + (itens.length - prova.quantidade) + ' questões a mais: a prova pede exatamente ' + prova.quantidade + ' de ' + user.disciplina + '.');
    }
    if (prova && prova.situacao !== 'aberta') throw new HttpError(409, 'Esta prova já foi fechada.');
    // Aprovação pelos professores (etapa B): "Finalizar prova" abre a avaliação; só depois de "liberada" a seleção segue ao Diagramador.
    if (prova && sel.fase !== 'liberada') {
      await ligarSelecao(env, prova.id, user.disciplina, sel.id);
      const aberta = await abrirAvaliacao(env, sel, prova, ajudantesAvaliacao(env));
      if (aberta) {
        await avisoAdm(env, 'selecao', user.disciplina + ' finalizou a seleção da prova ' + NOME_SERIE(prova.serie) + ' ' + prova.tipo + ' (em avaliação pelos professores)',
          user.nome + ' (Supervisor de ' + user.disciplina + ') finalizou a seleção #' + sel.id + ' com ' + itens.length + ' questões para a prova ' + NOME_SERIE(prova.serie) + ' ' + prova.tipo +
          ' (' + prova.bimestre + 'º bimestre). ' + aberta.professores + ' professor(es) da ' + NOME_SERIE(prova.serie) + ' foram avisados; prazo até ' + aberta.prazo_em.slice(0, 10).split('-').reverse().join('/') + '.', 'admin-avaliacoes.html');
        return { ok: true, selecao: { id: sel.id, situacao: 'rascunho', fase: 'avaliacao' }, avaliacao: aberta };
      }
    }
    const enviada = await env.DB.prepare(
      "UPDATE selecoes SET situacao = 'enviada', enviada_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), motivo_devolucao = NULL " +
      "WHERE id = ? AND situacao = 'rascunho' RETURNING id"
    ).bind(sel.id).first();
    if (!enviada) throw new HttpError(409, 'Esta seleção acabou de ser alterada.');
    await env.DB.prepare('UPDATE selecao_itens SET versao = (SELECT versao_atual FROM itens WHERE itens.id = selecao_itens.item_id), ' +
      'grupo_versao = (SELECT g.versao_atual FROM grupos g JOIN itens it ON it.grupo_id = g.id WHERE it.id = selecao_itens.item_id) WHERE selecao_id = ?')
      .bind(sel.id).run();
    await registrar(env, 'selecao_enviada', { selecao: sel.id, total: itens.length, prova: sel.prova_id }, user.id);
    if (prova) {
      await ligarSelecao(env, prova.id, user.disciplina, sel.id);
      await avisoAdm(env, 'selecao', user.disciplina + ' finalizou a seleção da prova ' + NOME_SERIE(prova.serie) + ' ' + prova.tipo,
        user.nome + ' (Supervisor de ' + user.disciplina + ') finalizou a seleção #' + sel.id + ' com ' + itens.length + ' questões para a prova ' + NOME_SERIE(prova.serie) + ' ' + prova.tipo +
        ' (' + prova.bimestre + 'º bimestre).', 'admin-avaliacoes.html');
      const f = await fecharProvaSeCompleta(env, prova.id, ajudantesProvas(env));
      return { ok: true, selecao: { id: sel.id, situacao: 'enviada' }, prova_fechada: !!f.fechada, prova_enviada: !!f.enviada, faltam: f.faltam || [] };
    }
    await avisoAdm(env, 'selecao', 'Seleção de ' + user.disciplina + ' recebida (' + NOME_SERIE(sel.serie) + ' ' + sel.tipo + ')',
      user.nome + ' (Supervisor de ' + user.disciplina + ') enviou a seleção #' + sel.id + (sel.titulo ? ' — ' + sel.titulo : '') +
      ', com ' + itens.length + ' questões para a ' + NOME_SERIE(sel.serie) + ' ' + sel.tipo + '.', 'admin-selecoes.html?id=' + sel.id);
    return { ok: true, selecao: { id: sel.id, situacao: 'enviada' } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

// Grava as questões de um rascunho (PUT e reaproveitar). Com tolerante = true, as que não podem entrar ficam de fora
// (devolvidas em "ignoradas") em vez de recusar tudo.
async function gravarItensSelecao(env, user, sel, { serie, tipo, titulo, codigos, tolerante }) {
  const ano = anoAtualSP();
  {
    codigos = codigos.map(c => String(c).toUpperCase());
    if (codigos.length > MAX_ITENS_SELECAO) throw new HttpError(400, 'Uma seleção pode ter até ' + MAX_ITENS_SELECAO + ' questões.');
    if (new Set(codigos).size !== codigos.length) throw new HttpError(400, 'Há questões repetidas na seleção.');
    // Candidatas válidas: aprovadas, da disciplina, do Ensino Médio e elegíveis para a série/tipo.
    const { results } = await env.DB.prepare(
      "SELECT i.id, i.codigo, i.versao_atual, i.grupo_id, i.ordem_grupo FROM itens i JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      "WHERE i.disciplina = ? AND i.situacao = 'aprovado' AND json_extract(v.dados, '$.etapa') = 'em' AND NOT " + SQL_ITEM_BLOQUEADO + " AND " + SQL_GRUPO_DISPONIVEL
    ).bind(user.disciplina, tipo, ano, serie, ano, tipo, ano, serie, ano).all();
    const validas = new Map(results.map(r => [r.codigo, r]));
    const ignoradas = codigos.filter(c => !validas.has(c));
    if (ignoradas.length && !tolerante) {
      throw new HttpError(409, 'Estas questões não podem entrar nesta seleção (não aprovadas, de outra disciplina ou já usadas para ' +
        NOME_SERIE(serie) + ' ' + tipo + '): ' + ignoradas.slice(0, 20).join(', ') + '.');
    }
    if (tolerante) codigos = codigos.filter(c => validas.has(c));
    // Grupo (testlet) vai inteiro e com as questões juntas, na ordem do grupo.
    const membrosGrupo = new Map();
    for (const r of results) if (r.grupo_id) { if (!membrosGrupo.has(r.grupo_id)) membrosGrupo.set(r.grupo_id, []); membrosGrupo.get(r.grupo_id).push(r); }
    for (const lista of membrosGrupo.values()) lista.sort((a, b) => (a.ordem_grupo || 0) - (b.ordem_grupo || 0));
    const ordenados = []; const gruposPostos = new Set();
    for (const c of codigos) {
      const r = validas.get(c);
      if (!r.grupo_id) { ordenados.push(c); continue; }
      if (gruposPostos.has(r.grupo_id)) continue;
      const membros = membrosGrupo.get(r.grupo_id);
      const faltam = membros.filter(m => !codigos.includes(m.codigo)).map(m => m.codigo);
      if (faltam.length) {
        if (tolerante) { gruposPostos.add(r.grupo_id); ignoradas.push(...membros.map(m => m.codigo).filter(x => codigos.includes(x))); continue; }
        throw new HttpError(409, 'Questões de grupo (texto compartilhado) entram juntas. Inclua também: ' + faltam.join(', ') + '.');
      }
      gruposPostos.add(r.grupo_id); for (const m of membros) ordenados.push(m.codigo);
    }
    codigos = ordenados;
    const ops = [
      env.DB.prepare("UPDATE selecoes SET serie = ?, tipo = ?, titulo = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'rascunho'")
        .bind(serie, tipo, titulo, sel.id),
      env.DB.prepare('DELETE FROM selecao_itens WHERE selecao_id = ?').bind(sel.id),
      ...codigos.map((c, k) => env.DB.prepare('INSERT INTO selecao_itens (selecao_id, item_id, ordem, versao) VALUES (?, ?, ?, ?)')
        .bind(sel.id, validas.get(c).id, k + 1, validas.get(c).versao_atual))
    ];
    await env.DB.batch(ops);
    return { total: codigos.length, ignoradas };
  }
}

// Marca uma seleção enviada como aplicada (as questões deixam de ser oferecidas para a turma). Devolve o ano.
async function aplicarSelecao(env, sel) {
  const ano = anoAtualSP();
  const { results: conflitos } = await env.DB.prepare(
    "SELECT i.codigo FROM selecao_itens si JOIN itens i ON i.id = si.item_id WHERE si.selecao_id = ? AND " + SQL_ITEM_BLOQUEADO
  ).bind(sel.id, sel.tipo, ano, sel.serie, ano).all();
  if (conflitos.length) {
    throw new HttpError(409, 'Estas questões já foram aplicadas para esta turma (' + NOME_SERIE(sel.serie) + ' ' + sel.tipo + '): ' +
      conflitos.map(c => c.codigo).join(', ') + '. Devolva a seleção ao Supervisor para trocá-las.');
  }
  const ok = await env.DB.prepare(
    "UPDATE selecoes SET situacao = 'aplicada', ano = ?, aplicada_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
    "WHERE id = ? AND situacao = 'enviada' RETURNING id"
  ).bind(ano, sel.id).first();
  if (!ok) throw new HttpError(409, 'Esta seleção acabou de ser alterada.');
  return ano;
}
// Ajudantes que o módulo das provas usa (fechamento, Word, e-mail, aplicação).
function ajudantesAvaliacao(env) {
  return { readJson, registrar, avisar, avisoAdm, injetarGrupo, supervisorDaDisciplina, hojeSP: () => hojeSP(env) };
}
function ajudantesProvas(env, sessao = null) {
  return { readJson, registrar, sessao, hojeSP: () => hojeSP(env), DISCIPLINAS, itensDaSelecao, aplicarSelecao, avisar, avisoAdm, enviarEmailComAnexos,
    hmacHex, segredo: () => segredoImagens(env), confere: (texto, sig) => assinaturaDeLinkConfere(env, texto, sig) };
}
async function rotasSelecoesAdm(request, env, path, url, sessao) {
  if (!path.startsWith('/api/adm/selecoes')) return null;
  if (path === '/api/adm/selecoes' && request.method === 'GET') {
    const situacao = url.searchParams.get('situacao') || 'enviada';
    if (!['enviada', 'aplicada'].includes(situacao)) throw new HttpError(400, 'Situação inválida.');
    const { results } = await env.DB.prepare(
      "SELECT s.id, s.disciplina, s.serie, s.tipo, s.titulo, s.situacao, s.ano, s.enviada_em, s.aplicada_em, s.prova_id, u.nome AS supervisor, " +
      "(SELECT COUNT(*) FROM selecao_itens si WHERE si.selecao_id = s.id) AS total, " +
      "(SELECT p.modalidade FROM provas p WHERE p.id = s.prova_id) AS prova_modalidade, (SELECT p.bimestre FROM provas p WHERE p.id = s.prova_id) AS prova_bimestre " +
      "FROM selecoes s JOIN usuarios u ON u.id = s.supervisor_id WHERE s.situacao = ? ORDER BY " +
      (situacao === 'enviada' ? 's.enviada_em ASC' : 's.aplicada_em DESC') + " LIMIT 300"
    ).bind(situacao).all();
    return { ok: true, ano: anoAtualSP(), selecoes: results };
  }
  const m = path.match(/^\/api\/adm\/selecoes\/(\d+)(\/aplicar|\/devolver)?$/);
  if (!m) throw new HttpError(404, 'Rota indisponível.');
  const sel = await selecaoDaDisciplina(env, m[1], null);
  if (sel.situacao === 'rascunho') throw new HttpError(404, 'Seleção não encontrada.');

  if (!m[2] && request.method === 'GET') {
    return { ok: true, selecao: { ...sel, prova: await provaDaSelecao(env, sel), itens: await itensDaSelecao(env, sel, true) } };
  }
  if (sel.situacao !== 'enviada') throw new HttpError(409, 'Esta seleção já foi aplicada.');
  const admId = await admUsuarioId(env);

  if (m[2] === '/aplicar' && request.method === 'POST') {
    if (sel.prova_id) throw new HttpError(409, 'Esta seleção faz parte de uma prova: marque a prova inteira como aplicada em Avaliações.');
    const ano = await aplicarSelecao(env, sel);
    await registrar(env, 'selecao_aplicada', { adm: sessao.email, selecao: sel.id, ano }, admId);
    return { ok: true, selecao: { id: sel.id, situacao: 'aplicada', ano } };
  }

  if (m[2] === '/devolver' && request.method === 'POST') {
    const body = await readJson(request);
    const motivo = String(body.motivo ?? '').trim();
    if (motivo.length < 3 || motivo.length > 2000) throw new HttpError(400, 'Explique ao Supervisor o que precisa mudar.');
    await aoDevolverSelecao(env, sel);
    // Devolvida: a fase de avaliação pelos professores é zerada; ao finalizar de novo, eles avaliam de novo.
    const ok = await env.DB.prepare(
      "UPDATE selecoes SET situacao = 'rascunho', motivo_devolucao = ?, fase = NULL, avaliacao_aberta_em = NULL, avaliacao_prazo_em = NULL, liberada_em = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'enviada' RETURNING id"
    ).bind(motivo, sel.id).first();
    if (!ok) throw new HttpError(409, 'Esta seleção acabou de ser alterada.');
    await registrar(env, 'selecao_devolvida', { adm: sessao.email, selecao: sel.id }, admId);
    const destinos = new Set();
    const criador = await env.DB.prepare('SELECT email FROM usuarios WHERE id = ? AND ativo = 1').bind(sel.supervisor_id).first();
    if (criador) destinos.add(criador.email);
    const atual = await supervisorDaDisciplina(env, sel.disciplina);
    if (atual) destinos.add(atual.email);
    for (const para of destinos) {
      avisar(env, para, 'ATLAS: seleção #' + sel.id + ' devolvida pelo administrador',
        'O administrador devolveu a seleção #' + sel.id + ' (' + NOME_SERIE(sel.serie) + ' ' + sel.tipo + ') para ajustes:\n\n' + motivo +
        '\n\n' + LINK_ATLAS + 'supervisor-selecoes.html?id=' + sel.id);
    }
    return { ok: true, selecao: { id: sel.id, situacao: 'rascunho' } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

// ---------- cópias de segurança (banco D1 -> R2, pasta "backups/") ----------
// Automática todo dia de madrugada (cron no wrangler.toml) e manual pela Administração.
// Guarda as tabelas de conteúdo e cadastro; não guarda sessões nem códigos de login.
// As imagens já ficam no R2 e não são copiadas de novo.
// 17/12/2026: entraram conferencias, item_medidas, adm_avisos, lote_pendencias e portal_pedidos, que estavam fora.
const TABELAS_BACKUP = ['meta', 'usuarios', 'retiradas', 'grupos', 'grupo_versoes', 'itens', 'item_versoes', 'revisoes', 'consertos', 'reservas', 'selecoes', 'selecao_itens', 'eventos',
  'redacao_turmas', 'redacao_alunos', 'redacao_equipe', 'redacao_professor_turmas', 'redacao_digitalizador_unidades', 'redacao_importacoes', 'redacao_lotes', 'redacao_paginas', 'redacao_correcoes', 'coordenadores', 'redacao_envios', 'desempenho_documentos', 'desempenho_gabaritos', 'alunos', 'provas', 'prova_disciplinas', 'professor_series', 'dias_nao_uteis', 'avaliacao_professores', 'avaliacao_visualizacoes', 'avaliacao_pedidos', 'avaliacao_mensagens', 'avaliacao_votos', 'repetidas_ignoradas', 'olimp_grupos', 'olimp_olimpiadas', 'olimp_competicoes', 'olimp_elegiveis', 'portal_solicitacoes', 'portal_config', 'conteudo_marcacoes', 'conferencias', 'item_medidas', 'adm_avisos', 'lote_pendencias', 'portal_pedidos'];
const MANTER_BACKUPS = 60;

// Em partes (17/12/2026): antes o banco inteiro era montado na memória, como objetos e depois como um texto só. Em
// 17/12/2026 a cópia chegou a 53 MB (18 MB na véspera) e o limite do servidor é 128 MB: mais um lote grande e a cópia
// diária pararia sem aviso. Agora o arquivo é escrito aos poucos e enviado ao R2 em partes de 8 MB: a memória usada
// não cresce com o banco. O arquivo final é o mesmo JSON de antes.
const PARTE_BACKUP = 8 * 1024 * 1024;   // R2: partes de tamanho igual (mínimo de 5 MiB), menos a última
async function fazerBackup(env, origem) {
  if (!env.IMAGENS) throw new HttpError(503, 'Armazenamento indisponível para a cópia de segurança.');
  const criado = agoraIso();
  const nome = 'backups/atlas-' + criado.replace(/[:]/g, '-') + '.json';
  const opcoes = { httpMetadata: { contentType: 'application/json' }, customMetadata: { origem } };
  const envio = typeof env.IMAGENS.createMultipartUpload === 'function' ? await env.IMAGENS.createMultipartUpload(nome, opcoes) : null;
  const enc = new TextEncoder(), partes = [], inteiro = [];   // inteiro: só quando o armazenamento não aceita envio em partes
  let fila = [], naFila = 0, bytes = 0, itens = 0;
  const despejar = async final => {
    while (naFila >= PARTE_BACKUP || (final && naFila > 0)) {
      const tam = Math.min(PARTE_BACKUP, naFila), parte = new Uint8Array(tam);
      for (let pos = 0; pos < tam;) {
        const p = fila[0], cabe = Math.min(p.length, tam - pos);
        parte.set(p.subarray(0, cabe), pos); pos += cabe;
        if (cabe === p.length) fila.shift(); else fila[0] = p.subarray(cabe);
      }
      naFila -= tam;
      if (envio) partes.push(await envio.uploadPart(partes.length + 1, parte)); else inteiro.push(parte);
    }
  };
  const escrever = async texto => { const b = enc.encode(texto); fila.push(b); naFila += b.length; bytes += b.length; if (naFila >= PARTE_BACKUP) await despejar(false); };
  try {
    await escrever('{"atlas_backup":1,"criado_em":' + JSON.stringify(criado) + ',"origem":' + JSON.stringify(origem) + ',"tabelas":{');
    let primeiraTabela = true;
    for (const tabela of TABELAS_BACKUP) {
      await escrever((primeiraTabela ? '' : ',') + JSON.stringify(tabela) + ':['); primeiraTabela = false;
      let primeiraLinha = true;
      for (let ultimo = -1; ;) {
        const { results } = await env.DB.prepare('SELECT rowid AS _rowid, * FROM ' + tabela + ' WHERE rowid > ? ORDER BY rowid LIMIT 500').bind(ultimo).all();
        let bloco = '';
        for (const r of results) {
          ultimo = r._rowid; const { _rowid, ...resto } = r;
          bloco += (primeiraLinha ? '' : ',') + JSON.stringify(resto); primeiraLinha = false;
          if (tabela === 'itens') itens++;
        }
        if (bloco) await escrever(bloco);
        if (results.length < 500) break;
      }
      await escrever(']');
    }
    await escrever('}}');
    await despejar(true);
    if (envio) await envio.complete(partes);
    else await env.IMAGENS.put(nome, await new Blob(inteiro).arrayBuffer(), opcoes);
  } catch (error) {
    if (envio) { try { await envio.abort(); } catch { /* a parte enviada some sozinha no R2 */ } }
    throw error;
  }
  // Mantém só as mais recentes.
  const lista = await listarBackups(env);
  for (const velho of lista.slice(MANTER_BACKUPS)) await env.IMAGENS.delete(velho.chave);
  await registrar(env, 'backup_feito', { origem, arquivo: nome, bytes, itens });
  return { nome: nome.slice('backups/'.length), bytes, itens };
}
async function listarBackups(env) {
  const todos = [];
  let cursor;
  do {
    const r = await env.IMAGENS.list({ prefix: 'backups/', cursor });
    for (const o of r.objects) todos.push({ chave: o.key, nome: o.key.slice('backups/'.length), bytes: o.size, criado_em: o.uploaded instanceof Date ? o.uploaded.toISOString() : String(o.uploaded || '') });
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return todos.sort((a, b) => (a.nome < b.nome ? 1 : -1));
}
// ---------- SharePoint "Resultados IDEAL OLÍMPICO" (mapas de desempenho e espelhos) ----------
// O app "ATLAS – envio de e-mails" tem Sites.Selected com escrita só neste site (liberado pela TI em 18/11/2026).
// SHAREPOINT_SITE em [vars]: id do site (não é segredo). O teste grava, lê por link temporário e apaga um arquivo.
function papeisDoToken(token) {
  try {
    const meio = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(meio + '='.repeat((4 - meio.length % 4) % 4)), c => c.charCodeAt(0))));
    return Array.isArray(json.roles) ? json.roles : [];
  } catch { return []; }
}
async function testarSharePoint(env) {
  const etapas = [];
  const passo = (etapa, ok, detalhe = '') => { etapas.push({ etapa, ok, detalhe: String(detalhe).slice(0, 300) }); return ok; };
  const fim = () => ({ ok: etapas.every(e => e.ok), etapas });
  if (!microsoftConfigurado(env) || !env.SHAREPOINT_SITE) { passo('Configuração', false, 'Falta a configuração da Microsoft ou o SHAREPOINT_SITE.'); return fim(); }
  const graph = async (caminho, op = {}) => {
    const r = await fetch('https://graph.microsoft.com/v1.0' + caminho, { ...op, headers: { Authorization: 'Bearer ' + token, ...(op.headers || {}) } });
    const corpo = r.status === 204 ? {} : await r.json().catch(() => ({}));
    return { status: r.status, corpo, erro: corpo?.error ? (corpo.error.code + ': ' + (corpo.error.message || '')).slice(0, 200) : '' };
  };
  let token;
  try { tokenMicrosoft = null; token = await tokenDaMicrosoft(env); }
  catch (e) { passo('Chave da Microsoft', false, e.message); return fim(); }
  const papeis = papeisDoToken(token);
  passo('Chave da Microsoft', true, 'Permissões do aplicativo: ' + (papeis.join(', ') || 'nenhuma'));
  if (!passo('Permissão Sites.Selected aprovada pelo administrador', papeis.includes('Sites.Selected'), papeis.includes('Sites.Selected') ? 'ok' : 'A TI precisa conceder o consentimento do administrador para Sites.Selected.')) return fim();
  const site = encodeURIComponent(env.SHAREPOINT_SITE);
  let r = await graph('/sites/' + site + '?$select=id,displayName,webUrl');
  if (!passo('Abrir o site', r.status === 200, r.status === 200 ? r.corpo.displayName + ' — ' + r.corpo.webUrl : r.status + ' ' + r.erro)) return fim();
  const nome = 'ATLAS-teste/conexao-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt';
  const conteudo = 'Teste de conexão do ATLAS em ' + new Date().toISOString();
  r = await graph('/sites/' + site + '/drive/root:/' + nome + ':/content', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: conteudo });
  if (!passo('Gravar um arquivo de teste', r.status === 200 || r.status === 201, r.status === 200 || r.status === 201 ? nome : r.status + ' ' + r.erro)) return fim();
  const itemId = r.corpo.id;
  /* No SharePoint, o link pré-autenticado não vem quando se usa $select: pede o item inteiro e,
     se mesmo assim faltar, usa /content (a Microsoft responde 302 apontando para o link temporário). */
  r = await graph('/sites/' + site + '/drive/items/' + encodeURIComponent(itemId));
  let link = r.corpo?.['@microsoft.graph.downloadUrl'];
  if (!link) {
    const c = await fetch('https://graph.microsoft.com/v1.0/sites/' + site + '/drive/items/' + encodeURIComponent(itemId) + '/content', { headers: { Authorization: 'Bearer ' + token }, redirect: 'manual' });
    if (c.status >= 300 && c.status < 400) link = c.headers.get('Location');
  }
  if (passo('Link temporário (o que o aluno vai usar)', !!link, link ? 'gerado' : r.status + ' ' + (r.erro || 'a Microsoft não devolveu o link'))) {
    const lido = await fetch(link).then(x => x.ok ? x.text() : '').catch(() => '');
    passo('Ler o arquivo pelo link temporário', lido === conteudo, lido === conteudo ? 'conteúdo confere' : 'conteúdo diferente ou vazio');
  }
  r = await graph('/sites/' + site + '/drive/items/' + encodeURIComponent(itemId), { method: 'DELETE' });
  passo('Apagar o arquivo de teste', r.status === 204, r.status === 204 ? 'ok' : r.status + ' ' + r.erro);
  return fim();
}
async function rotaSharePointAdm(request, env, path) {
  if (path !== '/api/adm/sharepoint/teste') return null;
  if (request.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
  const permitido = await contarTentativaLogin(env, 'adm-sharepoint-teste', 60, 2);
  if (!permitido) throw new HttpError(429, 'Aguarde um minuto antes de testar de novo.');
  return { ok: true, teste: await testarSharePoint(env) };
}
// ---------- armazenamento (R2): o que está guardado e limpeza do que não tem mais dono ----------
// Quando uma questão é apagada, a imagem dela continua no R2 sem ninguém apontando para ela.
// O mesmo vale para os PDFs da redação. Aqui o ADM vê quanto há e manda limpar.
const PREFIXOS_R2 = Object.freeze({ imagens: 'img/', redacao: 'redacao/', backups: 'backups/' });

async function listarR2(env, prefixo) {
  const chaves = [];
  let bytes = 0, cursor;
  do {
    const r = await env.IMAGENS.list({ prefix: prefixo, cursor, limit: 1000 });
    for (const o of r.objects) { chaves.push(o.key); bytes += o.size || 0; }
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return { chaves, bytes };
}

/* Imagens que ainda pertencem a alguma questão (atlas:img/<id> no conteúdo). */
async function imagensComDono(env) {
  const usadas = new Set();
  for (const tabela of ['item_versoes', 'grupo_versoes']) {
    const { results } = await env.DB.prepare('SELECT dados FROM ' + tabela).all();
    for (const r of results) for (const m of String(r.dados || '').matchAll(/atlas:img\/([0-9a-f]{32})/g)) usadas.add(m[1]);
  }
  return usadas;
}

/* PDFs da redação que ainda pertencem a um lote. */
async function pdfsComDono(env) {
  const usados = new Set();
  const { results } = await env.DB.prepare('SELECT r2_key AS c FROM redacao_lotes').all();
  for (const r of results) if (r.c) usados.add(String(r.c));
  return usados;
}

async function semDonoR2(env, nome) {
  const { chaves, bytes } = await listarR2(env, PREFIXOS_R2[nome]);
  if (nome === 'imagens') {
    const usadas = await imagensComDono(env);
    return { chaves, bytes, orfas: chaves.filter(k => !usadas.has(k.slice(4))) };
  }
  if (nome === 'redacao') {
    const usados = await pdfsComDono(env);
    return { chaves, bytes, orfas: chaves.filter(k => !usados.has(k)) };
  }
  return { chaves, bytes, orfas: chaves };   // as cópias de segurança não têm dono no banco
}

async function rotasArmazenamentoAdm(request, env, path, sessao) {
  if (!path.startsWith('/api/adm/armazenamento')) return null;
  if (!env.IMAGENS) throw new HttpError(503, 'Armazenamento indisponível.');
  if (path === '/api/adm/armazenamento' && request.method === 'GET') {
    const resumo = {};
    for (const nome of Object.keys(PREFIXOS_R2)) {
      const { chaves, bytes, orfas } = await semDonoR2(env, nome);
      resumo[nome] = { arquivos: chaves.length, bytes, sem_dono: orfas.length };
    }
    return { ok: true, armazenamento: resumo };
  }
  if (path === '/api/adm/armazenamento/limpar' && request.method === 'POST') {
    const body = await readJson(request);
    const nome = String(body.prefixo || '');
    if (!Object.prototype.hasOwnProperty.call(PREFIXOS_R2, nome)) throw new HttpError(400, 'Escolha o que limpar.');
    if (body.confirmar !== true) throw new HttpError(400, 'Confirme a limpeza antes de apagar.');
    const { chaves, orfas } = await semDonoR2(env, nome);
    for (const chave of orfas) await env.IMAGENS.delete(chave);   // uma a uma: é o que o R2 e os testes aceitam igual
    await registrar(env, 'armazenamento_limpo', { adm: sessao.email, o_que: nome, apagados: orfas.length });
    return { ok: true, apagados: orfas.length, restantes: chaves.length - orfas.length };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

async function rotasBackupAdm(request, env, path, sessao) {
  if (!path.startsWith('/api/adm/backups')) return null;
  if (!env.IMAGENS) throw new HttpError(503, 'Armazenamento indisponível.');
  if (path === '/api/adm/backups' && request.method === 'GET') {
    const lista = await listarBackups(env);
    return { ok: true, backups: lista.map(({ chave, ...b }) => b) };
  }
  if (path === '/api/adm/backups' && request.method === 'POST') {
    const permitido = await contarTentativaLogin(env, 'adm-backup-manual', 60, 1);
    if (!permitido) throw new HttpError(429, 'Aguarde um minuto antes de fazer outra cópia.');
    return { ok: true, backup: await fazerBackup(env, 'manual:' + sessao.email) };
  }
  const m = path.match(/^\/api\/adm\/backups\/(atlas-[0-9TZ-]+\.json)$/);
  if (m && request.method === 'GET') {
    const obj = await env.IMAGENS.get('backups/' + m[1]);
    if (!obj) throw new HttpError(404, 'Cópia não encontrada.');
    return { __arquivo: true, nome: m[1], corpo: obj.body };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

/* ---------- conferência do professor (30/11/2026) ----------
   A questão que chega SEM CLASSIFICAÇÃO (lote de provas antigas ou digitador) passa por um
   professor da disciplina antes de ir ao supervisor. A escrita pelo próprio professor não passa.
   A divisão é em roda: um para cada professor, e recomeça — assim não importa quantos existam. */
const ESTADOS_CONFERENCIA = Object.freeze(['conferida', 'problema', 'descarte']);
const MAX_MOTIVO_CONFERENCIA = 600;

/* Professor com acesso: quem saiu da escola (desativado ou com o acesso vencido) não conta. */
const SQL_PROFESSOR_COM_ACESSO =
  "u2.ativo = 1 AND u2.digitador = 0 AND (u2.acesso_ate IS NULL OR u2.acesso_ate >= date('now','-3 hours'))";

/* 16/12/2026: questão que saiu da análise depois de distribuída (descartada, aprovada pelo ADM ou retirada) ficava
   "esperando" na fila do professor: aparecia na lista dele, pesava na divisão e o envio falhava sem aviso.
   Antes de listar, contar ou distribuir, a fila vencida é apagada (a questão volta a ser distribuível se voltar à análise). */
async function limparConferenciasVencidas(env) {
  await env.DB.prepare("DELETE FROM conferencias WHERE estado = 'esperando' AND item_id IN (SELECT id FROM itens WHERE situacao <> 'analise')").run();
}
/* Conferência que ainda vale: a já respondida, e a que espera um professor que continua na escola.
   Se o professor sai, a questão dele volta sozinha para a fila de distribuição. */
const SQL_CONFERENCIA_VALIDA =
  "SELECT c.item_id FROM conferencias c JOIN usuarios u2 ON u2.id = c.professor_id " +
  "WHERE c.estado <> 'esperando' OR (" + SQL_PROFESSOR_COM_ACESSO + ")";

/* Só entra na conferência a questão em análise, sem classificação (ou só com o assunto sugerido, 16/12/2026), que ainda não foi distribuída. */
const SQL_A_DISTRIBUIR =
  "SELECT i.id, i.disciplina, i.autor_id FROM itens i " +
  "JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
  "JOIN usuarios u ON u.id = i.autor_id " +
  "WHERE i.situacao = 'analise' AND (u.papel = 'adm' OR u.digitador = 1) " +
  "AND (COALESCE(json_extract(v.dados, '$.assunto'), '') = '' OR " + SQL_SUGESTAO_PENDENTE + ") " +
  "AND i.id NOT IN (" + SQL_CONFERENCIA_VALIDA + ") ";

async function professoresDe(env, disciplina) {
  const { results } = await env.DB.prepare(
    "SELECT u2.id, u2.nome, u2.carga_horaria FROM usuarios u2 WHERE u2.papel = 'professor' AND u2.disciplina = ? AND " +
    SQL_PROFESSOR_COM_ACESSO + " ORDER BY u2.nome, u2.id"
  ).bind(disciplina).all();
  // Peso na distribuição = CH (aulas por semana). Sem CH no cadastro: a média da disciplina (09/12/2026).
  // 16/12/2026: a CH conta só turmas MED e REG. CH zero = não dá aula nelas e não recebe questão (vazio segue com a média).
  const recebem = results.filter(p => p.carga_horaria === null || Number(p.carga_horaria) > 0);
  const comCh = recebem.filter(p => Number(p.carga_horaria) > 0);
  const media = comCh.length ? Math.round(comCh.reduce((t, p) => t + Number(p.carga_horaria), 0) / comCh.length) : 1;
  return recebem.map(p => ({ ...p, ch: Number(p.carga_horaria) > 0 ? Number(p.carga_horaria) : null, peso: Number(p.carga_horaria) > 0 ? Number(p.carga_horaria) : media }));
}

/* Divide as questões pulando o professor que escreveu a questão. Devolve [{item_id, professor_id}].
   07/12/2026: cada questão vai para quem tem MENOS esperando na fila (contando as que já recebeu nesta
   rodada); no empate, segue a roda. Assim, se uma fila crescer demais (ex.: professor desativado e
   reativado), as rodadas seguintes se equilibram sozinhas. fila = { professor_id: esperando }.
   09/12/2026: proporcional à CH. Vai para quem fica com a MENOR fila por aula ((fila + 1) / peso); com todos
   do mesmo peso, é a regra anterior (a menor fila). */
function dividirEmRoda(itens, professores, comecar = 0, fila = {}) {
  const divisao = [];
  if (!professores.length) return divisao;
  const conta = Object.fromEntries(professores.map(p => [p.id, Number(fila[p.id]) || 0]));
  let k = comecar % professores.length;
  for (const item of itens) {
    let escolhido = null, pos = -1, melhor = Infinity;
    for (let t = 0; t < professores.length; t++) {
      const j = (k + t) % professores.length, p = professores[j];
      if (p.id === item.autor_id) continue;
      const carga = (conta[p.id] + 1) / (Number(p.peso) > 0 ? Number(p.peso) : 1);
      if (!escolhido || carga < melhor) { escolhido = p; pos = j; melhor = carga; }
    }
    if (!escolhido) continue;
    conta[escolhido.id]++;
    k = pos + 1;
    divisao.push({ item_id: item.id, professor_id: escolhido.id });
  }
  return divisao;
}
async function filaDe(env, disciplina) {
  const { results } = await env.DB.prepare(
    "SELECT c.professor_id, COUNT(*) n FROM conferencias c JOIN itens i ON i.id = c.item_id " +
    "WHERE c.estado = 'esperando' AND i.disciplina = ? GROUP BY c.professor_id").bind(disciplina).all();
  return Object.fromEntries(results.map(r => [r.professor_id, r.n]));
}

async function rotasConferenciaAdm(request, env, path, sessao) {
  if (!path.startsWith('/api/adm/conferencia')) return null;

  if (path === '/api/adm/conferencia' && request.method === 'GET') {
    await limparConferenciasVencidas(env);
    const { results: esperando } = await env.DB.prepare(SQL_A_DISTRIBUIR + 'ORDER BY i.id').all();
    const { results: andamento } = await env.DB.prepare(
      "SELECT i.disciplina, c.estado, COUNT(*) n FROM conferencias c JOIN itens i ON i.id = c.item_id " +
      "WHERE c.item_id IN (" + SQL_CONFERENCIA_VALIDA + ") GROUP BY i.disciplina, c.estado"
    ).all();
    const porDisciplina = {};
    for (const nome of Object.keys(LETRA_DISCIPLINA)) {
      const professores = await professoresDe(env, nome);
      const aDistribuir = esperando.filter(i => i.disciplina === nome).length;
      const estados = {};
      for (const a of andamento) if (a.disciplina === nome) estados[a.estado] = a.n;
      if (!aDistribuir && !Object.keys(estados).length) continue;
      porDisciplina[nome] = { a_distribuir: aDistribuir, professores: professores.map(p => ({ id: p.id, nome: p.nome, ch: p.ch, peso: p.peso })), estados };
    }
    return { ok: true, disciplinas: porDisciplina };
  }

  // Andamento da conferência, professor por professor (02/12/2026, mockup aprovado): quanto cada um recebeu,
  // conferiu (= conferiu e classificou; a questão já seguiu ao supervisor), falta, e o que apontou como problema/descarte.
  if (path === '/api/adm/conferencia/andamento' && request.method === 'GET') {
    await limparConferenciasVencidas(env);
    const { results } = await env.DB.prepare(
      "SELECT i.disciplina, c.professor_id, u.nome, c.estado, COUNT(*) n FROM conferencias c " +
      "JOIN itens i ON i.id = c.item_id JOIN usuarios u ON u.id = c.professor_id " +
      "GROUP BY i.disciplina, c.professor_id, u.nome, c.estado"
    ).all();
    const porDisciplina = {};
    for (const r of results) {
      const d = porDisciplina[r.disciplina] = porDisciplina[r.disciplina] || {};
      const p = d[r.professor_id] = d[r.professor_id] || { id: r.professor_id, nome: r.nome, recebeu: 0, conferiu: 0, esperando: 0, problema: 0, descarte: 0 };
      p.recebeu += r.n;
      if (r.estado === 'conferida') p.conferiu += r.n; else p[r.estado] += r.n;
    }
    const disciplinas = Object.entries(porDisciplina).map(([nome, profs]) => {
      const professores = Object.values(profs).sort((a, b) => (b.conferiu / b.recebeu) - (a.conferiu / a.recebeu) || a.nome.localeCompare(b.nome));
      const soma = k => professores.reduce((t, p) => t + p[k], 0);
      return { disciplina: nome, recebeu: soma('recebeu'), conferiu: soma('conferiu'), esperando: soma('esperando'),
        problema: soma('problema'), descarte: soma('descarte'), professores };
    }).sort((a, b) => b.esperando - a.esperando || a.disciplina.localeCompare(b.disciplina));
    return { ok: true, disciplinas };
  }

  if (path === '/api/adm/conferencia/previa' && request.method === 'POST') {
    const body = await readJson(request);
    const disciplina = limparDisciplina(body.disciplina);
    const professores = await professoresDe(env, disciplina);
    const { results: itens } = await env.DB.prepare(SQL_A_DISTRIBUIR + 'AND i.disciplina = ? ORDER BY i.id').bind(disciplina).all();
    const divisao = dividirEmRoda(itens, professores, await giroDe(env, disciplina), await filaDe(env, disciplina));
    const conta = {};
    for (const d of divisao) conta[d.professor_id] = (conta[d.professor_id] || 0) + 1;
    return { ok: true, disciplina, questoes: itens.length,
      divisao: professores.map(p => ({ id: p.id, nome: p.nome, ch: p.ch, peso: p.peso, questoes: conta[p.id] || 0 })) };
  }

  if (path === '/api/adm/conferencia/distribuir' && request.method === 'POST') {
    // 18/12/2026: a fila ficou automática (cada professor puxa 10 por vez, até a cota do mês) e a tela do ADM não mostra
    // mais o botão de distribuir. A rota fica só para uso técnico (testes e redistribuição excepcional).
    await limparConferenciasVencidas(env);
    const body = await readJson(request);
    const disciplina = limparDisciplina(body.disciplina);
    const professores = await professoresDe(env, disciplina);
    if (!professores.length) throw new HttpError(400, 'Esta disciplina não tem professor cadastrado; as questões seguem direto para o Supervisor.');
    const { results: itens } = await env.DB.prepare(SQL_A_DISTRIBUIR + 'AND i.disciplina = ? ORDER BY i.id').bind(disciplina).all();
    if (!itens.length) throw new HttpError(400, 'Não há questão esperando distribuição nesta disciplina.');
    const divisao = dividirEmRoda(itens, professores, await giroDe(env, disciplina), await filaDe(env, disciplina));
    // A questão que volta de um professor que saiu da escola é redistribuída por cima da linha antiga.
    const ops = divisao.map(d => env.DB.prepare(
      "INSERT INTO conferencias (item_id, professor_id) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET " +
      "professor_id = excluded.professor_id, estado = 'esperando', motivo = '', " +
      "distribuido_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), respondido_em = NULL"
    ).bind(d.item_id, d.professor_id));
    ops.push(env.DB.prepare("INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)")
      .bind('giro_conferencia_' + disciplina, String((await giroDe(env, disciplina)) + divisao.length)));
    for (let i = 0; i < ops.length; i += 40) await env.DB.batch(ops.slice(i, i + 40));
    await registrar(env, 'conferencia_distribuida', { adm: sessao.email, disciplina, questoes: divisao.length, professores: professores.length });
    // Como ficou (02/12/2026: o ADM distribui direto, sem prévia): quanto cada um recebeu agora e quanto tem esperando.
    const agora = {};
    for (const d of divisao) agora[d.professor_id] = (agora[d.professor_id] || 0) + 1;
    const { results: fila } = await env.DB.prepare(
      "SELECT c.professor_id, COUNT(*) n FROM conferencias c JOIN itens i ON i.id = c.item_id " +
      "WHERE c.estado = 'esperando' AND i.disciplina = ? GROUP BY c.professor_id").bind(disciplina).all();
    const esperando = Object.fromEntries(fila.map(f => [f.professor_id, f.n]));
    return { ok: true, disciplina, distribuidas: divisao.length, professores: professores.length,
      divisao: professores.map(p => ({ id: p.id, nome: p.nome, ch: p.ch, peso: p.peso, agora: agora[p.id] || 0, esperando: esperando[p.id] || 0 })) };
  }

  const devolver = path.match(/^\/api\/adm\/conferencia\/professor\/(\d+)$/);
  if (devolver && request.method === 'DELETE') {
    const professorId = Number(devolver[1]);
    const { meta } = await env.DB.prepare("DELETE FROM conferencias WHERE professor_id = ? AND estado = 'esperando'").bind(professorId).run();
    await registrar(env, 'conferencia_devolvida', { adm: sessao.email, professor_id: professorId, questoes: meta.changes });
    return { ok: true, devolvidas: meta.changes };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

/* Giro: lembra onde a roda parou em cada disciplina, para a próxima distribuição continuar dali. */
async function giroDe(env, disciplina) {
  const r = await env.DB.prepare('SELECT valor FROM meta WHERE chave = ?').bind('giro_conferencia_' + disciplina).first();
  return r ? Number(r.valor) || 0 : 0;
}

/* Cota mensal (18/12/2026, substitui o máximo semanal de 16/12): cada professor cataloga até CH × 5,25 questões por mês,
   de 30 a 150 (catalogacao-mensal.js). O "mês" vai de sexta a quinta e vira na noite da última quinta-feira.
   É a cota do mês, não obrigação; o que sobra não passa para o mês seguinte. O professor vê só uma barra, sem números. */
const SQL_FEITAS_NO_MES = "SELECT COUNT(*) FROM conferencias f WHERE f.professor_id = ? AND f.estado <> 'esperando' AND f.respondido_em >= ?";
async function situacaoDoMes(env, user) {
  const c = cicloDe(hojeSP(env));
  const cota = await cotaDe(env, user.id);
  const r = await env.DB.prepare('SELECT (' + SQL_FEITAS_NO_MES + ') AS n').bind(user.id, c.inicioUtc).first();
  const prox = new Date(new Date(c.fim + 'T00:00:00Z').getTime() + 864e5).toISOString();
  return { cota, feitas: Math.min(cota, Number(r.n) || 0), inicio: c.inicioUtc, ate: c.fim.slice(8, 10) + '/' + c.fim.slice(5, 7), reabre: prox.slice(8, 10) + '/' + prox.slice(5, 7) };
}
const erroDoMaximo = mes => new HttpError(409, 'Você completou a catalogação deste mês. Ela reabre na sexta-feira, ' + mes.reabre + '.');
/* O que o professor vê: só a barra, em degraus de 5%, e se o mês está completo. Nunca a cota nem quantas fez. */
const progressoDe = mes => ({ avanco: mes.cota ? Math.round(Math.min(1, mes.feitas / mes.cota) * 20) / 20 : 0, completo: mes.cota > 0 && mes.feitas >= mes.cota,
  fora: mes.cota === 0, ate: mes.ate, reabre: mes.reabre });

/* Fila do professor (18/12/2026): sem distribuição pelo ADM. A tela mostra 10 questões; para cada uma catalogada,
   entra outra, até a cota do mês. Ordem: sem classificação; gabarito sugerido pela IA; classificação automática;
   ENEM oficial por último (já tem a classificação do INEP). Nunca a questão que o próprio professor escreveu. */
const BLOCO_CATALOGACAO = 10;
const SQL_GABARITO_IA = "EXISTS (SELECT 1 FROM eventos eg WHERE eg.item_id = i.id AND eg.acao = 'item_enviado' AND eg.detalhe LIKE '%Gabarito sugerido pela IA%')";
const SQL_ORDEM_FILA = "ORDER BY CASE WHEN json_extract(v.dados, '$.origem') = 'enem' THEN 3 " +
  "WHEN COALESCE(json_extract(v.dados, '$.assunto'), '') = '' THEN 0 WHEN " + SQL_GABARITO_IA + " THEN 1 ELSE 2 END, i.id";
async function abastecerFila(env, user, mes) {
  if (!mes.cota || env.__verComo) return;
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM conferencias c JOIN itens i ON i.id = c.item_id WHERE c.professor_id = ? AND c.estado = 'esperando' AND i.situacao = 'analise'").bind(user.id).first();
  const esperando = Number(r && r.n) || 0;
  const vagas = Math.min(BLOCO_CATALOGACAO - esperando, mes.cota - mes.feitas - esperando);
  if (vagas <= 0) return;
  const { results } = await env.DB.prepare(SQL_A_DISTRIBUIR + 'AND i.disciplina = ? AND i.autor_id <> ? ' + SQL_ORDEM_FILA + ' LIMIT ?').bind(user.disciplina, user.id, vagas).all();
  if (!results.length) return;
  // A questão de professor que saiu da escola pode ser pega de novo; a de quem está na escola, nunca (dois professores ao mesmo tempo).
  await env.DB.batch(results.map(q => env.DB.prepare(
    "INSERT INTO conferencias (item_id, professor_id) VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET " +
    "professor_id = excluded.professor_id, estado = 'esperando', motivo = '', distribuido_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), respondido_em = NULL " +
    "WHERE conferencias.estado = 'esperando' AND conferencias.professor_id NOT IN (SELECT u2.id FROM usuarios u2 WHERE " + SQL_PROFESSOR_COM_ACESSO + ")"
  ).bind(q.id, user.id)));
}

async function rotasConferenciaProfessor(request, env, path, user) {
  if (!path.startsWith('/api/itens/conferir')) return null;
  if (user.papel !== 'professor') throw new HttpError(403, 'Área do Professor.');

  if (path === '/api/itens/conferir' && request.method === 'GET') {
    await limparConferenciasVencidas(env);
    const mes = await situacaoDoMes(env, user), progresso = progressoDe(mes);
    if ((progresso.completo || progresso.fora) && !env.__verComo) return { ok: true, itens: [], progresso };
    await abastecerFila(env, user, mes);
    const { results } = await env.DB.prepare(
      "SELECT i.codigo, i.disciplina, c.estado, " +
      "substr(json_extract(v.dados, '$.comando'), 1, 300) AS comando, " +
      "(COALESCE(json_extract(v.dados, '$.assunto'), '') = '') AS sem_classificacao, " +
      "(" + SQL_GABARITO_IA + ") AS gabarito_ia, " +
      "(SELECT COALESCE(json_array_length(json_extract(ea.detalhe, '$.avisos')), 0) FROM eventos ea WHERE ea.item_id = i.id AND ea.acao = 'item_enviado' ORDER BY ea.id LIMIT 1) AS avisos " +
      "FROM conferencias c JOIN itens i ON i.id = c.item_id " +
      "JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
      // Só o que ainda está em análise; no máximo 10 (o bloco). Sem contagem: o professor não sabe quantas faltam.
      "WHERE c.professor_id = ? AND c.estado = 'esperando' AND i.situacao = 'analise' " + SQL_ORDEM_FILA + " LIMIT ?"
    ).bind(user.id, BLOCO_CATALOGACAO).all();
    return { ok: true, itens: results.map(r => ({ ...r, sem_classificacao: !!r.sem_classificacao, gabarito_ia: !!r.gabarito_ia, comando: textoCurto(r.comando) })), progresso };
  }

  // "Não é da minha disciplina" (12/12/2026): o professor é o primeiro a receber; a questão volta ao ADM
  // sem disciplina e nunca mais é distribuída para a disciplina dele.
  const devolver = path.match(/^\/api\/itens\/conferir\/([A-Z]\d{7})\/devolver$/);
  if (devolver && request.method === 'POST') {
    const item = await itemPorCodigo(env, devolver[1]);
    const conf = await env.DB.prepare('SELECT * FROM conferencias WHERE item_id = ?').bind(item.id).first();
    if (!conf || conf.professor_id !== user.id) throw new HttpError(404, 'Questão não encontrada na sua conferência.');
    if (conf.estado !== 'esperando') throw new HttpError(409, 'Você já conferiu esta questão.');
    const body = await readJson(request);
    const alterado = await env.DB.prepare(
      "UPDATE itens SET disciplina = ?, assinatura = NULL, suspeita_id = NULL, suspeita = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'analise' AND disciplina = ? RETURNING id"
    ).bind(SEM_DISCIPLINA, item.id, item.disciplina).first();
    if (!alterado) throw new HttpError(409, 'Esta questão acabou de ser alterada.');
    const sugestao = sugestaoDeDisciplina(body.sugestao, item.disciplina);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'devolvida_adm', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, disciplina_anterior: item.disciplina, por: 'professor', ...(sugestao ? { sugestao } : {}) })),
      env.DB.prepare('DELETE FROM conferencias WHERE item_id = ?').bind(item.id),
      env.DB.prepare('DELETE FROM reservas WHERE item_id = ?').bind(item.id)
    ]);
    return { ok: true, item: { codigo: item.codigo, disciplina: SEM_DISCIPLINA } };
  }

  const uma = path.match(/^\/api\/itens\/conferir\/([A-Z]\d{7})$/);
  if (uma && request.method === 'POST') {
    const item = await itemPorCodigo(env, uma[1]);
    const conf = await env.DB.prepare('SELECT * FROM conferencias WHERE item_id = ?').bind(item.id).first();
    if (!conf || conf.professor_id !== user.id) throw new HttpError(404, 'Questão não encontrada na sua conferência.');
    if (conf.estado !== 'esperando') throw new HttpError(409, 'Você já conferiu esta questão.');
    const mes = await situacaoDoMes(env, user);
    if (!mes.cota) throw new HttpError(409, 'Você não está na catalogação (sem aulas nas turmas MED e REG).');
    if (mes.feitas >= mes.cota) throw erroDoMaximo(mes);
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    const estado = String(body.estado || '');
    if (!ESTADOS_CONFERENCIA.includes(estado)) throw new HttpError(400, 'Escolha o que fazer com a questão.');
    const motivo = String(body.motivo || '').replace(/\s+/g, ' ').trim().slice(0, MAX_MOTIVO_CONFERENCIA);
    if (estado !== 'conferida' && !motivo) throw new HttpError(400, 'Escreva o motivo para o Supervisor.');
    // 16/12/2026: vale para os três estados (antes só "está certa"/"corrigir" conferiam a situação).
    if (item.situacao !== 'analise') { await limparConferenciasVencidas(env); throw new HttpError(409, 'A questão saiu da análise (foi descartada ou aprovada) e já não está na sua fila.'); }
    const ops = [];
    const atual = JSON.parse((await env.DB.prepare('SELECT dados FROM item_versoes WHERE item_id = ? AND versao = ?').bind(item.id, item.versao_atual).first()).dados);
    // Quem confere cataloga a questão (decisão de 30/11/2026): assunto, subtema e Bloom
    // vêm dele (tags são opcionais e a dificuldade só vem da medida, 16/12/2026); etapa, origem e fonte continuam como foram enviadas. Obrigatório para mandar ao supervisor.
    // O que vier em body.dados cai por cima da versão atual: dá para mandar só a catalogação.
    const entrada = body.dados && typeof body.dados === 'object' ? { ...atual, ...body.dados } : null;
    if (entrada) for (const campo of ['etapa', 'ano', 'origem', 'fonte']) entrada[campo] = atual[campo] ?? '';
    if (entrada) await travarDificuldade(env, item.id, entrada);
    const finais = entrada || atual;
    if (estado === 'conferida') {
      if (!classificacaoCompleta(finais) || (!entrada && item.classificar)) throw new HttpError(400, 'Catalogue a questão (assunto e nível cognitivo) antes de mandar ao supervisor.');
      if (!['A', 'B', 'C', 'D', 'E'].includes(finais.gabarito)) throw new HttpError(400, 'A questão está sem gabarito. Use "Corrigir e mandar" e marque o gabarito.');
    }
    if (entrada) {          // "está certa" com catalogação ou "corrigir e mandar": nova versão
      if (item.situacao !== 'analise') throw new HttpError(409, 'A questão saiu da análise.');
      const grp = await gravacaoDoGrupo(env, item, await validarDadosComImagens(env, entrada, { importacao: true }), user.id, 'professor');
      const nova = item.versao_atual + 1;
      ops.push(...grp.ops,
        env.DB.prepare('INSERT INTO item_versoes (item_id, versao, dados, autor_id) VALUES (?, ?, ?, ?)').bind(item.id, nova, grp.dados, user.id),
        env.DB.prepare("UPDATE itens SET versao_atual = ?, assinatura = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND versao_atual = ?").bind(nova, item.id, item.versao_atual));
    }
    ops.push(
      env.DB.prepare("INSERT INTO eventos (usuario_id, acao, item_id, detalhe) VALUES (?, 'item_conferido', ?, ?)")
        .bind(user.id, item.id, JSON.stringify({ codigo: item.codigo, estado, motivo })));
    // A resposta e a cota do mês são conferidas no mesmo comando: vários envios ao mesmo tempo não furam a cota.
    const reservada = await env.DB.prepare(
      "UPDATE conferencias SET estado = ?, motivo = ?, respondido_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
      "WHERE item_id = ? AND professor_id = ? AND estado = 'esperando' AND (" + SQL_FEITAS_NO_MES + ") < ? RETURNING item_id"
    ).bind(estado, motivo, item.id, user.id, user.id, mes.inicio, mes.cota).first();
    if (!reservada) {
      const agora = await situacaoDoMes(env, user);
      throw agora.feitas >= agora.cota ? erroDoMaximo(agora) : new HttpError(409, 'Você já conferiu esta questão.');
    }
    try { await env.DB.batch(ops); }
    catch (e) {   // não gravou a questão: ela volta a esperar, sem gastar a cota do professor
      await env.DB.prepare("UPDATE conferencias SET estado = 'esperando', motivo = ?, respondido_em = NULL WHERE item_id = ? AND professor_id = ?").bind(conf.motivo, item.id, user.id).run();
      throw e;
    }
    return { ok: true, item: { codigo: item.codigo, estado } };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

function textoCurto(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
}

// ---------- relatório de produção (ADM) ----------
const AREAS = Object.freeze({
  LC: ['Português', 'Literatura', 'Inglês', 'Artes', 'Educação Física'],
  CH: ['História', 'Geografia', 'Filosofia', 'Sociologia'],
  CN: ['Física', 'Química', 'Biologia'],
  MT: ['Matemática']
});
// Por autor: questões enviadas em cada mês do ano (horário de Brasília) e a situação delas hoje.
async function relatorioProducao(env, url) {
  await limparConferenciasVencidas(env);   // 16/12/2026: a coluna "na fila" não conta questão que saiu da análise
  const ano = Number(url.searchParams.get('ano')) || anoAtualSP();
  if (ano < 2020 || ano > 2100) throw new HttpError(400, 'Ano inválido.');
  const recorte = url.searchParams.get('recorte') || 'todos';
  const valor = (url.searchParams.get('valor') || '').trim();
  // "Todos" e "por pessoa" incluem as questões que ainda esperam o ADM definir a disciplina.
  let disciplinas = [...DISCIPLINAS, SEM_DISCIPLINA], autorId = null;
  if (recorte === 'area') { if (!AREAS[valor]) throw new HttpError(400, 'Área inválida.'); disciplinas = AREAS[valor]; }
  else if (recorte === 'disciplina') disciplinas = [limparDisciplina(valor)];
  else if (recorte === 'professor') { autorId = Number(valor); if (!autorId) throw new HttpError(400, 'Escolha o professor.'); }
  else if (recorte !== 'todos') throw new HttpError(400, 'Recorte inválido.');
  const marcas = disciplinas.map(() => '?').join(',');
  const filtroAutor = autorId ? ' AND i.autor_id = ?' : '';
  const args = [String(ano), ...disciplinas, ...(autorId ? [autorId] : [])];
  const { results: meses } = await env.DB.prepare(
    "SELECT i.autor_id, CAST(strftime('%m', datetime(i.criado_em, '-3 hours')) AS INTEGER) AS mes, COUNT(*) AS n FROM itens i " +
    "WHERE strftime('%Y', datetime(i.criado_em, '-3 hours')) = ? AND i.disciplina IN (" + marcas + ")" + filtroAutor + " GROUP BY i.autor_id, mes"
  ).bind(...args).all();
  const { results: situacoes } = await env.DB.prepare(
    "SELECT i.autor_id, i.situacao, COUNT(*) AS n FROM itens i " +
    "WHERE strftime('%Y', datetime(i.criado_em, '-3 hours')) = ? AND i.disciplina IN (" + marcas + ")" + filtroAutor + " GROUP BY i.autor_id, i.situacao"
  ).bind(...args).all();
  const { results: correcoes } = await env.DB.prepare(
    "SELECT i.autor_id, COUNT(*) AS n FROM eventos e JOIN itens i ON i.id = e.item_id " +
    "WHERE e.acao = 'item_reenviado' AND strftime('%Y', datetime(e.criado_em, '-3 hours')) = ? AND i.disciplina IN (" + marcas + ")" + filtroAutor + " GROUP BY i.autor_id"
  ).bind(...args).all();
  const { results: classificadas } = await env.DB.prepare(
    "SELECT e.usuario_id, COUNT(*) AS n FROM eventos e JOIN itens i ON i.id = e.item_id " +
    "WHERE e.acao = 'item_classificado' AND strftime('%Y', datetime(e.criado_em, '-3 hours')) = ? AND i.disciplina IN (" + marcas + ")" + (autorId ? ' AND e.usuario_id = ?' : '') + " GROUP BY e.usuario_id"
  ).bind(...args).all();
  // 07/12/2026: a conferência do acervo, por professor (o estado de agora, sem filtro de ano: é uma fila).
  const { results: conferencias } = await env.DB.prepare(
    "SELECT c.professor_id, c.estado, COUNT(*) AS n FROM conferencias c JOIN itens i ON i.id = c.item_id " +
    "WHERE i.disciplina IN (" + marcas + ")" + (autorId ? ' AND c.professor_id = ?' : '') + " GROUP BY c.professor_id, c.estado"
  ).bind(...disciplinas, ...(autorId ? [autorId] : [])).all();
  // Professores ativos do recorte aparecem mesmo sem envio (para ver quem não está alimentando o banco).
  let pessoas;
  if (autorId) {
    pessoas = (await env.DB.prepare("SELECT id, nome, disciplina, papel, digitador, ativo FROM usuarios WHERE id = ?").bind(autorId).all()).results;
  } else {
    pessoas = (await env.DB.prepare(
      "SELECT id, nome, disciplina, papel, digitador, ativo FROM usuarios WHERE (papel IN ('professor','supervisor') AND digitador = 0 AND ativo = 1 AND disciplina IN (" + marcas + ")) " +
      "OR id IN (SELECT DISTINCT autor_id FROM itens WHERE strftime('%Y', datetime(criado_em, '-3 hours')) = ? AND disciplina IN (" + marcas + "))"
    ).bind(...disciplinas, String(ano), ...disciplinas).all()).results;
  }
  const linhas = new Map();
  for (const p of pessoas) {
    linhas.set(p.id, {
      id: p.id, nome: p.papel === 'adm' ? 'ADM' : p.nome,
      tipo: p.papel === 'adm' ? 'adm' : p.digitador === 1 ? 'digitador' : (p.papel === 'supervisor' ? 'supervisor' : 'professor'),
      disciplina: p.disciplina || '', ativo: p.ativo === 1,
      meses: Array(12).fill(0), total: 0, aprovado: 0, analise: 0, ajustes: 0, descartado: 0, corrigidas: 0, classificadas: 0,
      conf_esperando: 0, conf_conferida: 0, conf_problema: 0, conf_descarte: 0
    });
  }
  for (const r of meses) { const l = linhas.get(r.autor_id); if (l) { l.meses[r.mes - 1] += r.n; l.total += r.n; } }
  for (const r of situacoes) { const l = linhas.get(r.autor_id); if (l && r.situacao in l) l[r.situacao] += r.n; }
  for (const r of correcoes) { const l = linhas.get(r.autor_id); if (l) l.corrigidas += r.n; }
  for (const r of classificadas) { const l = linhas.get(r.usuario_id); if (l) l.classificadas += r.n; }
  for (const r of conferencias) { const l = linhas.get(r.professor_id); if (l && ('conf_' + r.estado) in l) l['conf_' + r.estado] += r.n; }
  const ordemTipo = { professor: 0, supervisor: 0, digitador: 1, adm: 2 };
  const lista = [...linhas.values()].sort((a, b) => (ordemTipo[a.tipo] - ordemTipo[b.tipo]) || (b.total - a.total) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const CONTAS = ['total', 'aprovado', 'analise', 'ajustes', 'descartado', 'corrigidas', 'classificadas', 'conf_esperando', 'conf_conferida', 'conf_problema', 'conf_descarte'];
  const totais = { meses: Array(12).fill(0) };
  for (const k of CONTAS) totais[k] = 0;
  for (const l of lista) { l.meses.forEach((n, k) => { totais.meses[k] += n; }); for (const k of CONTAS) totais[k] += l[k]; }
  return { ok: true, ano, recorte, valor, areas: AREAS, disciplinas: DISCIPLINAS, linhas: lista, totais };
}

// As questões que um professor tem para conferir e as que já conferiu (07/12/2026, relatório de produtividade).
async function conferenciasDoProfessor(env, url) {
  const professorId = Number(url.searchParams.get('professor'));
  if (!Number.isInteger(professorId) || professorId <= 0) throw new HttpError(400, 'Escolha o professor.');
  await limparConferenciasVencidas(env);
  const { results } = await env.DB.prepare(
    "SELECT i.codigo, i.disciplina, i.situacao, c.estado, c.motivo, c.distribuido_em, c.respondido_em, " +
    "substr(json_extract(v.dados, '$.comando'), 1, 300) AS comando, " +
    "COALESCE(json_extract(v.dados, '$.assunto'), '') AS assunto " +
    "FROM conferencias c JOIN itens i ON i.id = c.item_id JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
    "WHERE c.professor_id = ? ORDER BY (c.estado = 'esperando') DESC, c.respondido_em DESC, i.id LIMIT 1000"
  ).bind(professorId).all();
  return { ok: true, itens: results.map(r => ({ ...r, comando: textoCurto(r.comando) })) };
}

// ---------- retirada das questões autorais de professor desligado ----------
// Etapas: (1) o professor precisa estar DESATIVADO; (2) o ADM confirma o desligamento e informa o motivo;
// (3) digita o nome completo do professor; (4) confere o total. As questões saem do banco (ficam como
// descartadas) e podem voltar a qualquer momento durante MESES_RETIRADA meses. Vencido o prazo, o ADM
// recebe um e-mail e um aviso na Administração perguntando se exclui definitivamente.
const MESES_RETIRADA = 6, MESES_ADIAR = 3;
function somarMeses(dataISO, n) {
  const [a, m, d] = dataISO.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}
function mesmoNome(a, b) {
  const n = v => String(v || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  return !!n(a) && n(a) === n(b);
}
async function autoraisDe(env, usuarioId) {
  const { results } = await env.DB.prepare(
    "SELECT i.id, i.codigo, i.situacao, i.grupo_id, (SELECT COUNT(*) FROM selecao_itens si WHERE si.item_id = i.id) AS em_selecoes FROM itens i " +
    "JOIN item_versoes v ON v.item_id = i.id AND v.versao = i.versao_atual " +
    "WHERE i.autor_id = ? AND i.retirada_id IS NULL AND json_extract(v.dados, '$.origem') = 'autoral' ORDER BY i.id"
  ).bind(usuarioId).all();
  return results;
}
function contarSituacoes(lista) {
  const c = { aprovado: 0, analise: 0, ajustes: 0, descartado: 0, rascunho: 0 };
  for (const i of lista) c[i.situacao] = (c[i.situacao] || 0) + 1;
  return c;
}
async function retiradaPorId(env, id) {
  const r = await env.DB.prepare('SELECT r.*, u.nome, u.email, u.ativo FROM retiradas r JOIN usuarios u ON u.id = r.usuario_id WHERE r.id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'Retirada não encontrada.');
  return r;
}
function resumoRetirada(env, r) {
  const hoje = hojeSP(env);
  return { id: r.id, usuario_id: r.usuario_id, nome: r.nome, email: r.email, motivo: r.motivo, total: r.total, situacao: r.situacao,
    prazo_em: r.prazo_em, vencida: r.situacao === 'ativa' && r.prazo_em <= hoje, criado_em: r.criado_em, criado_por: r.criado_por,
    finalizado_em: r.finalizado_em, detalhe: r.detalhe ? JSON.parse(r.detalhe) : null };
}
async function rotasRetiradas(request, env, path, sessao) {
  if (path === '/api/adm/retiradas' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT r.*, u.nome, u.email, u.ativo FROM retiradas r JOIN usuarios u ON u.id = r.usuario_id ORDER BY r.id DESC LIMIT 200').all();
    return { ok: true, meses: MESES_RETIRADA, retiradas: results.map(r => resumoRetirada(env, r)) };
  }
  if (path === '/api/adm/retiradas/previa' && request.method === 'GET') {
    const id = Number(new URL(request.url).searchParams.get('usuario'));
    const u = await env.DB.prepare("SELECT id, nome, email, disciplina, ativo FROM usuarios WHERE id = ? AND papel IN ('professor','supervisor')").bind(id).first();
    if (!u) throw new HttpError(404, 'Professor não encontrado.');
    if (u.ativo) throw new HttpError(409, 'Primeiro desative o cadastro do professor. Só professores desativados podem ter as questões retiradas.');
    const ativa = await env.DB.prepare("SELECT id FROM retiradas WHERE usuario_id = ? AND situacao = 'ativa'").bind(id).first();
    const lista = await autoraisDe(env, id);
    return { ok: true, professor: { id: u.id, nome: u.nome, email: u.email, disciplina: u.disciplina }, total: lista.length,
      por_situacao: contarSituacoes(lista), em_selecoes: lista.filter(i => i.em_selecoes > 0).length, retirada_ativa: ativa ? ativa.id : null,
      meses: MESES_RETIRADA, prazo_em: somarMeses(hojeSP(env), MESES_RETIRADA) };
  }
  if (path === '/api/adm/retiradas' && request.method === 'POST') {
    const body = await readJson(request);
    const id = Number(body.usuario_id);
    const u = await env.DB.prepare("SELECT id, nome, ativo FROM usuarios WHERE id = ? AND papel IN ('professor','supervisor')").bind(id).first();
    if (!u) throw new HttpError(404, 'Professor não encontrado.');
    if (u.ativo) throw new HttpError(409, 'Primeiro desative o cadastro do professor.');
    if (body.confirmo_desligamento !== true) throw new HttpError(400, 'Confirme que o professor foi desligado da escola.');
    const motivo = String(body.motivo || '').trim();
    if (motivo.length < 5 || motivo.length > 300) throw new HttpError(400, 'Informe o motivo (por exemplo: desligado em 10/12/2026).');
    if (!mesmoNome(body.nome_confirmacao, u.nome)) throw new HttpError(400, 'O nome digitado não confere com o cadastro. Digite o nome completo do professor.');
    if (await env.DB.prepare("SELECT id FROM retiradas WHERE usuario_id = ? AND situacao = 'ativa'").bind(id).first()) throw new HttpError(409, 'Este professor já tem uma retirada em andamento.');
    const lista = await autoraisDe(env, id);
    if (!lista.length) throw new HttpError(409, 'Este professor não tem questões autorais no banco.');
    if (Number(body.total_esperado) !== lista.length) throw new HttpError(409, 'O número de questões mudou desde a prévia. Feche e abra de novo.');
    const prazo = somarMeses(hojeSP(env), MESES_RETIRADA);
    const itens = lista.map(i => ({ id: i.id, codigo: i.codigo, situacao: i.situacao }));
    const r = await env.DB.prepare('INSERT INTO retiradas (usuario_id, motivo, itens, total, prazo_em, criado_por) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, motivo, JSON.stringify(itens), itens.length, prazo, sessao.email).run();
    const rid = r.meta.last_row_id;
    const admId = await admUsuarioId(env);
    const ops = itens.map(i => env.DB.prepare("UPDATE itens SET situacao = 'descartado', retirada_id = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND retirada_id IS NULL").bind(rid, i.id));
    // 16/12/2026: questão retirada sai da fila de conferência do professor (sem um "?" por questão: o D1 aceita 100 parâmetros).
    ops.push(env.DB.prepare("DELETE FROM conferencias WHERE estado = 'esperando' AND item_id IN (SELECT id FROM itens WHERE retirada_id = ?)").bind(rid));
    ops.push(env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'questoes_retiradas', ?)").bind(admId, JSON.stringify({ adm: sessao.email, retirada: rid, professor: u.nome, total: itens.length, prazo, motivo })));
    await env.DB.batch(ops);
    return { ok: true, retirada: resumoRetirada(env, await retiradaPorId(env, rid)) };
  }
  const m = path.match(/^\/api\/adm\/retiradas\/(\d+)\/(desfazer|adiar|excluir)$/);
  if (!m || request.method !== 'POST') return null;
  const r = await retiradaPorId(env, Number(m[1]));
  if (r.situacao !== 'ativa') throw new HttpError(409, 'Esta retirada já foi encerrada.');
  const body = await readJson(request);
  const admId = await admUsuarioId(env);
  const vencida = r.prazo_em <= hojeSP(env);
  if (m[2] === 'desfazer') {
    if (!mesmoNome(body.nome_confirmacao, r.nome)) throw new HttpError(400, 'O nome digitado não confere com o cadastro.');
    const itens = JSON.parse(r.itens);
    const ops = itens.map(i => env.DB.prepare("UPDATE itens SET situacao = ?, retirada_id = NULL, atualizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND retirada_id = ?").bind(i.situacao, i.id, r.id));
    ops.push(env.DB.prepare("UPDATE retiradas SET situacao = 'desfeita', finalizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND situacao = 'ativa'").bind(r.id));
    ops.push(env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'retirada_desfeita', ?)").bind(admId, JSON.stringify({ adm: sessao.email, retirada: r.id, professor: r.nome, total: itens.length })));
    await env.DB.batch(ops);
    return { ok: true, retirada: resumoRetirada(env, await retiradaPorId(env, r.id)) };
  }
  if (m[2] === 'adiar') {
    if (!vencida) throw new HttpError(409, 'O prazo ainda não venceu.');
    const prazo = somarMeses(hojeSP(env), MESES_ADIAR);
    await env.DB.prepare('UPDATE retiradas SET prazo_em = ?, aviso_enviado_em = NULL WHERE id = ?').bind(prazo, r.id).run();
    await registrar(env, 'retirada_adiada', { adm: sessao.email, retirada: r.id, professor: r.nome, prazo });
    return { ok: true, retirada: resumoRetirada(env, await retiradaPorId(env, r.id)) };
  }
  // excluir definitivamente
  if (!vencida) throw new HttpError(409, 'A exclusão definitiva só é liberada depois do prazo de ' + MESES_RETIRADA + ' meses (' + r.prazo_em.split('-').reverse().join('/') + ').');
  if (body.confirmo_exclusao !== true) throw new HttpError(400, 'Confirme que entende que a exclusão não pode ser desfeita.');
  if (!mesmoNome(body.nome_confirmacao, r.nome)) throw new HttpError(400, 'O nome digitado não confere com o cadastro.');
  // Cópia de segurança completa antes de apagar (se falhar, nada é apagado).
  const copia = await fazerBackup(env, 'antes-exclusao-' + r.id);
  const { results: atuais } = await env.DB.prepare('SELECT i.id, i.codigo, i.grupo_id, (SELECT COUNT(*) FROM selecao_itens si WHERE si.item_id = i.id) AS em_selecoes FROM itens i WHERE i.retirada_id = ?').bind(r.id).all();
  const apagar = atuais.filter(i => !i.em_selecoes), mantidas = atuais.filter(i => i.em_selecoes).map(i => i.codigo);
  const ops = [];
  for (const i of apagar) {
    ops.push(env.DB.prepare('DELETE FROM eventos WHERE item_id = ?').bind(i.id));
    ops.push(env.DB.prepare('DELETE FROM revisoes WHERE item_id = ?').bind(i.id));
    ops.push(env.DB.prepare('DELETE FROM consertos WHERE item_id = ?').bind(i.id));
    ops.push(env.DB.prepare('DELETE FROM item_versoes WHERE item_id = ?').bind(i.id));
    ops.push(...opsEsquecerRepetidas(env, i.id));
    ops.push(env.DB.prepare('DELETE FROM itens WHERE id = ?').bind(i.id));
  }
  for (const g of [...new Set(apagar.map(i => i.grupo_id).filter(Boolean))]) {
    ops.push(env.DB.prepare('DELETE FROM grupo_versoes WHERE grupo_id = ? AND NOT EXISTS (SELECT 1 FROM itens WHERE grupo_id = ?)').bind(g, g));
    ops.push(env.DB.prepare('DELETE FROM grupos WHERE id = ? AND NOT EXISTS (SELECT 1 FROM itens WHERE grupo_id = ?)').bind(g, g));
  }
  const detalhe = { excluidas: apagar.length, mantidas, backup: copia ? copia.nome : null };
  ops.push(env.DB.prepare("UPDATE retiradas SET situacao = 'excluida', finalizado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), detalhe = ? WHERE id = ?").bind(JSON.stringify(detalhe), r.id));
  ops.push(env.DB.prepare("INSERT INTO eventos (usuario_id, acao, detalhe) VALUES (?, 'retirada_excluida', ?)").bind(admId, JSON.stringify({ adm: sessao.email, retirada: r.id, professor: r.nome, ...detalhe })));
  await env.DB.batch(ops);
  return { ok: true, retirada: resumoRetirada(env, await retiradaPorId(env, r.id)) };
}
// Rotina diária: prazo vencido → entra nas Pendências do ADM (sem e-mail); aqui só fica a marca de que o prazo foi visto.
async function lembrarRetiradas(env) {
  const { results } = await env.DB.prepare("SELECT r.id, r.total, r.prazo_em, r.criado_em, u.nome FROM retiradas r JOIN usuarios u ON u.id = r.usuario_id WHERE r.situacao = 'ativa' AND r.prazo_em <= ? AND r.aviso_enviado_em IS NULL").bind(hojeSP(env)).all();
  for (const r of results) {
    await env.DB.prepare("UPDATE retiradas SET aviso_enviado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").bind(r.id).run();
  }
  return results.length;
}

// ---------- pendências do ADM e questões do lote que não foram ao banco (02/12/2026) ----------
// O ADM não recebe e-mail: tudo o que pede a atenção dele aparece num quadro, ao abrir o ATLAS.
// Parte vem do estado do banco (conserto pendente, impasse, prova fechada sem envio, retirada com prazo vencido,
// questões do lote para inserir à mão); parte são avisos gravados em adm_avisos, que somem com "Marcar como visto".
const MOTIVOS_ELIMINAR = ['Questão com erro grave', 'Fora do padrão da escola', 'Conteúdo desatualizado', 'Outro'];
const umaLinha = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
function provaDoLote(v) {
  const prova = umaLinha(v, 120);
  if (!prova) throw new HttpError(400, 'Informe a prova do lote.');
  return prova;
}
function numeroDaQuestao(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 999) throw new HttpError(400, 'Número de questão inválido.');
  return n;
}
/* A tela do lote manda a lista das questões que ficaram para inserir à mão (as que a rotina não leu e as
   reprovadas na conferência). O que saiu da lista (foi montada e enviada, ou já está no banco) deixa de ser pendência.
   Cada pessoa só mexe nas que ela mesma registrou. Devolve os números eliminados pelo ADM, para a tela escondê-los. */
async function sincronizarPendenciasDoLote(env, request, autorId) {
  const body = await readJson(request, 256 * 1024);
  const prova = provaDoLote(body.prova);
  const lista = Array.isArray(body.itens) ? body.itens : [];
  if (lista.length > 300) throw new HttpError(400, 'Mande no máximo 300 questões por vez.');
  const novos = new Map();
  for (const it of lista) {
    if (!it) continue;
    const n = numeroDaQuestao(it.n);
    if (!novos.has(n)) novos.set(n, { n, disciplina: umaLinha(it.disciplina, 60), tipo: it.tipo === 'reprovada' ? 'reprovada' : 'manual', motivo: umaLinha(it.motivo, 300) });
  }
  const { results: atuais } = await env.DB.prepare('SELECT id, n, tipo, autor_id, resolvida_em, item_codigo, dados IS NOT NULL AS inteira FROM lote_pendencias WHERE prova = ?').bind(prova).all();
  const ops = [];
  for (const a of atuais) {
    if (a.tipo === 'eliminada' || a.resolvida_em || novos.has(a.n)) continue;
    if (a.autor_id !== autorId) continue;   // cada um só desfaz o que registrou: o ADM abrir o lote não apaga o que o digitador reprovou
    // mandada inteira ao ADM para consertar: só ele tira. O RASCUNHO da leitura (tipo manual) sai quando o lote novo já traz a questão completa (12/12/2026)
    if (a.inteira && a.tipo === 'reprovada') continue;
    ops.push(env.DB.prepare("DELETE FROM lote_pendencias WHERE id = ? AND tipo <> 'eliminada' AND resolvida_em IS NULL").bind(a.id));
  }
  const existentes = new Set(atuais.map(a => a.n));
  for (const p of novos.values()) {
    if (existentes.has(p.n)) continue;
    ops.push(env.DB.prepare('INSERT INTO lote_pendencias (prova, n, disciplina, tipo, motivo, autor_id) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (prova, n) DO NOTHING')
      .bind(prova, p.n, p.disciplina, p.tipo, p.motivo, autorId));
  }
  for (let k = 0; k < ops.length; k += 50) await env.DB.batch(ops.slice(k, k + 50));
  return { ok: true, eliminadas: atuais.filter(a => a.tipo === 'eliminada').map(a => a.n).sort((x, y) => x - y),
    com_adm: atuais.filter(a => a.tipo === 'reprovada' && a.inteira && !a.resolvida_em).map(a => a.n).sort((x, y) => x - y),
    resolvidas: atuais.filter(a => a.tipo !== 'eliminada' && a.resolvida_em).map(a => ({ n: a.n, codigo: a.item_codigo || '' })).sort((x, y) => x.n - y.n),
    com_rascunho: atuais.filter(a => a.tipo === 'manual' && a.inteira && !a.resolvida_em).map(a => a.n).sort((x, y) => x - y) };
}
/* Pendências que resolvem (04/12/2026): a questão que a rotina não completou sobe com o RASCUNHO (o que deu para
   ler), e o ADM abre direto nas Pendências para completar ou confirmar. Continua sendo do tipo 'manual'. */
// 12/12/2026: o caminho do Word original (D:\...\prova.docx · questão 54) fica inteiro; o resto continua só nome de arquivo
const arquivoDoWord = v => /^[A-Za-z]:\\/.test(String(v || '')) ? umaLinha(v, 400).replace(/[*?"<>|]/g, '') : umaLinha(v, 120).replace(/[\\/:*?"<>|]/g, '');
async function guardarRascunhoDoLote(env, request, autorId) {
  const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
  const prova = provaDoLote(body.prova), n = numeroDaQuestao(body.n);
  const motivo = umaLinha(body.motivo, 400) || 'questão não lida pela rotina';
  const total = Number.isInteger(body.total) && body.total >= n && body.total <= 999 ? body.total : 0;
  const dados = await dadosParaConserto(env, body.dados);
  const avisos = JSON.stringify(limparAvisosImportacao(body.avisos));
  const atual = await env.DB.prepare('SELECT tipo, resolvida_em FROM lote_pendencias WHERE prova = ? AND n = ?').bind(prova, n).first();
  if (atual && (atual.tipo !== 'manual' || atual.resolvida_em)) return { ok: true, guardado: false };
  await env.DB.prepare(
    "INSERT INTO lote_pendencias (prova, n, disciplina, tipo, motivo, autor_id, dados, avisos, total, arquivo) VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (prova, n) DO UPDATE SET dados = excluded.dados, avisos = excluded.avisos, total = excluded.total, arquivo = excluded.arquivo " +
    "WHERE lote_pendencias.tipo = 'manual' AND lote_pendencias.resolvida_em IS NULL")
    .bind(prova, n, umaLinha(body.disciplina, 60), motivo, autorId, dados, avisos, total, arquivoDoWord(body.arquivo)).run();
  return { ok: true, guardado: true };
}
/* O digitador reprovou uma questão que não conseguiu ajustar: ela vai INTEIRA para o ADM (02/12/2026), com o motivo.
   Aqui a questão pode estar incompleta (é por isso que ele mandou), então não passa pela validação de envio ao banco;
   passa pela mesma limpeza de conteúdo e as imagens têm de já estar guardadas (atlas:img/<id>) — nunca data URI no banco.
   Quando o ADM enviar ao banco, aí sim vale a validação completa. */
const CAMPOS_CONSERTO_RICOS = ['texto-base', 'comando', 'alt-a', 'alt-b', 'alt-c', 'alt-d', 'alt-e'];
async function ricoParaConserto(env, nome, v) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new HttpError(400, 'Campo inválido: ' + nome + '.');
  const texto = await normalizarImagens(env, v);
  if (htmlRecusado(texto)) throw new HttpError(400, 'O campo "' + nome + '" contém conteúdo não permitido.');
  for (const img of texto.match(/<img\b[^>]*>/gi) || []) {
    const src = (img.match(/\ssrc\s*=\s*"([^"]*)"/i) || [])[1] || '';
    if (!/^atlas:img\/[0-9a-f]{32}$/.test(src)) throw new HttpError(400, 'O campo "' + nome + '" tem uma imagem que não foi guardada no ATLAS. Tente de novo.');
  }
  return limparEspacos(texto);
}
async function dadosParaConserto(env, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Dados da questão inválidos.');
  const d = {};
  for (const campo of CAMPOS_CONSERTO_RICOS) d[campo] = await ricoParaConserto(env, campo, input[campo]);
  d.referencia = String(input.referencia ?? '').slice(0, 1000);
  d.gabarito = ['A', 'B', 'C', 'D', 'E'].includes(input.gabarito) ? input.gabarito : '';
  d.etapa = umaLinha(input.etapa, 20) || 'em';
  d.textos_extras = [];
  for (const t of Array.isArray(input.textos_extras) ? input.textos_extras.slice(0, MAX_TEXTOS_EXTRAS) : []) {
    if (t && typeof t === 'object') d.textos_extras.push({ texto: await ricoParaConserto(env, 'texto de apoio', t.texto), referencia: String(t.referencia ?? '').slice(0, 1000) });
  }
  if (!CAMPOS_CONSERTO_RICOS.some(c => d[c])) throw new HttpError(400, 'A questão está vazia.');
  const json = JSON.stringify(d);
  if (json.length > MAX_ITEM_BYTES) throw new HttpError(413, 'Questão grande demais para mandar ao Administrador.');
  return json;
}
async function mandarParaConsertar(env, request, user) {
  const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
  const prova = provaDoLote(body.prova), n = numeroDaQuestao(body.n);
  const motivo = umaLinha(body.motivo, 400);
  if (motivo.length < 5) throw new HttpError(400, 'Escreva o motivo: o que você não conseguiu ajustar nesta questão.');
  const total = Number.isInteger(body.total) && body.total >= n && body.total <= 999 ? body.total : 0;
  const dados = await dadosParaConserto(env, body.dados);
  const avisos = JSON.stringify(limparAvisosImportacao(body.avisos));
  const atual = await env.DB.prepare('SELECT tipo, resolvida_em FROM lote_pendencias WHERE prova = ? AND n = ?').bind(prova, n).first();
  if (atual && atual.tipo === 'eliminada') throw new HttpError(409, 'O Administrador já eliminou esta questão: ela não entra no banco.');
  if (atual && atual.resolvida_em) throw new HttpError(409, 'O Administrador já resolveu esta questão.');
  await env.DB.prepare(
    "INSERT INTO lote_pendencias (prova, n, disciplina, tipo, motivo, autor_id, dados, avisos, total, arquivo) VALUES (?, ?, ?, 'reprovada', ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (prova, n) DO UPDATE SET tipo = 'reprovada', disciplina = excluded.disciplina, motivo = excluded.motivo, autor_id = excluded.autor_id, dados = excluded.dados, " +
    "avisos = excluded.avisos, total = excluded.total, arquivo = excluded.arquivo, criado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') " +
    "WHERE lote_pendencias.tipo <> 'eliminada' AND lote_pendencias.resolvida_em IS NULL")
    .bind(prova, n, umaLinha(body.disciplina, 60), motivo, user.id, dados, avisos, total, arquivoDoWord(body.arquivo)).run();
  await registrar(env, 'lote_questao_para_consertar', { prova, n, motivo }, user.id);
  return { ok: true };
}
// O que o ADM recebe de uma questão para consertar. O caminho do Word é o da pasta do digitador em INSERIR QUESTÕES ATLAS.
function conserto(r) {
  let dados = null, avisos = [];
  try { dados = JSON.parse(r.dados); } catch { dados = null; }
  try { avisos = JSON.parse(r.avisos || '[]'); } catch { avisos = []; }
  return { id: r.id, prova: r.prova, n: r.n, total: r.total || 0, disciplina: r.disciplina, motivo: r.motivo, por: r.tipo === 'manual' ? 'leitura automática' : r.nome, em: r.criado_em,
    origem: r.tipo === 'manual' ? 'leitura' : 'digitador',
    // 12/12/2026: quando o lote traz o caminho do Word original (ex.: D:\...\prova.docx · questão 54), ele vai como está
    arquivo: /^[A-Za-z]:\\/.test(r.arquivo || '') ? r.arquivo : 'INSERIR QUESTÕES ATLAS\\' + r.nome + '\\' + (r.arquivo || r.prova) + '.docx', dados, avisos };
}
const dataBRcurta = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/');
async function listarPendenciasAdm(env) {
  const pendencias = [];
  const { results: lote } = await env.DB.prepare(
    "SELECT p.id, p.prova, p.n, p.disciplina, p.tipo, p.motivo, p.criado_em, p.dados, p.avisos, p.total, p.arquivo, u.nome, CASE WHEN u.papel = 'adm' THEN 'adm' ELSE 'digitador' END AS por " +
    "FROM lote_pendencias p JOIN usuarios u ON u.id = p.autor_id WHERE p.tipo IN ('manual','reprovada') AND p.resolvida_em IS NULL ORDER BY p.prova, p.n LIMIT 500").all();
  const porProva = new Map();
  for (const r of lote) {
    if (r.dados) {   // a questão veio inteira (do digitador) ou em rascunho (da leitura): o ADM vê ali mesmo, completa e envia
      const manual = r.tipo === 'manual';
      pendencias.push({ chave: 'consertar:' + r.id, tipo: 'consertar', pede: 'acao', icone: 'mao',
        titulo: 'Q' + String(r.n).padStart(2, '0') + ' · ' + (r.disciplina || '—') + ' · ' + r.prova,
        problema: manual ? umaLinha(r.motivo, 90) : 'Reprovada pelo digitador',
        sub: manual ? 'A leitura automática não completou esta questão: ' + umaLinha(r.motivo, 200) : 'Enviada por ' + r.nome + ' em ' + dataBRcurta(r.criado_em) + ' · "' + umaLinha(r.motivo, 160) + '"',
        botao: 'Abrir a questão', link: 'admin-enviar-lote.html?consertar=' + r.id, conserto: conserto(r) });
      continue;
    }
    if (!porProva.has(r.prova)) porProva.set(r.prova, []); porProva.get(r.prova).push(r);
  }
  for (const [prova, itens] of porProva) {
    const dig = [...new Set(itens.filter(i => i.por === 'digitador' && i.tipo === 'reprovada').map(i => i.nome))];
    pendencias.push({ chave: 'lote:' + prova, tipo: 'lote', pede: 'acao', icone: 'mao',
      titulo: itens.length + (itens.length === 1 ? ' questão para inserir à mão' : ' questões para inserir à mão'),
      sub: prova + (dig.length ? ' · reprovadas por ' + dig.join(', ') : '') + ' · ' + itens.map(i => 'Q' + String(i.n).padStart(2, '0')).join(', '),
      botao: 'Abrir lista',
      itens: itens.map(i => ({ id: i.id, n: i.n, disciplina: i.disciplina, tipo: i.tipo, motivo: i.motivo, por: i.por === 'adm' ? 'você' : i.nome, em: i.criado_em })) });
  }
  const { results: consertos } = await env.DB.prepare(
    "SELECT c.id, c.motivo, i.codigo, i.disciplina FROM consertos c JOIN itens i ON i.id = c.item_id WHERE c.situacao = 'pendente' ORDER BY c.id LIMIT 100").all();
  for (const c of consertos) pendencias.push({ chave: 'conserto:' + c.id, tipo: 'conserto', pede: 'acao', icone: 'conserto',
    titulo: 'Pedido de conserto da questão ' + c.codigo, sub: 'Supervisor de ' + c.disciplina + ' · "' + umaLinha(c.motivo, 160) + '"', botao: 'Abrir', link: 'admin-questoes.html' });
  const { results: impasses } = await env.DB.prepare(
    "SELECT p.id, i.codigo, s.disciplina, s.serie, s.tipo FROM avaliacao_pedidos p JOIN itens i ON i.id = p.item_id JOIN selecoes s ON s.id = p.selecao_id WHERE p.estado = 'adm' ORDER BY p.id LIMIT 100").all();
  for (const p of impasses) pendencias.push({ chave: 'impasse:' + p.id, tipo: 'impasse', pede: 'decisao', icone: 'impasse',
    titulo: 'Impasse na avaliação da prova ' + NOME_SERIE(p.serie) + ' ' + p.tipo, sub: p.disciplina + ' · questão ' + p.codigo + ' · professor e supervisor discordam', botao: 'Decidir', link: 'admin-avaliacoes.html' });
  const { results: fechadas } = await env.DB.prepare("SELECT id, serie, tipo, aviso FROM provas WHERE situacao = 'fechada' ORDER BY id LIMIT 50").all();
  for (const p of fechadas) pendencias.push({ chave: 'prova:' + p.id, tipo: 'prova', pede: 'acao', icone: 'prova',
    titulo: 'Prova ' + NOME_SERIE(p.serie) + ' ' + p.tipo + ' fechada, mas o caderno NÃO foi ao Diagramador', sub: umaLinha(p.aviso, 200) || 'Reenvie em Avaliações.', botao: 'Abrir', link: 'admin-avaliacoes.html' });
  const { results: retiradas } = await env.DB.prepare(
    "SELECT r.id, r.total, r.prazo_em, u.nome FROM retiradas r JOIN usuarios u ON u.id = r.usuario_id WHERE r.situacao = 'ativa' AND r.prazo_em <= ? ORDER BY r.prazo_em LIMIT 50").bind(hojeSP(env)).all();
  for (const r of retiradas) pendencias.push({ chave: 'retirada:' + r.id, tipo: 'retirada', pede: 'decisao', icone: 'retirada',
    titulo: 'Decidir a exclusão definitiva das ' + r.total + ' questões de ' + r.nome, sub: 'O prazo para desfazer terminou em ' + dataBRcurta(r.prazo_em) + '. Nada é apagado sem a sua confirmação.', botao: 'Decidir', link: 'admin.html' });
  const { results: avisos } = await env.DB.prepare('SELECT id, tipo, titulo, texto, link, criado_em FROM adm_avisos WHERE visto_em IS NULL ORDER BY id DESC LIMIT 50').all();
  for (const a of avisos) pendencias.push({ chave: 'aviso:' + a.id, tipo: 'aviso', pede: 'aviso', icone: a.tipo, aviso_id: a.id,
    titulo: a.titulo, sub: dataBRcurta(a.criado_em) + (a.texto ? ' · ' + a.texto : ''), botao: 'Marcar como visto', link: a.link || '' });
  const { results: eliminadas } = await env.DB.prepare(
    // Eliminada "vista" (resolvida_em preenchido) sai do quadro, mas continua eliminada e registrada (02/12/2026).
    "SELECT id, prova, n, disciplina, motivo, detalhe, criado_em, dados FROM lote_pendencias WHERE tipo = 'eliminada' AND resolvida_em IS NULL ORDER BY id DESC LIMIT 200").all();
  for (const e of eliminadas) { try { e.dados = e.dados ? JSON.parse(e.dados) : null; } catch { e.dados = null; } }   // para o "Ver questão"
  return { ok: true, total: pendencias.length, pendencias, eliminadas };
}
async function rotasPendenciasAdm(request, env, path, sessao) {
  if (path === '/api/adm/pendencias' && request.method === 'GET') return await listarPendenciasAdm(env);
  if (path === '/api/adm/medidas' && request.method === 'POST') return await gravarMedidas(env, request, sessao);
  if (path === '/api/adm/lote/pendencias' && request.method === 'POST') return await sincronizarPendenciasDoLote(env, request, await admUsuarioId(env));
  if (path === '/api/adm/lote/rascunho' && request.method === 'POST') return await guardarRascunhoDoLote(env, request, await admUsuarioId(env));
  if (path === '/api/adm/lote/eliminar' && request.method === 'POST') {
    // Só o ADM elimina: a questão não vai ao banco nem para inserir à mão; fica o registro, com o motivo.
    const body = await readJson(request, MAX_ITEM_BYTES + 64 * 1024);
    const prova = provaDoLote(body.prova), n = numeroDaQuestao(body.n);
    const motivo = umaLinha(body.motivo, 80), detalhe = umaLinha(body.detalhe, 400);
    // 07/12/2026: a questão vai junto, só para o ADM poder vê-la depois nas Pendências. Se não der para guardar, elimina assim mesmo.
    let dados = null;
    if (body.dados) { try { dados = await dadosParaConserto(env, body.dados); } catch { dados = null; } }
    if (!MOTIVOS_ELIMINAR.includes(motivo)) throw new HttpError(400, 'Escolha o motivo da eliminação.');
    if (motivo === 'Outro' && detalhe.length < 3) throw new HttpError(400, 'Explique o motivo da eliminação.');
    const autor = await admUsuarioId(env);
    await env.DB.prepare(
      "INSERT INTO lote_pendencias (prova, n, disciplina, tipo, motivo, detalhe, autor_id, dados) VALUES (?, ?, ?, 'eliminada', ?, ?, ?, ?) " +
      "ON CONFLICT (prova, n) DO UPDATE SET tipo = 'eliminada', disciplina = excluded.disciplina, motivo = excluded.motivo, detalhe = excluded.detalhe, " +
      "dados = COALESCE(excluded.dados, lote_pendencias.dados), " +
      "autor_id = excluded.autor_id, criado_em = strftime('%Y-%m-%dT%H:%M:%SZ','now'), resolvida_em = NULL")
      .bind(prova, n, umaLinha(body.disciplina, 60), motivo, detalhe, autor, dados).run();
    await registrar(env, 'lote_questao_eliminada', { adm: sessao.email, prova, n, motivo, detalhe }, autor);
    return { ok: true };
  }
  if (path === '/api/adm/pendencias/eliminadas/visto' && request.method === 'POST') {
    const r = await env.DB.prepare("UPDATE lote_pendencias SET resolvida_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE tipo = 'eliminada' AND resolvida_em IS NULL").run();
    await registrar(env, 'lote_eliminadas_vistas', { adm: sessao.email, quantas: r.meta.changes });
    return { ok: true, vistas: r.meta.changes };
  }
  const um = path.match(/^\/api\/adm\/pendencias\/lote\/(\d+)$/);
  if (um && request.method === 'GET') {
    const r = await env.DB.prepare("SELECT p.id, p.prova, p.n, p.disciplina, p.tipo, p.motivo, p.criado_em, p.dados, p.avisos, p.total, p.arquivo, u.nome FROM lote_pendencias p JOIN usuarios u ON u.id = p.autor_id " +
      "WHERE p.id = ? AND p.tipo IN ('manual','reprovada') AND p.resolvida_em IS NULL AND p.dados IS NOT NULL").bind(Number(um[1])).first();
    if (!r) throw new HttpError(404, 'Esta questão não está mais nas Pendências (já foi enviada ao banco ou eliminada).');
    return { ok: true, conserto: conserto(r) };
  }
  const m = path.match(/^\/api\/adm\/pendencias\/(lote|avisos)\/(\d+)\/(resolver|desfazer|visto)$/);
  if (m && request.method === 'POST') {
    const id = Number(m[2]);
    let feito = null;
    if (m[1] === 'lote' && m[3] === 'resolver') {
      feito = await env.DB.prepare("UPDATE lote_pendencias SET resolvida_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND tipo IN ('manual','reprovada') AND resolvida_em IS NULL RETURNING prova, n").bind(id).first();
      if (feito) await registrar(env, 'lote_pendencia_resolvida', { adm: sessao.email, prova: feito.prova, n: feito.n });
    } else if (m[1] === 'lote' && m[3] === 'desfazer') {
      feito = await env.DB.prepare("DELETE FROM lote_pendencias WHERE id = ? AND tipo = 'eliminada' RETURNING prova, n").bind(id).first();
      if (feito) await registrar(env, 'lote_eliminacao_desfeita', { adm: sessao.email, prova: feito.prova, n: feito.n });
    } else if (m[1] === 'lote' && m[3] === 'visto') {
      // a eliminação continua valendo (a tela do lote segue escondendo a questão); só sai do quadro
      feito = await env.DB.prepare("UPDATE lote_pendencias SET resolvida_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND tipo = 'eliminada' AND resolvida_em IS NULL RETURNING prova, n").bind(id).first();
    } else if (m[1] === 'avisos' && m[3] === 'visto') {
      feito = await env.DB.prepare("UPDATE adm_avisos SET visto_em = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND visto_em IS NULL RETURNING id").bind(id).first();
    } else throw new HttpError(404, 'Rota indisponível.');
    if (!feito) throw new HttpError(404, 'Esta pendência não existe mais.');
    return { ok: true };
  }
  return null;
}

// ---------- rotas da Administração ----------
async function rotasAdm(request, env, path) {
  if (path === '/api/adm/login' && request.method === 'POST') {
    if (!env.GOOGLE_CLIENT_ID || !env.ADMIN_EMAIL) throw new HttpError(503, 'Login do administrador não configurado.');
    const body = await readJson(request);
    const payload = await verifyGoogleIdToken(body.credential, env);
    if (payload.email.toLowerCase() !== env.ADMIN_EMAIL.toLowerCase()) {
      await registrar(env, 'adm_login_recusado', { email: payload.email });
      throw new HttpError(403, 'Esta conta Google não tem acesso à Administração.');
    }
    const sessao = await criarSessao(env, request, 'adm', payload.email.toLowerCase(), null, SESSAO_ADM_HORAS);
    await registrar(env, 'adm_login', { email: payload.email.toLowerCase(), lembrar: body.lembrar === true });
    const resposta = { ok: true, ...sessao, email: payload.email.toLowerCase(), nome: payload.name || '' };
    const portalProprio = portalDoProprioEndereco(request);
    if (body.lembrar === true && portalProprio) {
      resposta.__cookie = cookieLembrar(await criarLembrete(env, portalProprio, payload.email.toLowerCase()), LEMBRAR_DIAS * 86400);
      resposta.lembrar = true;
    }
    return resposta;
  }

  const sessao = await sessaoAtual(request, env, 'adm');
  const verComo = await rotaVerComoAdm(request, env, path, { sessao, readJson, criarSessao, erro: (st, m) => new HttpError(st, m) });
  if (verComo) return verComo;
  const redacaoLotes = await rotaLotesAdm(request, env, path, { hojeSP, registrar, sessao, readJson });
  if (redacaoLotes) return redacaoLotes;
  const redacaoAdm = await rotaRedacaoAdm(request, env, path, { readJson, hojeSP, registrar, emailEmUso, sessao });
  if (redacaoAdm) return redacaoAdm;
  const alunosAdm = await rotaAlunosAdm(request, env, path, { readJson, hojeSP, registrar, sessao });
  if (alunosAdm) return alunosAdm;
  const olimpiadasAdm = await rotaOlimpiadasAdm(request, env, path, { readJson, registrar, sessao });
  if (olimpiadasAdm) return olimpiadasAdm;
  if (path === '/api/adm/imagens' && request.method === 'POST') return await receberImagem(request, env, sessao.email);
  if (path === '/api/adm/imagens/migrar' && request.method === 'POST') return await migrarImagensAntigas(env, sessao);
  if (path === '/api/adm/imagens/situacao' && request.method === 'GET') {
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM item_versoes WHERE dados LIKE '%data:image/%'").first();
    return { ok: true, versoes_com_imagem_antiga: r.n, r2: !!env.IMAGENS };
  }
  if (path === '/api/adm/relatorio' && request.method === 'GET') return await relatorioProducao(env, new URL(request.url));
  if (path === '/api/adm/relatorio/conferencias' && request.method === 'GET') return await conferenciasDoProfessor(env, new URL(request.url));
  // Catalogação por mês (18/12/2026): o mês escolhido (ou o atual) e os meses do mesmo ano; Excel igual ao do e-mail.
  if ((path === '/api/adm/relatorio/catalogacao' || path === '/api/adm/relatorio/catalogacao.xlsx') && request.method === 'GET') {
    const atual = cicloDe(hojeSP(env)), pedido = cicloPorMes(new URL(request.url).searchParams.get('mes')) || atual;
    if (pedido.inicio > atual.fim) throw new HttpError(400, 'Este mês ainda não começou.');
    const ano = Number(pedido.mes.slice(0, 4));
    const meses = await mesesDoAno(env, ano, ano === Number(atual.mes.slice(0, 4)) ? atual : fimDoAno(ano), atual, pedido);
    const mes = meses.find(m => m.mes === pedido.mes) || { ...pedido, aberto: pedido.mes === atual.mes, linhas: await linhasDoCiclo(env, pedido) };
    if (path.endsWith('.xlsx')) return { __arquivo: true, tipo: TIPO_XLSX, nome: nomeXlsx(mes), corpo: await gerarXlsx(mes, meses, ano) };
    return { ok: true, mes, meses };
  }
  if (path === '/api/adm/itens/enviar' && request.method === 'POST') return await enviarSemClassificacao(env, request, await admUsuarioId(env), 'adm');
  if (path === '/api/adm/itens/grupo' && request.method === 'POST') return await criarGrupoSemClassificacao(env, request, await admUsuarioId(env), 'adm');
  if (path === '/api/adm/itens/repetidas' && request.method === 'POST') return await conferirRepetidasDoLote(env, request, VE_COMO_ADM);
  const pendenciasAdm = await rotasPendenciasAdm(request, env, path, sessao);
  if (pendenciasAdm) return pendenciasAdm;
  const retiradas = await rotasRetiradas(request, env, path, sessao);
  if (retiradas) return retiradas;
  const desempenhoAdm = await rotaDesempenhoAdm(request, env, path, { hojeSP, readJson, registrar, sessao });
  if (desempenhoAdm) return desempenhoAdm;
  const sharepointAdm = await rotaSharePointAdm(request, env, path);
  if (sharepointAdm) return sharepointAdm;
  const conferenciaAdm = await rotasConferenciaAdm(request, env, path, sessao);
  if (conferenciaAdm) return conferenciaAdm;
  const armazenamentoAdm = await rotasArmazenamentoAdm(request, env, path, sessao);
  if (armazenamentoAdm) return armazenamentoAdm;
  const backupAdm = await rotasBackupAdm(request, env, path, sessao);
  if (backupAdm) return backupAdm;
  const conteudoAdm = await rotaConteudoAdm(request, env, path, { hojeSP: () => hojeSP(env) });
  if (conteudoAdm) return conteudoAdm;
  const avaliacoesAdm = await rotaAvaliacoesAdm(request, env, path, { ...ajudantesAvaliacao(env), sessao });
  if (avaliacoesAdm) return avaliacoesAdm;
  const selecoesAdm = await rotasSelecoesAdm(request, env, path, new URL(request.url), sessao);
  if (selecoesAdm) return selecoesAdm;
  const provasAdm = await rotaProvasAdm(request, env, path, new URL(request.url), ajudantesProvas(env, sessao));
  if (provasAdm) return provasAdm;
  const calendarioAdm = await rotaCalendarioAdm(request, env, path, new URL(request.url), { readJson, registrar, sessao, hojeSP: () => hojeSP(env) });
  if (calendarioAdm) return calendarioAdm;
  const itensAdm = await rotasAdmItens(request, env, path, sessao);
  if (itensAdm) return itensAdm;

  if (path === '/api/adm/sessao' && request.method === 'GET') {
    return { ok: true, email: sessao.email, expira_em: sessao.expira_em };
  }
  if (path === '/api/adm/sair' && request.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(sessao.token_hash).run();
    if (portalDoProprioEndereco(request)) { await apagarLembrete(request, env); return { ok: true, __cookie: cookieLembrar('', 0) }; }
    return { ok: true };
  }
  if (path === '/api/adm/professores' && request.method === 'GET') {
    return { ok: true, disciplinas: DISCIPLINAS, professores: await listarProfessores(env), pessoas: await listarPessoas(env) };
  }
  /* Cadastros e funções: cadastro único de pessoas (várias funções por pessoa). */
  if (path === '/api/adm/pessoas' && request.method === 'GET') {
    return { ok: true, disciplinas: DISCIPLINAS, pessoas: await listarPessoas(env) };
  }
  /* Pessoas pela planilha: prévia (só confere) e importação (grava pelo mesmo salvarPessoa). */
  if ((path === '/api/adm/pessoas/previa' || path === '/api/adm/pessoas/importar') && request.method === 'POST') {
    const body = await readJson(request, 2 * 1024 * 1024);
    return await rotaPessoasPlanilha(env, path, body, { limparNome, limparEmail, limparAcessoAte, emailEmUso, DISCIPLINAS, registrar, sessao, hojeSP });
  }
  const pessoaMatch = path.match(/^\/api\/adm\/pessoas(?:\/(\d+))?$/);
  if (pessoaMatch && pessoaMatch[1] && request.method === 'DELETE') {
    await excluirPessoa(env, Number(pessoaMatch[1]), { registrar, sessao });
    return { ok: true, pessoas: await listarPessoas(env), professores: await listarProfessores(env) };
  }
  if (pessoaMatch && ((request.method === 'POST' && !pessoaMatch[1]) || (request.method === 'PUT' && pessoaMatch[1]))) {
    const id = await salvarPessoa(env, pessoaMatch[1] ? Number(pessoaMatch[1]) : null, await readJson(request),
      { limparNome, limparEmail, limparAcessoAte, emailEmUso, DISCIPLINAS, registrar, sessao });
    return { ok: true, id, pessoas: await listarPessoas(env), professores: await listarProfessores(env) };
  }
  if (path === '/api/adm/professores' && request.method === 'POST') {
    const body = await readJson(request);
    const digitador = body.digitador === true;
    const nome = limparNome(body.nome), email = limparEmail(body.email), disciplina = digitador ? null : limparDisciplina(body.disciplina);
    const acessoAte = limparAcessoAte(body.acesso_ate);
    const classificador = !digitador && body.classificador === true ? 1 : 0;   // força-tarefa: professor que classifica
    if (await emailEmUso(env, email)) throw new HttpError(409, 'Este e-mail já está cadastrado.');
    const result = await env.DB.prepare("INSERT INTO usuarios (nome, email, disciplina, papel, ativo, digitador, acesso_ate, classificador) VALUES (?, ?, ?, 'professor', 1, ?, ?, ?)")
      .bind(nome, email, disciplina, digitador ? 1 : 0, acessoAte, classificador).run();
    const id = result.meta?.last_row_id;
    await registrar(env, digitador ? 'digitador_cadastrado' : 'professor_cadastrado', { adm: sessao.email, id, nome, email, disciplina, acesso_ate: acessoAte });
    return { ok: true, id, professores: await listarProfessores(env), pessoas: await listarPessoas(env) };
  }
  const match = path.match(/^\/api\/adm\/professores\/(\d+)$/);
  if (match && request.method === 'PUT') {
    const id = Number(match[1]);
    const atual = await env.DB.prepare("SELECT id, nome, email, disciplina, papel, ativo, digitador, acesso_ate, classificador FROM usuarios WHERE id = ? AND papel IN ('professor','supervisor')")
      .bind(id).first();
    if (!atual) throw new HttpError(404, 'Professor não encontrado.');
    const body = await readJson(request);
    const nome = body.nome !== undefined ? limparNome(body.nome) : atual.nome;
    const email = body.email !== undefined ? limparEmail(body.email) : atual.email;
    const digitador = body.digitador !== undefined ? (body.digitador === true ? 1 : 0) : atual.digitador;
    const disciplina = digitador ? null : (body.disciplina !== undefined ? limparDisciplina(body.disciplina) : limparDisciplina(atual.disciplina));
    const ativo = body.ativo !== undefined ? (body.ativo ? 1 : 0) : atual.ativo;
    const acessoAte = body.acesso_ate !== undefined ? limparAcessoAte(body.acesso_ate) : atual.acesso_ate;
    if (email !== atual.email && await emailEmUso(env, email, id)) throw new HttpError(409, 'Este e-mail já está cadastrado.');
    // Quem muda de disciplina ou é desativado deixa de ser supervisor.
    const papel = (disciplina !== atual.disciplina || !ativo || digitador) ? 'professor' : atual.papel;
    const classificador = digitador ? 0 : (body.classificador !== undefined ? (body.classificador === true ? 1 : 0) : atual.classificador);
    const ops = [env.DB.prepare('UPDATE usuarios SET nome = ?, email = ?, disciplina = ?, ativo = ?, papel = ?, digitador = ?, acesso_ate = ?, classificador = ? WHERE id = ?')
      .bind(nome, email, disciplina, ativo, papel, digitador, acessoAte, classificador, id)];
    if (!classificador || !ativo || disciplina !== atual.disciplina) ops.push(env.DB.prepare('DELETE FROM reservas WHERE usuario_id = ?').bind(id));
    // Quem é desativado, vira digitador ou muda de disciplina devolve à fila as questões que ainda
    // não conferiu, para o ADM redistribuir. O que ele já conferiu continua valendo.
    if (!ativo || digitador || disciplina !== atual.disciplina)
      ops.push(env.DB.prepare("DELETE FROM conferencias WHERE professor_id = ? AND estado = 'esperando'").bind(id));
    await env.DB.batch(ops);
    await registrar(env, 'professor_alterado', { adm: sessao.email, id, antes: atual, depois: { nome, email, disciplina, ativo, papel, digitador, acesso_ate: acessoAte, classificador } });
    return { ok: true, professores: await listarProfessores(env), pessoas: await listarPessoas(env) };
  }
  if (path === '/api/adm/supervisor' && request.method === 'POST') {
    const body = await readJson(request);
    const disciplina = limparDisciplina(body.disciplina);
    const usuarioId = body.usuario_id === null || body.usuario_id === '' ? null : Number(body.usuario_id);
    if (usuarioId !== null) {
      const prof = await env.DB.prepare("SELECT id, disciplina, ativo, digitador FROM usuarios WHERE id = ? AND papel IN ('professor','supervisor')")
        .bind(usuarioId).first();
      if (!prof) throw new HttpError(404, 'Professor não encontrado.');
      if (prof.digitador === 1) throw new HttpError(400, 'Digitador não pode ser supervisor.');
      if (prof.disciplina !== disciplina) throw new HttpError(400, 'O supervisor precisa ser professor desta disciplina.');
      if (prof.ativo !== 1) throw new HttpError(400, 'Ative o professor antes de torná-lo supervisor.');
    }
    // Um supervisor por disciplina: o anterior volta a ser professor.
    await env.DB.batch([
      env.DB.prepare("UPDATE usuarios SET papel = 'professor' WHERE papel = 'supervisor' AND disciplina = ?").bind(disciplina),
      ...(usuarioId !== null ? [env.DB.prepare("UPDATE usuarios SET papel = 'supervisor' WHERE id = ?").bind(usuarioId)] : [])
    ]);
    await registrar(env, 'supervisor_definido', { adm: sessao.email, disciplina, usuario_id: usuarioId });
    return { ok: true, professores: await listarProfessores(env), pessoas: await listarPessoas(env) };
  }
  throw new HttpError(404, 'Rota indisponível.');
}

export default {
  async scheduled(event, envOriginal, ctx) {
    const env = Object.assign(Object.create(envOriginal || {}), { __ctx: ctx });
    // 8h de Belém (18/12/2026): só os e-mails programados; o resto continua na madrugada.
    if (event && event.cron === '0 11 * * *') {
      ctx.waitUntil(enviarRelatorioMensal(env).catch(async error => {
        console.error('ATLAS relatório mensal falhou:', error && error.message);
        await avisoAdm(env, 'sistema', 'Falhou hoje: relatório mensal da catalogação', 'O envio das 8h não terminou. Erro: ' + String((error && error.message) || error).slice(0, 300) +
          '\n\nEle será tentado de novo amanhã às 8h (até 3 dias depois da segunda). Avise quem cuida do ATLAS.', 'admin-relatorio.html').catch(() => {});
      }));
      ctx.waitUntil(enviarProgramados(env).catch(async error => {
        console.error('ATLAS envio programado falhou:', error && error.message);
        await avisoAdm(env, 'sistema', 'Falhou hoje: e-mail programado das 8h', 'O envio não terminou. Erro: ' + String((error && error.message) || error).slice(0, 300) +
          '\n\nEle será tentado de novo amanhã às 8h. Avise quem cuida do ATLAS.', 'admin.html').catch(() => {});
      }));
      return;
    }
    ctx.waitUntil((async () => {
      // Cada rotina por conta própria (17/12/2026): antes uma falha na cópia impedia o encerramento de 31/12, que só roda
      // nesse dia, e o erro ficava só no registro interno. Agora cada falha vira um aviso ao ADM, dentro do ATLAS.
      const rotina = async (nome, f) => {
        try { await f(); } catch (error) {
          console.error('ATLAS rotina diária falhou (' + nome + '):', error && error.message);
          await avisoAdm(env, 'sistema', 'Falhou hoje: ' + nome, 'A rotina automática da madrugada não terminou. Erro: ' + String((error && error.message) || error).slice(0, 300) +
            '\n\nAs outras rotinas do dia rodaram normalmente. Avise quem cuida do ATLAS.', 'admin.html');
        }
      };
      await rotina('cópia de segurança diária', () => fazerBackup(env, 'automatico'));
      await rotina('fechamento do mês da catalogação', () => fecharMesQueAcabou(env));
      /* 31/12: encerramento automático do ano da Redação (política de privacidade; apaga dados do ano e manda o relatório ao ADM) */
      await rotina('encerramento do ano da Redação', () => encerrarAnoAutomatico(env, { hojeSP, registrar, fazerBackup, listarBackups, avisoAdm }));
      await rotina('limpeza de alunos na virada do ano', () => limparAlunosVirada(env, hojeSP, registrar));
    })());
    ctx.waitUntil(lembrarRetiradas(env).catch(error => console.error('ATLAS lembrete de retiradas falhou:', error && error.message)));
    ctx.waitUntil(limparPdfCancelados(env).catch(error => console.error('ATLAS limpeza de PDFs cancelados falhou:', error && error.message)));
  },
  async fetch(request, envOriginal, ctx) {
    const env = Object.assign(Object.create(envOriginal || {}), { __ctx: ctx });
    const origin = request.headers.get('Origin');
    const url = new URL(request.url);
    if (url.hostname === 'idealolimpico.com.br' && /^\/atlas(\/|$)/.test(url.pathname)) {
      const r = redirecionarAtlasAntigo(url);
      return r || fetch(request);   // arquivos e páginas das Olimpíadas seguem para o GitHub Pages
    }
    if (request.method === 'OPTIONS') return reply(null, 204, origin);
    try {
      // "Ver como" do ADM: token só leitura. A trava é aqui, antes de qualquer rota.
      if (pedidoVerComo(request)) {
        const acesso = acessoVerComo(request.method, url.pathname);
        if (!acesso) throw new HttpError(403, 'Ver como: só leitura. Nada foi gravado.');
        if (acesso === 'ler') travarEnv(env);
      }
      if (url.pathname === '/api/saude' && request.method === 'GET') {
        const row = await env.DB.prepare("SELECT valor FROM meta WHERE chave = 'schema_versao'").first();
        const saude = { ok: true, banco: 'conectado', schema: row ? row.valor : null };
        // Segurança (17/12/2026): os detalhes da configuração só aparecem para o ADM logado; antes eram públicos.
        let adm = false;
        if (request.headers.get('Authorization')) { try { await sessaoAtual(request, env, 'adm'); adm = true; } catch { /* sem sessão de ADM: só o básico */ } }
        if (adm) Object.assign(saude, { modo: 'teste', avisos_ativos: env.ATLAS_AVISOS_ATIVOS === '1', codigo_supervisor: origemDoSegredo(env), envio: microsoftConfigurado(env) ? 'microsoft' : 'apps-script',
          portal_aluno: portalConfigurado(env), segredo_links: env.ATLAS_LINK_SECRET ? 'proprio' : 'reserva' });
        return reply(saude, 200, origin);
      }
      if (url.pathname === '/api/portal/codigo-aluno' && request.method === 'POST') {
        // Só servidor a servidor: navegador (com Origin) é recusado.
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        return reply(await enviarCodigoPortalAluno(request, env), 200, null);
      }
      if ((url.pathname === '/api/portal/desempenho' || url.pathname === '/api/portal/desempenho/paginas') && request.method === 'POST') {
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        return reply(await desempenhoPortal(request, env, url.pathname), 200, null);
      }
      if (url.pathname === '/api/portal/certificados' && request.method === 'POST') {
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        return reply(await certificadosPortal(request, env), 200, null);
      }
      if ((url.pathname === '/api/portal/aluno' || url.pathname === '/api/portal/aluno/confirmar') && request.method === 'POST') {
        // Dados do aluno para o Portal (o ATLAS é a base, 21/11/2026): só servidor a servidor, com o segredo do portal.
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        if (!portalConfigurado(env)) throw new HttpError(503, 'Indisponível.');
        await conferirSegredoPortal(request, env);
        return reply(await rotaAlunosPortal(env, url.pathname, await readJson(request, 4096), hojeSP), 200, null);
      }
      if (url.pathname === '/api/portal/catalogo' && request.method === 'GET') {
        // Catálogo das Olimpíadas (etapa 1, 13/12/2026): público e só leitura, para o portal das Olimpíadas.
        if (origin && portalDaOrigem(request) !== 'olimpiadas') throw new HttpError(403, 'Origem não permitida.');
        return reply(await catalogoPublico(env), 200, origin);
      }
      if ((url.pathname === '/api/portal/catalogo/validar' || url.pathname === '/api/portal/catalogo/literatura') && request.method === 'POST') {
        // Série, elegíveis e idade do aluno: só servidor a servidor, com o segredo do portal (o RA nunca vem do navegador).
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        if (!portalConfigurado(env)) throw new HttpError(503, 'Indisponível.');
        await conferirSegredoPortal(request, env);
        return reply(await rotaCatalogoPortal(env, url.pathname, await readJson(request, 1024)), 200, null);
      }
      if (url.pathname === '/api/portal/rpc' && request.method === 'POST') {
        // Operações do portal do aluno no ATLAS (etapa 2, 13/12/2026): só o proxy do portal, com o segredo.
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        if (!portalConfigurado(env)) throw new HttpError(503, 'Indisponível.');
        await conferirSegredoPortal(request, env);
        return reply(await rpcPortal(env, await readJson(request, 7 * 1024 * 1024 + 64 * 1024), { hmacHex, secureEqual, gerarCodigoAcesso, consultarLimiteLogin, enviarCodigo: enviarCodigoAlunoEmail, registrar, hojeSP, waitUntil: p => ctx.waitUntil(p),
          avisar: (e, ra, email, assunto, texto) => enviarEmail(e, email, 'IDEAL OLÍMPICO — ' + assunto, texto + '\n\n' + LINK_PORTAL, null, null, e.EMAIL_ALUNOS_CLOUDFLARE === 'true' ? REMETENTE_CODIGO_PORTAL : null) }), 200, null);
      }
      if (url.pathname === '/api/portal/aviso-aluno' && request.method === 'POST') {
        if (origin) throw new HttpError(403, 'Origem não permitida.');
        return reply(await enviarAvisoPortalAluno(request, env), 200, null);
      }
      if (url.pathname === '/api/login/codigo' && request.method === 'POST') {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        return reply(await solicitarCodigoAcesso(request, env), 200, origin);
      }
      if (url.pathname === '/api/login/verificar' && request.method === 'POST') {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        return reply(await verificarCodigoAcesso(request, env), 200, origin);
      }
      // Público: só diz se o ATLAS está em manutenção, para o aviso da página inicial.
      if (url.pathname === '/api/estado' && request.method === 'GET') {
        return reply({ ok: true, manutencao: emManutencao(env) }, 200, origin);
      }
      if (url.pathname === '/api/login/sessao' && request.method === 'GET') {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const sessao = await sessaoAtual(request, env, 'usuario');
        if (emFerias(env, true)) bloquearFerias(env);
        const usuario = await env.DB.prepare(
          "SELECT id, nome, email, disciplina, CASE WHEN digitador = 1 THEN 'digitador' ELSE papel END AS papel, classificador FROM usuarios WHERE id = ? AND ativo = 1 AND papel IN ('professor','supervisor') AND (acesso_ate IS NULL OR acesso_ate >= date('now','-3 hours'))"
        ).bind(sessao.usuario_id).first();
        if (!usuario) throw new HttpError(401, 'Acesso desativado. Entre novamente.');
        const digRedacao = await env.DB.prepare(
          "SELECT 1 AS ok FROM redacao_equipe WHERE usuario_id = ? AND digitalizador = 1 AND ativo = 1"
        ).bind(usuario.id).first();
        bloquearFerias(env, usuario.papel === 'digitador' || !!digRedacao);
        await bloquearManutencaoForaDaRedacao(env, usuario.id, '');
        return reply({ ok: true, usuario, expira_em: sessao.expira_em, ...(env.__verComo ? { ver_como: true } : {}) }, 200, origin);
      }
      if (url.pathname === '/api/login/sair' && request.method === 'POST') {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const sessao = await sessaoAtual(request, env, 'usuario');
        await env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(sessao.token_hash).run();
        return reply({ ok: true }, 200, origin);
      }
      if (url.pathname.startsWith('/img/') && request.method === 'GET') {
        return await entregarImagem(request, env, url);
      }
      if (url.pathname.startsWith('/provas/') && request.method === 'GET') {
        const a = await entregarProva(env, url, ajudantesProvas(env));
        if (a) return new Response(a.corpo, { status: 200, headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="' + a.nome + '"', 'X-Content-Type-Options': 'nosniff' } });
      }
      if (url.pathname === '/api/imagens/links' && request.method === 'POST') {
        // Renova links vencidos (ex.: rascunho guardado no navegador por alguns dias).
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        await usuarioDaSessao(request, env);
        const body = await readJson(request);
        const links = Array.isArray(body.links) ? body.links.slice(0, 100).map(String) : [];
        const novos = {};
        // Segurança (17/12/2026): só renova link que o servidor assinou e que venceu há pouco (o rascunho fica 7 dias no
        // navegador). Antes bastava mandar o código cru da imagem ("atlas:img/<id>") para receber um link novo, para sempre.
        const agoraSeg = Math.floor(Date.now() / 1000);
        for (const link of links) {
          const m = link.match(RE_LINK_IMG_INTEIRO);
          if (!m || Number(m[2]) < agoraSeg - RENOVAR_IMG_ATE_SEG) continue;
          if (!(await assinaturaDeLinkConfere(env, 'img:' + m[1] + ':' + m[2], m[3]))) continue;
          novos[link] = await linkImagem(env, m[1]);
        }
        return reply({ ok: true, links: novos }, 200, origin);
      }
      if (url.pathname === '/api/imagens' && request.method === 'POST') {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const user = await usuarioDaSessao(request, env);
        return reply(await receberImagem(request, env, user.email), 200, origin);
      }
      if (url.pathname === '/api/itens' || url.pathname.startsWith('/api/itens/')) {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        let respItens = await rotasItens(request, env, url.pathname);
        // O detalhe da questão (/api/itens/:codigo) também é usado pelo Supervisor: nomes viram código para ele.
        if ((await usuarioDaSessao(request, env)).papel === 'supervisor') respItens = await codificarNomes(respItens, await tabelaDeCodigos(env));
        return await replyAssinado(env, respItens, 200, origin);
      }
      if (url.pathname === '/api/conteudo') {
        // Conteúdo da prova (17/12/2026): o professor marca até onde do livro vai cobrar na prova do bimestre.
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const user = await usuarioDaSessao(request, env);
        return reply(await rotaConteudoProfessor(request, env, url.pathname, user, { readJson, registrar, hojeSP: () => hojeSP(env) }), 200, origin);
      }
      if (url.pathname === '/api/avaliacoes' || url.pathname.startsWith('/api/avaliacoes/')) {
        // Professor: avaliar as provas da sua disciplina e série (etapa B). As imagens das questões saem com link assinado.
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const user = await usuarioDaSessao(request, env);
        return await replyAssinado(env, await rotaAvaliacoesProfessor(request, env, url.pathname, user, ajudantesAvaliacao(env)), 200, origin);
      }
      if (url.pathname.startsWith('/api/classificar/')) {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        return await replyAssinado(env, await rotasClassificar(request, env, url.pathname), 200, origin);
      }
      if (url.pathname.startsWith('/api/supervisor/avaliacoes/')) {
        // Supervisor: painel da avaliação pelos professores (por código) e resposta aos pedidos de mudança (etapa C).
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const user = await usuarioDaSessao(request, env);
        if (user.papel !== 'supervisor') throw new HttpError(403, 'Área restrita ao Supervisor da disciplina.');
        return await replyAssinado(env, await rotaAvaliacoesSupervisor(request, env, url.pathname, user, ajudantesAvaliacao(env)), 200, origin);
      }
      if (url.pathname.startsWith('/api/supervisor/')) {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        return await replyAssinado(env, await codificarNomes(await rotasSupervisor(request, env, url.pathname, url), await tabelaDeCodigos(env)), 200, origin);
      }
      // Sair pelo próprio endereço (13/12/2026): apaga o lembrete e o cookie mesmo sem Bearer ou com ele vencido;
      // se houver sessão, encerra também. Pedido de outra origem segue a rota comum (exige sessão).
      if (url.pathname === '/api/adm/sair' && request.method === 'POST' && portalDoProprioEndereco(request)) {
        await apagarLembrete(request, env);
        const auth = request.headers.get('Authorization') || '';
        const tk = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        if (tk && tk.length <= 200) await env.DB.prepare("DELETE FROM sessoes WHERE token_hash = ? AND tipo = 'adm' AND portal = ?").bind(await sha256Hex(tk), portalDoProprioEndereco(request)).run();
        const r = reply({ ok: true }, 200, origin); r.headers.append('Set-Cookie', cookieLembrar('', 0)); return r;
      }
      if (url.pathname === '/api/adm/retomar' && request.method === 'POST') {
        return comCookie(reply(await retomarPeloLembrete(request, env), 200, origin));
      }
      if (url.pathname.startsWith('/api/adm/')) {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const resultado = await rotasAdm(request, env, url.pathname);
        if (resultado && resultado.__cookie !== undefined) { const c = resultado.__cookie; delete resultado.__cookie; const r = reply(resultado, 200, origin); r.headers.append('Set-Cookie', c); return r; }
        if (resultado?.__pdf) return respostaPdf(resultado, origin);
        if (resultado && resultado.__arquivo) {
          const headers = { 'Content-Type': resultado.tipo || 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
            'Content-Disposition': 'attachment; filename="' + resultado.nome + '"', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin',
            'Access-Control-Allow-Origin': origin };
          return new Response(resultado.corpo, { status: 200, headers });
        }
        return await replyAssinado(env, resultado, 200, origin);
      }
      if (url.pathname.startsWith('/api/redacao/')) {
        if (!ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'Origem não permitida.');
        const resultado = url.pathname.startsWith('/api/redacao/lotes') || url.pathname.startsWith('/api/redacao/envios')
          ? await rotaLotesUsuario(request, env, url.pathname, { sessaoAtual, hojeSP, registrar, readJson })
          : url.pathname.startsWith('/api/redacao/correcao')
            ? await rotaCorrecao(request, env, url.pathname, { sessaoAtual, hojeSP, registrar, readJson })
            : await rotaRedacaoUsuario(request, env, url.pathname, { sessaoAtual });
        return resultado?.__pdf ? respostaPdf(resultado, origin) : reply(resultado, 200, origin);
      }
      if (url.pathname.startsWith('/api/')) {
        throw new HttpError(404, 'Rota indisponível.');
      }
      throw new HttpError(404, 'Rota indisponível.');
    } catch (error) {
      if (error instanceof HttpError || error instanceof RedacaoError) return reply({ ok: false, error: error.message, ...(error.extra || {}) }, error.status, origin);
      return reply({ ok: false, error: 'Erro interno. Tente novamente.' }, 500, origin);
    }
  }
};
