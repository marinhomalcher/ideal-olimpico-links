// Portal das Olimpíadas no ATLAS: operações que o portal do aluno hoje pede ao Apps Script (etapa 2, 13/12/2026).
// Entrada única servidor a servidor: POST /api/portal/rpc { method, args }, com o segredo do portal, chamada pelo
// proxy ideal-olimpico-producao. A resposta tem o formato do Apps Script ({ ok, data } ou { ok:false, error }),
// para o portal.js não mudar. Bloco A: login por código no e-mail, acesso lembrado, confirmação de cadastro,
// pedido de correção e sair. Regras copiadas de LoginCodigo.js, LembrarAcesso.js e Código.js do Apps Script.
import { RedacaoError } from './redacao-cadastros.js';
import { validarContatos } from './alunos.js';
import { catalogoPublico } from './olimpiadas.js';
import { OPERACOES_PEDIDOS } from './portal-pedidos.js';
import { OPERACOES_RESULTADOS } from './portal-resultados.js';

const erro = mensagem => { throw new RedacaoError(400, mensagem); };
const CODIGO_TTL_S = 600, CODIGO_MAX_TENTATIVAS = 5, SESSAO_TTL_S = 1800, LEMBRAR_DIAS = 10;
const DOMINIO_ALUNO = '@aluno.grupoideal.com.br';
const MSG_SESSAO = 'Sua sessão expirou. Identifique-se novamente.';
const MSG_CODIGO = 'Código inválido ou expirado. Confira o código ou peça um novo.';
const MSG_LEMBRAR = 'Seu acesso lembrado expirou. Identifique-se novamente.';
const MSG_PENDENTE = 'Existe uma solicitação de alteração cadastral aguardando conferência da equipe do Ideal Olímpico. O acesso permanecerá bloqueado até a revisão ser concluída.';
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';

function matricula(v) {
  const s = String(v ?? '').trim();
  if (!/^\d{1,15}$/.test(s)) erro('Informe a matrícula (somente números).');
  return s;
}
function token(v) { const s = String(v ?? ''); return /^[0-9a-f]{64}$/.test(s) ? s : ''; }
function aleatorioHex(bytes) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); }
const digitos = v => String(v ?? '').replace(/\D/g, '');
function mascararCpf(c) { const d = digitos(c); return d.length === 11 ? '***.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-**' : ''; }
function formatarCpf(c) { const d = digitos(c); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : ''; }
function formatarWhatsapp(w) { const d = digitos(w).replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : String(w || ''); }

async function evento(ctx, acao, ra, detalhe) { try { await ctx.registrar(ctx.env, 'portal_' + acao, { ra, detalhe }); } catch {} }
async function pendente(env, ra) { return !!(await env.DB.prepare("SELECT 1 FROM portal_solicitacoes WHERE ra = ? AND status = 'PENDENTE'").bind(ra).first()); }
const buscarAluno = (env, ra) => env.DB.prepare('SELECT * FROM alunos WHERE ra = ?').bind(ra).first();

