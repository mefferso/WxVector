import { FIELDS, MODEL_PRODUCTS } from './products.js';
import { MODELS, discoverRuns, iemRun, listForecast } from './source.js';
import { ForecastCache, forecastKey } from './cache.js';
import { sampleGrid } from './grid.js';

const $ = id => document.getElementById(id);
const utc = time => new Date(time).toISOString().slice(5, 16).replace('T', ' ') + 'Z';
const lead = hours => hours % 1 === 0 ? `F${String(hours).padStart(2, '0')}` :
  `+${Math.floor(hours)}h${String(Math.round((hours % 1) * 60)).padStart(2, '0')}`;
import { forecastTimeLines } from './time-label.js';
const nearest = (items, time, getter = value => value) => items.reduce((best, item) =>
  best == null || Math.abs(getter(item) - time) < Math.abs(getter(best) - time) ? item : best, null);

export function createModelViewer(hooks) {
  let cache;
  let enabled = false;
  let compare = hooks.read('model-compare', '');
  if (!['model', 'radar'].includes(compare)) compare = '';
  let playing = false;
  let timer;
  let sliderIndex = 0;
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
    select.replaceChildren(...FIELDS[state.model].map(key => new Option(MODEL_PRODUCTS[key].label, key)));
    select.value = state.product;
  }

  function refreshRunOptions(state) {
    const select = $(`run-${state.slot}`);
    select.replaceChildren(new Option('Latest run', 'latest'), ...state.runs.map(run => new Option(utc(run), run)));
    select.value = state.automatic ? 'latest' : state.run;
    if (select.selectedIndex < 0) select.value = 'latest';
    select.disabled = !state.runs.length;
  }

  function applyProductFrames(state, valid) {
    const product = MODEL_PRODUCTS[state.product];
    state.frames = product.accumulation || product.interval ? state.rawFrames.filter(frame => frame.hour > 0) : state.rawFrames;
    if (state.slot === 'a' && valid != null) sliderIndex = Math.max(0, state.frames.indexOf(nearest(state.frames, valid, frame => frame.valid)));
  }

  function controls() {
    const { frames } = panes.a;
    const slider = $('model-frame');
    slider.value = sliderIndex;
    slider.max = Math.max(0, frames.length - 1);
    slider.value = sliderIndex;
    slider.disabled = frames.length < 2;
    const frame = frames[sliderIndex];
    const text = frame ? lead(frame.hour) : '—';
    $('model-lead').textContent = text;
    slider.setAttribute('aria-valuetext', frame ? `${text} valid ${utc(frame.valid)}` : 'No forecasts available');
    $('model-play').disabled = frames.length < 2;
    $('model-back').disabled = sliderIndex <= 0 || !frames.length;
    $('model-forward').disabled = sliderIndex >= frames.length - 1;
  }

  function legend() {
    const body = $('model-legend-body');
    body.replaceChildren();
    for (const state of compare === 'model' ? [panes.a, panes.b] : [panes.a]) {
      const product = MODEL_PRODUCTS[state.product];
      const item = document.createElement('div');
      item.className = 'legend-item';
      const title = document.createElement('div');
      title.textContent = `${state.model} · ${product.label}${product.unit ? ' (' + product.unit + ')' : ''}`;
      item.append(title);
      if (product.stops) {
        const low = product.stops[0][0];
        const high = product.stops.at(-1)[0];
        const bar = document.createElement('div');
        bar.className = 'legend-bar';
        const stops = product.stops.map(([value, color]) => `${color} ${100 * (value - low) / (high - low)}%`);
        bar.style.background = `linear-gradient(90deg,${stops.join(',')})`;
        const ticks = document.createElement('div');
        ticks.className = 'legend-values';
        for (const [value] of [product.stops[0], product.stops[Math.floor(product.stops.length / 2)], product.stops.at(-1)]) {
          const tick = document.createElement('span');
          tick.textContent = value;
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
    if (!state.displayed) label(state.slot, `${state.model} – ${MODEL_PRODUCTS[state.product].label}\nLoading ${lead(frame.hour)}…`);
    if (state.slot === 'a') summary(`Loading ${lead(frame.hour)} · valid ${utc(frame.valid)}…`);
  }

  async function show(state, frame) {
    if (!frame) return;
    const revision = ++state.render;
    const productKey = state.product;
    const product = MODEL_PRODUCTS[productKey];
    const init = state.run;
    state.current = null;
    hooks.clearReading(state.slot);
    showLoading(state, frame);
    try {
      const result = product.iem ? null : await cache.load(frame, productKey, init);
      if (!enabled || revision !== state.render) return;
      hooks.paint(state.slot, result, product.iem ? frame.url : null);
      state.current = { result, productKey, frame };
      const interval = result?.interval?.replace(/ fcst$/, '');
      state.displayed = true;
      label(state.slot, forecastTimeLines(state.model, product.label, init, frame.valid).join('\n'));
      if (interval) $(`model-label-${state.slot}`).title = interval;
      else $(`model-label-${state.slot}`).removeAttribute('title');
      if (state.slot === 'a') summary((product.iem ? 'IEM imagery · native grid values unavailable' : 'Tap the map to sample the native grid') + (interval ? ' · ' + interval : ''));
      if (result) console.debug('WxVector model frame', { model: state.model, product: productKey, hour: frame.hour,
        bytes: result.bytes, networkMs: result.networkMs, decodeMs: result.decodeMs, shape: [result.width, result.height] });
    } catch (error) {
      if (!enabled || revision !== state.render) return;
      hooks.paint(state.slot, null, null);
      state.displayed = false;
      label(state.slot, `${state.model} · ${lead(frame.hour)} unavailable\n${error.message}`);
      if (state.slot === 'a') summary(error.message, true);
    }
  }

  function prefetch(index) {
    const state = panes.a;
    const product = MODEL_PRODUCTS[state.product];
    if (product.iem || !enabled) return;
    for (const nearby of playing ? [index + 1, index + 2] : [index + 1, index - 1]) {
      const frame = state.frames[nearby];
      if (frame) void cache.load(frame, state.product, state.run).catch(() => {});
    }
  }

  async function selectFrame(index) {
    const { frames } = panes.a;
    if (!frames.length) {
      controls();
      hooks.paint('a', null, null);
      panes.a.displayed = false;
      label('a', `${panes.a.model} · No published forecast hours for this selection`);
      return;
    }
    sliderIndex = Math.max(0, Math.min(frames.length - 1, index));
    const chosen = frames[sliderIndex];
    const comparison = compare === 'model' ? panes.b.frames.find(frame => frame.valid === chosen.valid) : null;
    const keep = [forecastKey(chosen, panes.a.product)];
    for (const nearby of [sliderIndex - 1, sliderIndex + 1, sliderIndex + 2]) {
      if (frames[nearby]) keep.push(forecastKey(frames[nearby], panes.a.product));
    }
    if (comparison) keep.push(forecastKey(comparison, panes.b.product));
    cache.cancelExcept(keep);
    controls();
    const actions = [show(panes.a, chosen)];
    if (comparison) actions.push(show(panes.b, comparison));
    else if (compare === 'model') {
      ++panes.b.render;
      panes.b.current = null;
      hooks.paint('b', null, null);
      panes.b.displayed = false;
      label('b', `${panes.b.model} · no forecast at ${utc(chosen.valid)} in this run`);
    }
    await Promise.all(actions);
    if (panes.a.frames[sliderIndex] === chosen) prefetch(sliderIndex);
  }

  async function configure(state, { preserve = true, cycle, silent = false, draw = true } = {}) {
    const serial = ++state.serial;
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    const oldValid = panes.a.frames[sliderIndex]?.valid;
    const oldHour = panes.a.frames[sliderIndex]?.hour;
    const prior = state.run;
    const product = MODEL_PRODUCTS[state.product];
    if (!silent) {
      if (!state.displayed) label(state.slot, `${state.model} · Checking published runs…`);
      if (state.slot === 'a') summary('Checking published model runs…');
    }
    try {
      const service = product.iem ? await iemRun(product.iem, controller.signal) : null;
      const runs = service ? [service.time] : await discoverRuns(state.model, controller.signal);
      if (!runs.length) throw new Error('No recent published runs found');
      if (!enabled || serial !== state.serial) return;
      const selected = cycle ?? (state.automatic ? runs[0] : runs.includes(prior) ? prior :
        nearest(runs, prior ?? runs[0]));
      const frames = service ? service.frames : await listForecast(state.model, selected, controller.signal);
      if (!enabled || serial !== state.serial) return;
      const unchanged = silent && state.run === selected && state.rawFrames.length === frames.length &&
        state.rawFrames.every((frame, i) => frame.url === frames[i].url);
      Object.assign(state, { run: selected, runs, rawFrames: frames });
      applyProductFrames(state);
      if (unchanged) {
        refreshRunOptions(state);
        return;
      }
      refreshRunOptions(state);
      preference(state);
      if (state.slot === 'a') {
        const target = preserve && oldValid != null ? nearest(state.frames, oldValid, frame => frame.valid) :
          oldHour != null ? nearest(state.frames, oldHour, frame => frame.hour) : state.frames[0];
        sliderIndex = Math.max(0, state.frames.indexOf(target));
      }
      if (draw) await selectFrame(sliderIndex);
    } catch (error) {
      if (!enabled || serial !== state.serial) return;
      if (!silent) {
        state.rawFrames = [];
        state.frames = [];
        state.runs = [];
        state.current = null;
        refreshRunOptions(state);
        if (state.slot === 'a') controls();
        hooks.paint(state.slot, null, null);
        state.displayed = false;
        label(state.slot, `${state.model} · ${error.message}`);
      }
      if (state.slot === 'a') summary(error.message, true);
    }
  }

  function pause() {
    playing = false;
    clearTimeout(timer);
    $('model-play').textContent = '▶';
    $('model-play').setAttribute('aria-label', 'Play forecast');
  }

  async function tick() {
    if (!playing || panes.a.frames.length < 2) return pause();
    const start = performance.now();
    await selectFrame((sliderIndex + 1) % panes.a.frames.length);
    if (playing) timer = setTimeout(tick, Math.max(0, Number($('model-speed').value) - (performance.now() - start)));
  }

  for (const state of Object.values(panes)) {
    const model = $(`model-${state.slot}`);
    model.replaceChildren(...Object.keys(MODELS).map(name => new Option(name, name)));
    model.value = state.model;
    model.onchange = () => {
      pause();
      ++state.render;
      state.model = model.value;
      // Preserve the user's automatic/latest selection across models.
      if (!FIELDS[state.model].includes(state.product)) state.product = FIELDS[state.model][0];
      refreshFieldOptions(state);
      legend();
      void configure(state);
    };
    refreshFieldOptions(state);
    $(`field-${state.slot}`).onchange = event => {
      pause();
      ++state.render;
      const previous = MODEL_PRODUCTS[state.product];
      state.product = event.target.value;
      preference(state);
      legend();
      if (previous.iem || MODEL_PRODUCTS[state.product].iem) void configure(state);
      else {
        applyProductFrames(state, panes.a.frames[sliderIndex]?.valid);
        void selectFrame(sliderIndex);
      }
    };
    $(`run-${state.slot}`).onchange = event => {
      pause();
      ++state.render;
      state.automatic = event.target.value === 'latest';
      void configure(state, { cycle: state.automatic ? undefined : Number(event.target.value) });
    };
  }

  async function setCompare(value) {
    compare = value;
    hooks.save('model-compare', value);
    $('compare').value = value;
    $('model-b-controls').hidden = value !== 'model';
    ++panes.b.render;
    ++panes.b.serial;
    panes.b.controller?.abort();
    hooks.compare(value);
    legend();
    if (value === 'model') await configure(panes.b);
    else label('b', value === 'radar' ? 'Observed NWS radar mosaic · IEM\nComposite time unavailable' : '');
  }

  async function refresh(silent = false) {
    if (!enabled) return;
    const active = compare === 'model' ? [panes.a, panes.b] : [panes.a];
    await Promise.all(active.map(pane => configure(pane, { silent, draw: false })));
    if (enabled && !playing && panes.a.frames.length) {
      const frame = panes.a.frames[sliderIndex];
      if (!silent || panes.a.current?.frame?.valid !== frame?.valid ||
          compare === 'model' && panes.b.current?.frame?.valid !== frame?.valid) await selectFrame(sliderIndex);
    }
  }

  $('model-speed').value = hooks.read('model-speed', '420');
  $('model-speed').onchange = e => hooks.save('model-speed', e.target.value);
  $('compare').onchange = event => { pause(); void setCompare(event.target.value); };
  $('model-refresh').onclick = () => { pause(); void refresh(); };
  $('model-frame').oninput = event => { pause(); void selectFrame(Number(event.target.value)); };
  $('model-back').onclick = () => { pause(); void selectFrame(sliderIndex - 1); };
  $('model-forward').onclick = () => { pause(); void selectFrame(sliderIndex + 1); };
  $('model-play').onclick = () => {
    if (playing) return pause();
    playing = true;
    $('model-play').textContent = 'Ⅱ';
    $('model-play').setAttribute('aria-label', 'Pause forecast');
    void tick();
  };
  setInterval(() => { if (!document.hidden && !playing) void refresh(true); }, 4 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else if (enabled) void refresh(true);
  });

  return {
    async open() {
      enabled = true;
      cache ||= new ForecastCache();
      $('model-panel').hidden = false;
      controls();
      if (compare === 'model') {
        $('compare').value = compare;
        $('model-b-controls').hidden = false;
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
      pause();
      cache?.cancelExcept();
      for (const pane of Object.values(panes)) {
        ++pane.render;
        ++pane.serial;
        pane.controller?.abort();
        pane.current = null;
        pane.displayed = false;
        label(pane.slot, '');
      }
      $('model-panel').hidden = true;
      hooks.paint('a', null, null);
      hooks.paint('b', null, null);
      hooks.compare('');
    },
    tap(slot, target) {
      if (slot === 'b' && compare !== 'model') return;
      const current = panes[slot].current;
      if (!current) return;
      const product = MODEL_PRODUCTS[current.productKey];
      if (!current.result) return hooks.reading(slot, 'IEM imagery · model point values unavailable');
      const sample = sampleGrid(current.result, target);
      if (!sample || !Number.isFinite(sample.value)) return hooks.reading(slot, 'No model grid value here');
      const [lon, lat] = sample.coords;
      const signedLon = ((lon + 540) % 360) - 180;
      hooks.reading(slot, `${product.label}: ${sample.value.toFixed(product.digits ?? 1)} ${product.unit}\n${lat.toFixed(3)}°, ${signedLon.toFixed(3)}° · nearest native grid cell`);
    },
  };
}
