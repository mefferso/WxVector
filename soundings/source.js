const ROOT='https://mesonet.agron.iastate.edu/';
export const CATALOG=ROOT+'geojson/network/RAOB.geojson';
export const soundingURL=(id,time)=>ROOT+'json/raob.py?'+new URLSearchParams({station:id,ts:new Date(time).toISOString().replace('.000','')});
export const cycles=(now=Date.now(),count=6)=>Array.from({length:count},(_,i)=>Math.floor(now/43200000)*43200000-i*43200000);
const number=(x,min,max)=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x))&&Number(x)>=min&&Number(x)<=max?Number(x):null;
export function parseCatalog(j){
 if(j?.type!=='FeatureCollection'||!Array.isArray(j.features))throw Error('Invalid RAOB catalog');
 return {type:'FeatureCollection',features:j.features.flatMap(f=>{
  const p=f.properties||{},id=String(p.sid||f.id||''),c=f.geometry?.coordinates;
  if(p.country!=='US'||p.online!==true||p.archive_end||!(/^[A-Z0-9]{3,4}$/.test(id))||f.geometry?.type!=='Point'||!Array.isArray(c)||!Number.isFinite(c[0])||!Number.isFinite(c[1]))return [];
  return [{type:'Feature',geometry:{type:'Point',coordinates:c.slice(0,2)},properties:{id,name:String(p.sname||id),elevation:number(p.elevation,-500,6000)}}];
 })};
}
export function parseRaob(j,id,time){
 const profile=j?.profiles?.find(p=>p.station===id&&Date.parse(p.valid)===time);
 if(!Array.isArray(profile?.profile))return null;
 const levels=profile.profile.flatMap(r=>{
  const p=number(r.pres,1,1100);if(p===null)return [];
  const z=number(r.hght,-500,50000),t=number(r.tmpc,-120,70),td=number(r.dwpc,-150,70),d=number(r.drct,0,360),s=number(r.sknt,0,400);
  return [{p,z,t,td,u:d===null||s===null?null:-s*Math.sin(d*Math.PI/180),v:d===null||s===null?null:-s*Math.cos(d*Math.PI/180)}];
 }).sort((a,b)=>b.p-a.p);
 return levels.filter(r=>r.t!==null).length>=3?{levels,valid:time,source:'IEM RAOB (SPC / IGRA)',id}:null;
}
export async function getJSON(url,signal){
 const response=await fetch(url,{signal,credentials:'omit',cache:'no-cache'});
 if(!response.ok)throw Error('Source HTTP '+response.status);
 const raw=await response.text();
 if(raw.length>2000000)throw Error('Sounding response exceeds size limit');
 return {data:JSON.parse(raw),bytes:new TextEncoder().encode(raw).length};
}
export async function getRaob(id,time,signal){
 const {data,bytes}=await getJSON(soundingURL(id,time),signal);
 const profile=parseRaob(data,id,time);
 return profile?{...profile,bytes}:null;
}
