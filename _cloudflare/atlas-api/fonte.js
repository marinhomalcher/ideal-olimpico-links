// Fonte (só a instituição, sem curso) e ano da prova de cada questão, e a divisão dos militares.
// Usado pelo envio de lote (worker.js) e pelo preenchimento das antigas (preencher-fonte.mjs).

// Concursos militares e Colégios Militares: dois tipos separados no filtro "Militares".
export const CONCURSOS_MILITARES = Object.freeze(['AFA', 'CN', 'EAGS', 'EAM', 'EEAR', 'EFOMM', 'EN', 'EPCAR', 'ESA', 'EsPCEx', 'IME', 'ITA']);
export const COLEGIOS_MILITARES = Object.freeze(['CMB', 'CMBEL', 'CMBH', 'CMC', 'CMCG', 'CMF', 'CMJF', 'CMM', 'CMPA', 'CMR', 'CMRJ', 'CMS', 'CMSM', 'CMSP', 'CMVM']);

const GRAFIA = Object.freeze({ ESPCEX: 'EsPCEx', UFPEL: 'UFPel' });
export function nomeDaFonte(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR').slice(0, 60);
  return GRAFIA[s] || s;
}
const SISTEMA_NO_NOME = /_(POLIEDRO|SOMOS|BERNOULLI|APEIRON|ASSAAD)(?:_|$)/i;
const anoValido = a => { const n = Number(a); return n >= 1900 && n <= 2100 ? n : null; };

/* tags: ["FAMEMA 2027"], ["enem 2015"], ["uerj 2024 adaptada"], ["simulado poliedro 2024"].
   caminho: arquivo de origem (original.caminho). prova: nome do lote (FAMEMA_OBJ_2027_MED).
   Simulado de sistema de ensino: a fonte é o sistema (pasta "Sistemas de Ensino\X"), mesmo quando imita FUVEST, UERJ etc.
   O que não der para saber volta vazio (null): melhor sem fonte do que com fonte errada. */
export function fonteEAno({ tags, caminho, prova } = {}) {
  const lista = (Array.isArray(tags) ? tags : []).map(t => String(t).trim());
  const arquivo = String(caminho || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '');
  // O nome do arquivo também denuncia o sistema (3SÉRIE_ASSAAD_2026_A): vale para os caminhos da pasta antiga (BANCO_QUESTÕES).
  const sistema = /Sistemas de Ensino[\\/]+([^\\/]+)[\\/]/i.exec(String(caminho || '')) || SISTEMA_NO_NOME.exec(arquivo) || SISTEMA_NO_NOME.exec(String(prova || ''));
  let fonte = sistema ? nomeDaFonte(sistema[1]) : null, ano = null;
  for (const t of lista) {
    const m = /^(.+?) (\d{4})(?: adaptada)?$/i.exec(t);
    if (!m || !anoValido(m[2])) continue;
    ano = anoValido(m[2]);
    const simulado = /^simulado (.+)$/i.exec(m[1]);
    if (!fonte && !simulado) fonte = nomeDaFonte(m[1]);
    else if (!fonte && /^(poliedro|somos|bernoulli|apeiron|assaad)$/i.test(simulado[1])) fonte = nomeDaFonte(simulado[1]);
    break;
  }
  for (const nome of [arquivo, String(prova || '')]) {
    const obj = /^(.+?)_OBJ_(\d{4})(?:_|$)/i.exec(nome), enem = /^ENEM_(\d{4})(?:_|$)/i.exec(nome);
    if (obj) { fonte = fonte || nomeDaFonte(obj[1]); ano = ano || anoValido(obj[2]); }
    else if (enem) { fonte = fonte || 'ENEM'; ano = ano || anoValido(enem[1]); }
    else if (sistema) { const m = /_((?:19|20)\d{2})(?:_|$)/.exec(nome); if (m) ano = ano || anoValido(m[1]); }
  }
  return { fonte, ano };
}
