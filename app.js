import 'maplibre-gl/dist/maplibre-gl.css';
import { Marker } from 'maplibre-gl';
import './style.css';
import { fetchStations, listVolumes, SOURCE_MAX_AGE } from './radar/source.js';
import { RadarWorker } from './radar/worker-client.js';
import { PRODUCTS, decodeGate, stormRelative, radarLegend } from './radar/products.js';
import { destination, findGate, inverse } from './radar/geometry.js';
import { loopFrames, chooseCut } from './radar/timeline.js';
import { makePane, displayPane, setStations, setMeasurement, setLocation, setTheme, readView, syncMaps, refreshMosaic, displayModel, setModelAppearance } from './radar/maps.js';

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

function status(message, state = '') {
  el('status').textContent = message;
  el('status').dataset.state = state;
}

const numberPref = (key, values, fallback) => values.includes(read(key)) ? read(key) : fallback;
const radarProduct = (key, fallback) => Object.hasOwn(PRODUCTS, read(key)) ? read(key) : fallback;
let theme = read('theme') === 'light' ? 'light' : 'dark';
let opacity = Math.min(100, Math.max(0, Number(read('opacity', 75)) || 0)) / 100;
let modelOpacity = Math.min(100,Math.max(0,Number(read('model-opacity',95)) || 0))/100;
let stations = [];
let modelMode = false, obsMode = false;
let observations, soundings, hazards;
let lastRadarSite = read('site', '');
const savedFavorites = read('favorites', []);
const favorites = new Set(Array.isArray(savedFavorites) ? savedFavorites : []);
let site = null;
let worker;
let listRequest;
let siteGeneration = 0;
let renderGeneration = 0;
let volumeInfo = null;
let lastDisplayedFrame = null;
let failedFrame = null;
let allFrames = [];
let frames = [];
let current = null;
let live = true;
let playing = false;
let playTimer;
let refreshFailure = '';
let measuring = false;
let points = [];
let unbindMaps;
const cache = new Map();
const metadata = new Map();
const inFlight = new Map();
let cacheBytes = 0;
const choices = {
  a: { product: radarProduct('product-a', 'REF'), preferred: read('tilt-a') },
  b: { product: radarProduct('product-b', 'VEL'), preferred: read('tilt-b') },
};

let suppressClickUntil = 0;
const handlers = {
  site: id => chooseSite(stations.find(item => item.id === id)),
  showStations: () => !modelMode && !obsMode,
  observation: (pane,point) => !centerSampling && (soundings?.click(pane,point)||observations?.click(pane,point)||hazards?.click(pane,point)),
  click: (pane, target) => { if (Date.now() < suppressClickUntil) return; mapClick(pane, target); },
  isMeasuring: () => measuring,
  error: event => {
    if (!modelMode && !site && event.sourceId === 'mosaic') status('IEM mosaic tiles unavailable · retrying on refresh', 'error');
    if (modelMode && event.sourceId === 'model-tiles') {
      el('forecast-status').dataset.state = 'error';
      el('forecast-status').textContent = 'One or more IEM forecast tiles failed to load';
    }
    if (event.error?.message === 'Map graphics context lost') status(event.error.message, 'error');
    console.warn('WxVector map:', event.error?.message || event);
  },
};

