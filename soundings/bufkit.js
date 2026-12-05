export const HOUR = 3600000;
export const STATIONS = Object.freeze({KMSY:'New Orleans',KBTR:'Baton Rouge',KGPT:'Gulfport',KMCB:'McComb',KNEW:'Lakefront',KMOB:'Mobile'});
export const MODELS = Object.freeze({hrrr:'HRRR',rrfs:'RRFS Hourly'});
const NUMERIC = /^-?\d+(?:\.\d+)?$/;
const valid = (v,a,b) => Number.isFinite(v) && v>=a && v<=b;
export function runId(station,model,init){
 if(!Object.hasOwn(STATIONS,station)||!Object.hasOwn(MODELS,model)||!valid(init,Date.UTC(2020,0),Date.UTC(2100,0))||init%HOUR)throw Error('Invalid airport sounding identity');
 return station+'-'+model+'-'+new Date(init).toISOString().slice(0,13).replace(/[-T]/g,'');
}
export function parseBufkit(raw,station,expectedInit){
 if(typeof raw!=='string'||raw.length>1500000||!Object.hasOwn(STATIONS,station))throw Error('Invalid BUFKIT response');
 const head=raw.match(/^SNPARM\s*=\s*(.+)$/m);
 const columns=head?.[1].trim().split(';').map(s=>s.trim())??[];
 const pCol=columns.indexOf('PRES'), tCol=columns.indexOf('TMPC'), tdCol=columns.indexOf('DWPC'), dCol=columns.indexOf('DRCT'), sCol=columns.indexOf('SKNT'), zCol=columns.indexOf('HGHT');
 if([pCol,tCol,tdCol,dCol,sCol,zCol].some(i=>i<0)||columns.length>20)throw Error('Unsupported BUFKIT columns');
 const sections=raw.replace(/\r/g,'').split(/(?=^STID\s*=)/m).slice(1);
 const profiles=new Map();let init, coords, base;
 for(const section of sections){
  // A permissive blank before the header is allowed, not blank data columns.
  const header=section.trimStart().match(/^STID\s*=\s*(\S+).*?\bTIME\s*=\s*(\d{2})(\d{2})(\d{2})\/(\d{2})(\d{2})\b/);
  const lead=section.match(/^STIM\s*=\s*(\d+)\s*$/m);
  const loc=section.match(/^SLAT\s*=\s*(-?[\d.]+)\s+SLON\s*=\s*(-?[\d.]+)\s+SELV\s*=\s*(-?[\d.]+)/m);
  if(!header||header[1]!==station||!lead||!loc)throw Error('BUFKIT station or forecast metadata mismatch');
  const parts=header.slice(2).map(Number), [yy,mm,dd,hh,min]=parts;
  const hour=Number(lead[1]), time=Date.UTC(2000+yy,mm-1,dd,hh,min);
  if(!valid(hour,0,120)||min!==0||new Date(time).toISOString().slice(2,16).replace(/[-T:]/g,'')!==header.slice(2).join(''))throw Error('Invalid BUFKIT forecast time');
  const thisInit=time-hour*HOUR, [lat,lon,z0]=loc.slice(1).map(Number);
  if(init===undefined){init=thisInit;coords=[lon,lat];base=z0;}
  if(thisInit!==init||(expectedInit!=null&&thisInit!==expectedInit)||profiles.has(hour)||coords[0]!==lon||coords[1]!==lat||base!==z0||!valid(lat,25,35)||!valid(lon,-97,-83)||!valid(base,-30,500))throw Error('Inconsistent BUFKIT run or location');
  const lines=section.split('\n');
  const start=lines.findIndex(l=>l.trim().split(/\s+/)[0]==='PRES');
  if(start<0)throw Error('Missing BUFKIT profile header');
  let i=start, labels=[];
  while(i<lines.length&&labels.length<columns.length){labels.push(...lines[i++].trim().split(/\s+/).filter(Boolean));}
  if(labels.join(';')!==columns.join(';'))throw Error('Unexpected BUFKIT profile column order');
  const values=[];
  for(;i<lines.length;i++){
   const line=lines[i].trim();
   if(!line)break;
   const tokens=line.split(/\s+/);
   if(!tokens.every(x=>NUMERIC.test(x)))break;
   values.push(...tokens.map(Number));
  }
  if(values.length%columns.length)throw Error('Truncated BUFKIT profile row');
  const levels=[];
  for(let j=0;j<values.length;j+=columns.length){
   const [p,t,td,d,s,z]=[pCol,tCol,tdCol,dCol,sCol,zCol].map(k=>values[j+k]);
   if(!valid(p,1,1100)||!valid(t,-135,70)||!valid(z,-100,60000))continue;
   if(levels.length&&(p>=levels.at(-1).p||z<=levels.at(-1).z))continue;
   const wind=valid(d,0,360)&&valid(s,0,400), rad=d*Math.PI/180;
   levels.push({p,t,td:valid(td,-150,70)?td:null,z,u:wind?-s*Math.sin(rad):null,v:wind?-s*Math.cos(rad):null});
  }
  if(levels.length<10||levels[0].p<850||levels.at(-1).p>350)throw Error('Incomplete BUFKIT profile');
  profiles.set(hour,{hour,valid:time,levels});
 }
 if(!profiles.has(0)||profiles.size<2)throw Error('BUFKIT run has no complete F00 and forecast lead');
 return {station,init,coords,base,hours:[...profiles.keys()].sort((a,b)=>a-b),profiles};
}
export function readManifest(data){
 if(data?.version!==1||!Array.isArray(data.runs)||data.runs.length>180)throw Error('Invalid airport sounding catalog');
 const seen=new Set();
 return data.runs.map(({station,model,init,hours})=>{
  const id=runId(station,model,init);
  if(seen.has(id)||!Array.isArray(hours)||hours.length<2||hours[0]!==0||hours.some((h,i)=>!Number.isInteger(h)||h<0||h>120||(i&&h<=hours[i-1])))throw Error('Invalid airport sounding run');
  seen.add(id);return {station,model,init,hours,id};
 }).sort((a,b)=>b.init-a.init||a.model.localeCompare(b.model));
}
const BASE = new URL('./bufkit/', documentBase());
function documentBase(){return typeof document==='undefined'?'https://example.invalid/':document.baseURI;}
async function getAsset(name,signal){
 const r=await fetch(new URL(name,BASE),{signal,cache:'no-cache',credentials:'same-origin'});
 if(!r.ok)throw Error('Airport data HTTP '+r.status);
 const raw=await r.text();if(raw.length>1500000)throw Error('Airport response exceeded size limit');
 return raw;
}
export async function loadAirportRuns(signal){return readManifest(JSON.parse(await getAsset('manifest.json',signal)));}
export async function loadAirportRun(run,signal){
 const raw=await getAsset(runId(run.station,run.model,run.init)+'.buf',signal);
 return {...parseBufkit(raw,run.station,run.init),bytes:new TextEncoder().encode(raw).length};
}
export function airportProfile(file,run,hour){
 const p=file.profiles.get(hour);
 if(!run.hours.includes(hour)||!p||file.station!==run.station||file.init!==run.init||p.valid!==run.init+hour*HOUR)throw Error('Exact airport run and valid hour unavailable');
 return {...p,init:file.init,coords:file.coords,base:file.base,bytes:file.bytes,source:'Penn State BUFKIT · '+run.station+' · '+MODELS[run.model],provider:'bufkit'};
}
