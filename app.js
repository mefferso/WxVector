import 'maplibre-gl/dist/maplibre-gl.css';
import { Marker } from 'maplibre-gl';
import './style.css';
import { destination, inverse } from './radar/geometry.js';
import { makePane, displayPane, setMeasurement, setLocation, setTheme, readView, syncMaps, refreshMosaic, displayModel, setModelAppearance } from './radar/maps.js';

import { createModelViewer } from './models/viewer.js';
import { setupCredentials } from './obs/credentials-ui.js';
import { createObservations } from './obs/viewer.js';
import { createSoundings } from './soundings/viewer.js';
import { createHazards } from './hazards/viewer.js';

const el = id => document.getElementById(id);
const emptyReading = pane => { el(`reading-${pane.slot}`).hidden = true; el(`point-sounding-${pane.slot}`).hidden=true; };

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem('wx.' + key)) ?? fallback; } catch { return fallback; }
}

function save(key, value) {
  try { localStorage.setItem('wx.' + key, JSON.stringify(value)); } catch { /* optional storage */ }
}


let theme = read('theme') === 'light' ? 'light' : 'dark';
let opacity = Math.min(100, Math.max(0, Number(read('opacity', 75)) || 0)) / 100;
let modelOpacity = Math.min(100,Math.max(0,Number(read('model-opacity',95)) || 0))/100;
let modelMode = false, obsMode = false, radarMode = false, soundingMode = false;
let observations, soundings, hazards;
let measuring = false;
let points = [];
let unbindMaps;
let suppressClickUntil = 0;
const handlers = {
  site: () => {},
  showStations: () => false,
  observation: (pane,point) => Date.now() >= suppressClickUntil && !centerSampling && (soundings?.click(pane,point)||observations?.click(pane,point)||(!(soundingMode&&soundings?.method==='point')&&hazards?.click(pane,point))),
  click: (pane, target) => { if (Date.now() < suppressClickUntil) return; mapClick(pane, target); },
  isMeasuring: () => measuring,
  error: event => {
    if (modelMode && event.sourceId === 'mosaic') console.warn('IEM mosaic tiles unavailable');
    if (modelMode && event.sourceId === 'model-tiles') {
      el('forecast-status').dataset.state = 'error';
      el('forecast-status').textContent = 'One or more IEM forecast tiles failed to load';
    }
    if (event.error?.message === 'Map graphics context lost') gpsMessage(event.error.message);
    console.warn('WxVector map:', event.error?.message || event);
  },
};

const a = makePane('map', theme, { center: read('center', [-90.1, 30.3]), zoom: read('zoom', 7) }, handlers);
a.slot = 'a';
setModelAppearance(a,{opacity:modelOpacity});
let b;
let gpsWatch = null, gpsGeneration = 0, gpsPosition = null;
let centerSampling = false, sampleRAF = null;
displayPane(a, { sweep: null, opacity, mosaic: false });
bindCenterSampler(a);
bindPin(a);
a.map.on('moveend', () => {
  const { center, zoom } = readView(a.map);
  save('center', center);
  save('zoom', zoom);
});
el('opacity').value = Math.round(opacity * 100);
el('model-opacity').value = Math.round(modelOpacity * 100);
el('model-opacity').oninput = event => {
  modelOpacity=Number(event.target.value)/100;
  save('model-opacity',modelOpacity*100);
  for(const pane of [a,b].filter(Boolean)) setModelAppearance(pane,{opacity:modelOpacity});
};
function showReading(pane, message) {
  const output = el(`reading-${pane.slot}`);
  output.textContent = message;
  output.hidden = false;
}

