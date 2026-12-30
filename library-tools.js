export const fold=x=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Search the displayed index title and its saved bibliography titles without changing entries.
export function indexEntryMatches(entry,query){const q=fold(query);return !q||[entry.title,entry.workTitle,entry.workOriginal].some(title=>fold(title).includes(q));}

// Move the same chapter object to an absolute, one-based position. Never recreate it:
 // pending reading reviews and its bibliographic metadata remain attached to that entry.
export function moveIndexEntry(entries,entry,position){
 const from=entries.indexOf(entry);
 if(from<0||!Number.isInteger(position)||position<1||position>entries.length||from===position-1)return false;
 entries.splice(from,1);entries.splice(position-1,0,entry);return true;
}

// Absolute one-based destination when dropping immediately before/after another entry.
export function indexDropPosition(entries,source,target,after){
 const from=entries.indexOf(source),to=entries.indexOf(target);
 if(from<0||to<0||from===to)return null;
 return to+1+(after?1:0)-(from<to?1:0);
}
export const progress=b=>Math.max(Number(b.pages)>0?Math.floor(100*Math.max(0,Math.min(Number(b.page)||0,Number(b.pages)))/Number(b.pages)):0,b.chapters?.length?Math.floor(100*b.chapters.filter(c=>c.read).length/b.chapters.length):0);
export const names=x=>String(x??'').split(/[;|\n]+/).flatMap(v=>{const p=v.split(',').map(t=>t.trim());return p.length===2&&(/^(?:\p{L}\.\s*)+$/u.test(p[1])||(!p[0].includes(' ')&&!p[1].includes(' ')))?[p[1]+' '+p[0]]:p;}).map(x=>x.trim()).filter(Boolean);
export const belongs=(b,n,lib)=>names(b.author).some(a=>lib?authorKey(lib,a)===authorKey(lib,n):fold(a)===fold(n));
const has=x=>x!=null&&String(x).trim()!=='';
export function matches(b,f){
 const q=fold(f.q),contains=(v,x)=>!fold(x)||fold(v).includes(fold(x));
 if(q&&![b.title,b.author,b.isbn,b.description,b.publisher,b.genre,b.language,b.library,...(b.chapters||[]).map(x=>x.title),...(b.notes||[]).map(x=>typeof x==='string'?x:x.text)].some(v=>contains(v,q)))return false;
 for(const k of ['library','genre'])if(f[k]&&b[k]!==f[k])return false;
 if(f.status&&(b.status||'Pendiente')!==f.status)return false;
 for(const k of ['title','author','isbn','description','publisher','language','year'])if(!contains(b[k],f[k]))return false;
 for(const [k,v] of [['progress',progress(b)],['pages',b.pages],['price',b.gift&&f.priceType!=='market'?0:b[f.priceType==='market'?'marketPrice':'purchasePrice']]])for(const [s,compare] of [['Min',(a,z)=>a<z],['Max',(a,z)=>a>z]])if(has(f[k+s])&&(!has(v)||!Number.isFinite(Number(v))||compare(Number(v),Number(f[k+s]))))return false;
 if(f.currency&&(b[f.priceType==='market'?'marketPriceCurrency':'purchasePriceCurrency']||'DOP')!==f.currency)return false;
 for(const [k,v] of [['gift',!!b.gift],['index',!!b.chapters?.length],['notes',!!b.notes?.length],['cover',!!(b.cover||b.coverData)]])if(f[k]&&v!==(f[k]==='yes'))return false;
 return true;
}
export function order(books,key){return [...books].sort((a,b)=>{if(key==='progress')return progress(b)-progress(a);if(key==='progressAsc')return progress(a)-progress(b);if(key==='purchasePrice'||key==='marketPrice'){const cur=key+'Currency',ac=a[cur]||'DOP',bc=b[cur]||'DOP',ap=key==='purchasePrice'&&a.gift?0:a[key],bp=key==='purchasePrice'&&b.gift?0:b[key];return ac.localeCompare(bc)||((has(bp)?1:0)-(has(ap)?1:0))||(Number(ap)||0)-(Number(bp)||0);}if(key==='titleDesc')return String(b.title).localeCompare(a.title,'es');if(key==='authorDesc')return String(b.author||'').localeCompare(a.author||'','es');return String(a[key]||'').localeCompare(String(b[key]||''),'es',{numeric:true});});}
export const indexTitle=x=>String(x??'').trim().replace(/\s*(?:[.·…]{2,}|\s{2,})\s*\d{1,5}\s*$/,'').replace(/^\s*\d{1,3}[.)]\s+/,'').trim();
export const batch=x=>String(x??'').split(/\r?\n/).map(indexTitle).filter(Boolean);
export function authorKey(lib,n){let k=fold(n);const aliases=lib.authorData?.aliases||{},seen=new Set();while(!seen.has(k)){seen.add(k);if(!Object.hasOwn(aliases,k)||typeof aliases[k]!=='string'||aliases[k]===k)break;k=aliases[k];}return k;}
export const profileFor=(lib,n)=>{const k=authorKey(lib,n),profiles=lib.authorData?.profiles||{};return Object.hasOwn(profiles,k)?[k,profiles[k]]:Object.entries(profiles).find(([id,p])=>authorKey(lib,p.name||p.displayName||p.author||id)===k)||[k,{}];};
const bibliographyTitle=t=>String(t??'').trim().replace(/\s*\((cuento|relato|novela|novela corta|poema|ensayo|obra literaria|short story|novel|novella|poem|essay)\)\s*$/i,'').trim();
const ids=w=>[w.id,...(w.referenceIds||[]),/^OL[0-9]+W$/.test(w.openId||'')?'ol:'+w.openId:'',/^Q[0-9]+$/.test(w.wikiId||'')?'wd:'+w.wikiId:''].filter(Boolean);
const aliases=w=>[w.title,w.original,...(w.aliases||[])].flatMap(t=>[fold(t),fold(bibliographyTitle(t))]).filter(Boolean);
const overlap=(a,b)=>a.some(x=>b.includes(x));
export function works(p){
 const canonical=Array.isArray(p.bibliographyRecords)?p.bibliographyRecords:Array.isArray(p.works)?p.works:Array.isArray(p.bibliography)?p.bibliography:[];
 const raw=[...canonical,...(Array.isArray(p.records)?p.records.filter(r=>r.source==='Manual'):[])].map(w=>typeof w==='string'?{title:w,id:'local:'+fold(w)}:w).filter(w=>w?.title&&!w.collection);
 const sources=w=>String(w.source||'').split(' + ').filter(Boolean);
 function combine(a,b){a.referenceIds=[...new Set([...ids(a),...ids(b)])];a.aliases=[...new Set([...a.aliases,b.title,b.original,...(b.aliases||[])].filter(Boolean))];if(a.titleLanguage!=='es'&&b.titleLanguage==='es'){a.aliases.push(a.title);a.title=b.title;a.titleLanguage='es';}a.source=[...new Set([...sources(a),...sources(b)])].join(' + ');}
 const out=[];for(const w of raw){const copy={...w,id:w.id||'local:'+fold(w.title),referenceIds:ids(w),aliases:[...(w.aliases||[])]};let hit=out.find(x=>overlap(ids(x),ids(copy)));
 if(!hit&&sources(copy).length){const candidates=out.filter(x=>sources(x).length&&!overlap(sources(x),sources(copy))&&overlap(aliases(x),aliases(copy)));if(candidates.length===1){const candidate=candidates[0],ambiguous=raw.some(other=>other!==w&&!overlap(ids(other),ids(copy))&&overlap(sources(other),sources(copy))&&overlap(aliases(candidate),aliases(other)));if(!ambiguous)hit=candidate;}}
 if(hit)combine(hit,copy);else out.push(copy);}
 // Android stores manual aliases and merged identities separately from canonical records.
 for(const r of p.titleAliases||[]){let w=out.find(x=>ids(x).includes(r.id));if(!w){const old=(p.records||[]).find(x=>x.id===r.id);const hits=old?out.filter(x=>aliases(x).includes(fold(old.title))):[];if(hits.length===1)w=hits[0];}if(!w)continue;const other=out.find(x=>x!==w&&ids(x).includes(r.mergeWith));if(other){w.referenceIds=[...new Set([...ids(w),...ids(other)])];w.aliases.push(other.title,other.original,...other.aliases);out.splice(out.indexOf(other),1);}if(r.alias)w.aliases.push(r.alias);}
 return out;
}
// Bibliography changes affect only the author profile, not the library or its saved links.
export function clearAuthorBibliography(profile){
 for(const k of Object.keys(profile))if(k.startsWith('bibliography')||['works','records','titleAliases','wdAuthor'].includes(k))delete profile[k];
 profile.bibliographyRecords=[];
}
export function manualBibliographyBatch(profile,text){
 const all=works(profile),seen=new Set(all.flatMap(w=>[w.title,w.original,...w.aliases].map(fold)).filter(Boolean)),records=[];
 const titles=batch(text);let duplicates=0;
 for(const title of titles){const key=fold(title);if(!key||seen.has(key)){duplicates++;continue;}seen.add(key);records.push({id:'local:'+key,referenceIds:['local:'+key],title,aliases:[title],source:'Manual',titleLanguage:'es',collection:false,provisional:false});}
 return {records,duplicates,total:titles.length};
}
export function appendManualBibliography(profile,text){
 const result=manualBibliographyBatch(profile,text);
 if(result.records.length){
  const canonical=Array.isArray(profile.bibliographyRecords)?profile.bibliographyRecords:Array.isArray(profile.works)?profile.works:Array.isArray(profile.bibliography)?profile.bibliography:[];
  profile.bibliographyRecords=[...works(profile),...result.records,...canonical.filter(x=>x?.collection)];
 }
 return result;
}
function workIndex(all){
 const byId=new Map(),byTitle=new Map();
 for(const w of all){for(const id of ids(w)){if(!byId.has(id))byId.set(id,w);else if(byId.get(id)!==w)byId.set(id,null);}for(const title of new Set(aliases(w))){if(!byTitle.has(title))byTitle.set(title,w);else if(byTitle.get(title)!==w)byTitle.set(title,null);}}
 const match=t=>{const k=fold(t);return byTitle.has(k)?byTitle.get(k):byTitle.get(fold(bibliographyTitle(t)))||null;};
 function linked(ref,title,original){if(ref&&byId.has(ref))return byId.get(ref);if([title,original].some(t=>t&&[fold(t),fold(bibliographyTitle(t))].some(k=>byTitle.has(k)&&byTitle.get(k)===null)))return null;const t=match(title),o=match(original);return t&&o&&t!==o?null:t||o;}
 return {match,linked};
}
export function ownershipMap(lib,n,all){
 const {match,linked}=workIndex(all),result=new Map(all.map(w=>[w,[]])),wanted=authorKey(lib,n);
 function add(w,b,index){if(!w)return;result.get(w)?.push(index===undefined?{book:b}:{book:b,index});}
 for(const b of lib.books){const sameAuthor=belongs(b,n,lib),single=new Set(names(b.author).map(a=>authorKey(lib,a))).size===1;
  const explicit=b.authorWorkRef||b.authorWorkTitle;
  add(explicit?(b.authorWorkAuthor?authorKey(lib,b.authorWorkAuthor)===wanted:sameAuthor&&single)?linked(b.authorWorkRef,b.authorWorkTitle||b.title,b.authorWorkOriginal):null:sameAuthor&&b.authorWorkMode!=='collection'?match(b.title):null,b);
  for(const [i,c] of (b.chapters||[]).entries()){if(c.workState==='chapter')continue;const assigned=c.workAuthor?authorKey(lib,c.workAuthor)===wanted:sameAuthor&&single;if(!assigned)continue;
   if(c.workRef||c.workTitle||c.workState==='work'){add(linked(c.workRef,c.workTitle||indexTitle(c.title),c.workOriginal),b,i);continue;}
   if(b.authorWorkMode!=='novel')add(match(indexTitle(c.title)),b,i);
  }
 }return result;
}
export function ownership(lib,n,w,all){return ownershipMap(lib,n,all).get(w)||[];}
export function applyLink(b,c,n,w){if(c){Object.assign(c,{workRef:w.id,workAuthor:n,workTitle:w.title,workOriginal:w.original||'',workState:'work'});}else Object.assign(b,{authorWorkRef:w.id,authorWorkAuthor:n,authorWorkTitle:w.title,authorWorkOriginal:w.original||'',authorWorkMode:'novel'});}

