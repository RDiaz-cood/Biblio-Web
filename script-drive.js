import {Drive} from './sync-core.js';
// Only available inside the authenticated private Apps Script HTMLService page.
export const scriptMode=()=>typeof window!=='undefined'&&!!window.google?.script?.run;
export function scriptRpc(action,payload={}){
 return new Promise((resolve,reject)=>{
  if(!scriptMode()){reject(Error('Abre la versión privada de Biblio.'));return;}
  const fail=(msg,status)=>{const e=Error(msg||'Falló la conexión privada.');if(status)e.status=status;reject(e);};
  window.google.script.run.withSuccessHandler(raw=>{
   try{const r=JSON.parse(raw);if(!r.ok){fail(r.error,r.status);return;}resolve(r.data);}catch(e){reject(e);}
  }).withFailureHandler(()=>fail('No se pudo comunicar con Apps Script. Comprueba tu sesión de Google.',503)).biblioRpc(action,JSON.stringify(payload));
 });
}
export class ScriptDrive extends Drive{
 constructor(rpc=scriptRpc){super(null);this.rpc=rpc;this.account=null;}
 async get(path){
  if(path==='about?fields=user(permissionId)'){const result=await this.rpc('about');this.account=result.user.permissionId;return result;}
  if(path.startsWith('files?'))return this.rpc('list',{query:path.slice(6),account:this.account});
  const m=path.match(/^files\/([\w-]+)\?alt=media$/);
  if(m)return this.rpc('read',{id:m[1],account:this.account});
  throw Error('Consulta no permitida');
 }
 async revisions(){const h=await super.revisions();if(!h.length)throw Error('La conexión privada no encuentra el historial de Biblio. Comprueba el proyecto Cloud y la cuenta; no se iniciará otra colección.');return h;}
 async upload(x,h){await this.rpc('append',{library:x,parents:h.map(r=>r.id),account:this.account});}
}
