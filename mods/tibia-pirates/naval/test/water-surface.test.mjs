import test from 'node:test';
import assert from 'node:assert/strict';
import { WaterMotion, WaterSurface, WATER_LAYERS } from '../src/water-surface.mjs';
import { installCanvas } from './helpers/canvas.mjs';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('noise travels at actual current speed and direction at both 30 and 60 fps', () => {
  for (const fps of [30, 60]) for (const current of [{ x: -.3, y: .4 }, { x: .2, y: -.1 }, { x: 0, y: 0 }]) {
    const motion = new WaterMotion(); motion.advance(100, current);
    for (let frame = 1; frame <= fps * 5; frame++) motion.advance(100 + frame / fps, current);
    close(motion.offset.x, current.x * 5); close(motion.offset.y, current.y * 5);
  }
});

test('noise follows changing current, freezes with simulation time and resets on a new match', () => {
  const motion = new WaterMotion();
  motion.advance(0, { x: .4, y: -.2 }); motion.advance(2, { x: -.4, y: .2 });
  close(motion.offset.x, 0); close(motion.offset.y, 0);
  motion.advance(4, { x: -.4, y: .2 });
  close(motion.offset.x, -.8); close(motion.offset.y, .4);
  const before = { ...motion.offset };
  for (let i = 0; i < 120; i++) motion.advance(4, { x: -.4, y: .2 });
  assert.deepEqual(motion.offset, before);
  motion.advance(0, { x: .1, y: .2 }); assert.deepEqual(motion.offset, { x: 0, y: 0 });
});

test('projected northward current moves up at metres-to-pixels scale; camera changes add no drift', t => {
  installCanvas(t);
  const water = new WaterSurface(); t.after(() => water.dispose());
  const transforms = []; let patterns = 0;
  const ctx = { save() {}, restore() {}, fillRect() {},
    createPattern() { patterns++; return { setTransform(matrix) { transforms.push(matrix); } }; } };
  water.layers = [{ ...WATER_LAYERS.find(layer => layer.id === 'noise'), tile: { width: 256, height: 256 }, patterns: new WeakMap() }];
  const view = { width: 1280, height: 800, unit: 26, camera: { x: 0, y: 0, zoom: 1, offsetY: 0 }, current: { x: .4, y: .8 } };
  water.draw(ctx, { ...view, time: 0 }); water.draw(ctx, { ...view, time: 2 });
  close(transforms[1].e - transforms[0].e, .4 * 2 * 26); close(transforms[1].f - transforms[0].f, -.8 * 2 * 26);
  const before = { ...water.motion.offset };
  water.draw(ctx, { ...view, time: 2, camera: { x: 50, y: 10, zoom: 2, offsetY: -40 } });
  assert.deepEqual(water.motion.offset, before); close(transforms[2].a, transforms[1].a * 2);
  assert.equal(patterns, 1, 'patterns are cached across frames and zoom changes');
});

test('renderer passes background current and shared effects separately, without advecting waves twice', t => {
  const browser = installCanvas(t), match = new ShipWarsMatch({ seed: 12345 }), player = match.join('water');
  const renderer = new ShipWarsRenderer(browser.makeCanvas(), {}, { outfitPainter: { draw() {} }, useWorker: false });
  t.after(() => renderer.dispose());
  let drawn,draws=0;
  renderer.water.draw = (ctx, view) => { drawn = view;draws++; };
  const first = match.snapshot(), own = first.ships.find(ship => ship.team === player.team);
  renderer.update(first, player.id, 0); renderer.frame(0);
  assert.deepEqual(drawn.current, own.ambientCurrent); assert.equal(drawn.time, first.time);
  assert.deepEqual(drawn.oceanEffects, first.oceanEffects);
  match.step(1 / 30); const next = match.snapshot(), nextOwn = next.ships.find(ship => ship.id === own.id);
  renderer.update(next, player.id, 1000 / 30); renderer.frame(50);
  close(drawn.time, (first.time + next.time) / 2);
  close(drawn.current.x, (own.ambientCurrent.x + nextOwn.ambientCurrent.x) / 2);
  close(drawn.current.y, (own.ambientCurrent.y + nextOwn.ambientCurrent.y) / 2);
  const beforeMap=draws;renderer.overview=true;renderer.frame(60);assert.equal(draws,beforeMap,'pixel map must not render the water surface');
});

test('three noise scales have distinct, slow movement while the finest follows current', () => {
  const [screen, clouds, noise] = WATER_LAYERS;
  assert.ok(WATER_LAYERS.every(layer => layer.file === 'noiseTexture.png'));
  assert.deepEqual(WATER_LAYERS.map(layer => layer.metres), [45.8, 16, 8]);
  for (const layer of [screen, clouds]) assert.ok(Math.hypot(layer.velocity.x, layer.velocity.y) < .02);
  assert.ok(screen.velocity.x * clouds.velocity.x + screen.velocity.y * clouds.velocity.y < 0);
  assert.equal(noise.velocity, undefined);
  assert.equal(new Set(WATER_LAYERS.map(layer => layer.opacity)).size, 3);
});