const a = makePane('map', theme, { center: read('center', [-90.1, 30.3]), zoom: read('zoom', 7) }, handlers);
a.slot = 'a';
setModelAppearance(a,{opacity:modelOpacity});
let b;
let gpsWatch = null, gpsGeneration = 0, gpsPosition = null;
let centerSampling = false, sampleRAF = null;
displayPane(a, { sweep: null, opacity, mosaic: true });
bindCenterSampler(a);
bindPin(a);
a.map.on('moveend', () => {
  const { center, zoom } = readView(a.map);
  save('center', center);
  save('zoom', zoom);
});
a.map.on('sourcedata', event => {
  if (!modelMode && !site && event.sourceId === 'mosaic' && event.isSourceLoaded && el('status').dataset.state !== 'error') {
    // IEM does not publish a composite time for these tiles; report when the
    // tiles were actually loaded instead of implying a scan time.
    status('IEM latest mosaic · tiles loaded ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' · composite time not provided by IEM');
  }
});

function updateRadarLegend() {
  const box = el('radar-legend');
  if (modelMode || obsMode || !site) { box.hidden = true; box.replaceChildren(); return; }
  const rows = [a, b].filter(Boolean).map(pane => {
    const spec = radarLegend(pane.product || choices[pane.slot].product);
    const row = document.createElement('div'); row.className = 'rl-row';
    const label = document.createElement('div'); label.className = 'rl-label';
    label.textContent = (b ? pane.slot.toUpperCase() + ' · ' : '') + spec.label + ' (' + spec.unit + ')';
    const bar = document.createElement('div'); bar.className = 'rl-bar'; bar.style.background = spec.gradient;
    const ticks = document.createElement('div'); ticks.className = 'rl-ticks';
    ticks.replaceChildren(...spec.ticks.map(value => { const s = document.createElement('span'); s.textContent = value; return s; }));
    row.append(label, bar, ticks);
    return row;
  });
  box.replaceChildren(...rows);
  box.hidden = false;
}

el('opacity').value = Math.round(opacity * 100);
el('model-opacity').value = Math.round(modelOpacity * 100);
el('model-opacity').oninput = event => {
  modelOpacity=Number(event.target.value)/100;
  save('model-opacity',modelOpacity*100);
  for(const pane of [a,b].filter(Boolean)) setModelAppearance(pane,{opacity:modelOpacity});
};
el('duration').value = numberPref('duration', [15, 30, 45], 30);
el('speed').value = numberPref('speed', [300, 600, 1200], 600);
const savedMotion = read('motion', {});
el('motion-direction').value = savedMotion?.direction ?? '';
el('motion-speed').value = savedMotion?.knots ?? '';

for (const slot of ['a', 'b']) {
  const select = el(`product-${slot}`);
  select.replaceChildren(...Object.entries(PRODUCTS).map(([key, product]) => new Option(
    key === 'SRM' ? 'SRM · derived' : `${key} · ${product.name}`, key)));
  select.value = choices[slot].product;
  select.onchange = () => {
    choices[slot] = { product: select.value, preferred: null };
    save(`product-${slot}`, select.value);
    save(`tilt-${slot}`, null);
    if (select.value === 'SRM') el('motion').closest('details').open = true;
    void renderFrame(current);
    updateMotion();
  };
  el(`tilt-${slot}`).onchange = event => {
    const cut = volumeInfo?.cuts.find(item => item.index === Number(event.target.value));
    if (!cut) return;
    choices[slot].preferred = { index: cut.index, angle: cut.angle };
    save(`tilt-${slot}`, choices[slot].preferred);
    void renderFrame(current);
  };
}

function updateMotion() {
  el('motion').hidden = !site || !(choices.a.product === 'SRM' || b && choices.b.product === 'SRM');
}

function motionValue() {
  const direction = el('motion-direction').valueAsNumber;
  const knots = el('motion-speed').valueAsNumber;
  if (!(direction >= 0 && direction < 360 && knots >= 0 && knots <= 200)) return null;
  return { direction, knots, speed: knots * 0.514444 };
}

function showReading(pane, message) {
  const output = el(`reading-${pane.slot}`);
  output.textContent = message;
  output.hidden = false;
}

function clock(time) {
  return new Date(time).toISOString().slice(11, 19) + 'Z';
}

function syncFrameControls() {
  const index = Math.max(0, frames.findIndex(frame => frame.key === current?.key));
  Object.assign(el('frame'), { max: Math.max(0, frames.length - 1), value: index, disabled: frames.length < 2 });
  el('frame').setAttribute('aria-valuetext', current ? clock(current.time) : '');
  el('back').disabled = index === 0;
  el('forward').disabled = index >= frames.length - 1;
  el('play').disabled = frames.length < 2;
  el('latest').disabled = !frames.length;
}

function clearPane(pane) {
  displayPane(pane, { sweep: null, opacity, mosaic: !obsMode && !modelMode && !site || modelMode && pane.slot === 'b' && el('compare').value === 'radar' });
  if (!measuring) emptyReading(pane);
  scheduleCenterSample();
}

function cacheSweep(key, result) {
  const bytes = result.values.byteLength + result.pixels.byteLength + result.vertices.byteLength;
  cache.set(key, { result, bytes });
  cacheBytes += bytes;
  while (cache.size > 8 || cacheBytes > 40 * 1024 * 1024 && cache.size > 1) {
    const oldest = cache.keys().next().value;
    cacheBytes -= cache.get(oldest).bytes;
    cache.delete(oldest);
  }
}

function requestSweep(frame, product, index, motion) {
  const key = [frame.key, product, index, motion?.direction, motion?.speed].join('|');
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return Promise.resolve(cached.result);
  }
  if (inFlight.has(key)) return inFlight.get(key);
  const activeWorker = worker;
  const job = activeWorker.ask({ action: 'sweep', key: frame.key, station: site.id, product, index, motion })
    .then(result => {
      if (worker === activeWorker) cacheSweep(key, result);
      return result;
    }).finally(() => {
      if (inFlight.get(key) === job) inFlight.delete(key);
    });
  inFlight.set(key, job);
  return job;
}

