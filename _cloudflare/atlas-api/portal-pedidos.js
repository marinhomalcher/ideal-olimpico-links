// Portal das Olimpíadas no ATLAS, bloco C (13/12/2026): catálogo do aluno, pedidos, Pix e comprovante.
// Mesmas regras de Código.js do Apps Script (verificarInscricaoExistente, verificarCarrinhoAluno, criarPedido,
// listarPedidosAluno, cancelarPedidoAluno, obterPixPedido, enviarComprovantePedido, getCatalogoGrupo,
// getOpcoesLiteratura, validarCompeticaoSerie). Cada inscrição é um pedido com o seu próprio Pix (V2.13).
// Comprovantes no R2 (binding IMAGENS, pasta comprovantes/). Chamado por rpcPortal (portal-aluno.js).
import { RedacaoError } from './redacao-cadastros.js';
import { catalogoPublico, rotaCatalogoPortal } from './olimpiadas.js';

const erro = mensagem => { throw new RedacaoError(400, mensagem); };
const ATIVO = "status NOT IN ('CANCELADO', 'INVÁLIDO')";
const COMPROVANTE_MAX = 5 * 1024 * 1024;
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const texto = (v, max) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const moeda = v => Math.round((Number(v) || 0) * 100) / 100;
const valorPix = n => Number.isFinite(n) && n > 0 && n <= 99999.99 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;
const dinheiro = v => 'R$ ' + moeda(v).toFixed(2).replace('.', ',');
function dataHoraBelem(isoTxt) {
  const d = new Date(Date.parse(isoTxt) - 3 * 3600e3).toISOString();
  return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) + ' ' + d.slice(11, 16);
}
function idComMomento(prefixo, ms, bytes) {
  const m = new Date(ms - 3 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return prefixo + '-' + m.slice(0, 8) + '-' + m.slice(8) + '-' + Array.from(a, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function mensagemDuplicidade(status) {
  if (status === 'AGUARDANDO COMPROVANTE') return 'Você já possui um pedido criado para esta competição. Envie o comprovante do pedido existente; não crie uma nova inscrição.';
  if (status === 'INSCRIÇÃO OFICIAL CONCLUÍDA') return 'Sua inscrição oficial para esta competição já foi concluída. Não é necessário realizar uma nova inscrição.';
  if (status === 'PAGAMENTO CONFIRMADO') return 'Seu pagamento para esta competição já foi confirmado e a inscrição está em processamento. Não faça um novo pagamento.';
  if (status === 'AGUARDANDO CONFERÊNCIA') return 'Você já enviou uma solicitação para esta competição e o pagamento está aguardando conferência. Não envie uma nova inscrição.';
  return 'Esta matrícula já possui uma solicitação ativa para esta competição. Não é necessário iniciar outra.';
}
const inscricaoAtiva = (env, ra, compId) => env.DB.prepare(`SELECT status FROM portal_pedidos WHERE ra = ? AND competicao_id = ? AND ${ATIVO}`).bind(ra, compId).first();
const idCompeticao = v => { const s = texto(v, 100); if (!s) erro('Competição não informada.'); return s; };
function listaIds(v) {
  if (!Array.isArray(v)) erro('Seleção inválida.');
  const ids = [...new Set(v.map(x => texto(x, 100)).filter(Boolean))];
  if (!ids.length) erro('Nenhuma competição selecionada.');
  if (ids.length > 30) erro('Quantidade de seleções inválida.');
  return ids;
}

/* ---------- catálogo do aluno ---------- */
async function getCatalogoGrupo(ctx, [grupo]) {
  const g = texto(grupo, 30).toUpperCase();
  const cat = await catalogoPublico(ctx.env);
  if (!cat.home.some(x => x.id === g)) erro('Grupo inválido.');
  return cat.competicoes.filter(c => c.grupoId === g);
}
async function getOpcoesLiteratura(ctx, [t]) {
  const { aluno } = await ctx.sessao(t);
  const r = await rotaCatalogoPortal(ctx.env, '/api/portal/catalogo/literatura', { ra: aluno.ra });
  return { nome: r.nome, opcoes: r.opcoes.map(o => ({ ...o, valorPendente: !(o.valor > 0) })) };
}
async function validarCompeticaoSerie(ctx, [id, t]) {
  const { aluno } = await ctx.sessao(t);
  const compId = idCompeticao(id);
  const existente = await inscricaoAtiva(ctx.env, aluno.ra, compId);
  if (existente) return { ok: false, duplicada: true, statusInscricao: existente.status, mensagem: mensagemDuplicidade(existente.status) };
  const r = await rotaCatalogoPortal(ctx.env, '/api/portal/catalogo/validar', { ra: aluno.ra, competicao: compId });
  if (!r.pode) return { ok: false, mensagem: r.mensagem };
  return { ok: true, nome: r.nome, serie: r.serie, nivel: r.nivel, aviso: r.aviso, competicao: r.competicao, selecionavel: r.selecionavel, valorPendente: !(r.competicao.valor > 0) };
}

/* ---------- pedidos ---------- */
async function verificarInscricaoExistente(ctx, [t, id]) {
  const { aluno } = await ctx.sessao(t);
  const compId = idCompeticao(id);
  const { competicoes } = await catalogoPublico(ctx.env);
  const comp = competicoes.find(c => c.id === compId);
  if (!comp) erro('Competição não localizada.');
  const r = await inscricaoAtiva(ctx.env, aluno.ra, compId);
  return r ? { existe: true, competicao: comp.competicao, status: r.status, mensagem: mensagemDuplicidade(r.status) } : { existe: false, competicao: comp.competicao };
}
async function verificarCarrinhoAluno(ctx, [t, ids]) {
  const { aluno } = await ctx.sessao(t);
  const lista = listaIds(ids);
  const { competicoes } = await catalogoPublico(ctx.env);
  const conflitos = [];
  for (const id of lista) {
    const comp = competicoes.find(c => c.id === id);
    if (!comp) erro('Uma das competições selecionadas não foi localizada.');
    if (comp.status !== 'ABERTA' || !(comp.valor > 0)) erro('Uma das competições selecionadas não está disponível para inscrição.');
    const r = await inscricaoAtiva(ctx.env, aluno.ra, id);
    if (r) conflitos.push({ id, competicao: comp.competicao, status: r.status, mensagem: mensagemDuplicidade(r.status) });
  }
  return { ok: conflitos.length === 0, conflitos };
}
/* Elegibilidade conferida no servidor, como validarElegibilidadePedido_: devolve o nível (ou a categoria). */
async function elegibilidade(ctx, aluno, comp) {
  if (comp.grupoId === 'LITERATURA') {
    const r = await rotaCatalogoPortal(ctx.env, '/api/portal/catalogo/literatura', { ra: aluno.ra });
    if (!r.opcoes.some(o => o.id === comp.id)) erro('A competição ' + comp.competicao + ' não está disponível para a idade do aluno.');
    return comp.categoria || '';
  }
  const r = await rotaCatalogoPortal(ctx.env, '/api/portal/catalogo/validar', { ra: aluno.ra, competicao: comp.id });
  if (!r.pode) erro('A competição ' + comp.competicao + ': ' + r.mensagem);
  return r.nivel || '';
}
async function criarPedido(ctx, [t, ids]) {
  const { aluno } = await ctx.sessao(t);
  const lista = listaIds(ids);
  const { competicoes } = await catalogoPublico(ctx.env);
  const agora = ctx.agora(), criadoEm = iso(agora);
  const novos = [];
  for (const id of lista) {
    const comp = competicoes.find(c => c.id === id);
    if (!comp) erro('Uma das competições selecionadas não foi localizada.');
    if (comp.status !== 'ABERTA' || !comp.permiteInscricao || !(comp.valor > 0)) erro('A competição ' + comp.competicao + ' não está disponível para inscrição neste momento.');
    const valor = moeda(comp.valor);
    if (!valorPix(valor)) erro('A competição ' + comp.competicao + ' possui um valor inválido para Pix. Confira o valor configurado no portal.');
    const existente = await inscricaoAtiva(ctx.env, aluno.ra, id);
    if (existente) erro(mensagemDuplicidade(existente.status));
    novos.push({ id: idComMomento('PED', agora, 3), comp, valor, nivel: await elegibilidade(ctx, aluno, comp) });
  }
  const db = ctx.env.DB;
  try {
    // Tudo ou nada (batch do D1). O índice único impede duas inscrições ativas iguais, mesmo em pedidos simultâneos.
    await db.batch(novos.map(n => db.prepare('INSERT INTO portal_pedidos (id, ra, competicao_id, competicao, olimpiada, edicao, nivel, valor, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(n.id, aluno.ra, n.comp.id, n.comp.competicao, n.comp.olimpiada, n.comp.edicao, n.nivel, n.valor, criadoEm, criadoEm)));
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) erro(mensagemDuplicidade('AGUARDANDO COMPROVANTE'));
    throw e;
  }
  const totalGeral = moeda(novos.reduce((s, n) => s + n.valor, 0));
  await ctx.evento('pedidos_criados', aluno.ra, novos.map(n => n.id + '=' + n.valor).join('; '));
  if (aluno.email_pessoal) {
    for (const n of novos) {
      ctx.emSegundoPlano(ctx.avisar(aluno.ra, aluno.email_pessoal, 'Sua solicitação de inscrição foi registrada',
        'Olá ' + aluno.nome + ',\n\nSua solicitação para ' + (n.comp.olimpiada || n.comp.competicao) + ' foi registrada.\nPedido: ' + n.id + '\nValor: ' + dinheiro(n.valor) +
        '\nSituação: aguardando comprovante.\n\nAcesse Meus Pedidos no portal para consultar o Pix e enviar o comprovante.').catch(() => {}));
    }
  }
  const resumo = novos.map(n => ({ pedidoId: n.id, total: n.valor, statusPedido: 'AGUARDANDO COMPROVANTE', statusPagamento: 'AGUARDANDO COMPROVANTE',
    item: { id: n.comp.id, competicao: n.comp.competicao, valor: n.valor, nivel: n.nivel } }));
  return { ok: true, quantidade: resumo.length, totalGeral, emailAvisosEnviados: aluno.email_pessoal ? resumo.length : 0, pedidos: resumo,
    pedidoId: resumo.length === 1 ? resumo[0].pedidoId : '', total: resumo.length === 1 ? resumo[0].total : totalGeral,
    statusPedido: 'AGUARDANDO COMPROVANTE', statusPagamento: 'AGUARDANDO COMPROVANTE', itens: resumo.map(x => x.item) };
}
async function listarPedidosAluno(ctx, [t]) {
  const { aluno } = await ctx.sessao(t);
  const hoje = new Date(ctx.agora() - 3 * 3600e3).toISOString().slice(0, 10);
  // Some da área do aluno no dia seguinte à prova (como no Apps Script); o registro continua no banco.
  const r = await ctx.env.DB.prepare(`SELECT p.* FROM portal_pedidos p LEFT JOIN olimp_competicoes c ON c.id = p.competicao_id
    WHERE p.ra = ? AND p.${ATIVO} AND (c.data_prova IS NULL OR c.data_prova >= ?) ORDER BY p.criado_em DESC, p.id DESC`).bind(aluno.ra, hoje).all();
  const pedidos = r.results.map(p => ({ pedidoId: p.id, criadoEm: dataHoraBelem(p.criado_em), valorTotal: p.valor, statusPedido: p.status, statusPagamento: p.status,
    ultimoMotivoRejeicao: p.motivo_rejeicao || '',
    itens: [{ inscricaoId: p.id, idCompeticao: p.competicao_id, competicao: p.competicao, olimpiada: p.olimpiada, edicao: p.edicao, nivel: p.nivel, valor: p.valor,
      statusPagamento: p.status, statusInscricaoOficial: p.status === 'INSCRIÇÃO OFICIAL CONCLUÍDA' ? 'CONCLUÍDA' : 'PENDENTE' }] }));
  return { ok: true, quantidade: pedidos.length, pedidos };
}
async function pedidoDoAluno(ctx, ra, id) {
  const pid = texto(id, 100);
  if (!pid) erro('Pedido inválido.');
  const p = await ctx.env.DB.prepare('SELECT * FROM portal_pedidos WHERE id = ?').bind(pid).first();
  if (!p) erro('Pedido não localizado.');
  if (p.ra !== ra) erro('Este pedido não pertence ao aluno autenticado.');
  return p;
}
async function cancelarPedidoAluno(ctx, [t, id]) {
  const { aluno } = await ctx.sessao(t);
  const p = await pedidoDoAluno(ctx, aluno.ra, id);
  if (p.status === 'CANCELADO') return { ok: true, pedidoId: p.id, mensagem: 'Este pedido já estava removido.' };
  if (p.status !== 'AGUARDANDO COMPROVANTE') erro('Esta inscrição não pode mais ser removida pelo aluno. Se já enviou comprovante ou realizou o pagamento, procure a equipe do Ideal Olímpico.');
  if (p.comprovante_hash) erro('Já existe comprovante vinculado a este pedido. A remoção deve ser analisada pela equipe do Ideal Olímpico.');
  const agora = iso(ctx.agora());
  const r = await ctx.env.DB.prepare("UPDATE portal_pedidos SET status = 'CANCELADO', observacoes = TRIM(observacoes || ' ' || ?), atualizado_em = ? WHERE id = ? AND ra = ? AND status = 'AGUARDANDO COMPROVANTE' AND comprovante_hash IS NULL")
    .bind('Cancelado pelo aluno antes do envio de comprovante em ' + dataHoraBelem(agora) + '.', agora, p.id, aluno.ra).run();
  if (!r.meta.changes) erro('A inscrição vinculada já avançou no fluxo de pagamento e não pode ser removida automaticamente.');
  await ctx.evento('pedido_cancelado', aluno.ra, p.id + ' / ' + p.competicao);
  return { ok: true, pedidoId: p.id, competicao: p.competicao, mensagem: 'Inscrição removida com sucesso.' };
}

/* ---------- Pix (BR Code estático, padrão do Banco Central; o mesmo do Apps Script) ---------- */
const utf8 = s => new TextEncoder().encode(s);
function campo(id, valor) { const v = String(valor ?? ''); const n = utf8(v).length; if (n > 99) erro('Campo Pix excedeu o tamanho permitido.'); return id + String(n).padStart(2, '0') + v; }
const pixTexto = (t, max) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export function crc16(s) {
  let crc = 0xFFFF;
  for (const b of utf8(s)) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
export function payloadPix(chave, recebedor, cidade, valor, txid) {
  const tx = String(txid || '***').replace(/[^A-Za-z0-9*]/g, '').slice(0, 25) || '***';
  const p = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', String(chave).trim())) + campo('52', '0000') + campo('53', '986') +
    campo('54', moeda(valor).toFixed(2)) + campo('58', 'BR') + campo('59', pixTexto(recebedor, 25)) + campo('60', pixTexto(cidade, 15)) + campo('62', campo('05', tx)) + '6304';
  return p + crc16(p);
}
async function configPix(env) {
  const r = await env.DB.prepare("SELECT chave, valor FROM portal_config WHERE chave IN ('PIX_CHAVE', 'PIX_RECEBEDOR', 'PIX_CIDADE', 'PIX_INSTITUICAO')").all();
  return Object.fromEntries(r.results.map(x => [x.chave, String(x.valor || '').trim()]));
}
async function obterPixPedido(ctx, [t, id]) {
  const { aluno } = await ctx.sessao(t);
  const p = await pedidoDoAluno(ctx, aluno.ra, id);
  if (!valorPix(p.valor)) erro('Este pedido possui um valor inválido para Pix. Confira o pedido antes de tentar novamente.');
  if (p.status !== 'AGUARDANDO COMPROVANTE') erro('Este pedido não está disponível para um novo pagamento via Pix.');
  const cfg = await configPix(ctx.env);
  if (!cfg.PIX_CHAVE || !cfg.PIX_RECEBEDOR || !cfg.PIX_CIDADE) erro('O Pix ainda não está configurado. Procure a equipe do Ideal Olímpico.');
  const txid = p.id.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 25) || '***';
  await ctx.evento('pix_gerado', aluno.ra, p.id + ' = ' + p.valor);
  return { ok: true, pedidoId: p.id, total: p.valor, chave: cfg.PIX_CHAVE, recebedor: cfg.PIX_RECEBEDOR, cidade: cfg.PIX_CIDADE, instituicao: cfg.PIX_INSTITUICAO || '',
    txid, pixCopiaCola: payloadPix(cfg.PIX_CHAVE, cfg.PIX_RECEBEDOR, cfg.PIX_CIDADE, p.valor, txid) };
}

/* ---------- comprovante (PDF, JPG ou PNG até 5 MB) ---------- */
function mimeReal(b) {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2D) return 'application/pdf';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A) return 'image/png';
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  return '';
}
const EXT = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' };
async function enviarComprovantePedido(ctx, [t, id, arquivo]) {
  const { aluno } = await ctx.sessao(t);
  if (!arquivo || typeof arquivo !== 'object' || Array.isArray(arquivo)) erro('Selecione um comprovante para enviar.');
  const nome = String(arquivo.nome || 'comprovante').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'comprovante';
  const declarado = String(arquivo.mimeType || '').trim().toLowerCase();
  const b64 = String(arquivo.base64 || '').replace(/\s/g, '');
  if (!b64) erro('O arquivo do comprovante está vazio.');
  if (b64.length > Math.ceil(COMPROVANTE_MAX * 4 / 3) + 4096) erro('O comprovante excede o limite de 5 MB.');
  let bytes;
  try { const bin = atob(b64); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); } catch { erro('Não foi possível ler o arquivo enviado.'); }
  if (!bytes.length) erro('O arquivo do comprovante está vazio.');
  if (bytes.length > COMPROVANTE_MAX) erro('O comprovante excede o limite de 5 MB.');
  const mime = mimeReal(bytes);
  if (!mime) erro('Formato inválido. Envie somente PDF, JPG ou PNG.');
  if (declarado && EXT[declarado] && declarado !== mime) erro('O conteúdo do arquivo não corresponde ao formato informado.');
  const p = await pedidoDoAluno(ctx, aluno.ra, id);
  if (p.status === 'AGUARDANDO CONFERÊNCIA') erro('Já existe um comprovante aguardando conferência para este pedido.');
  if (p.status !== 'AGUARDANDO COMPROVANTE') erro('Este pedido não está disponível para envio de comprovante.');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  if (await ctx.env.DB.prepare('SELECT 1 FROM portal_pedidos WHERE comprovante_hash = ?').bind(hash).first()) erro('Este comprovante já foi utilizado em outro pedido.');
  if (!ctx.env.IMAGENS) erro('O envio de comprovantes está indisponível no momento. Tente novamente mais tarde.');
  const agora = ctx.agora(), quando = iso(agora);
  const chave = 'comprovantes/' + p.id.slice(4, 8) + '/' + p.id + '/' + quando.replace(/[-:]/g, '') + EXT[mime];
  await ctx.env.IMAGENS.put(chave, bytes, { httpMetadata: { contentType: mime }, customMetadata: { pedido: p.id, ra: aluno.ra, sha256: hash } });
  let r;
  try {
    r = await ctx.env.DB.prepare(`UPDATE portal_pedidos SET status = 'AGUARDANDO CONFERÊNCIA', motivo_rejeicao = '', comprovante_chave = ?, comprovante_hash = ?, comprovante_nome = ?,
      comprovante_mime = ?, comprovante_bytes = ?, comprovante_em = ?, atualizado_em = ? WHERE id = ? AND ra = ? AND status = 'AGUARDANDO COMPROVANTE'`)
      .bind(chave, hash, nome, mime, bytes.length, quando, quando, p.id, aluno.ra).run();
  } catch (e) {
    await ctx.env.IMAGENS.delete(chave);
    if (/UNIQUE/i.test(String(e && e.message))) erro('Este comprovante já foi utilizado em outro pedido.');
    throw e;
  }
  if (!r.meta.changes) { await ctx.env.IMAGENS.delete(chave); erro('Este pedido não está disponível para envio de comprovante.'); }
  await ctx.evento('comprovante_enviado', aluno.ra, p.id + '; ' + hash.slice(0, 12));
  return { ok: true, pedidoId: p.id, pagamentoId: p.id, status: 'AGUARDANDO CONFERÊNCIA', arquivoNome: nome, tamanhoBytes: bytes.length, enviadoEm: dataHoraBelem(quando) };
}

export const OPERACOES_PEDIDOS = {
  getCatalogoGrupo: [1, getCatalogoGrupo, false], getOpcoesLiteratura: [1, getOpcoesLiteratura, true], validarCompeticaoSerie: [2, validarCompeticaoSerie, true],
  verificarInscricaoExistente: [2, verificarInscricaoExistente, true], verificarCarrinhoAluno: [2, verificarCarrinhoAluno, true], criarPedido: [2, criarPedido, true],
  listarPedidosAluno: [1, listarPedidosAluno, true], cancelarPedidoAluno: [2, cancelarPedidoAluno, true], obterPixPedido: [2, obterPixPedido, true],
  enviarComprovantePedido: [3, enviarComprovantePedido, true]
};
