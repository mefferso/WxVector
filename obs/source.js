import {validPublicToken} from './credentials.js';
export const REGIONS={local:[-94,27,-85,33.5],gulf:[-98,25,-81,35],se:[-105,23,-72,40]};
export const MAX_AGE=90*60000;
export const VARIABLES={temp:'air_temp',dew:'dew_point_temperature',wind:'wind_speed',direction:'wind_direction',gust:'wind_gust',slp:'sea_level_pressure'};
const numeric=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
function coordinate(x){return x==null||String(x).trim()===''?NaN:Number(x);}
function convert(value,unit,key){
 const u=String(unit||'').toLowerCase().replace(/\s/g,'');
 if(key==='temp'||key==='dew'){
   if(['f','°f','fahrenheit'].includes(u))return value;
   if(['c','°c','celsius'].includes(u))return value*1.8+32;
   if(u==='k')return (value-273.15)*1.8+32;
 }else if(key==='direction'){
   if(['degree','degrees','deg','°','degrees_true'].includes(u)&&value>=0&&value<=360)return value%360;
 }else if(key==='slp'){
   if(['mb','hpa','millibar','millibars'].includes(u))return value;
   if(u==='pa')return value/100;
   if(u==='inhg')return value*33.8638867;
 }else if(value>=0){
   if(['kt','kts','knots','knot'].includes(u))return value;
   if(['m/s','mps','ms-1'].includes(u))return value*1.94384449;
   if(u==='mph')return value/1.15077945;
   if(['km/h','kph'].includes(u))return value/1.852;
 }
 return null;
}
function candidates(station,units,key,now){
 const variable=VARIABLES[key], re=new RegExp('^'+variable+'_value_[0-9]+d?$');
 return Object.entries(station.OBSERVATIONS||{}).filter(([name])=>re.test(name)).flatMap(([name,o])=>{
   const time=Date.parse(o?.date_time),raw=numeric(o?.value);
   if(raw===null||!Number.isFinite(time)||time>now+120000||now-time>MAX_AGE)return [];
   const value=convert(raw,units[variable],key);
   return value===null?[]:[{value,time,sensor:name,derived:name.endsWith('d')}];
 }).sort((a,b)=>b.time-a.time||Number(a.derived)-Number(b.derived)||a.sensor.localeCompare(b.sensor));
}
export function parseStations(payload,now=Date.now()){
 const units=payload?.UNITS||{};
 if(Number(payload?.SUMMARY?.RESPONSE_CODE)===2)return [];
 if(Number(payload?.SUMMARY?.RESPONSE_CODE)!==1||!Array.isArray(payload.STATION))throw new Error('Synoptic observation request unsuccessful.');
 const rows=[];
 for(const s of payload.STATION){
   // Fail closed: do not display observations from restricted stations.
   if(s.RESTRICTED!==false)continue;
   const lon=coordinate(s.LONGITUDE),lat=coordinate(s.LATITUDE);
   if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90||typeof s.STID!=='string')continue;
   const fields={};
   for(const key of Object.keys(VARIABLES))fields[key]=candidates(s,units,key,now)[0]||null;
   // Match speed/direction from the same sensor index and nearby observation time.
   const speeds=candidates(s,units,'wind',now),dirs=candidates(s,units,'direction',now);
   let pair=null;
   for(const speed of speeds){
     const d=dirs.find(d=>d.sensor.split('_value_')[1]===speed.sensor.split('_value_')[1]&&Math.abs(d.time-speed.time)<=120000);
     if(d){pair={speed,direction:d};break;}
   }
   if(!Object.values(fields).some(Boolean))continue;
   rows.push({id:s.STID,name:typeof s.NAME==='string'?s.NAME:s.STID,network:String(s.MNET_ID||''),coordinates:[lon,lat],fields,pair});
 }
 return rows;
}
export async function fetchObservations(token,region,{signal,fetcher=globalThis.fetch,now=Date.now()}={}){
 if(!validPublicToken(token))throw new Error('Add a Synoptic public token under More.');
 const bbox=REGIONS[region];
 if(!bbox)throw new Error('Invalid observation region.');
 const url=new URL('https://api.synopticdata.com/v2/stations/latest');
 url.search=new URLSearchParams({token,bbox:bbox.join(','),vars:Object.values(VARIABLES).join(','),within:'90',units:'temp|F,speed|kts,pres|mb',qc:'on',qc_checks:'sl_range_check',qc_remove_data:'on',obtimezone:'utc'}).toString();
 try{
  const response=await fetcher(url.toString(),{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
  if(response.status===429)return {error:'Synoptic rate limit reached; automatic retry delayed.',retry:15*60000};
  if(response.status===401||response.status===403)return {error:'Synoptic access denied. Check your saved token.',retry:15*60000};
  if(!response.ok)return {error:'Synoptic HTTP '+response.status,retry:5*60000};
  const payload=await response.json();
  if(Number(payload?.SUMMARY?.RESPONSE_CODE)===200)return {error:'Synoptic authentication failed.',retry:15*60000};
  return {stations:parseStations(payload,now)};
 }catch{return {error:signal?.aborted?'Observation request canceled or timed out.':'Synoptic request failed. Check network and API access.',retry:5*60000};}
}
export function fresh(field,now=Date.now()){return field&&now-field.time<=MAX_AGE&&field.time<=now+120000?field:null;}
export function stationProperties(s,mode,now=Date.now()){
 const f=Object.fromEntries(Object.entries(s.fields).map(([key,value])=>[key,fresh(value,now)]));
 const speed=fresh(s.pair?.speed,now),dir=fresh(s.pair?.direction,now);
 const calm=f.wind&&f.wind.value<2.5;
 const wind=calm?0:speed&&dir?Math.min(200,Math.round(speed.value/5)*5):null;
 const field=mode==='plot'?null:f[mode];
 if(mode==='plot'&&!f.temp&&!f.dew&&!f.slp&&wind===null)return null;
 if(mode!=='plot'&&!field)return null;
 const format=(x,digits=0)=>x?x.value.toFixed(digits):'';
 return {id:s.id,temp:format(f.temp),dew:format(f.dew),slp:format(f.slp,1),label:format(field,mode==='slp'?1:0),
   pressureCode:f.slp?String(Math.round(f.slp.value*10)%1000).padStart(3,'0'):'',windIcon:wind===null?'':'wx-obs-wind-'+wind,
   direction:calm?0:dir?.value??0,oldest:Math.min(...Object.values(f).filter(Boolean).map(x=>x.time)),priority:s.network==='1'?1:0};
}
export function stationDetails(station,now=Date.now()){
 const labels={temp:['Temperature','°F'],dew:['Dewpoint','°F'],wind:['Wind speed','kt'],direction:['Wind from','° true'],gust:['Gust','kt'],slp:['Sea-level pressure','hPa']};
 return Object.entries(labels).flatMap(([key,[name,unit]])=>{const v=fresh(station.fields[key],now);return v?[{name,value:v.value.toFixed(1)+' '+unit,time:v.time,derived:v.derived}]:[];});
}