function tiltOptions(pane, cuts, selected) {
  const product = choices[pane.slot].product;
  const available = cuts.filter(cut => cut.products[product]);
  const list = el(`tilt-${pane.slot}`);
  const options = available.map(cut => new Option(`${cut.angle.toFixed(2)}° · #${cut.index}`, cut.index));
  if (!selected) options.unshift(new Option(available.length ? 'Requested sweep unavailable' : 'No sweeps', ''));
  list.replaceChildren(...options);
  list.value = selected?.index ?? '';
  list.disabled = !available.length;
  list.title = 'Measured median elevation and cut number. Repeated low-level cuts are listed separately.';
}

function scanStatus(frame, loaded) {
  const now = Date.now();
  const latest = allFrames.at(-1);
  const stale = !latest || now - latest.time > SOURCE_MAX_AGE;
  const volumeAge = Math.max(0, Math.floor((now - frame.time) / 60_000));
  const first = loaded[0];
  const second = loaded[1];
  const scan = item => item?.when ? `${item.product} ${clock(item.when.time)}` : '';
  const clocks = second ? ['A ' + scan(first), 'B ' + scan(second)].filter(text => text.trim().length > 2).join(' / ')
    : scan(first);
  const parts = [clocks || `Volume ${clock(frame.time)}`, `${volumeAge} min old`];
  if (stale) parts.push('Stale source');
  if (volumeInfo.truncated) parts.push('Partial volume');
  if (refreshFailure) parts.push(refreshFailure);
  status(parts.join(' · '), stale || refreshFailure ? 'stale' : '');
}

