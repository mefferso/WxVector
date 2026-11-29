import { decodeModel, fieldPlan, parseIndex, rangeHeader } from './grib.js';
import { request } from './source.js';
import { extractProfile } from './profile.js';
import { readRange, writeRange, readDecoded, writeDecoded, setDiskLimit, getDiskStats } from './disk.js';
let diskEnabled=true;

const indexes = new Map();
const controllers = new Map();
const ranges = new Map();
let rangeBytes = 0;
const rangeLimit = 32 * 1024 * 1024;
async function cachedRange(url, range, signal, counters, persist=true) {
  const key = url + '|' + range;
  if (ranges.has(key)) {
    const hit = ranges.get(key); ranges.delete(key); ranges.set(key, hit); return hit;
  }
  let data=diskEnabled?await readRange(key):null;
  if(data)counters.diskHits++;
  if(signal.aborted)throw new DOMException('Canceled','AbortError');
  if(!data){
    data=await request(url, {signal, headers:{Range:range}});
    counters.networkBytes=(counters.networkBytes||0)+data.byteLength;
    if(persist&&diskEnabled&&!signal.aborted)writeRange(key,data);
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
  if(typeof data.diskLimit==='number'){setDiskLimit(data.diskLimit);return;}
  if(data.diskStats){self.postMessage({diskStats:await getDiskStats()});return;}
  const { id, url, product, init, hour, cancel, region } = data;
  if (cancel) {
    controllers.get(id)?.abort();
    return;
  }
  const controller = new AbortController();
  controllers.set(id, controller);
  const start = performance.now();
  const counters={diskHits:0};
  // Bump this schema on changes to palettes, projection, conversion or grid geometry.
  const version=['pQpf','uh','shear','dew','wind','gust'].includes(product)?2:1;
  const decodedKey='decoded:v'+version+'|'+[url,product,init,hour,region].join('|');
  try {
    if(data.profile){
      const result=await extractProfile({...data.profile,signal:controller.signal,indexFor,rangeFor:async(url,range,signal)=>{const c={diskHits:0,networkBytes:0};const buffer=await cachedRange(url,range,signal,c,false);return {buffer,networkBytes:c.networkBytes};},progress:p=>self.postMessage({id,profileProgress:p})});
      if(!controller.signal.aborted)self.postMessage({id,profileResult:result});return;
    }
    const saved=diskEnabled?await readDecoded(decodedKey):null;
    if(controller.signal.aborted)return;
    if(saved){const result={...saved,networkMs:0,decodeMs:0,bytes:0,diskHits:0,decodedDiskHit:true};self.postMessage({id,result},[result.values.buffer,result.pixels.buffer,result.vertices.buffer,result.table.buffer]);return;}
    const plan = fieldPlan(await indexFor(url, controller.signal), product, init, hour);
    const requests = new Map();
    const buffers = await Promise.all(plan.map(record => {
      const range = rangeHeader(record);
      if (!requests.has(range)) requests.set(range, cachedRange(url, range, controller.signal, counters));
      return requests.get(range);
    }));
    const bytes = (await Promise.all([...requests.values()])).reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const networkMs = performance.now() - start;
    if (controller.signal.aborted) return;
    const result = { ...decodeModel(product, init, plan, buffers, region), networkMs, bytes, diskHits:counters.diskHits };
    if(diskEnabled)writeDecoded(decodedKey,result);
    self.postMessage({ id, result }, [result.values.buffer, result.pixels.buffer, result.vertices.buffer, result.table.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.name === 'AbortError' ? 'Forecast request timed out or was canceled' : error.message });
  } finally {
    controllers.delete(id);
  }
};
