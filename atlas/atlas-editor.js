/* Editor local da prévia ATLAS: texto, imagens, tabelas e equações preservadas como texto LaTeX. */
(() => {
  const ids=['texto-base','comando','alt-a','alt-b','alt-c','alt-d','alt-e','resolucao'];
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const options={throwOnError:true,trust:false,strict:'ignore',output:'htmlAndMathml',macros:{'\\sen':'\\operatorname{sen}','\\tg':'\\operatorname{tg}'}};
  /* Matriz/array/cases com fração: sem folga entre as linhas, o traço de uma fração encosta no numerador da seguinte (04/12/2026). */
  const temTabelaComFracao=s=>/\\begin\{(?:[pbvBV]?matrix|array|cases|aligned?)\}/.test(s)&&/\\d?frac\b/.test(s);
  function mathMarkup(latex,displayMode=false){try{const source=displayMode?String(latex):String(latex).replace(/\\frac\b/g,'\\dfrac');const comFolga=temTabelaComFracao(source)?'\\def\\arraystretch{2.1}'+source:source;return katex.renderToString(comFolga,{...options,displayMode})}catch{return '<span class="math-error">'+escape(latex)+'</span>'}}
  function mathValid(latex,displayMode=false){try{katex.renderToString(String(latex),{...options,displayMode});return true}catch{return false}}
  function equation(latex,displayMode=false){const span=document.createElement('span');span.className='atlas-equation';span.contentEditable='false';span.dataset.latex=latex;if(displayMode)span.dataset.display='block';span.title='Clique duas vezes para editar a equação';span.innerHTML=mathMarkup(latex,displayMode);return span}
  // Converte somente os comandos textuais anunciados na interface. Fórmulas continuam sob o KaTeX.
  /* LaTeX colado sem delimitadores (24/11/2026): uma linha que é só fórmula (\frac, ^{…}, \cdot…) e que o KaTeX aceita
     ganha $…$ sozinha, para o editor reconhecer os dois formatos: com e sem os delimitadores. */
  const CMD_TEXTO=/\\(?:textbf|textit|emph|medskip|smallskip|bigskip|par|newline)\b/;
  function pareceFormula(linha){const t=linha.trim();if(!t||t.length>400||/\$|\\\(|\\\[/.test(t)||CMD_TEXTO.test(t))return false;
    if(!/\\[A-Za-z]+|[\^_]\{|[\^_][A-Za-z0-9]/.test(t))return false;
    if((t.match(/[A-Za-zÀ-ÿ]{4,}/g)||[]).filter(w=>!t.includes('\\'+w)).length>2)return false;
    return mathValid(t)}
  function delimitarMatematica(text){const t=String(text??'').replace(/\r\n?/g,'\n');if(/\$|\\\(|\\\[/.test(t))return t;return t.split('\n').map(l=>pareceFormula(l)?'$'+l.trim()+'$':l).join('\n')}
  function limparDelimitadores(latex){let t=String(latex??'').trim();for(const [a,b] of [['$$','$$'],['\\[','\\]'],['\\(','\\)'],['$','$']]){if(t.startsWith(a)&&t.endsWith(b)&&t.length>a.length+b.length){t=t.slice(a.length,-b.length).trim();break}}return t}
  function latexDocument(source){const input=delimitarMatematica(source);let pos=0;
    function parse(group=false){const out=document.createDocumentFragment();let plain='';const flush=()=>{if(plain){out.append(document.createTextNode(plain));plain=''}};
      function addMath(open,close,display){pos+=open.length;let end=pos;while(end<input.length){if(input.startsWith(close,end))break;if(input[end]==='\\'){end+=2;continue}end++}if(end>=input.length)throw Error('Falta fechar a fórmula '+open+'.');const value=input.slice(pos,end).trim();if(!value||!mathValid(value,display))throw Error('Revise a fórmula entre '+open+' e '+close+'.');flush();out.append(equation(value,display));pos=end+close.length}
      while(pos<input.length){const ch=input[pos];if(ch==='}'){if(!group)throw Error('Há uma chave } sem abertura.');flush();pos++;return out}
        if(ch==='$'){const display=input.startsWith('$$',pos);addMath(display?'$$':'$',display?'$$':'$',display);continue}
        if(input.startsWith('\\(',pos)){addMath('\\(','\\)',false);continue}
        if(input.startsWith('\\[',pos)){addMath('\\[','\\]',true);continue}
        if(ch==='\\'){const rest=input.slice(pos),command=/^\\([A-Za-z]+)/.exec(rest);
          if(command){const name=command[1];pos+=command[0].length;
            if(name==='textbf'||name==='textit'||name==='emph'){while(input[pos]===' '||input[pos]==='\n')pos++;if(input[pos]!=='{')throw Error('Use chaves após \\'+name+'.');pos++;flush();const el=document.createElement(name==='textbf'?'strong':'em');el.append(parse(true));out.append(el);continue}
            if(name==='medskip'||name==='smallskip'||name==='bigskip'||name==='par'){plain=plain.replace(/\n+$/,'')+'\n\n';if(input[pos]==='\n')pos++;continue}
            if(name==='newline'){plain+='\n';continue}
            throw Error('Comando de texto não reconhecido: \\'+name+'. Coloque fórmulas entre $...$.')}
          const escaped=input[pos+1];if('\\$%&_#{}'.includes(escaped)){plain+=escaped;pos+=2;continue}
          if(escaped==='\\'){plain+='\n';pos+=2;continue}
          throw Error('Comando incompleto após a barra invertida.')}
        plain+=ch;pos++}
      if(group)throw Error('Falta fechar uma chave }.');flush();return out}
    const wrapper=document.createElement('span');wrapper.className='atlas-latex-document';wrapper.append(parse());return wrapper}
  function looksLikeLatex(text){return CMD_TEXTO.test(text)||text.includes('\\(')||text.includes('\\[')||/\$\$[\s\S]+?\$\$|\$[^$\n]+\$/.test(text)||delimitarMatematica(text)!==String(text??'').replace(/\r\n?/g,'\n')}
  function widthPct(value){const m=String(value||'').match(/^(\d{1,3}(?:\.\d+)?)%$/);if(!m)return 0;return Math.max(10,Math.min(100,Math.round(Number(m[1]))))}
  function clean(html){const template=document.createElement('template');template.innerHTML=String(html||'');const allowed=new Set(['P','DIV','BR','B','STRONG','I','EM','U','SUP','SUB','UL','OL','LI','TABLE','TBODY','THEAD','TR','TD','TH']);
    function scrub(node){if(node.nodeType===Node.TEXT_NODE)return document.createTextNode(node.textContent);if(node.nodeType!==Node.ELEMENT_NODE)return null;
      if(node.matches('script,style,iframe,svg,object,form'))return null;
      if(node.tagName==='IMG'){if(!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(node.getAttribute('src')||'')&&!/^https:\/\/atlas-api\.marinhomalcher\.workers\.dev\/img\/[0-9a-f]{32}\?e=\d{1,12}&s=[0-9a-f]{64}$/.test(node.getAttribute('src')||''))return null;const img=document.createElement('img');img.src=node.getAttribute('src');img.alt=node.getAttribute('alt')||'Imagem da questão';const w=widthPct(node.style.width);if(w)img.style.width=w+'%';return img}
      if(node.classList.contains('atlas-equation'))return equation(node.dataset.latex||'',node.dataset.display==='block');
      if(node.tagName==='DIV'&&node.classList.contains('versos')){const d=document.createElement('div');d.className='versos'+(node.classList.contains('centro')?' centro':'');for(const child of node.childNodes){const safe=scrub(child);if(safe)d.append(safe)}return d}
      if(node.classList.contains('atlas-latex-document')){const span=document.createElement('span');span.className='atlas-latex-document';for(const child of node.childNodes){const safe=scrub(child);if(safe)span.append(safe)}return span}
      const el=document.createElement(allowed.has(node.tagName)?node.tagName.toLowerCase():'span');if(node.tagName==='OL'&&node.classList.contains('atlas-linhas')){el.className='atlas-linhas';const ini=node.getAttribute('start');if(/^[1-9]\d{0,3}$/.test(ini||''))el.setAttribute('start',ini)}if(node.tagName==='LI'&&node.classList.contains('recuo')&&node.parentElement?.matches('ol.atlas-linhas'))el.className='recuo';if(node.tagName==='P'||node.tagName==='DIV'){if(node.classList.contains('al-centro'))el.className='al-centro';else if(node.classList.contains('al-just'))el.className='al-just'}for(const child of node.childNodes){const safe=scrub(child);if(safe)el.append(safe)}return el}
    const out=document.createElement('div');for(const child of template.content.childNodes){const safe=scrub(child);if(safe)out.append(safe)}aparar(out);return out.innerHTML}
  // Tira linhas em branco do começo e do fim (colagens costumam trazer quebras sobrando).
  function aparar(el){const vazio=n=>(n.nodeType===3&&!n.textContent.replace(/\u00a0/g,' ').trim())||(n.nodeType===1&&n.tagName==='BR')||(n.nodeType===1&&['DIV','P','SPAN'].includes(n.tagName)&&!n.classList.contains('atlas-equation')&&!n.textContent.replace(/\u00a0/g,' ').trim()&&!n.querySelector('img,.atlas-equation,table'));while(el.firstChild&&vazio(el.firstChild))el.firstChild.remove();while(el.lastChild&&vazio(el.lastChild))el.lastChild.remove();let n=el.lastChild;while(n&&n.nodeType===1&&!n.classList.contains('atlas-equation')&&n.lastChild){while(n.lastChild&&vazio(n.lastChild))n.lastChild.remove();n=n.lastChild}if(n&&n.nodeType===3)n.textContent=n.textContent.replace(/[\s\u00a0]+$/,'');let m=el.firstChild;while(m&&m.nodeType===1&&!m.classList.contains('atlas-equation')&&m.firstChild){while(m.firstChild&&vazio(m.firstChild))m.firstChild.remove();m=m.firstChild}if(m&&m.nodeType===3)m.textContent=m.textContent.replace(/^[\n\r]+/,'')}
  function oldText(value){return escape(value||'').replace(/\n/g,'<br>')}
// Limpeza do texto colado (19/11/2026): recuo por tab, por espaços ou por espaço duro sai; espaços repetidos viram um; sobras no fim da linha saem.
function limparColado(t){return String(t||'').replace(/\r\n?/g,'\n').split('\n').map(l=>l.replace(/[ \t\u00a0]+/g,' ').trim()).join('\n')}
  // Alternativas coladas juntas. 1ª tentativa: A) / A. / A: / A- / A[tab] / letra sozinha na linha.
  // 2ª tentativa: "A texto" (letra MAIÚSCULA + espaço). Como "A" e "E" também são palavras, só vale com a
  // sequência A..E completa; havendo mais de uma, fica a que começa no último "A " (as alternativas vêm no fim).
  function separarAlternativas(texto){const linhas=String(texto).replace(/\r\n?/g,'\n').split('\n');const letras='ABCDE';
    const tentar=(re,inicio)=>{const antes=linhas.slice(0,inicio),alts=[];let k=-1;
      for(const linha of linhas.slice(inicio)){const m=linha.match(re);if(m&&k<4&&m[1].toUpperCase()===letras[k+1]){k++;alts[k]=[m[2]];continue}if(k<0)antes.push(linha);else alts[k].push(linha)}
      if(k!==4)return null;const limpa=v=>v.join('\n').replace(/[ \t\u00a0]+$/gm,'').replace(/^\n+|\n+$/g,'').trim();const r={antes:limpa(antes),alts:alts.map(limpa)};return r.alts.every(Boolean)?r:null};
    const r=tentar(/^\s*\(?\s*([A-Ea-e])(?:\s*[\).:\-–—]\s*|\t+\s*|\s*$)(.*)$/,0);if(r)return r;
    const solta=/^\s*([A-E])[ \u00a0]+(\S.*)$/;
    for(let i=linhas.length-1;i>=0;i--){const m=linhas[i].match(solta);if(m&&m[1]==='A'){const s=tentar(solta,i);if(s)return s}}
    return null}
  function tirarLetra(texto){const t=String(texto);return /\n/.test(t.trim())?t:t.replace(/^\s*\(?\s*[A-Ea-e](?:\s*[\).:\-–—]\s+|\t+\s*)/,'')}
  // Referência: "Acesso em: ..." fica na mesma linha (decisão de 04/12/2026).
  function formatarReferencia(v){return String(v||'').replace(/\r\n?/g,'\n').replace(/[ \t\u00a0]*\n?[ \t\u00a0]*(Acesso em\s*:)/gi,' $1').replace(/[ \t\u00a0]+$/gm,'').replace(/^\n+/,'').trim()}
  function ligarRef(c){if(!c||c.dataset.refFmt)return;c.dataset.refFmt='1';const fmt=()=>{const n=formatarReferencia(c.value);if(n!==c.value){c.value=n;c.dispatchEvent(new Event('input',{bubbles:true}))}};c.addEventListener('blur',fmt);c.addEventListener('paste',()=>setTimeout(fmt,0))}
  function ligarReferencias(){for(const id of ['referencia','es-referencia'])ligarRef(document.getElementById(id))}
  let copiarImagem=null;
  function setup(){ligarReferencias();const editors=new Map();let active=null,savedRange=null;
    function registrar(id){const textarea=document.getElementById(id);if(!textarea||editors.has(id))return;const editor=document.createElement('div');editor.id=id;editor.className='rich-editor'+(textarea.classList.contains('long')?' long':'');editor.contentEditable='true';editor.setAttribute('role','textbox');editor.setAttribute('aria-multiline','true');editor.setAttribute('aria-label',textarea.getAttribute('aria-label')||document.querySelector(`label[for="${id}"]`)?.textContent||id);editor.dataset.placeholder=textarea.placeholder||'Digite ou cole o conteúdo';textarea.replaceWith(editor);editors.set(id,editor);editor.addEventListener('focus',()=>active=editor);editor.addEventListener('click',()=>active=editor);
      editor.addEventListener('paste',e=>{const clipboard=e.clipboardData;if(!clipboard)return;const selection=getSelection(),range=selection?.rangeCount&&editor.contains(selection.anchorNode)?selection.getRangeAt(0).cloneRange():savedRange?.cloneRange();const plain=clipboard.getData('text/plain')||'',html=clipboard.getData('text/html')||'';const items=Array.from(clipboard.items||[]),aceitas=['image/png','image/jpeg','image/webp'];const imageItem=items.find(item=>item.kind==='file'&&aceitas.includes(item.type))||items.find(item=>item.kind==='file'&&item.type.startsWith('image/'));const picture=imageItem?.getAsFile()||Array.from(clipboard.files||[]).find(file=>file.type.startsWith('image/'));let htmlImg=null,htmlTemImg=false;if(html){const doc=new DOMParser().parseFromString(html,'text/html');htmlImg=doc.querySelector('img[src^="data:image/"]')?.src||null;htmlTemImg=!!doc.querySelector('img')}if(!plain.trim()){if(picture){e.preventDefault();active=editor;addImage(picture,editor,range);return}if(htmlImg){e.preventDefault();active=editor;fetch(htmlImg).then(response=>response.blob()).then(blob=>addImage(blob,editor,range)).catch(()=>showPasteError(editor));return}}
        e.preventDefault();let text=clipboard.getData('text/plain');if(!text&&!html){showPasteError(editor);return}
        // A colagem HTML com subscrito/sobrescrito passa pela mesma lista restrita de clean().
        // Sem essas marcas, mantém o tratamento antigo de texto simples e LaTeX.
        if(html&&/<\/?(?:sub|sup)\b/i.test(html)){
          const safe=clean(html),box=document.createElement('div');box.innerHTML=safe;
          const frag=document.createDocumentFragment();while(box.firstChild)frag.append(box.firstChild);
          const sel=getSelection(),at=range&&editor.contains(range.commonAncestorContainer)?range:document.createRange();
          if(!range||!editor.contains(at.commonAncestorContainer)){at.selectNodeContents(editor);at.collapse(false)}
          at.deleteContents();const last=frag.lastChild;at.insertNode(frag);
          if(last){at.setStartAfter(last);at.collapse(true);sel.removeAllRanges();sel.addRange(at)}
          editor.dispatchEvent(new Event('input',{bubbles:true}));return;
        }
        if(['texto-base','comando','alt-a','alt-b','alt-c','alt-d','alt-e'].includes(editor.id)){const p=separarAlternativas(text);if(p){const preencher=(ed,t)=>{ed.replaceChildren();if(looksLikeLatex(t)){try{ed.append(latexDocument(t));return}catch{}}ed.innerHTML=oldText(limparColado(t))};'abcde'.split('').forEach((l,i)=>{const ed=editors.get('alt-'+l);if(ed){preencher(ed,p.alts[i]);if(ed.nextElementSibling?.classList.contains('paste-feedback'))ed.nextElementSibling.remove()}});if(p.antes){if(editor.id.startsWith('alt-')){const cmd=editors.get('comando');if(cmd&&!cmd.textContent.trim())preencher(cmd,p.antes)}else text=p.antes}const st=document.getElementById('status');if(st)st.textContent='Alternativas A a E preenchidas a partir do texto colado (as letras foram retiradas).';editors.get('alt-e')?.dispatchEvent(new Event('input',{bubbles:true}));if(!p.antes||editor.id.startsWith('alt-'))return}if(editor.id.startsWith('alt-'))text=tirarLetra(text)}text=limparColado(text);if(looksLikeLatex(text)){try{insert(latexDocument(text),editor,range);if(editor.nextElementSibling?.classList.contains('paste-feedback'))editor.nextElementSibling.remove();return}catch(error){document.execCommand('insertText',false,text);showLatexPasteError(editor,error.message);return}}document.execCommand('insertText',false,text);if(editor.nextElementSibling?.classList.contains('paste-feedback'))editor.nextElementSibling.remove();if(htmlTemImg)avisar(editor,'O texto foi colado. A imagem que estava junto não entra pelo mesmo Ctrl+V: copie e cole a imagem separadamente.')});
      editor.addEventListener('drop',e=>e.preventDefault());editor.addEventListener('dblclick',e=>{const node=e.target.closest('.atlas-equation');if(node){active=editor;openEquation(node)}});
      // Sobrescrito e subscrito (cm², H₂O). Ctrl+. e Ctrl+, são os do Google Docs e sempre funcionam;
      // os do Word (Ctrl+Shift++ e Ctrl+=) também valem onde o navegador não os usa para o zoom.
      editor.addEventListener('keydown',e=>{
        if(!(e.ctrlKey||e.metaKey)||e.altKey)return;
        const alto=e.key==='.'||(e.shiftKey&&(e.key==='+'||e.key==='='));
        const baixo=e.key===','||(!e.shiftKey&&e.key==='=');
        if(!alto&&!baixo)return;
        e.preventDefault();active=editor;
        document.execCommand(alto?'superscript':'subscript');
        editor.dispatchEvent(new Event('input',{bubbles:true}));
      });
      }
    for(const id of ids)registrar(id);
    document.addEventListener('selectionchange',()=>{const sel=getSelection();if(!sel.rangeCount)return;for(const ed of editors.values())if(ed.contains(sel.anchorNode)){active=ed;savedRange=sel.getRangeAt(0).cloneRange();break}});
    function insert(node,target=active,rangeHint=savedRange){if(!target)target=editors.get('texto-base');target.focus();const sel=getSelection(),range=rangeHint&&target.contains(rangeHint.commonAncestorContainer)?rangeHint.cloneRange():document.createRange();if(!rangeHint||!target.contains(range.commonAncestorContainer)){range.selectNodeContents(target);range.collapse(false)}range.deleteContents();range.insertNode(node);const after=document.createTextNode('\u00a0');node.after(after);range.setStartAfter(after);range.collapse(true);sel.removeAllRanges();sel.addRange(range);active=target;savedRange=range.cloneRange();target.dispatchEvent(new Event('input',{bubbles:true}))}
    function showPasteError(target=active){const status=document.getElementById('status');if(status)status.textContent='Não encontrei conteúdo na área de transferência. Copie novamente e tente Ctrl+V.';if(target){let feedback=target.nextElementSibling;if(!feedback?.classList.contains('paste-feedback')){feedback=document.createElement('p');feedback.className='paste-feedback';target.insertAdjacentElement('afterend',feedback)}feedback.textContent='Nenhum texto ou imagem encontrado. Copie novamente e tente Ctrl+V.'}}
    function showLatexPasteError(target,message){let feedback=target.nextElementSibling;if(!feedback?.classList.contains('paste-feedback')){feedback=document.createElement('p');feedback.className='paste-feedback';feedback.setAttribute('role','alert');target.insertAdjacentElement('afterend',feedback)}feedback.textContent='O texto foi colado sem formatação. '+message+' Corrija a expressão e cole novamente.'}
    function avisar(target,message){const status=document.getElementById('status');if(status)status.textContent=message;if(target){let feedback=target.nextElementSibling;if(!feedback?.classList.contains('paste-feedback')){feedback=document.createElement('p');feedback.className='paste-feedback';feedback.setAttribute('role','alert');target.insertAdjacentElement('afterend',feedback)}feedback.textContent=message}}
    /* Alta definição (16/12/2026): a imagem vai para o servidor com até 2400 px no lado maior e pouca compressão; antes eram 1200 px.
       Se passar do que o servidor aceita (3 MB), desce um degrau. Sem servidor de imagens, ela fica dentro do texto e continua pequena. */
    const DEGRAUS_IMAGEM=[[2400,.92],[2400,.85],[1800,.85],[1200,.78]],MAX_ENVIO_IMAGEM=2.8*1024*1024;
    function reduzirImagem(source,lado,qualidade){const scale=Math.min(1,lado/Math.max(source.naturalWidth,source.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.naturalWidth*scale));canvas.height=Math.max(1,Math.round(source.naturalHeight*scale));const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);return new Promise((ok,falha)=>canvas.toBlob(b=>b?ok(b):falha(new Error('imagem')),'image/jpeg',qualidade))}
    const lerDataURL=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob)});
    async function addImage(picked,target=active,rangeHint=savedRange){if(!['image/png','image/jpeg','image/webp'].includes(picked.type)||picked.size>20*1024*1024){avisar(target,'Use PNG, JPG ou WebP com até 20 MB.');return}
      try{const source=new Image();source.src=await lerDataURL(picked);await source.decode();const servidor=typeof window.ATLAS_ENVIAR_IMAGEM==='function';let blob;for(const [lado,q] of servidor?DEGRAUS_IMAGEM:DEGRAUS_IMAGEM.slice(-1)){blob=await reduzirImagem(source,lado,q);if(blob.size<=(servidor?MAX_ENVIO_IMAGEM:1200000))break;blob=null}if(!blob){avisar(target,'A imagem ficou grande demais. Use um recorte menor.');return}let src;if(!servidor)src=await lerDataURL(blob);else{try{src=await window.ATLAS_ENVIAR_IMAGEM(blob)}catch(error){avisar(target,'Não foi possível enviar a imagem ao servidor: '+(error&&error.message||'tente de novo')+'.');return}}const img=document.createElement('img');img.src=src;img.alt='Imagem da questão';{const area=(target||active)?.clientWidth||700,dpr=Math.max(1,window.devicePixelRatio||1),px=source.naturalWidth/dpr;img.style.width=Math.max(10,Math.min(100,Math.round(px/Math.max(area-24,200)*100)))+'%'}target?.nextElementSibling?.classList.contains('paste-feedback')&&target.nextElementSibling.remove();insert(img,target,rangeHint)}catch(error){console.error('Falha ao inserir imagem',picked.name,picked.size,picked.type,error);avisar(target,'Não foi possível ler essa imagem.')}}
    // Redimensionar imagem pelo canto, sem distorcer (largura em % do campo; altura automática).
    const handle=document.createElement('div');handle.className='atlas-img-handle';handle.title='Arraste para reduzir ou ampliar a imagem';handle.hidden=true;
    const badge=document.createElement('div');badge.className='atlas-img-badge';badge.hidden=true;document.body.append(handle,badge);
    let selImg=null,drag=null;
    function place(){if(!selImg||!document.body.contains(selImg)){hideHandle();return}const r=selImg.getBoundingClientRect();handle.style.left=(r.right+scrollX-9)+'px';handle.style.top=(r.bottom+scrollY-9)+'px';badge.style.left=(r.left+scrollX+6)+'px';badge.style.top=(r.top+scrollY+6)+'px';badge.textContent=(widthPct(selImg.style.width)||Math.round(selImg.getBoundingClientRect().width/Math.max(selImg.closest('.rich-editor').clientWidth-24,1)*100))+'%'}
    function showHandle(img){if(selImg&&selImg!==img)selImg.classList.remove('atlas-img-selected');selImg=img;img.classList.add('atlas-img-selected');handle.hidden=false;badge.hidden=false;place()}
    function hideHandle(){if(selImg)selImg.classList.remove('atlas-img-selected');selImg=null;handle.hidden=true;badge.hidden=true}
    document.addEventListener('click',e=>{const img=e.target.closest?.('.rich-editor img');if(img)showHandle(img);else if(e.target!==handle)hideHandle()});
    addEventListener('scroll',place,true);addEventListener('resize',place);document.addEventListener('input',()=>{if(selImg)place()});
    handle.addEventListener('pointerdown',e=>{if(!selImg)return;e.preventDefault();handle.setPointerCapture(e.pointerId);const ed=selImg.closest('.rich-editor');drag={x:e.clientX,w:selImg.getBoundingClientRect().width,area:Math.max(ed.clientWidth-24,1),ed}});
    handle.addEventListener('pointermove',e=>{if(!drag)return;const pct=Math.max(10,Math.min(100,Math.round((drag.w+e.clientX-drag.x)/drag.area*100)));selImg.style.width=pct+'%';place()});
    const endDrag=()=>{if(!drag)return;const ed=drag.ed;drag=null;ed.dispatchEvent(new Event('input',{bubbles:true}))};handle.addEventListener('pointerup',endDrag);handle.addEventListener('pointercancel',endDrag);
    document.addEventListener('keydown',e=>{if(!selImg)return;
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='c'){
        if(e.target!==document.body&&!e.target.closest?.('.rich-editor'))return;
        const sel=getSelection();if(sel&&!sel.isCollapsed)return;
        e.preventDefault();const ed=selImg.closest('.rich-editor');copiarImagem(selImg).then(()=>avisar(ed,'Imagem copiada. Cole com Ctrl+V.')).catch(err=>{console.error('Copiar imagem',err);avisar(ed,'Não foi possível copiar a imagem.')});return}
      // Delete ou Backspace apaga a imagem escolhida. O clique na imagem não deixa cursor nenhum
      // no texto, então sem isto a tecla não tinha o que apagar.
      if(e.key==='Delete'||e.key==='Backspace'){
        if(e.target!==document.body&&!e.target.closest?.('.rich-editor'))return;
        const alvo=selImg,ed=alvo.closest('.rich-editor');
        e.preventDefault();hideHandle();alvo.remove();
        if(ed){ed.focus();ed.dispatchEvent(new Event('input',{bubbles:true}))}
        return}
      if(!e.target.closest?.('.rich-editor'))return;
      if(e.altKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();const cur=widthPct(selImg.style.width)||100;selImg.style.width=Math.max(10,Math.min(100,cur+(e.key==='ArrowRight'?5:-5)))+'%';place();selImg.closest('.rich-editor').dispatchEvent(new Event('input',{bubbles:true}))}});
    if(!document.getElementById('atlas-img-style')){const st=document.createElement('style');st.id='atlas-img-style';st.textContent='.atlas-img-handle{position:absolute;width:18px;height:18px;background:#98151d;border:2px solid #fff;border-radius:4px;box-shadow:0 1px 4px #0006;cursor:nwse-resize;z-index:50;touch-action:none}.atlas-img-badge{position:absolute;background:#98151dd9;color:#fff;font:bold 11px Arial,sans-serif;padding:2px 6px;border-radius:4px;z-index:50;pointer-events:none}.rich-editor img.atlas-img-selected{outline:2px solid #98151d;outline-offset:2px}.rich-editor img{cursor:pointer}';document.head.append(st)}
    const eqDialog=document.getElementById('equation-dialog'),eqInput=document.getElementById('equation-input'),eqPreview=document.getElementById('equation-preview');let editedEquation=null;
    function openEquation(node){editedEquation=node;document.getElementById('eq-title').textContent='Editar equação';document.getElementById('equation-insert').textContent='Salvar';eqInput.value=node.dataset.latex||'';updateEquationPreview();eqDialog.showModal();eqInput.focus()}
    function updateEquationPreview(){const latex=limparDelimitadores(eqInput.value),valid=!!latex&&mathValid(latex);eqPreview.innerHTML=latex?mathMarkup(latex):'';document.getElementById('equation-error').hidden=!latex||valid;document.getElementById('equation-insert').disabled=!valid}eqInput.addEventListener('input',updateEquationPreview);document.getElementById('equation-insert').addEventListener('click',()=>{const latex=limparDelimitadores(eqInput.value);if(!latex||!mathValid(latex)){eqInput.focus();return}if(editedEquation){editedEquation.replaceWith(equation(latex));active.dispatchEvent(new Event('input',{bubbles:true}))}else insert(equation(latex));eqDialog.close()});
    /* Barra de formatação (04/12/2026): só negrito, itálico, sublinhado, centralizado e justificado, como no Word.
       Age sobre o campo onde o cursor está. O alinhamento vira classe (al-centro / al-just), porque clean() não guarda style. */
    function normalizarAlinhamento(ed){for(const el of ed.querySelectorAll('[style]')){if(el.tagName==='IMG')continue;const ta=el.style.textAlign;if(!ta)continue;
      el.style.removeProperty('text-align');el.classList.remove('al-centro','al-just');if(ta==='center')el.classList.add('al-centro');else if(ta==='justify')el.classList.add('al-just');
      if(!el.getAttribute('style'))el.removeAttribute('style');if(!el.getAttribute('class'))el.removeAttribute('class')}}
    (()=>{
      if(document.querySelector('.atlas-barra'))return;
      const primeiro=[...editors.values()].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1)[0];if(!primeiro)return;
      const lab=document.querySelector('label[for="'+primeiro.id+'"]');
      const defs=[['bold','<b>N</b>','Negrito (Ctrl+B)','Negrito'],['italic','<i>I</i>','Itálico (Ctrl+I)','Itálico'],['underline','<u>S</u>','Sublinhado (Ctrl+U)','Sublinhado'],
        ['justifyCenter','<svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h24 M4 18h24"/><path stroke="var(--icone-acento, #a07736)" d="M9 12h14 M9 24h14"/></g></svg>','Centralizar','Centralizado'],['justifyFull','<svg viewBox="0 0 32 32" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h24 M4 18h24"/><path stroke="var(--icone-acento, #a07736)" d="M4 12h24 M4 24h24"/></g></svg>','Justificar','Justificado']];
      const bar=document.createElement('div');bar.className='atlas-barra';bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Formatação do texto');
      for(const [cmd,rotulo,dica,nome] of defs){const b=document.createElement('button');b.type='button';b.dataset.cmd=cmd;b.title=dica;b.setAttribute('aria-label',nome);b.setAttribute('aria-pressed','false');b.innerHTML=rotulo;
        b.addEventListener('mousedown',e=>e.preventDefault());
        b.addEventListener('click',()=>{const ed=active,sel=getSelection();if(!ed||!document.body.contains(ed)||!sel?.rangeCount||!ed.contains(sel.anchorNode))return;
          ed.focus();const c=(cmd==='justifyCenter'||cmd==='justifyFull')&&document.queryCommandState(cmd)?'justifyLeft':cmd;
          document.execCommand(c);normalizarAlinhamento(ed);ed.dispatchEvent(new Event('input',{bubbles:true}));marcar()});
        bar.append(b)}
      /* Numerar as linhas (12/12/2026): texto da prova com as linhas numeradas (o ENEM cita "l. 44"). Cada linha do trecho
         escolhido (parágrafo ou quebra de linha) vira um item de ol.atlas-linhas; a 1ª linha de cada parágrafo fica recuada.
         Clicar de novo dentro do bloco volta ao texto corrido. */
      const naNumerada=n=>{const e=n&&(n.nodeType===1?n:n.parentElement);return e?.closest?.('ol.atlas-linhas')||null};
      const bLin=document.createElement('button');bLin.type='button';bLin.dataset.cmd='linhas';bLin.title='Numerar as linhas (como no caderno do ENEM)';bLin.setAttribute('aria-label','Numerar as linhas');bLin.setAttribute('aria-pressed','false');
      bLin.innerHTML='<span style="font-size:12px;font-weight:700;letter-spacing:-.02em">1 2 3</span>';
      bLin.addEventListener('mousedown',e=>e.preventDefault());
      bLin.addEventListener('click',()=>{const ed=active,sel=getSelection();if(!ed||!document.body.contains(ed)||!sel?.rangeCount||!ed.contains(sel.anchorNode))return;
        const r=sel.getRangeAt(0),topo=n=>{while(n&&n.parentNode!==ed)n=n.parentNode;return n};
        const ja=naNumerada(r.startContainer);
        if(ja&&ed.contains(ja)){const frag=document.createDocumentFragment();let p=null;
          for(const li of [...ja.children]){if(!p||li.classList.contains('recuo')){p=document.createElement('p');frag.append(p)}else p.append(document.createElement('br'));p.append(...li.childNodes)}
          ja.replaceWith(frag)}
        else{let a=topo(r.startContainer),b=topo(r.endContainer);if(!a||!b)return;
          if(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_PRECEDING)[a,b]=[b,a];
          const blocos=[];for(let n=a;n;n=n.nextSibling){blocos.push(n);if(n===b)break}
          const ol=document.createElement('ol');ol.className='atlas-linhas';const lugar=document.createComment('');a.before(lugar);
          for(const bl of blocos){
            if(bl.nodeType===1&&bl.matches('ol.atlas-linhas')){if(!ol.children.length&&bl.hasAttribute('start'))ol.setAttribute('start',bl.getAttribute('start'));ol.append(...bl.children);continue}
            const filhos=bl.nodeType===1&&['P','DIV'].includes(bl.tagName)?[...bl.childNodes]:[bl];
            let li=document.createElement('li');li.className='recuo';
            const fecha=()=>{if(li.textContent.trim()||li.querySelector('img,.atlas-equation'))ol.append(li)};
            for(const c of filhos){if(c.nodeName==='BR'){fecha();li=document.createElement('li');continue}li.append(c)}
            fecha()}
          if(!ol.children.length){lugar.remove();return}
          lugar.replaceWith(ol);for(const x of blocos)if(x.parentNode)x.remove()}
        ed.dispatchEvent(new Event('input',{bubbles:true}));marcar()});
      bar.append(bLin);
      function marcar(){const sel=getSelection(),dentro=active&&sel?.rangeCount&&active.contains(sel.anchorNode);for(const b of bar.children){let on=false;if(dentro){if(b.dataset.cmd==='linhas')on=!!naNumerada(sel.anchorNode);else try{on=document.queryCommandState(b.dataset.cmd)}catch{}}b.setAttribute('aria-pressed',on?'true':'false')}}
      document.addEventListener('selectionchange',marcar);
      if(!document.getElementById('atlas-barra-style')){const st=document.createElement('style');st.id='atlas-barra-style';st.textContent=
        '.atlas-barra{display:flex;gap:6px;align-items:center;flex-wrap:wrap;grid-column:1/-1;position:sticky;top:0;z-index:4;background:#fff;border:1px solid #d8cdd0;border-radius:10px;padding:5px 8px;margin:6px 0 10px}'+
        '.atlas-barra button{display:inline-flex;align-items:center;justify-content:center;min-width:34px;height:32px;border:1px solid transparent;background:#fff;color:#3a2f32;border-radius:8px;font:inherit;font-size:15px;cursor:pointer;padding:0 8px}'+
        '.atlas-barra button:hover{background:#f6ecee}.atlas-barra button[aria-pressed="true"]{background:#f3dde0;border-color:#cbaeb2;color:#98151d}';document.head.append(st)}
      (lab&&lab.closest('.wide')||lab||primeiro).before(bar)})();
    return {adicionar:id=>registrar(id),remover:id=>{if(active===editors.get(id))active=null;editors.delete(id)},subscript:()=>{const ed=active,sel=getSelection();if(!ed||!sel?.rangeCount||sel.isCollapsed||!ed.contains(sel.anchorNode)||!ed.contains(sel.focusNode))return false;ed.focus();document.execCommand('subscript');ed.dispatchEvent(new Event('input',{bubbles:true}));return true},read:id=>clean(editors.get(id).innerHTML),write:(id,html)=>{editors.get(id).innerHTML=clean(html)},valid:id=>{const e=editors.get(id);return !!(e.textContent.trim()||e.querySelector('img,table,.atlas-equation'))},clear:()=>{for(const e of editors.values())e.replaceChildren();active=null;savedRange=null}};
  }

  // ---------- vários textos-base, fonte nas alternativas e formato (1 ou 2 colunas) ----------
  const ROMANOS=['I','II','III','IV'];
  function refHTML(r){return r?'<p class="ref-fonte">'+escape(r).replace(/\n/g,'<br>')+'</p>':''}
  function listaTextos(d){const extras=Array.isArray(d&&d.textos_extras)?d.textos_extras:[];return [{texto:d&&d['texto-base']||'',referencia:d&&d.referencia||''},...extras.map(t=>({texto:t&&t.texto||'',referencia:t&&t.referencia||''}))].filter(t=>t.texto||t.referencia)}
  // Texto(s) de apoio para exibir: com 2 ou mais, títulos TEXTO I, TEXTO II... automáticos.
  function textosHTML(d){const lista=listaTextos(d),varios=lista.length>1;return lista.map((t,k)=>(varios?'<p class="texto-titulo">TEXTO '+ROMANOS[k]+'</p>':'')+(t.texto?'<div class="stem">'+clean(t.texto)+'</div>':'')+refHTML(t.referencia)).join('')}
  function altRefHTML(d,l){return refHTML(d&&d['ref-'+l]||'')}
  if(!document.getElementById('atlas-textos-style')){const st=document.createElement('style');st.id='atlas-textos-style';st.textContent=
    'ol.atlas-linhas{list-style:none;margin:8px 0;padding:0}ol.atlas-linhas>li{position:relative;padding-left:40px;margin:0;text-align:left}ol.atlas-linhas>li::before{content:counter(list-item);position:absolute;left:0;width:28px;text-align:right;color:#808285;font-weight:700;font-style:normal;top:0;text-indent:0}ol.atlas-linhas>li.recuo{text-indent:1.5em}'+
    '.versos{margin:10px 0 10px 2em;line-height:1.55}.versos.centro{display:table;margin:10px auto;text-align:left}.rich-editor .versos{border-left:3px solid #cbaeb2;padding-left:10px;margin-left:1em}.rich-editor .versos.centro{display:table;margin:10px auto;border-left:0;padding-left:0}'+
    '.ref-fonte{font-size:8pt;line-height:1.35;text-align:right;color:#4c4346;margin:4px 0 12px}.texto-titulo{text-align:center;font-weight:bold;margin:16px 0 6px;letter-spacing:.03em}.choice .ref-fonte{margin:2px 0 10px}'+
    '.textos-extras,.textos-extras+.btn-mais{grid-column:1/-1}.textos-extras+.btn-mais{justify-self:start}.texto-extra{border-top:1px solid #e6dadd;padding-top:14px;margin:14px 0 0}.texto-extra-topo{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px}.texto-extra-topo label{margin:0!important}.texto-extra textarea.ref{min-height:54px;margin-top:6px}.texto-extra .remover-texto{padding:5px 11px;font-size:13px}'+
    '.btn-ref{border:1px dashed #cbaeb2;background:#fff;color:#98151d;border-radius:8px;padding:7px 12px;font-size:13px;font-weight:bold;cursor:pointer;margin:2px 0 4px}'+
    '.btn-mais{border:1px dashed #98151d;background:#fff;color:#98151d;border-radius:8px;padding:8px 13px;font-weight:bold;cursor:pointer;margin:12px 0 4px}.link-fonte{border:0;background:none;color:#98151d;font-size:12px;font-weight:bold;cursor:pointer;padding:0;margin:-6px 0 10px 44px;text-decoration:underline}.alt-ref{margin:-4px 0 12px 44px}.alt-ref textarea{min-height:46px;font-size:13px;width:100%}'+
    '.largura-total{max-width:720px}.al-centro{text-align:center!important}.al-just{text-align:justify!important}';
    document.head.append(st)}
  // Campo de referência fica atrás do botão "+ Inserir referência…"; abre sozinho quando já tem conteúdo
  // (inclusive quando o valor é posto pelo código, ao editar uma questão) e fecha quando o formulário é limpo.
  function recolherRef(ta){if(!ta||ta.dataset.recolhe)return;ta.dataset.recolhe='1';const lab=document.querySelector('label[for="'+ta.id+'"]');
    const bt=document.createElement('button');bt.type='button';bt.className='btn-ref';bt.dataset.refPara=ta.id;bt.textContent='+ Inserir referência do texto ou da imagem';(lab||ta).before(bt);
    const abrir=v=>{ta.style.display=v?'':'none';if(lab)lab.style.display=v?'':'none';bt.style.display=v?'none':''};
    const d=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');Object.defineProperty(ta,'value',{configurable:true,get(){return d.get.call(this)},set(v){d.set.call(this,v);abrir(!!String(v??'').trim())}});
    bt.addEventListener('click',()=>{abrir(true);ta.focus()});abrir(!!ta.value.trim())}
  // Controles extras de um formulário que já tem os editores (texto-base, referencia, alt-a..e).
  function extras(rich,opcoes={}){const refBase=document.getElementById(opcoes.referencia||'referencia');if(!refBase)return {ler:()=>({}),escrever:()=>{}};
    ligarRef(refBase);recolherRef(refBase);
    const area=document.createElement('div');area.className='textos-extras';const mais=document.createElement('button');mais.type='button';mais.className='btn-mais';mais.textContent='+ Adicionar outro texto';
    const ancora=refBase.closest('.wide')||refBase;ancora.after(area);area.after(mais);
    const rotuloBase=document.querySelector('label[for="texto-base"]'),rotuloOriginal=rotuloBase?rotuloBase.textContent:'';const rotuloRef=document.querySelector('label[for="'+refBase.id+'"]'),rotuloRefOriginal=rotuloRef?rotuloRef.textContent:'';
    let cont=0;
    function numerar(){const blocos=[...area.querySelectorAll('.texto-extra')];blocos.forEach((b,k)=>{const n=ROMANOS[k+1];b.querySelector('label.lt').textContent='Texto '+n;b.querySelector('label.lr').textContent='Referência do texto '+n+' (quando houver)'});
      if(rotuloBase)rotuloBase.textContent=blocos.length?'Texto I':rotuloOriginal;if(rotuloRef)rotuloRef.textContent=blocos.length?'Referência do texto I (quando houver)':rotuloRefOriginal;mais.hidden=blocos.length>=3}
    function adicionar(t={}){if(area.querySelectorAll('.texto-extra').length>=3)return null;cont++;const id='texto-extra-'+cont,rid='ref-extra-'+cont;const b=document.createElement('div');b.className='texto-extra';
      b.innerHTML='<div class="texto-extra-topo"><label class="lt" for="'+id+'"></label><button type="button" class="secondary remover-texto">Remover este texto</button></div><textarea id="'+id+'" class="long" placeholder="Cole o texto, a imagem ou o gráfico"></textarea><label class="lr" for="'+rid+'"></label><textarea id="'+rid+'" class="ref" placeholder="Fonte em estilo ENEM/INEP, sem hiperlink"></textarea>';
      area.append(b);rich.adicionar(id);ligarRef(b.querySelector('#'+rid));recolherRef(b.querySelector('#'+rid));if(t.texto)rich.write(id,t.texto);b.querySelector('#'+rid).value=t.referencia||'';
      b.querySelector('.remover-texto').addEventListener('click',()=>{rich.remover(id);b.remove();numerar();area.dispatchEvent(new Event('input',{bubbles:true}))});numerar();return b}
    mais.addEventListener('click',()=>{const b=adicionar();if(b){const ed=b.querySelector('.rich-editor');if(ed)ed.focus();area.dispatchEvent(new Event('input',{bubbles:true}))}});
    // fonte em cada alternativa
    const refsAlt={};for(const l of 'abcde'){const ed=document.getElementById('alt-'+l);if(!ed)continue;const depois=ed.closest('.alt')||ed;const link=document.createElement('button');link.type='button';link.className='link-fonte';link.textContent='+ fonte da imagem';
      const caixa=document.createElement('div');caixa.className='alt-ref';caixa.hidden=true;caixa.innerHTML='<textarea id="ref-'+l+'" aria-label="Fonte da alternativa '+l.toUpperCase()+'" placeholder="Fonte da imagem da alternativa '+l.toUpperCase()+' (sai em letra pequena, à direita)"></textarea>';
      depois.after(link);link.after(caixa);const ta=caixa.querySelector('textarea');ligarRef(ta);link.addEventListener('click',()=>{caixa.hidden=false;link.hidden=true;ta.focus()});refsAlt[l]={ta,caixa,link}}
    // O formato na prova (1 ou 2 colunas) é decidido pelo Supervisor e pelo Diagramador; o Professor envia sempre 'pagina'.
    return {
      ler(){const blocos=[...area.querySelectorAll('.texto-extra')];const textos_extras=blocos.map(b=>{const id=b.querySelector('.rich-editor').id;return {texto:rich.valid(id)?rich.read(id):'',referencia:formatarReferencia(b.querySelector('textarea.ref').value)}}).filter(t=>t.texto||t.referencia);
        const r={textos_extras,layout:'pagina'};for(const l of 'abcde')r['ref-'+l]=refsAlt[l]?formatarReferencia(refsAlt[l].ta.value):'';return r},
      escrever(d={}){for(const b of [...area.querySelectorAll('.texto-extra')]){rich.remover(b.querySelector('.rich-editor').id);b.remove()}for(const t of (Array.isArray(d.textos_extras)?d.textos_extras:[]))adicionar(t);numerar();
        for(const l of 'abcde'){const x=refsAlt[l];if(!x)continue;x.ta.value=d['ref-'+l]||'';x.caixa.hidden=!x.ta.value;x.link.hidden=!!x.ta.value}
      },
      limparTextos(){for(const b of [...area.querySelectorAll('.texto-extra')]){rich.remover(b.querySelector('.rich-editor').id);b.remove()}numerar()},
      limparAlternativas(){for(const l of 'abcde'){const x=refsAlt[l];if(x){x.ta.value='';x.caixa.hidden=true;x.link.hidden=false}}}
    }}
  // A largura da imagem é salva em % do campo do editor (que ocupa a tela toda), não da prova.
  // Na prévia, a % aplicada à caixa estreita encolhia a imagem; aqui ela volta ao tamanho do editor
  // (em px) e só é reduzida se não couber na coluna / na largura total (max-width:100%).
  function imagensNaPrevia(previa){const eds=[...document.querySelectorAll('.rich-editor')].filter(e=>e.clientWidth>0);const ref=eds.length?Math.max(200,...eds.map(e=>e.clientWidth-24)):720;
    previa.querySelectorAll('img').forEach(img=>{const p=widthPct(img.style.width);if(p){img.style.width=Math.round(p/100*ref)+'px';img.style.maxWidth='100%'}})}
  // Prévia sempre em uma coluna (30/11/2026): a escolha "1 ou 2 colunas" saiu da área do Professor;
  // quem decide o formato de cada questão na prova é o Diagramador. A função continua para ajustar as
  // imagens da prévia e aplicar a largura da página.
  function barraLargura(previa,layout){imagensNaPrevia(previa);previa.classList.remove('largura-col');previa.classList.add('largura-total');return null}
  // Botão direito numa imagem da questão (editor, leitura ou prévia): menu próprio com "Copiar imagem".
  // Pedido do Marinho (24/11/2026): o supervisor copia a figura, melhora fora do ATLAS e cola de volta
  // no lugar (apagar a antiga é Backspace). A cópia vai em PNG pela área de transferência; imagens do
  // servidor precisam do CORS da rota /img/ (atlas-api).
  (function(){
    const SEL='.rich-editor img,.question img,.preview img,.stem img,.item img,.questao img';
    let menu=null,alvo=null;
    function fechar(){if(menu){menu.remove();menu=null}alvo=null}
    async function copiar(img){
      // cache:'reload': a figura já aparece na tela (carregada sem CORS) e o navegador guardou essa resposta sem o cabeçalho de CORS; sem isto o fetch falhava (10/12/2026)
      const r=await fetch(img.currentSrc||img.src,{mode:'cors',credentials:'omit',cache:'reload'});if(!r.ok)throw new Error('HTTP '+r.status);
      const bmp=await createImageBitmap(await r.blob());const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
      const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(bmp,0,0);
      const png=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('canvas')),'image/png'));
      await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
    }
    copiarImagem=copiar;
    function aviso(x,y,texto,erro){const a=document.createElement('div');a.className='atlas-img-aviso'+(erro?' erro':'');a.setAttribute('role','status');a.textContent=texto;a.style.left=x+'px';a.style.top=y+'px';document.body.append(a);setTimeout(()=>a.remove(),erro?6000:1800)}
    document.addEventListener('contextmenu',e=>{const img=e.target.closest?.('img');if(!img||!img.matches(SEL))return;e.preventDefault();fechar();alvo=img;
      const x=e.pageX,y=e.pageY;menu=document.createElement('div');menu.className='atlas-img-menu';menu.setAttribute('role','menu');
      const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent='Copiar imagem';
      b.addEventListener('click',async()=>{const im=alvo;fechar();try{await copiar(im);aviso(x,y,'Imagem copiada. Cole onde quiser com Ctrl+V.')}catch(err){console.error('Copiar imagem',err);aviso(x,y,'Não consegui copiar aqui. Use "Abrir em nova aba" e copie pelo botão direito do navegador.',true)}});
      const ab=document.createElement('button');ab.type='button';ab.setAttribute('role','menuitem');ab.textContent='Abrir em nova aba';ab.addEventListener('click',()=>{const u=alvo.currentSrc||alvo.src;fechar();window.open(u,'_blank','noopener')});
      menu.append(b,ab);menu.style.left=x+'px';menu.style.top=y+'px';document.body.append(menu);b.focus()});
    document.addEventListener('click',e=>{if(menu&&!menu.contains(e.target))fechar()});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')fechar()});
    addEventListener('scroll',()=>fechar(),true);
    if(!document.getElementById('atlas-img-menu-style')){const st=document.createElement('style');st.id='atlas-img-menu-style';st.textContent='.atlas-img-menu{position:absolute;z-index:60;background:#fff;border:1px solid #cbaeb2;border-radius:10px;box-shadow:0 6px 18px #0003;padding:4px;min-width:180px}.atlas-img-menu button{display:block;width:100%;text-align:left;border:0;background:none;padding:8px 12px;border-radius:7px;font:14px Arial,sans-serif;color:#2b2224;cursor:pointer}.atlas-img-menu button:hover,.atlas-img-menu button:focus{background:#fbecef;color:#98151d;outline:none}.atlas-img-aviso{position:absolute;z-index:60;background:#1f7a3f;color:#fff;font:bold 12px Arial,sans-serif;padding:6px 10px;border-radius:8px;box-shadow:0 2px 8px #0004;max-width:320px}.atlas-img-aviso.erro{background:#a01e2a}';document.head.append(st)}
  })();
      /* Alternativas idênticas (27/11/2026): devolve grupos de letras, ex.: [['b','c','d']]. Compara texto, equações e imagens. */
    function alternativasRepetidas(item){const chave=v=>String(v||'').replace(/<[^>]*\bdata-latex="([^"]*)"[^>]*>/gi,' [eq:$1] ').replace(/<img\b[^>]*\bsrc="([^"]*)"[^>]*>/gi,' [img:$1] ').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
      const g=new Map();for(const l of 'abcde'){const k=chave(item['alt-'+l]);if(!k)continue;if(!g.has(k))g.set(k,[]);g.get(k).push(l)}return [...g.values()].filter(x=>x.length>1)}
