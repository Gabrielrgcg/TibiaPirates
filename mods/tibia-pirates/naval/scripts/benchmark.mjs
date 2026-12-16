import { readFileSync } from 'node:fs';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { installCanvas } from '../test/helpers/canvas.mjs';
import { BrowserWorker } from '../test/helpers/worker.mjs';

const models = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url)));
const browser = installCanvas();
const useWorker = process.argv.includes('--worker');
if (useWorker) globalThis.Worker = BrowserWorker;
try {
  const renderer = new ShipWarsRenderer(browser.makeCanvas(), models, { outfitPainter: { draw() {} } });
  const match = new ShipWarsMatch({ duration: 3600 });
  const player = match.join('benchmark', { team: 'azure' });
  const samples = [], steps = [];
  for (let n = 0; n < 180; n++) {
    const start = performance.now(); match.step(1 / 30); const snapshot = match.snapshot(); steps.push(performance.now() - start);
    renderer.update(snapshot, player.id); renderer.frame(renderer.received + 34, 1 / 30);
    samples.push(renderer.frameMs);
    if (useWorker) await new Promise(resolve => setTimeout(resolve, Math.max(0, 1000 / 30 - (performance.now() - start))));
  }
  const summary = values => { const sorted = [...values].sort((a, b) => a - b); return { meanMs: +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(2), p95Ms: +sorted[Math.floor(sorted.length * .95)].toFixed(2), maxMs: +sorted.at(-1).toFixed(2) }; };
  console.log(JSON.stringify({ worker: useWorker, frames: samples.length, rendererCPU: summary(samples), simulationAndSnapshot: summary(steps), rasters: renderer.painter.renders, canvases: browser.stats.canvases, workerActive: Boolean(renderer.painter.worker) }, null, 2));
  renderer.dispose();
} finally { browser.restore(); if (useWorker) delete globalThis.Worker; }