function respostaSessao(tokenClaro, a, ano) {
  const anoConf = a.confirmado_em ? Number(a.confirmado_em.slice(0, 4)) : 0;
  return { status: 'OK', sessao: tokenClaro, aluno: {
    matricula: a.ra, nome: a.nome, dataNascimento: a.nascimento, unidade: a.unidade, serie: a.serie, segmento: a.segmento,
    email: a.email_institucional || (a.ra + DOMINIO_ALUNO), cpfMascarado: mascararCpf(a.cpf), cpfPendente: digitos(a.cpf).length !== 11, cpf: formatarCpf(a.cpf),
    whatsappAluno: formatarWhatsapp(a.whatsapp_aluno), responsavelNome: a.responsavel, responsavelVinculo: a.responsavel_vinculo,
    responsavelWhatsapp: formatarWhatsapp(a.responsavel_whatsapp), emailPessoal: a.email_pessoal || '',
    contatosConfirmadosAno: anoConf, contatosConfirmadosNesteAno: anoConf === ano, anoAtual: ano, atlas: true } };
}
async function abrirSessao(ctx, a, origem = 'codigo', lembreteHash = null) {
  const claro = aleatorioHex(32), agora = ctx.agora();
  await ctx.env.DB.prepare('DELETE FROM portal_sessoes_aluno WHERE expira_em < ?').bind(iso(agora)).run();
  await ctx.env.DB.prepare('DELETE FROM portal_lembretes WHERE expira_em < ?').bind(iso(agora)).run();
  await ctx.env.DB.prepare('INSERT INTO portal_sessoes_aluno (token_hash, ra, cadastro_confirmado, origem, lembrete_hash, criado_em, expira_em) VALUES (?, ?, 0, ?, ?, ?, ?)')
    .bind(await ctx.hash(claro), a.ra, origem, lembreteHash, iso(agora), iso(agora + SESSAO_TTL_S * 1000)).run();
  return respostaSessao(claro, a, ctx.ano());
}
/* Confere a sessão (e renova 30 min). Aluno fora da lista ou com correção pendente derruba a sessão. */
export async function validarSessaoAluno(ctx, tokenBruto, exigirConfirmado = true) {
  const t = token(tokenBruto);
  if (!t) erro(MSG_SESSAO);
  const h = await ctx.hash(t), agora = ctx.agora();
  const s = await ctx.env.DB.prepare('SELECT * FROM portal_sessoes_aluno WHERE token_hash = ? AND expira_em > ?').bind(h, iso(agora)).first();
  if (!s) erro(MSG_SESSAO);
  if (s.ghost_adm_hash) {
    if (!LEITURA_GHOST.has(ctx.operacao)) erro('Modo de observação: esta ação não está disponível.');
    const adm = await ctx.env.DB.prepare("SELECT 1 FROM sessoes WHERE token_hash = ? AND tipo = 'adm' AND portal = 'olimpiadas' AND expira_em > ?")
      .bind(s.ghost_adm_hash, iso(agora)).first();
    if (!adm) erro(MSG_SESSAO);
  }
  const a = await buscarAluno(ctx.env, s.ra);
  if (!a) { await ctx.env.DB.prepare('DELETE FROM portal_sessoes_aluno WHERE token_hash = ?').bind(h).run(); erro('Sua sessão não pôde ser validada. Identifique-se novamente.'); }
  if (!s.ghost_adm_hash && await pendente(ctx.env, s.ra)) { await ctx.env.DB.prepare('DELETE FROM portal_sessoes_aluno WHERE token_hash = ?').bind(h).run(); erro('Este cadastro está aguardando revisão da equipe do Ideal Olímpico.'); }
  if (exigirConfirmado && !s.cadastro_confirmado) erro('Confirme seus dados cadastrais antes de acessar as competições.');
  if (!s.ghost_adm_hash) await ctx.env.DB.prepare('UPDATE portal_sessoes_aluno SET expira_em = ? WHERE token_hash = ?').bind(iso(agora + SESSAO_TTL_S * 1000), h).run();
  return { sessao: s, aluno: a, hash: h };
}

