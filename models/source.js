import { MODEL_PRODUCTS } from './products.js';
const hourMs = 3_600_000;
const aws = bucket => `https://${bucket}.s3.amazonaws.com/`;
const rrfs = aws('noaa-rrfs-ops-pds');
const iem = 'https://mesonet.agron.iastate.edu/';
export const MODELS = {
  HRRR: { root: aws('noaa-hrrr-bdp-pds'), cycles: 1, prefix: (day, h) => `hrrr.${day}/conus/hrrr.t${h}z.wrfsfcf`, ext: '.grib2', digits: 2 },
  RRFSH: { root: rrfs, cycles: 3, prefix: (day,h) => `rrfs.${day}/${h}/rrfs.t${h}z.2dfld.3km.f`, ext: '.conus.grib2', digits: 3 },
  RRFS: { root: rrfs, cycles: 1, prefix: (day, h) => `rrfs.${day}/${h}/rrfs.t${h}z.2dfld.3km.subh.f`, ext: '.conus.grib2', digits: 3, subhourly: true },
  REFS: { root: rrfs, cycles: 6, prefix: (day, h) => `refs.${day}/${h}/ensprod/refs.t${h}z.prob.f`, ext: '.conus.grib2', digits: 2 },
  GFS: { root: aws('noaa-gfs-bdp-pds'), cycles: 6, prefix: (day, h) => `gfs.${day}/${h}/atmos/gfs.t${h}z.pgrb2.0p25.f`, ext: '', digits: 3 },
};

export const modelLabel = model => model==='RRFSH'?'RRFS Hourly':model==='RRFS'?'RRFS 15-min':model;
export const feedType = (model,product) => model==='RRFSH'&&MODEL_PRODUCTS[product]?.pressure?'prslev':'default';
export function runPrefix(model, time, product) {
  const date = new Date(time);
  const prefix=MODELS[model].prefix(date.toISOString().slice(0, 10).replaceAll('-', ''), date.toISOString().slice(11, 13));
  return feedType(model,product)==='prslev'?prefix.replace('.2dfld.','.prslev.'):prefix;
}

function withTimeout(signal, ms) {
  const controller = new AbortController();
  if (signal?.aborted) controller.abort();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, ms);
  return { signal: controller.signal, cleanup: () => {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  } };
}

export async function request(url, options = {}, timeout = 16_000) {
  const guard = withTimeout(options.signal, timeout);
  try {
    const response = await fetch(url, { ...options, signal: guard.signal });
    if (options.headers?.Range && response.status !== 206) {
      void response.body?.cancel();
      throw new Error(`GRIB range returned HTTP ${response.status}; expected 206`);
    }
    if (!response.ok) throw new Error(`Model source HTTP ${response.status}`);
    if (options.headers?.Range && Number(response.headers.get('Content-Length')) > 20 * 1024 * 1024) {
      void response.body?.cancel();
      throw new Error('Model field exceeds the download limit');
    }
    return await (options.headers?.Range ? response.arrayBuffer() : response.text());
  } finally {
    guard.cleanup();
  }
}

async function keys(model, prefix, signal, max = 1000) {
  const url = new URL(MODELS[model].root);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', prefix);
  url.searchParams.set('max-keys', String(max));
  const xml = new DOMParser().parseFromString(await request(url, { signal, cache: 'no-cache' }), 'application/xml');
  if (xml.documentElement.localName !== 'ListBucketResult') throw new Error('Invalid model inventory');
  return Array.from(xml.getElementsByTagName('Key'), key => key.textContent);
}

export function frameKeys(model, prefix, objects) {
  const { ext, digits, subhourly } = MODELS[model];
  return objects.filter(key => key.startsWith(prefix) && key.endsWith(ext + '.idx')).flatMap(key => {
    const file = key.slice(0, -4);
    const number = key.slice(prefix.length, prefix.length + digits);
    if (!/^\d+$/.test(number) || file !== prefix + number + ext) return [];
    const hour = Number(number);
    if (subhourly && hour > 0) return [0.75, 0.5, 0.25, 0].map(offset => ({ hour: hour - offset, file }));
    return [{ hour, file }];
  }).sort((a, b) => a.hour - b.hour);
}

export async function discoverRuns(model, signal, now = Date.now(), product) {
  const period = MODELS[model].cycles * hourMs;
  const latest = Math.floor(now / period) * period;
  const count = MODELS[model].cycles === 1 ? 9 : 6;
  const times = Array.from({ length: count }, (_, i) => latest - i * period);
  const attempts = await Promise.allSettled(times.map(async time => {
    const prefix = runPrefix(model, time, product);
    const inventory = await keys(model, prefix, signal, model === 'RRFS' || model === 'REFS' ? 20 : 8);
    return frameKeys(model, prefix, inventory).length ? time : null;
  }));
  const runs = attempts.flatMap(result => result.status === 'fulfilled' && result.value !== null ? [result.value] : []);
  if (!runs.length) {
    const failure = attempts.find(item => item.status === 'rejected');
    if (failure) throw failure.reason;
  }
  return runs;
}

export async function listForecast(model, time, signal, product) {
  const prefix = runPrefix(model, time, product);
  return frameKeys(model, prefix, await keys(model, prefix, signal)).map(frame => ({
    ...frame, valid: time + frame.hour * hourMs, url: MODELS[model].root + frame.file,
  }));
}

export function iemTiles(product, init, hour) {
  const stamp = new Date(init).toISOString().slice(0, 16).replace(/[-T:]/g, '');
  const minute = String(Math.round(hour * 60)).padStart(4, '0');
  return `${iem}cache/tile.py/1.0.0/hrrr::${product}-F${minute}-${stamp}/{z}/{x}/{y}.png`;
}

export async function iemRun(product, signal) {
  const meta = JSON.parse(await request(`${iem}data/gis/images/4326/hrrr/${product.toLowerCase()}_1080.json`, { signal, cache: 'no-cache' }));
  const time = Date.parse(meta.model_init_utc);
  const end = Date.parse(meta.model_forecast_utc);
  if (!Number.isFinite(time) || end - time !== 18 * hourMs) throw new Error('IEM 18-hour run metadata unavailable');
  if (Date.now() - time > 8 * hourMs) throw new Error('IEM HRRR run metadata is stale');
  return { time, frames: Array.from({ length: 73 }, (_, i) => ({
    hour: i / 4, valid: time + i * hourMs / 4, url: iemTiles(product, time, i / 4),
  })) };
}