async function renderFrame(frame) {
  if (!frame || !site || !worker) return;
  const revision = ++renderGeneration;
  const activeWorker = worker;
  const started = performance.now();
  current = frame;
  syncFrameControls();
  status(`Loading ${site.id} · ${clock(frame.time)} volume`);
  const panes = [a, b].filter(Boolean);
  try {
    let meta = metadata.get(frame.key);
    if (!meta) {
      const onProgress = update => {
        if (revision !== renderGeneration) return;
        if (update.phase === 'decode') status(`Loading ${site.id} · ${clock(frame.time)} volume · decoding…`);
        else if (update.total) status(`Loading ${site.id} · ${clock(frame.time)} volume · ${Math.min(100, Math.round(100 * update.received / update.total))}% · ${(update.received / 1048576).toFixed(1)} MiB`);
        else status(`Loading ${site.id} · ${clock(frame.time)} volume · ${(update.received / 1048576).toFixed(1)} MiB downloaded`);
      };
      meta = await activeWorker.ask({ action: 'open', key: frame.key, station: site.id }, onProgress);
      if (activeWorker === worker) {
        metadata.set(frame.key, meta);
        if (metadata.size > 24) metadata.delete(metadata.keys().next().value);
      }
    }
    if (revision !== renderGeneration) return;
    volumeInfo = meta;
    const loaded = await Promise.all(panes.map(async pane => {
      const { product, preferred } = choices[pane.slot];
      const cut = chooseCut(meta.cuts, product, preferred);
      tiltOptions(pane, meta.cuts, cut);
      const motion = product === 'SRM' ? motionValue() : null;
      let message = '';
      let sweep = null;
      if (!cut) message = `${product} · ${preferred ? 'requested elevation unavailable' : 'unavailable'} in this volume`;
      else if (product === 'SRM' && !motion) message = 'Enter storm motion direction and speed in Display & tools.';
      else {
        try { sweep = await requestSweep(frame, product, cut.index, motion); }
        catch (error) { message = error.message; }
      }
      return { pane, product, cut, when: cut?.products[product], motion, sweep, message };
    }));
    if (revision !== renderGeneration) return;
    for (const item of loaded) {
      const { pane, product, cut, motion, sweep, message, when } = item;
      if (sweep) {
        displayPane(pane, { sweep, opacity, mosaic: false });
        Object.assign(pane, { product, cut, motion, when });
        pane.frameKey = frame.key;
      } else if (pane.frameKey !== frame.key) {
        displayPane(pane, { sweep: null, opacity, mosaic: false });
        Object.assign(pane, { product, cut, motion, when });
        pane.frameKey = null;
      }
      // No new sweep for the frame already on screen: keep the displayed
      // sweep and its product/elevation/interrogation state untouched.
      if (!measuring) {
        emptyReading(pane);
        if (message) showReading(pane, message);
      }
      if (sweep) console.debug('WxVector radar frame', {
        station: site.id, key: frame.key, product, cut: cut.index, bytes: meta.bytes,
        downloadMs: meta.downloadMs, decodeMs: meta.decodeMs, meshMs: sweep.buildMs,
        readyMs: performance.now() - started, vcp: meta.vcp,
      });
    }
    scanStatus(frame, loaded);
    updateRadarLegend();
    updatePinSamples();
    lastDisplayedFrame = frame;
    failedFrame = null;
    el('refresh').textContent = 'Refresh';
    scheduleCenterSample();
  } catch (error) {
    if (revision !== renderGeneration || activeWorker !== worker) return;
    if (worker.closed) {
      worker = new RadarWorker();
      cache.clear();
      cacheBytes = 0;
    }
    failedFrame = frame;
    el('refresh').textContent = 'Retry';
    if (lastDisplayedFrame) {
      // Transient failure: keep the last successful frame on screen with its
      // own timestamp, product, elevation and interrogation values intact,
      // and label it stale. Refresh (now Retry) re-attempts the failed frame.
      current = lastDisplayedFrame;
      syncFrameControls();
      const age = Math.max(0, Math.floor((Date.now() - lastDisplayedFrame.time) / 60_000));
      status(`${site.id} · ${error.message} · showing last good ${clock(lastDisplayedFrame.time)} volume · ${age} min old · stale — tap Retry`, 'stale');
      scheduleCenterSample();
    } else {
      for (const pane of panes) clearPane(pane);
      status(`${site.id} · ${error.message} — tap Retry`, 'error');
    }
  }
}

