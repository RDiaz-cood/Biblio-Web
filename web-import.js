import {fold,indexTitle,works} from './library-tools.js';
import {isbnValid,lookup,editionsForOpen} from './catalog.js';
export async function json(url,fetcher=fetch,timeout=16000){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);try{const r=await fetcher(url,{signal:controller.signal,credentials:'omit'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}finally{clearTimeout(timer);}}
const wiki=(params,lang='es')=>'https://'+lang+'.wikipedia.org/w/api.php?'+new URLSearchParams({format:'json',formatversion:'2',origin:'*',...params});
const wd=params=>'https://www.wikidata.org/w/api.php?'+new URLSearchParams({format:'json',origin:'*',...params});
export async function identities(name,fetcher=fetch){
 const data=await json(wd({action:'wbsearchentities',search:name,language:'es',uselang:'es',type:'item',limit:'8'}),fetcher);
 return (data.search||[]).filter(x=>/^Q\d+$/.test(x.id)).map(x=>({id:x.id,name:x.label,description:x.description||''}));
}
const TYPES='wd:Q7725634 wd:Q47461344 wd:Q49084 wd:Q8261 wd:Q149537 wd:Q5185279 wd:Q35760 wd:Q25379';
const GROUPS='wd:Q1279564 wd:Q105420 wd:Q108329152 wd:Q1614239 wd:Q277759';
export function bibliographyQuery(id,offset=0){if(!/^Q\d+$/.test(id)||!Number.isInteger(offset)||offset<0||offset>1000)throw Error('Identidad inválida');return `SELECT DISTINCT ?work ?es ?en ?alias ?original ?date WHERE {
 {SELECT DISTINCT ?work WHERE {?work wdt:P50 wd:${id}. FILTER EXISTS {?work (wdt:P31|wdt:P7937) ?type. VALUES ?type {${TYPES}}}
 FILTER NOT EXISTS {?work wdt:P629 ?editionOf} FILTER NOT EXISTS {?work wdt:P31 wd:Q3331189}
 FILTER NOT EXISTS {?work (wdt:P31|wdt:P7937|wdt:P136) ?group. VALUES ?group {${GROUPS}}}} ORDER BY ?work LIMIT 100 OFFSET ${offset}}
 OPTIONAL {?work rdfs:label ?es FILTER(LANG(?es)='es')} OPTIONAL {?work rdfs:label ?en FILTER(LANG(?en)='en')}
 OPTIONAL {?work skos:altLabel ?alias FILTER(LANG(?alias) IN ('es','en'))} OPTIONAL {?work wdt:P1476 ?original} OPTIONAL {?work wdt:P577 ?date}
 } ORDER BY ?work`;}
export function bibliographyRows(rows){
 const map=new Map();for(const r of rows){const id=r.work?.value?.split('/').pop();if(!/^Q\d+$/.test(id||''))continue;const es=r.es?.value,en=r.en?.value,original=r.original?.value,title=es||original||en;if(!title)continue;
 let item=map.get(id);if(!item){item={id:'wd:'+id,referenceIds:['wd:'+id],wikiId:id,title,original:original||en||'',aliases:[],year:r.date?.value?.slice(0,4)||'',titleLanguage:es?'es':r.original?.['xml:lang']||'en',source:'Wikidata',sourceUrl:'https://www.wikidata.org/wiki/'+id,collection:false,provisional:false};map.set(id,item);}for(const t of [es,en,original,r.alias?.value])if(t&&!item.aliases.includes(t))item.aliases.push(t);
 }return [...map.values()];
}
export async function wikidataWorks(id,offset=0,fetcher=fetch){const data=await json('https://query.wikidata.org/sparql?'+new URLSearchParams({query:bibliographyQuery(id,offset),format:'json'}),fetcher,26000);const rows=data.results?.bindings||[];return {records:bibliographyRows(rows),more:new Set(rows.map(r=>r.work?.value)).size>=100,source:'Wikidata'};}
export function wikiBibliography(markup,pageId,revision=''){
 const records=[],seen=new Set();let active=false,level=0,subheading='';
 for(const line of String(markup||'').split(/\r?\n/)){
  const h=line.match(/^(={2,6})\s*(.*?)\s*\1\s*$/);if(h){const name=fold(h[2]);if(/^(bibliografia|obras|obras literarias|obra literaria|produccion literaria|relatos|cuentos|novelas|poesia|ficcion|bibliografia seleccionada)$/.test(name)){if(!active||h[1].length<=level){active=true;level=h[1].length;}subheading=name;}else if(active&&h[1].length<=level)active=false;else if(active)subheading=name;continue;}
  if(!active||/recopilaci|antolog|edicion|traduccion|sobre el autor|referencias|estudios/.test(subheading))continue;
  if(!/^\s*[*#]+\s*/.test(line))continue;
  const text=line.replace(/^\s*[*#]+\s*/,'').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi,'').replace(/<ref\b[^>]*\/\s*>/gi,'');
  const italic=text.match(/''([^']{2,180})''/),link=text.match(/^\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/),quoted=text.match(/^\s*["«“]([^"»”]+)["»”]/);
  let title=italic?.[1]||link?.[2]||link?.[1]||quoted?.[1]||'';
  title=title.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g,'$2').replace(/\[\[([^\]]+)\]\]/g,'$1').replace(/'{2,}/g,'').trim();
  if(!title||title.includes('{{')||title.includes('}}')||/^(archivo|categoría|cite|isbn):/i.test(title)||seen.has(fold(title))||/obras completas|cuentos completos|relatos completos|antolog[ií]a|y otros cuentos|y otros relatos/i.test(title))continue;
  seen.add(fold(title));const id='wp:'+pageId+':'+fold(title);records.push({id,referenceIds:[id],title,original:'',aliases:[title],year:text.match(/\b(1[5-9]\d{2}|20\d{2})\b/)?.[0]||'',titleLanguage:'source-es',source:'Wikipedia en español',sourceUrl:'https://es.wikipedia.org/?curid='+pageId,sourceRevision:String(revision||''),collection:false,provisional:false});
 }return records;
}
export async function spanishPage(identity,fetcher=fetch){
 if(!/^Q\d+$/.test(identity))throw Error('Autor inválido');
 const data=await json(wd({action:'wbgetentities',ids:identity,props:'sitelinks',sitefilter:'eswiki'}),fetcher);const title=data.entities?.[identity]?.sitelinks?.eswiki?.title;if(!title)return null;
 const q=await json(wiki({action:'query',titles:title,redirects:'1',prop:'pageprops|extracts|pageimages',ppprop:'wikibase_item|disambiguation',exintro:'1',explaintext:'1',exchars:'500',pithumbsize:'400',piprop:'thumbnail|name',pilicense:'free'}),fetcher);
 const page=q.query?.pages?.find(p=>p.pageid&&p.pageprops?.wikibase_item===identity&&!Object.hasOwn(p.pageprops||{},'disambiguation'));if(!page)return null;
 return {id:page.pageid,title:page.title,bio:page.extract||'',portrait:page.thumbnail?.source||'',file:page.pageimage||'',url:'https://es.wikipedia.org/?curid='+page.pageid};
}
export async function spanishWorks(page,fetcher=fetch){if(!page?.id)return [];const data=await json(wiki({action:'parse',pageid:String(page.id),prop:'wikitext|revid'}),fetcher);const raw=data.parse?.wikitext;return wikiBibliography(typeof raw==='string'?raw:raw?.['*'],page.id,data.parse?.revid);}
export function mergeBibliography(profile,records){
 const out=[...works(profile)],map=new Map();for(const w of out)for(const k of [w.title,w.original,...(w.aliases||[])].filter(Boolean)){const key=fold(k);if(!map.has(key))map.set(key,w);else if(map.get(key)!==w)map.set(key,null);}
 for(const w of records){const refs=new Set([w.id,...(w.referenceIds||[])]);const idHit=out.find(x=>[x.id,...(x.referenceIds||[])].some(k=>refs.has(k)));const match=idHit||map.get(fold(w.title));if(match){const i=out.indexOf(match),merged={...match,referenceIds:[...new Set([match.id,...(match.referenceIds||[]),w.id,...(w.referenceIds||[])])],aliases:[...new Set([match.title,...(match.aliases||[]),w.title,...(w.aliases||[])])],source:match.source||w.source,sourceUrl:match.sourceUrl||w.sourceUrl};out[i]=merged;for(const [k,v] of map)if(v===match)map.set(k,merged);map.set(fold(w.title),merged);}else{out.push(w);map.set(fold(w.title),w);}}
 return [...out,...(profile.bibliographyRecords||[]).filter(x=>x.collection)];
}
export function tocEntries(data){const raw=data?.table_of_contents;return (Array.isArray(raw)?raw.map(x=>typeof x==='string'?x:x?.title||x?.label||''):typeof raw==='string'?raw.split(/\r?\n/):[]).map(indexTitle).filter(Boolean).slice(0,250);}
export async function findIndices({isbn,title,author},fetcher=fetch){
 const found=[],notices=[],seen=new Set();const add=(e,id,match)=>{const items=tocEntries(e);if(!items.length)return;const key=e.key||id;if(seen.has(key))return;seen.add(key);found.push({title:e.title||title,isbn:(e.isbn_13||[])[0]||(e.isbn_10||[])[0]||id||'',publisher:(e.publishers||[])[0]||'',year:e.publish_date||'',url:'https://openlibrary.org'+(e.key||'/isbn/'+id),match,items});};
 const id=isbnValid(isbn);if(id){try{add(await json('https://openlibrary.org/isbn/'+id+'.json',fetcher),id,'ISBN consultado');}catch(e){notices.push('ISBN: '+e.message);}}
 if(!found.length&&title){try{const q=new URLSearchParams({title,author:author||'',limit:'3',fields:'key,title'}), data=await json('https://openlibrary.org/search.json?'+q,fetcher);
  for(const w of (data.docs||[]).slice(0,3)){if(!/^\/works\/OL\d+W$/.test(w.key))continue;const e=await json('https://openlibrary.org'+w.key+'/editions.json?limit=12',fetcher);for(const ed of e.entries||[])add(ed,'','Otra edición: verificar');if(found.length>=5)break;}
 }catch(e){notices.push('Título: '+e.message);}}
 return {candidates:found,notices};
}
export function addIndexEntries(old,titles){const result=[...old],seen=new Set(old.map(x=>fold(x.title)));for(const raw of titles){const title=indexTitle(raw);if(title&&!seen.has(fold(title))){seen.add(fold(title));result.push({title,read:false});}}return result;}
export function libraryName(s){return String(s||'').trim().replace(/\s+/g,' ');}
export function renameLibrary(lib,from,to){to=libraryName(to);if(!to||fold(to)===fold('Todas las librerías')||!lib.libraries.includes(from)||lib.libraries.some(x=>x!==from&&fold(x)===fold(to)))throw Error('Nombre de librería no disponible');if(['Roosevert','Nicole'].includes(from))throw Error('Las dos librerías originales se conservan; crea otra y traslada los libros.');return {...lib,libraries:lib.libraries.map(x=>x===from?to:x),books:lib.books.map(b=>b.library===from?{...b,library:to}:b)};}
export function transferBooks(lib,ids,destination){if(!lib.libraries.includes(destination))throw Error('Librería de destino inexistente');const wanted=new Set(ids);return {...lib,books:lib.books.map(b=>wanted.has(b.syncId)?{...b,library:destination}:b)};}
export function deleteEmptyLibrary(lib,name){if(['Roosevert','Nicole'].includes(name)||lib.books.some(b=>b.library===name))throw Error('La librería original o con libros no puede retirarse.');return {...lib,libraries:lib.libraries.filter(x=>x!==name)};}
export function marketOffers(editions){return editions.filter(x=>x.offer&&Number.isFinite(x.offer.amount)&&x.offer.amount>=0&&/^[A-Z]{3}$/.test(x.offer.currency)).map(x=>({...x.offer,title:x.title,isbn:x.isbn,url:x.sourceUrl}));}
export function coverCandidates(editions,isbn){const urls=new Set(),result=[];for(const e of editions){if(!e.cover||urls.has(e.cover))continue;urls.add(e.cover);result.push({url:e.cover,title:e.title,detail:[e.publisher,e.year,e.isbn,e.source].filter(Boolean).join(' · ')});}const id=isbnValid(isbn);if(id){const url='https://covers.openlibrary.org/b/isbn/'+id+'-L.jpg?default=false';if(!urls.has(url))result.unshift({url,title:'Portada asociada al ISBN',detail:'Open Library'});}return result;}