// Candidate variants are review hints, never a permission to change another entry.
const descriptorWords=new Set('cuento cuentos relato relatos corto corta cortos cortas novela novelas poema poemas poesia ensayo ensayos obra literaria ciclo de sonetos soneto sonetos short story stories novel novella poem poetry essay fragmento fragmentos extracto introduccion capitulo chapter parte part version traduccion texto original'.split(' '));
const stopWords=new Set('el la los las un una unos unas de del a al en por para con sin sobre y o the a an of in on at to from and or with for'.split(' '));
function titleVariants(...values){
 const result=new Set();
 function add(t,extra=false){let k=fold(t);if(extra)k=k.replace(/^(?:en ingles|ingles|english|titulo original|original|title)\s+/,'');if(!k)return;if(extra&&k.split(' ').every(w=>descriptorWords.has(w)||stopWords.has(w)))return;result.add(k);}
 for(const value of values){const t=indexTitle(value);if(!t)continue;add(t);const base=t.replace(/\([^()]*\)|\[[^\[\]]*\]/g,' ').trim();if(base!==t)add(base);for(const m of t.matchAll(/\(([^()]*)\)|\[([^\[\]]*)\]/g))add(m[1]||m[2],true);}
 return [...result];
}
function similarTitles(a,b){
 const tokens=t=>new Set(t.split(' ').filter(w=>w.length>2&&!stopWords.has(w)&&!descriptorWords.has(w)));
 for(const x of a)for(const y of b){const u=tokens(x),v=tokens(y),common=[...u].filter(w=>v.has(w)).length;if(common>=2&&common*3>=2*(u.size+v.size-common))return true;}
 return false;
}
function exactOrLinked(a,b){
 if(a.entry&&a.entry===b.entry)return 'exact';
 if((a.ref&&a.ref===b.ref)||(a.work&&b.work&&(a.work===b.work||overlap(ids(a.work),ids(b.work)))))return 'bibliography';
 return '';
}
function reviewReason(a,b){return exactOrLinked(a,b)||(overlap(a.variants,b.variants)?'variant':similarTitles(a.variants,b.variants)?'similar':'');}
export function readingChoiceKey(book,entry,index){return JSON.stringify([book.syncId,index,entry.title,entry.workRef||'',entry.workAuthor||'',entry.workTitle||'',entry.workOriginal||'',entry.workState||'']);}

