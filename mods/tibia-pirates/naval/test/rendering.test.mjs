import {navalSurfaceModel,navalOutlineRaster} from '../src/naval-outline.mjs';
import {compileSurfaceModel as compileNavalSurface} from '../src/surface-compat.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { compileSurfaceModel, renderSurfaceModel } from '../vendor/tibiacraft/surface-renderer.mjs';
import { renderSurfaceModel as renderShipSurface } from '../src/surface-compat.mjs';
import { dampRelativeSpeed } from '../vendor/tibiacraft/fluid-physics.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { installCanvas } from './helpers/canvas.mjs';
import { BrowserWorker } from './helpers/worker.mjs';
import { sinkingVisual, waterPose } from '../src/combat-visuals.mjs';
const models = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url)));

test('all 72 original modular recipes remain visible without clipping at arbitrary headings', () => {
  assert.equal(Object.keys(models).length, 72);
  for (const [name, model] of Object.entries(models)) {
    const compiled = compileSurfaceModel(model);
    for (const angle of [0, 22.7, 91.2, 183.5, 271]) {
      const image = renderSurfaceModel(compiled, angle);
      assert.equal(image.clipped, false, `${name} clipped at ${angle}`);
      assert.ok(image.ids.some(id => id !== 0), `${name} empty at ${angle}`);
    }
  }
});

test('the TibiaCraft 3D renderer resolves angles between atlas frames', () => {
  const compiled = compileSurfaceModel(models['caravel-bow']);
  const hash = angle => createHash('sha256').update(renderSurfaceModel(compiled, angle).pixels).digest('hex');
  assert.notEqual(hash(10), hash(10.73));
  assert.equal(hash(10.73), hash(370.73));
});

test('imported exact fluid damping preserves velocity direction even over a long step', () => {
  for (const speed of [-20, 20]) {
    const result = dampRelativeSpeed(speed, 10, 3, .9, 5, 20);
    assert.equal(Math.sign(result), Math.sign(speed)); assert.ok(Math.abs(result) < Math.abs(speed));
  }
});

function fixture(t, options = {}) {
  const browser = installCanvas(t), match = new ShipWarsMatch(), player = match.join('p', { team: 'azure' });
  const renderer = new ShipWarsRenderer(browser.makeCanvas(), models, { useWorker:false,outfitPainter: { draw() {} }, ...options });
  renderer.update(match.snapshot(), player.id); t.after(() => renderer.dispose());
  return { renderer, browser, match, player };
}

test('the hull shadow and wake ride the local sea surface, even when the hull clears it', t => {
  const { renderer, browser, match } = fixture(t, { useWorker: false }), ship = match.ships[0], placements = [];
  browser.context.translate = (x, y) => placements.push({ x, y });
  for (const height of [-2, 0, 3.5]) {
    renderer.seaLevelAt = () => height;
    renderer.drawWake({ ...ship, heave: height }, 0);
    assert.deepEqual(placements.at(-1), renderer.project(ship.x, ship.y, height));
  }
  renderer.seaLevelAt = () => 1;
  renderer.drawWake({ ...ship, heave: 5 }, 0);
  assert.deepEqual(placements.at(-1), renderer.project(ship.x, ship.y, 1), 'an airborne hull leaves its shadow on the water');
});

test('ordinary interaction renders no object footprint squares or reach circles', t => {
  const { renderer, browser, match, player } = fixture(t, { useWorker: false }), paths = [];
  browser.context.beginPath = () => paths.push('path');
  renderer.drawInteraction({ ...match.ships[0], heave: 3.5 }, player);
  assert.deepEqual(paths, []);
});

test('stowed anchors follow hull heave while deployed anchors keep their world depth', t => {
  const { renderer, match } = fixture(t, { useWorker: false }), ship = match.ships[0], draws = [];
  renderer.painter.draw = (...args) => draws.push({ x: args[3], y: args[4] });
  renderer.drawAnchors({ ...ship, heave: 0 }, 0);
  const resting = draws.splice(0);
  renderer.drawAnchors({ ...ship, heave: 3.5 }, 0);
  const shift = renderer.project(0, 0, 3.5), origin = renderer.project(0, 0);
  assert.ok(resting.length > 0);
  for (let i = 0; i < resting.length; i++) {
    assert.ok(Math.abs(draws[i].x - resting[i].x - (shift.x - origin.x)) < 1e-6);
    assert.ok(Math.abs(draws[i].y - resting[i].y - (shift.y - origin.y)) < 1e-6);
  }
  renderer.state.anchors = [{ shipId: ship.id, partId: ship.fittings.anchors[0].id, phase: 'holding', position: { x: ship.x, y: ship.y, z: -8 }, tension: 1 }];
  draws.length = 0; renderer.drawAnchors({ ...ship, heave: 3.5 }, 0);
  assert.deepEqual(draws[0], renderer.project(ship.x, ship.y, -8));
});

