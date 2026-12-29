export const MARK='biblio-v4';
export const empty=()=>({books:[],libraries:['Roosevert','Nicole'],authorData:{}});
export function normalize(x){
 if(Array.isArray(x))x={...empty(),books:x};
 if(!x||!Array.isArray(x.books))throw Error('Respaldo inválido');
 x=structuredClone(x);x.libraries=Array.isArray(x.libraries)?x.libraries:empty().libraries;x.authorData=x.authorData&&typeof x.authorData==='object'&&!Array.isArray(x.authorData)?x.authorData:{};
 const seen=new Set();for(const b of x.books){if(!b||typeof b.title!=='string'||!b.title.trim())throw Error('Libro sin título');if(!/^[a-zA-Z0-9-]{1,64}$/.test(b.syncId||'')||seen.has(b.syncId))b.syncId=crypto.randomUUID();seen.add(b.syncId);b.library=b.library&&b.library!=='Todas las librerías'?b.library:'Roosevert';if(!x.libraries.includes(b.library))x.libraries.push(b.library);}
 for(const n of empty().libraries)if(!x.libraries.includes(n))x.libraries.unshift(n);
 return x;
}
export function eq(a,b){
 if(a===b)return true;if(a==null||b==null||typeof a!==typeof b)return false;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>eq(v,b[i]));
 if(typeof a==='object'){const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&eq(a[k],b[k]));}return false;
}
export function flat(x){const m=new Map();for(const b of x.books){if(!/^[a-zA-Z0-9-]{1,64}$/.test(b.syncId||'')||m.has('b:'+b.syncId))throw Error('ID de libro inválido');m.set('b:'+b.syncId,b);}m.set('libraries',x.libraries);for(const [k,v] of Object.entries(x.authorData||{}))m.set('a:'+k,v);return m;}
export function same(a,b){const x=flat(a),y=flat(b);return x.size===y.size&&[...x].every(([k,v])=>y.has(k)&&eq(v,y.get(k)));}
export function inflate(m){const out={books:[],libraries:m.get('libraries'),authorData:Object.create(null)};for(const k of [...m.keys()].sort()){if(k.startsWith('b:'))out.books.push(m.get(k));if(k.startsWith('a:'))out.authorData[k.slice(2)]=m.get(k);}return out;}
export function merge(base,local,remote){
 const a=flat(base),b=flat(local),c=flat(remote),out=new Map(),conflicts=[];
 for(const k of new Set([...a.keys(),...b.keys(),...c.keys()])){const old=a.get(k),l=b.get(k),r=c.get(k);let v;if(eq(l,old))v=r;else if(eq(r,old)||eq(l,r))v=l;else{conflicts.push(k.startsWith('b:')?(l||r).title:k);continue;}if(v!==undefined)out.set(k,v);}
 if(conflicts.length)throw Error('Conflicto de cambios: '+conflicts.join(', ')+'. No se ha sustituido ningún dato.');return inflate(out);
}
export function heads(files){const all=new Map(),prev=new Set();for(const f of files){const d=JSON.parse(f.description);if(typeof d.id!=='string'||!Array.isArray(d.parents)||all.has(d.id))throw Error('Historial inválido');all.set(d.id,{...d,file:f.id});}for(const r of all.values())for(const p of r.parents){if(!all.has(p))throw Error('Falta una revisión de Drive. No borres el historial.');prev.add(p);}const h=[...all.values()].filter(r=>!prev.has(r.id));if(all.size&&!h.length)throw Error('Historial inválido');return h;}
export class Drive {
 constructor(token){this.token=token;}
 async req(url,opts={}){const r=await fetch(url,{...opts,headers:{...opts.headers,Authorization:'Bearer '+this.token}});if(!r.ok){const error=Error(r.status===401?'Sesión de Google vencida. Conecta de nuevo.':'Google Drive devolvió HTTP '+r.status);error.status=r.status;throw error;}return r;}
 async get(path){return (await this.req('https://www.googleapis.com/drive/v3/'+path)).json();}
 async revisions(){let page='',files=[];do{const q=new URLSearchParams({spaces:'drive',pageSize:'100',fields:'nextPageToken,incompleteSearch,files(id,description)',q:"trashed = false and properties has { key='biblio' and value='"+MARK+"' }"});if(page)q.set('pageToken',page);const r=await this.get('files?'+q);if(r.incompleteSearch)throw Error('Consulta de Drive incompleta');files.push(...r.files);page=r.nextPageToken;}while(page);return heads(files);}
 async upload(x,h){const id=crypto.randomUUID(),meta={name:'Biblio-sync-'+id+'.json',mimeType:'application/json',description:JSON.stringify({id,parents:h.map(r=>r.id)}),properties:{biblio:MARK}},body=new Blob([JSON.stringify(x)],{type:'application/json'});const endpoint='https://www.googleapis.com/upload/drive/v3/files?uploadType=';
  if(body.size<4500000){const boundary='biblio_'+crypto.randomUUID();const multipart=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',body,'\r\n--'+boundary+'--\r\n']);await this.req(endpoint+'multipart',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body:multipart});return;}
  const r=await this.req(endpoint+'resumable',{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/json','X-Upload-Content-Length':String(body.size)},body:JSON.stringify(meta)});const url=r.headers.get('Location');if(!url||!url.startsWith('https://www.googleapis.com/'))throw Error('Drive no devolvió una URL de carga válida');await this.req(url,{method:'PUT',headers:{'Content-Type':'application/json'},body});
 }
 async sync(local,state,force=false){
 const account=(await this.get('about?fields=user(permissionId)')).user.permissionId;if(state&&account!==state.account)throw Error('La cuenta de Google no coincide con la vinculada.');
 const h=await this.revisions();if(h.length>1&&!force)throw Error('Hay versiones simultáneas en Drive. Exporta y revisa los respaldos antes de resolver.');const remote=h.length===1?await this.get('files/'+encodeURIComponent(h[0].file)+'?alt=media'):null;if(remote)flat(remote);let library=local;
 if(force){if(!state)throw Error('Primero vincula la cuenta con una sincronización normal.');}
 else if(remote){if(!state){if(!local.books.length&&!Object.keys(local.authorData).length)library=remote;else if(!same(local,remote))throw Error('Ya existe una biblioteca en Drive. Conecta desde una biblioteca vacía o usa un respaldo.');}else library=merge(state.base,local,remote);}
 else if(!h.length&&state)throw Error('No se encontró el historial vinculado en Drive. No se publicarán datos automáticamente.');
 else if(!h.length&&!local.books.length&&!force)throw Error('No se encontró una colección en Drive. Conecta primero el Android que contiene tus libros.');
 if(h.length!==1||!remote||!same(remote,library))await this.upload(library,h);
 return {library,state:{account,base:library}};
 }
}
