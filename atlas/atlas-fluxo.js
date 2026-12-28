/* Fluxo de preparo das provas (28/12/2026), aba de Avaliações bimestrais. As datas vêm das provas cadastradas e os feriados do
   Calendário do ATLAS. A mesma conta está no servidor (_cloudflare/atlas-api/fluxo.js), que tira daqui o prazo dos professores. */
window.ATLAS_FLUXO=(()=>{
const DIA=864e5,ETAPAS=[['el','Professor elabora','conta sábado e domingo'],['ap','Professores aprovam','dias úteis'],['di','Diagramador','dias úteis'],['gr','Gráfica imprime','dias úteis']];
const CURTO={el:['Elaborar','Elab.'],ap:['Aprovar','Aprov.'],di:['Diagramar','Diagr.'],gr:['Imprimir','Impr.']};
const SEM=['dom','seg','ter','qua','qui','sex','sáb'],MES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const BLOCOS=[['Semanais','#2f5fd0'],['ENEM','#7a2f9e'],['Outros simulados','#b24e08'],['2ª chamada','#1f1f21']];
const ts=iso=>Date.parse(iso+'T00:00:00Z'),iso=t=>new Date(t).toISOString().slice(0,10),wd=t=>new Date(t).getUTCDay(),br=t=>iso(t).slice(8)+'/'+iso(t).slice(5,7),dd=t=>iso(t).slice(8);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let api,raiz,L=[],FER=new Map(),marcadas=new Set(),desfazer=[],sujas=new Set(),timer=0,salvando=null,aviso='',erroSalvar=false,com2=true,vez=0,semCalendario=false;
const util=t=>wd(t)>0&&wd(t)<6&&!FER.has(iso(t)),conta=(k,t)=>k==='el'?!FER.has(iso(t)):util(t),tem=(x,k)=>k!=='ap'||!x.segunda;
/* Nome curto, para caber na coluna: "2ª chamada · Simulado ENEM · 1º dia" vira "2ª ch. ENEM · 1º dia". */
const curto=n=>n.replace(/^2ª chamada · /,'2ª ch. ').replace(/Simulado particular \((.+)\)/,'$1').replace(/Simulado particular/,'Particulares').replace('Simulado ENEM','ENEM');
/* A mesma prova da 1ª e da 2ª série é uma linha só. */
function agrupar(provas){const m=new Map();for(const p of provas){const partes=String(p.nome||'').split(' · '),chave=[p.modalidade,p.formato,p.nome_prova,p.chamada,p.tipo,p.tambem,p.aplicacao].join('|');
    let x=m.get(chave);if(!x){x={chave,ids:[],series:[],nome:curto(partes.slice(2).join(' · ')||p.nome),turmas:partes[1]||'',dia:ts(p.aplicacao),segunda:Number(p.chamada)===2,bloco:Number(p.chamada)===2?3:p.formato==='SEMANAL'?0:/^ENEM/.test(p.modalidade)?1:2,f:JSON.parse(JSON.stringify(p.fluxo))};m.set(chave,x)}
    x.ids.push(p.id);if(!x.series.includes(p.serie))x.series.push(p.serie)}
  return [...m.values()].sort((a,b)=>a.segunda-b.segunda||a.dia-b.dia)}
function plano(x){const vai=x.segunda?null:x.dia-((wd(x.dia)+6)%7)*DIA,et={};let t=vai??x.dia;
  for(const k of ['gr','di','ap','el']){if(!tem(x,k))continue;let g=x.f.g[k],n=x.f.d[k],fim=null;while(g>0){t-=DIA;if(conta(k,t))g--}while(n>0){t-=DIA;if(conta(k,t)){fim??=t;n--}}et[k]=[t,fim]}return{vai,et}}
const visiveis=()=>L.filter(x=>com2||!x.segunda),escolhidas=()=>visiveis().filter(x=>marcadas.has(x.chave));
const foto=()=>JSON.stringify(L.map(x=>[x.chave,x.f]));
function mudou(x){sujas.add(x.chave);clearTimeout(timer);aviso='Salvando…';erroSalvar=false;timer=setTimeout(salvar,700)}
async function salvar(){clearTimeout(timer);timer=0;if(salvando){await salvando;if(!sujas.size)return}
  if(!sujas.size)return;const lote=L.filter(x=>sujas.has(x.chave));sujas=new Set();
  salvando=api('/api/adm/provas/fluxo',{method:'PUT',body:{itens:lote.map(x=>({ids:x.ids,d:x.f.d,g:x.f.g}))}}).then(()=>{if(!sujas.size){aviso='Salvo às '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});erroSalvar=false}},e=>{for(const x of lote)sujas.add(x.chave);aviso='Não salvou: '+(e.message==='__sessao__'?'entre de novo no ATLAS.':e.message);erroSalvar=true});
  await salvando;salvando=null;estado()}