test('camera clamps natural zoom, follows tightly, and Follow Player restores 1x', t => {
  const { renderer } = fixture(t, { useWorker: false }); renderer.painter.draw = () => {};
  renderer.frame(renderer.received);
  const initial = renderer.camera.x;
  assert.equal(renderer.zoom, 1);
  renderer.pan.x = 10; renderer.zoom = .2;
  for (let n = 1; n <= 12; n++) renderer.frame(renderer.received + n * 1000 / 60, 1 / 60);
  assert.ok(renderer.camera.x - initial > 9.7);
  assert.equal(renderer.zoom, 1 / 1.2);
  assert.ok(Math.abs(renderer.camera.zoom - 1 / 1.2) < .015);
  renderer.zoom = 5;
  for (let n = 13; n <= 30; n++) renderer.frame(renderer.received + n * 1000 / 60, 1 / 60);
  assert.equal(renderer.zoom, 1 / .6);
  assert.ok(Math.abs(renderer.camera.zoom - 1 / .6) < .015);
  renderer.overview = true; renderer.followPlayer();
  assert.equal(renderer.overview, false); assert.equal(renderer.zoom, 1);
  assert.deepEqual(renderer.pan, { x: 0, y: 0 });
});

test('screen lighting reuses its raster until the viewport changes', t => {
  const { renderer, browser } = fixture(t, { useWorker: false }); renderer.painter.draw = () => {};
  renderer.frame(renderer.received);
  const light = renderer.lightOverlay, vignette = renderer.vignetteOverlay, count = browser.stats.canvases;
  for (let n = 1; n <= 10; n++) renderer.frame(renderer.received + n * 16);
  assert.equal(renderer.lightOverlay, light); assert.equal(renderer.vignetteOverlay, vignette);
  assert.equal(browser.stats.canvases, count);
  renderer.resize(); renderer.frame(renderer.received + 180);
  assert.notEqual(renderer.lightOverlay, light); assert.notEqual(renderer.vignetteOverlay, vignette);
});

test('offscreen models do no raster work, while partially visible models still draw', t => {
  const { renderer, browser } = fixture(t), { painter, ctx } = renderer;
  painter.viewport = { ctx, width: 1280, height: 800 };
  painter.draw(ctx, 'caravel-bow', 10.73, -10000, 100, 1);
  assert.equal(painter.renders, 0); assert.equal(browser.stats.uploads, 0);
  painter.draw(ctx, 'caravel-bow', 10.73, 0, 100, 1);
  assert.equal(painter.renders, 1);
  painter.draw(ctx, 'caravel-bow', 10.73, 0, 100, 1);
  assert.equal(painter.renders, 1, 'identical angles reuse a raster');
  painter.draw(ctx, 'caravel-bow', 10, 0, 100, 1);
  assert.equal(painter.renders, 2, 'fractional headings must remain distinct');
});

test('continuous rotation has bounded canvas allocations and the ocean chart needs no model rasters', t => {
  const { renderer, browser } = fixture(t), { painter, ctx } = renderer;
  for (let angle = 0; angle < 240; angle++) painter.draw(ctx, 'repair-chest', angle + .37, 300, 300, 1);
  const model=painter.models.get('repair-chest').model,capacity=Math.min(192,Math.floor(32*1024*1024/(model.width*model.height*4)));
  assert.equal(painter.cache.size,capacity);assert.ok(painter.cacheBytes<=32*1024*1024);
  assert.equal(browser.stats.canvases,capacity+1,'only the target and byte-budgeted recycled canvases are allocated without browser image loading');
  const count = painter.renders; renderer.overview = true;
  renderer.frame(renderer.received + 34);
  assert.equal(painter.renders, count);
});

function useWorker(t, worker) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: worker });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'Worker', previous); else delete globalThis.Worker; });
}

test('slow worker rendering keeps only the latest angle per part and recovers from worker failure', t => {
  let worker;
  useWorker(t, class { constructor() { worker = this; this.messages = []; } postMessage(data) { this.messages.push(data); } terminate() { this.terminated = true; } });
  const { renderer } = fixture(t,{useWorker:true}), { painter, ctx } = renderer;
  const draw = angle => painter.draw(ctx, 'caravel-bow', angle, 300, 300, 1, 1, 'bow');
  draw(10.73); painter.flush();
  worker.onmessage({ data: { ready: true } });
  assert.equal(painter.busy, true, 'initialization must not clear an in-flight render batch');
  for (let angle = 20; angle < 200; angle++) { draw(angle + .37); painter.flush(); }
  assert.equal(painter.renders, 0, 'the UI thread must not rasterize while the worker is busy');
  assert.equal(worker.messages.length, 2, 'only initialization and one render batch may be in flight');
  assert.equal(painter.pending.size, 1, 'obsolete headings cannot build an unbounded queue');
  const [job] = worker.messages[1].jobs;
  worker.onmessage({ data: { images: [{ ...job, ...renderShipSurface(painter.models.get(job.kind), job.angle) }] } });
  draw(199.37); assert.equal(painter.renders, 1, 'use the completed image while the next angle is pending');
  painter.flush(); assert.equal(worker.messages[2].jobs[0].angle, 199.37);
  worker.onerror(); assert.equal(worker.terminated, true);
  draw(200.37); assert.equal(painter.renders, 1, 'worker failure retains the completed frame instead of blocking drawing');
  painter.flush();assert.equal(painter.renders,2,'budgeted CPU rendering remains available after worker failure');
});