/* 04/12/2026: avisos da importação que só informam (nada para o professor/supervisor fazer) não aparecem. */
const AVISO_SEM_ACAO=/recortad|corrigiu esta quest|estava marcada em|letras eram autom/i;
/* 04/12/2026: não repete o rótulo quando o problema já diz a mesma coisa ("Referência: sem referência no Word…"). */
function rotuloAviso(a){const sem=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();const onde=String(a&&a.onde||'').trim();if(!onde)return '';const palavra=sem(onde).split(/\s+/)[0];return palavra&&sem(a.problema).includes(palavra)?'':onde+': '}
/* 09/12/2026 (Marinho): cada aviso vira uma frase direta, "Falta …" ou "Verifique …", com o lugar dentro da frase. */
function lugarAviso(onde,prep){const o=String(onde||'').trim();if(!o)return '';const m=o.charAt(0).toLowerCase()+o.slice(1);const sem=m.normalize('NFD').replace(/[̀-ͯ]/g,'');
  const art=/^alternativas\b/.test(sem)?'as':/^(alternativa|referencia|imagem|origem|montagem|figura|tabela|legenda|fonte)\b/.test(sem)?'a':/^(comando|enunciado|texto|gabarito|titulo|grafico|mapa)\b/.test(sem)?'o':'';
  if(!prep)return art?art+' '+m:m;return art?({a:'na',o:'no',as:'nas'})[art]+' '+m:'em '+m}