async function refreshRadar() {
  if (obsMode) return;
  if (modelMode) {
    if (b && el('compare').value === 'radar') refreshMosaic(b);
    return;
  }
  if (!site) {
    status('Requesting IEM mosaic tiles');
    refreshMosaic(a);
    return;
  }
  if (listRequest) return;
  const generation = siteGeneration;
  const request = new AbortController();
  listRequest = request;
  const timeout = setTimeout(() => request.abort(), 15_000);
  try {
    allFrames = await (async () => {
      const available = await listVolumes(site.id, request.signal);
      if (siteGeneration !== generation) return allFrames;
      return available;
    })();
    if (siteGeneration !== generation) return;
    refreshFailure = '';
    frames = loopFrames(allFrames, Number(el('duration').value));
    syncFrameControls();
    if (!frames.length) {
      ++renderGeneration;
      current = null;
      lastDisplayedFrame = null;
      failedFrame = null;
      stopPlay();
      [a, b].filter(Boolean).forEach(clearPane);
      status(`${site.id} · No Level II volumes listed in the past 90 minutes`, 'stale');
      return;
    }
    const latest = frames.at(-1);
    if (!current || live && latest.key !== current.key || !frames.some(frame => frame.key === current.key)) {
      if (!current || live) await renderFrame(latest);
      else if (!playing) await renderFrame(frames[0]);
    } else if (volumeInfo && el('status').dataset.state !== 'error' && !playing) {
      scanStatus(current, [a, b].filter(Boolean));
    }
  } catch (error) {
    if (siteGeneration !== generation) return;
    refreshFailure = 'Index refresh failed';
    status(current ? `${site.id} · ${clock(current.time)} volume · ${refreshFailure}` :
      `${site.id} · ${error.name === 'AbortError' ? 'Index request timed out' : error.message}`, 'error');
  } finally {
    clearTimeout(timeout);
    if (listRequest === request) listRequest = null;
  }
}

function stopPlay() {
  playing = false;
  clearTimeout(playTimer);
  el('play').textContent = '▶';
  el('play').setAttribute('aria-label', 'Play loop');
}

async function playbackTick() {
  if (!playing || frames.length < 2) return stopPlay();
  const next = (frames.findIndex(frame => frame.key === current?.key) + 1) % frames.length;
  const start = performance.now();
  await renderFrame(frames[next]);
  if (playing) playTimer = setTimeout(playbackTick, Math.max(0, Number(el('speed').value) - (performance.now() - start)));
}

function step(offset) {
  stopPlay();
  live = false;
  const next = (frames.findIndex(frame => frame.key === current?.key) + offset);
  if (frames[next]) void renderFrame(frames[next]);
}

function updateSplit(enabled) {
  if (enabled === Boolean(b)) return;
  el('pane-b').hidden = !enabled;
  el('maps').classList.toggle('is-split', enabled);
  el('dual').setAttribute('aria-pressed', String(enabled));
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
  updateMotion();
  scheduleCenterSample();
}

function chooseSite(selected) {
  if (selected?.id === site?.id) {
    if (el('sites').open) el('sites').close();
    return;
  }
  if (el('sites').open) el('sites').close();
  ++siteGeneration;
  ++renderGeneration;
  stopPlay();
  listRequest?.abort();
  listRequest = null;
  worker?.close();
  cache.clear();
  cacheBytes = 0;
  inFlight.clear();
  metadata.clear();
  site = selected || null;
  current = null;
  lastDisplayedFrame = null;
  failedFrame = null;
  el('refresh').textContent = 'Refresh';
  volumeInfo = null;
  refreshFailure = '';
  frames = [];
  allFrames = [];
  live = true;
  worker = site ? new RadarWorker() : null;
  if (!modelMode && !obsMode) {
    lastRadarSite = site?.id || '';
    save('site', lastRadarSite);
  }
  el('open-sites').textContent = site?.id || 'U.S. mosaic';
  el('mode-title').textContent = site ? `${site.id} · ${site.name}` : 'National reflectivity mosaic';
  for (const id of ['controls-a', 'native-options', 'timeline', 'dual']) el(id).hidden = !site;
  for (const pane of [a, b].filter(Boolean)) clearPane(pane);
  setStations(a, modelMode || obsMode ? [] : stations, site?.id);
  if (!site) {
    updateSplit(false);
    resetMeasure();
    status('IEM latest mosaic · composite time unavailable');
  } else {
    tiltOptions(a, [], null);
    updateSplit(read('split', false));
    if (b) tiltOptions(b, [], null);
    status(`Checking ${site.id} Level II archive…`);
    void refreshRadar();
  }
  syncFrameControls();
  updateMotion();
  updateRadarLegend();
}