test('the actual module worker returns the same exact-angle pixels and is terminated on disposal', async t => {
  useWorker(t, BrowserWorker);
  const { renderer } = fixture(t,{useWorker:true}), { painter, ctx } = renderer;
  let returned;
  const response = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('worker failed to return pixels')), 3000); t.after(() => clearTimeout(timeout));
    const receive = painter.worker.onmessage;
    painter.worker.onmessage = event => { receive(event); if (event.data.images) { returned = event.data.images[0]; resolve(); } };
  });
  painter.draw(ctx, 'caravel-bow', 10.73, 300, 300, 1); painter.flush();
  await response;
  const compiled=compileNavalSurface(navalSurfaceModel('caravel-bow',painter.models.get('caravel-bow').model));
  const expected = renderShipSurface(compiled, 10.73);
  assert.deepEqual(returned.contour,navalOutlineRaster(expected,compiled).contour);
  assert.deepEqual(returned.pixels, expected.pixels);
  assert.equal(painter.renders, 1); assert.equal(painter.busy, false);
  renderer.dispose(); assert.equal(painter.worker, null); assert.equal(painter.cache.size, 0);
});

test('worker construction failure preserves synchronous rendering', t => {
  useWorker(t, class { constructor() { throw Error('workers blocked'); } });
  const { renderer } = fixture(t,{useWorker:true});
  renderer.frame(renderer.received + 34);
  assert.equal(renderer.painter.worker, null);
  assert.ok(renderer.painter.renders > 0);
});

test('sinking keeps the complete model at full scale and uses physical depth with pitch and roll', () => {
  let previousSink = 0;
  for (let sinking = 0; sinking <= 9; sinking += .25) {
    const visual = sinkingVisual({ phase: 'sinking', sinking });
    assert.equal(visual.scale, 1); assert.equal(visual.opacity, 1);
    assert.ok(visual.sink <= previousSink); previousSink = visual.sink;
    assert.ok(Number.isFinite(visual.pitch) && Number.isFinite(visual.roll));
  }
  assert.ok(previousSink < -8);
  const sailing = sinkingVisual({ phase: 'sailing' });
  assert.equal(sailing.scale, 1); assert.equal(sailing.sink, 0); assert.equal(sailing.roll, 0); assert.equal(sailing.pitch, 0);
});

test('floating crew bob at the surface independently of the ship and do not shrink or fade with it', t => {
  const { renderer, match, player } = fixture(t);
  renderer.wrecks.draw = () => {};
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  const ship = match.ships[0]; match.score.coral = 2; match.damage(ship, ship.hp, 'coral');
  const body = { ...player.water }, calls = [];
  renderer.outfitPainter.draw = (ctx, actor, x, y, scale, now, opacity) => { if (actor.id === player.id) calls.push({ scale, opacity }); };
  const draw = () => { renderer.update(match.snapshot(), player.id); renderer.frame(renderer.received + 34); };
  draw(); const initial = calls.at(-1);
  ship.x += 50; ship.heading += 1; // The detached body must not be transformed with its old vessel.
  for (let n = 0; n < 90; n++) match.step(.1);
  draw(); const final = calls.at(-1), world = renderer.crewPosition(match.snapshot().crew.find(c => c.id === player.id), renderer.viewShips[0], 1);
  assert.equal(initial.scale, final.scale); assert.equal(final.opacity, 1);
  assert.equal(renderer.viewShips[0].visualScale, 1);
  assert.ok(renderer.viewShips[0].visualSink < -8);
  assert.equal(world.x, body.x); assert.equal(world.y, body.y); assert.equal(world.z, 0);
  const poses = [0, 200, 500, 900].map(now => waterPose(player, now));
  assert.ok(poses.every(p => p.z >= 0 && p.z <= .16)); assert.notEqual(poses[0].z, poses[1].z);
});

test('sinking uses the complete mesh without detached sprite fittings, supports Canvas fallback and releases its cache', t => {
  const { renderer, match, player } = fixture(t, { useWorker: false });
  match.ships[1].x = 700; match.ships[1].y = 450;
  const ship = match.ships[0]; match.score.coral = 2; match.damage(ship, ship.hp, 'coral'); ship.sinking = 2.5;
  let spriteDraws = 0; renderer.painter.draw = (...args) => { if (String(args[7]).includes('azure')) spriteDraws++; };
  renderer.update(match.snapshot(), player.id); renderer.frame(renderer.received + 34);
  const geometry = renderer.wrecks.cache.get(ship.id).geometry;
  assert.ok(geometry.kinds.includes('cannon-small') && geometry.kinds.includes('anchor-body'));
  assert.equal(spriteDraws, 0); assert.ok(renderer.wrecks.lastPlacement.z < 0);
  assert.equal(renderer.wrecks.gpu, null, 'the stub canvas exercises the portable fallback');
  renderer.dispose(); assert.equal(renderer.wrecks.cache.size, 0);
});
