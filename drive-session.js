// Temporary tab-local OAuth session. No refresh token, durable credential or secret.
export const SESSION_KEY='biblio-drive-tab-v1';
export const EXPIRY_MARGIN=30000;
export function liveSession(s,clientId,now=Date.now()){
 return !!s&&typeof s.token==='string'&&s.token.length>0&&s.clientId===clientId&&Number.isFinite(s.expiresAt)&&s.expiresAt-now>EXPIRY_MARGIN;
}
export function fromGoogle(r,clientId,now=Date.now()){
 const seconds=Number(r?.expires_in);
 if(r?.error||typeof r?.access_token!=='string'||!r.access_token||!Number.isFinite(seconds)||seconds<=EXPIRY_MARGIN/1000)return null;
 return {token:r.access_token,clientId,expiresAt:now+seconds*1000};
}
export function clearSession(storage){try{storage?.removeItem(SESSION_KEY);}catch{}}
export function restoreSession(storage,clientId,now=Date.now()){
 try{const s=JSON.parse(storage?.getItem(SESSION_KEY)||'null');if(liveSession(s,clientId,now))return s;}catch{}
 clearSession(storage);return null;
}
export function rememberSession(storage,s){try{storage?.setItem(SESSION_KEY,JSON.stringify(s));}catch{}}
export function failureType(e){
 if(e?.status===401||e?.message?.includes('Sesión de Google vencida'))return 'expired';
 if(e?.message?.includes('cuenta de Google no coincide'))return 'account';
 if(e instanceof TypeError||e?.name==='AbortError'||e?.status===408||e?.status===429||e?.status>=500&&e?.status<=599)return 'retry';
 return 'stop';
}
export function retryDelay(n){return Math.min(300000,5000*2**Math.max(0,Math.min(n-1,6)));}
