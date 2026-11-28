import { FrameStore, LOOP_BUDGET } from './loop.js';
export const forecastKey = (frame, product) => `${frame.url}:${frame.hour}:${product}`;

export class ForecastCache {
  constructor(region = 'se', diskEnabled = true) {
    this.region = region;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.store = new FrameStore(LOOP_BUDGET);
    this.pending = new Map();
    this.serial = 0;
    this.setDisk(diskEnabled);
    this.worker.onmessage = ({ data: { id, result, error } }) => {
      const job = [...this.pending.values()].find(item => item.id === id);
      if (!job) return;
      this.pending.delete(job.key);
      if (error) { job.reject(new Error(error)); return; }
      try { this.store.put(job.key,result); }
      catch(error) { job.reject(error); return; }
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
    const cached = this.store.get(key);
    if (cached) return Promise.resolve(cached);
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

  setDisk(enabled){this.worker.postMessage({diskEnabled:Boolean(enabled)});}
  has(frame,product){return this.store.has(forecastKey(frame,product));}
  async retain(frame,product,init){
    const key=forecastKey(frame,product);
    this.store.pin(key);
    try{return await this.load(frame,product,init);}
    catch(error){this.store.unpin(key);throw error;}
  }
  releaseLoop(){this.store.release();}

  setRegion(region) {
    if (this.region === region) return;
    this.cancelExcept();
    this.store.clear();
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
