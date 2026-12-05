import {createAirportPicker} from './airport-ui.js';
import {CATALOG,cycles,getJSON,getRaob,parseCatalog} from './source.js';
import {renderSounding} from './chart.js';
import {discoverRuns,listForecast} from '../models/source.js';
import {indices} from './physics.js';
const empty={type:'FeatureCollection',features:[]};
export function createSoundings({panes,read,save,modelSelection}){
 const el=id=>document.getElementById(id),dialog=el('sounding-dialog'),host=el('sounding-chart'),table=el('sounding-indices');
 let visible=read('raob-enabled',false)===true,active=false,workspace=false,catalog=null,catalogTask=null,request=null,serial=0,selectedStation=null,profile=null,tab='skew',zoom=1;
 let selected=new Set(['SB','ML','MU']);const bound=new WeakSet(),cache=new Map();
 let profileSource=read('sounding-source','fast'),currentSelection=null;
 function draw(){
  for(const pane of panes()){
   const m=pane.map;
   if(!bound.has(pane)){bound.add(pane);m.on('style.load',draw);}
   if(!m.getSource('raob-sites')&&m.getLayer('model-grid')){
    m.addSource('raob-sites',{type:'geojson',data:empty,attribution:'Upper air: Iowa Environmental Mesonet'});
    m.addLayer({id:'raob-sites',type:'circle',source:'raob-sites',paint:{'circle-radius':7,'circle-color':'#aa7dff','circle-stroke-width':2,'circle-stroke-color':'#fff'}});
   }
   m.getSource('raob-sites')?.setData((workspace||visible)&&active?catalog||empty:empty);
  }
 }
 async function loadCatalog(){
  if(catalog||catalogTask||!active||(!workspace&&!visible))return;
  const c=new AbortController();catalogTask=c;const timer=setTimeout(()=>c.abort(),15000);
  try{const r=await getJSON(CATALOG,c.signal);catalog=parseCatalog(r.data);el('raob-status').textContent=catalog.features.length+' US upper-air sites · '+Math.round(r.bytes/1024)+' KiB catalog';}
  catch{el('raob-status').textContent='RAOB station catalog unavailable';}
  finally{clearTimeout(timer);if(catalogTask===c)catalogTask=null;draw();}
 }
 function sync(){draw();void loadCatalog();}
 function cancel(){serial++;request?.abort();request=null;el('sounding-load-model').hidden=true;el('sounding-load-model').onclick=null;}
 function display(p){
  profile=p;profile.analysis=indices(p.levels,p.base);const utc=t=>new Date(t).toISOString().replace('T',' ').slice(0,16)+'Z';el('sounding-status').textContent=p.source+' · '+(p.init==null?utc(p.valid)+' · age '+Math.max(0,Math.round((Date.now()-p.valid)/60000))+' min':'Init '+utc(p.init)+' · Valid '+utc(p.valid)+' · '+(p.provider==='open-meteo'?'grid ':p.provider==='bufkit'?'station profile ':'native ')+p.coords.map(x=>x.toFixed(3)).join(', '))+' · '+p.levels.length+' levels · '+(p.networkBytes==null?Math.round(p.bytes/1024)+' KiB':(p.networkBytes/1048576).toFixed(1)+' MiB downloaded');
  render();
 }
 function render(){if(!profile)return;renderSounding(profile,host,table,{tab,selected});host.style.width=zoom*100+'%';for(const k of ['skew','hodo'])el('sounding-'+k).setAttribute('aria-pressed',String(k===tab));}
 async function load(times){
  cancel();const n=serial,c=new AbortController();request=c;const timer=setTimeout(()=>c.abort(),25000);
  profile=null;host.replaceChildren();table.replaceChildren();el('sounding-status').textContent='Checking published launches…';
  try{
   for(const t of times){
    if(n!==serial)return;
    const key=selectedStation.id+'|'+t;
    let p=cache.get(key);
    if(!p){p=await getRaob(selectedStation.id,t,c.signal);if(p){cache.set(key,p);if(cache.size>16)cache.delete(cache.keys().next().value);}}
    if(n!==serial)return;
    if(p){el('sounding-time').value=String(t);display({...p,base:selectedStation.elevation??p.levels.find(r=>Number.isFinite(r.z)&&Number.isFinite(r.t))?.z});return;}
   }
   el('sounding-status').textContent='No sounding found for requested launch time.';
  }catch(e){if(n===serial)el('sounding-status').textContent=c.signal.aborted?'Sounding request timed out.':'Sounding unavailable: '+e.message;}
  finally{clearTimeout(timer);if(n===serial)request=null;}
 }
 function open(station){
  selectedStation=station;zoom=1;tab='skew';el('sounding-source').hidden=true;el('sounding-title').textContent=station.id+' · '+station.name;
  const times=cycles();el('sounding-time').hidden=false;el('sounding-time').replaceChildren(...times.map(t=>new Option(new Date(t).toISOString().slice(5,16).replace('T',' ')+'Z',t)));el('sounding-time').onchange=e=>void load([Number(e.target.value)]);
  if(!dialog.open)dialog.showModal();void load(times.slice(0,3));
 }
 el('raob-enabled').checked=visible;el('raob-enabled').onchange=e=>{visible=e.target.checked;save('raob-enabled',visible);if(!visible){catalogTask?.abort();cancel();}sync();};
 el('sounding-time').onchange=e=>void load([Number(e.target.value)]);
 el('sounding-close').onclick=()=>dialog.close();dialog.addEventListener('close',cancel);
 for(const name of ['skew','hodo'])el('sounding-'+name).onclick=()=>{tab=name;for(const k of ['skew','hodo'])el('sounding-'+k).setAttribute('aria-pressed',String(k===tab));render();};
 for(const key of ['SB','ML','MU'])el('parcel-'+key).onchange=e=>{if(e.target.checked)selected.add(key);else selected.delete(key);render();};
 el('sounding-zoom-in').onclick=()=>{zoom=Math.min(3,zoom+.25);render();};
 el('sounding-zoom-out').onclick=()=>{zoom=Math.max(1,zoom-.25);render();};
 let pinch=null;const pointers=new Map();
 host.addEventListener('pointerdown',e=>{pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a[0]-b[0],a[1]-b[1]),zoom};}});
 host.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pinch&&pointers.size===2){const [a,b]=[...pointers.values()];zoom=Math.max(1,Math.min(3,pinch.zoom*Math.hypot(a[0]-b[0],a[1]-b[1])/pinch.distance));host.style.width=zoom*100+'%';}});
 for(const event of ['pointerup','pointercancel','pointerleave'])host.addEventListener(event,e=>{pointers.delete(e.pointerId);pinch=null;});
 const modelCache=new Map();
 function syncSourceButtons(){for(const [id,name] of [['sounding-src-fast','fast'],['sounding-src-native','native']])el(id).setAttribute('aria-pressed',String(profileSource===name));}
 async function fastFlow(selection,hour){
  cancel();const n=serial,c=new AbortController();request=c;const timer=setTimeout(()=>c.abort(),30000);
  profile=null;host.replaceChildren();table.replaceChildren();
  el('sounding-status').textContent='Fetching Open-Meteo fast profile · exact run, all forecast hours in one request…';
  try{
   const p=await (hour==null?selection.loadFast(c.signal):selection.loadFastAt(hour,c.signal));
   if(n!==serial)return;
   display(p);
   if(selection.fastHourList){const hours=await selection.fastHourList(c.signal);if(n!==serial)return;
    const select=el('sounding-time');select.hidden=false;
    select.replaceChildren(...hours.map(h=>new Option('F'+String(h).padStart(2,'0')+' · '+new Date(selection.init+h*3600000).toISOString().slice(5,16).replace('T',' ')+'Z',h)));
    select.value=String(p.hour);
    select.onchange=e=>{void fastFlow(selection,Number(e.target.value));};
   }
  }catch(e){if(n===serial)el('sounding-status').textContent='Fast profile unavailable: '+e.message+' — switch to Full native GRIB for the direct NOAA extraction.';}
  finally{clearTimeout(timer);if(n===serial)request=null;}
 }
 async function nativeFlow(selection){
  cancel();const key=[selection.model,selection.init,selection.hour,...selection.target].join('|');
  profile=null;host.replaceChildren();table.replaceChildren();
  if(modelCache.has(key)){display({...modelCache.get(key),networkBytes:0});return;}
  const n=serial,c=new AbortController();request=c;const timer=setTimeout(()=>c.abort(),25000);
  el('sounding-status').textContent='Reading exact run/lead inventory…';
  try{
   const plan=await selection.load(c.signal,()=>{},true);if(n!==serial)return;
   el('sounding-status').textContent='Full profile upper bound '+(plan.planned/1048576).toFixed(1)+' MiB of GRIB ranges; actual download may be smaller (cached ranges and below-ground fields). Wi-Fi recommended.';
   const button=el('sounding-load-model');button.hidden=false;
   button.onclick=async()=>{
    cancel();const n=serial,c=new AbortController();request=c;const timeout=setTimeout(()=>c.abort(),300000);
    try{
     const p=await selection.load(c.signal,p=>{if(n===serial)el('sounding-status').textContent='Reading GRIB ranges '+p.done+'/'+p.total+' · '+(p.networkBytes/1048576).toFixed(1)+' MiB downloaded. Close to cancel.';});
     if(n===serial){modelCache.set(key,p);if(modelCache.size>8)modelCache.delete(modelCache.keys().next().value);display(p);}
    }catch(e){if(n===serial)el('sounding-status').textContent=c.signal.aborted?'Model sounding canceled or timed out.':e.message;}
    finally{clearTimeout(timeout);if(n===serial)request=null;}
   };
  }catch(e){if(n===serial)el('sounding-status').textContent=c.signal.aborted?'Inventory timed out.':e.message;}
  finally{clearTimeout(timer);if(n===serial)request=null;}
 }
 async function openModel(selection){
  currentSelection=selection;
  zoom=1;tab='skew';host.replaceChildren();table.replaceChildren();
  el('sounding-time').hidden=true;el('sounding-title').textContent=(selection.model==='RRFSH'?'RRFS Hourly':selection.model)+' · '+selection.target[1].toFixed(3)+'°, '+selection.target[0].toFixed(3)+'°';
  el('sounding-source').hidden=false;
  if(!selection.loadFast)profileSource='native';
  syncSourceButtons();
  if(!dialog.open)dialog.showModal();
  if(profileSource==='fast'&&selection.loadFast)void fastFlow(selection);
  else void nativeFlow(selection);
 }
 el('sounding-src-fast').onclick=()=>{if(profileSource!=='fast'){profileSource='fast';save('sounding-source','fast');syncSourceButtons();if(currentSelection)void openModel(currentSelection);}};
 el('sounding-src-native').onclick=()=>{if(profileSource!=='native'){profileSource='native';save('sounding-source','native');syncSourceButtons();if(currentSelection)void openModel(currentSelection);}};
 let target=null,inventory=null,inventorySerial=0;
 const modelEl=el('sounding-model'),runEl=el('sounding-run'),hourEl=el('sounding-hour'),openButton=el('sounding-open-forecast'),workStatus=el('sounding-workspace-status');
 modelEl.value=read('sounding-workspace-model','HRRR');if(!modelEl.value)modelEl.value='HRRR';
 function selectTarget(coord){target=[...coord];el('sounding-target').textContent=target[1].toFixed(3)+'°, '+target[0].toFixed(3)+'°';updateReady();}
 function updateReady(){openButton.disabled=!workspace||!target||!runEl.value||hourEl.value==='';}
 async function inventoryLoad(refreshRuns=true){
  inventory?.abort();const c=new AbortController();inventory=c;const n=++inventorySerial;hourEl.replaceChildren();openButton.disabled=true;workStatus.textContent='Checking published forecast profiles…';
  try{const model=modelEl.value;if(refreshRuns){const runs=await discoverRuns(model,c.signal,Date.now(),'temp');if(n!==inventorySerial)return;runEl.replaceChildren(...runs.map(t=>new Option(new Date(t).toISOString().slice(5,16).replace('T',' ')+'Z',String(t))));}if(!runEl.value)throw Error('No published runs');const frames=await listForecast(model,Number(runEl.value),c.signal,'temp');if(n!==inventorySerial)return;hourEl.replaceChildren(...frames.filter(f=>Number.isInteger(f.hour)).map(f=>new Option('F'+String(f.hour).padStart(2,'0')+' · '+new Date(f.valid).toISOString().slice(5,16).replace('T',' ')+'Z',String(f.hour))));workStatus.textContent=hourEl.options.length?'Select a location, run and forecast hour. Full profiles may require substantial downloads.':'No published forecast hours';updateReady();}catch(e){if(n===inventorySerial&&!c.signal.aborted)workStatus.textContent=e.message;}finally{if(n===inventorySerial)inventory=null;}
 }
 modelEl.onchange=()=>{save('sounding-workspace-model',modelEl.value);void inventoryLoad();};runEl.onchange=()=>void inventoryLoad(false);hourEl.onchange=updateReady;el('sounding-refresh').onclick=()=>void inventoryLoad();
 openButton.onclick=()=>{if(openButton.disabled)return;const selection=modelSelection(modelEl.value,Number(runEl.value),Number(hourEl.value),target);if(selection)void openModel(selection);};
 const airports=createAirportPicker(el,p=>{
  cancel();currentSelection=null;zoom=1;tab='skew';
  el('sounding-source').hidden=true;el('sounding-time').hidden=true;
  el('sounding-title').textContent=p.source+' · F'+String(p.hour).padStart(2,'0');
  if(!dialog.open)dialog.showModal();display(p);
 });
 return {openModel,selectTarget,setActive(v,w=false){active=v||w;workspace=w;airports.setActive(w);sync();if(w)void inventoryLoad();else{++inventorySerial;inventory?.abort();inventory=null;}},sync,click(pane,point){
  if((!visible&&!workspace)||!active||!pane.map.getLayer('raob-sites'))return false;
  const f=pane.map.queryRenderedFeatures([[point.x-10,point.y-10],[point.x+10,point.y+10]],{layers:['raob-sites']})[0];if(!f)return false;open(f.properties);return true;
 }};
}
