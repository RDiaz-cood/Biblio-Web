export const clean=x=>String(x??'').trim();
export function isbnValid(raw){
 const s=clean(raw).replace(/[\s-]/g,'').toUpperCase();
 if(/^\d{9}[\dX]$/.test(s))return [...s].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)%11===0?s:'';
 if(/^97[89]\d{10}$/.test(s))return [...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0?s:'';
 return '';
}
const https=x=>clean(x).replace(/^http:/,'https:');
export function googleEdition(v){const b=v.volumeInfo||{},ids=b.industryIdentifiers||[];return {source:'Google Books',sourceId:v.id,title:clean(b.title),author:(b.authors||[]).join('; '),isbn:ids.find(x=>x.type==='ISBN_13')?.identifier||ids.find(x=>x.type==='ISBN_10')?.identifier||'',description:clean(b.description),publisher:clean(b.publisher),year:clean(b.publishedDate).slice(0,4),genre:(b.categories||[])[0]||'',language:clean(b.language),pages:b.pageCount||'',cover:https(b.imageLinks?.thumbnail||b.imageLinks?.smallThumbnail),sourceUrl:https(b.infoLink),offer:googleOffer(v.saleInfo)};}
export function openEdition(b){return {source:'Open Library',sourceId:b.key,title:clean(b.title),author:(b.author_name||[]).join('; '),isbn:(b.isbn||[]).find(x=>isbnValid(x)?.length===13)||(b.isbn||[])[0]||'',publisher:(b.publisher||[])[0]||'',year:b.first_publish_year||'',language:(b.language||[])[0]||'',pages:b.number_of_pages_median||'',cover:b.cover_i?'https://covers.openlibrary.org/b/id/'+b.cover_i+'-M.jpg':'',sourceUrl:'https://openlibrary.org'+b.key};}
async function json(url,fetcher){const a=new AbortController(),t=setTimeout(()=>a.abort(),12000);try{const r=await fetcher(url,{signal:a.signal});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}finally{clearTimeout(t);}}
export async function lookup({isbn,title,author},fetcher=fetch){
 const id=isbnValid(isbn);if(clean(isbn)&&!id)throw Error('ISBN inválido. Comprueba los dígitos o busca por título y autor.');
 if(!id&&!clean(title)&&!clean(author))throw Error('Escribe un título, autor o ISBN.');
 const q=id?'isbn:'+id:[title&&'intitle:'+clean(title),author&&'inauthor:'+clean(author)].filter(Boolean).join(' ');
 const g=new URLSearchParams({q,maxResults:'20'}),o=new URLSearchParams({limit:'20',fields:'key,title,author_name,isbn,publisher,first_publish_year,language,cover_i,number_of_pages_median'});
 if(id)o.set('q','isbn:'+id);else{if(clean(title))o.set('title',clean(title));if(clean(author))o.set('author',clean(author));}
 const r=await Promise.allSettled([json('https://www.googleapis.com/books/v1/volumes?'+g,fetcher),json('https://openlibrary.org/search.json?'+o,fetcher)]);
 const editions=[];const warnings=[];
 if(r[0].status==='fulfilled')editions.push(...(r[0].value.items||[]).map(googleEdition));else warnings.push('Google Books');
 if(r[1].status==='fulfilled')editions.push(...(r[1].value.docs||[]).map(openEdition));else warnings.push('Open Library');
 return {editions:editions.filter(x=>x.title),warnings};
}
export function seedEdition(e){const out={};for(const k of ['title','author','isbn','description','publisher','year','genre','language','pages','cover'])if(e[k]!==undefined&&e[k]!=='')out[k]=String(e[k]);return out;}
export async function editionsForOpen(work,fetcher=fetch){
 if(!/^\/works\/OL\d+W$/.test(work.sourceId||''))return [];
 const data=await json('https://openlibrary.org'+work.sourceId+'/editions.json?limit=30',fetcher);
 return (data.entries||[]).filter(e=>e.title).map(e=>{
 const id=(e.isbn_13||[])[0]||(e.isbn_10||[])[0]||'',cv=(e.covers||[]).find(x=>Number(x)>0);
 return {...work,source:'Open Library · edición',sourceId:e.key,title:e.title,isbn:id,publisher:(e.publishers||[])[0]||'',year:clean(e.publish_date).match(/\b\d{4}\b/)?.[0]||'',language:(e.languages||[])[0]?.key?.split('/').pop()||'',pages:e.number_of_pages||'',cover:cv?'https://covers.openlibrary.org/b/id/'+cv+'-M.jpg':'',sourceUrl:'https://openlibrary.org'+e.key,description:typeof e.description==='string'?e.description:e.description?.value||''};
 });
}

export function googleOffer(s){const price=s?.retailPrice;if(!s||s.saleability!=='FOR_SALE'||!s.isEbook||!price||typeof price.amount!=='number'||!Number.isFinite(price.amount)||price.amount<0||!/^([A-Z]{3})$/.test(price.currencyCode||''))return null;return {amount:price.amount,currency:price.currencyCode,country:s.country||'',source:'Google Books · eBook',format:'Digital'};}
