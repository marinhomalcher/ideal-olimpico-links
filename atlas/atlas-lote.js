/* Enviar lote de provas antigas — a mesma tela para o ADM (admin-enviar-lote.html) e para o
   digitador (digitador-lote.html). A página que chama já tem $(), status() e api(); ela diz o resto:
     AtlasLote.montar(caixa, { adm, rotas: { enviar, grupo, repetidas, pendencias, eliminar }, subirImagem })
   O digitador não tem "Eliminar" nem "Distribuir": o que ele reprova vai para as Pendências do ADM. */
const HTML_DA_TELA=`<p class="status" id="app-status" role="status"></p>
<div class="lote" id="lote">
<div class="passos"><span class="passo on" id="p1">1. Escolher o arquivo</span><span class="passo" id="p2">2. Conferir uma a uma</span><span class="passo" id="p3">3. Enviar</span></div>
<div class="card" id="box-arquivo"><label class="arq"><input type="file" id="arquivo" accept=".json,application/json"><span class="hint">Escolha o arquivo <b>.lote.json</b> da prova (gerado pela rotina de importação).</span></label></div>
<div id="box-previa" hidden>
<div class="card arq"><div><div class="nome" id="l-nome"></div><small id="l-sub"></small></div><button type="button" class="btn" id="atualizar" title="Lê o arquivo de novo e confere outra vez com o banco">↻ Atualizar</button><button type="button" class="btn" id="trocar">Trocar arquivo</button></div><div class="leitura" id="leitura" hidden><span id="leitura-t">Conferindo com o banco…</span><div class="leitura-barra"><i id="leitura-i"></i></div><b id="leitura-p">0%</b></div>
<div class="cont"><div class="v"><b id="c-direto">0</b>sobem direto, sem aviso</div><div class="a"><b id="c-aviso">0</b>sobem com aviso ao Professor Revisor</div><div class="r"><b id="c-manual">0</b><span id="t-manual">ficam para você inserir à mão</span></div><div class="b" id="box-repetidas" hidden><b id="c-repetida">0</b>já estão no banco</div></div>
<p class="obs" id="obs-manual"></p>
<div class="conf-topo"><div><b id="conf-n">0</b> de <b id="conf-total">0</b> conferidas</div><div class="barra"><i id="conf-barra"></i></div><button type="button" class="btn v" id="conferir">Conferir as questões, uma a uma</button></div>
<div class="card insp" id="insp" hidden>
  <div class="insp-topo"><div><b id="i-tit"></b><div class="obs" id="i-sub"></div></div><button type="button" class="btn" id="i-fechar">Fechar</button></div>
  <div class="insp-origem" id="i-origem" hidden></div><div class="insp-manual" id="i-manual" hidden></div>
  <div class="insp-avisos" id="i-avisos" hidden></div>
  <div class="insp-q"><div id="i-base"></div><div class="ref" id="i-ref"></div><div class="cmd" id="i-cmd"></div><ol class="alts" id="i-alts"></ol></div>
  <div class="insp-ress" id="i-ress" hidden>
<label for="ress-texto">O que o professor revisor precisa olhar nesta questão</label>
<textarea id="ress-texto" rows="3" placeholder="Ex.: o enunciado parece incompleto; não consegui completar."></textarea>
<p class="obs">A questão vai para o banco, em análise, com esta ressalva em destaque. O professor revisor decide se conserta, aprova ou descarta.</p>
<p class="status error" id="ress-erro" role="alert"></p>
<div class="insp-acoes"><button type="button" class="btn r" id="ress-ok">Aprovar com esta ressalva</button><button type="button" class="btn" id="ress-cancelar">Cancelar</button></div>
</div>
  <div class="insp-ress" id="i-repr" hidden>
<label for="repr-texto">Descreva o que você não conseguiu fazer nesta questão</label>
<textarea id="repr-texto" rows="3" maxlength="400" placeholder="Ex.: a figura saiu cortada e não dá para ver o ângulo."></textarea>
<p class="obs">A questão vai inteira para o Administrador, com este motivo. Ele vê a questão e a prova, conserta e envia ao banco.</p>
<p class="status" id="repr-erro" role="alert"></p>
<div class="insp-acoes"><button type="button" class="btn x" id="repr-ok">↩ Devolver ao ADM</button><button type="button" class="btn" id="repr-cancelar">Cancelar</button></div>
</div>
<div class="insp-elim" id="i-fora-box" hidden>
<b id="fora-tit">Esta questão já está no banco?</b>
<p class="obs">Use só se você já inseriu esta questão por outro caminho. Ela sai das Pendências e não é enviada daqui.</p>
<p class="status error" id="fora-erro" role="alert"></p>
<div class="insp-acoes"><button type="button" class="btn" id="fora-cancelar">Cancelar</button><button type="button" class="btn v" id="fora-ok">Sim, já inseri por fora</button></div>
</div>
<div class="insp-elim" id="i-elim" hidden>
<b id="elim-tit">Eliminar esta questão?</b>
<p class="obs">Ela não será enviada ao banco nem irá para inserir à mão. Fica registrado na sua área, com o motivo.</p>
<div id="elim-motivos" role="radiogroup" aria-label="Motivo da eliminação"></div>
<label for="elim-detalhe">Detalhe (opcional; obrigatório em "Outro")</label>
<textarea id="elim-detalhe" rows="2" maxlength="400" placeholder="Ex.: alternativas sem o 0,; a prova inteira está assim."></textarea>
<p class="status error" id="elim-erro" role="alert"></p>
<div class="insp-acoes"><button type="button" class="btn" id="elim-cancelar">Cancelar</button><button type="button" class="btn x" id="elim-ok">Eliminar</button></div>
</div>
<div class="insp-edit" id="i-edit" hidden>
<p class="obs">Conserte o que precisar. <b>Para trocar uma imagem:</b> clique nela, aperte Delete e cole a nova com Ctrl+V.</p>
<label for="texto-base">Texto de apoio</label><textarea id="texto-base" class="long" placeholder="Texto, gráfico ou imagem de apoio"></textarea>
<label for="ed-referencia">Referência</label><textarea id="ed-referencia" placeholder="Fonte em estilo ENEM/INEP"></textarea>

<label for="comando">Enunciado</label><textarea id="comando" class="long" placeholder="O que o estudante deve responder"></textarea>
<label for="alt-a">Alternativa A</label><textarea id="alt-a" aria-label="Alternativa A"></textarea><label for="alt-b">Alternativa B</label><textarea id="alt-b" aria-label="Alternativa B"></textarea><label for="alt-c">Alternativa C</label><textarea id="alt-c" aria-label="Alternativa C"></textarea><label for="alt-d">Alternativa D</label><textarea id="alt-d" aria-label="Alternativa D"></textarea><label for="alt-e">Alternativa E</label><textarea id="alt-e" aria-label="Alternativa E"></textarea><label for="ed-gabarito">Gabarito</label><select id="ed-gabarito"><option value="">— sem gabarito —</option><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option><option value="E">E</option></select>
<p class="status error" id="i-edit-erro" role="alert"></p>
<div class="insp-acoes"><button type="button" class="btn p" id="i-salvar">Salvar a correção</button><button type="button" class="btn" id="i-cancelar">Cancelar</button></div>
</div>
<div class="insp-acoes" id="i-acoes"><button type="button" class="btn v" id="i-aprovar">✓ Aprovar e ver a próxima</button><button type="button" class="btn r" id="i-ressalva">⚠ Aprovar com ressalva</button><button type="button" class="btn x" id="i-eliminar" hidden>🗑 Eliminar — não entra no banco</button><button type="button" class="btn" id="i-tirar">✋ Editar à mão — vai para inserir à mão</button><button type="button" class="btn" id="i-editar">✎ Editar</button><button type="button" class="btn" id="i-salvar-lado" disabled title="Salva a edição aberta">💾 Salvar a correção</button><button type="button" class="btn" id="i-fora" hidden>✓ Já inseri por fora</button><span class="espaco"></span><button type="button" class="btn" id="i-ant" title="Seta ←">← Anterior</button><button type="button" class="btn" id="i-prox" title="Seta →">Próxima →</button></div>
</div>
<div class="filtros" role="tablist"><button type="button" class="f on" data-f="faltam" id="f-faltam">Faltam</button><button type="button" class="f" data-f="direto">Só as diretas</button><button type="button" class="f" data-f="aviso">Só com aviso</button><button type="button" class="f" data-f="manual">Só manuais</button><button type="button" class="f" data-f="feitas" id="f-feitas">Já aprovadas</button><button type="button" class="f" data-f="eliminadas" id="f-eliminadas">Eliminadas</button><button type="button" class="f" id="f-repetida" data-f="repetida" hidden>Só as que já estão no banco</button><button type="button" class="f" data-f="todas">Todas</button></div>
<p class="obs" id="f-escondidas" hidden></p>
<div class="desfazer" id="desfazer" hidden><span id="desfazer-txt"></span><button type="button" class="btn" id="desfazer-btn">↶ Desfazer</button></div>
<div class="card"><table><thead><tr><th>Nº</th><th>Disciplina</th><th>Questão</th><th>Situação</th><th>Conferida</th><th>Motivo / o que acontece</th></tr></thead><tbody id="tbody"></tbody></table></div>
<div class="nota">Só vão para o banco as questões que você aprovar aqui, uma a uma. Quando duas ou mais dividem o mesmo texto, elas entram como um <b>grupo</b>: o texto fica guardado uma vez só e vale para todas. Antes de enviar, o ATLAS confere se a questão já existe no banco (mesmo texto na mesma disciplina). As repetidas <b>não são enviadas</b>; você vê a lista no fim e decide. Nenhuma questão é aprovada automaticamente.</div>
<div class="acoes"><button type="button" class="btn p" id="enviar">Enviar questões ao banco</button><button type="button" class="btn" id="baixar">Baixar a lista das manuais (.csv)</button></div>
<div class="prog" id="prog" hidden><div class="barra"><i id="barra-i"></i></div><p id="prog-txt"></p></div>
<div class="card" id="resultado" hidden></div>
</div>
</div>
<dialog id="equation-dialog" aria-labelledby="eq-title"><h2 id="eq-title">Inserir equação</h2><label for="equation-input">Escreva a expressão em LaTeX</label><input id="equation-input" placeholder="Ex.: rac{a}{b}"><p class="hint">Para um expoente solto (cm², H₂O) não precisa de equação: use <strong>Ctrl + .</strong> para sobrescrito e <strong>Ctrl + ,</strong> para subscrito, direto no texto. Use \sen para seno em português. Dê dois cliques na equação para editar.</p><div id="equation-preview" aria-label="Prévia da equação"></div><p id="equation-error" class="field-error" role="alert" hidden>Revise a expressão: há um comando ou agrupamento inválido.</p><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">Cancelar</button><button type="button" class="primary" id="equation-insert">Inserir</button></div></dialog>`;
let CFG=null;
/* ---- Enviar lote (28/11/2026) ---- */
let LOTE=null,FILTRO='faltam',ENVIANDO=false,RESULTADO={};
const SIT={direto:'direto',aviso:'com aviso',manual:'manual'};
function passo(n){for(let i=1;i<=3;i++)$('#p'+i).classList.toggle('on',i===n)}
/* 07/12/2026: "Atualizar" lê de novo o mesmo arquivo (pega correções feitas nele) e confere outra vez com o banco,
   sem precisar escolher o arquivo de novo. Se o navegador não conseguir reler, usa o conteúdo já lido. */