function clearPane(pane) {
  displayPane(pane,{sweep:null,opacity,mosaic:(radarMode && pane.slot==='a') || (modelMode && pane.slot==='b' && el('compare').value==='radar')});
  emptyReading(pane);
  scheduleCenterSample();
}
function updateSplit(enabled) {
  if (enabled === Boolean(b)) return;
  el('pane-b').hidden = !enabled;
  el('maps').classList.toggle('is-split', enabled);
  if (enabled) {
    b = makePane('map-b', theme, readView(a.map), handlers);
    b.slot = 'b';
    setModelAppearance(b,{opacity:modelOpacity});
    bindCenterSampler(b);
    bindPin(b);
    setLocation(b, gpsPosition);
    displayPane(b, { sweep: null, opacity, mosaic: false });
    unbindMaps = syncMaps(a.map, b.map);
  } else {
    unbindMaps?.();
    removePin('b');
    b.map.remove();
    b = null;
  }
  requestAnimationFrame(() => { a.map.resize(); b?.map.resize(); observations?.sync(); soundings?.sync(); hazards?.sync(); });
  scheduleCenterSample();
}

function resetMeasure() {
  measuring = false;
  points = [];
  el('measure').setAttribute('aria-pressed', 'false');
  for (const pane of [a, b].filter(Boolean)) {
    setMeasurement(pane, []);
    emptyReading(pane);
  }
}

function mapClick(pane, target) {
  if (obsMode) return;
  if (soundingMode && !measuring) { if(soundings.method==='point'){soundings.selectTarget(target,pane.slot);placeSoundingMarker(target);} return; }
  if (centerSampling) return;
  if (modelMode && !measuring) {
    models.tap(pane.slot,target);
    const action=el('point-sounding-'+pane.slot),selection=models.soundingSelection(pane.slot,target);
    action.hidden=!selection;
    action.onclick=()=>{const latest=models.soundingSelection(pane.slot,target);if(latest){placeSoundingMarker(target);soundings.openModel(latest);}};
    return;
  }
  if (measuring) {
    if (points.length >= 2) points = [];
    points.push(target);
    let line = points;
    let message = 'Tap an end point.';
    if (points.length === 2) {
      const { distance, bearing } = inverse(...points);
      line = Array.from({ length: 33 }, (_, i) => destination(points[0], bearing, distance * i / 32));
      message = `${(distance / 1.609344).toFixed(1)} mi / ${distance.toFixed(1)} km · ${bearing.toFixed(1)}° true`;
    }
    for (const surface of [a, b].filter(Boolean)) {
      setMeasurement(surface, points, line);
      showReading(surface, message);
    }
    return;
  }
}