// Direct matching does not depend on the bibliography. Known aliases are an additional route.
export function createLinkedReadingIndex(lib){
 const cache=new Map();
 const unknown=k=>!k||['__unknown','desconocido','sin autor','autor sin identificar','unknown'].includes(k);
 function identity(b,c){
  if(!c)return null;
  const assigned=String(c.workAuthor||'').trim();
  const keys=assigned?[authorKey(lib,assigned)]:[...new Set(names(b.author).filter(n=>!['desconocido','sin autor'].includes(fold(n))).map(n=>authorKey(lib,n)))];
  if(keys.length!==1||unknown(keys[0]))return null;
  const author=keys[0],entry=fold(indexTitle(c.title));
  let ref='',work=null;
  // An exact title match works even for entries classified as chapters. Only the additional
  // bibliography-based match respects chapter/novel classifications.
  if(c.workState!=='chapter'){
   ref=String(c.workRef||'').trim();const title=String(c.workTitle||'').trim();
   const explicit=!!(ref||title||c.workState==='work');
   if(explicit||b.authorWorkMode!=='novel'){
    if(!cache.has(author))cache.set(author,workIndex(works(profileFor(lib,author)[1])));
    const index=cache.get(author);
    work=explicit?index.linked(ref,title||indexTitle(c.title),c.workOriginal):index.match(indexTitle(c.title));
   }
  }
  return entry||ref||work?{author,entry,ref,work,variants:titleVariants(c.title,c.workTitle,c.workOriginal,work?.title,work?.original,...(work?.aliases||[]))}:null;
 }
 const owner=b=>String(b.library||'Roosevert').trim()||'Roosevert';
 const groups=new Map(),key=(b,id)=>JSON.stringify([owner(b),id.author]);
 // Build once per view. Retain the associated book with every matching index entry.
 for(const b of lib.books)for(const [position,c] of (b.chapters||[]).entries()){
  const id=identity(b,c);if(!id)continue;
  const k=key(b,id);if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push({book:b,entry:c,id,position});
 }
 function locations(book,source){
  const id=identity(book,source);if(!id)return [];
  return (groups.get(key(book,id))||[]).filter(other=>other.entry!==source&&exactOrLinked(id,other.id)).map(({book,entry})=>({book,entry}));
 }
 function otherBooks(book,source){
  const found=new Set(),result=[];
  for(const {book:b} of locations(book,source)){
   if(b===book||(book.syncId&&b.syncId===book.syncId))continue;
   const k=b.syncId||b;if(found.has(k))continue;found.add(k);result.push(b);
  }
  return result;
 }
 function suggestions(book,source){
  const id=identity(book,source);if(!id)return [];
  const out=[];
  for(const other of groups.get(key(book,id))||[]){
   if(other.book===book||(book.syncId&&other.book.syncId===book.syncId)||other.entry===source)continue;
   const reason=reviewReason(id,other.id);if(reason)out.push({book:other.book,entry:other.entry,reason,key:readingChoiceKey(other.book,other.entry,other.position)});
  }
  const rank={exact:0,bibliography:1,variant:2,similar:3};
  return out.sort((a,b)=>rank[a.reason]-rank[b.reason]);
 }
 return {locations,otherBooks,suggestions};
}
export function linkedReadingTargets(lib,book,source){
 return [source,...createLinkedReadingIndex(lib).locations(book,source).map(x=>x.entry)];
}
export function markLinkedRead(lib,book,source){
 let additional=0;for(const c of linkedReadingTargets(lib,book,source))if(!c.read){c.read=true;if(c!==source)additional++;}
 return additional;
}

// Validate and apply only the candidates explicitly chosen in the review.
export function applyReviewedReads(lib,book,reviews){
 if(!reviews.some(r=>r.source.read&&r.keys.length))return {stale:false,shared:0};
 const index=createLinkedReadingIndex(lib),selected=new Set();
 for(const {source,keys} of reviews){
  if(!source.read)continue;
  const available=new Map(index.suggestions(book,source).map(x=>[x.key,x.entry]));
  for(const k of keys){if(!available.has(k))return {stale:true,shared:0};selected.add(available.get(k));}
 }
 let shared=0;for(const c of selected)if(!c.read){c.read=true;shared++;}
 return {stale:false,shared};
}
