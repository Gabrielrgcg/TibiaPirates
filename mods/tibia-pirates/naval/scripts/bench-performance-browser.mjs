import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShipWarsServer } from '../server.mjs';
import { createPerformanceScenario, performanceMatchOptions, percentiles } from './performance-scenarios.mjs';
import { mountPerformanceRenderer } from './performance-browser.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = resolve(process.argv[2] ?? 'build/test-results/naval-performance/browser');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}), args: ['--enable-webgl'] });
const results = [], errors = [];
try {
  for (const id of ['calm-2', 'vortex-3', 'storm-3', 'combat-3']) {
    const app = createShipWarsServer({ matchOptions: performanceMatchOptions(id) });
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    page.on('pageerror', e => errors.push(e.message));
    const address = await app.listen(0, '127.0.0.1');
    try {
      await mountPerformanceRenderer(page, `http://127.0.0.1:${address.port}`);
      const fixture = createPerformanceScenario(id, app.match), advance = app.match.step.bind(app.match);
      app.match.step = dt => { fixture.prepare(); advance(dt); };
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Profiler.enable'); await cdp.send('Profiler.start');
      const samples = await page.evaluate(async () => {
        const game = window.performanceGame, renderer = game.renderer;
        renderer.zoom = .65; renderer.unit = 16; renderer.focusVortex = true;
        const original = renderer.frame, water = renderer.water.paint;
        const frames = [], waterMs = [], intervals = [];
        let previous, calls = 0, waterCost = 0;
        renderer.water.paint = function (...args) { const start = performance.now(); const value = water.apply(this, args); waterCost += performance.now() - start; return value; };
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('Frame benchmark timed out')), 90000);
          renderer.frame = function (now, dt) {
            waterCost = 0; const start = performance.now(); original.call(this, now, dt);
            if (++calls > 60) { frames.push(performance.now() - start); waterMs.push(waterCost); if (previous !== undefined) intervals.push(now - previous); }
            previous = now;
            if (calls === 180) { clearTimeout(timeout); renderer.frame = original; renderer.water.paint = water; resolve(); }
          };
        });
        const gl = renderer.water.ocean?.accelerator?.gl, debug = gl?.getExtension('WEBGL_debug_renderer_info');
        return { frames, waterMs, intervals, ships: game.state.ships.length, crew: game.state.crew.length,
          graphics: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null, acceleratedOcean: renderer.water.ocean?.accelerator?.ready,
          worker: Boolean(renderer.painter.worker), heroes: renderer.outfitPainter?.renders, rasterImages: renderer.painter.cache.size,
          waterTextureBytes: [...(renderer.water.ocean?.accelerator?.materialTextures?.values() ?? [])].reduce((bytes, t) => bytes + t.width * t.height * 4, 0),
          fallbackImages: renderer.painter.fallbacks.size, heapBytes: performance.memory?.usedJSHeapSize };
      });
      const { profile } = await cdp.send('Profiler.stop');
      await writeFile(resolve(output, id + '.cpuprofile'), JSON.stringify(profile));
      await page.screenshot({ path: resolve(output, id + '.jpg'), type: 'jpeg', quality: 75 });
      const { frames, waterMs, intervals, ...details } = samples;
      const result = { id, ...details, warmup: 60, samples: frames.length, frameCpuMs: percentiles(frames), waterCpuMs: percentiles(waterMs), displayIntervalMs: percentiles(intervals) };
      results.push(result); console.log(JSON.stringify(result));
    } finally { await page.close(); await app.close(); }
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ results, errors }, null, 2));
} finally { await browser.close(); }
