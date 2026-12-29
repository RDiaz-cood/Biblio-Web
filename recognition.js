import {isbnValid} from './catalog.js';
const L=['3211','2221','2122','1411','1132','1231','1114','1312','1213','3112'];
const G=L.map(x=>[...x].reverse().join(''));
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function digit(r,patterns){const unit=r.reduce((a,b)=>a+b,0)/7;if(!unit)return null;let best={error:Infinity};for(let i=0;i<patterns.length;i++){const error=r.reduce((a,b,j)=>a+Math.abs(b/unit-Number(patterns[i][j])),0);if(error<best.error)best={i,error};}return best.error<=1.65?best:null;}
export function decodeRuns(runs){
 for(let off=0;off+59<=runs.length;off+=2){const r=runs.slice(off,off+59),unit=r.reduce((a,b)=>a+b,0)/95;if(unit<.7)continue;
  const guard=[...r.slice(0,3),...r.slice(27,32),...r.slice(56,59)];if(guard.some(n=>Math.abs(n/unit-1)>.65))continue;
  let left='',right='',p='',ok=true;
  for(let i=0;i<6;i++){const d=r.slice(3+i*4,7+i*4),l=digit(d,L),g=digit(d,G);if(!l&&!g){ok=false;break;}const useG=g&&(!l||g.error<l.error);p+=useG?'G':'L';left+=useG?g.i:l.i;}
  if(!ok)continue;const first=parity.indexOf(p);if(first<0)continue;
  for(let i=0;i<6;i++){const d=digit(r.slice(32+i*4,36+i*4),L);if(!d){ok=false;break;}right+=d.i;}
  const id=String(first)+left+right;if(ok&&id.length===13&&isbnValid(id))return id;
 }return '';
}
export function decodeLine(values){if(values.length<95)return '';let lo=255,hi=0;for(const v of values){lo=Math.min(lo,v);hi=Math.max(hi,v);}if(hi-lo<45)return '';const threshold=(lo+hi)/2;
 for(const v of [values,[...values].reverse()]){let runs=[],black=false,count=0;for(const x of v){const b=x<threshold;if(b!==black){if(count)runs.push(count);count=0;black=b;}count++;}if(count)runs.push(count);if(v[0]>=threshold)runs.shift();const id=decodeRuns(runs);if(id)return id;}return '';
}
export async function pictureCanvas(file,max=1700){
 let image,dispose=()=>{};try{image=await createImageBitmap(file);dispose=()=>image.close();}catch{const url=URL.createObjectURL(file);try{image=new Image();image.src=url;await image.decode();dispose=()=>URL.revokeObjectURL(url);}catch(e){URL.revokeObjectURL(url);throw e;}}
 try{const c=document.createElement('canvas'),ratio=Math.min(1,max/Math.max(image.width,image.height));c.width=Math.max(1,Math.round(image.width*ratio));c.height=Math.max(1,Math.round(image.height*ratio));c.getContext('2d').drawImage(image,0,0,c.width,c.height);return c;}finally{dispose();}
}
export async function scanISBN(canvas){
 if('BarcodeDetector'in globalThis){try{const found=await new BarcodeDetector({formats:['ean_13']}).detect(canvas);const hit=found.map(x=>isbnValid(x.rawValue)).find(Boolean);if(hit)return hit;}catch{}}
 const {width:w,height:h}=canvas,rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data;const gray=(x,y)=>{const i=(y*w+x)*4;return (rgba[i]*299+rgba[i+1]*587+rgba[i+2]*114)/1000;};
 for(const vertical of [false,true]){const n=vertical?h:w,m=vertical?w:h;if(n<95)continue;for(let y=0;y<15;y++){const pos=Math.min(m-1,Math.floor(m*(.12+.054*y))),line=new Float32Array(n);for(let x=0;x<n;x++)line[x]=vertical?gray(pos,x):gray(x,pos);const id=decodeLine(line);if(id)return id;}}
 return '';
}
export function isbnFromText(t){for(const m of String(t).matchAll(/(?:97[89](?:[\s-]*\d){10}|\d(?:[\s-]*\d){8}[\s-]*[\dX])(?=\D|$)/gi)){const id=isbnValid(m[0]);if(id)return id;}return '';}
let ocrBusy=false;
export async function recognizeText(canvas,onProgress=()=>{}){
 if(ocrBusy)throw Error('Hay otro reconocimiento en proceso.');ocrBusy=true;
 let worker,timeout;
 try{
  const {default:Tesseract}=await import('./vendor/ocr/tesseract.esm.min.js');
  const base=new URL('./vendor/ocr/',import.meta.url),opts={workerPath:new URL('worker.min.js',base).href,corePath:new URL('tesseract-core-lstm.js',base).href,workerBlobURL:false,cacheMethod:'none',logger:m=>onProgress(m.status==='recognizing text'?'Reconociendo texto · '+Math.round(m.progress*100)+'%':'Preparando OCR…')};
  async function run(lang,langPath){
   let abandoned=false,created,fail;const failed=new Promise((_,reject)=>{fail=e=>{abandoned=true;reject(Error(String(e)));};});
   const task=(async()=>{created=await Tesseract.createWorker(lang,1,{...opts,errorHandler:fail,...(langPath?{langPath}:{cacheMethod:'write'})});if(abandoned){await created.terminate();throw Error('OCR cancelado por tiempo');}worker=created;const {data}=await worker.recognize(canvas);return data.text.trim();})();
   try{return await Promise.race([task,failed,new Promise((_,reject)=>{timeout=setTimeout(()=>{abandoned=true;reject(Error('Tiempo límite del OCR'));},60000);})]);}
   finally{clearTimeout(timeout);if(created){try{await created.terminate();}catch{}}worker=null;}
  }
  // Spanish language data downloaded from the Tesseract language repository; no photo is uploaded.
  try{return {text:await run('spa'),language:'es'};}catch{onProgress('Modelo español no disponible · usando modelo latino local…');return {text:await run('eng',base.href.replace(/\/$/,'')),language:'eng'};}
 }finally{ocrBusy=false;if(worker)try{await worker.terminate();}catch{}}
}