function fraseAviso(a){const onde=String(a&&a.onde||'').trim();let p=String(a&&a.problema||'').trim().replace(/\s+/g,' ');
  const n=p.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();const ponto=t=>/[.!?…]$/.test(t)?t:t+'.';
  const no=lugarAviso(onde,true),obj=lugarAviso(onde,false);const em=no?' '+no:'';
  if(/^ressalva/i.test(onde))return ponto(onde+': '+p);
  if(/^origem$/i.test(onde))return ponto('Origem: '+p);
  let m;
  if(/sem referencia/.test(n))return 'Falta '+(obj||'a referência')+(/autoria/.test(n)?' (ou confirme que o texto é autoral)':'')+'.';
  if(/sem ano de publicacao/.test(n))return 'Falta o ano de publicação'+(em||' na referência')+'.';
  if(/^(referencia )?sem cidade\s*\/\s*editora/.test(n))return 'Falta a cidade e a editora'+(em||' na referência')+'.';
  if(/falta a data de acesso/.test(n))return 'Falta a data de acesso'+(em||' na referência')+'.';
  if(/falta "?disponivel em/.test(n))return 'Falta o "Disponível em:"'+(em||' na referência')+'.';
  if((m=p.match(/sugerido pela IA \(([A-E])\)/i)))return 'Verifique o gabarito: a IA sugeriu '+m[1]+' e não há gabarito oficial.';
  if((m=p.match(/s[óo] por uma IA \(([A-E])\)/i)))return 'Verifique o gabarito: só uma IA sugeriu '+m[1]+'; a outra não confirmou.';
  if(/nao traz o gabarito|sem gabarito oficial/.test(n))return 'Falta o gabarito oficial: confira a alternativa certa.';
  if(/anulada/.test(n))return ponto('Verifique o gabarito: '+p.charAt(0).toLowerCase()+p.slice(1));
  if(/^gabarito duvidoso\.?$/.test(n))return 'Verifique o gabarito.';
  if((m=n.match(/^(erro de )?(digitacao|concordancia)\b\s*[:.]?\s*/))){const resto=p.slice(m[0].length).trim();return ponto('Verifique a '+(m[2]==='digitacao'?'digitação':'concordância')+em+(resto?': '+resto:''))}
  if(/truncad|cortad/.test(n)&&n.length<40)return 'Verifique '+(obj||'o texto')+': parece cortado.';
  if(/vazio\.?$/.test(n)&&n.length<40)return 'Falta '+(obj||'o texto')+'.';
  if(/^falta\b/.test(n)){const base=p.replace(/[.!?…]+$/,'');const ja=no&&n.includes(onde.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().split(/\s+/)[0]);return ponto('F'+base.slice(1)+(ja?'':em))}
  if(/^verifique\b|^confira\b|^conferir\b/.test(n))return ponto(p.charAt(0).toUpperCase()+p.slice(1));
  if(/^(referencia|endereco) (quebrad|incomplet)/.test(n))return 'Verifique '+(/^endereco/.test(n)?'o endereço'+(em||' da referência'):(obj||'a referência'))+': está '+(/quebrad/.test(n)?(/^endereco/.test(n)?'quebrado':'quebrada'):(/^endereco/.test(n)?'incompleto':'incompleta'))+'.';
  const prim=p.length>1&&p.charAt(1)===p.charAt(1).toLowerCase()?p.charAt(0).toLowerCase()+p.slice(1):p;
  const palavra=onde.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().split(/[\s-]+/)[0];
  if(palavra&&n.includes(palavra.replace(/s$/,'')))return ponto('Verifique: '+prim);
  return ponto('Verifique '+(obj||'a questão')+': '+prim)}
function avisosUteis(lista){return(Array.isArray(lista)?lista:[]).filter(a=>!AVISO_SEM_ACAO.test((a&&a.onde||'')+' '+(a&&a.problema||'')))}
window.AtlasRich={rotuloAviso,fraseAviso,recolherRef,avisosUteis,alternativasRepetidas,setup,clean,oldText,mathMarkup,ids,formatarReferencia,textosHTML,altRefHTML,refHTML,extras,barraLargura};
})();