function estado(){const a=raiz.querySelector('.fx-estado');if(!a)return;a.textContent=aviso;a.classList.toggle('error',erroSalvar);raiz.querySelector('.fx-de-novo').hidden=!erroSalvar}
function desenhar(){
  if(!L.length){raiz.innerHTML='<div class="empty">Nenhuma prova cadastrada neste bimestre. O fluxo aparece assim que as provas forem criadas na aba Provas.</div>';return}
  const rola=raiz.querySelector('.fx-rola')?.scrollLeft||0,V=visiveis(),Q=escolhidas(),PL=new Map(V.map(x=>[x,plano(x)]));
  const ini=Math.min(...V.map(x=>PL.get(x).et.el[0])),a=ini-((wd(ini)+6)%7)*DIA,ult=Math.max(...V.map(x=>x.dia)),z=ult+((7-wd(ult))%7+1)*DIA,nd=Math.round((z-a)/DIA);
  const rot=matchMedia('(max-width:700px)').matches?132:236,px=Math.max(22,Math.floor((raiz.clientWidth-rot-2)/nd)),X=t=>Math.round((t-a)/DIA)*px,larg=nd*px;
  const valor=(c,k)=>{const v=[...new Set(Q.filter(x=>tem(x,k)).map(x=>x.f[c][k]))];return !v.length?'–':v.length>1?'varia':v[0]+(v[0]===1?' dia':' dias')};
  const pode=(c,k,v)=>Q.some(x=>tem(x,k)&&(v>0?x.f[c][k]<20:x.f[c][k]>(c==='d'?1:0)));
  let h='<p class="hint">As datas vêm da aba Provas e os feriados, do Calendário. Marque uma ou mais provas e mude os dias: tudo é recalculado de trás para a frente e salvo sozinho. O prazo que os professores recebem para aprovar vem daqui.</p>';
  if(semCalendario)h+='<p class="fx-alerta">O calendário deste ano ainda não tem feriados. <a href="admin-calendario.html">Abra o Calendário</a> e carregue o ano para o fluxo pular esses dias.</p>';
  h+='<div class="fx-pick"><strong>'+(Q.length===1?'Mexendo em: '+esc(Q[0].nome)+' ('+esc(Q[0].turmas)+', '+br(Q[0].dia)+')':Q.length?'Mexendo em '+Q.length+' provas ao mesmo tempo':'Marque no mapa a prova que quer mexer')+'</strong><div class="fx-atalhos">'+
    [['0','Semanais'],['1','ENEM'],['2','Outros simulados'],['3','2ªs chamadas'],['todas','Todas'],['nenhuma','Nenhuma']].filter(([q])=>isNaN(q)||L.some(x=>x.bloco===+q)).map(([q,n])=>'<button type="button" class="secondary" data-marca="'+q+'">'+n+'</button>').join('')+'<button type="button" class="secondary" data-desfaz'+(desfazer.length?'':' disabled')+'>Desfazer</button></div></div>';
  h+='<div class="fx-ctl">'+ETAPAS.map(([k,n,s])=>'<div class="fx-et"><div class="fx-h fx-'+k+'">'+n+'<small>'+s+'</small></div>'+[['d','Dias de trabalho'],['g','Folga depois']].map(([c,r])=>'<div class="fx-l"><span>'+r+'</span><button type="button" data-c="'+c+'" data-k="'+k+'" data-v="-1" aria-label="Menos um dia, '+r+', '+n+'"'+(pode(c,k,-1)?'':' disabled')+'>−</button><b>'+valor(c,k)+'</b><button type="button" data-c="'+c+'" data-k="'+k+'" data-v="1" aria-label="Mais um dia, '+r+', '+n+'"'+(pode(c,k,1)?'':' disabled')+'>+</button></div>').join('')+'</div>').join('')+'</div>';
  const pri=V.reduce((m,x)=>PL.get(x).et.el[0]<PL.get(m).et.el[0]?x:m);
  h+='<div class="fx-msg"><span>A primeira prova a ser elaborada é <b>'+esc(pri.nome)+'</b>, em <b>'+br(PL.get(pri).et.el[0])+'</b>.</span>'+(L.some(x=>x.segunda)?'<label><input type="checkbox" class="fx-2"'+(com2?' checked':'')+'> Mostrar as 2ªs chamadas</label>':'')+'<span class="fx-salvo"><span class="status fx-estado" role="status"></span> <button type="button" class="secondary fx-de-novo" hidden>Tentar de novo</button></span></div>';
  /* mapa */
  let cab='',fundo='';for(let i=0;i<nd;i++){const t=a+i*DIA,fer=FER.get(iso(t)),cl=fer!==undefined?'fe':util(t)?'':'fs';
    if(i===0&&Number(dd(t))<26||dd(t)==='01')cab+='<span class="fx-mes" style="left:'+X(t)+'px">'+MES[new Date(t).getUTCMonth()]+'</span>';
    cab+='<i class="'+cl+'" style="left:'+X(t)+'px;width:'+px+'px" title="'+SEM[wd(t)]+', '+br(t)+(fer?': '+esc(fer):'')+'"><b>'+dd(t)+'</b>'+'DSTQQSS'[wd(t)]+'</i>';
    if(cl)fundo+='<u class="'+cl+'" style="left:'+X(t)+'px;width:'+px+'px"></u>';if(wd(t)===1)fundo+='<u class="se" style="left:'+X(t)+'px"></u>'}
  const linha=(rotulo,corpo,cl='')=>'<div class="fx-linha '+cl+'">'+rotulo+'<div class="fx-pista" style="width:'+larg+'px">'+fundo+corpo+'</div></div>';
  h+='<div class="fx-rola" tabindex="0" role="region" aria-label="Mapa do fluxo de preparo"><div class="fx-mapa" style="--rot:'+rot+'px;width:'+(rot+larg)+'px"><div class="fx-linha fx-cab"><div class="fx-rot"></div><div class="fx-pista" style="width:'+larg+'px">'+cab+'</div></div>';
  for(const x of V){const pl=PL.get(x),cor=BLOCOS[x.bloco][1];let c='';
    for(const [k,n] of ETAPAS){if(!pl.et[k])continue;const [s,e]=pl.et[k],co=k==='gr'&&x.segunda,pc=[];for(let t=s;t<=e;t+=DIA)if(conta(k,t)){const u=pc[pc.length-1];u&&u[1]===t-DIA?u[1]=t:pc.push([t,t])}
      const maior=pc.reduce((m,p)=>p[1]-p[0]>m[1]-m[0]?p:m);
      c+=pc.map(p=>{const w=X(p[1])+px-X(p[0])-2,d0=dd(p[0]),d1=dd(p[1]);return '<div class="fx-b fx-'+k+(co?' fx-co':'')+(w<58?' q':'')+'" data-et="'+k+'" title="'+(co?'Coordenação imprime':n)+': '+br(s)+' a '+br(e)+'" style="left:'+X(p[0])+'px;width:'+w+'px"><b>'+(p===maior&&w>=42?CURTO[k][w<84?1:0]:'&nbsp;')+'</b>'+(d0===d1?d0:w<58?d0+'–'+d1:d0+' a '+d1)+'</div>'}).join('')}
    if(pl.vai!==null)c+='<div class="fx-m" data-et="vai" title="Vai para as unidades: '+br(pl.vai)+'" style="left:'+X(pl.vai)+'px;color:'+cor+';border-color:'+cor+'">vai<br>'+dd(pl.vai)+'</div>';
    c+='<div class="fx-m fx-p" data-et="prova" title="Prova: '+br(x.dia)+'" style="left:'+X(x.dia)+'px;background:'+cor+';border-color:'+cor+'">prova<br>'+dd(x.dia)+'</div>';
    h+=linha('<label class="fx-rot" title="'+esc(x.nome)+'" style="border-right-color:'+cor+'"><input type="checkbox" data-prova="'+L.indexOf(x)+'"'+(marcadas.has(x.chave)?' checked':'')+'><span><b>'+esc(x.nome)+'</b><small>'+esc(x.turmas)+(x.series.length>1?'':' · '+x.series[0]+'ª série')+' · '+SEM[wd(x.dia)]+', '+br(x.dia)+'</small></span></label>',c,marcadas.has(x.chave)?'on':'')}
  h+='<div class="fx-linha fx-sec"><div class="fx-tit">Quantas provas ao mesmo tempo, por semana</div></div>';
  for(const [k,n] of ETAPAS){let c='';for(let t=a;t<z;t+=7*DIA){let m=0,u0=0,u1=0;for(let u=t;u<t+(k==='el'?7:5)*DIA;u+=DIA)if(conta(k,u)){u0||=u;u1=u;m=Math.max(m,V.filter(x=>{const e=PL.get(x).et[k];return e&&!(k==='gr'&&x.segunda)&&e[0]<=u&&u<=e[1]}).length)}
      if(m)c+='<div class="fx-c fx-'+k+'" style="left:'+X(u0)+'px;width:'+(X(u1)+px-X(u0)-3)+'px;opacity:'+Math.min(1,.45+m*.18)+'">'+m+'</div>'}
    h+=linha('<div class="fx-rot"><span><b>'+n+'</b></span></div>',c,'fx-carga')}
  h+='</div></div><div class="fx-leg">'+BLOCOS.filter((b,i)=>V.some(x=>x.bloco===i)).map(b=>'<span><i style="background:'+b[1]+'"></i>'+b[0]+'</span>').join('')+(V.some(x=>x.segunda)?'<span><i class="fx-co"></i>Coordenação imprime (2ª chamada)</span>':'')+'</div>';
  raiz.innerHTML=h;raiz.querySelector('.fx-rola').scrollLeft=rola;estado()}
