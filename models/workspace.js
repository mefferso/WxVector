const shortUTC=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const local=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
export function forecastLead(hour){
 if(!Number.isFinite(hour))return 'Valid';
 const minutes=Math.round(hour*60);
 return 'F'+String(Math.floor(minutes/60)).padStart(2,'0')+(minutes%60?':'+String(minutes%60).padStart(2,'0'):'');
}
export function validLabels(valid){
 if(!Number.isFinite(valid))return {utc:'—',local:'No published frame'};
 return {utc:shortUTC.format(valid)+'Z',local:local.format(valid)};
}
export function pickerMatches(item,query){
 const parts=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const haystack=[item.label,item.detail,item.group,item.value].join(' ').toLowerCase();
 return parts.every(p=>haystack.includes(p));
}
export function createForecastWorkspace({el,frames,jump}){
 const dialog=el('forecast-picker'),search=el('forecast-picker-filter'),list=el('forecast-picker-options');
 const selectIds={model:'model-a',field:'field-a',run:'run-a',compare:'compare'};
 const names={model:'Model',field:'Product',run:'Initialization',time:'Forecast valid time',compare:'Map comparison'};
 let kind=null,state=null;
 function frameItems(){
  return frames().map((frame,index)=>{
   const {utc,local}=validLabels(frame.valid);
   const lead=forecastLead(frame.hour);
   return {label:utc,detail:lead+' · '+local,value:String(index),group:utc.split(',')[0]};
  });
 }
 function nativeItems(select){
  return Array.from(select.options,o=>({label:o.label,detail:'',group:o.parentElement?.tagName==='OPTGROUP'?o.parentElement.label:'',value:o.value,disabled:o.disabled}));
 }
 function choose(select,value){
  if(select.value!==value){select.value=value;select.dispatchEvent(new Event('change'));}
  dialog.close();
 }
 function paintPicker(){
  const select=selectIds[kind]?el(selectIds[kind]):null;
  const current=kind==='time'?String(state?.index??0):select?.value;
  const shortcuts=el('forecast-picker-shortcuts');
  shortcuts.replaceChildren();
  if((kind==='model'||kind==='run')&&!search.value.trim()){
   const b=document.createElement('button');b.type='button';
   const value=kind==='model'?'model':'runs';
   b.textContent=kind==='model'?'Compare models':'Compare runs';
   b.setAttribute('aria-pressed',String(el('compare').value===value));
   b.onclick=()=>choose(el('compare'),value);
   shortcuts.append(b);
  }
  let group=null,section=null;const frag=document.createDocumentFragment();
  const options=(select?nativeItems(select):frameItems()).filter(o=>pickerMatches(o,search.value));
  for(const o of options){
   if(kind==='field'&&o.group!==group){
    section=document.createElement('details');section.className='forecast-category';
    section.open=Boolean(search.value.trim())||options.some(item=>item.group===o.group&&item.value===current);
    const title=document.createElement('summary');title.textContent=o.group||'Products';section.append(title);frag.append(section);
   } else if(kind!=='field'&&o.group&&o.group!==group){const title=document.createElement('h3');title.textContent=o.group;frag.append(title);}
   group=o.group;
   const b=document.createElement('button');b.type='button';b.className='forecast-choice';
   const label=document.createElement('strong');label.textContent=o.label;b.append(label);
   if(o.detail){const detail=document.createElement('span');detail.textContent=o.detail;b.append(detail);}
   b.setAttribute('aria-pressed',String(o.value===current));b.disabled=o.disabled===true;
   b.onclick=()=>{
    if(kind==='time'){jump(Number(o.value));dialog.close();}
    else if(select)choose(select,o.value);
   };
   (section??frag).append(b);
  }
  if(!options.length){const m=document.createElement('p');m.textContent=search.value?'No matching options.':'No published options yet.';frag.append(m);}
  list.replaceChildren(frag);
 }
 function open(next){
  kind=next;
  dialog.dataset.kind=kind;
  const anchor=el('forecast-chip-'+next),rect=anchor.getBoundingClientRect();
  if(rect.width&&rect.height){
   dialog.style.setProperty('--anchor-left',Math.round(rect.left)+'px');
   dialog.style.setProperty('--anchor-bottom',Math.round(window.innerHeight-rect.top+5)+'px');
   dialog.style.setProperty('--anchor-top',Math.round(rect.bottom+5)+'px');
  }
  el('forecast-picker-title').textContent=names[kind];search.value='';
  search.placeholder=kind==='time'?'Filter by valid time or F-hour':'Filter '+names[kind].toLowerCase();
  paintPicker();if(!dialog.open)dialog.showModal();
  el('forecast-picker-close').focus({preventScroll:true});
  if(kind!=='field'){const selected=list.querySelector('[aria-pressed="true"]');if(selected)list.scrollTop=Math.max(0,selected.offsetTop-list.offsetTop-list.clientHeight/2);}

 }
 for(const key of Object.keys(names))el('forecast-chip-'+key).onclick=()=>open(key);
 el('forecast-picker-close').onclick=()=>dialog.close();
 let outside=false;
 dialog.addEventListener('pointerdown',e=>{outside=e.target===dialog&&!inside(e);});
 dialog.addEventListener('click',e=>{if(outside&&e.target===dialog&&!inside(e))dialog.close();outside=false;});
 function inside(e){const r=dialog.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;}
 search.oninput=paintPicker;
 function sync(next){
  state=next;
  const {frame,model,product,run,automatic,loading,compare,showing}=next;
  const {utc,local:time}=validLabels(frame?.valid);
  const timeChip=el('forecast-chip-time');
  timeChip.firstElementChild.textContent=forecastLead(frame?.hour);
  const pending=el('forecast-chip-time-pending');
  const mismatch=Boolean(showing && (loading||showing.valid!==frame?.valid||showing.model!==model||showing.run!==run||showing.product!==product));
  pending.hidden=!mismatch;
  pending.textContent=mismatch?'Map: '+showing.model+' · '+forecastLead(showing.hour)+' · '+validLabels(showing.valid).local:'';
  timeChip.setAttribute('aria-label',frame?'Forecast valid time '+forecastLead(frame.hour)+' '+utc+' '+time:'Forecast valid time');
  el('forecast-chip-model-value').textContent=model;
  el('forecast-chip-field-value').textContent=product;
  el('forecast-chip-run-value').textContent=run;
  el('forecast-chip-run-mode').textContent=run==='—'?'':automatic?'Latest available':'Pinned cycle';
  el('forecast-chip-time-value').textContent=utc;
  el('forecast-chip-time-local').textContent=time;
  el('forecast-chip-compare-value').textContent=compare==='model'?'Compare models':compare==='runs'?'Compare runs':compare==='radar'?'Model + radar':'Single map';
  el('forecast-chip-time').disabled=loading||!frame;
  el('forecast-chip-run').disabled=el('run-a').disabled;
  el('forecast-chip-field').disabled=el('field-a').disabled;
 }
 return {sync,open};
}
