import {airportProfile} from './bufkit.js';
import {createAirportPicker} from './airport-ui.js';
import {CATALOG,cycles,getJSON,getRaob,parseCatalog} from './source.js';
import {renderSounding} from './chart.js';
import {indices} from './physics.js';
import {observedTime,searchStations} from './observed-ui.js';
const empty={type:'FeatureCollection',features:[]};
export function createSoundings({panes,read,save,workspaceSelection,mapContext}){
 const el=id=>document.getElementById(id),dialog=el('sounding-dialog'),host=el('sounding-chart'),table=el('sounding-indices');
 let visible=read('raob-enabled',false)===true,active=false,workspace=false,method='point',catalog=null,catalogTask=null,request=null,serial=0,selectedStation=null,profile=null,tab='skew',zoom=1;
 let selected=new Set(['SB','ML','MU']);const bound=new WeakSet(),cache=new Map();
 const phone=matchMedia('(max-width:599px) and (orientation:portrait)');
 const airportSheet=el('sounding-airport-dialog'),observedSheet=el('sounding-observed-dialog'),airportPanel=el('airport-panel');
 const originalAirportParent=airportPanel.parentNode,airportNext=airportPanel.nextElementSibling;
 let catalogError='',retryCycle=null;
 let profileSource=read('sounding-source','fast'),currentSelection=null;
 function draw(){
  for(const pane of panes()){
   const m=pane.map;
   if(!bound.has(pane)){bound.add(pane);m.on('style.load',draw);}
   if(!m.getSource('raob-sites')&&m.getLayer('model-grid')){
    m.addSource('raob-sites',{type:'geojson',data:empty,attribution:'Upper air: Iowa Environmental Mesonet'});
    m.addLayer({id:'raob-sites',type:'circle',source:'raob-sites',paint:{'circle-radius':7,'circle-color':'#aa7dff','circle-stroke-width':2,'circle-stroke-color':'#fff'}});
   }
   m.getSource('raob-sites')?.setData((workspace?method==='observed':active&&visible)?catalog||empty:empty);
  }
 }
 async function loadCatalog(){
  if(catalog||catalogTask||!(workspace?method==='observed':active&&visible))return;
  const c=new AbortController();catalogTask=c;catalogError='';updateStationResults();const timer=setTimeout(()=>c.abort(),15000);
  try{const r=await getJSON(CATALOG,c.signal);catalog=parseCatalog(r.data);el('raob-status').textContent=catalog.features.length+' US upper-air sites · '+Math.round(r.bytes/1024)+' KiB catalog';}
  catch{catalogError='Upper-air station list unavailable.';el('raob-status').textContent=catalogError;}
  finally{clearTimeout(timer);if(catalogTask===c)catalogTask=null;draw();updateStationResults();}
 }
 function sync(){draw();void loadCatalog();}
 function updateStationResults(){
  if(!observedSheet.open)return;
  const query=el('sounding-station-search').value;
  const c=panes()[0]?.map.getCenter();
  const options=searchStations(catalog?.features||[],query,c&&[c.lng,c.lat]);
  const results=el('sounding-station-results'),status=el('sounding-station-search-status');
  status.textContent=catalogTask?'Loading upper-air stations…':catalogError||(!options.length?'No stations match.':query.trim()?'Nearest matches':'Nearest stations to map center');
  results.replaceChildren(...options.map(({properties:p})=>{
   const b=document.createElement('button');b.type='button';const id=document.createElement('strong');id.textContent=p.id;b.append(id,document.createTextNode(p.name===p.id?'':' · '+p.name));
   b.onclick=()=>{observedSheet.close();open(p);};return b;
  }));
  if(catalogError&&!catalogTask){const b=document.createElement('button');b.type='button';b.textContent='Retry station list';b.onclick=()=>void loadCatalog();results.append(b);}
 }
 el('sounding-station-search').oninput=updateStationResults;
 el('sounding-find-observed').onclick=()=>{el('sounding-station-search').value='';observedSheet.showModal();updateStationResults();el('sounding-observed-close').focus();void loadCatalog();};
 el('sounding-observed-close').onclick=()=>observedSheet.close();
 for(const sheet of [observedSheet,airportSheet]){
  let outside=false;
  const isOutside=e=>{const r=sheet.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
  sheet.addEventListener('pointerdown',e=>{outside=e.target===sheet&&isOutside(e);});
  sheet.addEventListener('click',e=>{if(outside&&e.target===sheet&&isOutside(e))sheet.close();outside=false;});
 }
 function moveAirport(){
  if(phone.matches)el('sounding-airport-sheet').append(airportPanel);
  else{if(airportSheet.open)airportSheet.close();originalAirportParent.insertBefore(airportPanel,airportNext);}
 }
 phone.addEventListener('change',moveAirport);moveAirport();
 function openAirport(){if(phone.matches&&!airportSheet.open){airportSheet.showModal();el('sounding-airport-close').focus();}}
 el('sounding-open-airports').onclick=openAirport;
 el('sounding-airport-close').onclick=()=>airportSheet.close();
 const availability=el('raob-availability'),raobStatus=el('raob-cycle-status');
 function clearAvailability(){availability.hidden=true;retryCycle=null;}
 function showAvailability(time,message){availability.hidden=false;retryCycle=time;raobStatus.textContent=message;}
 el('raob-retry').onclick=()=>{if(retryCycle!=null)void load([retryCycle],true);};
 function cancel(){serial++;request?.abort();request=null;el('sounding-load-model').hidden=true;el('sounding-load-model').onclick=null;}
 const timesEl=el('sounding-time');
 const defaultTab=()=>matchMedia('(max-width:599px) and (orientation:portrait)').matches?'both':'skew';
 function timeControls(options,value,onchange,label){
  const row=el('sounding-leads');row.hidden=!options.length;timesEl.hidden=!options.length;timesEl.setAttribute('aria-label',label);
  timesEl.replaceChildren(...options.map(o=>new Option(o.label,o.value)));timesEl.value=String(value);
  const buttons=()=>{el('sounding-prev').disabled=timesEl.selectedIndex<=0;el('sounding-next').disabled=timesEl.selectedIndex<0||timesEl.selectedIndex>=options.length-1;};
  function choose(i){if(i<0||i>=options.length)return;timesEl.selectedIndex=i;buttons();onchange(Number(timesEl.value));}
  timesEl.onchange=()=>choose(timesEl.selectedIndex);el('sounding-prev').onclick=()=>choose(timesEl.selectedIndex-1);el('sounding-next').onclick=()=>choose(timesEl.selectedIndex+1);buttons();
 }
 const when=t=>new Date(t).toISOString().slice(5,16).replace('T',' ')+'Z';
 const hop=(hour,init)=>({label:'F'+String(hour).padStart(2,'0')+' · '+when(init+hour*3600000),value:hour});
 function hideTimes(){el('sounding-leads').hidden=true;timesEl.hidden=true;}
 function display(p){
  profile=p;el('sounding-meta').textContent=p.init==null?'OBSERVED · '+observedTime(p.valid):'INIT '+when(p.init)+'   /   VALID '+when(p.valid);profile.analysis=indices(p.levels,p.base);const utc=t=>new Date(t).toISOString().replace('T',' ').slice(0,16)+'Z';el('sounding-status').textContent=p.source+' · '+(p.init==null?utc(p.valid)+' · age '+Math.max(0,Math.round((Date.now()-p.valid)/60000))+' min':'Init '+utc(p.init)+' · Valid '+utc(p.valid)+' · '+(p.provider==='open-meteo'?'grid ':p.provider==='bufkit'?'station profile ':'native ')+p.coords.map(x=>x.toFixed(3)).join(', '))+' · '+p.levels.length+' levels · '+(p.networkBytes==null?Math.round(p.bytes/1024)+' KiB':(p.networkBytes/1048576).toFixed(1)+' MiB downloaded');
  render();
 }
 function render(){if(!profile)return;renderSounding(profile,host,table,{tab,selected});host.style.width=zoom*100+'%';for(const k of ['skew','hodo','both'])el('sounding-'+k).setAttribute('aria-pressed',String(k===tab));}
 async function load(times,keepOnMiss=false){
  cancel();const n=serial,c=new AbortController();request=c;const timer=setTimeout(()=>c.abort(),25000);
  const station=selectedStation,t0=times[0];clearAvailability();
  if(!keepOnMiss){profile=null;host.replaceChildren();table.replaceChildren();el('sounding-meta').textContent='OBSERVED UPPER AIR';}
  if(keepOnMiss&&profile)showAvailability(t0,'Checking '+observedTime(t0)+'…');
  else el('sounding-status').textContent='Checking published launches…';
  try{
   for(const t of times){
    if(n!==serial)return;
    const key=station.id+'|'+t;
    let p=cache.get(key);
    if(!p){p=await getRaob(station.id,t,c.signal);if(p){cache.set(key,p);if(cache.size>16)cache.delete(cache.keys().next().value);}}
    if(n!==serial)return;
    if(p){clearAvailability();timesEl.value=String(t);el('sounding-prev').disabled=timesEl.selectedIndex<=0;el('sounding-next').disabled=timesEl.selectedIndex>=timesEl.options.length-1;display({...p,base:station.elevation??p.levels.find(r=>Number.isFinite(r.z)&&Number.isFinite(r.t))?.z});if(t!==t0)showAvailability(t0,'No '+observedTime(t0)+' profile in IEM. Showing the earlier launch above.');return;}
   }
   if(!profile)el('sounding-status').textContent='';
   showAvailability(t0,'No '+observedTime(t0)+' profile in IEM.'+(profile?' Keeping the profile shown above.':''));
  }catch(e){if(n===serial){if(!profile)el('sounding-status').textContent='';showAvailability(t0,'Could not check '+observedTime(t0)+' · '+(c.signal.aborted?'request timed out':e.message)+'.');}}
  finally{clearTimeout(timer);if(n===serial)request=null;}
 }
 function open(station){
  selectedStation=station;zoom=1;tab='skew';el('sounding-source').hidden=true;el('sounding-title').textContent=station.id+' · '+station.name;
  const times=cycles().reverse();el('sounding-meta').textContent='OBSERVED UPPER AIR';timeControls(times.map(t=>({label:when(t),value:t})),times.at(-1),t=>void load([t]),'Observed launch time');
  if(!dialog.open)dialog.showModal();void load(times.slice(-3).reverse());
 }
 el('raob-enabled').checked=visible;el('raob-enabled').onchange=e=>{visible=e.target.checked;save('raob-enabled',visible);if(!visible){catalogTask?.abort();cancel();}sync();};
 el('sounding-time').onchange=e=>void load([Number(e.target.value)]);
 el('sounding-close').onclick=()=>dialog.close();dialog.addEventListener('close',cancel);
 for(const name of ['skew','hodo','both'])el('sounding-'+name).onclick=()=>{tab=name;for(const k of ['skew','hodo','both'])el('sounding-'+k).setAttribute('aria-pressed',String(k===tab));render();};
 for(const key of ['SB','ML','MU'])el('parcel-'+key).onchange=e=>{if(e.target.checked)selected.add(key);else selected.delete(key);render();};
 el('sounding-zoom-in').onclick=()=>{zoom=Math.min(3,zoom+.25);render();};
 el('sounding-zoom-out').onclick=()=>{zoom=Math.max(1,zoom-.25);render();};
 let pinch=null;const pointers=new Map();
 host.addEventListener('pointerdown',e=>{pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a[0]-b[0],a[1]-b[1]),zoom};}});
 host.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,[e.clientX,e.clientY]);if(pinch&&pointers.size===2){const [a,b]=[...pointers.values()];zoom=Math.max(1,Math.min(3,pinch.zoom*Math.hypot(a[0]-b[0],a[1]-b[1])/pinch.distance));host.style.width=zoom*100+'%';}});
 for(const event of ['pointerup','pointercancel','pointerleave'])host.addEventListener(event,e=>{pointers.delete(e.pointerId);pinch=null;});
 const modelCache=new Map();
 function syncSourceButtons(){for(const [id,name] of [['sounding-src-fast','fast'],['sounding-src-native','native']])el(id).setAttribute('aria-pressed',String(profileSource===name));}
 async function fastFlow(selection){
  cancel();const n=serial,c=new AbortController();request=c;const timer=setTimeout(()=>c.abort(),30000);
  profile=null;host.replaceChildren();table.replaceChildren();
  el('sounding-status').textContent='Fetching Open-Meteo fast profile · exact run, all forecast hours in one request…';
  try{
   const p=await selection.loadFast(c.signal);
   if(n!==serial)return;
   display(p);
   if(selection.fastHourList){const hours=await selection.fastHourList(c.signal);if(n!==serial)return;
    timeControls(hours.map(h=>hop(h,selection.init)),p.hour,h=>{const next=selection.atHour(h);if(next){currentSelection=next;el('sounding-meta').textContent='INIT '+when(next.init)+'   /   VALID '+when(next.valid);void fastFlow(next);}},'Forecast valid time');
   }
  }catch(e){if(n===serial)el('sounding-status').textContent='Fast profile unavailable: '+e.message+(selection.load?' · Try Native GRIB for this exact cycle.':' · No alternate source for this model.');}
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
  clearAvailability();currentSelection=selection;
  zoom=1;tab=defaultTab();host.replaceChildren();table.replaceChildren();
  hideTimes();el('sounding-meta').textContent='INIT '+when(selection.init)+'   /   VALID '+when(selection.valid);el('sounding-title').textContent=(selection.model==='RRFSH'?'RRFS Hourly':selection.model)+' · '+selection.target[1].toFixed(3)+'°, '+selection.target[0].toFixed(3)+'°';
  el('sounding-source').hidden=false;
  el('sounding-src-fast').disabled=!selection.loadFast;el('sounding-src-native').disabled=!selection.load;
  if(!selection.loadFast)profileSource='native';else if(!selection.load)profileSource='fast';
  syncSourceButtons();
  if(!dialog.open)dialog.showModal();
  if(profileSource==='fast'&&selection.loadFast)void fastFlow(selection);
  else void nativeFlow(selection);
 }
 el('sounding-src-fast').onclick=()=>{if(profileSource!=='fast'){profileSource='fast';save('sounding-source','fast');syncSourceButtons();if(currentSelection)void openModel(currentSelection);}};
 el('sounding-src-native').onclick=()=>{if(profileSource!=='native'){profileSource='native';save('sounding-source','native');syncSourceButtons();if(currentSelection)void openModel(currentSelection);}};
 let target=null,targetSlot='a';
 const openButton=el('sounding-open-forecast'),workStatus=el('sounding-workspace-status');
 function selectTarget(coord,slot='a'){target=[...coord];targetSlot=slot;el('sounding-target').textContent=target[1].toFixed(3)+'°, '+target[0].toFixed(3)+'°';updateReady();}
 function updateReady(){
  const selection=workspace&&method==='point'&&target?workspaceSelection?.(target,targetSlot):null;
  if(workspace&&method==='airport')airports.updateMatch();
  openButton.disabled=!selection;
  workStatus.textContent=selection?(selection.model==='RRFSH'?'RRFS Hourly':selection.model)+' · INIT '+when(selection.init)+' · VALID '+when(selection.valid):target?'Needs a loaded HRRR, RRFS Hourly or GFS frame.':'Tap the map to place the pin.';
 }
 function setMethod(name){
  method=name;if(workspace)document.body.dataset.soundingMethod=name;
  for(const k of ['point','airport','observed'])el('sounding-method-'+k).setAttribute('aria-pressed',String(k===name));
  el('sounding-point-panel').hidden=name!=='point';
  el('sounding-observed-panel').hidden=name!=='observed';
  airportPanel.hidden=name!=='airport';airportPanel.open=name==='airport';
  el('sounding-airport-launch').hidden=name!=='airport';
  airports.setActive(workspace&&name==='airport');sync();updateReady();
 }
 openButton.onclick=()=>{if(openButton.disabled||!target)return;const selection=workspaceSelection?.(target,targetSlot);if(selection)void openModel(selection);};
 const airports=createAirportPicker(el,(p,run,file)=>{
  cancel();clearAvailability();if(airportSheet.open)airportSheet.close();currentSelection=null;zoom=1;tab=defaultTab();
  el('sounding-source').hidden=true;
  const showAirport=next=>{el('sounding-title').textContent=next.source+' · F'+String(next.hour).padStart(2,'0');display(next);};
  if(!dialog.open)dialog.showModal();showAirport(p);
  timeControls(run.hours.filter(h=>file.profiles.has(h)).map(h=>hop(h,run.init)),p.hour,h=>showAirport(airportProfile(file,run,h)),'Airport forecast valid time');
 },mapContext);
 for(const k of ['point','airport','observed'])el('sounding-method-'+k).onclick=()=>{setMethod(k);if(k==='airport')openAirport();};
 return {openModel,selectTarget,sync,updateReady,get method(){return method;},setActive(v,w=false){active=v;workspace=w;if(w)setMethod(method);else{delete document.body.dataset.soundingMethod;if(airportSheet.open)airportSheet.close();if(observedSheet.open)observedSheet.close();airports.setActive(false);sync();updateReady();}},click(pane,point){
  if(!(workspace?method==='observed':visible&&active)||!pane.map.getLayer('raob-sites'))return false;
  const f=pane.map.queryRenderedFeatures([[point.x-10,point.y-10],[point.x+10,point.y+10]],{layers:['raob-sites']})[0];if(!f)return false;open(f.properties);return true;
 }};
}