function siteResults() {
  const term = el('site-search').value.trim().toLowerCase();
  const sorted = stations.filter(item => `${item.id} ${item.name}`.toLowerCase().includes(term));
  sorted.sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || a.id.localeCompare(b.id));
  const rows = sorted.map(station => {
    const row = document.createElement('div');
    row.className = 'site-row';
    const select = document.createElement('button');
    select.textContent = `${station.id} · ${station.name}`;
    select.onclick = () => chooseSite(station);
    const favorite = document.createElement('button');
    favorite.textContent = favorites.has(station.id) ? '★' : '☆';
    favorite.setAttribute('aria-label', `Favorite ${station.id}`);
    favorite.setAttribute('aria-pressed', String(favorites.has(station.id)));
    favorite.onclick = () => {
      if (favorites.has(station.id)) favorites.delete(station.id);
      else favorites.add(station.id);
      save('favorites', [...favorites]);
      siteResults();
    };
    row.append(select, favorite);
    return row;
  });
  el('site-results').replaceChildren(...(rows.length ? rows : [stations.length ? 'No matching WSR-88D sites.' : 'Radar site catalog unavailable.']));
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
  if (centerSampling || obsMode) return;
  if (modelMode) {
    models.tap(pane.slot,target);
    const action=el('point-sounding-'+pane.slot),selection=models.soundingSelection(pane.slot,target);
    action.hidden=!selection;
    action.onclick=()=>{if(selection){placeSoundingMarker(target);soundings.openModel(selection);}};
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
  if (!pane.sweep) return;
  showReading(pane, radarSampleText(pane, target));
}

function radarSampleText(pane, target, compact = false) {
  if (!pane.sweep) return pane.mosaic ? 'Mosaic · values unavailable' : 'No displayed radar sweep';
  const hit = findGate(pane.sweep, target);
  if (!hit) return 'Outside sampled gate coverage';
  const { ray, range, height, raw } = hit;
  const result = decodeGate(raw, ray.scale, ray.offset);
  const { product, motion } = pane;
  const spec = PRODUCTS[product];
  const value = product === 'SRM' && !result.status ? stormRelative(result.value, ray.azimuth, ray.elevation, motion) : result.value;
  const reading = result.status || `${value.toFixed(spec.digits)} ${spec.unit}`;
  if (compact) return reading;
  const feet = Math.round((height * 1000 + pane.sweep.altitude) * 3.28084);
  const motionLabel = product === 'SRM' ? ` · toward ${motion.direction}°/${motion.knots} kt` : '';
  const nyquist = (product === 'VEL' || product === 'SRM') && ray.nyquist !== null ? ` · Nyquist ±${ray.nyquist.toFixed(1)} m/s` : '';
  return `${product} ${reading}${motionLabel}\n${range.toFixed(2)} km slant · ${ray.azimuth.toFixed(2)}° az · ${ray.elevation.toFixed(2)}° el\n${feet.toLocaleString()} ft MSL beam center · 4/3 Earth${nyquist}`;
}