/* ---------- operações ---------- */
async function solicitarCodigoAluno(ctx, [m]) {
  const ra = matricula(m), { env } = ctx;
  const resposta = { ok: true, email: ra + DOMINIO_ALUNO,
    mensagem: 'Se a matrícula estiver cadastrada, enviamos um código de 6 dígitos para ' + ra + DOMINIO_ALUNO + '. Ele vale 10 minutos.' };
  // Todos os limites valem igual para matrícula cadastrada ou não, ANTES de consultar a lista.
  const intervalo = await ctx.limite('portal-intervalo:' + ra, 60, 1);
  if (!intervalo.permitido) erro('Aguarde 1 minuto antes de pedir outro código.');
  const porRa = await ctx.limite('portal-ra:' + ra, 3600, 10);
  if (!porRa.permitido) erro('Muitos códigos pedidos para esta matrícula. Aguarde ' + porRa.aguardeMinutos + ' minutos.');
  // Segurança (17/12/2026): o teto geral (a caixa envia no máximo 30 e-mails por minuto) só é gasto por matrícula que
  // existe. Antes era gasto por qualquer pedido: 25 pedidos por minuto com matrículas inventadas faziam todo aluno de
  // verdade receber "Muitos alunos entrando agora", sem sair nenhum e-mail e sem ninguém perceber.
  // Matrícula inventada conta num contador à parte, com as mesmas consultas, e recebe a mesma resposta: o tempo e a
  // mensagem continuam iguais para quem existe ou não.
  const a = await buscarAluno(env, ra);
  const livre = (await ctx.espiar('portal-total-minuto', 60, 25)) && (await ctx.espiar('portal-total-hora', 3600, 1200));
  const qual = a ? '' : '-fora';
  await ctx.limite('portal-total-minuto' + qual, 60, 25); await ctx.limite('portal-total-hora' + qual, 3600, 1200);
  if (!livre) erro('Muitos alunos entrando agora. Tente de novo em 1 minuto.');
  // O envio corre depois da resposta. Falha no envio não aparece para quem pediu; o aluno pede de novo depois de 1 minuto.
  ctx.emSegundoPlano((async () => {
    if (!a) { await evento(ctx, 'codigo_matricula_fora', ra, ''); return; }
    const codigo = ctx.gerarCodigo(), h = await ctx.hash('codigo:' + ra + ':' + codigo);
    await env.DB.prepare('INSERT INTO portal_codigos (ra, codigo_hash, tentativas, expira_em) VALUES (?, ?, 0, ?) ON CONFLICT(ra) DO UPDATE SET codigo_hash = excluded.codigo_hash, tentativas = 0, expira_em = excluded.expira_em')
      .bind(ra, h, iso(ctx.agora() + CODIGO_TTL_S * 1000)).run();
    if (await ctx.enviarCodigo(ra, codigo)) { await evento(ctx, 'codigo_enviado', ra, ''); return; }
    await env.DB.prepare('DELETE FROM portal_codigos WHERE ra = ? AND codigo_hash = ?').bind(ra, h).run();   // só esta emissão
    await evento(ctx, 'codigo_envio_falhou', ra, '');
  })().catch(e => console.error('portal codigo', e && e.message)));
  return resposta;
}
async function autenticarAlunoCodigo(ctx, [m, c]) {
  const ra = matricula(m), codigo = String(c ?? '').trim(), { env } = ctx;
  if (!/^\d{6}$/.test(codigo)) erro('Digite o código de 6 dígitos que chegou no seu e-mail.');
  const tentativa = await ctx.limite('portal-tentativa:' + ra, 900, 10);
  if (!tentativa.permitido) erro('Muitas tentativas de acesso foram realizadas. Aguarde alguns minutos e tente novamente.');
  // Gasta a tentativa ANTES de comparar, num UPDATE só: palpites simultâneos não passam de 5 por código.
  const reg = await env.DB.prepare('UPDATE portal_codigos SET tentativas = tentativas + 1 WHERE ra = ? AND tentativas < ? AND expira_em > ? RETURNING codigo_hash, tentativas')
    .bind(ra, CODIGO_MAX_TENTATIVAS, iso(ctx.agora())).first();
  // Sem vaga: só recusa. Não apaga nada (a tentativa que pegou a última vaga pode estar em uso); o próximo pedido substitui a emissão.
  if (!reg) { await evento(ctx, 'login_falha', ra, 'codigo ausente, esgotado ou expirado'); erro(MSG_CODIGO); }
  if (!ctx.igual(reg.codigo_hash, await ctx.hash('codigo:' + ra + ':' + codigo))) {
    await evento(ctx, 'login_falha', ra, 'codigo errado');
    erro(MSG_CODIGO);
  }
  // Usa uma vez só: apaga e confere que foi este pedido que apagou (dois envios simultâneos não abrem duas sessões).
  const apagou = await env.DB.prepare('DELETE FROM portal_codigos WHERE ra = ? AND codigo_hash = ?').bind(ra, reg.codigo_hash).run();
  if (!apagou.meta.changes) erro(MSG_CODIGO);
  const a = await buscarAluno(env, ra);
  if (!a) erro(MSG_CODIGO);
  if (await pendente(env, ra)) return { status: 'CADASTRO_PENDENTE', mensagem: MSG_PENDENTE };
  await evento(ctx, 'login_ok', ra, 'codigo');
  return abrirSessao(ctx, a);
}
/* Chave no formato que o portal.js aceita: L + RA(5) + vencimento(8 hex) + identificador aleatório (64 hex).
   Vale só se o hash do identificador estiver em portal_lembretes, com o mesmo RA e dentro do vencimento absoluto. */
