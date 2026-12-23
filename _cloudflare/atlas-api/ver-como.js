// "Ver como" (15/12/2026, pedido do Marinho em 28/11): o ADM abre a tela de qualquer professor, supervisor ou pessoa
// da Redação, só para olhar. A sessão é comum ('usuario'), de até 60 min, mas o token começa com "ver_".
// O servidor guarda só o hash do token INTEIRO: quem tirar ou puser o "ver_" fica com um token que não existe (401).
// Trava em três camadas, todas aqui e aplicadas na entrada do servidor, antes de qualquer rota:
//   1. método: só GET (e sair / renovar links de imagem); rota fora da lista é recusada;
//   2. banco: só SELECT chega ao D1. Há telas que gravam só por abrir (ex.: "vi esta questão" em Avaliar provas);
//      nesse modo essa gravação é ignorada e a leitura segue;
//   3. arquivos e e-mails: nada é gravado no R2 e nenhum aviso sai.
// Não fica registro de quem olhou (decisão do Marinho em 29/11/2026).
import { soHorario } from './horarios.js';
export const PREFIXO_VER = 'ver_';
export const VER_COMO_HORAS = 1;

export function pedidoVerComo(request) {
  const a = request.headers.get('Authorization') || '';
  return a.startsWith('Bearer ') && a.slice(7).trim().startsWith(PREFIXO_VER);
}

const LEITURA = /^\/api\/(login\/sessao$|conteudo$|itens(\/|$)|avaliacoes(\/|$)|classificar\/|supervisor\/|redacao\/|coordenacao$|disponibilidade$)/;
/* 'ler' = segue com o banco travado; 'sair' = segue normal (apaga só a própria sessão); null = recusado. */
export function acessoVerComo(metodo, caminho) {
  if (metodo === 'GET' && LEITURA.test(caminho)) return 'ler';
  if (metodo === 'POST' && caminho === '/api/imagens/links') return 'ler';
  if (metodo === 'POST' && caminho === '/api/login/sair') return 'sair';
  return null;
}

const ESCRITA = /\b(INSERT|UPDATE|DELETE|REPLACE\s+INTO|CREATE|DROP|ALTER|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA)\b/i;
export function soConsulta(sql) {
  const s = String(sql).trim();
  if (/;\s*\S/.test(s)) return false;                       // mais de um comando numa frase: recusa
  if (/^SELECT\b/i.test(s)) return true;
  return /^WITH\b/i.test(s) && !ESCRITA.test(s);
}
const IGNORADO = Object.freeze({ success: true, results: [], meta: { changes: 0, last_row_id: 0, rows_written: 0 } });
const FRASE_IGNORADA = Object.freeze({
  __ignorada: true, bind() { return FRASE_IGNORADA; },
  async run() { return IGNORADO; }, async all() { return IGNORADO; }, async first() { return null; }, async raw() { return []; }
});
export function bancoSoLeitura(db) {
  return Object.freeze({
    prepare: sql => soConsulta(sql) ? db.prepare(sql) : FRASE_IGNORADA,
    async batch(frases) {
      const reais = frases.filter(f => !f.__ignorada);
      const r = reais.length ? await db.batch(reais) : [];
      let k = 0;
      return frases.map(f => f.__ignorada ? IGNORADO : (r || [])[k++]);
    },
    async exec() { throw new Error('Ver como: banco só para leitura.'); }
  });
}
function arquivosSoLeitura(r2) {
  const recusa = async () => { throw new Error('Ver como: arquivos só para leitura.'); };
  return r2 && Object.freeze({ get: (...a) => r2.get(...a), head: (...a) => r2.head(...a), list: (...a) => r2.list(...a), put: recusa, delete: recusa });
}
export function travarEnv(env) {
  env.__verComo = true;
  env.DB = bancoSoLeitura(env.DB);
  env.IMAGENS = arquivosSoLeitura(env.IMAGENS);
  env.EMAIL = undefined;
  env.ATLAS_AVISOS_ATIVOS = '0';
}

const SQL_PESSOAS =
  "SELECT u.id, u.nome, u.email, u.disciplina, u.papel, COALESCE(e.professor, 0) AS red_professor, COALESCE(e.digitalizador, 0) AS red_digitalizador, " +
  "EXISTS (SELECT 1 FROM coordenadores c WHERE c.usuario_id = u.id) AS coordenador " +
  "FROM usuarios u LEFT JOIN redacao_equipe e ON e.usuario_id = u.id AND e.ativo = 1 " +
  "WHERE u.ativo = 1 AND u.papel IN ('professor','supervisor') AND u.digitador = 0 " +
  "AND (u.acesso_ate IS NULL OR u.acesso_ate >= date('now','-3 hours')) " +
  "AND (u.disciplina IS NOT NULL OR e.professor = 1 OR e.digitalizador = 1 OR EXISTS (SELECT 1 FROM coordenadores c WHERE c.usuario_id = u.id)) ";
function publica(p) {
  const funcoes = [];
  if (p.disciplina && !soHorario(p.disciplina)) funcoes.push(p.papel);
  if (p.red_professor || p.red_digitalizador) funcoes.push('redacao');
  if (p.coordenador) funcoes.push('coordenacao');
  return { id: p.id, nome: p.nome, disciplina: p.disciplina, funcoes,
    redacao: [...(p.red_professor ? ['professor'] : []), ...(p.red_digitalizador ? ['digitalizador'] : [])] };
}
export async function rotaVerComoAdm(request, env, path, { sessao, readJson, criarSessao, erro }) {
  if (path !== '/api/adm/ver-como') return null;
  if (request.method === 'GET') {
    const { results } = await env.DB.prepare(SQL_PESSOAS + 'ORDER BY u.nome COLLATE NOCASE').all();
    return { ok: true, pessoas: results.map(publica).filter(p => p.funcoes.length) };   // só nos horários (Ciências, laboratórios) não tem tela para ver
  }
  if (request.method === 'POST') {
    const body = await readJson(request, 1024);
    const id = Number(body.usuario_id);
    if (!Number.isInteger(id) || id < 1) throw erro(400, 'Escolha a pessoa.');
    const p = await env.DB.prepare(SQL_PESSOAS + 'AND u.id = ?').bind(id).first();
    if (!p) throw erro(404, 'Pessoa não encontrada ou sem acesso ativo.');
    const pessoa = publica(p);
    const funcao = String(body.funcao || pessoa.funcoes[0]);
    if (!pessoa.funcoes.includes(funcao)) throw erro(400, 'Esta pessoa não tem essa função.');
    // nunca passa do fim do login do próprio ADM
    const s = await criarSessao(env, request, 'usuario', p.email, p.id, VER_COMO_HORAS, sessao.expira_em, PREFIXO_VER);
    return { ok: true, ...s, pessoa, funcao };
  }
  throw erro(405, 'Operação indisponível.');
}
