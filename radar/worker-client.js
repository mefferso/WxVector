export class RadarWorker {
  constructor() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.requests = new Map();
    this.sequence = 0;
    this.worker.onmessage = ({ data: { request, result, error, progress } }) => {
      const waiting = this.requests.get(request);
      if (!waiting) return;
      if (progress) { waiting.onProgress?.(progress); return; }
      this.requests.delete(request);
      if (error) waiting.reject(new Error(error));
      else waiting.resolve(result);
    };
    this.worker.onerror = event => this.close(new Error(event.message || 'Level II worker failed to load'));
  }

  ask(payload, onProgress) {
    if (this.closed) return Promise.reject(this.closed);
    const request = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.requests.set(request, { resolve, reject, onProgress });
      this.worker.postMessage({ request, ...payload });
    });
  }

  close(error = new DOMException('Radar selection changed', 'AbortError')) {
    this.closed = error;
    this.worker.terminate();
    for (const waiting of this.requests.values()) waiting.reject(error);
    this.requests.clear();
  }
}
