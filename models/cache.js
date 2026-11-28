export const forecastKey = (frame, product) => `${frame.url}:${frame.hour}:${product}`;

export class ForecastCache {
  constructor(region = 'se') {
    this.region = region;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.entries = new Map();
    this.pending = new Map();
    this.bytes = 0;
    this.serial = 0;
    this.maxBytes = 96 * 1024 * 1024;
    this.worker.onmessage = ({ data: { id, result, error } }) => {
      const job = [...this.pending.values()].find(item => item.id === id);
      if (!job) return;
      this.pending.delete(job.key);
      if (error) { job.reject(new Error(error)); return; }
      const bytes = result.values.byteLength + result.pixels.byteLength + result.vertices.byteLength;
      this.entries.set(job.key, { result, bytes });
      this.bytes += bytes;
      while (this.bytes > this.maxBytes && this.entries.size > 1) {
        const oldest = this.entries.keys().next().value;
        this.bytes -= this.entries.get(oldest).bytes;
        this.entries.delete(oldest);
      }
      job.resolve(result);
    };
    this.worker.onerror = event => {
      this.failure = new Error(event.message || 'Model decoder worker failed to load');
      for (const job of this.pending.values()) job.reject(this.failure);
      this.pending.clear();
    };
  }

  load(frame, product, init) {
    const key = forecastKey(frame, product);
    if (this.entries.has(key)) {
      const entry = this.entries.get(key);
      this.entries.delete(key);
      this.entries.set(key, entry);
      return Promise.resolve(entry.result);
    }
    if (this.pending.has(key)) return this.pending.get(key).promise;
    if (this.failure) return Promise.reject(this.failure);
    const id = ++this.serial;
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    this.pending.set(key, { id, key, promise, resolve, reject });
    this.worker.postMessage({ id, url: frame.url, product, init, hour: frame.hour, region: this.region });
    return promise;
  }

  setRegion(region) {
    if (this.region === region) return;
    this.cancelExcept();
    this.entries.clear();
    this.bytes = 0;
    this.region = region;
  }

  cancelExcept(keys = []) {
    for (const job of this.pending.values()) {
      if (keys.includes(job.key)) continue;
      this.worker.postMessage({ id: job.id, cancel: true });
      this.pending.delete(job.key);
      job.reject(new DOMException('Forecast selection changed', 'AbortError'));
    }
  }
}
