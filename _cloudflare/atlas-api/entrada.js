// Entrada do atlas-api na Cloudflare (wrangler.toml: main). O servidor de sempre continua em worker.js, que os
// testes carregam direto; este arquivo só acrescenta a ligação interna com o servidor do Ideal Olímpico.
// PonteOlimpico não tem endereço na internet: só um Worker da mesma conta, com a ligação declarada
// ([[services]] ... entrypoint = "PonteOlimpico"), consegue chamar. As funções estão em ponte-olimpico.js.
import { WorkerEntrypoint } from 'cloudflare:workers';
import worker from './worker.js';
import { ponteOlimpico } from './ponte-olimpico.js';

export default worker;

export class PonteOlimpico extends WorkerEntrypoint {
  conferirAlunos(alunos, ano) { return ponteOlimpico.conferirAlunos(this.env, alunos, ano); }
  gravarAlunos(alunos, ano, quem) { return ponteOlimpico.gravarAlunos(this.env, alunos, ano, quem); }
  turmasRedacao(ano) { return ponteOlimpico.turmasRedacao(this.env, ano); }
  lotesCorrigidos(ano) { return ponteOlimpico.lotesCorrigidos(this.env, ano); }
  folhasDoLote(loteId, ano) { return ponteOlimpico.folhasDoLote(this.env, loteId, ano); }
  pdfDoLote(loteId, ano) { return ponteOlimpico.pdfDoLote(this.env, loteId, ano); }
}