function clique(e){const b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.classList.contains('fx-de-novo')){aviso='Salvando…';erroSalvar=false;estado();salvar();return}
  let volta='';
  if(b.dataset.marca!==undefined){const q=b.dataset.marca;if(q==='3')com2=true;marcadas=new Set(visiveis().filter(x=>q==='todas'||String(x.bloco)===q).map(x=>x.chave));volta='[data-marca="'+q+'"]'}
  else if('desfaz' in b.dataset){const v=new Map(JSON.parse(desfazer.pop()));for(const x of L){const f=v.get(x.chave);if(f&&JSON.stringify(f)!==JSON.stringify(x.f)){x.f=f;mudou(x)}}volta='[data-desfaz]'}
  else if(b.dataset.c){const {c,k}=b.dataset,v=Number(b.dataset.v),antes=foto();let fez=false;for(const x of escolhidas()){if(!tem(x,k))continue;const n=Math.max(c==='d'?1:0,Math.min(20,x.f[c][k]+v));if(n!==x.f[c][k]){x.f[c][k]=n;mudou(x);fez=true}}
    if(fez)desfazer.push(antes);volta='[data-c="'+c+'"][data-k="'+k+'"][data-v="'+v+'"]'}
  else return;
  desenhar();raiz.querySelector(volta)?.focus()}
