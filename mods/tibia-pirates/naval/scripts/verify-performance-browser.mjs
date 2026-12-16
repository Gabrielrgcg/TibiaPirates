import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShipWarsServer } from '../server.mjs';
import { createPerformanceScenario, performanceMatchOptions } from './performance-scenarios.mjs';
import { mountPerformanceRenderer } from './performance-browser.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = resolve(process.argv[2] ?? 'build/test-results/naval-performance/verification');
await mkdir(output, { recursive: true });
const app = createShipWarsServer({ matchOptions: performanceMatchOptions('storm-3') }), address = await app.listen(0, '127.0.0.1');
let browser;
const errors = [], checks = [];
try {
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}), args: ['--enable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await mountPerformanceRenderer(page, `http://127.0.0.1:${address.port}`);
  createPerformanceScenario('storm-3', app.match); app.match.step = () => {};
  await page.waitForFunction(() => window.performanceGame.state.crew.every(c => !c.bot));
  const parity = await page.evaluate(async () => {
    const renderer = window.performanceGame.renderer, water = renderer.water;
    await water.ready; renderer.frame = () => {};
    water.worker?.terminate(); water.worker = null; water.busy = false;
    const view = { width: 512, height: 384, unit: 26, camera: { x: 520, y: 338, zoom: .25, offsetY: -12 }, time: 7.4,
      current: { x: .2, y: -.1 }, oceanEffects: window.performanceGame.state.oceanEffects };
    const image = () => { const canvas = document.createElement('canvas'); canvas.width = view.width; canvas.height = view.height; return canvas; };
    const gpu = image(), reference = image();
    water.paint(gpu.getContext('2d'), view);
    const accelerator = water.ocean.accelerator, paint = accelerator.paintMaterial;
    accelerator.paintMaterial = () => false;
    water.paint(reference.getContext('2d'), view);
    accelerator.paintMaterial = paint;
    const a = gpu.getContext('2d').getImageData(0, 0, view.width, view.height).data;
    const b = reference.getContext('2d').getImageData(0, 0, view.width, view.height).data;
    let difference = 0; for (let i = 0; i < a.length; i++) if (i % 4 !== 3) difference += Math.abs(a[i] - b[i]);
    document.body.replaceChildren(gpu, reference); for (const canvas of [gpu, reference]) canvas.style.cssText = 'width:512px;height:384px';
    return { meanRgbDifference: difference / (view.width * view.height * 3), gpuTextures: accelerator.materialTextures.size,
      gpuTextureBytes: [...accelerator.materialTextures.values()].reduce((bytes, t) => bytes + t.width * t.height * 4, 0) };
  });
  assert.ok(parity.meanRgbDifference < 12, 'GPU composition retains the Canvas water material');
  assert.equal(parity.gpuTextures, 5); assert.ok(parity.gpuTextureBytes < 8 * 1024 ** 2);
  await page.screenshot({ path: resolve(output, 'water-parity.jpg'), type: 'jpeg', quality: 85 });
  checks.push({ check: 'same-time GPU / Canvas material parity', ...parity });
  // Mount a fresh renderer after readback parity so readback cannot affect runtime sampling.
  await page.evaluate(async () => {
    const game = window.performanceGame; await game.transport.request('leave');
    game.transport.token = null; game.transport.dispose(); game.renderer.dispose();
  });
  await page.close();
  const live = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  live.on('pageerror', e => errors.push(e.message)); live.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await mountPerformanceRenderer(live, `http://127.0.0.1:${address.port}`);
  createPerformanceScenario('storm-3', app.match); app.match.step = () => {};
  await live.waitForFunction(() => window.performanceGame.state.crew.every(c => !c.bot));
  for (const mode of ['p45', 'third', 'first']) {
    await live.evaluate(mode => { const r = window.performanceGame.renderer; r.zoom = .65; r.unit = 16; r.focusVortex = true; r.setCameraMode(mode); }, mode);
    await live.waitForFunction(mode => {
      const r = window.performanceGame.renderer;
      return r.cameraFailed || (r.cameraController.mode === mode && r.perspectiveActive === (mode !== 'p45'));
    }, mode, { timeout: 15000 });
    const state = await live.evaluate(() => { const { renderer: r, state } = window.performanceGame; return { ships: state.ships.length, crew: state.crew.length, failed: Boolean(r.cameraFailed), perspective: r.perspectiveActive, reason: r.failureReason,
      instanceBufferBytes: r.perspective?.stats().instanceBytes, pools: [...(r.perspective?.batches.values() ?? [])].map(batch => ({ kind: batch.kind, used: batch.mesh.count, capacity: batch.capacity })) }; });
    await writeFile(resolve(output, mode + '.json'), JSON.stringify(state));
    assert.equal(state.ships, 3); assert.equal(state.crew, 15); assert.equal(state.failed, false); assert.equal(state.perspective, mode !== 'p45');
    await live.screenshot({ path: resolve(output, mode + '.jpg'), type: 'jpeg', quality: 75 }); checks.push({ check: mode, ...state });
  }
  const sinking = app.match.ships[2];
  app.match.damage(sinking, sinking.hp + 1, 'azure', { x: sinking.x, y: sinking.y, z: .85 });
  app.match.stepSinking(sinking, 2, false);
  await live.evaluate(() => window.performanceGame.renderer.setCameraMode('p45'));
  await live.waitForFunction(() => window.performanceGame.state.ships.some(ship => ship.phase === 'sinking'));
  await live.waitForTimeout(500);
  await live.screenshot({ path: resolve(output, 'sinking.jpg'), type: 'jpeg', quality: 75 }); checks.push({ check: 'sinking hull and afloat crew', passed: true });
  await live.setViewportSize({ width: 390, height: 844 });
  await live.evaluate(() => window.performanceGame.renderer.setCameraMode('p45'));
  await live.waitForTimeout(800); await live.screenshot({ path: resolve(output, 'mobile.jpg'), type: 'jpeg', quality: 75 });
  checks.push({ check: '390x844 viewport', passed: true });
  // Real context loss must select the established Canvas deformation path.
  const fallback = await live.evaluate(async () => {
    const r = window.performanceGame.renderer, accelerator = r.water.ocean.accelerator;
    const loss = accelerator.gl.getExtension('WEBGL_lose_context'); if (!loss) throw Error('Context-loss extension unavailable');
    loss.loseContext(); await new Promise(resolve => setTimeout(resolve, 300));
    return { accelerated: accelerator.ready, sourceCanvas: Boolean(r.water.ocean.canvas?.width), frameMs: r.frameMs };
  });
  assert.equal(fallback.accelerated, false); assert.equal(fallback.sourceCanvas, true);
  await live.screenshot({ path: resolve(output, 'canvas-fallback.jpg'), type: 'jpeg', quality: 75 }); checks.push({ check: 'actual ocean context loss', ...fallback });
  assert.deepEqual(errors, []);
  const report = { passed: true, checks, errors }; await writeFile(resolve(output, 'verification.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
} finally { await browser?.close(); await app.close(); }
