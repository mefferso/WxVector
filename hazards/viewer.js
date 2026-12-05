import './mobile.css';
import {LAYERS,fetchLayer,metadata,legendFor,paintExpression,summaryTimes,times,mapEnvelope,envelopeContains} from './source.js';
export function createHazards({panes,read,save}){
 const el=id=>document.getElementById(id),panel=el('hazards-panel'),nav=el('nav-hazards'),detail=el('hazard-detail'),list=el('hazard-layers'),prefs=read('hazard-layers',{}),states=new Map(),bound=new WeakSet();
 let activeStorms=null,nhcChecked=0,nhcTask=null,lastPoints=null,query='',groupFilter='';
 const mobile=matchMedia('(max-width:599px) and (orientation:portrait)');
 const pointLayer=LAYERS.find(l=>l.id==='nhcPoints');
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const sheet=node('dialog');sheet.id='hazard-sheet';sheet.setAttribute('aria-label','Hazard layers');document.body.append(sheet);
 const dock=node('div',null);dock.id='hazard-map-dock';dock.hidden=true;
 const dockStatus=node('output'),dockLabel=node('strong'),dockHint=node('span'),dockLayers=node('button','Layers');dockLayers.type='button';dockLayers.setAttribute('aria-haspopup','dialog');
 dockStatus.append(dockLabel,dockHint);dock.append(dockStatus,dockLayers);panel.before(dock);
 const enabled=s=>s.on&&(s.l.group!=='NHC'||activeStorms===true);
 const visible=s=>(!mobile.matches||!groupFilter||groupFilter===s.l.group)&&(s.l.group!=='NHC'||activeStorms===true)&&(!query||(s.l.group+' '+s.l.sub+' '+s.l.label).toLowerCase().includes(query));
 function render(s){s.row.hidden=!visible(s);s.checkbox.checked=s.on;s.controls.hidden=!s.on;s.status.textContent=s.error?'Update failed: '+s.error+(s.data?' · retained previous data':''):s.task?'Loading official GIS…':s.data?summaryTimes(s.data)+' · '+s.data.features.length+' features · '+Math.round(s.bytes/1024)+' KiB · checked '+Math.max(0,Math.floor((Date.now()-s.updated)/60000))+' min ago':'Not loaded';s.legend.replaceChildren(...(s.legendSpec?.entries||[]).map(x=>{const n=node('span',null,'hazard-swatch'),c=node('i');c.style.background=x.color;n.append(c,document.createTextNode(x.label));return n;}));updateDock();}
 const store=()=>save('hazard-layers',Object.fromEntries([...states].map(([id,s])=>[id,{on:s.on,opacity:s.opacity}])));
 function remove(m,id){for(const suffix of ['-fill','-line','-point'])if(m.getLayer(id+suffix))m.removeLayer(id+suffix);if(m.getSource(id))m.removeSource(id);}
 function apply(pane,s){const m=pane.map,id='hazard-'+s.l.id;if(!m.getLayer('model-grid'))return;if(!enabled(s)||!s.data||!s.legendSpec){remove(m,id);return;}const fill=paintExpression(s.legendSpec,'color'),stroke=paintExpression(s.legendSpec,'stroke'),o=s.opacity,before=m.getStyle().layers.find(x=>x.id==='stations'||x.id==='measurement-line'||x.id==='user-location-dot'||x.id==='raob-sites'||x.id.startsWith('wx-obs'))?.id,src=m.getSource(id);
 if(src){if(s.drawn.get(pane)!==s.data){src.setData(s.data);s.drawn.set(pane,s.data);}}
 else{m.addSource(id,{type:'geojson',data:s.data,attribution:s.l.group+' / NOAA/NWS'});s.drawn.set(pane,s.data);if(s.l.kind==='polygon'){m.addLayer({id:id+'-fill',type:'fill',source:id,paint:{'fill-color':fill,'fill-opacity':o*.65}},before);m.addLayer({id:id+'-line',type:'line',source:id,paint:{'line-color':stroke,'line-width':2,'line-opacity':o}},before);}else if(s.l.kind==='line')m.addLayer({id:id+'-line',type:'line',source:id,paint:{'line-color':stroke,'line-width':3,'line-opacity':o}},before);else m.addLayer({id:id+'-point',type:'circle',source:id,paint:{'circle-color':fill,'circle-radius':5,'circle-stroke-width':1.5,'circle-stroke-color':'#fff','circle-opacity':o,'circle-stroke-opacity':o}},before);}
 for(const [suffix,prop,value] of [['-fill','fill-opacity',o*.65],['-line','line-opacity',o],['-point','circle-opacity',o],['-point','circle-stroke-opacity',o]])if(m.getLayer(id+suffix))m.setPaintProperty(id+suffix,prop,value);}
 function envelopeFor(){try{const b=panes()[0]?.map.getBounds();if(!b)return null;return mapEnvelope({xmin:b.getWest(),ymin:b.getSouth(),xmax:b.getEast(),ymax:b.getNorth()});}catch{return null;}}
 function refetchOutside(){const env=envelopeFor();if(!env)return;for(const s of states.values())if(enabled(s)&&s.data&&s.l.group!=='NHC'&&!envelopeContains(s.envelope,env))void update(s,true);}
 function sync(){for(const pane of panes()){if(!bound.has(pane)){bound.add(pane);pane.map.on('style.load',()=>{for(const s of states.values())apply(pane,s);});pane.map.on('moveend',refetchOutside);}for(const s of states.values())apply(pane,s);}}
 function cancel(s){s.task?.abort();s.task=null;}
 async function update(s,force=false){if(!enabled(s)||s.task||document.hidden||(!force&&Date.now()-s.attempted<s.l.minutes*60000))return;const c=new AbortController();s.task=c;s.attempted=Date.now();s.error=null;render(s);const timeout=setTimeout(()=>c.abort(),25000);try{if(!s.meta)s.meta=await metadata(s.l,c.signal);if(c.signal.aborted||!enabled(s))return;const env=s.l.group==='NHC'?null:envelopeFor();const r=s.l.id==='nhcPoints'&&lastPoints&&Date.now()-nhcChecked<60000?lastPoints:await fetchLayer(s.l,c.signal,{envelope:env,meta:s.meta});if(c.signal.aborted||!enabled(s))return;s.data=r.data;s.bytes=r.bytes;s.envelope=env;s.updated=Date.now();s.legendSpec=legendFor(s.l,s.meta);sync();}catch(e){if(s.task===c&&enabled(s))s.error=c.signal.aborted?'request timed out':e.message;}finally{clearTimeout(timeout);if(s.task===c){s.task=null;render(s);}}}
 async function checkNHC(force=false){const wants=!panel.hidden||[...states.values()].some(s=>s.l.group==='NHC'&&s.on);if(!wants||nhcTask||document.hidden||(!force&&Date.now()-nhcChecked<30*60000))return;const c=new AbortController();nhcTask=c;nhcChecked=Date.now();let error=null;el('nhc-status').textContent='Checking active tropical cyclones…';const timer=setTimeout(()=>c.abort(),25000);try{lastPoints=await fetchLayer(pointLayer,c.signal);activeStorms=lastPoints.data.features.length>0;if(!activeStorms){for(const s of states.values())if(s.l.group==='NHC'){cancel(s);s.data=null;}sync();}}catch(e){error=c.signal.aborted?'request timed out':e.message;}finally{clearTimeout(timer);nhcTask=null;el('nhc-status').textContent=error?'NHC check failed: '+error:activeStorms?'Active tropical cyclones · forecast GIS layers':'No active tropical cyclones';filter();refreshCounts();for(const s of states.values())if(s.l.group==='NHC'){render(s);if(!error&&activeStorms)void update(s);}}}
 const subBodies=new Map(),subCounts=new Map(),groupSections=new Map();
 function updateDock(){
  const layers=[...states.values()].filter(enabled), total=layers.length, loading=layers.some(s=>s.task), errors=layers.some(s=>s.error);
  dock.hidden=!mobile.matches||total===0;
  dockLabel.textContent=total===1?'1 hazard layer enabled':total+' hazard layers enabled';
  dockHint.textContent=loading?'Updating official layers…':errors?'Some updates failed · tap Layers':'Tap an overlay for details';
  nav.dataset.inspecting=String(mobile.matches&&total>0);
 }
 function refreshCounts(){
  for(const [key,count] of subCounts){const n=[...states.values()].filter(s=>s.key===key&&enabled(s)).length;count.textContent=n?n+' on':'';}
  updateDock();
 }
 function setOn(s,on){s.on=on;if(s.checkbox)s.checkbox.checked=on;store();if(!on){cancel(s);sync();}else void update(s,true);render(s);refreshCounts();}
 for(const group of ['SPC','WPC','NHC']){const section=node('section',null,'hazard-group');section.append(node('strong',group));groupSections.set(group,section);if(group==='NHC'){const msg=node('p','Check active storms when opened.');msg.id='nhc-status';section.append(msg);}const subs=[];for(const l of LAYERS.filter(x=>x.group===group))if(!subs.includes(l.sub))subs.push(l.sub);
 for(const sub of subs){let body=section;if(sub){const wrap=node('div',null,'hazard-sub'),head=node('div',null,'hazard-sub-head'),toggle=node('button',sub,'hazard-sub-toggle'),count=node('span',null,'hazard-sub-count'),onBtn=node('button','On','hazard-sub-btn'),offBtn=node('button','Off','hazard-sub-btn');toggle.type='button';onBtn.type='button';offBtn.type='button';onBtn.setAttribute('aria-label','Turn on '+group+' '+sub+' layers');offBtn.setAttribute('aria-label','Turn off '+group+' '+sub+' layers');const expanded=(group==='SPC'&&sub==='Day 1')||(group==='WPC'&&sub==='Excessive rainfall')||group==='NHC';toggle.setAttribute('aria-expanded',String(expanded));body=node('div',null,'hazard-sub-body');body.hidden=!expanded;toggle.onclick=()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));};onBtn.onclick=()=>{for(const s of states.values())if(s.key===group+'|'+sub)setOn(s,true);};offBtn.onclick=()=>{for(const s of states.values())if(s.key===group+'|'+sub)setOn(s,false);};head.append(toggle,count,onBtn,offBtn);wrap.append(head,body);section.append(wrap);subBodies.set(group+'|'+sub,{body,wrap,toggle});subCounts.set(group+'|'+sub,count);}
 for(const l of LAYERS.filter(x=>x.group===group&&x.sub===sub)){const pref=prefs?.[l.id]||{},s={l,on:pref.on===true,opacity:Number.isFinite(pref.opacity)?Math.max(.05,Math.min(1,pref.opacity)):.7,data:null,meta:null,legendSpec:null,updated:0,attempted:0,task:null,error:null,envelope:null,drawn:new WeakMap(),key:group+'|'+sub};const row=node('div',null,'hazard-row'),label=node('label',null,'hazard-toggle'),checkbox=node('input');checkbox.type='checkbox';label.append(checkbox,document.createTextNode(l.label));row.append(label);const controls=node('div',null,'hazard-controls'),opacity=node('input');opacity.type='range';opacity.min='5';opacity.max='100';opacity.value=String(Math.round(s.opacity*100));opacity.setAttribute('aria-label',l.label+' opacity');const op=node('label','Opacity ');op.append(opacity);const status=node('p',null,'hazard-status'),legend=node('div',null,'hazard-legend');controls.append(op,status,legend);row.append(controls);body.append(row);Object.assign(s,{row,checkbox,controls,status,legend});states.set(l.id,s);checkbox.onchange=()=>setOn(s,checkbox.checked);opacity.oninput=()=>{s.opacity=Number(opacity.value)/100;sync();};opacity.onchange=store;render(s);}}
 list.append(section);}
 const tools=node('div',null,'hazard-tools'),search=node('input'),allOff=node('button','All off','hazard-sub-btn');search.type='search';search.placeholder='Filter layers: day 4, tornado, qpf';search.setAttribute('aria-label','Filter hazard layers');allOff.type='button';allOff.onclick=()=>{for(const s of states.values())if(s.on)setOn(s,false);};search.oninput=()=>{query=search.value.trim().toLowerCase();filter();};
 function filter(){
  for(const s of states.values())s.row.hidden=!visible(s);
  let matched=false;
  for(const [g,sec] of groupSections){
   const any=[...states.values()].some(s=>s.l.group===g&&visible(s));matched||=any;
   sec.hidden=(mobile.matches&&!!groupFilter&&g!==groupFilter)||(!!query&&!any);
  }
  for(const [key,entry] of subBodies){
   const any=[...states.values()].some(s=>s.key===key&&visible(s));
   entry.wrap.hidden=!!query&&!any;
   if(query&&any){entry.body.hidden=false;entry.toggle.setAttribute('aria-expanded','true');}
  }
  noResults.hidden=!query||matched;
 }
 const noResults=node('p','No matching hazard layers.');noResults.hidden=true;noResults.setAttribute('role','status');list.append(noResults);
 const menu=node('div',null,'hazard-menu-controls'),tabs=node('div',null,'hazard-groups');
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Hazard category');
 for(const [id,label] of [['','All'],['SPC','Severe'],['WPC','Rain'],['NHC','Tropical']]){
  const b=node('button',label);b.type='button';b.dataset.category=id;b.setAttribute('aria-pressed',String(!id));
  b.onclick=()=>{groupFilter=id;for(const button of tabs.children)button.setAttribute('aria-pressed',String(button===b));filter();list.scrollTop=0;};
  tabs.append(b);
 }
 tools.append(search,allOff);menu.append(tabs,tools);list.prepend(menu);refreshCounts();
 function tick(){if(document.hidden)return;void checkNHC();for(const s of states.values()){void update(s);render(s);}}
 function close(){
  panel.hidden=true;nav.setAttribute('aria-expanded','false');
  if(sheet.open)sheet.close();
  if(panel.parentElement===sheet)dock.after(panel);
 }
 function open(){
  if(!panel.hidden){close();return;}
  panel.hidden=false;nav.setAttribute('aria-expanded','true');
  if(mobile.matches){sheet.append(panel);sheet.showModal();el('hazard-close').focus({preventScroll:true});}
  else panel.scrollIntoView({block:'nearest'});
  tick();
 }
 nav.onclick=open;
 dockLayers.onclick=open;
 sheet.addEventListener('cancel',e=>{e.preventDefault();close();});
 let outside=false;
 const isOutside=e=>{const r=sheet.getBoundingClientRect();return e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right;};
 sheet.addEventListener('pointerdown',e=>{outside=e.target===sheet&&isOutside(e);});
 sheet.addEventListener('click',e=>{if(outside&&e.target===sheet&&isOutside(e))close();outside=false;});
 function responsive(){
  if(!panel.hidden){close();open();}
  el('hazard-close').textContent=mobile.matches?'Done':'Close';
  search.placeholder=mobile.matches?'Search layers':'Filter layers: day 4, tornado, qpf';
  filter();updateDock();
 }
 mobile.addEventListener('change',responsive);responsive();
 el('hazard-close').onclick=close;el('hazard-refresh').onclick=()=>{void checkNHC(true);for(const s of states.values())void update(s,true);};el('hazard-detail-close').onclick=()=>detail.close();
  setInterval(tick,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});sync();tick();
 return {sync,close,click(pane,point){if(panel.hidden&&!mobile.matches)return false;const layers=[...states.values()].filter(enabled).flatMap(s=>['-fill','-line','-point'].map(x=>'hazard-'+s.l.id+x)).filter(id=>pane.map.getLayer(id));if(!layers.length)return false;const hits=pane.map.queryRenderedFeatures([[point.x-6,point.y-6],[point.x+6,point.y+6]],{layers});if(!hits.length)return false;const seen=new Set(),body=el('hazard-detail-body');body.replaceChildren();for(const f of hits){const id=f.source.replace(/^hazard-/,''),s=states.get(id);if(!s)continue;const p=f.properties||{},key=id+'|'+(p.objectid??JSON.stringify(p));if(seen.has(key))continue;seen.add(key);body.append(node('h3',s.l.group+' · '+s.l.label));for(const [label,value] of Object.entries(times(p)))if(value)body.append(node('p',label+': '+value));for(const k of ['label2','outlook','name','prod_type','event','wfo','qpf','units','stormname','stormtype','advisnum','advnum','datelbl','fldatelbl','tau','maxwind','gust','mslp','radii','ne','se','sw','nw','popupinfo'])if(p[k]!=null&&p[k]!=='')body.append(node('p',k+': '+String(p[k]).replace(/<[^>]*>/g,' ').slice(0,3000)));body.append(node('p','Checked '+new Date(s.updated).toISOString().slice(0,16).replace('T',' ')+'Z'));}if(!detail.open)detail.showModal();return true;}};
}
