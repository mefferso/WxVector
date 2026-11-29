import { FrameStore, LOOP_BUDGET } from './loop.js';
export const forecastKey = (frame, product) => `${frame.url}:${frame.hour}:${product}`;

export class ForecastCache {
  constructor(region = 'gulf', diskEnabled = true, profile) {
    this.region = region;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.store = new FrameStore(profile?.ram ?? LOOP_BUDGET);
    this.stats={hits:0,misses:0,joins:0,diskHits:0,decodedDiskHits:0};
    this.diskStats=null;
    this.worker.postMessage({diskLimit:profile?.disk ?? 128*1024*1024});
    this.pending = new Map();
    this.profileJobs=new Map();
    // Persistent cache of COMPLETED native profiles, keyed by run/lead and
    // native grid point (plus a coarse target bucket for lookup before the
    // exact cell is known). Survives reloads via localStorage; profiles are
    // a few KiB of JSON each, capped at 24 entries.
    this.profileStore=new Map();
    try{for(const [k,v] of Object.entries(JSON.parse(localStorage.getItem('wxvector.profiles.v1')||'{}')))this.profileStore.set(k,v);}catch{}
    this.serial = 0;
    this.setDisk(diskEnabled);
    this.worker.onmessage = ({ data: { id, result, error, diskStats,profileResult,profileProgress } }) => {
      const profileJob=this.profileJobs.get(id);
      if(profileJob){if(profileProgress){profileJob.progress(profileProgress);return;}this.profileJobs.delete(id);profileJob.cleanup();if(error)profileJob.reject(new Error(error));else profileJob.resolve(profileResult);return;}
      if(diskStats){this.diskStats=diskStats;return;}
      const job = [...this.pending.values()].find(item => item.id === id);
      if (!job) return;
      this.pending.delete(job.key);
      if (error) { job.reject(new Error(error)); return; }
      this.stats.diskHits+=result.diskHits||0;
      this.stats.decodedDiskHits+=result.decodedDiskHit?1:0;
      try { this.store.put(job.key,result); }
      catch(error) { job.reject(error); return; }
      job.resolve(result);
    };
    this.worker.onerror = event => {
      this.failure = new Error(event.message || 'Model decoder worker failed to load');
      for (const job of this.pending.values()) job.reject(this.failure);
      this.pending.clear();
      for(const job of this.profileJobs.values()){job.cleanup();job.reject(this.failure);}this.profileJobs.clear();
    };
  }

  load(frame, product, init, foreground = false) {
    const key = forecastKey(frame, product);
    const cached = this.store.get(key);
    if (cached) {if(foreground)this.stats.hits++;return Promise.resolve(cached);}
    if (this.pending.has(key)) {if(foreground)this.stats.joins++;return this.pending.get(key).promise;}
    if(foreground)this.stats.misses++;
    if (this.failure) return Promise.reject(this.failure);
    const id = ++this.serial;
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    this.pending.set(key, { id, key, promise, resolve, reject });
    this.worker.postMessage({ id, url: frame.url, product, init, hour: frame.hour, region: this.region });
    return promise;
  }

  persistProfiles(){try{localStorage.setItem('wxvector.profiles.v1',JSON.stringify(Object.fromEntries([...this.profileStore].slice(-24))));}catch{}}
  sounding(profile,signal,progress=()=>{}){
    if(this.failure)return Promise.reject(this.failure);
    if(signal?.aborted)return Promise.reject(new DOMException('Canceled','AbortError'));
    const bucket=[profile.model,profile.init,profile.hour,profile.target[0].toFixed(2),profile.target[1].toFixed(2)].join('|');
    if(!profile.planOnly){const hit=this.profileStore.get(bucket);if(hit)return Promise.resolve({...hit,networkBytes:0,cachedProfile:true});}
    const id=++this.serial;
    return new Promise((resolve,reject)=>{
      const abort=()=>{this.worker.postMessage({id,cancel:true});this.profileJobs.delete(id);cleanup();reject(new DOMException('Canceled','AbortError'));};
      const cleanup=()=>signal?.removeEventListener('abort',abort);
      const storeResult=result=>{if(!profile.planOnly&&result?.coords){this.profileStore.set(bucket,result);this.profileStore.set([profile.model,profile.init,profile.hour,...result.coords].join('|'),result);while(this.profileStore.size>24)this.profileStore.delete(this.profileStore.keys().next().value);this.persistProfiles();}};
      this.profileJobs.set(id,{resolve:r=>{storeResult(r);resolve(r);},reject,progress,cleanup});
      signal?.addEventListener('abort',abort,{once:true});
      this.worker.postMessage({id,profile});
    });
  }
  setProfile(profile){this.store.resize(profile.ram);this.worker.postMessage({diskLimit:profile.disk});}
  requestDiskStats(){this.worker.postMessage({diskStats:true});}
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
