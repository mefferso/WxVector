import { createForecastWorkspace } from './workspace.js';
import { FIELDS, MODEL_PRODUCTS, paletteLegend, smoothingEnabled, productCategory } from './products.js';
import { MODELS, discoverRuns, iemRun, listForecast, modelLabel, feedType } from './source.js';
import { ForecastCache, forecastKey } from './cache.js';
import { modelSampleText } from './sample.js';
import { chooseLoopFrames, frameBytes, loopBytes, autoWindow } from './loop.js';
import { PROFILES, profileFor, frameCapacity } from './performance.js';

const $ = id => document.getElementById(id);
const utc = time => new Date(time).toISOString().slice(5, 16).replace('T', ' ') + 'Z';
const lead = hours => hours % 1 === 0 ? `F${String(hours).padStart(2, '0')}` :
  `+${Math.floor(hours)}h${String(Math.round((hours % 1) * 60)).padStart(2, '0')}`;
import { forecastTimeLines } from './time-label.js';
import { loadOMProfile, fetchOMRun, OM_MODELS } from './openmeteo.js';
const nearest = (items, time, getter = value => value) => items.reduce((best, item) =>
  best == null || Math.abs(getter(item) - time) < Math.abs(getter(best) - time) ? item : best, null);

export function createModelViewer(hooks) {
  let cache;
  let smoothingPreferences = hooks.read('model-smoothing',{}) || {};
  let region = hooks.read('model-region','gulf');
  if(!['local','gulf','se','full'].includes(region))region='gulf';
  let profileName=hooks.read('cache-profile','performance');
  if(!Object.hasOwn(PROFILES,profileName))profileName='performance';
  let profile=profileFor(profileName), direction=0, priorSelection=null;
  let enabled = false;
  let compare = hooks.read('model-compare', '');
  if (!['model', 'runs', 'radar'].includes(compare)) compare = '';
  const paired=(v=compare)=>v==='model'||v==='runs';
  let playing = false;
  let timer;
  let sliderIndex = 0;
  let scrubTimer, selectionSerial = 0;
  let loop = null, loopNotice = '', legendSignature = '';
  let autoHours=Number(hooks.read('auto-cache-hours',profile.hours));
  if(![0,6,12,24,-1].includes(autoHours))autoHours=profile.hours;
  let favoriteCache=hooks.read('favorite-cache',true)!==false;
  let diskEnabled=hooks.read('disk-cache',true)!==false;
  let trackSignature='', prefetchFailures=new Map();
  const quickDefaults={HRRR:['ref','mlcape','srh1','uh','qpf'],RRFSH:['ref','mlcape','srh1','uh','qpf1'],RRFS:['ref','qpf','temp','dew','wind'],REFS:['pRef','pCape','pUh','pQpf'],GFS:['ref','cape','srh3','qpf','temp']};
  const panes = Object.fromEntries(['a', 'b'].map(slot => {
    const saved = hooks.read(`model-${slot}`, {});
    const model = Object.hasOwn(MODELS, saved?.model) ? saved.model : 'HRRR';
    return [slot, { slot, model, product: FIELDS[model].includes(saved?.product) ? saved.product : slot === 'b' && model === 'HRRR' ? 'temp' : FIELDS[model][0],
      automatic: saved?.automatic !== false, run: Number.isFinite(saved?.run) ? saved.run : null,
      rawFrames: [], frames: [], runs: [], serial: 0, render: 0 }];
  }));

  function preference(state) {
    const { model, product, automatic, run } = state;
    hooks.save(`model-${state.slot}`, { model, product, automatic, run });
  }

  function summary(message, error = false) {
    $('forecast-status').textContent = message;
    $('forecast-status').dataset.state = error ? 'error' : '';
  }

  function label(slot, message) {
    const element = $(`model-label-${slot}`);
    element.replaceChildren();
    for (const line of (message || '').split('\n')) {
      const row = document.createElement('div');
      row.textContent = line;
      element.append(row);
    }
    element.hidden = !message;
  }

  function refreshFieldOptions(state) {
    const select = $(`field-${state.slot}`);
    const groups=new Map();
    for(const key of FIELDS[state.model]){const category=productCategory(key);if(!groups.has(category)){const group=document.createElement('optgroup');group.label=category;groups.set(category,group);}groups.get(category).append(new Option(MODEL_PRODUCTS[key].label,key));}
    select.replaceChildren(...groups.values());
    select.value = state.product;
    if (state.slot === 'a') quickFields();
  }

  function quickFields() {
    const state = panes.a;
    const aliases = {ref:'REF',iemRef:'REF 15m',iemType:'PType',mlcape:'MLCAPE',cape:'CAPE',srh1:'SRH',srh3:'SRH 3km',uh:'UH',qpf:'QPF',qpf1:'1h QPF',qpfTotal:'Total QPF',shear:'SHR6',shear1:'SHR1',mlcin:'MLCIN',temp:'TEMP',dew:'DEW',wind:'WIND',slp:'MSLP',pRef:'P REF',pCape:'P CAPE',pUh:'P UH',pQpf:'P QPF'};
    const keys = [...quickDefaults[state.model]];
    if (!keys.includes(state.product)) keys.push(state.product);
    const buttons = keys.map(key => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = aliases[key] || MODEL_PRODUCTS[key].label;
      button.title = MODEL_PRODUCTS[key].label;
      button.setAttribute('aria-pressed', String(key === state.product));
      button.onclick = () => {
        if (key === state.product) return;
        const select = $('field-a'); select.value = key;
        select.dispatchEvent(new Event('change'));
      };
      return button;
    });
    const all = document.createElement('button'); all.type='button'; all.textContent='All ›';
    all.onclick = () => workspace.open('field');
    $('quick-fields').replaceChildren(...buttons, all);
  }

  function refreshRunOptions(state) {
    const select = $(`run-${state.slot}`);
    const earlier=state.slot==='b'&&compare==='runs';
    const runs=earlier?state.runs.filter(run=>run<panes.a.run):state.runs;
    select.replaceChildren(...(earlier?[]:[new Option('Latest run','latest')]),...runs.map(run=>new Option(utc(run),run)));
    select.value=state.automatic&&!earlier?'latest':state.run;
    if (select.selectedIndex < 0&&!earlier) select.value='latest';
    select.disabled=!runs.length;
  }

  const sourceIdentity=state=>state.model+'|'+(MODEL_PRODUCTS[state.product].iem||feedType(state.model,state.product));
  const sourceReady=state=>state.sourceKey===sourceIdentity(state);

  function applyProductFrames(state, valid) {
    const product = MODEL_PRODUCTS[state.product];
    state.frames = product.accumulation || product.interval ? state.rawFrames.filter(frame => frame.hour > 0) : state.rawFrames;
    if (state.slot === 'a' && valid != null) sliderIndex = Math.max(0, state.frames.indexOf(nearest(state.frames, valid, frame => frame.valid)));
  }

  const timeline = () => loop?.phase === 'ready' ? loop.frames : panes.a.frames;

  const workspace=createForecastWorkspace({el:$,frames:timeline,jump:i=>{pause();$('forecast-time-note').textContent='';void selectFrame(i);}});

  function updateCacheTrack(){
    const frames=timeline(), state=panes.a, track=$('model-cache-track');
    const marks=frames.map(frame=>cache?.has(frame,state.product)?'1':cache?.pending.has(forecastKey(frame,state.product))?'2':'0');
    const signature=marks.join('');
    if(signature===trackSignature)return;
    trackSignature=signature;
    const children=marks.map(mark=>{const span=document.createElement('span');span.className=mark==='1'?'cached':mark==='2'?'pending':'';return span;});
    track.replaceChildren(...children);
    const count=marks.filter(x=>x==='1').length;
    track.setAttribute('aria-label',count+' of '+frames.length+' forecast frames cached in memory');
    track.title=count+' of '+frames.length+' forecast frames cached · cyan ready, gray loading';
  }
  function controls() {
    const frames = timeline();
    const loading = loop?.phase === 'loading' || !sourceReady(panes.a) || panes.a.loading===true;
    const slider = $('model-frame');
    slider.value = sliderIndex;
    slider.max = Math.max(0, frames.length - 1);
    slider.value = sliderIndex;
    slider.disabled = loading || frames.length < 2;
    const frame = frames[sliderIndex];
    const text = frame ? lead(frame.hour) : '—';
    $('model-lead').textContent = frame && frames.length > 1 ? text + ' of ' + lead(frames.at(-1).hour) : text;
    $('model-start').textContent = frames.length ? lead(frames[0].hour) : '—';
    $('model-end').textContent = frames.length ? lead(frames.at(-1).hour) : '—';
    const {model,product,run,automatic}=panes.a;
    const current=panes.a.current;
    const showing=current&&{model:modelLabel(current.model),product:MODEL_PRODUCTS[current.productKey].label,run:utc(current.init),hour:current.frame.hour,valid:current.frame.valid};
    workspace.sync({frame,index:sliderIndex,model:modelLabel(model),product:MODEL_PRODUCTS[product].label,run:run==null?'—':utc(run),automatic,loading,compare,showing});
    slider.setAttribute('aria-valuetext', frame ? `${text} valid ${utc(frame.valid)}` : 'No forecasts available');
    $('model-play').disabled = loading || frames.length < 2;
    $('model-back').disabled = loading || sliderIndex <= 0 || !frames.length;
    $('model-forward').disabled = loading || sliderIndex >= frames.length - 1;
    updateLoopButton();
    updateCacheTrack();
  }

  function updateSmoothing() {
    for (const state of Object.values(panes)) {
      const model=state.current?.model ?? state.model;
      hooks.smoothing(state.slot,smoothingEnabled(model,smoothingPreferences));
    }
    const state=panes.a;
    const model=state.current?.model ?? state.model;
    const product=MODEL_PRODUCTS[state.current?.productKey ?? state.product];
    const button=$('model-smooth');
    button.disabled=Boolean(product.iem);
    button.setAttribute('aria-pressed',String(!product.iem && smoothingEnabled(model,smoothingPreferences)));
    button.title=product.iem?'Provider imagery cannot use native smoothing':'Toggle visual interpolation for '+model+'; sampling remains native';
  }
  $('model-smooth').onclick=()=>{
    const model=panes.a.current?.model ?? panes.a.model;
    smoothingPreferences={...smoothingPreferences,[model]:!smoothingEnabled(model,smoothingPreferences)};
    hooks.save('model-smoothing',smoothingPreferences);
    updateSmoothing();
  };

  function legend() {
    const signature = [compare,...(paired()?[panes.a,panes.b]:[panes.a]).map(state=>[state.current?.model??state.model,state.current?.productKey??state.product].join(':'))].join('|');
    if(signature===legendSignature)return;
    legendSignature=signature;
    updateSmoothing();
    const body = $('model-legend-body');
    body.replaceChildren();
    for (const state of paired() ? [panes.a, panes.b] : [panes.a]) {
      const product = MODEL_PRODUCTS[state.current?.productKey ?? state.product];
      const item = document.createElement('div');
      item.className = 'legend-item';
      const title = document.createElement('div');
      title.className = 'legend-title';
      title.textContent = (paired() ? modelLabel(state.current?.model ?? state.model) + ' · ' : '') + (product.unit || product.label);
      item.append(title);
      if (product.stops) {
        const palette = paletteLegend(product,paired());
        const bar = document.createElement('div');
        bar.className = 'legend-bar';
        bar.style.background=palette.background;
        const ticks=document.createElement('div');
        ticks.className='legend-values';
        for (const {value,position} of palette.ticks) {
          const tick=document.createElement('span');
          tick.textContent=value;
          tick.style.left=position+'%';
          if(position===0) tick.className='first';
          if(position===100) tick.className='last';
          ticks.append(tick);
        }
        item.append(bar, ticks);
      } else {
        const link = document.createElement('a');
        link.href = 'https://mesonet.agron.iastate.edu/GIS/model.phtml';
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = 'IEM product and color scale';
        item.append(link);
      }
      body.append(item);
    }
  }

  function showLoading(state, frame) {
    if (!state.displayed) label(state.slot, `${modelLabel(state.model)} – ${MODEL_PRODUCTS[state.product].label}\nLoading ${lead(frame.hour)}…`);
    if (state.slot === 'a' && $('forecast-status').dataset.state === 'error') summary('');
  }

  async function show(state, frame) {
    if (!frame || !sourceReady(state)) return;
    const revision = ++state.render;
    const productKey = state.product;
    const product = MODEL_PRODUCTS[productKey];
    const init = state.run;
    hooks.clearReading(state.slot);
    showLoading(state, frame);
    try {
      const result = product.iem ? null : await cache.load(frame, productKey, init, true);
      if (!enabled || revision !== state.render) return;
      hooks.smoothing(state.slot,smoothingEnabled(state.model,smoothingPreferences));
      hooks.paint(state.slot, result, product.iem ? frame.url : null);
      state.current = { result, productKey, frame, init, model: state.model };
      legend();
      const interval = result?.interval?.replace(/ fcst$/, '');
      state.displayed = true;
      updateLoopButton();
      updateCacheTrack();
      label(state.slot, forecastTimeLines(modelLabel(state.model), product.label, init, frame.valid).join('\n'));
      if(state.slot==='a')controls();
      if (interval) $(`model-label-${state.slot}`).title = interval;
      else $(`model-label-${state.slot}`).removeAttribute('title');
      if (state.slot === 'a') summary(product.info ? 'Derived · '+product.info : product.iem ? 'IEM imagery · no point values' : (interval || ''));
      if (result) console.debug('WxVector model frame', { model: state.model, product: productKey, hour: frame.hour,
        bytes: result.bytes, networkMs: result.networkMs, decodeMs: result.decodeMs, shape: [result.width, result.height] });
    } catch (error) {
      if (!enabled || revision !== state.render) return;
      hooks.paint(state.slot, null, null);
      state.displayed = false;
      state.current = null;
      updateLoopButton();
      legend();
      label(state.slot, `${modelLabel(state.model)} · ${lead(frame.hour)} unavailable\n${error.message}`);
      if (state.slot === 'a') summary(error.message, true);
    }
  }

  async function prefetch(index, serial) {
    const state=panes.a, product=state.product, run=state.run, model=state.model;
    const current=state.current;
    if(MODEL_PRODUCTS[product].iem||!enabled||loop||!current?.result||current.productKey!==product||current.init!==run||current.model!==model)return;
    const valid=()=>enabled&&!document.hidden&&!loop&&serial===selectionSerial&&state.product===product&&state.run===run&&state.model===model;
    const chosen=state.frames[index];
    if(!chosen)return;
    const possible=favoriteCache&&!playing&&!paired()?quickDefaults[model].filter(key=>key!==product&&FIELDS[model].includes(key)&&!MODEL_PRODUCTS[key].iem&&feedType(model,key)===feedType(model,product)&&(!(MODEL_PRODUCTS[key].accumulation||MODEL_PRODUCTS[key].interval)||chosen.hour>0)):[];
    const favoriteLimit=Math.min(4,frameCapacity(current.result,profile.ram*.20));
    const favorites=possible.slice(0,favoriteLimit);
    const fieldBytes=frameBytes(current.result)-current.result.vertices.byteLength;
    const reserve=paired()?profile.ram*.35:profile.ram*.10;
    const activeBudget=profile.ram-reserve-favorites.length*fieldBytes;
    const limit=Math.max(1,frameCapacity(current.result,activeBudget));
    const window=autoHours?autoWindow(state.frames,index,autoHours,limit,playing?1:direction):
      [0,1,-1,2,-2].map(offset=>state.frames[index+offset]).filter(Boolean).slice(0,limit);
    const neighbors=window.filter(frame=>frame!==chosen);
    // Touch resident active frames so old products/runs are evicted first.
    for(const frame of [...window].reverse())if(cache.has(frame,product))cache.store.get(forecastKey(frame,product));
    const jobs=[...neighbors.slice(0,2).map(frame=>[frame,product]),...favorites.map(key=>[chosen,key]),...neighbors.slice(2).map(frame=>[frame,product])];
    let cursor=0;
    async function next(){
      while(valid()&&cursor<jobs.length){
        const [frame,key]=jobs[cursor++];
        const id=forecastKey(frame,key);
        if(cache.has(frame,key)||Date.now()-(prefetchFailures.get(id)||0)<180000)continue;
        // Count outstanding work from the previous selection too.
        while(valid()&&!cache.pending.has(id)&&cache.pending.size>=profile.concurrency){
          await Promise.race([...cache.pending.values()].map(job=>job.promise.catch(()=>{})));
        }
        if(!valid())return;
        try{const pending=cache.load(frame,key,run);updateCacheTrack();await pending;}
        catch(error){if(error.name!=='AbortError'){if(prefetchFailures.size>=128)prefetchFailures.delete(prefetchFailures.keys().next().value);prefetchFailures.set(id,Date.now());}}
        finally{updateCacheTrack();}
      }
    }
    await Promise.all(Array.from({length:profile.concurrency},()=>next()));
  }

  async function selectFrame(index) {
    const serial = ++selectionSerial;
    const frames = timeline();
    if (loop?.phase==='loading' || !sourceReady(panes.a)) return;
    if (!frames.length) {
      controls();
      hooks.paint('a', null, null);
      panes.a.displayed = false;
      panes.a.current = null;
      label('a', `${modelLabel(panes.a.model)} · No published forecast hours for this selection`);
      return;
    }
    sliderIndex = Math.max(0, Math.min(frames.length - 1, index));
    const chosen = frames[sliderIndex];
    if(priorSelection?.run===panes.a.run&&priorSelection?.model===panes.a.model&&chosen.valid!==priorSelection.valid)direction=Math.sign(chosen.valid-priorSelection.valid);
    else if(priorSelection?.run!==panes.a.run||priorSelection?.model!==panes.a.model)direction=0;
    priorSelection={run:panes.a.run,model:panes.a.model,valid:chosen.valid};
    const synced=compare!=='runs'||(panes.b.model===panes.a.model&&panes.b.product===panes.a.product&&panes.b.run<panes.a.run);
    const comparison = paired() && synced && sourceReady(panes.b) ? panes.b.frames.find(frame => frame.valid === chosen.valid) : null;
    const keep = [forecastKey(chosen, panes.a.product)];
    for (const nearby of [sliderIndex - 2, sliderIndex - 1, sliderIndex + 1, sliderIndex + 2, sliderIndex + 3]) {
      if (frames[nearby]) keep.push(forecastKey(frames[nearby], panes.a.product));
    }
    if (comparison) keep.push(forecastKey(comparison, panes.b.product));
    cache.cancelExcept(keep);
    controls();
    const actions = [show(panes.a, chosen)];
    if (comparison) actions.push(show(panes.b, comparison));
    else if (paired()) {
      ++panes.b.render;
      panes.b.current = null;
      hooks.paint('b', null, null);
      panes.b.displayed = false;
      label('b', `${modelLabel(panes.b.model)} · no forecast at ${utc(chosen.valid)} in this run`);
    }
    await Promise.all(actions);
    if (!loop && serial === selectionSerial && panes.a.frames[sliderIndex] === chosen) void prefetch(sliderIndex, serial);
  }

  async function configure(state, { preserve = true, cycle, silent = false, draw = true } = {}) {
    const serial = ++state.serial;
    ++selectionSerial;
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    const oldValid = panes.a.frames[sliderIndex]?.valid;
    const oldHour = panes.a.frames[sliderIndex]?.hour;
    const prior = state.run;
    if(!silent)state.loading=true;
    const product = MODEL_PRODUCTS[state.product];
    if (!silent) {
      if (!state.displayed) label(state.slot, `${modelLabel(state.model)} · Checking published runs…`);
      if (state.slot === 'a' && $('forecast-status').dataset.state === 'error') summary('');
      if (state.slot === 'a') controls();
    }
    try {
      const service = product.iem ? await iemRun(product.iem, controller.signal) : null;
      const runs = service ? [service.time] : await discoverRuns(state.model, controller.signal, Date.now(),state.product);
      if (!runs.length) throw new Error('No recent published runs found');
      if (!enabled || serial !== state.serial) return;
      const choices=state.slot==='b'&&compare==='runs'?runs.filter(r=>r<panes.a.run):runs;
      if(!choices.length)throw Error('No earlier published run to compare');
      const selected=cycle!=null&&choices.includes(cycle)?cycle:(state.automatic?choices[0]:choices.includes(prior)?prior:nearest(choices,prior??choices[0]));
      const frames = service ? service.frames : await listForecast(state.model, selected, controller.signal,state.product);
      if (!enabled || serial !== state.serial) return;
      const unchanged = silent && state.run === selected && state.rawFrames.length === frames.length &&
        state.rawFrames.every((frame, i) => frame.url === frames[i].url);
      Object.assign(state, { run: selected, runs, rawFrames: frames, sourceKey:sourceIdentity(state),loading:false });
      applyProductFrames(state);
      if (unchanged) {
        refreshRunOptions(state);
        if(state.slot==='a') controls();
        return;
      }
      refreshRunOptions(state);
      preference(state);
      if (state.slot === 'a') {
        const target = preserve && oldValid != null ? nearest(state.frames, oldValid, frame => frame.valid) :
          oldHour != null ? nearest(state.frames, oldHour, frame => frame.hour) : state.frames[0];
        sliderIndex = Math.max(0, state.frames.indexOf(target));
        const note=$('forecast-time-note');
        note.textContent=preserve&&oldValid!=null&&target&&target.valid!==oldValid?'No exact '+utc(oldValid)+' frame. Selected '+utc(target.valid)+'.':'';
      }
      if (draw) await selectFrame(sliderIndex);
    } catch (error) {
      if (!enabled || serial !== state.serial) return;
      if (!silent) {
        state.loading=false;
        state.rawFrames = [];
        state.frames = [];
        state.runs = [];
        state.current = null;
        refreshRunOptions(state);
        if (state.slot === 'a') controls();
        hooks.paint(state.slot, null, null);
        state.displayed = false;
        label(state.slot, `${modelLabel(state.model)} · ${error.message}`);
      }
      if (state.slot === 'a') summary(error.message, true);
    }
  }

  function pause() {
    playing = false;
    clearTimeout(timer);
    clearTimeout(scrubTimer);
    $('model-play').setAttribute('aria-label', 'Play forecast');
  }

  async function tick() {
    if (!playing || timeline().length < 2) return pause();
    const start = performance.now();
    await selectFrame((sliderIndex + 1) % timeline().length);
    if (playing) timer = setTimeout(tick, Math.max(0, Number($('model-speed').value) - (performance.now() - start)));
  }

  function canLoop(){
    const state=panes.a, current=state.current;
    return enabled && sourceReady(state) && !paired() && !MODEL_PRODUCTS[state.product].iem &&
      current?.result && current.productKey===state.product && current.model===state.model &&
      current.init===state.run && state.frames.length>=2;
  }

  function updateLoopButton(){
    const button=$('model-loop');
    button.dataset.phase=loop?.phase || '';
    button.disabled=!loop && !canLoop();
    if(loop?.phase==='loading'){
      button.textContent='Cancel '+loop.done+'/'+loop.total;
      button.title='Cancel preloading forecast frames';
    }else if(loop?.phase==='ready'){
      button.textContent='Exit loop · '+loop.frames.length+(loop.frames.length<loop.total?'/'+loop.total:'');
      button.title=loop.notice || 'All loop frames held in memory; tap to exit';
    }else{
      button.textContent='Loop preload';
      button.title=loopNotice || (paired()?'Select single map or model + radar to preload':MODEL_PRODUCTS[panes.a.product].iem?'Provider raster imagery is not supported by native loop preload':'Preload a forecast loop');
    }
  }

  function exitLoop(){
    if(!loop)return;
    const old=loop;
    const frame=timeline()[sliderIndex];
    loop=null;
    ++selectionSerial;
    ++panes.a.render; ++panes.b.render;
    cache.releaseLoop();
    if(old.phase==='loading')cache.cancelExcept();
    sliderIndex=Math.max(0,panes.a.frames.indexOf(nearest(panes.a.frames,frame?.valid ?? panes.a.current?.frame?.valid ?? 0,x=>x.valid)));
    controls();
  }

  function requestedLoop(){
    return chooseLoopFrames(panes.a.frames,Number($('loop-start').value),Number($('loop-end').value),Number($('loop-stride').value));
  }

  function estimateLoop(){
    const selected=requestedLoop();
    const frame=panes.a.current?.result;
    const estimate=frame ? loopBytes(frame,selected.length) : 0;
    const over=estimate>profile.ram;
    $('loop-estimate').textContent=selected.length<2?'Choose at least two published frames.':
      selected.length+' frames · about '+Math.ceil(estimate/1048576)+' MiB decoded memory'+(over?' (shorten range or increase spacing; limit ':' (limit ')+Math.round(profile.ram/1048576)+' MiB)';
    $('loop-load').disabled=selected.length<2||over||!canLoop();
  }

  function openLoopDialog(){
    if(!canLoop())return;
    const state=panes.a;
    const options=()=>state.frames.map((frame,index)=>new Option(lead(frame.hour)+' · '+utc(frame.valid),index));
    $('loop-start').replaceChildren(...options());
    $('loop-end').replaceChildren(...options());
    const first=sliderIndex>=state.frames.length-1?0:sliderIndex;
    $('loop-start').value=first;
    const target=state.frames[first].hour+(autoHours===-1?Infinity:Math.max(12,autoHours));
    let last=state.frames.findIndex((frame,i)=>i>first&&frame.hour>=target);
    if(last<0)last=state.frames.length-1;
    $('loop-end').value=last;
    $('loop-stride').value='1';
    while(requestedLoop().length>2&&loopBytes(state.current.result,requestedLoop().length)>profile.ram){
      $('loop-end').value=Number($('loop-end').value)-1;
    }
    $('loop-context').textContent=modelLabel(state.model)+' · '+MODEL_PRODUCTS[state.product].label+' · '+utc(state.run);
    estimateLoop();
    $('forecast-loop-dialog').showModal();
  }

  async function preloadLoop(){
    if(!canLoop())return;
    const selected=requestedLoop();
    if(selected.length<2||loopBytes(panes.a.current.result,selected.length)>profile.ram)return;
    $('forecast-loop-dialog').close();
    pause();
    loopNotice='';
    ++selectionSerial;
    for(const state of Object.values(panes)){++state.serial;++state.render;state.controller?.abort();}
    cache.cancelExcept();
    const state=panes.a, product=state.product, run=state.run;
    const task={phase:'loading',frames:[],done:0,total:selected.length,notice:''};
    loop=task;
    controls();
    let failure='';
    for(const frame of selected){
      if(loop!==task||!enabled)return;
      try{
        await cache.retain(frame,product,run);
        if(loop!==task||!enabled)return;
        task.frames.push(frame);
      }catch(error){
        if(loop!==task||!enabled)return;
        failure=error.message;
        break;
      }
      task.done=task.frames.length;
      updateLoopButton();
      updateCacheTrack();
    }
    if(loop!==task||!enabled)return;
    if(task.frames.length<2){
      exitLoop();
      loopNotice='Loop not loaded: '+(failure||'Not enough available frames');
      updateLoopButton();
      summary(loopNotice,true);
      return;
    }
    task.phase='ready';
    task.notice=failure?'Loaded '+task.frames.length+' of '+task.total+' frames: '+failure:'All '+task.frames.length+' frames preloaded';
    sliderIndex=Math.max(0,task.frames.indexOf(nearest(task.frames,state.current?.frame?.valid??task.frames[0].valid,x=>x.valid)));
    controls();
    await selectFrame(sliderIndex);
    if(loop===task&&failure)summary(task.notice,true);
  }

  $('model-loop').onclick=()=>{
    if(loop){pause();exitLoop();loopNotice='';void selectFrame(sliderIndex);}
    else openLoopDialog();
  };
  $('loop-close').onclick=()=>$('forecast-loop-dialog').close();
  for(const id of ['loop-start','loop-end','loop-stride'])$(id).onchange=estimateLoop;
  $('loop-load').onclick=()=>void preloadLoop();

  for (const state of Object.values(panes)) {
    const model = $(`model-${state.slot}`);
    model.replaceChildren(...Object.keys(MODELS).map(name => new Option(modelLabel(name), name)));
    model.value = state.model;
    model.onchange = () => {
      pause(); exitLoop();
      ++state.render;
      state.model = model.value;
      if(state.slot==='a')$('run-a').disabled=true;
      // Preserve the user's automatic/latest selection across models.
      if (!FIELDS[state.model].includes(state.product)) state.product = FIELDS[state.model][0];
      refreshFieldOptions(state);
      if(state.slot==='a')controls();
      legend();
      void (async()=>{await configure(state);if(state.slot==='a'&&compare==='runs')await configurePreviousRun();})();
    };
    refreshFieldOptions(state);
    $(`field-${state.slot}`).onchange = event => {
      pause(); exitLoop();
      ++state.render;
      const previousKey=state.product;
      const previous = MODEL_PRODUCTS[previousKey];
      state.product = event.target.value;
      if (state.slot === 'a') quickFields();
      preference(state);
      legend();
      if (previous.iem || MODEL_PRODUCTS[state.product].iem || !sourceReady(state) || feedType(state.model,previousKey)!==feedType(state.model,state.product)) {
        if(state.slot==='a')controls();
        void (async()=>{await configure(state);if(state.slot==='a'&&compare==='runs')await configurePreviousRun();})();
      }
      else {
        applyProductFrames(state, panes.a.frames[sliderIndex]?.valid);
        if(state.slot==='a'&&compare==='runs')void configurePreviousRun();else void selectFrame(sliderIndex);
      }
    };
    $(`run-${state.slot}`).onchange = event => {
      pause(); exitLoop();
      ++state.render;
      state.automatic = event.target.value === 'latest';
      void (async()=>{await configure(state,{cycle:state.automatic?undefined:Number(event.target.value)});if(state.slot==='a'&&compare==='runs')await configurePreviousRun();})();
    };
  }

  async function setCompare(value) {
    exitLoop();
    compare = value;
    updateLoopButton();
    hooks.save('model-compare', value);
    $('compare').value = value;
    $('model-b-controls').hidden = !paired(value);
    $('model-b').disabled=value==='runs';$('field-b').disabled=value==='runs';
    controls();
    ++panes.b.render;
    panes.b.current = null;
    panes.b.displayed = false;
    ++panes.b.serial;
    panes.b.controller?.abort();
    hooks.compare(value);
    legend();
    if(value==='runs')await configurePreviousRun();
    else if(value==='model')await configure(panes.b);
    else label('b', value === 'radar' ? 'Observed NWS radar mosaic · IEM\nComposite time unavailable' : '');
  }

  async function configurePreviousRun(options={}){
    const source=panes.a, other=panes.b;
    if(other.model!==source.model||other.product!==source.product){other.model=source.model;other.product=source.product;other.run=null;}
    other.automatic=false;if(other.run==null||other.run>=source.run)other.run=source.runs.find(t=>t<source.run)??null;
    $('model-b').value=other.model;refreshFieldOptions(other);
    await configure(other,options);
  }

  async function refresh(silent = false) {
    if (!enabled || loop || $('forecast-loop-dialog').open) return;
    if(compare==='runs'){await configure(panes.a,{silent,draw:false});await configurePreviousRun({silent,draw:false});}
    else {const active=paired()?[panes.a,panes.b]:[panes.a];await Promise.all(active.map(pane=>configure(pane,{silent,draw:false})));}
    if (enabled && !loop && !playing && panes.a.frames.length) {
      const frame = panes.a.frames[sliderIndex];
      if (!silent || panes.a.current?.frame?.valid !== frame?.valid || panes.a.current?.init !== panes.a.run ||
          paired() && (panes.b.current?.frame?.valid !== frame?.valid || panes.b.current?.init !== panes.b.run)) await selectFrame(sliderIndex);
      else void prefetch(sliderIndex,selectionSerial);
    }
  }

  function restartPrefetch(){
    ++selectionSerial;
    if(enabled&&!loop&&!playing&&panes.a.current?.result){
      const chosen=panes.a.frames[sliderIndex];
      const keep=chosen?[forecastKey(chosen,panes.a.product)]:[];
      if(paired()){
        const other=panes.b.frames.find(f=>f.valid===chosen?.valid);
        if(other)keep.push(forecastKey(other,panes.b.product));
      }
      cache.cancelExcept(keep);
      void prefetch(sliderIndex,selectionSerial);
    }
  }
  $('cache-profile').value=profileName;
  $('cache-profile').onchange=e=>{
    pause();exitLoop();++selectionSerial;cache?.cancelExcept();
    profileName=e.target.value;profile=profileFor(profileName);
    hooks.save('cache-profile',profileName);
    autoHours=profile.hours;hooks.save('auto-cache-hours',autoHours);
    $('auto-cache-hours').value=String(autoHours);
    cache?.setProfile(profile);updateCacheTrack();
    if(enabled)void selectFrame(sliderIndex);
  };
  function updateDiagnostics(){
    if(!cache||!$('cache-diagnostics').open)return;
    const n=cache.stats,requests=n.hits+n.misses+n.joins;
    const current=panes.a.current?.result;
    const disk=cache.diskStats;
    const mib=value=>(value/1048576).toFixed(1)+' MiB';
    const lines=[
      'Decoded RAM: '+mib(cache.store.bytes)+' / '+mib(profile.ram),
      'Active field: '+timeline().filter(frame=>cache.has(frame,panes.a.product)).length+' / '+timeline().length+' frames in RAM',
      'All cached fields: '+cache.store.entries.size+' · '+cache.store.pins.size+' pinned',
      'Foreground RAM hits: '+(requests?(100*n.hits/requests).toFixed(1)+'% ('+n.hits+'/'+requests+')':'—'),
      'Disk hits: '+n.decodedDiskHits+' decoded frames · '+n.diskHits+' GRIB ranges',
      'Disk: '+(disk?.available?mib(disk.bytes)+' / '+mib(profile.disk)+' ('+disk.count+' entries)':disk?'Unavailable':'Checking…'),
      'Pending fields: '+cache.pending.size,
    ];
    if(current&&MODEL_PRODUCTS[panes.a.current?.productKey]?.calculate)lines.push('Derived ingredients: '+mib(current.bytes||0)+' GRIB ranges (includes cached bytes)');
    if(current)lines.push('Grid: '+current.width+' × '+current.height+' · '+mib(frameBytes(current))+' per frame (includes shared geometry)');
    $('cache-stats').textContent=lines.join('\n');
  }
  $('cache-diagnostics').addEventListener('toggle',()=>{if($('cache-diagnostics').open){cache?.requestDiskStats();updateDiagnostics();}});
  setInterval(()=>{if(enabled&&!document.hidden&&$('cache-diagnostics').open){cache?.requestDiskStats();updateDiagnostics();}},2500);
  $('auto-cache-hours').value=String(autoHours);
  $('auto-cache-hours').onchange=e=>{autoHours=Number(e.target.value);hooks.save('auto-cache-hours',autoHours);restartPrefetch();};
  $('favorite-cache').checked=favoriteCache;
  $('favorite-cache').onchange=e=>{favoriteCache=e.target.checked;hooks.save('favorite-cache',favoriteCache);restartPrefetch();};
  $('disk-cache').checked=diskEnabled;
  $('disk-cache').onchange=e=>{diskEnabled=e.target.checked;hooks.save('disk-cache',diskEnabled);cache?.setDisk(diskEnabled);};
  $('model-region').value = region;
  $('model-region').onchange = e => {
    pause(); exitLoop();
    region = ['local','gulf','se','full'].includes(e.target.value)?e.target.value:'gulf';
    hooks.save('model-region', region);
    ++selectionSerial; ++panes.a.render; ++panes.b.render;
    cache?.setRegion(region);
    if (enabled) void selectFrame(sliderIndex);
  };
  $('model-speed').value = hooks.read('model-speed', '420');
  $('model-speed').onchange = e => hooks.save('model-speed', e.target.value);
  $('compare').onchange = event => { pause(); void setCompare(event.target.value); };
  $('model-refresh').onclick = () => { pause(); exitLoop(); void refresh(); };
  $('model-frame').oninput = event => {
    pause();
    sliderIndex = Number(event.target.value);
    controls();
    ++selectionSerial;
    ++panes.a.render; ++panes.b.render;
    // Keep the displayed frame and its metadata until a settled request is ready.
    const frame=timeline()[sliderIndex];
    if (loop?.phase==='ready' || frame && cache?.has(frame,panes.a.product)) void selectFrame(sliderIndex);
    else scrubTimer = setTimeout(() => void selectFrame(sliderIndex), 85);
  };
  $('model-frame').onchange = () => { clearTimeout(scrubTimer); if(loop?.phase!=='ready')void selectFrame(Number($('model-frame').value)); };
  $('model-back').onclick = () => { pause(); void selectFrame(sliderIndex - 1); };
  $('model-forward').onclick = () => { pause(); void selectFrame(sliderIndex + 1); };
  $('model-play').onclick = () => {
    if (playing) return pause();
    clearTimeout(scrubTimer);
    playing = true;
    $('model-play').setAttribute('aria-label', 'Pause forecast');
    void tick();
  };
  setInterval(() => { if (!document.hidden && !playing) void refresh(true); }, 4 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); ++selectionSerial; }
    else if (enabled) void refresh(true);
  });

  function makeProfileSelection(model,init,hour,target){
    const native=['HRRR','RRFSH'].includes(model), fast=Boolean(OM_MODELS[model]);
    if((!native&&!fast)||!Number.isFinite(init)||!Number.isInteger(hour))return null;
    cache ||= new ForecastCache(region,diskEnabled,profile);
    const request={model,init,hour,target:[...target]};
    return {...request,valid:init+hour*3600000,
      atHour:h=>makeProfileSelection(model,init,h,target),
      ...(native?{load:(signal,progress,planOnly=false)=>cache.sounding({...request,planOnly},signal,progress)}:{}),
      ...(fast?{loadFast:(signal)=>loadOMProfile(request,signal),fastHourList:async(signal)=>{
        const {data}=await fetchOMRun(request,signal);
        return [...new Set((data.hourly?.time||[]).map(t=>(Date.parse(t.endsWith('Z')?t:t+'Z')-init)/3600000).filter(h=>Number.isInteger(h)&&h>=0))].sort((a,b)=>a-b);
      }}:{})};
  }

  return {
    async open() {
      enabled = true;
      cache ||= new ForecastCache(region,diskEnabled,profile);
      $('model-panel').hidden = false;
      controls();
      if (paired()) {
        $('compare').value = compare;
        $('model-b-controls').hidden = false;
        $('model-b').disabled=compare==='runs';$('field-b').disabled=compare==='runs';
        hooks.compare(compare);
        legend();
        await refresh();
      } else {
        await setCompare(compare);
        await configure(panes.a);
      }
    },
    close() {
      enabled = false;
      ++selectionSerial;
      pause(); exitLoop();
      if($('forecast-loop-dialog').open)$('forecast-loop-dialog').close();
      cache?.cancelExcept();
      for (const pane of Object.values(panes)) {
        ++pane.render;
        ++pane.serial;
        pane.controller?.abort();
        pane.current = null;
        pane.displayed = false;
        label(pane.slot, '');
      }
      legendSignature=''; trackSignature='';
      $('model-panel').hidden = true;
      hooks.paint('a', null, null);
      hooks.paint('b', null, null);
      hooks.compare('');
    },
    frameContext(slot='a'){
      const c=panes[slot]?.current;
      return c?{model:c.model,init:c.init,hour:c.frame.hour,valid:c.frame.valid}:null;
    },
    profileSelection(model,init,hour,target){return makeProfileSelection(model,init,hour,target);},
    soundingSelection(slot,target){
      const current=panes[slot]?.current;
      if(!current?.result)return null;
      return makeProfileSelection(current.model,current.init,current.frame.hour,target);
    },
    sample(slot, target, compact = false) {
      if (slot === 'b' && !paired()) return 'Mosaic · values unavailable';
      return modelSampleText(panes[slot].current, target, compact);
    },
    tap(slot, target) {
      if (slot === 'b' && !paired()) return;
      const current = panes[slot].current;
      if (!current) return;
      hooks.reading(slot, modelSampleText(current, target));
    },
  };
}
