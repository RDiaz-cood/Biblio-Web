import {scriptMode,ScriptDrive} from './script-drive.js';
import {empty,normalize,Drive,same,eq} from './sync-core.js';
import {liveSession,fromGoogle,restoreSession,rememberSession,clearSession,failureType,retryDelay} from './drive-session.js';
import {lookup,isbnValid,seedEdition,editionsForOpen} from './catalog.js';
import {pictureCanvas,scanISBN,recognizeText,isbnFromText} from './recognition.js';
import {identities,spanishPage,spanishWorks,wikidataWorks,mergeBibliography,findIndices,addIndexEntries,libraryName,renameLibrary,transferBooks,deleteEmptyLibrary,marketOffers,coverCandidates} from './web-import.js';
import {fold,progress,matches,order,names,belongs,profileFor,works,ownership,ownershipMap,applyLink,batch,applyReviewedReads,createLinkedReadingIndex,indexEntryMatches,clearAuthorBibliography,manualBibliographyBatch,appendManualBibliography,moveIndexEntry,indexDropPosition} from './library-tools.js';
const $=id=>document.getElementById(id), dialog=$('dialog'), body=$('dialogBody');
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,fn,cls='')=>{const n=el('button',text,cls);n.type='button';n.onclick=fn;return n;};
const de=(v)=>String(v??'');
let library=empty(), state=null,db,rev=0,session=null,busy=false,autoTimer,auto=true,clientId='',tile=0,authPending=false,authGeneration=0,retries=0,retryAt=0,blocked=false;
const privateMode=scriptMode();let privateEnabled=true;
const say=x=>$('status').textContent=x;
function openDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open('biblio-v4',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function get(){return new Promise((resolve,reject)=>{const r=db.transaction('data').objectStore('data').get('main');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function persist(next=library,nextState=state){return new Promise((resolve,reject)=>{const t=db.transaction('data','readwrite'),s=t.objectStore('data'),r=s.get('main'),expected=rev;let wrote=false;r.onsuccess=()=>{if((r.result?.rev||0)!==expected){t.abort();return;}s.put({library:next,state:nextState,rev:expected+1},'main');wrote=true;};t.oncomplete=()=>{if(wrote){rev=expected+1;library=next;state=nextState;resolve();}};t.onabort=()=>reject(Error('Otra pestaña modificó la biblioteca. Recarga antes de seguir.'));t.onerror=()=>reject(t.error);});}
async function commit(next){if(busy){say('Espera a que termine la sincronización.');throw Error('Sincronización en curso');}try{await persist(normalize(next));render();if(!sessionValid())say(pendingText('Guardado localmente · '+(state?'renueva el acceso a Drive':'conecta Drive')));schedule();}catch(e){say(e.message);alert(e.message);throw e;}}
function image(b){if(b.coverData&&/^[A-Za-z0-9+/=\s]+$/.test(b.coverData))return 'data:image/jpeg;base64,'+b.coverData;try{const u=new URL(b.cover);if(u.protocol==='https:'||u.protocol==='http:')return u.href.replace(/^http:/,'https:');}catch{}return '';}
function cover(b){const src=image(b);const placeholder=()=>el('div',b.title,'cover fallback');if(!src)return placeholder();const i=el('img','','cover');i.alt='Portada de '+b.title;i.src=src;i.loading='lazy';i.onerror=()=>i.replaceWith(placeholder());return i;}
function options(node,values,first){const prev=node.value;node.replaceChildren();if(first!==undefined){const o=el('option',first);o.value='';node.append(o);}for(const v of values){const o=el('option',v);o.value=v;node.append(o);}if([...node.options].some(x=>x.value===prev))node.value=prev;}
let advanced={};
function filtered(){return order(library.books.filter(b=>matches(b,{...advanced,q:$('search').value,library:$('library').value,status:$('reading').value,genre:$('genre').value})),$('sort').value);}
function filterDialog(){
 modal('Filtros avanzados');const f=el('form');body.append(f);const inputs={};
 function group(title,defs){const s=section(title);s.classList.add('form-grid');f.append(s);for(const [key,label,type,choices] of defs)inputs[key]=field(s,label,advanced[key]||'',type,choices);}
 group('Datos bibliográficos',[['title','Título'],['author','Autor'],['isbn','ISBN'],['description','Sinopsis contiene'],['publisher','Editorial'],['language','Idioma'],['year','Año']]);
 group('Lectura',[['progressMin','Progreso mínimo (%)','number'],['progressMax','Progreso máximo (%)','number'],['pagesMin','Páginas desde','number'],['pagesMax','Páginas hasta','number']]);
 group('Precios',[['priceType','Tipo de precio','text',['purchase','market']],['currency','Moneda','text',['','DOP','USD','EUR','GBP']],['priceMin','Precio mínimo','number'],['priceMax','Precio máximo','number']]);
 group('Contenido y registro',[['gift','Regalo','text',['','yes','no']],['index','Con índice','text',['','yes','no']],['notes','Con notas','text',['','yes','no']],['cover','Con portada','text',['','yes','no']]]);
 for(const k of ['gift','index','notes','cover','currency','priceType'])for(const o of inputs[k].options)o.textContent=({'':'Todos','yes':'Sí','no':'No','purchase':'Compra','market':'Mercado'})[o.value]??o.value;
 const actions=el('div','','row sticky');const submit=el('button','Aplicar filtros','primary');submit.type='submit';actions.append(btn('Restablecer',()=>{advanced={};dialog.close();render();}),submit);f.append(actions);
 f.onsubmit=e=>{e.preventDefault();advanced=Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.value]));dialog.close();render();};
}
// Monochrome outline icons, sized consistently with the action labels.
const ACTION_ICON_PATHS={
 search:['M21 21l-4.3-4.3','M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z'],
 manual:['M13 20H5V4h11v5','M8 8h4M8 12h3','m13 16 6-6 3 3-6 6-4 1 1-4Z'],
 noisbn:['M4 6v12M8 6v12M12 6v12M16 6v12M20 6v12','M3 3l18 18'],
 camera:['M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10H2V9a2 2 0 0 1 2-2Z','M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z'],
 image:['M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z','M7 16l4-4 3 3 2-2 5 5','M9 8h.01'],
 barcode:['M2 8V4h5M17 4h5v4M22 16v4h-5M7 20H2v-4','M6 8v8M10 8v8M13 8v8M18 8v8'],
 live:['M3 5v5M3 5h5M21 5h-5M21 5v5M3 19v-5M3 19h5M21 19h-5M21 19v-5','M2 12h20M7 8v2M10 8v2M14 8v2M17 8v2M7 14v2M10 14v2M14 14v2M17 14v2'],
 title:['M4 6h16M12 6v14M8 20h8'],
 reading:['M12 6c-3-3-7-3-10-2v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Z','M12 6v15'],
 prices:['M12 2v20','M17 5H9a4 4 0 0 0 0 8h6a4 4 0 0 1 0 8H6'],
 index:['M8 6h13M8 12h13M8 18h13','M3 6h.01M3 12h.01M3 18h.01'],
 notes:['M14 3H5v18h14V8Z','M14 3v5h5M8 12h8M8 16h6'],
 close:['M6 6l12 12M18 6 6 18'],
 chevron:['m6 9 6 6 6-6'],
 reorder:['M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01'],
 author:['M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z','M4 21v-2a8 8 0 0 1 16 0v2']
};
function actionIcon(name){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.classList.add('register-icon');
 for(const path of ACTION_ICON_PATHS[name]||[]){const p=document.createElementNS(ns,'path');p.setAttribute('d',path);svg.append(p);}return svg;
}
function iconButton(label,icon,fn,cls=''){const b=btn('',fn,'register-action '+cls);b.append(actionIcon(icon),el('span',label));return b;}
function photoInputs(parent,handler,labels=['Tomar foto','Elegir imagen'],styled=false){
 const row=el('div','',styled?'register-photo-actions':'row');for(const [label,capture] of [[labels[0],true],[labels[1],false]]){const input=el('input');input.type='file';input.accept='image/*';input.hidden=true;if(capture)input.setAttribute('capture','environment');input.onchange=async()=>{const file=input.files[0];input.value='';if(file)await handler(file);};const pick=()=>input.click();row.append(styled?iconButton(label,capture?'camera':'image',pick):btn(label,pick),input);}parent.append(row);return row;
}
function liveScanner(parent,onISBN){
 const box=el('div','','scanner');const video=el('video');video.setAttribute('playsinline','');video.muted=true;const status=el('p','Enfoca el código de barras del libro.','muted');let stream,stopped=false,loop,working=false;const canvas=el('canvas');
 const stop=()=>{stopped=true;clearTimeout(loop);stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;box.remove();};
 const frame=async()=>{if(stopped||!box.isConnected||!dialog.open){stop();return;}if(working)return;working=true;try{if(video.videoWidth){const scale=Math.min(1,1400/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);const id=await scanISBN(canvas);if(id&&!stopped){onISBN(id);stop();return;}}}catch(e){status.textContent='No se pudo procesar el vídeo. Usa una foto del código.';}finally{working=false;if(!stopped)loop=setTimeout(frame,650);}};
 box.append(video,status,btn('Detener cámara',stop));parent.append(box);dialog.addEventListener('close',stop,{once:true});
 (async()=>{try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Cámara no disponible');stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(stopped||!box.isConnected){stop();return;}video.srcObject=stream;await video.play();frame();}catch(e){status.textContent='No se pudo abrir la cámara. Prueba con una imagen del código.';stream?.getTracks().forEach(t=>t.stop());}})();
}
function sourceLink(label,url){const a=el('a',label,'external');a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function bookQuery(fields){return {isbn:fields.isbn.value,title:fields.title.value,author:fields.author.value};}
function coverPicker(parent,fields,apply){
 const section=el('details');section.append(el('summary','Buscar y elegir portada'));const status=el('p','','muted'),grid=el('div','','cover-gallery');section.append(btn('Buscar portadas',async()=>{grid.replaceChildren();status.textContent='Buscando por ISBN y título…';try{const q=bookQuery(fields);let r;try{r=await lookup(q);}catch{r=await lookup({...q,isbn:''});}if(!r.editions.length&&q.title&&q.isbn)r=await lookup({...q,isbn:''});if(!section.isConnected)return;const choices=coverCandidates(r.editions,q.isbn);status.textContent=choices.length?'Elige la portada que coincide con tu edición.':'No se encontraron portadas. Puedes usar una imagen propia.';for(const x of choices.slice(0,16)){const item=el('div');const img=el('img');img.alt=x.title;img.src=x.url;img.loading='lazy';const choose=btn('Usar',async()=>{choose.disabled=true;let data='';try{const response=await fetch(x.url,{credentials:'omit'});if(response.ok){const blob=await response.blob();if(blob.type.startsWith('image/')&&blob.size<12000000){const c=await pictureCanvas(blob,1000);data=c.toDataURL('image/jpeg',.83).split(',')[1];}}}catch{}if(section.isConnected){apply(x.url,data);status.textContent=data?'Portada incorporada a la ficha.':'Portada vinculada por URL; revisa que se muestre.';}choose.disabled=false;});img.onerror=()=>item.remove();item.append(img,el('small',x.detail),choose);grid.append(item);}}catch(e){status.textContent=e.message;}},'primary'),status,grid);parent.append(section);
}
function indexImporter(parent,fields,batchInput,add){
 const s=el('details');s.append(el('summary','Importar índice: foto o web'));const status=el('p','','muted'),results=el('div');s.append(el('p','Revisa las entradas antes de incorporarlas al índice.','muted'));
 photoInputs(s,async file=>{if(s.hasAttribute('aria-busy'))return;s.setAttribute('aria-busy','true');try{status.textContent='Preparando imagen…';const c=await pictureCanvas(file,2200);const r=await recognizeText(c,t=>status.textContent=t);if(!s.isConnected)return;batchInput.value+=(batchInput.value?'\n':'')+r.text;status.textContent='Texto reconocido. Corrige los títulos y pulsa Agregar entradas.'+(r.language==='eng'?' Modelo latino local: revisa las tildes.':'');}catch(e){status.textContent='No se pudo reconocer el texto: '+e.message;}finally{s.removeAttribute('aria-busy');}},['Fotografiar índice','Importar foto del índice']);
 const web=btn('Buscar índice del libro',async()=>{web.disabled=true;results.replaceChildren();status.textContent='Consultando ediciones con índice…';try{const q=bookQuery(fields),r=await findIndices(q);if(!s.isConnected)return;status.textContent=r.candidates.length?'Índices encontrados. Verifica edición y títulos.':'No se encontró un índice publicado. Puedes pegarlo desde una fuente o fotografiarlo.';if(r.notices.length)status.textContent+=' Algunas consultas no respondieron.';for(const candidate of r.candidates){const card=el('div','','section');card.append(el('strong',candidate.title),el('p',[candidate.match,candidate.publisher,candidate.year,candidate.isbn].filter(Boolean).join(' · '),'muted'),sourceLink('Ver fuente',candidate.url),el('p',candidate.items.length+' entradas'));const preview=field(card,'Revisar índice',candidate.items.join('\n'),'textarea');card.append(btn('Pasar a revisión',()=>{batchInput.value+=(batchInput.value?'\n':'')+preview.value;status.textContent='Índice copiado al cuadro de revisión. Pulsa Agregar entradas.';},'primary'));results.append(card);}}catch(e){status.textContent=e.message;}finally{web.disabled=false;}});
 s.append(web,status,results);const external=btn('Consultar índice en Google',()=>{const q=bookQuery(fields);window.open('https://www.google.com/search?q='+encodeURIComponent([q.isbn,q.title,q.author,'índice contenido'].filter(Boolean).join(' ')),'_blank','noopener,noreferrer');});s.append(external);parent.append(s);
}
function priceFinder(parent,fields,b){
 const s=el('details');s.append(el('summary','Consultar precios'));const status=el('p','Los precios digitales no equivalen al valor de un ejemplar físico.','muted'),offers=el('div');const shop=el('div','','row');for(const [label,base] of [['Amazon','https://www.amazon.com/s?k='],['eBay','https://www.ebay.com/sch/i.html?_nkw=']])shop.append(btn(label,()=>{const q=bookQuery(fields);window.open(base+encodeURIComponent(isbnValid(q.isbn)||[q.title,q.author].filter(Boolean).join(' ')),'_blank','noopener,noreferrer');}));
 const source=field(s,'Fuente del valor de mercado',b.marketSource||'','text');source.oninput=()=>{b.marketSource=source.value;b.marketDate=new Date().toISOString().slice(0,10);};
 s.append(shop,el('p','Consulta ofertas de la misma edición y registra el importe en Valor de mercado.','muted'),btn('Consultar precio digital (Google Books)',async()=>{offers.replaceChildren();status.textContent='Consultando precios publicados…';try{const r=await lookup(bookQuery(fields));const all=marketOffers(r.editions);if(!s.isConnected)return;status.textContent=all.length?'Referencias digitales disponibles. No se aplican automáticamente al valor físico.':'Google Books no publicó un precio digital para esta búsqueda.';for(const o of all){const row=el('div','','entry');row.append(el('strong',o.title),el('p',o.currency+' '+o.amount.toFixed(2)+' · eBook · '+o.country));if(o.url?.startsWith('https://'))row.append(sourceLink('Ver oferta',o.url));if([...fields.marketPriceCurrency.options].some(x=>x.value===o.currency))row.append(btn('Usar como referencia digital',()=>{if(!confirm('¿Registrar este precio DIGITAL como referencia de mercado? No representa el valor de tu libro físico.'))return;fields.marketPrice.value=String(o.amount);fields.marketPriceCurrency.value=o.currency;b.marketSource=o.source;b.marketDate=new Date().toISOString().slice(0,10);source.value=o.source;}));offers.append(row);}}catch(e){status.textContent=e.message;}}),status,offers);parent.append(s);
}
function librariesDialog(){
 if(busy)return;modal('Administrar librerías');body.append(el('p','Mueve ejemplares entre librerías sin cambiar sus registros.','muted'));const list=el('div');body.append(list);
 for(const n of library.libraries){const count=library.books.filter(b=>b.library===n).length,s=section(n);s.append(el('p',count+' libro(s)','muted'));if(!['Roosevert','Nicole'].includes(n)){const name=field(s,'Nombre',n);s.append(btn('Renombrar',async()=>{try{await commit(renameLibrary(library,n,name.value));librariesDialog();}catch(e){alert(e.message);}}));if(!count)s.append(btn('Retirar librería vacía',async()=>{if(confirm('¿Retirar la librería vacía?'))try{await commit(deleteEmptyLibrary(library,n));librariesDialog();}catch(e){alert(e.message);}},'danger'));}list.append(s);}
 const create=section('Nueva librería'),name=field(create,'Nombre','');create.append(btn('Crear',async()=>{const n=libraryName(name.value);if(!n||fold(n)===fold('Todas las librerías')||library.libraries.some(x=>fold(x)===fold(n))){alert('Nombre no disponible.');return;}try{const next=structuredClone(library);next.libraries.push(n);await commit(next);librariesDialog();}catch{}}));body.append(create);
 const move=section('Trasladar varios libros'),from=field(move,'Desde',$('library').value||'','text',['',...library.libraries]),dest=field(move,'Destino',library.libraries[0],'text',library.libraries),query=field(move,'Buscar libros',''),items=el('div','','selection-list'),selected=new Set();from.options[0].textContent='Todas las librerías';move.append(items);
 function show(){items.replaceChildren();for(const book of library.books.filter(b=>(!from.value||b.library===from.value)&&fold(b.title+' '+b.author).includes(fold(query.value)))){const label=el('label','','checkrow'),ck=el('input');ck.type='checkbox';ck.checked=selected.has(book.syncId);ck.onchange=()=>ck.checked?selected.add(book.syncId):selected.delete(book.syncId);label.append(ck,el('span',book.title+' · '+book.library));items.append(label);}}
 from.onchange=()=>{selected.clear();show();};query.oninput=show;show();move.append(btn('Seleccionar visibles',()=>{for(const b of library.books.filter(x=>(!from.value||x.library===from.value)&&fold(x.title+' '+x.author).includes(fold(query.value))))selected.add(b.syncId);show();}),btn('Trasladar selección',async()=>{if(!selected.size)return;if(!confirm('¿Mover '+selected.size+' libro(s) a '+dest.value+'?'))return;try{await commit(transferBooks(library,[...selected],dest.value));librariesDialog();}catch(e){alert(e.message);}},'primary'));body.append(move);
}
function catalogDialog(){
 if(busy)return;modal('Registrar libro');const root=el('div','','section form-grid');body.append(root);const isbn=field(root,'ISBN',''),title=field(root,'Título',''),author=field(root,'Autor','');
 const status=el('p','','muted'),results=el('div');let seq=0;let photo='';
 const manual=()=>{seq++;editBook(null,{title:title.value,author:author.value,isbn:isbn.value,...(photo?{coverData:photo}:{})});};
 const go=async()=>{const current=++seq;results.replaceChildren();status.textContent='Consultando catálogos…';try{const {editions,warnings}=await lookup({isbn:isbn.value,title:title.value,author:author.value});if(seq!==current||!results.isConnected)return;status.textContent=(editions.length?editions.length+' resultados. Selecciona la edición que corresponda.':'No se encontraron resultados. Borra el ISBN e intenta por título y autor.')+(warnings.length?' No respondieron: '+warnings.join(', ')+'.':'');for(const e of editions)showEdition(e);function showEdition(e){const r=el('div','','result');r.append(cover(e));const d=el('div');d.append(el('strong',e.title),el('p',e.author,'muted'),el('small',[e.publisher,e.year,e.isbn,e.source].filter(Boolean).join(' · ')));const use=()=>{seq++;editBook(null,{...seedEdition(e),...(photo?{coverData:photo}:{})});};if(e.source==='Open Library'){d.append(btn('Ver ediciones',async()=>{status.textContent='Consultando ediciones…';try{const found=await editionsForOpen(e);if(!results.isConnected||seq!==current)return;if(!found.length){status.textContent='No hay ediciones detalladas. Puedes usar una referencia general.';return;}results.replaceChildren();status.textContent='Selecciona tu edición de Open Library.';for(const edition of found)showEdition(edition);}catch{status.textContent='No se pudieron consultar las ediciones. Usa la referencia general o intenta de nuevo.';}},'primary'),btn('Usar referencia general',use));}else d.append(btn('Usar edición',use,'primary'));r.append(d);results.append(r);}}catch(e){if(seq===current)status.textContent=e.message;}};
 const actions=el('div','','register-search-actions');actions.append(iconButton('Buscar','search',go,'primary'),iconButton('Registro manual','manual',manual),iconButton('Buscar sin ISBN','noisbn',()=>{isbn.value='';go();}));body.append(actions);
 const photoPanel=section('Identificar por imagen');photoPanel.classList.add('register-photo-panel');body.append(photoPanel);
 const captureGrid=el('div','','register-capture-grid');const coverGroup=el('div','','register-capture-group'),isbnGroup=el('div','','register-capture-group');coverGroup.setAttribute('role','group');coverGroup.setAttribute('aria-label','Portada');isbnGroup.setAttribute('role','group');isbnGroup.setAttribute('aria-label','Código ISBN');coverGroup.append(el('h4','Portada'));isbnGroup.append(el('h4','Código ISBN'));captureGrid.append(coverGroup,isbnGroup);photoPanel.append(captureGrid);
 const recognized=el('div','','register-recognized');const detected=field(recognized,'Texto reconocido (revisar)','','textarea');detected.placeholder='Texto de la portada';
 const textActions=el('div','','register-text-actions');const putAsTitle=iconButton('Usar como título','title',()=>{title.value=detected.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)[0]||'';});const putAsAuthor=iconButton('Usar selección como autor','author',()=>{author.value=detected.value.substring(detected.selectionStart,detected.selectionEnd).trim()||detected.value.trim();});textActions.append(putAsTitle,putAsAuthor);recognized.append(textActions);photoPanel.append(recognized);
 let scanning=false;
 async function readPhoto(file,asCover){if(!file||scanning)return;scanning=true;status.textContent='Analizando imagen…';try{const c=await pictureCanvas(file,1900);if(asCover){const small=await pictureCanvas(file,950);photo=small.toDataURL('image/jpeg',.83).split(',')[1];}else{const id=await scanISBN(c);if(id){isbn.value=id;status.textContent='ISBN detectado. Pulsa Buscar.';return;}}const r=await recognizeText(c,t=>status.textContent=t);if(!photoPanel.isConnected)return;const id=isbnFromText(r.text);if(id)isbn.value=id;detected.value=r.text;status.textContent=r.text?'Revisa el texto reconocido y completa los datos antes de buscar.':'No se detectó texto. Introduce los datos manualmente.';if(r.language==='eng')status.textContent+=' Modelo latino local: revisa las tildes.';}catch(e){status.textContent='No se pudo reconocer la foto: '+e.message;}finally{scanning=false;}}
 photoInputs(coverGroup,f=>readPhoto(f,true),['Cámara','Galería'],true);photoInputs(isbnGroup,f=>readPhoto(f,false),['Cámara','Galería'],true);isbnGroup.append(iconButton('Escanear ISBN en vivo','live',()=>{if(!photoPanel.querySelector('.scanner'))liveScanner(photoPanel,id=>{isbn.value=id;status.textContent='ISBN detectado. Pulsa Buscar.';});},'register-live'));body.append(status,results);
}
function render(){options($('library'),library.libraries,'Todas las librerías');options($('genre'),[...new Set(library.books.map(b=>b.genre).filter(Boolean))].sort(),'Todos los géneros');const books=filtered();$('advanced').textContent=Object.entries(advanced).some(([k,v])=>k!=='priceType'&&v)?'Filtros •':'Filtros';$('count').textContent=books.length;$('finished').textContent=books.filter(b=>b.status==='Terminado').length;const sums={};for(const b of books){if(b.gift)continue;if(de(b.purchasePrice).trim()&&Number.isFinite(Number(b.purchasePrice))){const c=b.purchasePriceCurrency||'DOP';sums[c]=(sums[c]||0)+Number(b.purchasePrice);}}$('value').textContent=Object.entries(sums).map(([c,v])=>c+' '+v.toLocaleString('es-DO',{maximumFractionDigits:2})).join(' · ')||'—';const market={};let valued=0;for(const b of books){if(de(b.marketPrice).trim()&&Number.isFinite(Number(b.marketPrice))&&Number(b.marketPrice)>=0){const c=b.marketPriceCurrency||'DOP';market[c]=(market[c]||0)+Number(b.marketPrice);valued++;}}$('marketTotal').textContent=(Object.entries(market).map(([c,v])=>c+' '+v.toLocaleString('es-DO',{maximumFractionDigits:2})).join(' · ')||'Sin valoración')+' · '+valued+' de '+books.length+' libros';const shelf=$('shelf');shelf.replaceChildren();for(const b of books){const item=btn('',()=>editBook(b.syncId),'book');item.append(cover(b),el('strong',b.title),el('small',b.author||'Autor desconocido'),el('small',b.library));const p=el('progress');p.max=100;p.value=progress(b);item.append(p,el('small',progress(b)+'% · '+(b.status||'Pendiente')));shelf.append(item);}if(!books.length)shelf.append(el('p','No hay libros para mostrar. Agrega un libro o conecta tu cuenta de Drive.','empty'));}
let activeBookEditor=null,backdropStart=null;
function modal(title){activeBookEditor?.cancelDrag?.();activeBookEditor=null;backdropStart=null;body.replaceChildren();body.append(btn('‹ Volver',()=>dialog.close()),el('h2',title));if(!dialog.open)dialog.showModal();}
function field(f,label,value,type='text',choices=null){const l=el('label',label);let i;if(choices){i=el('select');options(i,choices);i.value=value||choices[0];}else if(type==='textarea'){i=el('textarea');i.value=de(value);}else{i=el('input');i.type=type;if(type==='checkbox')i.checked=!!value;else i.value=de(value);if(type==='number'){i.min='0';i.step='any';}}l.append(i);f.append(l);return i;}
function section(title){const s=el('section','','section');s.append(el('h3',title));return s;}
function editBook(id,seed={}){if(busy){say('Espera a que termine la sincronización.');return;}const original=library.books.find(b=>b.syncId===id),b=structuredClone(original||{...seed,syncId:crypto.randomUUID(),library:$('library').value||library.libraries[0],status:'Pendiente',chapters:[],notes:[]});modal(original?'Ficha del libro':'Nuevo libro');
 const back=body.firstElementChild,heading=body.lastElementChild,header=el('div','','book-editor-header'),actions=el('div','','book-header-actions');
 heading.replaceWith(header);header.append(heading,actions);let saving=false,photoPending=false;
 const close=iconButton('','close',()=>requestSave(),'book-close');close.title='Guardar y cerrar';close.setAttribute('aria-label','Guardar y cerrar');actions.append(close);
 if(original){
  const trash=btn('',async()=>{
   if(busy||saving||!dialog.open||!header.isConnected)return;
   const current=library.books.find(v=>v.syncId===id);if(!current)return;
   if(!confirm('¿Eliminar definitivamente «'+current.title+'» de la librería '+current.library+'?\n\nSe eliminarán también sus notas, índice y progreso. El cambio se sincronizará con los demás dispositivos cuando Drive esté conectado.'))return;
   saving=true;trash.disabled=true;close.disabled=true;back.disabled=true;f.inert=true;
   const next=structuredClone(library);next.books=next.books.filter(v=>v.syncId!==id);
   try{await commit(next);dialog.close();}catch{saving=false;trash.disabled=false;close.disabled=false;back.disabled=false;f.inert=false;}
  },'book-delete danger');
  trash.title='Eliminar libro';trash.setAttribute('aria-label','Eliminar libro');const icon=el('span','','trash-icon');icon.setAttribute('aria-hidden','true');trash.append(icon);actions.prepend(trash);
 }
 body.append(cover(b));let img=body.lastChild;img.style.maxWidth='145px';const f=el('form');f.classList.add('book-editor');body.append(f);const fields={};const bibliographic=section('Datos del libro');bibliographic.classList.add('form-grid');const reading=section('Lectura');reading.classList.add('form-grid');const pricing=section('Precios');pricing.classList.add('form-grid');const sectionNav=el('div','','book-section-nav');sectionNav.setAttribute('aria-label','Secciones del libro');f.append(bibliographic,sectionNav,reading,pricing);for(const [key,name,type] of [['title','Título','text'],['author','Autor','text'],['isbn','ISBN','text'],['description','Sinopsis','textarea'],['publisher','Editorial','text'],['year','Año','text'],['genre','Género','text'],['language','Idioma','text'],['cover','URL de portada','url'],['pages','Páginas','number'],['page','Página actual','number'],['purchasePrice','Precio de compra','number'],['marketPrice','Valor de mercado','number']])fields[key]=field(['pages','page'].includes(key)?reading:['purchasePrice','marketPrice'].includes(key)?pricing:bibliographic,name,b[key],type);
 fields.library=field(bibliographic,'Librería',b.library,'text',library.libraries);fields.status=field(reading,'Estado',b.status,'text',['Pendiente','Leyendo','Terminado','Abandonado']);fields.purchasePriceCurrency=field(pricing,'Moneda de compra',b.purchasePriceCurrency,'text',['DOP','USD','EUR','GBP']);fields.marketPriceCurrency=field(pricing,'Moneda de mercado',b.marketPriceCurrency,'text',['DOP','USD','EUR','GBP']);fields.gift=field(pricing,'Regalo',b.gift,'checkbox');attachLinkEditor(bibliographic,b,null,()=>refreshLocations());fields.title.required=true;const baseline=Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.type==='checkbox'?i.checked:i.value]));
 const pic=field(bibliographic,'Portada desde cámara o galería','','file');pic.accept='image/*';pic.onchange=async()=>{if(!pic.files[0]||photoPending)return;photoPending=true;try{const bmp=await createImageBitmap(pic.files[0]);const c=document.createElement('canvas');c.height=Math.min(900,bmp.height);c.width=Math.round(bmp.width*c.height/bmp.height);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);b.coverData=c.toDataURL('image/jpeg',.85).split(',')[1];bmp.close();const preview=cover(b);preview.style.maxWidth='145px';img.replaceWith(preview);img=preview;}catch(e){alert('No se pudo abrir la foto: '+e.message);}finally{photoPending=false;}};
 coverPicker(bibliographic,fields,(url,data)=>{fields.cover.value=url;b.cover=url;if(data)b.coverData=data;else delete b.coverData;const preview=cover(b);preview.style.maxWidth='145px';img.replaceWith(preview);img=preview;});priceFinder(pricing,fields,b);
 const ch=section('Índice');f.append(ch);b.chapters=Array.isArray(b.chapters)?b.chapters:[];const list=el('div');const pendingRead=new Map(),chapterRows=new Map(),positionButtons=new Map();
 const searchBar=el('div','','index-search'),query=el('input'),clear=iconButton('','close',()=>{query.value='';filterChapters();query.focus();},'index-clear'),count=el('small','','index-search-count');
 query.type='search';query.placeholder='Buscar título en el índice…';query.setAttribute('aria-label','Buscar en el índice');query.oninput=()=>filterChapters();query.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};clear.title='Limpiar búsqueda';clear.setAttribute('aria-label','Limpiar búsqueda del índice');count.setAttribute('aria-live','polite');searchBar.append(actionIcon('search'),query,clear,count);
 const noResults=el('p','No se encontraron títulos.','muted index-empty');noResults.hidden=true;
 function filterChapters(){const q=fold(query.value);let visible=0;for(const [c,row] of chapterRows){row.hidden=!indexEntryMatches(c,q);if(!row.hidden)visible++;}count.textContent=visible+' de '+b.chapters.length+' entradas · '+b.chapters.filter(c=>c.read).length+' leídas';noResults.hidden=visible>0||!q;clear.disabled=!query.value;}
 ch.append(el('p','Al marcar una lectura puedes revisar otras coincidencias de esta librería. Solo se compartirán las entradas que confirmes al guardar. Desmarcar afecta solo a esta entrada.','muted'),btn('Revisar lecturas ya marcadas',()=>{const read=b.chapters.filter(c=>c.read);if(!read.length){alert('No hay entradas marcadas como leídas.');return;}reviewRead(read);}),searchBar,el('small','Arrastra el número de una entrada para cambiar su orden o púlsalo para elegir una posición.','index-order-hint'),list,noResults);
 function reviewRead(sources,onCancel=()=>{}){
  const draft={...b,author:fields.author.value,library:fields.library.value};
  const candidates=new Map(),rank={exact:0,bibliography:1,variant:2,similar:3},reasons={exact:'Mismo título',bibliography:'Misma obra bibliográfica',variant:'Variante de título',similar:'Título similar'};
  for(const c of sources)for(const hit of readingIndex.suggestions(draft,c)){
   if(hit.entry.read)continue;
   let row=candidates.get(hit.key);if(!row){row={...hit,sources:[],checked:false};candidates.set(hit.key,row);}
   row.sources.push(c);if(rank[hit.reason]<rank[row.reason])row.reason=hit.reason;
   if(pendingRead.has(c)?pendingRead.get(c).includes(hit.key):rank[hit.reason]<2)row.checked=true;
  }
  function accept(chosen){for(const c of sources)pendingRead.set(c,chosen.filter(x=>x.sources.includes(c)).map(x=>x.key));}
  const rows=[...candidates.values()].sort((a,b)=>rank[a.reason]-rank[b.reason]);
  if(!rows.length){accept([]);return;}
  const review=el('dialog','','reading-review');review.setAttribute('aria-label','Otras coincidencias');let finished=false;
  review.append(el('h2','Otras coincidencias'),el('p','Selecciona las entradas de otros libros que también leíste. Los títulos parecidos se dejan sin marcar para revisión.','muted'));
  const controls=el('div','','row review-actions'),items=el('div','','reading-review-list'),checks=[];
  for(const row of rows){const label=el('label','','reading-review-row'),ck=el('input');ck.type='checkbox';ck.checked=row.checked;const content=el('div');content.append(el('strong',row.entry.title),el('small',row.book.title+' · '+reasons[row.reason],'muted'));label.append(ck,content);items.append(label);checks.push({row,ck});}
  controls.append(btn('Seleccionar todas',()=>checks.forEach(x=>x.ck.checked=true)),btn('Quitar selección',()=>checks.forEach(x=>x.ck.checked=false)));review.append(controls,items);
  function finish(chosen){finished=true;accept(chosen);review.close();}
  const actions=el('div','','row review-actions');actions.append(btn('Marcar selección',()=>finish(checks.filter(x=>x.ck.checked).map(x=>x.row)),'primary'),btn(sources.length===1?'Solo esta entrada':'Solo estas lecturas',()=>finish([])),btn('Cancelar',()=>review.close()));review.append(actions);
  review.addEventListener('close',()=>{if(!finished)onCancel();review.remove();},{once:true});document.body.append(review);review.showModal();
 }
 const readingIndex=createLinkedReadingIndex(library),locationLabels=new Map();
 function updateLocation(c,label){
  const draft={...b,author:fields.author.value,library:fields.library.value};
  const found=readingIndex.otherBooks(draft,c);
  label.hidden=!found.length;
  label.textContent=found.length?'También en: '+found.map(x=>x.title).join(' · '):'';
 }
 function refreshLocations(){for(const [c,label] of locationLabels)updateLocation(c,label);}
 fields.author.addEventListener('change',refreshLocations);fields.library.addEventListener('change',refreshLocations);
 function updateIndexPositions(){
  b.chapters.forEach((c,i)=>{const button=positionButtons.get(c);if(!button)return;button.lastElementChild.textContent=String(i+1);button.title='Arrastra o pulsa para mover (posición '+(i+1)+')';button.setAttribute('aria-label','Mover entrada '+(i+1)+': '+c.title);button.disabled=b.chapters.length<2;});
 }
 function moveChapter(c,destination){
  if(!moveIndexEntry(b.chapters,c,destination))return false;
  const row=chapterRows.get(c),next=chapterRows.get(b.chapters[destination])||null;
  list.insertBefore(row,next);updateIndexPositions();filterChapters();return true;
 }
 let drag=null;
 function dragTarget(d){
  const bounds=dialog.getBoundingClientRect(),listBounds=list.getBoundingClientRect();
  if(d.x<bounds.left||d.x>bounds.right||d.y<Math.max(bounds.top,listBounds.top)||d.y>Math.min(bounds.bottom,listBounds.bottom))return null;
  let target=null,after=false;
  for(const c of b.chapters){
   if(c===d.entry)continue;const row=chapterRows.get(c);if(!row||row.hidden)continue;
   const r=row.getBoundingClientRect();target=c;after=d.y>r.top+r.height/2;
   if(d.y<=r.bottom)break;
  }
  return target?{target,after}:null;
 }
 function paintDrag(d){
  if(d.mark)d.mark.classList.remove('index-drop-before','index-drop-after');
  d.hit=dragTarget(d);d.mark=d.hit?chapterRows.get(d.hit.target):null;
  if(d.mark)d.mark.classList.add(d.hit.after?'index-drop-after':'index-drop-before');
  if(d.ghost){d.ghost.style.left=Math.min(d.x+12,Math.max(8,window.innerWidth-d.ghost.offsetWidth-8))+'px';d.ghost.style.top=Math.max(8,d.y-32)+'px';}
 }
 function dragFrame(){
  const d=drag;if(!d||!d.started)return;
  if(!dialog.open||!d.handle.isConnected){cancelIndexDrag();return;}
  const r=dialog.getBoundingClientRect(),edge=64;
  if(d.x>=r.left&&d.x<=r.right&&d.y>=r.top&&d.y<=r.bottom){
   const top=Math.max(r.top,header.getBoundingClientRect().bottom),bottomEdge=Math.min(r.bottom,bottom.getBoundingClientRect().top);
   const speed=d.y<top+edge?-Math.min(18,Math.max(0,(top+edge-d.y)/3)):d.y>bottomEdge-edge?Math.min(18,Math.max(0,(d.y-bottomEdge+edge)/3)):0;
   if(speed)dialog.scrollTop+=speed;
  }
  paintDrag(d);d.frame=requestAnimationFrame(dragFrame);
 }
 function finishIndexDrag(commit=false){
  const d=drag;if(!d)return false;
  drag=null;cancelAnimationFrame(d.frame);
  d.row.classList.remove('index-dragging');d.mark?.classList.remove('index-drop-before','index-drop-after');d.ghost?.remove();
  if(d.handle.hasPointerCapture?.(d.pointer))d.handle.releasePointerCapture(d.pointer);
  if(d.started){d.handle.dataset.suppressClick='true';if(commit&&d.hit){const destination=indexDropPosition(b.chapters,d.entry,d.hit.target,d.hit.after);if(destination!==null)moveChapter(d.entry,destination);}}
  return d.started;
 }
 function cancelIndexDrag(){return finishIndexDrag(false);}
 function bindIndexDrag(handle,c,row){
  handle.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||handle.disabled||drag)return;
   delete handle.dataset.suppressClick;drag={entry:c,row,handle,pointer:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,started:false,frame:0};
   handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove=e=>{
   const d=drag;if(!d||d.pointer!==e.pointerId||d.handle!==handle)return;d.x=e.clientX;d.y=e.clientY;
   if(!d.started&&Math.hypot(d.x-d.startX,d.y-d.startY)>=7){d.started=true;row.classList.add('index-dragging');d.ghost=el('div',c.title,'index-drag-ghost');dialog.append(d.ghost);dragFrame();}
   if(d.started)e.preventDefault();
  };
  handle.onpointerup=e=>{if(drag?.pointer!==e.pointerId||drag.handle!==handle)return;drag.x=e.clientX;drag.y=e.clientY;if(drag.started){paintDrag(drag);e.preventDefault();}finishIndexDrag(true);};
  handle.onpointercancel=e=>{if(drag?.pointer===e.pointerId&&drag.handle===handle)cancelIndexDrag();};
  handle.onlostpointercapture=e=>{if(drag?.pointer===e.pointerId&&drag.handle===handle)cancelIndexDrag();};
  handle.onclick=e=>{if(handle.dataset.suppressClick&&e.detail!==0){delete handle.dataset.suppressClick;return;}delete handle.dataset.suppressClick;indexMoveDialog(c);};
 }
  function indexMoveDialog(c){
  const current=b.chapters.indexOf(c)+1,total=b.chapters.length;
  if(current<1||total<2||document.querySelector('.index-move-dialog[open]'))return;
  const move=el('dialog','','index-move-dialog');move.setAttribute('aria-label','Mover entrada del índice');
  const form=el('form');move.append(el('h2','Mover entrada'),el('p',c.title,'index-move-title'),el('p','Posición actual: '+current+' de '+total,'muted'),form);
  const position=field(form,'Nueva posición (1–'+total+')',current,'number');position.min='1';position.max=String(total);position.step='1';position.required=true;position.inputMode='numeric';
  const shortcuts=el('div','','index-move-actions');
  let moved=false;
  function apply(destination){
   if(!Number.isInteger(destination)||destination<1||destination>b.chapters.length||!b.chapters.includes(c))return;
   moved=moveChapter(c,destination);
   move.close();
  }
  shortcuts.append(btn('Al principio',()=>apply(1)),btn('Al final',()=>apply(b.chapters.length)));form.append(shortcuts);
  const actions=el('div','','index-move-actions'),submit=el('button','Mover','primary');submit.type='submit';actions.append(btn('Cancelar',()=>move.close()),submit);form.append(actions);
  form.onsubmit=event=>{event.preventDefault();apply(position.valueAsNumber);};
  move.addEventListener('close',()=>{move.remove();const button=positionButtons.get(c);if(moved&&button?.isConnected){button.focus({preventScroll:true});chapterRows.get(c)?.scrollIntoView({block:'nearest'});}},{once:true});
  document.body.append(move);move.showModal();position.focus();
 }
 function chapters(){
  list.replaceChildren();locationLabels.clear();chapterRows.clear();positionButtons.clear();
  b.chapters.forEach(c=>{
   const r=el('div','','row entry index-entry'),ck=el('input');ck.type='checkbox';ck.checked=!!c.read;ck.setAttribute('aria-label','Leído');ck.onchange=()=>{c.read=ck.checked;if(c.read)reviewRead([c],()=>{c.read=false;ck.checked=false;filterChapters();});else pendingRead.delete(c);filterChapters();};
   const input=el('input');input.value=c.title||'';input.oninput=()=>c.title=input.value;
   const position=iconButton('','reorder',()=>indexMoveDialog(c),'index-position');positionButtons.set(c,position);bindIndexDrag(position,c,r);
   const remove=btn('✕',()=>{const i=b.chapters.indexOf(c);if(i<0)return;b.chapters.splice(i,1);pendingRead.delete(c);chapters();},'danger');remove.setAttribute('aria-label','Quitar entrada del índice');
   r.append(position,ck,input,remove);
   const label=el('small','','index-locations');locationLabels.set(c,label);input.addEventListener('change',()=>{updateLocation(c,label);filterChapters();updateIndexPositions();});attachLinkEditor(r,b,c,()=>{updateLocation(c,label);filterChapters();});r.append(label);updateLocation(c,label);chapterRows.set(c,r);list.append(r);
  });updateIndexPositions();filterChapters();
 }

 chapters();const batch=el('textarea');batch.placeholder='Pega títulos: uno por línea';ch.append(batch,btn('Agregar entradas',()=>{b.chapters=addIndexEntries(b.chapters,batch.value.split(/\r?\n/));batch.value='';chapters();}),btn('Borrar índice',()=>{if(confirm('¿Borrar todo el índice al guardar?')){b.chapters=[];chapters();}},'danger'));
 indexImporter(ch,fields,batch);
 const ns=section('Notas');f.append(ns);b.notes=Array.isArray(b.notes)?b.notes:[];const nl=el('div');ns.append(nl);function notes(){nl.replaceChildren();b.notes.forEach((raw,i)=>{const n=typeof raw==='string'?{text:raw,category:'General'}:raw;const r=el('div','','entry');const t=el('textarea');t.value=n.text||'';t.style.width='100%';t.oninput=()=>{n.text=t.value;b.notes[i]=n;};r.append(el('small',n.category||'General'),t,btn('Eliminar nota',()=>{b.notes.splice(i,1);notes();},'danger'));nl.append(r);});}notes();ns.append(btn('＋ Nota',()=>{b.notes.push({text:'',category:'General',page:Number(fields.page.value)||0});notes();}));
 // Keep the same form controls mounted so collapsing or filtering never discards draft edits.
 const panels=[[reading,'Lectura','reading'],[pricing,'Precios','prices'],[ch,'Índice','index'],[ns,'Notas','notes']];
 let expanded=null;const toggles=new Map();
 function showPanel(panel){expanded=panel;for(const [p,t] of toggles){p.hidden=p!==panel;t.setAttribute('aria-expanded',String(p===panel));}}
 for(const [panel,label,icon] of panels){panel.id='book-panel-'+icon;panel.classList.add('book-fold-panel');const toggle=iconButton(label,icon,()=>showPanel(expanded===panel?null:panel),'book-section-toggle');toggle.append(actionIcon('chevron'));toggle.setAttribute('aria-controls',panel.id);toggles.set(panel,toggle);sectionNav.append(toggle);}
 showPanel(null);
 let handlingInvalid=false;f.addEventListener('invalid',e=>{if(handlingInvalid)return;handlingInvalid=true;queueMicrotask(()=>handlingInvalid=false);const panel=panels.find(([p])=>p.contains(e.target))?.[0];if(panel)showPanel(panel);},true);
 const initialDraft=structuredClone(b);
 const save=el('button','Guardar y cerrar','primary');save.type='submit';const bottom=el('div','','sticky');bottom.append(save);f.append(bottom);
 function dirty(){return !eq(initialDraft,b)||Object.entries(fields).some(([k,i])=>(i.type==='checkbox'?i.checked:i.value)!==baseline[k])||[...pendingRead.values()].some(keys=>keys.length);}
 function requestSave(){if(drag?.started)return;if(!saving&&dialog.open&&f.isConnected&&!document.querySelector('.reading-review[open],.index-move-dialog[open]'))f.requestSubmit();}
 activeBookEditor={save:requestSave,cancelDrag:cancelIndexDrag};
 back.onclick=()=>{if(saving)return;if((dirty()||batch.value.trim()||photoPending)&&!confirm('¿Volver sin guardar los cambios de esta ficha?'))return;dialog.close();};
 f.onsubmit=async event=>{
  event.preventDefault();if(saving)return;
  if(busy){alert('Espera a que termine la sincronización y vuelve a guardar.');return;}
  if(photoPending||bibliographic.querySelector('.cover-gallery button:disabled')){alert('Espera a que termine de cargar la portada.');return;}
  if(ch.querySelector('[aria-busy=true]')){showPanel(ch);alert('Espera a que termine el reconocimiento del índice.');return;}
  if(batch.value.trim()){showPanel(ch);alert('Hay títulos pendientes de agregar al índice. Agrega las entradas o vacía el cuadro antes de guardar.');batch.focus();return;}
  if(!fields.title.value.trim()){fields.title.focus();alert('Escribe el título del libro.');return;}
  if(original&&!dirty()){dialog.close();return;}
  const edited=structuredClone(b);
  for(const [k,i] of Object.entries(fields)){const value=i.type==='checkbox'?i.checked:i.value;if(!original||value!==baseline[k])edited[k]=value;}
  if(edited.gift)edited.purchasePrice='0';
  if(original&&(fields.marketPrice.value!==baseline.marketPrice||fields.marketPriceCurrency.value!==baseline.marketPriceCurrency)&&edited.marketSource===original.marketSource){edited.marketSource='Manual';edited.marketDate=new Date().toISOString().slice(0,10);}
  const next=structuredClone(library),i=next.books.findIndex(v=>v.syncId===edited.syncId);
  if(i<0)next.books.push(edited);else next.books[i]=edited;
  const reviews=[];for(const [idx,c] of b.chapters.entries())if(pendingRead.has(c)&&c.read)reviews.push({source:edited.chapters[idx],keys:pendingRead.get(c)});
  const {stale,shared}=applyReviewedReads(next,edited,reviews);
  if(stale){showPanel(ch);alert('Las coincidencias cambiaron. Pulsa Revisar lecturas ya marcadas y confirma de nuevo antes de guardar.');return;}
  if(same(next,library)){dialog.close();return;}
  saving=true;save.disabled=true;close.disabled=true;back.disabled=true;const trash=actions.querySelector('.book-delete');if(trash)trash.disabled=true;f.inert=true;
  try{await commit(next);dialog.close();if(shared)say(pendingText('Guardado · leído también en '+shared+' entrada(s) de '+edited.library));}
  catch{}finally{saving=false;save.disabled=false;close.disabled=false;back.disabled=false;if(trash)trash.disabled=false;f.inert=false;}
 };
}
function download(){const url=URL.createObjectURL(new Blob([JSON.stringify(library)],{type:'application/json'}));const a=el('a');a.href=url;a.download='biblio-respaldo-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function tabStorage(){try{return window.sessionStorage;}catch{return null;}}
function pendingText(message){return message+(state&&!same(library,state.base)?' · cambios pendientes':'');}
function clearAuth(){if(privateMode)privateEnabled=false;session=null;clearSession(tabStorage());}
function sessionValid(){if(privateMode)return privateEnabled;if(liveSession(session,clientId))return true;if(session)clearAuth();return false;}
function syncButton(){const valid=sessionValid();$('sync').disabled=busy||authPending;$('sync').textContent=authPending?'Autorizando…':valid?'☁ Sincronizar':state?'☁ Renovar acceso':'☁ Conectar Drive';}
function schedule(delay=2500){
 clearTimeout(autoTimer);
 if(!auto||busy||authPending||blocked)return;
 const had=!!session;if(!sessionValid()){syncButton();if(had)say(pendingText('Autorización vencida · renueva el acceso'));return;}
 if(navigator.onLine===false){say(pendingText('Sin conexión · se reintentará al volver'));return;}
 autoTimer=setTimeout(()=>{if(!dialog.open&&!document.hidden)syncNow();},Math.max(delay,retryAt-Date.now()));
}
async function syncNow(force=false){
 if(busy||authPending)return;
 if(!sessionValid()){syncButton();say(pendingText(state?'Autorización vencida · renueva el acceso':'Conecta Drive'));return;}
 if(navigator.onLine===false){say(pendingText('Sin conexión · se reintentará al volver'));return;}
 const accessToken=session?.token;clearTimeout(autoTimer);busy=true;syncButton();say('Sincronizando…');let nextDelay=null;
 try{
  const result=await (privateMode?new ScriptDrive():new Drive(accessToken)).sync(library,state,force);
  const next=normalize(result.library);
  // Avoid incrementing the local revision on every unchanged periodic poll.
  if(!same(library,next)||!state||state.account!==result.state.account||!same(state.base,result.state.base))await persist(next,result.state);
  render();retries=0;retryAt=0;blocked=false;
  say('Sincronizado · '+new Date().toLocaleTimeString('es-DO',{hour:'2-digit',minute:'2-digit'}));
 }catch(e){
  const kind=failureType(e);
  if(kind==='expired'||kind==='account'){clearAuth();blocked=false;retries=0;retryAt=0;say(pendingText(kind==='account'?'La cuenta no coincide · conecta la cuenta original':'Autorización vencida · renueva el acceso'));}
  else if(kind==='retry'&&!force){retries++;nextDelay=retryDelay(retries);retryAt=Date.now()+nextDelay;say(pendingText('Conexión temporalmente interrumpida · reintentando automáticamente'));}
  else{blocked=true;say(pendingText(e.message||'No se pudo sincronizar'));}
 }finally{busy=false;syncButton();if(nextDelay!==null)schedule(nextDelay);}
}
function connect(force=false){
 if(busy||authPending)return;
 blocked=false;retries=0;retryAt=0;
 if(privateMode){privateEnabled=true;syncNow(force);return;}
 if(sessionValid()){syncNow(force);return;}
 if(!clientId){tools();say('Configura el ID de cliente web de Google.');return;}
 if(!window.google?.accounts?.oauth2){say('Google no está disponible. Revisa la conexión.');return;}
 authPending=true;const generation=++authGeneration;syncButton();say('Autorizando con Google…');
 let authTimeout;const fail=message=>{if(generation!==authGeneration)return;clearTimeout(authTimeout);authGeneration++;authPending=false;syncButton();say(pendingText(message));};
 authTimeout=setTimeout(()=>fail('La autorización no terminó. Puedes intentarlo de nuevo.'),180000);
 try{
  const tc=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/drive.file',callback:r=>{
   if(generation!==authGeneration)return;
   clearTimeout(authTimeout);authPending=false;
   if(r.error){fail('Google: '+r.error);return;}
   if(!google.accounts.oauth2.hasGrantedAllScopes(r,'https://www.googleapis.com/auth/drive.file')){fail('Google no concedió acceso a Drive.');return;}
   session=fromGoogle(r,clientId);
   if(!session){fail('Google no devolvió una autorización válida. Intenta de nuevo.');return;}
   authGeneration++;rememberSession(tabStorage(),session);syncButton();syncNow(force);
  },error_callback:e=>fail('Google: '+(e.type==='popup_failed_to_open'?'permite la ventana emergente':e.type==='popup_closed'?'autorización cancelada':e.type||'autorización cancelada'))});
  // Google requires a user gesture for token renewal. Do not invoke this via timers.
  tc.requestAccessToken({prompt:''});
 }catch(e){fail(e.message);}
}
function privateTools(){modal('Herramientas');const f=section('Drive · conexión privada');f.append(el('p','Google Apps Script gestiona la autorización en el servidor. Si Google requiere autorización de nuevo, abre otra vez la URL privada.','muted'),btn(auto?'Pausar sincronización automática':'Activar sincronización automática',()=>{auto=!auto;localStorage.setItem('biblio-auto',String(auto));if(auto){privateEnabled=true;blocked=false;schedule();}else clearTimeout(autoTimer);privateTools();}),btn('Sincronizar ahora',()=>{dialog.close();connect();}),btn('Exportar respaldo JSON',download),btn('Importar respaldo JSON',()=>{$('import').click();}),btn('Administrar librerías',librariesDialog));if(state)f.append(btn('Resolver conflicto: publicar mi copia',()=>{if(confirm('Exporta y revisa las otras versiones primero. ¿Publicar tu copia local?')){dialog.close();connect(true);}},'danger'));body.append(f);}
function tools(){if(privateMode&&!busy){privateTools();return;}if(busy){say('Espera a que termine la sincronización.');return;}modal('Herramientas');const f=el('div','','section');f.append(el('h3','Google Drive'));const c=field(f,'ID de cliente OAuth web',clientId);c.placeholder='…apps.googleusercontent.com';f.append(btn('Guardar configuración',()=>{if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(c.value.trim())){alert('Introduce un ID de cliente OAuth web válido.');return;}if(clientId!==c.value.trim()){authGeneration++;authPending=false;clearAuth();clearTimeout(autoTimer);blocked=false;retryAt=0;retries=0;}clientId=c.value.trim();localStorage.setItem('biblio-client',clientId);syncButton();dialog.close();say('Configurado. Pulsa Conectar Drive.');}),btn(auto?'Pausar sincronización automática':'Activar sincronización automática',()=>{auto=!auto;localStorage.setItem('biblio-auto',String(auto));tools();if(auto){blocked=false;schedule();}else clearTimeout(autoTimer);}),btn('Desconectar sesión',()=>{authGeneration++;authPending=false;clearAuth();clearTimeout(autoTimer);blocked=false;retryAt=0;retries=0;syncButton();say(pendingText('Sesión desconectada'));dialog.close();}));if(state)f.append(btn('Resolver conflicto: publicar mi copia',()=>{if(confirm('La copia local se publicará como versión principal. Exporta y revisa las otras versiones primero. ¿Continuar?')){dialog.close();connect(true);}},'danger'));body.append(f);const l=section('Librerías y respaldos');const n=field(l,'Nueva librería','');l.append(btn('Crear librería',async()=>{const name=n.value.trim();if(name&&!library.libraries.includes(name)){const next=structuredClone(library);next.libraries.push(name);try{await commit(next);dialog.close();}catch{}}}),btn('Exportar respaldo JSON',download),btn('Importar respaldo JSON',()=>{$('import').click();}));l.append(btn('Administrar librerías',librariesDialog));body.append(l);}
async function print(){const p=$('printList');p.replaceChildren(el('h2','Biblio · Colección filtrada'));for(const b of filtered()){const row=el('article');const src=image(b);if(src){const i=el('img');i.src=src;i.alt='Portada';row.append(i);}const t=el('div');t.append(el('h3',b.title),el('p',[b.author,b.library,b.genre,b.publisher,b.year,b.isbn].filter(Boolean).join(' · ')),el('p',b.description||''),el('p',(b.status||'Pendiente')+' · '+progress(b)+'%'),el('p',[de(b.purchasePrice).trim()?'Compra: '+(b.gift?'Regalo':(b.purchasePriceCurrency||'DOP')+' '+b.purchasePrice):'',de(b.marketPrice).trim()?'Mercado: '+(b.marketPriceCurrency||'DOP')+' '+b.marketPrice:''].filter(Boolean).join(' · ')));row.append(t);p.append(row);}await Promise.race([Promise.allSettled([...p.querySelectorAll('img')].map(i=>i.decode())),new Promise(r=>setTimeout(r,5000))]);window.print();}
function authorNames(){
 const all=new Map();
 for(const b of library.books)for(const n of [...names(b.author),b.authorWorkAuthor,...(b.chapters||[]).filter(c=>c.workState!=='chapter').map(c=>c.workAuthor)].filter(Boolean)){const [key,p]=profileFor(library,n);all.set(key,p.name||n);}
 return [...all.values()].sort((a,b)=>a.localeCompare(b,'es'));
}
function authorSummary(n){const [,p]=profileFor(library,n);const list=works(p),map=ownershipMap(library,n,list);return {p,list,rows:list.map(w=>({w,locations:map.get(w)||[]}))};}
function authors(){
 if(busy)return;modal('Autores');const search=field(body,'Buscar autor','');body.append(btn('PDF de todos los autores',()=>authorPrint(authorNames()),'primary'));const grid=el('div');body.append(grid);
 function show(){grid.replaceChildren();for(const n of authorNames().filter(n=>fold(n).includes(fold(search.value)))){const {p,rows}=authorSummary(n),count=rows.filter(r=>r.locations.length).length;const card=btn('',()=>author(n),'authorcard');card.append(cover({title:n.slice(0,2),coverData:p.portraitData,cover:p.portraitUrl}));const d=el('div');d.append(el('strong',n),el('span',library.books.filter(b=>belongs(b,n,library)).length+' libros físicos · '+(rows.length?count+' de '+rows.length+' obras':'Sin bibliografía guardada')));card.append(d);grid.append(card);}if(!grid.children.length)grid.append(el('p','No hay autores registrados.','muted'));}
 search.oninput=show;show();
}
async function saveProfile(n,change){const next=structuredClone(library),[key,old]=profileFor(next,n);next.authorData.profiles??={};const p={...old,name:old.name||n};change(p);if(p.bibliographyRecords!==old.bibliographyRecords&&Array.isArray(p.records))p.records=p.records.filter(r=>r.source!=='Manual');Object.defineProperty(next.authorData.profiles,key,{value:p,enumerable:true,configurable:true,writable:true});await commit(next);author(n);}
// Native disclosure controls remain keyboard accessible and start closed.
function authorDisclosure(label,count,icon){
 const panel=el('details','','author-disclosure'),summary=el('summary'),heading=el('span',label,'author-disclosure-title'),quantity=el('span',String(count),'author-disclosure-count'),chevron=actionIcon('chevron');
 summary.append(actionIcon(icon),heading,quantity,chevron);panel.append(summary);
 const content=el('div','','author-disclosure-content');panel.append(content);return {panel,content,quantity};
}
async function deleteAuthorBibliography(n,button){
 if(busy||button.disabled)return;
 if(!confirm('¿Borrar la bibliografía completa de '+n+'?\n\nSe retirarán las obras, equivalencias y datos de importación. Tus libros, índices, notas, progreso y vínculos guardados se conservarán. Podrás importar o pegar una nueva lista.'))return;
 button.disabled=true;try{await saveProfile(n,clearAuthorBibliography);}catch{button.disabled=false;}
}
function author(n){
 modal(n);const {p,list,rows}=authorSummary(n);const hero=el('div','','author-head');hero.append(cover({title:n.slice(0,2),coverData:p.portraitData,cover:p.portraitUrl}));const details=el('div');details.append(el('p',p.authorBio||'Sin descripción registrada.','muted'),el('strong',rows.filter(r=>r.locations.length).length+' de '+rows.length+' obras de la bibliografía'));hero.append(details);body.append(hero);
 const controls=el('div','','row author-controls');controls.append(btn('‹ Autores',authors),btn('PDF',()=>authorPrint([n])),btn('Editar perfil',()=>editAuthorProfile(n,p)),btn('Importar bibliografía',()=>importAuthorCatalog(n,p),'primary'),btn('Agregar obras por lote',()=>editBibliography(n,p)));
 const clear=btn('Borrar bibliografía',()=>deleteAuthorBibliography(n,clear),'danger author-clear');clear.disabled=!list.length&&!Object.keys(p).some(k=>k.startsWith('bibliography')&&k!=='bibliographyRecords'||['records','works','titleAliases','bibliographyRecords'].includes(k)&&Array.isArray(p[k])&&p[k].length);controls.append(clear);body.append(controls);
 const books=library.books.filter(b=>belongs(b,n,library)),own=authorDisclosure('Libros e índices',books.length+' libros','reading');
 for(const b of books){const group=authorDisclosure(b.title,(b.chapters||[]).length+' entradas','index');group.panel.classList.add('author-book-disclosure');group.content.append(btn('Abrir ficha del libro',()=>editBook(b.syncId)));for(const c of b.chapters||[])group.content.append(el('div',c.title,'entry'));if(!b.chapters?.length)group.content.append(el('p','Sin índice registrado.','muted'));own.content.append(group.panel);}
 if(!books.length)own.content.append(el('p','Sin libros registrados.','muted'));body.append(own.panel);
 const unresolved=authorDisclosure('Vínculos guardados fuera de la bibliografía',0,'index');let unresolvedCount=0;
 const located=new Map();for(const r of rows)for(const x of r.locations){if(!located.has(x.book))located.set(x.book,new Set());located.get(x.book).add(x.index);}
 for(const b of library.books){const linked=(a)=>a?belongs({author:a},n,library):belongs(b,n,library);if((b.authorWorkRef||b.authorWorkTitle)&&linked(b.authorWorkAuthor)&&!located.get(b)?.has(undefined)){unresolved.content.append(el('p',(b.authorWorkTitle||b.title)+' · '+b.title));unresolvedCount++;}
 for(const [i,c] of (b.chapters||[]).entries())if(c.workState!=='chapter'&&(c.workState==='work'||c.workRef||c.workTitle)&&linked(c.workAuthor)&&!located.get(b)?.has(i)){unresolved.content.append(el('p',(c.workTitle||c.title)+' · '+b.title));unresolvedCount++;}}
 if(unresolvedCount){unresolved.quantity.textContent=String(unresolvedCount);unresolved.content.append(el('small','El vínculo está guardado. Revisa la bibliografía si deseas asociarlo a una obra de su lista.'));body.append(unresolved.panel);}
 for(const [label,flag] of [['Tengo',true],['No encontradas en mi colección',false]]){
  const found=rows.filter(r=>!!r.locations.length===flag),group=authorDisclosure(label,found.length+' obras',flag?'reading':'index'),s=group.content;s.classList.add('worklist');
  for(const {w,locations} of found){const row=el('div','','entry');row.append(el('strong',w.title,flag?'owned':'missing'),btn(locations.length?'Gestionar vínculo':'Enlazar',()=>linkFromAuthor(n,w)),btn('✎',()=>editWork(n,w)),btn('🗑',async()=>{if(!confirm('¿Retirar esta obra de la bibliografía? No se borrarán libros ni índices.'))return;try{await saveProfile(n,p=>{p.bibliographyRecords=[...works(p).filter(x=>x.id!==w.id),...(p.bibliographyRecords||[]).filter(x=>x.collection)];});}catch{}},'danger'));if(locations.length)row.append(el('small',locations.map(x=>x.book.title+(x.index===undefined?'':' · '+x.book.chapters[x.index].title)).join(' / ')));s.append(row);}
  if(!found.length)s.append(el('p',list.length?'Sin obras en esta sección.':'Agrega una bibliografía para comparar.','muted'));body.append(group.panel);
 }
}
function importAuthorCatalog(n,p){
 if(busy)return;modal('Importar bibliografía · '+n);const search=field(body,'Nombre del autor',n),status=el('p','','muted'),choices=el('div'),results=el('div');body.append(status,choices,results);let active=0;
 const run=btn('Identificar autor',async()=>{const turn=++active;choices.replaceChildren();results.replaceChildren();status.textContent='Buscando identidades…';run.disabled=true;try{const list=await identities(search.value);if(turn!==active||!choices.isConnected)return;status.textContent=list.length?'Confirma la identidad del autor.':'Sin identidades encontradas. Prueba el nombre completo.';for(const item of list){const c=el('div','','result identity');const t=el('div');t.append(el('strong',item.name),el('p',item.description,'muted'),sourceLink('Ver identidad en Wikidata','https://www.wikidata.org/wiki/'+item.id));c.append(t,btn('Seleccionar',()=>load(item),'primary'));choices.append(c);}}catch(e){status.textContent=e.message;}finally{run.disabled=false;}},'primary');body.insertBefore(run,status);
 async function load(person){
  const turn=++active;choices.replaceChildren();results.replaceChildren();status.textContent='Consultando bibliografía española…';let records=[],page=null,offset=0,more=false,requesting=false;
  const checked=new Set();let fetchedProfile=false;
  const panel=el('div');results.append(panel);
  try{page=await spanishPage(person.id);if(page&&results.isConnected){const head=section(page.title);head.append(el('p',page.bio||'Sin descripción disponible'),sourceLink('Perfil en Wikipedia',page.url));if(page.portrait?.startsWith('https://upload.wikimedia.org/')){const im=el('img');im.src=page.portrait;im.alt='Retrato del autor';im.className='portrait-preview';head.prepend(im);}panel.append(head);const saveBio=btn('Guardar perfil del autor',async()=>{try{let portraitData='';if(page.portrait?.startsWith('https://upload.wikimedia.org/'))try{const res=await fetch(page.portrait,{credentials:'omit'});if(res.ok){const blob=await res.blob();if(blob.type.startsWith('image/')&&blob.size<8000000){const c=await pictureCanvas(blob,600);portraitData=c.toDataURL('image/jpeg',.82).split(',')[1];}}}catch{}await saveProfile(n,x=>{x.wdAuthor=person.id;if(page.bio)x.authorBio=page.bio;x.authorBioSource=page.url;x.authorBioName=page.title;x.authorBioFile=page.file?'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(page.file):'';if(portraitData)x.portraitData=portraitData;else if(page.portrait?.startsWith('https://upload.wikimedia.org/'))x.portraitUrl=page.portrait;x.authorBioDate=new Date().toISOString().slice(0,10);});}catch(e){status.textContent=e.message;}});panel.append(saveBio);records=await spanishWorks(page);}}catch(e){status.textContent='No se pudo obtener la página española; se intentará Wikidata.';}
  if(turn!==active||!panel.isConnected)return;
  const rows=el('div','','selection-list bibliography-results'),query=field(panel,'Filtrar títulos encontrados','');const stats=el('p','','muted');panel.append(stats,rows);
  function show(){rows.replaceChildren();stats.textContent=checked.size+' seleccionadas de '+records.length+' obras · La lista puede ser incompleta.';for(const w of records.filter(x=>fold(x.title).includes(fold(query.value)))){const label=el('label','','checkrow'),ck=el('input');ck.type='checkbox';ck.checked=checked.has(w.id);ck.onchange=()=>{ck.checked?checked.add(w.id):checked.delete(w.id);stats.textContent=checked.size+' seleccionadas de '+records.length+' obras';};const d=el('div');d.append(el('strong',w.title),el('small',[w.year,w.source,w.titleLanguage==='es'||w.titleLanguage==='source-es'?'Español':'Título original / otro idioma'].filter(Boolean).join(' · '),'muted'));label.append(ck,d);rows.append(label);}}
  function append(items){const oldIds=new Set(records.map(x=>x.id));for(const w of items){if(oldIds.has(w.id))continue;oldIds.add(w.id);records.push(w);checked.add(w.id);}show();}
  const initial=records;records=[];append(initial);
  const extra=btn('Consultar más obras en Wikidata',async()=>{if(requesting)return;requesting=true;extra.disabled=true;status.textContent='Consultando obras originales (no ediciones)…';try{const r=await wikidataWorks(person.id,offset);if(turn!==active||!panel.isConnected)return;offset+=100;more=r.more;append(r.records);status.textContent=r.records.length?'Resultados de Wikidata · revisa los títulos antes de guardar.':'No se encontraron más obras.';extra.textContent=more?'Cargar siguiente página de Wikidata':'Wikidata · consulta completada';}catch(e){status.textContent='Wikidata no respondió: '+e.message+'. Puedes conservar o pegar títulos manualmente.';}finally{requesting=false;extra.disabled=offset>0&&!more;}});
  panel.append(extra,btn('Seleccionar todas',()=>{for(const w of records)checked.add(w.id);show();}),btn('Quitar selección',()=>{checked.clear();show();}),btn('Importar selección',async()=>{const chosen=records.filter(w=>checked.has(w.id));if(!chosen.length){alert('Selecciona las obras.');return;}try{await saveProfile(n,x=>{x.bibliographyRecords=mergeBibliography(x,chosen);x.wdAuthor=person.id;x.bibliographyIdentity=person.id;x.bibliographySourceUrl=page?.url||'https://www.wikidata.org/wiki/'+person.id;x.bibliographyDate=new Date().toISOString().slice(0,10);});}catch(e){status.textContent=e.message;}},'primary'),btn('Pegar lista manualmente',()=>editBibliography(n,p)));query.oninput=show;status.textContent=records.length?'Bibliografía encontrada en español. Comprueba y selecciona las obras.':'No se reconoció una bibliografía española estructurada.';
  if(!records.length)await extra.onclick();
 }
 body.append(btn('Volver al perfil',()=>author(n)));run.click();
}
function editAuthorProfile(n,p){modal('Perfil · '+n);const bio=field(body,'Descripción',p.authorBio,'textarea');const pic=field(body,'Fotografía','','file');pic.accept='image/*';body.append(btn('Guardar perfil',async()=>{try{let data=p.portraitData;if(pic.files[0]){const bmp=await createImageBitmap(pic.files[0]);const c=document.createElement('canvas');c.height=Math.min(600,bmp.height);c.width=Math.max(1,Math.round(bmp.width*c.height/bmp.height));c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);data=c.toDataURL('image/jpeg',.82).split(',')[1];bmp.close();}await saveProfile(n,p=>{p.authorBio=bio.value;if(data)p.portraitData=data;});}catch(e){alert(e.message);}},'primary'),btn('Cancelar',()=>author(n)));}
function editBibliography(n,p){
 modal('Agregar obras por lote · '+n);
 body.append(el('p','Pega una lista de títulos, uno por línea. Se omitirán los títulos repetidos y se conservará la bibliografía existente.','muted'));
 const source=el('a','Consultar bibliografía en Wikipedia (español)');source.href='https://es.wikipedia.org/w/index.php?search='+encodeURIComponent(n+' bibliografía');source.target='_blank';source.rel='noopener noreferrer';body.append(source);
 const box=section('Bibliografía por lote'),input=field(box,'Títulos de obras','','textarea');input.classList.add('bibliography-batch-input');input.placeholder='Un título por línea';input.rows=10;
 const stats=el('p','','muted');stats.setAttribute('aria-live','polite');const add=btn('Agregar obras',async()=>{
  if(busy||add.disabled)return;const current=profileFor(library,n)[1],result=manualBibliographyBatch(current,input.value);if(!result.records.length){refresh();return;}
  add.disabled=true;try{await saveProfile(n,p=>appendManualBibliography(p,input.value));}catch{refresh();}
 },'primary');
 function refresh(){const result=manualBibliographyBatch(profileFor(library,n)[1],input.value);stats.textContent=result.records.length+' obras nuevas · '+result.duplicates+' repetidas omitidas';add.disabled=!result.records.length;add.textContent=result.records.length?'Agregar '+result.records.length+' obras':'Agregar obras';}
 input.oninput=refresh;refresh();box.append(stats,add,btn('Cancelar',()=>author(n)));body.append(box);
}
function editWork(n,w){modal('Editar obra');const t=field(body,'Título',w.title),o=field(body,'Título original',w.original),a=field(body,'Otros títulos (uno por línea)',(w.aliases||[]).join('\n'),'textarea');body.append(btn('Guardar',async()=>{if(!t.value.trim())return;try{await saveProfile(n,p=>{p.bibliographyRecords=[...works(p).map(x=>x.id===w.id?{...x,title:t.value.trim(),original:o.value.trim(),aliases:batch(a.value)}:x),...(p.bibliographyRecords||[]).filter(x=>x.collection)];});}catch{}},'primary'),btn('Cancelar',()=>author(n)));}
function linkFromAuthor(n,w){
 modal('Enlazar · '+w.title);const search=field(body,'Buscar libro o índice','');const list=el('div');body.append(list);function refresh(){list.replaceChildren();for(const b of library.books){const q=fold(search.value);const chapters=(b.chapters||[]).map((c,i)=>({c,i})).filter(({c})=>fold(c.title).includes(q));if(!fold(b.title).includes(q)&&!chapters.length)continue;const s=section(b.title+' · '+b.library);const link=async i=>{if(!confirm('¿Enlazar '+w.title+' a '+(i===undefined?b.title:b.chapters[i].title)+'?'))return;const next=structuredClone(library),fresh=next.books.find(x=>x.syncId===b.syncId);if(!fresh)return;applyLink(fresh,i===undefined?null:fresh.chapters[i],n,w);try{await commit(next);author(n);}catch{}};s.append(btn('Enlazar libro completo',()=>link()));for(const {c,i} of chapters)s.append(btn('Índice: '+c.title,()=>link(i)));list.append(s);}}search.oninput=refresh;body.append(btn('Cancelar',()=>author(n)));refresh();
}
function attachLinkEditor(parent,b,c=null,onChange=()=>{}){
 const current=el('small',c?c.workTitle||'Sin enlace':b.authorWorkTitle||'Sin enlace','muted');const picker=el('details');picker.append(el('summary',c?'Enlace de obra':'Enlace bibliográfico del libro'),current);const authors=authorNames();const choice=field(picker,'Autor','','text',['',...authors]);const titles=field(picker,'Obra','','text',['']);let available=[];choice.onchange=()=>{available=works(profileFor(library,choice.value)[1]);titles.replaceChildren();const blank=el('option','Selecciona obra');blank.value='';titles.append(blank);available.forEach((w,i)=>{const o=el('option',w.title);o.value=String(i);titles.append(o);});};picker.append(btn('Enlazar',()=>{if(titles.value==='')return;const w=available[Number(titles.value)];if(!w)return;applyLink(b,c,choice.value,w);current.textContent=w.title;onChange();}),btn('Quitar enlace',()=>{for(const k of c?['workRef','workAuthor','workTitle','workOriginal','workState']:['authorWorkRef','authorWorkAuthor','authorWorkTitle','authorWorkOriginal','authorWorkMode'])delete (c||b)[k];current.textContent='Sin enlace';onChange();}));parent.append(picker);
}
function authorPrint(ns){const out=$('printList');out.replaceChildren(el('h2','Biblio · Resumen de autores'));for(const n of ns){const {rows}=authorSummary(n),s=el('section','','print-author');s.append(el('h3',n),el('p',rows.filter(r=>r.locations.length).length+' de '+rows.length+' obras registradas'));for(const [label,flag] of [['Tengo',true],['No encontradas',false]]){s.append(el('h4',label));const found=rows.filter(r=>!!r.locations.length===flag);if(!found.length)s.append(el('p',rows.length?'Ninguna':'Sin bibliografía registrada'));for(const {w,locations} of found)s.append(el('p',w.title+(locations.length?' — '+locations.map(x=>x.book.title).join('; '):'')));}out.append(s);}window.print();}
$('new').onclick=catalogDialog;$('libraries').onclick=librariesDialog;$('advanced').onclick=filterDialog;$('tools').onclick=tools;$('sync').onclick=()=>connect();$('print').onclick=print;$('authors').onclick=authors;for(const id of ['search','library','reading','genre','sort'])$(id).oninput=render;$('size').onclick=()=>{tile=(tile+1)%3;$('shelf').style.setProperty('--tile',[125,165,210][tile]+'px');};
$('import').onchange=async()=>{const file=$('import').files[0];$('import').value='';if(!file||busy)return;if(!confirm('Este respaldo reemplazará la biblioteca local. Exporta una copia primero. ¿Continuar?'))return;try{const next=normalize(JSON.parse(await file.text()));await commit(next);dialog.close();}catch(e){alert(e.message);}};
function outsideBook(event){const r=dialog.getBoundingClientRect();return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);}
 dialog.addEventListener('pointerdown',event=>{backdropStart=activeBookEditor&&event.isPrimary&&event.button===0&&outsideBook(event)?activeBookEditor:null;});
 dialog.addEventListener('pointercancel',()=>{backdropStart=null;});
 dialog.addEventListener('click',event=>{const editor=backdropStart;backdropStart=null;if(editor&&editor===activeBookEditor&&outsideBook(event))editor.save();});
 dialog.addEventListener('cancel',event=>{if(activeBookEditor){event.preventDefault();if(!activeBookEditor.cancelDrag?.())activeBookEditor.save();}});
 dialog.addEventListener('close',()=>{activeBookEditor?.cancelDrag?.();activeBookEditor=null;backdropStart=null;schedule();});
setInterval(()=>{
 if(!db||busy||authPending||document.hidden)return;
 const had=!!session;
 if(!sessionValid()){syncButton();if(had)say(pendingText('Autorización vencida · renueva el acceso'));return;}
 if(auto&&!blocked&&!dialog.open&&Date.now()>=retryAt)syncNow();
},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&db){const had=!!session;syncButton();if(had&&!session)say(pendingText('Autorización vencida · renueva el acceso'));schedule(500);}});
window.addEventListener('online',()=>{if(db){retryAt=0;schedule(500);}});
window.addEventListener('offline',()=>{if(db&&(session||privateMode))say(pendingText('Sin conexión · cambios guardados localmente'));});
try{db=await openDb();const saved=await get();if(saved){library=normalize(saved.library);state=saved.state;rev=saved.rev;}clientId=localStorage.getItem('biblio-client')||'';auto=localStorage.getItem('biblio-auto')!=='false';session=restoreSession(tabStorage(),clientId);render();syncButton();say(pendingText((session||privateMode)?(auto?'Drive conectado · comprobando cambios':'Drive conectado · sincronización automática pausada'):state?'Biblioteca local · renueva el acceso':'Modo local'));if((session||privateMode)&&auto)schedule(500);if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});if(!privateMode&&'serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});}catch(e){say('No se pudo abrir el almacenamiento: '+e.message);for(const id of ['new','sync','tools'])$(id).disabled=true;}