async function lembrarAcessoAluno(ctx, [t]) {
  const { sessao, aluno, hash } = await validarSessaoAluno(ctx, t, false);
  if (sessao.origem !== 'codigo') erro('Para lembrar este aparelho, entre com o código enviado ao seu e-mail.');
  if (!/^\d{5}$/.test(aluno.ra)) erro('Não foi possível lembrar este acesso neste aparelho.');   // formato da chave no portal.js
  const ateMs = ctx.agora() + LEMBRAR_DIAS * 86400000, ate = Math.floor(ateMs / 1000);
  const id = aleatorioHex(32), idHash = await ctx.hash('lembrete:' + id);
  // Uma transação (batch do D1): apaga o lembrete anterior desta sessão, cria o novo e liga à sessão, tudo só se a
  // sessão ainda existir e tiver sido aberta por código. Duas emissões simultâneas: a segunda apaga a da primeira.
  const db = ctx.env.DB;
  await db.batch([
    db.prepare("DELETE FROM portal_lembretes WHERE id_hash = (SELECT lembrete_hash FROM portal_sessoes_aluno WHERE token_hash = ? AND origem = 'codigo')").bind(hash),
    db.prepare("INSERT INTO portal_lembretes (id_hash, ra, criado_em, expira_em) SELECT ?, ra, ?, ? FROM portal_sessoes_aluno WHERE token_hash = ? AND origem = 'codigo'")
      .bind(idHash, iso(ctx.agora()), iso(ate * 1000), hash),
    db.prepare("UPDATE portal_sessoes_aluno SET lembrete_hash = ? WHERE token_hash = ? AND origem = 'codigo'").bind(idHash, hash)
  ]);
  if (!await db.prepare('SELECT 1 FROM portal_lembretes WHERE id_hash = ?').bind(idHash).first()) erro(MSG_SESSAO);
  await evento(ctx, 'lembrar_acesso', aluno.ra, LEMBRAR_DIAS + ' dias');
  return { chave: 'L' + aluno.ra + ate.toString(16).padStart(8, '0') + id, ate: ate * 1000 };
}
async function retomarSessaoAluno(ctx, [chave]) {
  const m = /^L(\d{5})([0-9a-f]{8})([0-9a-f]{64})$/.exec(String(chave ?? ''));
  if (!m) erro(MSG_LEMBRAR);
  const idHash = await ctx.hash('lembrete:' + m[3]);
  const l = await ctx.env.DB.prepare('SELECT * FROM portal_lembretes WHERE id_hash = ? AND expira_em > ?').bind(idHash, iso(ctx.agora())).first();
  if (!l || !ctx.igual(l.ra, m[1])) { await evento(ctx, 'lembrar_invalido', m[1], ''); erro(MSG_LEMBRAR); }
  const a = await buscarAluno(ctx.env, l.ra);
  if (!a) erro(MSG_LEMBRAR);
  if (await pendente(ctx.env, a.ra)) return { status: 'CADASTRO_PENDENTE', mensagem: MSG_PENDENTE };
  await evento(ctx, 'login_ok', a.ra, 'lembrado');
  return abrirSessao(ctx, a, 'lembrete', idHash);
}
async function confirmarCadastroAluno(ctx, [t, contatos]) {
  const { aluno: a, hash } = await validarSessaoAluno(ctx, t, false);
  const dados = { ...(contatos && typeof contatos === 'object' && !Array.isArray(contatos) ? contatos : {}) };
  delete dados.atlas;   // prova da fase de transição (Apps Script + ATLAS); aqui a sessão já é do ATLAS
  // CPF: página antiga sem o campo mantém o CPF da lista (e exige quando a lista está sem CPF).
  if ((dados.cpf === undefined || dados.cpf === null || dados.cpf === '') && digitos(a.cpf).length === 11) dados.cpf = a.cpf;
  const v = validarContatos(dados, a.segmento);
  const agora = iso(ctx.agora());
  await ctx.env.DB.prepare('UPDATE alunos SET cpf = ?, email_pessoal = ?, whatsapp_aluno = ?, responsavel = ?, responsavel_vinculo = ?, responsavel_whatsapp = ?, confirmado_em = ?, atualizado_em = ? WHERE ra = ?')
    .bind(v.cpf, v.emailPessoal, v.whatsappAluno, v.responsavelNome, v.responsavelVinculo, v.responsavelWhatsapp, agora, agora, a.ra).run();
  await ctx.env.DB.prepare('UPDATE portal_sessoes_aluno SET cadastro_confirmado = 1 WHERE token_hash = ?').bind(hash).run();
  if (digitos(a.cpf) !== v.cpf) await evento(ctx, 'cpf_atualizado', a.ra, (mascararCpf(a.cpf) || 'vazio') + ' -> ' + mascararCpf(v.cpf));
  await evento(ctx, 'cadastro_confirmado', a.ra, String(ctx.ano()));
  return { ok: true, mensagem: 'Dados confirmados com sucesso.', home: (await catalogoPublico(ctx.env)).home };
}
async function solicitarAlteracaoCadastral(ctx, [t, descricao]) {
  const { aluno: a, hash } = await validarSessaoAluno(ctx, t, false);
  const texto = String(descricao ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (texto.length < 5) erro('Descreva qual dado precisa ser corrigido.');
  const agora = ctx.agora();
  const momento = new Date(agora - 3 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const id = 'SC-' + momento.slice(0, 8) + '-' + momento.slice(8) + '-' + aleatorioHex(3).toUpperCase();
  await ctx.env.DB.prepare('INSERT INTO portal_solicitacoes (id, ra, nome, unidade, serie, descricao, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, a.ra, a.nome || '', a.unidade || '', a.serie || '', texto, iso(agora)).run();
  await ctx.env.DB.prepare('DELETE FROM portal_sessoes_aluno WHERE ra = ?').bind(a.ra).run();
  await ctx.env.DB.prepare('DELETE FROM portal_lembretes WHERE ra = ?').bind(a.ra).run();
  await evento(ctx, 'alteracao_solicitada', a.ra, id);
  const msg = ['Olá! Somos da equipe do Ideal Olímpico.', '', 'Identificamos uma solicitação de correção cadastral durante o acesso ao Portal de Inscrições.', '',
    'Protocolo: ' + id, 'Aluno: ' + a.nome, 'Matrícula: ' + a.ra, 'Unidade: ' + a.unidade, 'Série: ' + a.serie, '', 'Dado que precisa ser corrigido:', texto].join('\n');
  const cfg = await ctx.env.DB.prepare("SELECT valor FROM portal_config WHERE chave = 'WHATSAPP_OLIMPIADAS'").first();
  const numero = digitos(cfg && cfg.valor);
  const url = numero.length >= 10 ? 'https://wa.me/' + (numero.startsWith('55') ? numero : '55' + numero) + '?text=' + encodeURIComponent(msg) : '';
  void hash;
  return { ok: true, protocolo: id, mensagem: 'Sua solicitação foi registrada sob o protocolo ' + id + '. Por segurança, o acesso ficará bloqueado até a equipe corrigir o cadastro.',
    mensagemWhatsapp: msg, whatsappUrl: url, whatsappConfigurado: !!url };
}
/* Sair: aceita o token da sessão ou a chave lembrada do aparelho (o portal manda as duas). Cada exclusão é uma transação. */
async function encerrarSessaoAluno(ctx, [t]) {
  const db = ctx.env.DB, bruto = String(t ?? '');
  const chave = /^L(\d{5})([0-9a-f]{8})([0-9a-f]{64})$/.exec(bruto);
  if (chave) {
    const idHash = await ctx.hash('lembrete:' + chave[3]);
    await db.batch([
      db.prepare('UPDATE portal_sessoes_aluno SET lembrete_hash = NULL WHERE lembrete_hash = ? AND ra = ?').bind(idHash, chave[1]),
      db.prepare('DELETE FROM portal_lembretes WHERE id_hash = ? AND ra = ?').bind(idHash, chave[1])
    ]);
    return { ok: true };
  }
  const tk = token(bruto);
  if (tk) {
    const h = await ctx.hash(tk);
    await db.batch([
      db.prepare('DELETE FROM portal_lembretes WHERE id_hash = (SELECT lembrete_hash FROM portal_sessoes_aluno WHERE token_hash = ?)').bind(h),
      db.prepare('DELETE FROM portal_sessoes_aluno WHERE token_hash = ?').bind(h)
    ]);
  }
  return { ok: true };
}

const LEITURA_GHOST = new Set(['verComoAluno', 'encerrarSessaoAluno', 'getOpcoesLiteratura', 'validarCompeticaoSerie',
  'verificarInscricaoExistente', 'verificarCarrinhoAluno', 'listarPedidosAluno', 'meuDesempenho',
  'paginasDesempenho', 'minhasConquistas', 'meusCertificados']);
async function verComoAluno(ctx, [t]) {
  const { sessao, aluno } = await ctx.sessao(t);
  if (!sessao.ghost_adm_hash) erro('Esta sessão não é uma sessão de observação do ADM.');
  return { ...respostaSessao(String(t), aluno, ctx.ano()), verComo: true,
    home: (await catalogoPublico(ctx.env)).home, expira_em: sessao.expira_em };
}

// Cria uma sessão de observação sem expor token em URL, válida no máximo até o fim da sessão do ADM.
export async function iniciarVerComoAluno(env, raBruto, adm, deps) {
  const ra = matricula(raBruto), aluno = await buscarAluno(env, ra);
  if (!aluno) throw new RedacaoError(404, 'Aluno não localizado no cadastro do ATLAS.');
  const agora = Date.now(), limiteAdm = Date.parse(adm.expira_em);
  if (!Number.isFinite(limiteAdm) || limiteAdm <= agora) throw new RedacaoError(401, 'A sessão do ADM expirou. Entre novamente.');
  const claro = aleatorioHex(32), expira = iso(Math.min(agora + SESSAO_TTL_S * 1000, limiteAdm));
  await env.DB.prepare("INSERT INTO portal_sessoes_aluno (token_hash, ra, cadastro_confirmado, origem, criado_em, expira_em, ghost_adm_hash) VALUES (?, ?, 1, 'codigo', ?, ?, ?)")
    .bind(await deps.hmacHex(env.PORTAL_ATLAS_SECRET, 'portal-aluno:' + claro), ra, iso(agora), expira, adm.token_hash).run();
  return { sessao: claro, ra, expira_em: expira };
}

const OPERACOES = { solicitarCodigoAluno: [1, solicitarCodigoAluno], autenticarAlunoCodigo: [2, autenticarAlunoCodigo], confirmarCadastroAluno: [2, confirmarCadastroAluno],
  solicitarAlteracaoCadastral: [2, solicitarAlteracaoCadastral], encerrarSessaoAluno: [1, encerrarSessaoAluno], lembrarAcessoAluno: [1, lembrarAcessoAluno],
  retomarSessaoAluno: [1, retomarSessaoAluno], verComoAluno: [1, verComoAluno], ...OPERACOES_PEDIDOS, ...OPERACOES_RESULTADOS };
export const OPERACOES_PORTAL = Object.freeze(Object.keys(OPERACOES));

/* deps: { hmacHex, secureEqual, gerarCodigoAcesso, consultarLimiteLogin, enviarCodigo(env, ra, codigo), registrar, hojeSP } */
export async function rpcPortal(env, body, deps) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.hasOwn(OPERACOES, body.method) || !Array.isArray(body.args) ||
      body.args.length !== OPERACOES[body.method][0]) return { ok: false, error: 'Operação não permitida.' };
  const segredo = env.PORTAL_ATLAS_SECRET;
  const ctx = { env, operacao: body.method, registrar: deps.registrar,
    agora: () => { const t = env.ATLAS_AGORA_TESTE; return t && !Number.isNaN(Date.parse(t)) ? Date.parse(t) : Date.now(); },
    ano: () => Number(deps.hojeSP(env).slice(0, 4)), hojeSP: deps.hojeSP,
    hash: texto => deps.hmacHex(segredo, 'portal-aluno:' + texto), igual: deps.secureEqual, gerarCodigo: deps.gerarCodigoAcesso,
    limite: async (chave, janela, max) => deps.consultarLimiteLogin(env, await deps.hmacHex(segredo, chave), janela, max),
    // Olha o contador sem gastar: true se ainda cabe mais um pedido na janela.
    espiar: async (chave, janela, max) => {
      const r = await env.DB.prepare('SELECT janela_inicio, quantidade FROM login_rate_limits WHERE chave = ?').bind(await deps.hmacHex(segredo, chave)).first();
      return !(r && Number(r.janela_inicio) + janela > Math.floor(Date.now() / 1000) && Number(r.quantidade) >= max);
    },
    enviarCodigo: (ra, codigo) => deps.enviarCodigo(env, ra, codigo),
    emSegundoPlano: p => (deps.waitUntil ? deps.waitUntil(p) : p),
    avisar: (ra, email, assunto, texto) => (deps.avisar ? deps.avisar(env, ra, email, assunto, texto) : Promise.resolve(false)) };
  ctx.sessao = t => validarSessaoAluno(ctx, t);
  ctx.evento = (acao, ra, detalhe) => evento(ctx, acao, ra, detalhe);
  try {
    return { ok: true, data: await OPERACOES[body.method][1](ctx, body.args) };
  } catch (e) {
    if (e instanceof RedacaoError) return { ok: false, error: e.message };
    console.error('portal rpc', body.method, e && e.message);
    return { ok: false, error: 'Falha na operação. Tente novamente em instantes.' };
  }
}
