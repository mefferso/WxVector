// Optional best-effort local cache of compressed, cycle-specific GRIB byte ranges.
export const DISK_LIMIT=128*1024*1024;
export const DISK_TTL=48*60*60*1000;
let diskLimit=DISK_LIMIT;
export function setDiskLimit(bytes){diskLimit=Math.max(DISK_LIMIT,Math.min(1024*1024*1024,Number(bytes)||DISK_LIMIT));void trimDisk();}
export function diskEvictions(records,key,bytes,now,limit=DISK_LIMIT){
  const remove=new Set(records.filter(r=>r.key===key||now-r.saved>=DISK_TTL).map(r=>r.key));
  const remaining=records.filter(r=>!remove.has(r.key)).sort((a,b)=>a.saved-b.saved);
  let total=remaining.reduce((sum,r)=>sum+r.bytes,0)+bytes;
  for(const r of remaining){if(total<=limit)break;remove.add(r.key);total-=r.bytes;}
  return [...remove];
}
let opening;
function db(){
  if(!globalThis.indexedDB)return Promise.resolve(null);
  return opening??=new Promise(resolve=>{
    const req=indexedDB.open('wxvector-grib-ranges-v1',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('data');req.result.createObjectStore('meta',{keyPath:'key'});};
    req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();opening=undefined;};resolve(req.result);};
    req.onerror=req.onblocked=()=>resolve(null);
  }).catch(()=>null);
}
const value=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
async function readEntry(key){
  try{
    const d=await db();if(!d)return null;
    const tx=d.transaction(['data','meta'],'readonly');
    const [data,meta]=await Promise.all([value(tx.objectStore('data').get(key)),value(tx.objectStore('meta').get(key))]);
    return meta&&Date.now()-meta.saved<DISK_TTL?{data,meta}:null;
  }catch{return null;}
}
export async function readRange(key){
  const hit=await readEntry(key);
  return hit?.data instanceof ArrayBuffer&&hit.data.byteLength===hit.meta.bytes?hit.data:null;
}
export async function readDecoded(key){
  const hit=await readEntry(key), r=hit?.data;
  return r?.values instanceof Float32Array&&r?.pixels instanceof Uint8Array&&r?.vertices instanceof Float32Array&&r?.table instanceof Uint8Array&&r.width*r.height===r.values.length&&r.pixels.length===r.values.length&&r.table.length===1024&&r.grid&&r.window&&r.renderGridKey?r:null;
}
let queue=Promise.resolve(), queued=0;
function mutate(fn){
  return db().then(d=>{
    if(!d)return;
    return new Promise((resolve,reject)=>{
      const tx=d.transaction(['data','meta'],'readwrite');
      tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
      const meta=tx.objectStore('meta'),store=tx.objectStore('data');
      const req=meta.getAll();
      req.onsuccess=()=>fn(req.result,meta,store);
    });
  }).catch(()=>{});
}
function trimDisk(){
  queue=queue.then(()=>mutate((rows,meta,store)=>{
    for(const old of diskEvictions(rows,'',0,Date.now(),diskLimit)){meta.delete(old);store.delete(old);}
  }));
  return queue;
}
export async function getDiskStats(){
  try{const d=await db();if(!d)return {available:false};const rows=await value(d.transaction('meta').objectStore('meta').getAll());return {available:true,bytes:rows.reduce((sum,r)=>sum+r.bytes,0),count:rows.length};}catch{return {available:false};}
}
function enqueue(key,data,bytes,clone=false){
  if(bytes>diskLimit||queued>=3)return;
  // The worker transfers display buffers immediately after enqueueing.
  // Copy only if a write slot is available; never retain detached arrays.
  if(clone){try{data=structuredClone(data);}catch{return;}}
  ++queued;
  queue=queue.then(()=>mutate((rows,meta,store)=>{
    if(bytes>diskLimit)return;
    const now=Date.now();
    for(const old of diskEvictions(rows,key,bytes,now,diskLimit)){meta.delete(old);store.delete(old);}
    meta.put({key,bytes,saved:now});store.put(data,key);
  })).catch(()=>{}).finally(()=>{--queued;});
}
export function writeRange(key,data){
  if(data instanceof ArrayBuffer)enqueue(key,data,data.byteLength);
}
export function writeDecoded(key,result){
  const bytes=result.values.byteLength+result.pixels.byteLength+result.vertices.byteLength+result.table.byteLength;
  enqueue(key,result,bytes,true);
}