let ARQ=null,ARQ_TEXTO='';
async function atualizarLote(){
  if(!ARQ&&!ARQ_TEXTO)return;
  const b=$('#atualizar');b.disabled=true;status($('#app-status'),'Atualizando o lote…');
  let texto=ARQ_TEXTO;try{if(ARQ)texto=await ARQ.text()}catch{}
  const aberta=ATUAL;fecharInspecao();
  abrirTexto(texto,ARQ?ARQ.name:(LOTE&&LOTE.arquivo)||'');
  b.disabled=false;status($('#app-status'),'Lote atualizado: a conferência com o banco foi refeita.');
  if(aberta!==null&&LOTE&&LOTE.questoes.some(q=>q.n===aberta&&q.dados))abrirInspecao(aberta);
}
function lerArquivo(file){
  ARQ=file;
  const rd=new FileReader();
  rd.onerror=()=>status($('#app-status'),'Não foi possível ler o arquivo.',true);
  rd.onload=()=>abrirTexto(rd.result,file.name);
  rd.readAsText(file,'utf-8');
}
function abrirTexto(texto,nome){
  ARQ_TEXTO=texto;
  {let j;try{j=JSON.parse(texto)}catch{return status($('#app-status'),'O arquivo não é um lote válido (JSON quebrado).',true)}
    if(!j||j.formato!=='atlas-lote-1'||!Array.isArray(j.questoes))return status($('#app-status'),'Esse arquivo não é um lote do ATLAS (esperado: formato atlas-lote-1).',true);
    /* 04/12/2026: lotes antigos trazem avisos que só informam; tiramos ao abrir (o arquivo não muda). */
    if(window.AtlasRich)for(const q of j.questoes){if(Array.isArray(q.avisos)){q.avisos=AtlasRich.avisosUteis(q.avisos);if(q.situacao==='aviso'&&!q.avisos.length)q.situacao='direto'}}
    LOTE=j;LOTE.arquivo=String(nome||'').replace(/\.lote\.json$/i,'').replace(/\.json$/i,'');RESULTADO={};FILTRO='faltam';carregarConferidas();status($('#app-status'),'');mostrarPrevia();procurarRepetidas();abrirAlvo()}
}
/* ---- Questões que já estão no banco (30/11/2026) ----
   Provas do mesmo bimestre repetem questões. Em vez de descobrir isso só no envio, a tela
   pergunta ao banco, assim que o arquivo é escolhido, quais daquele lote já existem. */