el('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  save('theme', theme);
  [a, b].filter(Boolean).forEach(pane => setTheme(pane, theme));
};
function gpsMessage(message) {
  if (!modelMode) el(soundingMode?'sounding-workspace-status':'obs-status').textContent=message;
  else {
    el('forecast-status').dataset.state = 'error';
    el('forecast-status').textContent = message;
  }
}
function toggleGPS(enabled) {
  const generation = ++gpsGeneration;
  if (gpsWatch !== null) navigator.geolocation?.clearWatch(gpsWatch);
  gpsWatch = null;
  gpsPosition = null;
  for (const pane of [a,b].filter(Boolean)) setLocation(pane, null);
  el('gps').setAttribute('aria-pressed', String(enabled));
  el('gps').title = enabled ? 'Hide my location' : 'Show my location';
  save('gps-enabled', enabled);
  if (!enabled) return;
  if (!navigator.geolocation) { toggleGPS(false); gpsMessage('GPS unavailable'); return; }
  gpsWatch = navigator.geolocation.watchPosition(pos => {
    if (generation !== gpsGeneration) return;
    gpsPosition = [pos.coords.longitude, pos.coords.latitude];
    for (const pane of [a,b].filter(Boolean)) setLocation(pane, gpsPosition);
  }, error => {
    if (generation !== gpsGeneration) return;
    if (error.code === 1) toggleGPS(false);
    gpsMessage('GPS · ' + error.message);
  }, {enableHighAccuracy:false, maximumAge:10000, timeout:15000});
}
el('gps').onclick = () => toggleGPS(el('gps').getAttribute('aria-pressed') !== 'true');
el('opacity').oninput = event => {
  opacity = Number(event.target.value) / 100;
  save('opacity', opacity * 100);
  for (const pane of [a,b].filter(Boolean)) displayPane(pane,{opacity,sweep:null,mosaic:(radarMode&&pane.slot==='a')||(modelMode&&pane.slot==='b'&&el('compare').value==='radar')});
};
el('measure').onclick = () => {
  if (measuring) return resetMeasure();
  if (centerSampling) toggleCenterSampling(false);
  measuring = true;
  el('measure').setAttribute('aria-pressed', 'true');
  showReading(a, 'Tap a start point.');
};
const paneFor = slot => slot === 'a' ? a : b;
const models = createModelViewer({
  read,
  save,
  smoothing: (slot,smooth) => { const pane=paneFor(slot); if(pane) setModelAppearance(pane,{smooth}); },
  paint: (slot, frame, tile) => {
    const pane = paneFor(slot);
    if (pane) displayModel(pane, frame, tile);
    scheduleCenterSample();
    queueMicrotask(()=>{updatePinSamples();soundings?.updateReady();});
  },
  compare: mode => {
    updateSplit(Boolean(mode));
    if (b) {
      clearPane(b);
      if (mode === 'radar') displayModel(b, null, null);
    }
  },
  reading: (slot, message) => {
    const pane = paneFor(slot);
    if (pane) showReading(pane, message);
  },
  clearReading: slot => {
    const pane = paneFor(slot);
    if (pane) emptyReading(pane);
  },
});

// Persistent sounding-location marker: an amber pill dropped wherever a
// sounding target is chosen or a model sounding is opened, restored across
// sessions and draggable — dragging retargets the Soundings workspace (and
// reopens the sounding in Models mode). Tap to reopen in Models mode.
let soundingMarker = null;
function placeSoundingMarker(target) {
  save('sounding-marker', target);
  if (!soundingMarker) {
    const element = document.createElement('div');
    element.className = 'sounding-marker';
    element.textContent = 'SOUNDING';
    element.title = 'Sounding location · drag to move';
    soundingMarker = new Marker({ element, draggable: true }).setLngLat(target).addTo(a.map);
    soundingMarker.on('dragend', () => {
      const coords = soundingMarker.getLngLat().toArray();
      save('sounding-marker', coords);
      soundings?.selectTarget(coords);
      if (modelMode&&!soundingMode) { const selection = models.soundingSelection('a', coords); if (selection) soundings.openModel(selection); }
    });
    element.addEventListener('click', event => {
      event.stopPropagation(); suppressClickUntil = Date.now() + 500;
      if (modelMode) { const selection = models.soundingSelection('a', soundingMarker.getLngLat().toArray()); if (selection) soundings.openModel(selection); }
    });
  } else soundingMarker.setLngLat(target);
  soundingMarker.getElement().style.display = (modelMode || soundingMode) ? '' : 'none';
}
// Sampling pin (trial, item 10): press-and-hold on the map drops a draggable
// pin that keeps sampling the displayed frame at its location — the value
// refreshes when frames, products or sites change, unlike the one-shot tap
// reading. Drag to move it; tap the pin to remove it. Center sampling stays
// available alongside it for comparison.
const pins = { a: null, b: null };
function placePin(pane, coord) {
  removePin(pane.slot);
  const element = document.createElement('div');
  element.className = 'sample-pin';
  element.title = 'Drag to move · tap to remove';
  const dot = document.createElement('div'); dot.className = 'sample-pin-dot';
  const label = document.createElement('div'); label.className = 'sample-pin-label'; label.textContent = '…';
  element.append(dot, label);
  const marker = new Marker({ element, draggable: true }).setLngLat(coord).addTo(pane.map);
  const pin = { marker, coord: [...coord], label };
  pins[pane.slot] = pin;
  marker.on('dragend', () => { pin.coord = marker.getLngLat().toArray(); updatePinSample(pane.slot); });
  element.addEventListener('click', event => { event.stopPropagation(); suppressClickUntil = Date.now() + 500; removePin(pane.slot); });
  updatePinSample(pane.slot);
}
function removePin(slot) {
  if (pins[slot]) { pins[slot].marker.remove(); pins[slot] = null; }
}
function updatePinSample(slot) {
  const pin = pins[slot];
  if (!pin) return;
  const pane = paneFor(slot);
  if (!pane) return;
  pin.label.textContent = modelMode ? models.sample(slot, pin.coord, true) : 'No gridded field';
}
function updatePinSamples() { updatePinSample('a'); updatePinSample('b'); }
function bindPin(pane) {
  const canvas = pane.map.getCanvas();
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  let press = null;
  canvas.addEventListener('pointerdown', event => {
    if(press) { clearTimeout(press.timer); press=null; }
    if(!modelMode || measuring || soundingMode&&soundings?.method!=='point' || !event.isPrimary || event.button!==0) return;
    const start = { x: event.clientX, y: event.clientY };
    const timer = setTimeout(() => {
      if (!press) return;
      press = null;
      const rect = canvas.getBoundingClientRect();
      const target=pane.map.unproject([start.x - rect.left, start.y - rect.top]).toArray();
      suppressClickUntil = Date.now() + 1000;
      const selection=models.soundingSelection(pane.slot,target);
      if(selection&&!centerSampling){placeSoundingMarker(target);soundings.openModel(selection);}
      else if(!soundingMode)placePin(pane,target);
    }, 550);
    press = { ...start, timer };
  });
  canvas.addEventListener('pointermove', event => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) { clearTimeout(press.timer); press = null; }
  });
  for (const name of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(name, () => {
    if (press) { clearTimeout(press.timer); press = null; }
  });
}

