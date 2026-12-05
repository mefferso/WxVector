import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {STATIONS,HOUR,runId,parseBufkit,readManifest} from '../soundings/bufkit.js';

const upstream='https://www.meteo.psu.edu/data/weather/bufkit/';
const published='https://mefferso.github.io/WxVector/bufkit/';
const out=resolve(process.argv[2]??'dist/bufkit');
const now=Date.now(), maxAge=36*HOUR, keep=4;
const stationList=Object.keys(STATIONS);
const cycles=['00','06','12','18'];
const sources=stationList.flatMap(station=>['hrrr','rrfs'].flatMap(model=>
 ['',...cycles.map(c=>c+'/')].map(dir=>({station,model,cycle:dir.slice(0,2),url:upstream+model.toUpperCase()+'/'+dir+model+'_'+station.toLowerCase()+'.buf'}))
));
async function batch(jobs,limit,fn){
 let next=0;await Promise.all(Array.from({length:Math.min(jobs.length,limit)},async()=>{
  while(next<jobs.length)await fn(jobs[next++]);
 }));
}
async function get(url){
 const response=await fetch(url,{signal:AbortSignal.timeout(16000),cache:'no-cache',redirect:'error'});
 if(!response.ok)throw Error('HTTP '+response.status);
 const declared=Number(response.headers.get('content-length'));if(declared>1500000)throw Error('File too large');
 const raw=await response.text();if(raw.length>1500000)throw Error('File too large');
 return raw;
}
const fresh=init=>init<=now+10*60000&&init>=now-maxAge;
const runs=new Map();
function store(raw,station,model,expectedInit,cycle){
 const b=parseBufkit(raw,station,expectedInit);
 if(!fresh(b.init))return;
 if(cycle&&new Date(b.init).toISOString().slice(11,13)!==cycle)throw Error('Upstream returned a different initialization');
 const id=runId(station,model,b.init), old=runs.get(id);
 // Don't let an earlier/shorter snapshot clobber a more complete run.
 if(!old||(b.hours.length>old.hours.length&&old.hours.every(h=>b.hours.includes(h))))runs.set(id,{station,model,init:b.init,hours:b.hours,id,raw});
}
function kept(rows){
 const counts=new Map();
 return [...rows].sort((a,b)=>b.init-a.init).filter(r=>{
  const key=r.station+'-'+r.model,n=counts.get(key)??0;
  if(n>=keep)return false;counts.set(key,n+1);return true;
 });
}
let previous=[];
try{previous=readManifest(JSON.parse(await get(published+'manifest.json'))).filter(r=>fresh(r.init));}
catch(e){console.log('No accessible previous airport catalog:',e.message);}
let errors=0;
await batch(sources,8,async ({url,station,model,cycle})=>{
 try{store(await get(url),station,model,undefined,cycle);}
 catch(e){errors++;console.warn(station,model,cycle||'rolling',e.message);}
});
const preferred=kept([...new Map([...previous.map(r=>[r.id,r]),...runs]).values()]);
await batch(preferred.filter(r=>previous.some(p=>p.id===r.id&&p.hours.length>=(runs.get(r.id)?.hours.length??0))),8,async r=>{
 try{store(await get(published+r.id+'.buf'),r.station,r.model,r.init);}
 catch(e){console.warn('Could not retain',r.id,e.message);}
});
const final=kept(runs.values());
if(!final.length)throw Error('No verified fresh airport runs: refusing to publish an empty BUFKIT cache');
await mkdir(out,{recursive:true});
await Promise.all(final.map(r=>writeFile(resolve(out,r.id+'.buf'),r.raw)));
await writeFile(resolve(out,'manifest.json'),JSON.stringify({version:1,generatedAt:new Date(now).toISOString(),runs:final.map(({station,model,init,hours})=>({station,model,init,hours}))}));
console.log('Airport profiles:',final.length,'runs across',new Set(final.map(r=>r.station)).size,'airports;',errors,'upstream fetch/validation errors');