test('buffered water blends a quarter of the pixels without changing world current speed', t => {
  const browser = installCanvas(t), water = new WaterSurface(); t.after(() => water.dispose());
  const transforms = [], copies = [];
  browser.context.createPattern = () => ({ setTransform(matrix) { transforms.push(matrix); } });
  const target = { drawImage: (...args) => copies.push(args) };
  water.layers = [{ ...WATER_LAYERS.find(layer => layer.id === 'noise'), tile: { width: 256, height: 256 }, patterns: new WeakMap() }];
  const view = { width: 1280, height: 800, unit: 26, camera: { x: 0, y: 0, zoom: 1, offsetY: 0 }, current: { x: .4, y: .8 } };
  water.paint(target, { ...view, time: 0 }); water.paint(target, { ...view, time: 2 });
  assert.equal(water.surface.canvas.width * water.surface.canvas.height, 1280 * 800 / 4);
  close((transforms[1].e - transforms[0].e) / .5, .4 * 2 * 26); close((transforms[1].f - transforms[0].f) / .5, -.8 * 2 * 26);
  assert.deepEqual(copies.at(-1).slice(1), [0, 0, 1280, 800]);
  const before = { ...water.motion.offset }; water.paint(target, { ...view, time: 2 }, 1);
  assert.deepEqual(water.motion.offset, before, 'changing texture quality cannot change the simulated current');
});

test('reflections reuse a 16 Hz mask, freeze with match time and redraw when panning while paused', t => {
  installCanvas(t); const water = new WaterSurface({ useWorker: false }); t.after(() => water.dispose());
  water.noise = { width: 2, height: 2, values: new Float32Array([.3, .8, .9, .4]) };
  const target = { save() {}, restore() {}, drawImage() {} }, view = { width: 160, height: 100, unit: 26,
    camera: { x: 0, y: 0, zoom: 1, offsetY: 0 }, current: { x: 0, y: 0 } };
  let uploads = 0; const upload = water.uploadReflection.bind(water); water.uploadReflection = data => { uploads++; upload(data); };
  water.paint(target, { ...view, time: 0 }); water.paint(target, { ...view, time: 1 / 60 }); water.paint(target, { ...view, time: 2 / 60 });
  assert.equal(uploads, 1); water.paint(target, { ...view, time: 1 / 16 }); assert.equal(uploads, 2);
  const frozen = water.mask.view.time; water.paint(target, { ...view, time: 1 / 16 }); assert.equal(uploads, 2);
  water.paint(target, { ...view, time: 1 / 16, camera: { ...view.camera, x: 100 } });
  assert.equal(uploads, 3); assert.equal(water.mask.view.time, frozen);
});

test('rotated stretched shades map world points to editor texture coordinates and fill the viewport', t => {
  const browser = installCanvas(t), water = new WaterSurface(); t.after(() => water.dispose());
  const matrices = [], fills = [];
  browser.context.createPattern = () => ({ setTransform(matrix) { matrices.push(matrix); } });
  browser.context.fillRect = (...args) => fills.push(args);
  const layer = { ...WATER_LAYERS[0], offset: { x: .3, y: -.2 }, tile: { width: 256, height: 128 }, patterns: new WeakMap() };
  water.layers = [layer];
  const view = { width: 640, height: 360, unit: 26, camera: { x: 367, y: 253, zoom: 1.5, offsetY: -12 }, time: 853.371, current: { x: .2, y: .1 } };
  water.draw(browser.context, view);
  const m = matrices[0], determinant = m.a * m.d - m.b * m.c;
  // Inverse-transform several screen points, then compare with the editor's
  // independent world -> rotated noise UV mapping, including non-square tiles.
  for (const [x, y] of [[0, 0], [640, 360], [123, 87]]) {
    const u = view.unit * view.camera.zoom, wx = view.camera.x + (x - view.width / 2) / u;
    const wy = view.camera.y - (y - view.height * .53 - view.camera.offsetY) / u;
    const px = wx - layer.velocity.x * view.time, py = -wy + layer.velocity.y * view.time;
    const expectedX = (px * Math.cos(layer.rotation) + py * Math.sin(layer.rotation)) / (layer.metres * layer.stretch.x) + layer.offset.x;
    const expectedY = (-px * Math.sin(layer.rotation) + py * Math.cos(layer.rotation)) / (layer.metres * layer.stretch.y) + layer.offset.y;
    close((m.d * (x - m.e) - m.c * (y - m.f)) / determinant / layer.tile.width, expectedX);
    close((-m.b * (x - m.e) + m.a * (y - m.f)) / determinant / layer.tile.height, expectedY);
  }
  assert.deepEqual(fills, [[0, 0, 640, 360], [0, 0, 640, 360]], 'base and rotated layer cover all corners');
});