el('open-sites').onclick = () => { el('site-search').value = ''; siteResults(); el('sites').showModal(); };
el('site-search').oninput = siteResults;
el('site-search').onkeydown = event => {
  if (event.key === 'Enter') el('site-results').querySelector('button')?.click();
};
el('mosaic').onclick = () => chooseSite(null);
el('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  save('theme', theme);
  [a, b].filter(Boolean).forEach(pane => setTheme(pane, theme));
};
function gpsMessage(message) {
  if (!modelMode) status(message, 'error');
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
  for (const pane of [a, b].filter(Boolean)) displayPane(pane, { opacity, sweep: pane.sweep, mosaic: !obsMode && !modelMode && !site || modelMode && pane.slot === 'b' && el('compare').value === 'radar' });
};
el('dual').onclick = () => {
  updateSplit(!b);
  save('split', Boolean(b));
  void renderFrame(current);
};
el('refresh').onclick = () => {
  if (site && failedFrame) { const target = failedFrame; failedFrame = null; void renderFrame(target); }
  else if (site && current && el('status').dataset.state === 'error' && !refreshFailure) void renderFrame(current);
  else void refreshRadar();
};
el('latest').onclick = () => { stopPlay(); live = true; void renderFrame(frames.at(-1)); };
el('play').onclick = () => {
  if (playing) return stopPlay();
  live = false;
  playing = true;
  el('play').textContent = 'Ⅱ';
  el('play').setAttribute('aria-label', 'Pause loop');
  void playbackTick();
};
el('back').onclick = () => step(-1);
el('forward').onclick = () => step(1);
el('frame').oninput = event => { stopPlay(); live = false; void renderFrame(frames[Number(event.target.value)]); };
el('duration').onchange = event => {
  save('duration', Number(event.target.value));
  frames = loopFrames(allFrames, Number(event.target.value));
  if (!frames.some(item => item.key === current?.key)) void renderFrame(frames.at(-1));
  syncFrameControls();
};
el('speed').onchange = event => save('speed', Number(event.target.value));
el('measure').onclick = () => {
  if (measuring) return resetMeasure();
  if (centerSampling) toggleCenterSampling(false);
  measuring = true;
  el('measure').setAttribute('aria-pressed', 'true');
  showReading(a, 'Tap a start point.');
};
for (const id of ['motion-direction', 'motion-speed']) el(id).onchange = () => {
  const motion = motionValue();
  if (motion) save('motion', motion);
  void renderFrame(current);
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
    updatePinSamples();
  },
  compare: mode => {
    updateSplit(Boolean(mode));
    el('controls-b').hidden = modelMode;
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
// model sounding is opened, restored across sessions, draggable to a new
// location (reopens the sounding there in Models mode), tap to reopen.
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
      if (modelMode) { const selection = models.soundingSelection('a', coords); if (selection) soundings.openModel(selection); }
    });
    element.addEventListener('click', event => {
      event.stopPropagation(); suppressClickUntil = Date.now() + 500;
      if (modelMode) { const selection = models.soundingSelection('a', soundingMarker.getLngLat().toArray()); if (selection) soundings.openModel(selection); }
    });
  } else soundingMarker.setLngLat(target);
  soundingMarker.getElement().style.display = modelMode ? '' : 'none';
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
  pin.label.textContent = obsMode ? 'Obs · no values' :
    modelMode ? models.sample(slot, pin.coord, true) : radarSampleText(pane, pin.coord, true);
}
function updatePinSamples() { updatePinSample('a'); updatePinSample('b'); }
function bindPin(pane) {
  const canvas = pane.map.getCanvas();
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  let press = null;
  canvas.addEventListener('pointerdown', event => {
    const start = { x: event.clientX, y: event.clientY };
    const timer = setTimeout(() => {
      if (!press) return;
      press = null;
      const rect = canvas.getBoundingClientRect();
      placePin(pane, pane.map.unproject([start.x - rect.left, start.y - rect.top]).toArray());
      suppressClickUntil = Date.now() + 1000;
    }, 550);
    press = { ...start, timer };
  });
  canvas.addEventListener('pointermove', event => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) { clearTimeout(press.timer); press = null; }
  });
  for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, () => {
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
      const message = modelMode ? models.sample(slot,target,true) : radarSampleText(pane,target,true);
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

function switchMode(useModels, useObs=false) {
  hazards?.close();
  obsMode=useObs;
  modelMode = useModels;
  document.body.classList.toggle('obs-mode',obsMode);
  el('nav-obs').toggleAttribute('aria-current',obsMode);
  if(obsMode)el('nav-obs').setAttribute('aria-current','page');
  el('sample-center').disabled=obsMode;
  if(obsMode&&centerSampling)toggleCenterSampling(false);
  document.body.classList.toggle('model-mode', useModels);
  el('nav-models').toggleAttribute('aria-current', useModels);
  if (useModels) el('nav-models').setAttribute('aria-current', 'page');
  el('nav-radar').toggleAttribute('aria-current', !useModels&&!obsMode);
  if (!useModels&&!obsMode) el('nav-radar').setAttribute('aria-current', 'page');
  el('model-settings').open = false;
  el('display-tools').open = false;
  save('mode', obsMode?'obs':useModels ? 'models' : 'radar');
  el('mode').textContent = useModels ? 'Radar' : 'Models';
  el('open-sites').hidden = useModels||obsMode;
  el('radar-status').hidden = useModels||obsMode;
  el('model-opacity-control').hidden = !useModels;
  if(obsMode){
    models.close();chooseSite(null);updateSplit(false);clearPane(a);setStations(a,[],null);
    for(const id of ['controls-a','timeline','native-options','dual'])el(id).hidden=true;
    resetMeasure();
  } else if (useModels) {
    chooseSite(null);
    clearPane(a);
    setStations(a, [], null);
    void models.open();
  } else {
    models.close();
    el('controls-b').hidden = false;
    clearPane(a);
    const selected = stations.find(item => item.id === lastRadarSite);
    setStations(a, stations, selected?.id);
    if (selected) chooseSite(selected);
    else void refreshRadar();
  }
  observations?.setStandalone(obsMode);soundings?.setActive(obsMode);
  updateRadarLegend();
  if (soundingMarker) soundingMarker.getElement().style.display = modelMode ? '' : 'none';
  scheduleCenterSample();
}

el('mode').onclick = () => switchMode(!modelMode);
el('nav-models').onclick = () => { if (!modelMode) switchMode(true); };
el('nav-radar').onclick = () => { if (modelMode||obsMode) switchMode(false); };
el('nav-obs').onclick = () => {if(!obsMode)switchMode(false,true);};
observations=createObservations({panes:()=>[a,b].filter(Boolean),read,save});
soundings=createSoundings({panes:()=>[a,b].filter(Boolean),read,save});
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
// Deliberate default (owner decision 2026-11-29): a first run opens on Models, not Radar.
{ const savedMarker = read('sounding-marker', null); if (Array.isArray(savedMarker)) placeSoundingMarker(savedMarker); }
if (read('mode', 'models') === 'models') switchMode(true);
else if(read('mode')==='obs')switchMode(false,true);
else {el('nav-radar').setAttribute('aria-current','page');observations.setStandalone(false);}
if (read('gps-enabled', false)) toggleGPS(true);
if (!obsMode&&read('center-sampling', false)) toggleCenterSampling(true);

const catalog = fetchStations().then(items => {
  stations = items;
  setStations(a, modelMode || obsMode ? [] : items, site?.id);
  const initial = stations.find(item => item.id === lastRadarSite);
  if (!modelMode && !obsMode && initial) chooseSite(initial);
  if (el('sites').open) siteResults();
}).catch(error => console.warn('WxVector catalog:', error.message));

setInterval(() => { if (!document.hidden) void refreshRadar(); }, 90_000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPlay();
  else void refreshRadar();
});
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(error => console.warn('WxVector offline shell:', error));
}
void catalog;