function troca(e){const t=e.target;if(t.classList.contains('fx-2')){com2=t.checked;desenhar();raiz.querySelector('.fx-2')?.focus();return}
  if(t.dataset.prova===undefined)return;const x=L[+t.dataset.prova];t.checked?marcadas.add(x.chave):marcadas.delete(x.chave);desenhar();raiz.querySelector('[data-prova="'+t.dataset.prova+'"]')?.focus()}
let largura=0;
return{
  async abrir(el,chamar,ano,provas){const eu=++vez;await salvar();if(eu!==vez)return;api=chamar;sujas=new Set();
    if(raiz!==el){raiz=el;el.addEventListener('click',clique);el.addEventListener('change',troca);addEventListener('resize',()=>{if(!raiz.hidden&&raiz.clientWidth!==largura){largura=raiz.clientWidth;desenhar()}});
      addEventListener('beforeunload',e=>{if(sujas.size||salvando){salvar();e.preventDefault()}})}
    if(!L.length)raiz.innerHTML='<div class="empty">Carregando…</div>';
    const cal=await Promise.all([ano-1,ano].map(a=>api('/api/adm/calendario?ano='+a).then(d=>d.dias,()=>[])));if(eu!==vez)return;
    FER=new Map(cal.flat().filter(d=>d.ativo).map(d=>[d.data,d.motivo]));semCalendario=!cal[1].length;
    const antes=L.map(x=>x.chave).join();L=agrupar(provas);if(antes!==L.map(x=>x.chave).join()){desfazer=[];marcadas=new Set(L.length?[L[0].chave]:[]);aviso=''}
    largura=raiz.clientWidth;desenhar()},
  salvar,plano:()=>L.map(x=>{const p=plano(x);return{ids:x.ids,vai:p.vai===null?null:iso(p.vai),etapas:Object.fromEntries(Object.entries(p.et).map(([k,[i,f]])=>[k,[iso(i),iso(f)]]))}})}
})();
