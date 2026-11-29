import { ARCHIVE, readResponseBytes } from './source.js';
import { buildSweep, decodeVolume } from './decode.js';

const volumes = new Map();
const pending = new Map();

async function openVolume(key, station, onProgress) {
  if (volumes.has(key)) {
    const cached = volumes.get(key);
    volumes.delete(key);
    volumes.set(key, cached);
    return cached;
  }
  if (pending.has(key)) return pending.get(key);
  const load = (async () => {
    const start = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    let bytes;
    try {
      const response = await fetch(new URL(key, ARCHIVE), { signal: controller.signal });
      if (!response.ok) throw new Error(`Level II download HTTP ${response.status}`);
      bytes = await readResponseBytes(response, progress =>
        onProgress?.({ phase: 'download', ...progress }));
      if (bytes.length > 40 * 1024 * 1024) throw new Error('Level II volume exceeds the download limit');
    } finally {
      clearTimeout(timeout);
    }
    const downloadMs = performance.now() - start;
    onProgress?.({ phase: 'decode', received: bytes.length, total: bytes.length });
    const volume = { ...decodeVolume(bytes, station), downloadMs, bytes: bytes.length };
    volumes.set(key, volume);
    if (volumes.size > 2) volumes.delete(volumes.keys().next().value);
    return volume;
  })();
  pending.set(key, load);
  try {
    return await load;
  } finally {
    pending.delete(key);
  }
}

self.addEventListener('message', async ({ data: { request, action, key, station, product, index, motion } }) => {
  const progress = update => self.postMessage({ request, progress: update });
  try {
    if (action === 'open') {
      const { cuts, vcp, truncated, decodeMs, downloadMs, bytes } = await openVolume(key, station, progress);
      self.postMessage({ request, result: { cuts, vcp, truncated, decodeMs, downloadMs, bytes } });
      return;
    }
    const volume = await openVolume(key, station, progress);
    const result = buildSweep(volume, product, index, motion);
    self.postMessage({ request, result }, [result.values.buffer, result.pixels.buffer, result.vertices.buffer]);
  } catch (error) {
    self.postMessage({ request, error: error.message });
  }
});