const SITUACAO_BANCO={analise:'em análise',ajustes:'aguardando ajuste',aprovado:'aprovada',rascunho:'rascunho'};
const loteEnem=()=>!!(LOTE&&LOTE.questoes.some(q=>q.dados&&q.dados.origem==='enem'));
function semImagens(dados){
  const limpo={...dados};
  for(const k of Object.keys(limpo))if(typeof limpo[k]==='string')limpo[k]=limpo[k].replace(/src="data:image\/[^"]*"/g,'src=""');
  if(Array.isArray(limpo.textos_extras))limpo.textos_extras=limpo.textos_extras.map(t=>({...t,texto:String((t&&t.texto)||'').replace(/src="data:image\/[^"]*"/g,'src=""')}));
  return limpo;
}
async function procurarRepetidas(){
  if(!LOTE)return;
  // as manuais também são comparadas: a rotina manda os campos em "comparar", senão uma questão
  // sem gabarito aparecia como "inserir à mão" mesmo já estando no banco
  const itens=LOTE.questoes.filter(q=>q.dados||q.comparar).map(q=>({n:q.n,disciplina:q.disciplina,dados:semImagens(q.dados||q.comparar)}));
  if(!itens.length)return;
  status($('#app-status'),'Vendo quais questões já estão no banco…');
  /* 14/12/2026 (pedido do Marinho): barra de progresso. As questões vão em partes, por disciplina,
     para a barra andar e para lote grande não estourar o tempo do servidor. */
  const grupos=new Map();for(const it of itens){const k=it.disciplina||'';if(!grupos.has(k))grupos.set(k,[]);grupos.get(k).push(it)}
  const partes=[];for(const g of grupos.values())for(let i=0;i<g.length;i+=30)partes.push(g.slice(i,i+30));
  const barra=$('#leitura'),mostrar=f=>{barra.hidden=false;const p=Math.round(f*100);$('#leitura-i').style.width=p+'%';$('#leitura-p').textContent=p+'%'};
  $('#leitura-t').textContent='Conferindo com o banco…';mostrar(0);
  try{
    const d={repetidas:{}};let feitos=0;
    for(const parte of partes){
      const r=await api(CFG.rotas.repetidas,{method:'POST',body:{itens:parte}});
      Object.assign(d.repetidas,r.repetidas||{});feitos+=parte.length;mostrar(feitos/itens.length);
    }
    $('#leitura-t').textContent='Conferência com o banco concluída';setTimeout(()=>{barra.hidden=true},2500);
    let n=0;
    for(const q of LOTE.questoes){
      const achadas=d.repetidas[String(q.n)];
      delete q.repetida;delete q.parecida;delete q.substitui;
      // ENEM do PDF original (12/12/2026): a nova nunca some; o ADM vê as duas lado a lado e decide (trocar a do banco ou entrar como nova).
      // Trava de reenvio (14/12/2026): aprovação antiga ("Aprovar", sem escolher trocar ou nova) não vale para a repetida:
      // a questão volta a pedir a decisão lado a lado. Antes ela subia de novo, com "enviar mesmo assim".
      if(achadas&&achadas.length&&loteEnem()){q.substitui=achadas[0];n++;if(CONFERIDA[q.n]&&CONFERIDA[q.n]!=='trocar'&&CONFERIDA[q.n]!=='nova'){delete CONFERIDA[q.n];guardarConferidas()}continue}
      if(achadas&&achadas.length){if(achadas[0].tipo==='parecida')q.parecida=achadas[0];else{q.repetida=achadas[0];n++}}
    }
    status($('#app-status'),n&&loteEnem()?(n+(n===1?' questão parece já estar no banco: confira as duas lado a lado e decida.':' questões parecem já estar no banco: confira cada uma lado a lado e decida.')):n?(n+(n===1?' questão desta prova já está no banco e foi deixada de fora da conferência.':' questões desta prova já estão no banco e foram deixadas de fora da conferência.')):'Nenhuma questão desta prova está no banco ainda.');
    mostrarPrevia();
    sincronizarPendencias();
  }catch(e){
    barra.hidden=true;
    if(e.message==='__sessao__')return;
    status($('#app-status'),'Não deu para conferir as repetidas agora ('+e.message+'). Dá para seguir: o ATLAS recusa a repetida na hora do envio.',true);
  }
}
/* ---- O que não vai ao banco chega ao ADM sozinho (02/12/2026) ----
   A lista das questões para inserir à mão (as que a rotina não leu e as reprovadas aqui) vai para as
   Pendências do ADM. O servidor devolve as que o ADM já eliminou desta prova, e a tela as tira da conferência. */
async function sincronizarPendencias(){
  if(!LOTE||!CFG.rotas.pendencias||LOTE.conserto)return;   // consertando uma questão só: não é o lote, não mexe na lista dele
  const itens=(LOTE.manuais||[]).filter(m=>{const q=LOTE.questoes.find(x=>x.n===m.n);return !(q&&(q.repetida||q.eliminada))})
    .map(m=>({n:m.n,disciplina:m.disciplina,tipo:/^reprovada/.test(m.motivo||'')?'reprovada':'manual',motivo:m.motivo||''}));
  try{
    const d=await api(CFG.rotas.pendencias,{method:'POST',body:{prova:LOTE.prova,itens}});
    const fora=new Set(d.eliminadas||[]),resolvidas=new Map((d.resolvidas||[]).map(r=>[r.n,r.codigo||''])),comAdm=new Set(d.com_adm||[]);let mudou=false;
    for(const q of LOTE.questoes){
      // resolvida pelo ADM (enviada ao banco ou inserida à mão): sai da conferência, como a eliminada, mas com outro nome
      if(resolvidas.has(q.n)&&q.resolvida===undefined){q.resolvida=resolvidas.get(q.n);delete CONFERIDA[q.n];LOTE.manuais=(LOTE.manuais||[]).filter(m=>m.n!==q.n);mudou=true}
      const e=fora.has(q.n)||q.resolvida!==undefined;if(!!q.eliminada!==e){q.eliminada=e;mudou=true}
      // já mandada ao ADM numa outra vez (o arquivo foi aberto de novo): continua com ele, não volta para a conferência
      if(comAdm.has(q.n)&&!q.eliminada&&!/^reprovada/.test(q.motivo||'')){reprovar(q,'reprovada na conferência; está com o ADM para consertar');mudou=true}
    }
    if(mudou)guardarConferidas();
    // 04/12/2026: a questão que a rotina não completou sobe com o rascunho (o que deu para ler) para o ADM abrir nas Pendências
    if(CFG.rotas.rascunho){const ja=new Set(d.com_rascunho||[]);
      for(const m of (LOTE.manuais||[])){const q=LOTE.questoes.find(x=>x.n===m.n);if(!q||q.eliminada||q.repetida||q.resolvida!==undefined||ja.has(q.n)||/^reprovada/.test(m.motivo||''))continue;
        const rasc=q.rascunho||q.dados||(q.previa?{etapa:'em',comando:q.previa}:null);if(!rasc)continue;
        try{await api(CFG.rotas.rascunho,{method:'POST',body:{prova:LOTE.prova,n:q.n,total:LOTE.questoes.length,disciplina:q.disciplina,motivo:m.motivo||q.motivo||'',arquivo:(q.original?q.original.caminho+' · questão '+q.original.numero:LOTE.arquivo||''),dados:await comImagensSubidas(rasc),avisos:q.avisos||[]}})}catch(e){if(e.message==='__sessao__')return}}}
    if(mudou){const qa=ATUAL===null?null:LOTE.questoes.find(x=>x.n===ATUAL);if(ATUAL!==null&&(!qa||qa.eliminada||(!qa.dados&&!qa.previa&&qa.situacao!=='manual')))fecharInspecao();mostrarPrevia()}
  }catch(e){if(e.message!=='__sessao__')console.warn('Pendências do lote não gravadas:',e.message)}
}
/* ---- Eliminar (só o ADM): a questão não entra no banco nem vai para inserir à mão ---- */
const MOTIVOS_ELIMINAR=['Questão com erro grave','Fora do padrão da escola','Conteúdo desatualizado','Outro'];
const BOTOES_INSP=['#i-aprovar','#i-ressalva','#i-tirar','#i-editar','#i-eliminar','#i-fora','#i-ant','#i-prox'];
/* ---- Já inseri por fora (11/12/2026): só para a questão que veio das Pendências, com confirmação ---- */
let PEND=null;
function abrirFora(){
  if(!PEND||ATUAL!==PEND.n)return;
  $('#fora-tit').textContent='A questão '+String(ATUAL).padStart(2,'0')+' já está no banco?';$('#fora-erro').textContent='';$('#i-fora-box').hidden=false;
  for(const b of BOTOES_INSP)$(b).disabled=true;
  $('#i-fora-box').scrollIntoView({block:'nearest'});
}
function fecharFora(){
  const caixa=$('#i-fora-box');if(!caixa||caixa.hidden)return;
  caixa.hidden=true;for(const b of BOTOES_INSP){const el=$(b);if(el)el.disabled=false}
}
async function confirmarFora(){
  if(!PEND||ATUAL!==PEND.n)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q)return;
  $('#fora-ok').disabled=true;
  try{
    await api('/api/adm/pendencias/lote/'+PEND.id+'/resolver',{method:'POST',body:{}});
    PEND=null;q.resolvida='';delete CONFERIDA[q.n];guardarConferidas();
    LOTE.manuais=(LOTE.manuais||[]).filter(m=>m.n!==q.n);
    fecharFora();fecharInspecao();mostrarPrevia();
    status($('#app-status'),'Questão '+String(q.n).padStart(2,'0')+' marcada como já inserida por fora: saiu das Pendências.');
  }catch(e){if(e.message!=='__sessao__')$('#fora-erro').textContent=e.message}
  finally{$('#fora-ok').disabled=false}
}
function abrirEliminar(){
  if(ATUAL===null||!CFG.rotas.eliminar)return;
  $('#elim-tit').textContent='Eliminar a questão '+String(ATUAL).padStart(2,'0')+'?';
  const cx=$('#elim-motivos');cx.replaceChildren();
  MOTIVOS_ELIMINAR.forEach((m,k)=>{const l=document.createElement('label');l.className='elim-op';const r=document.createElement('input');r.type='radio';r.name='elim-motivo';r.value=m;if(!k)r.checked=true;l.append(r,document.createTextNode(' '+m));cx.append(l)});
  $('#elim-detalhe').value='';$('#elim-erro').textContent='';$('#i-elim').hidden=false;
  for(const b of BOTOES_INSP)$(b).disabled=true;
  $('#i-elim').scrollIntoView({block:'nearest'});
}
function fecharEliminar(){
  const caixa=$('#i-elim');if(!caixa||caixa.hidden)return;
  caixa.hidden=true;for(const b of BOTOES_INSP){const el=$(b);if(el)el.disabled=false}
}
async function confirmarEliminar(){
  if(ATUAL===null)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q)return;
  const marcado=document.querySelector('input[name="elim-motivo"]:checked');
  const motivo=marcado?marcado.value:'',detalhe=$('#elim-detalhe').value.replace(/\s+/g,' ').trim();
  if(!motivo)return void($('#elim-erro').textContent='Escolha o motivo.');
  if(motivo==='Outro'&&detalhe.length<3)return void($('#elim-erro').textContent='Explique o motivo.');
  $('#elim-ok').disabled=true;
  try{
    // a questão vai junto, para o ADM poder vê-la depois nas Pendências (07/12/2026); sem ela, elimina assim mesmo
    const ar=q.antes_reprovar||{},vista=q.dados||q.rascunho||ar.dados||(q.previa||ar.previa?{etapa:'em',comando:q.previa||ar.previa}:null);let dados;try{dados=vista?await comImagensSubidas(vista):undefined}catch{dados=undefined}
    await api(CFG.rotas.eliminar,{method:'POST',body:{prova:LOTE.prova,n:q.n,disciplina:q.disciplina,motivo,detalhe,dados}});
    q.eliminada=true;q.motivo_eliminada=motivo+(detalhe?' — '+detalhe:'');delete CONFERIDA[q.n];guardarConferidas();
    LOTE.manuais=(LOTE.manuais||[]).filter(m=>m.n!==q.n);
    fecharEliminar();const prox=proximaPendente();mostrarPrevia();
    if(prox!==undefined)abrirInspecao(prox);else fecharInspecao();
    status($('#app-status'),'Questão '+String(q.n).padStart(2,'0')+' eliminada: não vai ao banco. O registro fica nas suas Pendências, em "Eliminadas".');
  }catch(e){if(e.message!=='__sessao__')$('#elim-erro').textContent=e.message}
  finally{$('#elim-ok').disabled=false}
}
/* Textos que mudam para o digitador: o que ele reprova vai para o ADM inserir. */
function ajustarTextos(){
  const adm=!!CFG.adm;
  $('#i-eliminar').hidden=!CFG.rotas.eliminar;
  if(!adm){$('#i-tirar').textContent=CFG.rotas.consertar?'↩ Devolver ao ADM — não consegui ajustar':'↩ Devolver ao ADM — vai para ele inserir';$('#t-manual').textContent='ficam para o ADM inserir à mão';$('#baixar').hidden=true}
}
function contar(){const c={direto:0,aviso:0,manual:0,repetida:0};
  for(const q of LOTE.questoes){if(q.resolvida!==undefined)c.resolvida=(c.resolvida||0)+1;else if(q.eliminada)c.eliminada=(c.eliminada||0)+1;else if(q.repetida)c.repetida++;else c[q.situacao]=(c[q.situacao]||0)+1}
  return c}
function mostrarPrevia(){
  const c=contar();passo(2);$('#box-arquivo').hidden=true;$('#box-previa').hidden=false;
  $('#l-nome').textContent=LOTE.prova;$('#l-sub').textContent=LOTE.conserto?'Questão '+LOTE.info.n+(LOTE.info.total?' de '+LOTE.info.total:'')+(LOTE.info.origem==='leitura'?' · a leitura automática não completou: '+LOTE.info.motivo:' · mandada por '+LOTE.info.por+' para consertar'):LOTE.questoes.length+' questões lidas';
  $('#c-direto').textContent=c.direto;$('#c-aviso').textContent=c.aviso;$('#c-manual').textContent=c.manual;
  $('#c-repetida').textContent=c.repetida;$('#box-repetidas').hidden=!c.repetida;
  $('#f-repetida').hidden=!c.repetida;if(!c.repetida&&FILTRO==='repetida')FILTRO='faltam';
  $('#obs-manual').textContent=(c.manual?(CFG.adm?'As '+c.manual+' (não lidas pela rotina ou reprovadas por você) ficam nas suas Pendências e saem em uma lista com o nome da prova e o número das questões.'
    :'As '+c.manual+' (não lidas pela rotina ou reprovadas por você) vão sozinhas para o ADM inserir.'):'Nenhuma questão para inserir à mão.')+(c.eliminada?' '+c.eliminada+(c.eliminada===1?' eliminada pelo ADM (não entra no banco).':' eliminadas pelo ADM (não entram no banco).'):'')+(c.resolvida?' '+c.resolvida+(c.resolvida===1?' já resolvida pelo ADM.':' já resolvidas pelo ADM.'):'');
  const n=c.direto+c.aviso,ap=LOTE.questoes.filter(q=>q.situacao!=='manual'&&!q.eliminada&&CONFERIDA[q.n]).length;
  $('#conf-n').textContent=ap;$('#conf-total').textContent=n;$('#conf-barra').style.width=n?Math.round(ap/n*100)+'%':'0';
  $('#conferir').textContent=ap>=n&&n?'Rever as questões':(ap?'Continuar conferindo':'Conferir as questões, uma a uma');$('#conferir').disabled=!n;
  if(!ENVIANDO){$('#enviar').textContent=Object.keys(RESULTADO).length?'Enviar de novo as pendentes':'Enviar '+ap+(ap===1?' questão aprovada':' questões aprovadas')+' ao banco';$('#enviar').disabled=!ap}$('#baixar').disabled=!c.manual;
  document.querySelectorAll('.lote .f').forEach(b=>b.classList.toggle('on',b.dataset.f===FILTRO));
  // 13/12/2026: "Faltam" (o começo) mostra só o que ainda pede ação; aprovadas/enviadas e eliminadas ficam nos botões delas
  const feita=q=>!q.eliminada&&!q.repetida&&(CONFERIDA[q.n]||(RESULTADO[q.n]&&RESULTADO[q.n].ok));
  const nFeitas=LOTE.questoes.filter(feita).length,nElim=c.eliminada||0;
  const nFaltam=LOTE.questoes.filter(q=>!q.eliminada&&!q.repetida&&!feita(q)).length;
  $('#f-faltam').textContent='Faltam ('+nFaltam+')';$('#f-feitas').textContent='Já aprovadas ('+nFeitas+')';$('#f-eliminadas').textContent='Eliminadas ('+nElim+')';
  const esc=$('#f-escondidas');esc.hidden=FILTRO!=='faltam'||!(nFeitas||nElim);
  esc.textContent='Mostrando só o que falta. '+[nFeitas?nFeitas+(nFeitas===1?' já aprovada':' já aprovadas'):'',nElim?nElim+(nElim===1?' eliminada':' eliminadas'):''].filter(Boolean).join(' e ')+' — use os botões acima para vê-las.';
  const tb=$('#tbody');tb.replaceChildren();
  for(const q of LOTE.questoes){
    if(FILTRO==='faltam'&&(q.eliminada||feita(q)))continue;
    if(FILTRO==='feitas'&&!feita(q))continue;
    if(FILTRO==='eliminadas'&&!q.eliminada)continue;
    if(q.eliminada){if(FILTRO!=='todas'&&FILTRO!=='eliminadas')continue}          // eliminada pelo ADM: aparece só na lista completa, sem conferência
    else if(q.repetida&&FILTRO!=='repetida')continue;          // já está no banco: fora da lista, para não tomar tempo
    if(FILTRO==='repetida'&&!q.repetida)continue;
    if(FILTRO==='direto'&&q.situacao!=='direto')continue;      // as que sobem direto, para despachar de uma vez
    if(FILTRO==='aviso'&&q.situacao!=='aviso')continue;if(FILTRO==='manual'&&q.situacao!=='manual')continue;
    const tr=document.createElement('tr');const r=RESULTADO[q.n];
    const cel=(t,cls)=>{const td=document.createElement('td');if(cls)td.className=cls;td.textContent=t;tr.append(td);return td};
    cel(String(q.n).padStart(2,'0')).style.fontWeight='bold';cel(q.disciplina,'dis');cel(q.titulo||'');
    const ts=document.createElement('td');const tg=document.createElement('span');
    if(q.resolvida!==undefined){tg.className='tag t-ok';tg.textContent='resolvida pelo ADM'}
    else if(q.eliminada){tg.className='tag t-elim';tg.textContent='eliminada'}
    else if(r){tg.className='tag t-'+(r.ok?'ok':r.repetida?'rep':'erro');tg.textContent=r.ok?'enviada':r.repetida?'repetida':'erro'}
    else if(q.repetida){tg.className='tag t-rep';tg.textContent='já está no banco'}
    else if(q.parecida&&!CONFERIDA[q.n]){tg.className='tag t-parecida';tg.textContent='parecida · decidir'}
    else if(q.substitui){const dz=CONFERIDA[q.n];tg.className='tag '+(dz?'t-ok':'t-rep');tg.textContent=dz==='trocar'?'troca '+q.substitui.codigo:dz==='nova'?'entra como nova':'parece repetida'}
    else{tg.className='tag t-'+q.situacao;tg.textContent=SIT[q.situacao]||q.situacao}
    ts.append(tg);tr.append(ts);
    const tc=document.createElement('td');
    if(CONFERIDA[q.n]&&!r?.ok&&alternativasIguais(q)){delete CONFERIDA[q.n];guardarConferidas()}   // aprovada antes da regra de 06/12: volta a "Ver"
    if(q.repetida||q.eliminada)tc.textContent='—';
    else if(CONFERIDA[q.n]){const g=document.createElement('span');g.className='tag '+(q.ressalva?'t-ress':'t-conf');g.textContent=q.ressalva?'⚠ com ressalva':'✓ aprovada';tc.append(g)}
    else{const bv=document.createElement('button');bv.type='button';bv.className='btn';bv.style.padding='4px 12px';bv.textContent=q.situacao==='manual'&&!q.previa?'Montar':'Ver';bv.addEventListener('click',()=>abrirInspecao(q.n));tc.append(bv)}
    if(q.editada){const e=document.createElement('span');e.className='tag t-edit';e.style.marginLeft='6px';e.textContent='editada';tc.append(e)}
    tr.append(tc);
    const m=document.createElement('td');
    if(q.resolvida!==undefined){m.textContent=q.resolvida?'O ADM consertou e enviou ao banco: código '+q.resolvida+'.':'O ADM já inseriu esta questão no banco.'}
    else if(q.eliminada){m.textContent='Eliminada pelo ADM'+(q.motivo_eliminada?': '+q.motivo_eliminada:'')+'. Não vai ao banco.'}
    else if(q.repetida&&!r){m.textContent='Já está no banco como '+q.repetida.codigo+' ('+(SITUACAO_BANCO[q.repetida.situacao]||q.repetida.situacao)+(q.repetida.enunciado!==undefined?'; '+AtlasRepetidas.rotulo(q.repetida):'')+'). Não será enviada de novo.'}
    else if(q.parecida&&!r){m.textContent='Parecida com '+q.parecida.codigo+' ('+AtlasRepetidas.rotulo(q.parecida)+'): compare na conferência e decida.'}
    else if(r){m.textContent=r.ok?('Código '+r.codigo+', em análise'+(r.grupo?' · grupo '+r.grupo:'')):r.msg}
    else if(q.situacao==='manual')m.textContent=q.motivo||'';
    else if(q.situacao==='aviso'){const av=q.avisos||[];m.textContent=av.length+(av.length===1?' aviso: ':' avisos: ')+av.map(a=>window.AtlasRich?AtlasRich.fraseAviso(a):a.onde+' — '+a.problema).join(' · ')}
    else m.textContent='Só texto';
    if(!r&&q.grupo){const irmas=LOTE.questoes.filter(x=>x.grupo===q.grupo&&x.n!==q.n).map(x=>String(x.n).padStart(2,'0'));
      if(irmas.length){const sp=document.createElement('div');sp.className='obs';sp.textContent='Divide o texto com a questão '+irmas.join(', ')+' — vão juntas, como um grupo.';m.append(sp)}}
    tr.append(m);tb.append(tr);
  }
}
function baixarManuais(){
  // a que já está no banco não entra na lista: não há nada para inserir à mão
  const jaNoBanco=new Set(LOTE.questoes.filter(q=>q.repetida||q.eliminada).map(q=>q.n));
  const linhas=[['Prova','Questão','Disciplina','Motivo']].concat((LOTE.manuais||[]).filter(m=>!jaNoBanco.has(m.n)).map(m=>[LOTE.prova,String(m.n).padStart(2,'0'),m.disciplina,m.motivo]));
  const csv='﻿'+linhas.map(l=>l.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=LOTE.prova+'_manuais.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
const IMG_SUBIDAS=new Map();
async function subirImagem(src){
  if(IMG_SUBIDAS.has(src))return IMG_SUBIDAS.get(src);
  const m=/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(src);if(!m)throw new Error('Imagem em formato que o ATLAS não aceita.');
  const bin=atob(m[2]),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const url=await CFG.subirImagem(new Blob([u],{type:m[1]}));
  IMG_SUBIDAS.set(src,url);return url;
}
async function trocarImagens(texto){
  if(typeof texto!=='string'||!texto.includes('data:image/'))return texto;
  const achados=[...new Set([...texto.matchAll(/src="(data:image\/[a-z]+;base64,[^"]+)"/g)].map(x=>x[1]))];
  let nv=texto;for(const a of achados)nv=nv.split(a).join(await subirImagem(a));
  return nv;
}
async function comImagensSubidas(dados){
  const out={...dados};
  if(Array.isArray(out.textos_extras)){
    const novos=[];
    for(const t of out.textos_extras)novos.push({...t,texto:await trocarImagens(t&&t.texto)});
    out.textos_extras=novos;
  }
  for(const k of Object.keys(out)){const v=out[k];if(typeof v!=='string'||!v.includes('data:image/'))continue;
    const achados=[...new Set([...v.matchAll(/src="(data:image\/[a-z]+;base64,[^"]+)"/g)].map(x=>x[1]))];let nv=v;
    for(const a of achados)nv=nv.split(a).join(await subirImagem(a));out[k]=nv}
  return out;
}
/* ---- Inspeção visual antes de enviar (28/11/2026) ---- */
let CONFERIDA={},ATUAL=null;
function chaveConf(){return 'atlas_lote_conf_'+(LOTE?LOTE.prova+(LOTE.conserto?'#conserto'+LOTE.conserto:''):'')}
function carregarConferidas(){try{CONFERIDA=JSON.parse(sessionStorage.getItem(chaveConf())||'{}')||{}}catch{CONFERIDA={}}
  // 12/12/2026: a disciplina trocada pelo ADM (dentro da mesma área) fica guardada junto com a conferência
  let tr={};try{tr=JSON.parse(sessionStorage.getItem(chaveConf()+'_disc')||'{}')||{}}catch{}
  for(const q of (LOTE&&LOTE.questoes)||[]){if(tr[q.n]&&areaDe(tr[q.n])===areaDe(q.disciplina_original||q.disciplina)){q.disciplina_original=q.disciplina_original||q.disciplina;q.disciplina=tr[q.n]}}}
const AREAS_LOTE=[['Português','Literatura','Inglês','Artes','Educação Física'],['História','Geografia','Filosofia','Sociologia'],['Física','Química','Biologia','Matemática']];
function areaDe(d){return AREAS_LOTE.find(a=>a.includes(d))||null}
function trocarDisciplina(q,nova){
  if(!areaDe(nova)||areaDe(nova)!==areaDe(q.disciplina_original||q.disciplina))return;
  q.disciplina_original=q.disciplina_original||q.disciplina;q.disciplina=nova;
  let tr={};try{tr=JSON.parse(sessionStorage.getItem(chaveConf()+'_disc')||'{}')||{}}catch{}
  if(nova===q.disciplina_original){delete tr[q.n];delete q.disciplina_original}else tr[q.n]=nova;
  try{sessionStorage.setItem(chaveConf()+'_disc',JSON.stringify(tr))}catch{}
  mostrarPrevia();abrirInspecao(q.n)}
function guardarConferidas(){try{sessionStorage.setItem(chaveConf(),JSON.stringify(CONFERIDA))}catch{}}
/* Mostra a questão sem usar innerHTML: só as marcas que a rotina gera (parágrafo, imagem colada, negrito/itálico).
   Tabela e lista entraram em 07/12/2026: o editor, as Pendências e o Word do Diagramador já aceitavam; só esta tela descartava. */
const TAGS_OK={P:1,BR:1,B:1,I:1,EM:1,STRONG:1,U:1,SUP:1,SUB:1,IMG:1,DIV:1,SPAN:1,UL:1,OL:1,LI:1,TABLE:1,THEAD:1,TBODY:1,TR:1,TD:1,TH:1};
// imagem que já está guardada no ATLAS (a questão veio das Pendências do ADM): link assinado do servidor
const IMG_DO_ATLAS=/^https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?e=\d{1,12}&s=[0-9a-f]{64}$/;
function renderSeguro(htmlTexto,destino){
  destino.replaceChildren();
  const doc=new DOMParser().parseFromString(String(htmlTexto||''),'text/html');
  const copia=no=>{
    if(no.nodeType===3)return document.createTextNode(no.nodeValue);
    if(no.nodeType!==1||!TAGS_OK[no.tagName])return null;
    if(no.tagName==='IMG'){const src=no.getAttribute('src')||'';if(!/^data:image\/(png|jpeg|webp);base64,/.test(src)&&!IMG_DO_ATLAS.test(src))return null;
      const im=document.createElement('img');im.src=src;im.alt='Imagem da questão';
      // a largura que você escolher no Editar fica guardada na imagem; sem ela, a figura entra num tamanho de coluna de prova
      const w=/(?:^|;)\s*width\s*:\s*([\d.]+(?:%|px))/i.exec(no.getAttribute('style')||'');
      if(w)im.style.width=w[1];else im.style.maxWidth='560px';
      return im}
    // equação: desenha a fórmula a partir do LaTeX, como o Editar e as telas do Supervisor já fazem
    if(no.tagName==='SPAN'&&no.classList.contains('atlas-equation')){
      const latex=no.getAttribute('data-latex')||no.textContent||'';
      const formula=document.createElement('span');formula.className='atlas-equation';formula.dataset.latex=latex;
      try{formula.innerHTML=AtlasRich.mathMarkup(latex);}catch{formula.textContent=latex;}
      return formula}
    const el=document.createElement(no.tagName.toLowerCase());
    // só o que muda o desenho: bloco de versos e célula que ocupa mais de uma linha/coluna
    if(no.tagName==='DIV'&&no.classList.contains('versos'))el.className='versos';
    if(no.tagName==='OL'&&no.classList.contains('atlas-linhas'))el.className='atlas-linhas';   // texto com as linhas numeradas (12/12/2026)
    if(no.tagName==='LI'&&no.classList.contains('recuo'))el.className='recuo';
    if(no.tagName==='TD'||no.tagName==='TH')for(const at of ['colspan','rowspan']){const v=no.getAttribute(at);if(/^[1-9]\d?$/.test(v||''))el.setAttribute(at,v)}
    for(const f of no.childNodes){const c=copia(f);if(c)el.append(c)}
    return el;
  };
  for(const no of doc.body.childNodes){const c=copia(no);if(c)destino.append(c)}
}
function enviaveis(){return LOTE?LOTE.questoes.filter(q=>q.situacao!=='manual'&&!q.repetida&&!q.eliminada):[]}
function visiveis(){return LOTE?LOTE.questoes.filter(q=>(q.dados||q.previa||q.situacao==='manual')&&!q.repetida&&!q.eliminada):[]}
// Com um filtro de situação ligado, a conferência anda só dentro dele (dá para despachar
// primeiro as que sobem direto e deixar as com aviso para depois).
function paraConferir(){if(FILTRO==='manual')return visiveis().filter(q=>q.situacao==='manual');return enviaveis().filter(q=>FILTRO==='direto'?q.situacao==='direto':FILTRO==='aviso'?q.situacao==='aviso':true)}
function proximaPendente(){const p=paraConferir().find(q=>!CONFERIDA[q.n]);return p?p.n:undefined}
function abrirInspecao(n){
  if(n===undefined||!LOTE)return;
  const q=LOTE.questoes.find(x=>x.n===n);if(!q||q.eliminada||q.repetida||(!q.dados&&!q.previa&&q.situacao!=='manual'))return;
  ATUAL=n;fecharEdicao();fecharEliminar();fecharReprovar();const l=visiveis(),pos=l.findIndex(x=>x.n===n),manual=q.situacao==='manual';
  $('#insp').hidden=false;
  $('#i-tit').textContent='Questão '+String(q.n).padStart(2,'0')+' — '+(areaDe(q.disciplina)?'':q.disciplina);
  if(areaDe(q.disciplina)){const sel=document.createElement('select');sel.id='i-disc';sel.className='i-disc';sel.title='Trocar a disciplina (só dentro da mesma área)';
    for(const d of areaDe(q.disciplina_original||q.disciplina)){const o=document.createElement('option');o.value=o.textContent=d;o.selected=d===q.disciplina;sel.append(o)}
    sel.onchange=()=>trocarDisciplina(q,sel.value);$('#i-tit').append(sel);
    if(q.disciplina_original){const t=document.createElement('span');t.className='i-trocada';t.textContent='disciplina trocada por você';$('#i-tit').append(t)}}
  const og=$('#i-origem');og.replaceChildren();const ori=q.original||null;og.hidden=!ori;
  if(ori){const tx=document.createElement('div');const b=document.createElement('b');b.textContent='Original: ';const b2=document.createElement('b');b2.textContent=' · questão '+ori.numero;
    tx.append(b,ori.arquivo||'',b2);const c=document.createElement('code');c.textContent=ori.caminho||'';tx.append(document.createElement('br'),c);
    const bt=document.createElement('button');bt.type='button';bt.className='btn i-copiar';bt.textContent='Copiar caminho';
    bt.onclick=async()=>{try{await navigator.clipboard.writeText(ori.caminho||'');bt.textContent='Copiado ✓'}catch{bt.textContent='Não deu para copiar'}setTimeout(()=>bt.textContent='Copiar caminho',2000)};og.append(tx,bt)}
  $('#i-sub').textContent=(pos+1)+' de '+l.length+(manual?' · vai para inserir à mão':' · '+(q.dados&&q.dados.gabarito?'gabarito '+q.dados.gabarito:'sem gabarito (o professor marca)'))+(q.editada?' · editada por você':'')+(CONFERIDA[q.n]?(q.ressalva?' · aprovada com ressalva':' · já aprovada'):'')
    +(q.grupo?' · grupo com a questão '+LOTE.questoes.filter(x=>x.grupo===q.grupo&&x.n!==q.n).map(x=>String(x.n).padStart(2,'0')).join(', '):'');
  const cm=$('#i-manual');cm.replaceChildren();cm.hidden=!manual;
  if(manual){const t=document.createElement('b');t.textContent='Esta questão não entra automaticamente';const p2=document.createElement('p');p2.style.margin='3px 0 0';
    p2.textContent='Motivo: '+(q.motivo||'')+'. '+(q.previa||q.dados?'Abaixo está o conteúdo disponível da questão. ':'O lote não trouxe o conteúdo desta questão. Copie o enunciado e as alternativas do Word para montá-la aqui. ')+'Você pode usar o botão Montar esta questão, ou deixar '+(CFG.adm?'para inserir à mão depois.':'como está: ela vai para o ADM inserir.');cm.append(t,p2)}
  if(LOTE.conserto&&LOTE.info&&!manual){cm.hidden=false;const c=LOTE.info;
    const t=document.createElement('b');t.textContent=(c.origem==='leitura'?'Vinda das Pendências: a leitura automática não completou esta questão':'Mandada por '+c.por+' para consertar')+(c.total?' · questão '+c.n+' de '+c.total:'');
    const p1=document.createElement('p');p1.style.margin='3px 0 0';p1.textContent='Motivo do digitador: '+c.motivo;
    const p2=document.createElement('p');p2.style.margin='3px 0 0';
    // 12/12/2026: "Documento em:" só com o caminho do Word; o número da questão vai à parte, com botão de copiar
    const mm=String(c.arquivo||'').match(/^([A-Za-z]:\\.*?\.docx)(?:\s*·\s*questão\s*(.+))?$/i);
    if(mm){const cam=mm[1];p2.append('Documento em: ');const cd=document.createElement('code');cd.textContent=cam;p2.append(cd);
      if(mm[2]){const b=document.createElement('b');b.textContent=' — questão '+mm[2];p2.append(b)}
      const bt=document.createElement('button');bt.type='button';bt.className='btn i-copiar';bt.style.marginLeft='8px';bt.textContent='Copiar caminho';
      bt.onclick=async()=>{try{await navigator.clipboard.writeText(cam);bt.textContent='Copiado ✓'}catch{bt.textContent='Não deu para copiar'}setTimeout(()=>bt.textContent='Copiar caminho',2000)};p2.append(bt)}
    else p2.textContent='Prova: '+c.arquivo;cm.append(t,p1,p2)}
  const cx=$('#i-avisos');cx.replaceChildren();const av=q.avisos||[];cx.hidden=!av.length&&!q.parecida;
  if(q.parecida){const t=document.createElement('p');const b=document.createElement('b');b.textContent='Parecida com '+q.parecida.codigo+': ';t.append(b,'as 5 alternativas são iguais, mas o enunciado é outro. Se for a mesma questão, reprove; se for diferente, aprove.');cx.append(t);if(q.parecida.dados&&q.dados)cx.append(AtlasRepetidas.painel(q.dados,q.parecida.dados,{tituloMinha:'Questão '+String(q.n).padStart(2,'0')+' · desta prova',tituloOutra:q.parecida.codigo+' · no banco',rep:q.parecida}))}
  if(q.substitui)painelSubstituir(q,cx);
  for(const a of av){const p3=document.createElement('p');p3.textContent=(window.AtlasRich?AtlasRich.fraseAviso(a):((a.onde?a.onde+': ':'')+a.problema))+(a.sugestao?' → '+a.sugestao:'');cx.append(p3)}
  const d=q.dados||{};
  montarTextos($('#i-base'),d,manual&&!q.dados?(q.previa||''):null);
  $('#i-ref').textContent='';
  renderSeguro(d.comando||'',$('#i-cmd'));
  const ol=$('#i-alts');ol.replaceChildren();
  if(!manual||q.dados)for(const L of 'ABCDE'){const li=document.createElement('li');if(d.gabarito===L)li.className='certa';
    const b=document.createElement('span');b.className='let';b.textContent=L+')';const sp=document.createElement('span');sp.className='txt';renderSeguro(d['alt-'+L.toLowerCase()],sp);li.append(b,sp);ol.append(li)}
  $('#i-aprovar').disabled=manual;$('#i-ressalva').disabled=manual;$('#i-tirar').disabled=manual;
  const iguais=manual?'':alternativasIguais(q);
  if(iguais){
    if(CONFERIDA[q.n]){delete CONFERIDA[q.n];guardarConferidas();mostrarPrevia()}
    $('#i-aprovar').disabled=true;$('#i-ressalva').disabled=true;
    const p=document.createElement('p');p.style.color='#a01e2a';const b=document.createElement('b');b.textContent='Não dá para aprovar ainda: ';
    p.append(b,'as alternativas '+iguais+' estão iguais e o ATLAS recusaria a questão. Clique em ✎ Editar e corrija uma delas.');cx.prepend(p);cx.hidden=false;
  }
  if(q.substitui){$('#i-aprovar').disabled=true;$('#i-ressalva').disabled=true}   // decide pelos botões do quadro da repetida
  $('#i-aprovar').textContent=CONFERIDA[q.n]?'Já aprovada — ver a próxima':'✓ Aprovar e ver a próxima';
  $('#i-editar').textContent=manual?'✎ Montar esta questão':'✎ Editar';
  $('#i-fora').hidden=!(CFG.adm&&PEND&&LOTE&&LOTE.prova===PEND.prova&&PEND.n===q.n);$('#i-fora-box').hidden=true;
  $('#insp').scrollIntoView({block:'nearest'});
}
/* ---- Repetida do ENEM lado a lado (12/12/2026, mockup aprovado pelo Marinho) ----
   A questão nova continua na lista. O ADM compara com a do banco: "É a mesma" troca a do banco pela nova
   (o código fica; a catalogação antiga sai); "Não é repetida" manda a nova como questão nova. */
async function painelSubstituir(q,cx){
  cx.hidden=false;const s=q.substitui;
  const box=document.createElement('div');box.className='rep-enem';
  const t=document.createElement('p');const b=document.createElement('b');b.textContent='Parece a questão '+s.codigo+', que já está no banco ';
  t.append(b,'('+AtlasRepetidas.rotulo(s)+'). Confira as duas; as diferenças estão grifadas.');box.append(t);
  const lugar=document.createElement('div');lugar.textContent='Carregando a questão do banco…';box.append(lugar);
  const acoes=document.createElement('div');acoes.className='insp-acoes';
  const bt1=document.createElement('button');bt1.type='button';bt1.className='btn v';bt1.textContent='✓ É a mesma: trocar a do banco pela nova';
  const bt2=document.createElement('button');bt2.type='button';bt2.className='btn';bt2.textContent='✗ Não é repetida: entra como questão nova';
  const nota=document.createElement('p');nota.className='nota';nota.textContent='"Trocar" mantém o código '+s.codigo+' (provas e seleções que usam a questão continuam funcionando), mas o texto, o gabarito e a classificação passam a ser os da nova. A versão antiga fica no histórico da questão.';
  if(q.grupo){bt1.disabled=true;nota.textContent='Esta questão faz parte de um grupo (texto compartilhado): a troca automática não vale para grupo. Envie como nova ou troque à mão.'}
  const dz=CONFERIDA[q.n];if(dz){const f=document.createElement('p');f.style.fontWeight='bold';f.textContent=dz==='trocar'?'Decidido: trocar a do banco pela nova.':'Decidido: entra como questão nova.';box.append(f)}
  acoes.append(bt1,bt2);box.append(acoes,nota);cx.prepend(box);
  const decidir=(v)=>{if(v==='trocar'&&!s.versao)return;CONFERIDA[q.n]=v;guardarConferidas();mostrarPrevia();const p=proximaPendente();if(p!==undefined)abrirInspecao(p);else abrirInspecao(q.n)};
  bt1.addEventListener('click',()=>decidir('trocar'));bt2.addEventListener('click',()=>decidir('nova'));
  bt1.disabled=true;
  try{const r=await api('/api/adm/itens/'+encodeURIComponent(s.codigo));if(ATUAL!==q.n)return;
    s.versao=r.item.versao_atual;lugar.replaceChildren(AtlasRepetidas.painel(q.dados,r.item.dados||{},{tituloMinha:'Nova — do PDF original do ENEM',tituloOutra:'No banco — '+s.codigo}));
    if(!q.grupo)bt1.disabled=false}
  catch(e){if(e.message!=='__sessao__')lugar.textContent='Não deu para abrir a questão do banco ('+e.message+').'}
}
/* ---- Editar a questão antes de enviar (29/11/2026) ---- */
let RICH=null,EXTRAS=null,EDITANDO=false;
const CAMPOS_RICOS_LOTE=['texto-base','comando','alt-a','alt-b','alt-c','alt-d','alt-e'];
function abrirEdicao(){
  if(ATUAL===null||!RICH)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q)return;
  if(!q.dados)q.dados={etapa:'em',gabarito:(q.rascunho&&/^[A-E]$/.test(q.rascunho.gabarito||''))?q.rascunho.gabarito:'','texto-base':q.previa||'',comando:'','alt-a':'','alt-b':'','alt-c':'','alt-d':'','alt-e':''};
  if(EXTRAS)EXTRAS.escrever(q.dados);
  for(const id of CAMPOS_RICOS_LOTE)RICH.write(id,q.dados[id]||'');
  $('#ed-referencia').value=q.dados.referencia||'';
  $('#ed-gabarito').value=q.dados.gabarito||'';
  $('#i-edit-erro').textContent='';
  EDITANDO=true;$('#i-edit').hidden=false;$('#i-salvar-lado').disabled=false;$('#i-edit').scrollIntoView({block:'nearest'});
  for(const b of ['#i-aprovar','#i-ressalva','#i-tirar','#i-editar','#i-ant','#i-prox'])$(b).disabled=true;
}
/* ---- Aprovar com ressalva (29/11/2026): a questão sobe com um aviso em destaque para o Supervisor ---- */
const QUEM=()=>CFG.adm?'ADM':'digitador',ONDE_RESSALVA_DE=()=>CFG.adm?'Ressalva do ADM':'Ressalva do digitador';
function abrirRessalva(){
  if(ATUAL===null)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q||!q.dados)return;
  const jaTem=(q.avisos||[]).find(a=>a.onde===ONDE_RESSALVA_DE());
  const auto=(q.avisos||[]).filter(a=>a.onde!==ONDE_RESSALVA_DE()).map(a=>(a.onde?a.onde+': ':'')+a.problema).join(' ');
  $('#ress-texto').value=jaTem?jaTem.problema:auto;
  $('#ress-erro').textContent='';
  $('#i-ress').hidden=false;
  for(const b of ['#i-aprovar','#i-ressalva','#i-tirar','#i-editar','#i-ant','#i-prox'])$(b).disabled=true;
  $('#ress-texto').focus();
}
function fecharRessalva(){
  const caixa=$('#i-ress');if(!caixa||caixa.hidden)return;
  caixa.hidden=true;
  for(const b of ['#i-aprovar','#i-ressalva','#i-tirar','#i-editar','#i-ant','#i-prox']){const el=$(b);if(el)el.disabled=false}
}
function confirmarRessalva(){
  if(ATUAL===null)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q||!q.dados)return;
  if(bloqueadaPorIguais(q))return;
  const texto=$('#ress-texto').value.replace(/\s+/g,' ').trim();
  if(!texto)return void($('#ress-erro').textContent='Escreva o que o professor revisor precisa olhar nesta questão.');
  if(texto.length>400)return void($('#ress-erro').textContent='Escreva uma ressalva mais curta (até 400 letras).');
  const foto=fotoDe(q);
  q.avisos=(q.avisos||[]).filter(a=>a.onde!==ONDE_RESSALVA_DE()).concat([{onde:ONDE_RESSALVA_DE(),problema:texto,sugestao:'',trecho:''}]);
  q.ressalva=true;if(q.situacao==='direto')q.situacao='aviso';
  fecharRessalva();aprovarAtual(foto);
}
function fecharEdicao(){
  EDITANDO=false;$('#i-salvar-lado').disabled=true;const caixa=$('#i-edit');if(caixa)caixa.hidden=true;
  fecharRessalva();for(const b of ['#i-aprovar','#i-ressalva','#i-tirar','#i-editar','#i-ant','#i-prox']){const el=$(b);if(el)el.disabled=false}
}
function salvarEdicao(){
  if(ATUAL===null||!RICH)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q)return;
  const falta=['comando','alt-a','alt-b','alt-c','alt-d','alt-e'].filter(id=>!RICH.valid(id));
  if(falta.length)return void($('#i-edit-erro').textContent='Preencha: '+falta.map(f=>f==='comando'?'o enunciado':'a alternativa '+f.slice(-1).toUpperCase()).join(', ')+'.');
  for(const id of CAMPOS_RICOS_LOTE)q.dados[id]=RICH.valid(id)?RICH.read(id):'';
  q.dados.referencia=$('#ed-referencia').value.trim();
  const lidos=EXTRAS?(EXTRAS.ler()||{}):{};
  const novosTextos=(lidos.textos_extras||[]).filter(t=>t&&String(t.texto||'').replace(/<[^>]*>/g,'').trim()||/<img\b/i.test(String((t&&t.texto)||'')));
  if(novosTextos.length)q.dados.textos_extras=novosTextos;else delete q.dados.textos_extras;
  q.dados.gabarito=$('#ed-gabarito').value;
  q.titulo=(RICH.read('comando')||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim().slice(0,110)||q.titulo;
  if(q.situacao==='manual'){
    q.situacao='aviso';delete q.motivo;delete q.previa;
    LOTE.manuais=(LOTE.manuais||[]).filter(m=>m.n!==q.n);sincronizarPendencias();
    q.avisos=(q.avisos||[]).concat([{onde:'Montagem',problema:'O '+QUEM()+' montou esta questão à mão a partir da prova, porque a leitura automática não conseguiu.',sugestao:'',trecho:''}]);
    q.editada=true;
  }
  if(!q.editada){
    q.editada=true;
    /* 04/12/2026: o aviso "O ADM corrigiu esta questão" foi tirado; só avisa quem precisa agir. */
    if(q.situacao==='direto')q.situacao='aviso';
  }
  fecharEdicao();mostrarPrevia();abrirInspecao(q.n);
  status($('#app-status'),'Questão '+String(q.n).padStart(2,'0')+' corrigida. A correção vale só para este envio; o arquivo da prova não muda.');
}
const ROMANOS=['I','II','III','IV','V'];
/* Mostra o texto de apoio da questão. Com mais de um, escreve TEXTO I, TEXTO II… como o ATLAS faz,
   e põe a referência logo embaixo de cada um. */
function montarTextos(destino,dados,previa){
  destino.replaceChildren();
  if(previa!==null&&previa!==undefined){renderSeguro(previa,destino);return}
  const lista=[{texto:(dados&&dados['texto-base'])||'',referencia:(dados&&dados.referencia)||''}]
    .concat(((dados&&dados.textos_extras)||[]).map(t=>({texto:(t&&t.texto)||'',referencia:(t&&t.referencia)||''})))
    .filter(t=>t.texto||t.referencia);
  const varios=lista.length>1;
  lista.forEach((t,k)=>{
    if(varios){const h=document.createElement('p');h.className='texto-tit';h.textContent='TEXTO '+(ROMANOS[k]||(k+1));destino.append(h)}
    if(t.texto){const cx=document.createElement('div');renderSeguro(t.texto,cx);destino.append(cx)}
    if(t.referencia){const r=document.createElement('p');r.className='ref';r.textContent=t.referencia;destino.append(r)}
  });
}
function fecharInspecao(){ATUAL=null;fecharEdicao();fecharRessalva();fecharEliminar();fecharReprovar();fecharFora();$('#insp').hidden=true}
function irPara(passoN){
  const l=visiveis(),i=l.findIndex(q=>q.n===ATUAL);if(i<0)return;
  const j=i+passoN;if(j<0||j>=l.length)return fecharInspecao();
  abrirInspecao(l[j].n);
}
/* Alternativas iguais (06/12/2026): o servidor recusa a questão, e aprovada ela ficava presa no envio (FALTANTES_2BIM,
   questão 05, C e D iguais). Agora não dá para aprovar: primeiro corrige no Editar. Devolve "C e D" ou ''. */
function alternativasIguais(q){
  if(!q||!q.dados||!window.AtlasRich||!AtlasRich.alternativasRepetidas)return '';
  const g=AtlasRich.alternativasRepetidas(q.dados)[0];if(!g)return '';
  const L=g.map(x=>x.toUpperCase());return L.length===2?L.join(' e '):L.slice(0,-1).join(', ')+' e '+L[L.length-1];
}
function bloqueadaPorIguais(q){
  const ig=alternativasIguais(q);if(!ig)return false;
  status($('#app-status'),'Questão '+String(q.n).padStart(2,'0')+': as alternativas '+ig+' estão iguais. Corrija em ✎ Editar antes de aprovar.',true);
  return true;
}
/* ---- Desfazer (13/12/2026, mockup aprovado): a última aprovação ou reprovação volta atrás por 15 s ---- */
let DESFAZER=null,DESFAZER_T=null;
function fotoDe(q){return {q:JSON.parse(JSON.stringify(q)),conf:CONFERIDA[q.n],manuais:JSON.parse(JSON.stringify(LOTE.manuais||[]))}}
function oferecerDesfazer(foto,texto){
  DESFAZER=foto;$('#desfazer-txt').textContent=texto;$('#desfazer').hidden=false;
  clearTimeout(DESFAZER_T);DESFAZER_T=setTimeout(()=>{DESFAZER=null;$('#desfazer').hidden=true},15000);
}
function desfazer(){
  const f=DESFAZER;DESFAZER=null;clearTimeout(DESFAZER_T);$('#desfazer').hidden=true;if(!f||!LOTE)return;
  const i=LOTE.questoes.findIndex(x=>x.n===f.q.n);if(i<0||LOTE.questoes[i].eliminada)return;
  LOTE.questoes[i]=f.q;LOTE.manuais=f.manuais;if(f.conf)CONFERIDA[f.q.n]=f.conf;else delete CONFERIDA[f.q.n];
  guardarConferidas();sincronizarPendencias();mostrarPrevia();abrirInspecao(f.q.n);
  status($('#app-status'),'Questão '+String(f.q.n).padStart(2,'0')+' voltou como estava.');
}
function aprovarAtual(foto){
  if(ATUAL===null)return;
  const qa=LOTE.questoes.find(x=>x.n===ATUAL);
  if(bloqueadaPorIguais(qa))return;
  const f=foto&&foto.q?foto:(CONFERIDA[ATUAL]?null:fotoDe(qa)),nn=ATUAL;
  CONFERIDA[ATUAL]=true;if(f)oferecerDesfazer(f,'Questão '+String(nn).padStart(2,'0')+(qa.ressalva?' aprovada com ressalva.':' aprovada.'));guardarConferidas();
  const l=paraConferir(),i=l.findIndex(q=>q.n===ATUAL),prox=l.slice(i+1).find(q=>!CONFERIDA[q.n])||l.find(q=>!CONFERIDA[q.n]);
  mostrarPrevia();
  if(prox)abrirInspecao(prox.n);else{fecharInspecao();status($('#app-status'),'Todas as questões foram conferidas. Pode enviar.')}
}
function reprovar(q,motivo){
  if(q.dados||q.previa)q.antes_reprovar={dados:q.dados,previa:q.previa};   // 13/12/2026: o texto fica guardado (Eliminar e Desfazer)
  q.situacao='manual';q.motivo=motivo;delete q.dados;delete q.previa;delete CONFERIDA[q.n];
  LOTE.manuais=(LOTE.manuais||[]).filter(m=>m.n!==q.n).concat([{n:q.n,disciplina:q.disciplina,motivo:q.motivo}]).sort((a,b)=>a.n-b.n);
}
function tirarAtual(){
  if(ATUAL===null)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q)return;
  if(CFG.rotas.consertar&&q.dados)return abrirReprovar();   // digitador: escreve o motivo e a questão vai inteira ao ADM
  oferecerDesfazer(fotoDe(q),'Questão '+String(q.n).padStart(2,'0')+' foi para editar à mão (inserir à mão).');
  reprovar(q,CFG.adm?'reprovada por você na conferência; vai para inserir à mão':'reprovada na conferência; vai para o ADM inserir');guardarConferidas();sincronizarPendencias();
  const prox=proximaPendente();mostrarPrevia();
  if(prox!==undefined)abrirInspecao(prox);else fecharInspecao();
}
/* ---- Questão para consertar (02/12/2026): o digitador não conseguiu ajustar; o ADM recebe a questão inteira ---- */
function abrirReprovar(){
  if(ATUAL===null)return;
  $('#repr-texto').value='';status($('#repr-erro'),'');$('#i-repr').hidden=false;
  for(const b of BOTOES_INSP)$(b).disabled=true;
  $('#repr-texto').focus();
}
function fecharReprovar(){
  const caixa=$('#i-repr');if(!caixa||caixa.hidden)return;
  caixa.hidden=true;for(const b of BOTOES_INSP){const el=$(b);if(el)el.disabled=false}
}
async function confirmarReprovar(){
  if(ATUAL===null)return;
  const q=LOTE.questoes.find(x=>x.n===ATUAL);if(!q||!q.dados)return;
  const motivo=$('#repr-texto').value.replace(/\s+/g,' ').trim();
  if(motivo.length<5)return void status($('#repr-erro'),'Descreva o que você não conseguiu fazer.',true);
  $('#repr-ok').disabled=true;$('#repr-cancelar').disabled=true;status($('#repr-erro'),'Devolvendo a questão ao Administrador…');
  try{
    await api(CFG.rotas.consertar,{method:'POST',body:{prova:LOTE.prova,n:q.n,total:LOTE.questoes.length,disciplina:q.disciplina,motivo,arquivo:LOTE.arquivo||'',dados:await comImagensSubidas(q.dados),avisos:q.avisos||[]}});
    fecharReprovar();reprovar(q,'reprovada: '+motivo+' — está com o ADM para consertar');guardarConferidas();
    const prox=proximaPendente();mostrarPrevia();
    if(prox!==undefined)abrirInspecao(prox);else fecharInspecao();
    status($('#app-status'),'Questão '+String(q.n).padStart(2,'0')+' devolvida ao Administrador, com a sua descrição. Ele vê a questão nas Pendências dele.');
  }catch(e){if(e.message!=='__sessao__')status($('#repr-erro'),e.message,true)}
  finally{$('#repr-ok').disabled=false;$('#repr-cancelar').disabled=false}
}
/* O ADM abre uma questão das Pendências: ela entra aqui como um lote de uma questão só, para editar, aprovar e
   enviar pelo mesmo caminho do lote. O servidor tira a pendência quando a questão entra no banco. */
async function carregarConserto(id,aviso){
  status($('#app-status'),'Abrindo a questão…');
  try{
    const c=(await api('/api/adm/pendencias/lote/'+id)).conserto;
    const titulo=String((c.dados&&c.dados.comando)||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim().slice(0,110);
    LOTE={formato:'atlas-lote-1',prova:c.prova,conserto:c.id,info:c,manuais:[],
      questoes:[{n:c.n,disciplina:c.disciplina,titulo,situacao:(c.avisos||[]).length?'aviso':'direto',dados:c.dados,avisos:c.avisos||[]}]};
    RESULTADO={};FILTRO='faltam';carregarConferidas();status($('#app-status'),'');mostrarPrevia();abrirInspecao(c.n);await procurarRepetidas();if(aviso)status($('#app-status'),aviso);
  }catch(e){if(e.message!=='__sessao__')status($('#app-status'),e.message,true)}
}
async function enviarTudo(){
  if(ENVIANDO||!LOTE)return;ENVIANDO=true;$('#enviar').disabled=true;$('#trocar').disabled=true;passo(3);$('#resultado').hidden=true;
  const fila=LOTE.questoes.filter(q=>q.situacao!=='manual'&&!q.repetida&&!q.eliminada&&CONFERIDA[q.n]&&!(q.substitui&&CONFERIDA[q.n]!=='trocar'&&CONFERIDA[q.n]!=='nova')&&!(RESULTADO[q.n]&&RESULTADO[q.n].ok));
  // questões que dividem o mesmo texto vão juntas, como um grupo (testlet) do ATLAS
  const porGrupo=new Map(),envios=[];
  for(const q of fila){if(!q.grupo){envios.push([q]);continue}
    if(!porGrupo.has(q.grupo))porGrupo.set(q.grupo,[]);porGrupo.get(q.grupo).push(q)}
  for(const qs of porGrupo.values())if(qs.length>1)envios.push(qs);else envios.push([qs[0]]);
  envios.sort((a,b)=>a[0].n-b[0].n);
  $('#prog').hidden=false;$('#barra-i').style.width='0';let feito=0;
  for(const qs of envios){
    const nums=qs.map(q=>String(q.n).padStart(2,'0')).join(' e ');
    $('#prog-txt').textContent='Enviando '+(feito+1)+' de '+envios.length+' ('+(qs.length>1?'questões ':'questão ')+nums+', '+qs[0].disciplina+')…';
    try{
      if(qs.length>1){
        const texto=await comImagensSubidas({'texto-base':qs[0].dados['texto-base']||'',referencia:qs[0].dados.referencia||'',textos_extras:qs[0].dados.textos_extras||[]});
        const itens=[];
        for(const q of qs)itens.push({dados:await comImagensSubidas({...q.dados,'texto-base':'',referencia:'',textos_extras:[]}),avisos:q.avisos||[],caminho:(q.original||{}).caminho});
        const r=await api(CFG.rotas.grupo,{method:'POST',body:{disciplina:qs[0].disciplina,texto,itens,lote:{prova:LOTE.prova}}});
        qs.forEach((q,k)=>{RESULTADO[q.n]={ok:true,codigo:(r.grupo.itens||[])[k]||'',grupo:r.grupo.codigo}});
        const meds=qs.map((q,k)=>q.medida_inep&&(r.grupo.itens||[])[k]?{codigo:r.grupo.itens[k],...q.medida_inep}:null).filter(Boolean);
        if(meds.length&&CFG.adm){try{await api('/api/adm/medidas',{method:'POST',body:{origem:String(LOTE.prova||'ENEM').replace(/_/g,' '),medidas:meds}})}catch(e){for(const q of qs)RESULTADO[q.n].aviso='enviada, mas a dificuldade do INEP não foi gravada ('+e.message+')'}}
      }else{
        const q=qs[0];
        let r;
        if(q.substitui&&CONFERIDA[q.n]==='trocar')
          r=await api('/api/adm/itens/'+encodeURIComponent(q.substitui.codigo)+'/substituir',{method:'POST',body:{versao:q.substitui.versao,disciplina:q.disciplina,dados:await comImagensSubidas(q.dados),lote:LOTE.prova,caminho:(q.original||{}).caminho}});
        else r=await api(CFG.rotas.enviar,{method:'POST',body:{disciplina:q.disciplina,dados:await comImagensSubidas(q.dados),avisos:q.avisos||[],caminho:(q.original||{}).caminho,...(q.substitui&&CONFERIDA[q.n]==='nova'?{confirmar_repetida:true}:{}),...(LOTE.conserto?{pendencia:LOTE.conserto}:{lote:{prova:LOTE.prova,n:q.n}})}});
        RESULTADO[q.n]={ok:true,codigo:r.item.codigo,trocada:!!(q.substitui&&CONFERIDA[q.n]==='trocar')};
        // ENEM: a dificuldade é a medida do INEP, gravada à parte e travada na régua
        if(q.medida_inep&&CFG.adm){try{await api('/api/adm/medidas',{method:'POST',body:{origem:String(LOTE.prova||'ENEM').replace(/_/g,' '),medidas:[{codigo:r.item.codigo,...q.medida_inep}]}})}
          catch(e){RESULTADO[q.n].aviso='enviada, mas a dificuldade do INEP não foi gravada ('+e.message+')'}}
      }
    }
    catch(e){if(e.message==='__sessao__'){ENVIANDO=false;$('#trocar').disabled=false;return}
      for(const q of qs){if(e.dados&&e.dados.repetidas)RESULTADO[q.n]={repetida:true,msg:e.message};else RESULTADO[q.n]={erro:true,msg:e.message}}}
    feito++;$('#barra-i').style.width=Math.round(feito/envios.length*100)+'%';
  }
  ENVIANDO=false;$('#trocar').disabled=false;$('#prog').hidden=true;mostrarPrevia();resumo();sincronizarPendencias();
}
function resumo(){
  const v=Object.values(RESULTADO),ok=v.filter(r=>r.ok).length,rep=v.filter(r=>r.repetida).length,er=v.filter(r=>r.erro).length,man=(LOTE.manuais||[]).length;
  const box=$('#resultado');box.hidden=false;box.className='card res';box.replaceChildren();
  const h=document.createElement('h3');h.textContent='Resultado do envio';box.append(h);
  const ul=document.createElement('ul');
  const pl=(n,um,varios)=>n+' '+(n===1?um:varios);
  for(const t of [pl(ok,'questão enviada','questões enviadas')+', em análise, na fila do Professor Revisor de cada disciplina.',pl(rep,'repetida','repetidas')+' (já estava no banco; não foi enviada).',pl(er,'com erro','com erro')+' (ver a tabela).',pl(man,'para inserir à mão','para inserir à mão')+(CFG.adm?' (estão nas suas Pendências; baixe a lista se quiser).':' (já foram para o ADM).')]){const li=document.createElement('li');li.textContent=t;ul.append(li)}
  box.append(ul);
  if(er||rep){const p=document.createElement('p');p.className='obs';p.textContent='Para tentar de novo só as que falharam, clique em "Enviar de novo as pendentes": as já enviadas não são repetidas.';box.append(p)}
  $('#enviar').disabled=false;$('#enviar').textContent='Enviar de novo as pendentes';
  if(LOTE.conserto&&ok){status($('#app-status'),'Questão enviada ao banco, em análise. Ela saiu das suas Pendências.');irParaProximoConserto()}
}
/* 11/12/2026: depois de enviar uma questão das Pendências, a próxima abre sozinha (de preferência da mesma prova,
   na ordem), sem voltar ao painel. */
async function irParaProximoConserto(){
  const atual=LOTE&&LOTE.info;if(!atual)return;
  let prox=null;
  try{const d=await api('/api/adm/pendencias');
    const cs=(d.pendencias||[]).map(p=>p.tipo==='consertar'?p.conserto:null).filter(c=>c&&c.dados&&c.id!==atual.id);
    const mesma=cs.filter(c=>c.prova===atual.prova).sort((a,b)=>a.n-b.n);
    prox=mesma.find(c=>c.n>atual.n)||mesma[0]||cs[0]||null}
  catch(e){return}
  const q2=n=>'Q'+String(n).padStart(2,'0');
  if(!prox)return void status($('#app-status'),q2(atual.n)+' enviada ao banco, em análise; ela saiu das suas Pendências. Não há mais questões para consertar.');
  history.replaceState(null,'',location.pathname+'?consertar='+prox.id);
  $('#resultado').hidden=true;$('#enviar').textContent='Enviar questões ao banco';passo(2);
  await carregarConserto(prox.id,q2(atual.n)+' enviada; ela saiu das suas Pendências. Agora a próxima: '+q2(prox.n)+' · '+(prox.disciplina||'—')+' · '+prox.prova+'.');
}
let LIGADO=false;
/* 06/12/2026: vindo das Pendências ("Ver e completar"): a página pede o arquivo daquele lote e, ao abrir, já mostra a questão. */
let ALVO=null;
/* 11/12/2026: a pasta INSERIR QUESTÕES ATLAS fica ligada a esta página (no próprio navegador, não vai ao servidor).
   Vindo das Pendências, um clique abre o .lote.json certo da pasta (ou de uma subpasta), sem procurar o arquivo. */
function bancoLocal(){return new Promise((ok,erro)=>{const r=indexedDB.open('atlas-lote',1);r.onupgradeneeded=()=>r.result.createObjectStore('pastas');r.onsuccess=()=>ok(r.result);r.onerror=()=>erro(r.error)})}
async function pastaGuardada(){try{const db=await bancoLocal();return await new Promise(ok=>{const t=db.transaction('pastas').objectStore('pastas').get('inserir');t.onsuccess=()=>ok(t.result||null);t.onerror=()=>ok(null)})}catch{return null}}
async function guardarPasta(h){try{const db=await bancoLocal();await new Promise(ok=>{const t=db.transaction('pastas','readwrite');t.objectStore('pastas').put(h,'inserir');t.oncomplete=ok;t.onerror=ok})}catch{}}
async function acharNaPasta(dir,nome,nivel=0){
  try{return await (await dir.getFileHandle(nome)).getFile()}catch{}
  if(nivel>=2)return null;
  for await(const h of dir.values()){if(h.kind==='directory'){const f=await acharNaPasta(h,nome,nivel+1);if(f)return f}}
  return null;
}
async function abrirDaPasta(nome){
  const sit=$('#alvo-sit'),b=$('#alvo-abrir');if(b)b.disabled=true;
  try{
    let dir=await pastaGuardada();
    if(dir&&dir.queryPermission&&(await dir.queryPermission({mode:'read'}))!=='granted'&&(await dir.requestPermission({mode:'read'}))!=='granted')dir=null;
    if(!dir){dir=await window.showDirectoryPicker({id:'atlas-inserir',mode:'read'});await guardarPasta(dir)}
    if(sit)sit.textContent='Procurando '+nome+' na pasta '+dir.name+'…';
    const f=await acharNaPasta(dir,nome);
    if(!f){if(sit)sit.textContent='Não achei '+nome+' na pasta '+dir.name+' nem nas subpastas. Escolha o arquivo pelo botão de baixo (ou ligue outra pasta clicando de novo).';await guardarPasta(null);return}
    if(sit)sit.textContent='';lerArquivo(f);
  }catch(e){if(e&&e.name!=='AbortError'&&sit)sit.textContent='Não deu para abrir pela pasta: '+(e.message||e)+'. Escolha o arquivo pelo botão de baixo.'}
  finally{if(b)b.disabled=false}
}
function abrirAlvo(){
  if(!ALVO||!LOTE)return;
  if(LOTE.prova!==ALVO.prova){status($('#app-status'),'Este arquivo é da prova '+LOTE.prova+'. A questão das Pendências é da prova '+ALVO.prova+': escolha o arquivo '+ALVO.prova+'.lote.json.',true);
    const ax=$('#alvo-box');if(ax){ax.hidden=false;ax.classList.add('errado')}return}
  const q=LOTE.questoes.find(x=>x.n===ALVO.n);ALVO=null;{const ax=$('#alvo-box');if(ax)ax.hidden=true}
  if(!q){status($('#app-status'),'A questão não está neste arquivo.',true);return}
  abrirInspecao(q.n);
}
function iniciarLote(){
  if(LIGADO)return;LIGADO=true;
  {const ps=new URLSearchParams(location.search),pv=(ps.get('prova')||'').trim(),nn=Number(ps.get('n'));
   {const pid=Number(ps.get('pend'));if(pv&&Number.isInteger(nn)&&nn>0&&Number.isInteger(pid)&&pid>0)PEND={prova:pv,n:nn,id:pid}}
   if(pv&&Number.isInteger(nn)&&nn>0){ALVO={prova:pv,n:nn};
     /* 11/12/2026: o pedido do arquivo num quadro grande no topo (o recado em letra pequena passava despercebido) */
     const ax=document.createElement('div');ax.id='alvo-box';ax.className='alvo-box';ax.setAttribute('role','status');
     const t=document.createElement('b');t.className='alvo-tit';t.textContent='📄 Para ver a Q'+String(nn).padStart(2,'0')+', escolha o arquivo desta prova';
     const nome=document.createElement('code');nome.className='alvo-nome';nome.textContent=pv+'.lote.json';
     const p=document.createElement('p');p.textContent='Ele fica na pasta INSERIR QUESTÕES ATLAS. Esta questão ainda não está guardada no ATLAS, só no arquivo do lote: assim que você escolher o arquivo, ela abre sozinha aqui embaixo.';
     ax.append(t,nome,p);
     if(window.showDirectoryPicker){const b=document.createElement('button');b.type='button';b.className='btn p alvo-abrir';b.id='alvo-abrir';
       b.textContent='Abrir este arquivo sozinho';const s=document.createElement('p');s.className='alvo-sit';s.id='alvo-sit';
       pastaGuardada().then(h=>{s.textContent=h?'A pasta '+h.name+' já está ligada: um clique abre o arquivo.':'Na primeira vez, escolha a pasta INSERIR QUESTÕES ATLAS. Depois disso, um clique abre o arquivo certo.'});
       b.addEventListener('click',()=>abrirDaPasta(pv+'.lote.json'));ax.append(b,s)}
     const bx=$('#box-arquivo');bx.parentNode.insertBefore(ax,bx)}}
  $('#arquivo').addEventListener('change',e=>{const f=e.target.files&&e.target.files[0];if(f)lerArquivo(f)});
  {const bx=$('#box-arquivo');   // 07/12/2026: dá para arrastar o arquivo para a caixa
   bx.addEventListener('dragover',e=>{e.preventDefault();bx.classList.add('arrastando')});
   bx.addEventListener('dragleave',()=>bx.classList.remove('arrastando'));
   bx.addEventListener('drop',e=>{e.preventDefault();bx.classList.remove('arrastando');const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(f)lerArquivo(f)})}
  $('#atualizar').addEventListener('click',atualizarLote);
  $('#i-fora').addEventListener('click',abrirFora);$('#fora-cancelar').addEventListener('click',fecharFora);$('#fora-ok').addEventListener('click',confirmarFora);
  $('#trocar').addEventListener('click',()=>{ARQ=null;ARQ_TEXTO='';LOTE=null;RESULTADO={};CONFERIDA={};fecharInspecao();$('#arquivo').value='';$('#box-previa').hidden=true;$('#box-arquivo').hidden=false;$('#resultado').hidden=true;passo(1);status($('#app-status'),'')});
  $('#conferir').addEventListener('click',()=>{const n=proximaPendente();abrirInspecao(n===undefined?(paraConferir()[0]||{}).n:n)});
  $('#i-fechar').addEventListener('click',fecharInspecao);
  RICH=window.AtlasRich?AtlasRich.setup():null;
  if(RICH)EXTRAS=AtlasRich.extras(RICH,{referencia:'ed-referencia'});   // o mesmo "+ Adicionar outro texto" do Professor
  $('#i-ressalva').addEventListener('click',abrirRessalva);
  $('#ress-ok').addEventListener('click',confirmarRessalva);
  $('#ress-cancelar').addEventListener('click',fecharRessalva);
  $('#i-editar').addEventListener('click',abrirEdicao);
  $('#i-salvar').addEventListener('click',salvarEdicao);$('#i-salvar-lado').addEventListener('click',()=>{if(EDITANDO)salvarEdicao()});
  $('#i-cancelar').addEventListener('click',fecharEdicao);
  $('#i-aprovar').addEventListener('click',()=>aprovarAtual());$('#desfazer-btn').addEventListener('click',desfazer);
  $('#i-tirar').addEventListener('click',tirarAtual);
  $('#repr-ok').addEventListener('click',confirmarReprovar);$('#repr-cancelar').addEventListener('click',fecharReprovar);
  $('#i-eliminar').addEventListener('click',abrirEliminar);$('#elim-ok').addEventListener('click',confirmarEliminar);$('#elim-cancelar').addEventListener('click',fecharEliminar);
  $('#i-ant').addEventListener('click',()=>irPara(-1));$('#i-prox').addEventListener('click',()=>irPara(1));
  // setas do teclado: ← anterior, → próxima (pedido do Marinho, 12/12/2026); não age enquanto se digita
  document.addEventListener('keydown',e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||$('#insp').hidden)return;
    const t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;
    const b=$(e.key==='ArrowLeft'?'#i-ant':'#i-prox');if(!b||b.disabled||b.hidden)return;
    e.preventDefault();b.click();
  });
  $('#enviar').addEventListener('click',enviarTudo);$('#baixar').addEventListener('click',baixarManuais);
  document.querySelectorAll('.lote .f').forEach(b=>b.addEventListener('click',()=>{FILTRO=b.dataset.f;mostrarPrevia()}));
}
window.AtlasLote={montar(caixa,cfg){CFG=cfg;caixa.innerHTML=HTML_DA_TELA;if(cfg.adm)caixa.querySelector('#lote').classList.add('lote-adm');   /* 12/12/2026: botões fixos na lateral, só para o ADM */
ajustarTextos();iniciarLote();if(cfg.conserto)carregarConserto(cfg.conserto)}};
