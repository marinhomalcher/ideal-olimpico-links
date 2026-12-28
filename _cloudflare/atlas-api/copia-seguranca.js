// Cópia de segurança do banco (D1) para o R2, pasta "backups/", escrita aos poucos (28/12/2026).
// Em 28/12/2026 a cópia manual (230 MB num pedido só, quase 2 minutos sem resposta) terminou em "Sem conexão com o
// servidor" no navegador. A causa provável é a conexão parada por tempo demais; não foi confirmada no registro. Agora a cópia manual anda em etapas curtas (cada uma grava no máximo 24 MB) e a tela mostra
// o avanço. A automática e a de antes das exclusões continuam num pedido só, com o mesmo código (cpu_ms no wrangler.toml).
// - O arquivo sobe em partes de 8 MB e só aparece na lista quando fecha. Cópia interrompida não vira cópia nem apaga as antigas.
// - Entre as etapas, o ponto onde parou fica no R2 em "copia-andamento/" (estado.json e a sobra que não completou uma parte).
export const PARTE_COPIA = 8 * 1024 * 1024;   // R2: partes de tamanho igual (mínimo de 5 MiB), menos a última
const PASTA = 'copia-andamento/', ESTADO = PASTA + 'estado.json';
const PARTES_POR_ETAPA = 3, TEMPO_POR_ETAPA = 8000;
const enc = new TextEncoder();
const opcoes = st => ({ httpMetadata: { contentType: 'application/json' }, customMetadata: { origem: st.origem } });
const emPartes = env => typeof env.IMAGENS.createMultipartUpload === 'function';

export async function iniciarCopia(env, origem, criado, tabelas) {
  const st = { id: crypto.randomUUID(), nome: 'backups/atlas-' + criado.replace(/[:]/g, '-') + '.json', criado, origem, tabelas,
    tabela: 0, ultimo: -1, aberta: false, primeira: true, comecou: false, fim: false, partes: [], bytes: 0, itens: 0, linhas: 0, etapa: 0, resto: null, upload: null };
  let envio = null;
  if (emPartes(env)) { envio = await env.IMAGENS.createMultipartUpload(st.nome, opcoes(st)); st.upload = envio.uploadId || null; }
  return { st, envio };
}

// Anda com a cópia até acabar ou até o limite da etapa. Devolve a sobra (bytes que não completaram uma parte).
export async function andarCopia(env, st, envio, { sobra = null, inteiro = null, partesMax = Infinity, tempoMax = Infinity } = {}) {
  const inicio = Date.now(); let fila = sobra && sobra.length ? [sobra] : [], naFila = sobra ? sobra.length : 0, feitas = 0;
  const despejar = async final => {
    while (naFila >= PARTE_COPIA || (final && naFila > 0)) {
      const tam = Math.min(PARTE_COPIA, naFila), parte = new Uint8Array(tam);
      for (let pos = 0; pos < tam;) {
        const p = fila[0], cabe = Math.min(p.length, tam - pos);
        parte.set(p.subarray(0, cabe), pos); pos += cabe;
        if (cabe === p.length) fila.shift(); else fila[0] = p.subarray(cabe);
      }
      naFila -= tam; feitas++;
      if (envio) st.partes.push(await envio.uploadPart(st.partes.length + 1, parte)); else inteiro.push(parte);
    }
  };
  const escrever = async texto => { const b = enc.encode(texto); fila.push(b); naFila += b.length; st.bytes += b.length; if (naFila >= PARTE_COPIA) await despejar(false); };
  if (!st.comecou) { await escrever('{"atlas_backup":1,"criado_em":' + JSON.stringify(st.criado) + ',"origem":' + JSON.stringify(st.origem) + ',"tabelas":{'); st.comecou = true; }
  while (st.tabela < st.tabelas.length) {
    const tabela = st.tabelas[st.tabela];
    if (!st.aberta) { await escrever((st.tabela ? ',' : '') + JSON.stringify(tabela) + ':['); st.aberta = true; st.primeira = true; st.ultimo = -1; }
    const { results } = await env.DB.prepare('SELECT rowid AS _rowid, * FROM ' + tabela + ' WHERE rowid > ? ORDER BY rowid LIMIT 500').bind(st.ultimo).all();
    let bloco = '';
    for (const r of results) {
      st.ultimo = r._rowid; const { _rowid, ...resto } = r;
      bloco += (st.primeira ? '' : ',') + JSON.stringify(resto); st.primeira = false; st.linhas++;
      if (tabela === 'itens') st.itens++;
    }
    if (bloco) await escrever(bloco);
    if (results.length < 500) { await escrever(']'); st.aberta = false; st.tabela++; }
    if (st.tabela < st.tabelas.length && (feitas >= partesMax || Date.now() - inicio > tempoMax)) break;
  }
  if (st.tabela >= st.tabelas.length) { await escrever('}}'); await despejar(true); st.fim = true; return new Uint8Array(0); }
  const resto = new Uint8Array(naFila); let pos = 0; for (const p of fila) { resto.set(p, pos); pos += p.length; }
  return resto;
}

