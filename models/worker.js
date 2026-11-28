import { decodeModel, fieldPlan, parseIndex, rangeHeader } from './grib.js';
import { request } from './source.js';
import { readRange, writeRange } from './disk.js';
let diskEnabled=true;

const indexes = new Map();
const controllers = new Map();
const ranges = new Map();
let rangeBytes = 0;
const rangeLimit = 32 * 1024 * 1024;
async function cachedRange(url, range, signal) {
  const key = url + '|' + range;
  if (ranges.has(key)) {
    const hit = ranges.get(key); ranges.delete(key); ranges.set(key, hit); return hit;
  }
  let data=diskEnabled?await readRange(key):null;
  if(signal.aborted)throw new DOMException('Canceled','AbortError');
  if(!data){
    data=await request(url, {signal, headers:{Range:range}});
    if(diskEnabled&&!signal.aborted)writeRange(key,data);
  }
  if (signal.aborted) throw new DOMException('Canceled','AbortError');
  if (!ranges.has(key) && data.byteLength <= rangeLimit) {
    ranges.set(key,data); rangeBytes += data.byteLength;
    while(rangeBytes > rangeLimit) { const oldest=ranges.keys().next().value; rangeBytes-=ranges.get(oldest).byteLength; ranges.delete(oldest); }
  }
  return data;
}

async function indexFor(url, signal) {
  if (!indexes.has(url)) {
    const result = parseIndex(await request(url + '.idx', { signal }));
    if (indexes.size >= 24) indexes.delete(indexes.keys().next().value);
    indexes.set(url, result);
  }
  return indexes.get(url);
}

self.onmessage = async ({ data }) => {
  if(typeof data.diskEnabled==='boolean'){diskEnabled=data.diskEnabled;return;}
  const { id, url, product, init, hour, cancel, region } = data;
  if (cancel) {
    controllers.get(id)?.abort();
    return;
  }
  const controller = new AbortController();
  controllers.set(id, controller);
  const start = performance.now();
  try {
    const plan = fieldPlan(await indexFor(url, controller.signal), product, init, hour);
    const requests = new Map();
    const buffers = await Promise.all(plan.map(record => {
      const range = rangeHeader(record);
      if (!requests.has(range)) requests.set(range, cachedRange(url, range, controller.signal));
      return requests.get(range);
    }));
    const bytes = (await Promise.all([...requests.values()])).reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const networkMs = performance.now() - start;
    if (controller.signal.aborted) return;
    const result = { ...decodeModel(product, init, plan, buffers, region), networkMs, bytes };
    self.postMessage({ id, result }, [result.values.buffer, result.pixels.buffer, result.vertices.buffer, result.table.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.name === 'AbortError' ? 'Forecast request timed out or was canceled' : error.message });
  } finally {
    controllers.delete(id);
  }
};
