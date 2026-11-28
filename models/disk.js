// Optional best-effort local cache of compressed, cycle-specific GRIB byte ranges.
export const DISK_LIMIT=128*1024*1024;
export const DISK_TTL=48*60*60*1000;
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
export async function readRange(key){
  try{
    const d=await db();if(!d)return null;
    const tx=d.transaction(['data','meta'],'readonly');
    const [data,meta]=await Promise.all([value(tx.objectStore('data').get(key)),value(tx.objectStore('meta').get(key))]);
    return meta&&Date.now()-meta.saved<DISK_TTL&&data instanceof ArrayBuffer&&data.byteLength===meta.bytes?data:null;
  }catch{return null;}
}
let queue=Promise.resolve(), queued=0;
export function writeRange(key,data){
  if(!(data instanceof ArrayBuffer)||data.byteLength>DISK_LIMIT||queued>=3)return;
  ++queued;
  queue=queue.then(async()=>{
    const d=await db();if(!d)return;
    await new Promise((resolve,reject)=>{
      const tx=d.transaction(['data','meta'],'readwrite');
      tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
      const meta=tx.objectStore('meta'), store=tx.objectStore('data');
      const req=meta.getAll();
      req.onsuccess=()=>{
        const now=Date.now();
        for(const old of diskEvictions(req.result,key,data.byteLength,now)){meta.delete(old);store.delete(old);}
        meta.put({key,bytes:data.byteLength,saved:now});
        store.put(data,key);
      };
    });
  }).catch(()=>{}).finally(()=>{--queued;});
}
