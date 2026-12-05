import {STATIONS,MODELS,HOUR,loadAirportRuns,loadAirportRun,airportProfile} from './bufkit.js';

const utc=t=>new Date(t).toISOString().slice(5,16).replace('T',' ')+'Z';
export function createAirportPicker(el,openProfile,mapContext){
 const panel=el('airport-panel'),station=el('airport-station'),run=el('airport-run'),hour=el('airport-hour'),button=el('airport-open'),status=el('airport-status'),match=el('airport-match');
 let runs=[], current=null, request=null, generation=0, active=false, loading=false, message='';
 const cache=new Map();
 function setupStations(){if(!station.options.length)station.replaceChildren(...Object.entries(STATIONS).map(([id,name])=>new Option(id+' · '+name,id)));}
 function controls(){
  const selected=run.value, matching=runs.filter(r=>r.station===station.value);
  run.replaceChildren(...matching.map(r=>new Option(MODELS[r.model]+' · '+utc(r.init),r.id)));
  if(matching.some(r=>r.id===selected))run.value=selected;
  run.disabled=!matching.length;
  leads();
 }
 function matchCandidate(){
  const context=mapContext?.(),model={HRRR:'hrrr',RRFSH:'rrfs'}[context?.model];
  if(!context||!model||context.valid!==context.init+context.hour*HOUR)return null;
  return runs.find(r=>r.station===station.value&&r.model===model&&r.init===context.init&&r.hours.includes(context.hour))??null;
 }
 function updateMatch(){
  match.disabled=!matchCandidate()||loading||!active;
  match.title=match.disabled?'The exact displayed model, initialization and lead must be in the airport cache.':'Select the same model, initialization and lead as the displayed map.';
 }
 match.onclick=()=>{
  const exact=matchCandidate(),context=mapContext?.();
  if(!exact||!context||match.disabled)return;
  run.value=exact.id;leads();hour.value=String(context.hour);
 };
 function leads(){
  const lastHour=hour.value;
  current=runs.find(r=>r.id===run.value)??null;
  hour.replaceChildren(...(current?.hours??[]).map(h=>new Option('F'+String(h).padStart(2,'0')+' · '+utc(current.init+h*HOUR),String(h))));
  if(current?.hours.includes(Number(lastHour))&&lastHour!=='')hour.value=lastHour;
  hour.disabled=!current;
  button.disabled=!current||loading||!active;updateMatch();
  status.textContent=loading?message:current?'Station forecast, not an observation or the map point. Cached runs only.':message||'No cached runs for this airport.';
 }
 function cancel(){
  ++generation;request?.controller.abort();clearTimeout(request?.timer);request=null;loading=false;message='';
 }
 function start(text){
  cancel();const c=new AbortController(), n=generation;
  request={controller:c,timer:setTimeout(()=>c.abort(),12000)};message=text;loading=true;leads();return {n,signal:c.signal};
 }
 async function refresh(){
  if(!panel.open||!active||loading)return;
  const {n,signal}=start('Checking cached airport runs…');
  try{const data=await loadAirportRuns(signal);if(n!==generation)return;runs=data;message='';}
  catch{if(n!==generation)return;runs=[];message='Airport cache unavailable. Map-point soundings are unaffected.';}
  finally{if(n===generation){clearTimeout(request?.timer);request=null;loading=false;controls();}}
 }
 async function load(){
  if(!current||button.disabled)return;
  const selected=current, lead=Number(hour.value), {n,signal}=start('Loading the selected airport run…');
  try{
   let file=cache.get(selected.id);
   if(!file||!file.profiles.has(lead)){
    file=await loadAirportRun(selected,signal);
    if(n!==generation)return;
    cache.set(selected.id,file);if(cache.size>8)cache.delete(cache.keys().next().value);
   }
   if(n===generation)openProfile(airportProfile(file,selected,lead),selected,file);
  }catch(e){if(n===generation)message='Airport sounding unavailable: '+e.message;}
  finally{if(n===generation){
   clearTimeout(request?.timer);request=null;loading=false;const error=message.startsWith('Airport sounding unavailable:')?message:'';
   message='';leads();if(error)status.textContent=error;
  }}
 }
 panel.addEventListener('toggle',()=>{if(panel.open&&active)void refresh();else if(!panel.open){cancel();leads();}});
 station.onchange=()=>{cancel();controls();if(!runs.length)void refresh();};
 run.onchange=()=>{cancel();leads();};hour.onchange=()=>{cancel();leads();};
 button.onclick=()=>void load();
 return {updateMatch,setActive(v){if(v===active)return;active=v;if(v){setupStations();if(panel.open)void refresh();}else{cancel();leads();}}};
}
