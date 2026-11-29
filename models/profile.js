import {MODELS,runPrefix} from './source.js';
import {gridGeometry,storageIndex} from './grid.js';
import {rangeHeader,unpack,fieldPlan} from './grib.js';
import {fixedFromFields} from '../soundings/severe.js';
import {dewFromRH,dewFromMix} from '../soundings/physics.js';
const K=273.15, MPS_TO_KT=1.943844492;
export function profileURLs(model,init,hour){
 if(!['HRRR','RRFSH'].includes(model)||!Number.isInteger(hour)||hour<0)throw Error('Point soundings require HRRR or RRFS Hourly.');
 const cfg=MODELS[model],suffix=String(hour).padStart(cfg.digits,'0')+cfg.ext;
 const surface=cfg.root+runPrefix(model,init)+suffix;
 const pressure=model==='HRRR'?surface.replace('wrfsfcf','wrfprsf'):cfg.root+runPrefix(model,init,'wind850')+suffix;
 return {surface,pressure};
}
const valid=(record,cycle,hour)=>record.date===cycle&&(hour===0?record.time==='anl'||record.time==='0 hour fcst':record.time===hour+' hour fcst');
export function planProfile(surface,pressure,init,hour){
 const cycle=new Date(init).toISOString().slice(0,13).replace(/[-T]/g,'');
 const s=surface.filter(r=>valid(r,cycle,hour)),p=pressure.filter(r=>valid(r,cycle,hour));
 const find=(rows,variable,level)=>rows.find(r=>r.variable===variable&&r.level===level);
 const specs=[['p','PRES','surface'],['z','HGT','surface'],['t','TMP','2 m above ground'],['td','DPT','2 m above ground'],['rh','RH','2 m above ground'],['u','UGRD','10 m above ground'],['v','VGRD','10 m above ground']];
 const ground={};
 for(const [key,variable,level] of specs){const r=find(s,variable,level)||find(p,variable,level);if(r)ground[key]={record:r,file:s.includes(r)?'surface':'pressure'};}
 if(ground.td)delete ground.rh;
 const levels=[...new Set(p.flatMap(r=>/^\d+(?:\.\d+)? mb$/.test(r.level)?[Number(r.level.split(' ')[0])]:[]))].sort((a,b)=>b-a);
 const pressureRows=[];
 for(const level of levels){
  const records={};
  for(const [key,variable] of [['t','TMP'],['td','DPT'],['rh','RH'],['q','SPFH'],['u','UGRD'],['v','VGRD'],['z','HGT']]){
   const r=find(p,variable,level+' mb');if(r)records[key]={record:r,file:'pressure'};
  }
  if(records.td){delete records.rh;delete records.q;}else if(records.rh)delete records.q;
  if(records.t&&records.z)pressureRows.push({p:level,records});
 }
 if(!ground.p||!ground.z||!ground.t||pressureRows.length<3)throw Error('Required surface or pressure-level records unavailable at this run/lead.');
 return {ground,pressureRows};
}
// Section 3 resolution/component flags, WMO templates 3.0 and 3.30.
// Use actual encoded flags, never infer wind orientation from model name.
export function gridRelative(buffer){
 const view=new DataView(buffer);let i=16;
 while(i+5<=view.byteLength-4){const len=view.getUint32(i),section=view.getUint8(i+4);
  if(len<5||i+len>view.byteLength)throw Error('Invalid GRIB section length');
  if(section===3){const template=view.getUint16(i+12);const offset=template===30?46:template===0?54:null;if(offset===null||offset>=len)throw Error('Unknown wind grid flags');return Boolean(view.getUint8(i+offset)&8);}
  i+=len;
 }throw Error('Wind grid definition missing');
}
export function rotateWind(u,v,grid,lon,relative){
 if(!relative||grid.kind==='latlon')return [u,v];
 if(grid.kind!=='lambert')throw Error('Unsupported grid-relative wind projection');
 const rad=Math.PI/180,a=grid.latin1*rad,b=grid.latin2*rad;
 const n=Math.abs(a-b)<1e-8?Math.sin(a):Math.log(Math.cos(a)/Math.cos(b))/Math.log(Math.tan(Math.PI/4+b/2)/Math.tan(Math.PI/4+a/2));
 const delta=((((lon-grid.loV+180)%360)+360)%360)-180;
 const angle=n*delta*rad;
 return [u*Math.cos(angle)+v*Math.sin(angle),-u*Math.sin(angle)+v*Math.cos(angle)];
}
export function sampleRecord(buffer,record,init,target){
 const {grid,values}=unpack(buffer,record,init),geo=gridGeometry(grid);
 const [i,j]=geo.fractional(...target).map(Math.round);
 if(i<0||i>=grid.ni||j<0||j>=grid.nj)throw Error('Requested point is outside the model grid');
 const value=values[storageIndex(grid,i,j)],coords=geo.coordinate(i,j);
 return {value:Number.isFinite(value)?value:null,coords,grid,relative:['UGRD','VGRD'].includes(record.variable)?gridRelative(buffer):false};
}
function finish(row,p,coords){
 const value=k=>row[k]?.value??null,t=value('t')===null?null:value('t')-K;
 let td=value('td')===null?null:value('td')-K;
 if(td===null&&t!==null&&value('rh')!==null)td=dewFromRH(t,value('rh'));
 if(td===null&&value('q')>0&&value('q')<1)td=dewFromMix(p,value('q')/(1-value('q')));
 let u=value('u'),v=value('v');
 if(u!==null&&v!==null){
  if(row.u.relative!==row.v.relative)throw Error('Inconsistent U/V component flags');
  [u,v]=rotateWind(u*MPS_TO_KT,v*MPS_TO_KT,row.u.grid,coords[0],row.u.relative);
 }else u=v=null;
 return {p,z:value('z'),t,td,u,v};
}
// Bounded-concurrency pool: at most `limit` jobs in flight, results in
// input order, abort-aware (no new jobs start after the signal fires).
export async function runPool(items,limit,fn,signal){
 const out=new Array(items.length);let next=0;
 async function worker(){while(next<items.length){if(signal?.aborted)throw new DOMException('Canceled','AbortError');const i=next++;out[i]=await fn(items[i],i);}}
 await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));
 return out;
}
export async function extractProfile({model,init,hour,target,signal,indexFor,rangeFor,progress=()=>{},planOnly=false,maxBytes=512*1024*1024}){
 const urls=profileURLs(model,init,hour);
 const [surface,pressure]=await Promise.all([indexFor(urls.surface,signal),indexFor(urls.pressure,signal)]);
 const plan=planProfile(surface,pressure,init,hour);
 let fixedPlan=[];try{fixedPlan=fieldPlan(surface,'stpFixed',init,hour);}catch{}
 const nativeFields=Object.fromEntries(fixedPlan.map((record,i)=>['stp'+i,{record,file:'surface'}]));
 let coords=null,bytes=0,planned=0,done=0,networkBytes=0;
 const unique=new Map();
 for(const entries of [plan.ground,nativeFields,...plan.pressureRows.map(r=>r.records)])for(const {record,file} of Object.values(entries)){
  if(record.end===undefined||record.end<record.offset)throw Error('Unbounded GRIB record in profile; refusing full-file download');
  const key=urls[file]+'|'+rangeHeader(record);
  if(!unique.has(key))unique.set(key,{url:urls[file],range:rangeHeader(record),size:record.end-record.offset+1});
 }
 planned=[...unique.values()].reduce((a,b)=>a+b.size,0);
 if(planned>maxBytes)throw Error('Full profile requires '+Math.ceil(planned/1048576)+' MiB of GRIB ranges; above 512 MiB safety limit.');
 if(planOnly)return {planned,total:unique.size};
 progress({done:0,total:unique.size,planned,networkBytes:0});
 // Download every unique range up front with bounded parallelism (the old
 // path awaited each of ~206 ranges serially, level by level). Sampling and
 // decoding then run locally in level order; all pressure levels and native
 // geopotential heights are preserved.
 const buffers=new Map();
 await runPool([...unique.entries()],8,async([key,entry])=>{
  const r=await rangeFor(entry.url,entry.range,signal);
  buffers.set(key,r.buffer);bytes+=r.buffer.byteLength;networkBytes+=r.networkBytes||0;done++;
  progress({done,total:unique.size,planned,networkBytes});
 },signal);
 async function getRow(entries){
  const out={};
  for(const [key,{record,file}] of Object.entries(entries)){
   if(signal.aborted)throw new DOMException('Canceled','AbortError');
   const id=urls[file]+'|'+rangeHeader(record),b=buffers.get(id);
   if(!b)throw Error('Profile range missing after download');
   const hit=sampleRecord(b,record,init,target);
   if(!coords)coords=hit.coords;
   if(Math.abs(coords[0]-hit.coords[0])>0.01||Math.abs(coords[1]-hit.coords[1])>0.01)throw Error('Profile fields sample different native grid cells');
   out[key]=hit;
  }
  return out;
 }
 const g=await getRow(plan.ground);
 if(g.p.value===null||g.z.value===null||g.t.value===null)throw Error('Surface pressure, height or temperature missing at requested point');
 const ground=finish(g,g.p.value/100,coords);
 // Lowest thermodynamic point is 2 m; 10 m winds act as the surface-wind proxy.
 const levels=[ground];
 let nativeFixedSTP=null;
 if(fixedPlan.length){try{const r=await getRow(nativeFields);const vals=fixedPlan.map((_,i)=>r['stp'+i]?.value);const val=fixedFromFields(...vals);nativeFixedSTP=Number.isFinite(val)?val:null;}catch(e){if(signal.aborted)throw e;}}
 for(const row of plan.pressureRows){
  if(row.p>=ground.p)continue;
  const data=await getRow(row.records),level=finish(data,row.p,coords);
  if(level.z!==null&&level.z>=ground.z&&level.t!==null)levels.push(level);
 }
 if(levels.length<4)throw Error('Insufficient above-ground model profile');
 return {levels,nativeFixedSTP,base:ground.z,coords,init,valid:init+hour*3600000,hour,model,bytes,networkBytes,planned,source:model==='HRRR'?'NOAA HRRR pressure levels':'NOAA RRFS Hourly pressure levels'};
}