// Fecha o arquivo e confere o tamanho: só depois disso as cópias antigas podem sair.
export async function fecharCopia(env, st, envio, inteiro) {
  if (envio) await envio.complete(st.partes);
  else await env.IMAGENS.put(st.nome, await new Blob(inteiro).arrayBuffer(), opcoes(st));
  const feito = typeof env.IMAGENS.head === 'function' ? await env.IMAGENS.head(st.nome) : null;
  if (feito && Number.isFinite(feito.size) && feito.size !== st.bytes) { await env.IMAGENS.delete(st.nome); throw new Error('a cópia ficou incompleta'); }
}

export async function copiaInteira(env, origem, criado, tabelas) {
  const { st, envio } = await iniciarCopia(env, origem, criado, tabelas), inteiro = [];
  try { await andarCopia(env, st, envio, { inteiro }); await fecharCopia(env, st, envio, inteiro); }
  catch (error) { if (envio) { try { await envio.abort(); } catch { /* a parte enviada some sozinha no R2 */ } } throw error; }
  return st;
}

/* ---------- em etapas (tela do ADM) ---------- */
async function lerEstado(env) {
  const o = await env.IMAGENS.get(ESTADO);
  return o ? { st: JSON.parse(await new Response(o.body).text()), etag: o.etag } : null;
}
async function descartar(env, st) {
  try { await env.IMAGENS.resumeMultipartUpload(st.nome, st.upload).abort(); } catch { /* já fechada ou já descartada */ }
  if (st.resto) await env.IMAGENS.delete(st.resto);
}
export async function iniciarEtapas(env, origem, criado, tabelas, estimativa) {
  const velho = await lerEstado(env); if (velho) { await descartar(env, velho.st); await env.IMAGENS.delete(ESTADO); }
  const { st } = await iniciarCopia(env, origem, criado, tabelas); st.estimativa = estimativa || 0;
  await env.IMAGENS.put(ESTADO, JSON.stringify(st));
  return st;
}
// Uma etapa. Se a resposta se perder, a tela repete: o estado só é gravado no fim, e a parte refeita substitui a anterior.
// Devolve null quando a cópia pedida não existe mais (outra foi começada ou esta já fechou).
export async function etapaDaCopia(env, id) {
  const atual = await lerEstado(env); if (!atual || atual.st.id !== id) return null;
  const st = atual.st, restoVelho = st.resto, envio = env.IMAGENS.resumeMultipartUpload(st.nome, st.upload);
  let sobra = null;
  if (st.resto) { const o = await env.IMAGENS.get(st.resto); if (!o) throw new Error('sobra da cópia não encontrada'); sobra = new Uint8Array(await new Response(o.body).arrayBuffer()); }
  const resto = await andarCopia(env, st, envio, { sobra, partesMax: PARTES_POR_ETAPA, tempoMax: TEMPO_POR_ETAPA });
  if (st.fim) { await fecharCopia(env, st, envio); await env.IMAGENS.delete(ESTADO); if (restoVelho) await env.IMAGENS.delete(restoVelho); return st; }
  st.etapa++; st.resto = null;
  if (resto.length) { st.resto = PASTA + st.id + '-' + st.etapa + '-' + crypto.randomUUID().slice(0, 8); await env.IMAGENS.put(st.resto, resto); }
  // Duas etapas ao mesmo tempo: só a primeira grava; a outra para aqui, sem estragar o arquivo.
  if (!await env.IMAGENS.put(ESTADO, JSON.stringify(st), { onlyIf: { etagMatches: atual.etag } })) { if (st.resto) await env.IMAGENS.delete(st.resto); return null; }
  if (restoVelho) await env.IMAGENS.delete(restoVelho);
  return st;
}
// Quanto já foi, de 0 a 99 (o 100 só vem com o arquivo fechado). A referência é o tamanho da última cópia.
export function avancoDaCopia(st) {
  const total = Math.max(Number(st.estimativa) || 0, 1), porTabela = st.tabela / st.tabelas.length;
  return st.fim ? 100 : Math.min(99, Math.floor(100 * (st.estimativa ? st.bytes / total : porTabela)));
}
