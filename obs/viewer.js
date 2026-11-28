import {readSynopticToken} from './credentials.js';
import {REGIONS,fetchObservations,stationDetails} from './source.js';
import {installObservationLayer,drawObservations,clearObservations,observationAt} from './layer.js';
const TTL=5*60000;
export function createObservations({panes,read,save}){
 const el=id=>document.getElementById(id);
 let active=false,standalone=false,overlay=read('obs-overlay',false)===true;
 let region=read('obs-region','local'),mode=read('obs-mode','plot'),density=read('obs-density','normal'),network=read('obs-network','all');
 if(!Object.hasOwn(REGIONS,region))region='local';
 if(!['plot','temp','dew','wind','gust','slp'].includes(mode))mode='plot';
 if(!['sparse','normal','dense'].includes(density))density='normal';
 if(!['all','metar'].includes(network))network='all';
 let stations=[],last=0,next=0,task=null,revision=0,tokenUsed='',loadedRegion='',message='',errors=false;
 const bound=new WeakSet();
 function bind(pane){
  if(bound.has(pane))return;bound.add(pane);
  pane.map.on('style.load',()=>{if(active){installObservationLayer(pane.map);draw();}});
  pane.map.on('moveend',()=>{if(active)draw();});
  pane.map.on('resize',()=>{if(active)draw();});
 }
 function draw(){
  let count=0;
  for(const pane of panes()){
   bind(pane);
   if(!active){clearObservations(pane.map);continue;}
   if(!pane.map.getSource('wx-obs')&&pane.map.isStyleLoaded())installObservationLayer(pane.map);
   count+=drawObservations(pane.map,stations,mode,density,network);
  }
  const updated=last?' · fetched '+new Date(last).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'';
  const caption=message||(stations.length?stations.length+' stations in region · '+count+' plots'+updated:'No recent public stations');
  el('obs-status').textContent=caption;
  el('obs-live-label').textContent='LIVE OBS'+(errors?' · update failed':updated);
  el('obs-live-label').hidden=!active;
 }
 function invalidate(){
  ++revision;task?.abort();task=null;stations=[];last=0;next=0;message='';errors=false;tokenUsed='';loadedRegion='';
 }
 async function refresh(force=false){
  if(!active||document.hidden)return;
  const token=readSynopticToken();
  if(token!==tokenUsed||region!==loadedRegion){invalidate();tokenUsed=token;loadedRegion=region;}
  if(!token){message='Add a Synoptic public token in API credentials.';errors=true;draw();return;}
  if(task||Date.now()<next||(!force&&last&&Date.now()-last<TTL)){draw();return;}
  const serial=++revision;const controller=new AbortController();task=controller;
  const timeout=setTimeout(()=>controller.abort(),20000);
  if(!stations.length){message='Retrieving latest surface observations…';draw();}
  try{
   const result=await fetchObservations(token,region,{signal:controller.signal});
   if(serial!==revision||!active)return;
   if(result.error){message=result.error;errors=true;next=Date.now()+result.retry;}
   else{stations=result.stations;last=Date.now();next=0;message='';errors=false;}
  }finally{clearTimeout(timeout);if(serial===revision){task=null;draw();}}
 }
 function update(){
  active=standalone||overlay;
  el('obs-panel').hidden=!active;
  el('obs-overlay').checked=overlay;
  el('obs-live-label').hidden=!active;
  if(!active){++revision;task?.abort();task=null;draw();return;}
  draw();void refresh();
 }
 function details(id){
  const station=stations.find(s=>s.id===id);if(!station)return false;
  el('obs-station-name').textContent=station.id+' · '+station.name;
  const rows=stationDetails(station).map(row=>{
   const div=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong'),time=document.createElement('small');
   label.textContent=row.name;value.textContent=row.value;time.textContent=new Date(row.time).toISOString().slice(5,16).replace('T',' ')+'Z'+(row.derived?' · derived':'');
   div.append(label,value,time);return div;
  });
  el('obs-station-values').replaceChildren(...rows);
  if(!rows.length)el('obs-station-values').textContent='No recent observations.';
  el('obs-station-dialog').showModal();return true;
 }
 for(const [id,value,change] of [
  ['obs-region',region,v=>{region=v;save('obs-region',v);invalidate();draw();void refresh();}],
  ['obs-field',mode,v=>{mode=v;save('obs-mode',v);draw();}],
  ['obs-density',density,v=>{density=v;save('obs-density',v);draw();}],
  ['obs-network',network,v=>{network=v;save('obs-network',v);draw();}]
 ]){el(id).value=value;el(id).onchange=e=>change(e.target.value);}
 el('obs-overlay').onchange=e=>{overlay=e.target.checked;save('obs-overlay',overlay);update();};
 el('obs-refresh').onclick=()=>void refresh(true);
 el('obs-station-close').onclick=()=>el('obs-station-dialog').close();
 window.addEventListener('wx-synoptic-changed',()=>{invalidate();update();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){++revision;task?.abort();task=null;}else if(active)void refresh();});
 setInterval(()=>{if(active&&!document.hidden){draw();void refresh();}},60000);
 return {setStandalone(value){standalone=value;update();},sync(){if(active)draw();},click(pane,point){if(!active)return false;const id=observationAt(pane.map,point);return id?details(id):false;}};
}
