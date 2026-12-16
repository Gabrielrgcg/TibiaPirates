import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import { FishingExpedition } from '../../fishing/src/simulation.mjs';
import { performanceMatchOptions, createPerformanceScenario, percentiles } from './performance-scenarios.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = resolve(process.argv[2] ?? 'build/test-results/camera-performance');
const warmup = Number(process.env.CAMERA_WARMUP ?? 60), samples = Number(process.env.CAMERA_SAMPLES ?? 180);
const scenes = (process.env.CAMERA_SCENES ?? 'calm-2,storm-3,combat-3').split(',');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
const results = [], errors = [];
try {
  for (const game of (process.env.CAMERA_GAMES??'ship-wars,fishing').split(',')) for (const scene of scenes) {
    const app = game === 'fishing' ? createFishingServer({ development: true, experimentalCameras: true,
      expeditionFactory: options => new FishingExpedition({ ...options, seed: 42, oceanEffects:performanceMatchOptions(scene).oceanEffects }) }) : createShipWarsServer({ matchOptions: performanceMatchOptions(scene) });
    const address = await app.listen(0, '127.0.0.1');
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    try {
      await page.route('**/__camera_bench', route => route.fulfill({ contentType: 'text/html', body: '<style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><canvas></canvas>' }));
      await page.goto(`http://127.0.0.1:${address.port}/__camera_bench`);
      const cold = await page.evaluate(async game => {
        const start = performance.now(), fishing = game === 'fishing', shared = fishing ? '/modules/ship-wars' : '';
        const { loadShipModels } = await import(shared + '/src/renderer.mjs');
        const { loadHeroAppearances } = await import(shared + '/src/hero-appearance.mjs');
        const Transport = fishing ? (await import('/modules/fishing/src/client.mjs')).HttpFishingTransport : (await import('/src/avatar-client.mjs')).HttpShipWarsTransport;
        const Renderer = fishing ? (await import('/modules/fishing/src/renderer.mjs')).FishingRenderer : (await import('/src/marine-renderer.mjs')).MarineRenderer;
        const transport = new Transport(), session = await transport.connect({ heroId: 'corsair', embark: true });
        const ships = await loadShipModels(new URL(shared + '/assets/models.json', location.href));
        const creatures = await fetch(fishing ? '/modules/fishing/assets/creatures.json' : '/fishing/assets/creatures.json').then(r => r.json());
        const renderer = new Renderer(document.querySelector('canvas'), ships, creatures, { outfitPainter: await loadHeroAppearances({enemies:!fishing}) });
        await renderer.loadEquipment(); await renderer.enableCameras(message => { renderer.failureReason = message; });
        const gameState = window.cameraBench = { renderer, transport, session };
        const receive = value => { gameState.state = fishing ? value.state : value; renderer.update(gameState.state, session.seatId); };
        receive(fishing ? session : session.state);
        transport.subscribe(receive); let last = performance.now();
        const frame = now => { renderer.frame(now, Math.min(.1, (now-last)/1000)); last = now; gameState.raf = requestAnimationFrame(frame); };
        gameState.raf = requestAnimationFrame(frame);
        return performance.now() - start;
      }, game);
      if (game === 'ship-wars') { const fixture = createPerformanceScenario(scene, app.match), step = app.match.step.bind(app.match); app.match.step = dt => { fixture.prepare(); step(dt); }; }
      // Fishing uses a single expedition with the selected sea conditions, not a battle fleet.
      for (const mode of (process.env.CAMERA_MODES??'p45,third').split(',')) {
        await page.evaluate(({mode,quality}) => {const r=window.cameraBench.renderer;if(quality)r.configurePresentation({quality});r.setCameraMode(mode);}, {mode,quality:process.env.CAMERA_QUALITY});
        await page.waitForFunction(mode => { const r = window.cameraBench.renderer; return !r.cameraController.transition && r.cameraController.mode === mode; }, mode);
        const profiler=process.env.CAMERA_PROFILE?await page.context().newCDPSession(page):null;
        if(profiler){await profiler.send('Profiler.enable');await profiler.send('Profiler.start');}
        const report = await page.evaluate(async ({warmup,samples}) => {
          const r = window.cameraBench.renderer, cpu = [], intervals = []; let previous;
          for (let i=0;i<warmup+samples;i++) {
            const now = await new Promise(requestAnimationFrame);
            if (i>=warmup) { cpu.push(r.frameMs); if(previous!==undefined)intervals.push(now-previous); }
            previous=now;
          }
          const gl = r.perspective?.renderer.getContext(), debug = gl?.getExtension('WEBGL_debug_renderer_info');
          return { cpu, intervals, stats:r.perspective?.stats(), graphics:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,
            quality:r.presentation?.value, ships:window.cameraBench.state.ships.length, crew:window.cameraBench.state.crew.length,
            failed:Boolean(r.cameraFailed), reason:r.failureReason, heapBytes:performance.memory?.usedJSHeapSize };
        }, {warmup,samples});
        if(profiler){const {profile}=await profiler.send('Profiler.stop');await writeFile(resolve(output,`${game}-${scene}-${mode}.cpuprofile`),JSON.stringify(profile));await profiler.detach();}
        assert.equal(report.failed, false, report.reason);
        const {cpu,intervals,...detail}=report;
        const result={game,scene,mode,coldLoadMs:cold,warmup,samples,frameCpuMs:percentiles(cpu),displayIntervalMs:percentiles(intervals),...detail};
        results.push(result); console.log(JSON.stringify(result));
        await page.screenshot({path:resolve(output,`${game}-${scene}-${mode}.jpg`),type:'jpeg',quality:65});
      }
      await page.evaluate(()=>{const g=window.cameraBench;cancelAnimationFrame(g.raf);g.transport.dispose();g.renderer.dispose();});
    } finally { await page.close(); await app.close(); }
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile(resolve(output,'results.json'),JSON.stringify({node:process.version,platform:process.platform,browser:browser.version(),viewport:{width:1100,height:800},seed:42,results,errors},null,2));
  await browser.close();
}
