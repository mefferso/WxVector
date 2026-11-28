import { decodeModel, fieldPlan, parseIndex, rangeHeader } from './grib.js';
import { request } from './source.js';

const indexes = new Map();
const controllers = new Map();

async function indexFor(url, signal) {
  if (!indexes.has(url)) {
    const result = parseIndex(await request(url + '.idx', { signal }));
    if (indexes.size >= 24) indexes.delete(indexes.keys().next().value);
    indexes.set(url, result);
  }
  return indexes.get(url);
}

self.onmessage = async ({ data }) => {
  const { id, url, product, init, hour, cancel } = data;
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
      if (!requests.has(range)) requests.set(range, request(url, { signal: controller.signal, headers: { Range: range } }));
      return requests.get(range);
    }));
    const bytes = (await Promise.all([...requests.values()])).reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const networkMs = performance.now() - start;
    if (controller.signal.aborted) return;
    const result = { ...decodeModel(product, init, plan, buffers), networkMs, bytes };
    self.postMessage({ id, result }, [result.values.buffer, result.pixels.buffer, result.vertices.buffer, result.table.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.name === 'AbortError' ? 'Forecast request timed out or was canceled' : error.message });
  } finally {
    controllers.delete(id);
  }
};