function bindCenterSampler(pane) {
  for (const event of ['move','resize','style.load']) pane.map.on(event, scheduleCenterSample);
}

function scheduleCenterSample() {
  if (!centerSampling || sampleRAF !== null) return;
  sampleRAF = requestAnimationFrame(() => {
    sampleRAF = null;
    if (!centerSampling) return;
    for (const [slot, pane] of [['a',a],['b',b]]) {
      el('center-sample-' + slot).hidden = !pane;
      if (!pane) continue;
      const canvas = pane.map.getCanvas();
      if (!canvas.clientWidth || !canvas.clientHeight) continue;
      const target = pane.map.unproject([canvas.clientWidth/2, canvas.clientHeight/2]).toArray();
      const message = models.sample(slot,target,true);
      const output = el('center-value-' + slot);
      if (output.textContent !== message) output.textContent = message;
      const action=el('center-sounding-'+slot),selection=modelMode?models.soundingSelection(slot,target):null;
      action.hidden=!selection;action.onclick=()=>{if(selection){placeSoundingMarker(target);soundings.openModel(selection);}};
    }
  });
}

function toggleCenterSampling(enabled) {
  if (enabled && measuring) resetMeasure();
  centerSampling = enabled;
  save('center-sampling',enabled);
  document.body.classList.toggle('center-sampling',enabled);
  el('sample-center').setAttribute('aria-pressed',String(enabled));
  el('sample-center').title = enabled ? 'Hide center sampling' : 'Show center sampling';
  for (const slot of ['a','b']) {
    el('center-sample-' + slot).hidden = !enabled || !paneFor(slot);
    el('center-value-' + slot).textContent = '—';
    const pane = paneFor(slot);
    if (pane) emptyReading(pane);
  }
  if (enabled) scheduleCenterSample();
  else if (sampleRAF !== null) { cancelAnimationFrame(sampleRAF); sampleRAF = null; }
}
el('sample-center').onclick = () => toggleCenterSampling(!centerSampling);

