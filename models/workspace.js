const shortUTC=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const local=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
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
   const hours=Math.floor(frame.hour),minutes=Math.round((frame.hour-hours)*60);
   const lead=minutes?'F'+String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0'):'F'+String(hours).padStart(2,'0');
   return {label:utc,detail:lead+' · '+local,value:String(index),group:utc.split(',')[0]};
  });
 }
 function nativeItems(select){
  return Array.from(select.options,o=>({label:o.label,detail:'',group:o.parentElement?.tagName==='OPTGROUP'?o.parentElement.label:'',value:o.value,disabled:o.disabled}));
 }
 function paintPicker(){
  const select=selectIds[kind]?el(selectIds[kind]):null;
  const current=kind==='time'?String(state?.index??0):select?.value;
  let group=null;const frag=document.createDocumentFragment();
  const options=(select?nativeItems(select):frameItems()).filter(o=>pickerMatches(o,search.value));
  for(const o of options){
   if(o.group&&o.group!==group){const title=document.createElement('h3');title.textContent=o.group;frag.append(title);}
   group=o.group;
   const b=document.createElement('button');b.type='button';b.className='forecast-choice';
   const label=document.createElement('strong');label.textContent=o.label;b.append(label);
   if(o.detail){const detail=document.createElement('span');detail.textContent=o.detail;b.append(detail);}
   b.setAttribute('aria-pressed',String(o.value===current));b.disabled=o.disabled===true;
   b.onclick=()=>{
    if(kind==='time')jump(Number(o.value));
    else if(select&&select.value!==o.value){select.value=o.value;select.dispatchEvent(new Event('change'));}
    dialog.close();
   };
   frag.append(b);
  }
  if(!options.length){const m=document.createElement('p');m.textContent=search.value?'No matching options.':'No published options yet.';frag.append(m);}
  list.replaceChildren(frag);
 }
 function open(next){
  kind=next;el('forecast-picker-title').textContent=names[kind];search.value='';
  search.placeholder=kind==='time'?'Filter by valid time or F-hour':'Filter '+names[kind].toLowerCase();
  paintPicker();if(!dialog.open)dialog.showModal();
  el('forecast-picker-close').focus();
 }
 for(const key of Object.keys(names))el('forecast-chip-'+key).onclick=()=>open(key);
 el('forecast-picker-close').onclick=()=>dialog.close();
 search.oninput=paintPicker;
 function sync(next){
  state=next;
  const {frame,model,product,run,automatic,loading,compare}=next;
  const {utc,local:time}=validLabels(frame?.valid);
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
