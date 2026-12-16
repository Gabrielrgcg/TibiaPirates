import { Worker } from 'node:worker_threads';

// Run the actual browser worker module in a Node worker for CPU benchmarks and
// integration tests; only the postMessage/onmessage boundary is adapted.
export class BrowserWorker {
  constructor(url, { fixedClock = false } = {}) {
    const source = `import { parentPort } from 'node:worker_threads';
      globalThis.postMessage = (value, transfer) => parentPort.postMessage(value, transfer);
      ${fixedClock ? "Object.defineProperty(performance, 'now', {value: () => 0});" : ''}
      await import(${JSON.stringify(url.href)});
      parentPort.on('message', data => globalThis.onmessage({ data }));`;
    this.thread = new Worker(new URL('data:text/javascript,' + encodeURIComponent(source)));
    this.thread.on('message', data => this.onmessage?.({ data }));
    this.thread.on('error', error => this.onerror?.(error));
  }
  postMessage(data) { this.thread.postMessage(data); }
  terminate() { return this.thread.terminate(); }
}