function switchMode(mode) {
  hazards?.close();
  const wasModel=modelMode;
  modelMode=mode==='models'||mode==='soundings'; obsMode=mode==='obs'; radarMode=mode==='radar'; soundingMode=mode==='soundings';
  for(const key of ['radar','models','obs','soundings']) {
    const nav=el('nav-'+key); if(key===mode)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');
  }
  document.body.classList.toggle('model-mode',modelMode);
  document.body.classList.toggle('obs-mode',obsMode);
  document.body.classList.toggle('radar-mode',radarMode);
  el('radar-live').hidden=!radarMode;
  if(radarMode) refreshMosaic(a);
  document.body.classList.toggle('sounding-mode',soundingMode);
  el('sample-center').disabled=!modelMode||soundingMode;
  if((!modelMode||soundingMode)&&centerSampling)toggleCenterSampling(false);
  el('model-settings').open=false; el('display-tools').open=false;
  el('model-opacity-control').hidden=!modelMode;
  el('sounding-panel').hidden=!soundingMode;
  save('mode',mode);
  resetMeasure(); removePin('a');
  if(modelMode){if(!wasModel){clearPane(a);void models.open();}}
  else {models.close();updateSplit(false);clearPane(a);}
  observations?.setStandalone(obsMode);
  soundings?.setActive(obsMode,soundingMode);
  if (soundingMarker) soundingMarker.getElement().style.display = (modelMode || soundingMode) ? '' : 'none';
  if(soundingMode){const target=soundingMarker?.getLngLat().toArray()||a.map.getCenter().toArray();soundings.selectTarget(target);placeSoundingMarker(target);}
  scheduleCenterSample();
}
for(const mode of ['radar','models','obs','soundings'])el('nav-'+mode).onclick=()=>{if(el('nav-'+mode).getAttribute('aria-current')!=='page')switchMode(mode);};
observations=createObservations({panes:()=>[a,b].filter(Boolean),read,save});
soundings=createSoundings({panes:()=>[a,b].filter(Boolean),read,save,mapContext:()=>models.frameContext(),workspaceSelection:(target,slot)=>models.soundingSelection(slot,target)});
el('model-refresh-compact').onclick=()=>el('model-refresh').click();
el('forecast-soundings').onclick=()=>switchMode('soundings');
el('sounding-done').onclick=()=>switchMode('models');
hazards=createHazards({panes:()=>[a,b].filter(Boolean),read,save});
setupCredentials();
el('nav-more').onclick = () => {
  const settings = el('model-settings'), tools = el('display-tools');
  const open = modelMode ? !(settings.open || tools.open) : !tools.open;
  if (modelMode) settings.open = open;
  tools.open = open;
  el('nav-more').setAttribute('aria-expanded', String(open));
  if (open) tools.scrollIntoView({block:'nearest'});
};
for (const id of ['model-settings','display-tools']) el(id).addEventListener('toggle', () => {
  el('nav-more').setAttribute('aria-expanded', String(el('display-tools').open || modelMode && el('model-settings').open));
});
{ const savedMarker = read('sounding-marker', null); if (Array.isArray(savedMarker)) placeSoundingMarker(savedMarker); }
el('radar-refresh').onclick=()=>refreshMosaic(a);
// Keep the live mosaic and comparison radar fresh without touching model timing.
setInterval(()=>{if(document.hidden)return;if(radarMode)refreshMosaic(a);if(b&&modelMode&&el('compare').value==='radar')refreshMosaic(b);},120000);
const savedMode=read('mode','models');
switchMode(['radar','models','obs','soundings'].includes(savedMode)?savedMode:'models');
if(read('gps-enabled',false))toggleGPS(true);
if(modelMode&&read('center-sampling',false))toggleCenterSampling(true);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(error => console.warn('WxVector offline shell:', error));
}

