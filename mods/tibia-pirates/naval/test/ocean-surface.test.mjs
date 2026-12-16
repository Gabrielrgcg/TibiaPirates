import test from 'node:test';
import assert from 'node:assert/strict';
import { OCEAN_EFFECTS, SEA_STATES, oceanFlowFrames, warpOceanPoint } from '../src/ocean-effects.mjs';
import { renderWaveLighting } from '../src/wave-lighting.mjs';
import { oceanMesh, OceanSurface } from '../src/ocean-surface.mjs';
import { OceanMesh } from '../src/ocean-mesh.mjs';
import { WaterSurface, WATER_LAYERS } from '../src/water-surface.mjs';
import { installCanvas } from './helpers/canvas.mjs';

const view = { width: 1280, height: 800, unit: 26, camera: { x: 510, y: 330, zoom: .25, offsetY: -18 },
  time: 7.4, current: { x: .2, y: -.1 }, oceanEffects: OCEAN_EFFECTS };

test('water resolution reduces fallback pixels without changing deformation or world sampling',t=>{
 const browser=installCanvas(t),ocean=new OceanSurface(),sources=[];t.after(()=>ocean.dispose());
 const original=structuredClone(view);
 ocean.paint(browser.context,view,(_,source)=>sources.push(source),.5);
 const meshes=structuredClone(ocean.geometry.meshes),width=ocean.canvas.width,height=ocean.canvas.height;
 ocean.paint(browser.context,{...view,waterResolutionScale:.5},(_,source)=>sources.push(source),.5);
 assert.deepEqual(ocean.geometry.meshes,meshes);assert.deepEqual(view,original);
 assert.equal(sources[1].unit,sources[0].unit*.5);
 assert.ok(ocean.canvas.width<=width*.5+32);assert.ok(ocean.canvas.height<=height*.5+32);
});

test('flat Canvas water also scales its target independently of the visible scene',t=>{
 const browser=installCanvas(t),water=new WaterSurface({useWorker:false}),sources=[];t.after(()=>water.dispose());
 water.draw=(_,source)=>sources.push(source);
 const scene={...view,width:1440,height:1000,oceanEffects:{waves:[],vortex:null}};
 water.paint(browser.context,scene);assert.equal(water.surface.canvas.width,720);assert.equal(water.surface.canvas.height,500);
 water.paint(browser.context,{...scene,waterResolutionScale:.5});
 assert.equal(water.surface.canvas.width,360);assert.equal(water.surface.canvas.height,250);
 assert.equal(sources[1].unit,sources[0].unit*.5);assert.deepEqual(scene.camera,view.camera);
});

test('inverse mesh covers every screen edge with finite source coordinates and bounded work', () => {
  for (const width of [390, 1280, 7680]) {
    const mesh = oceanMesh({ ...view, width }, 5);
    assert.ok(mesh.columns <= 28 && mesh.rows <= 18);
    assert.deepEqual([mesh.points[0].x, mesh.points[0].y], [0, 0]);
    assert.deepEqual([mesh.points.at(-1).x, mesh.points.at(-1).y], [width, view.height]);
    assert.ok(mesh.points.every(point => Object.values(point).every(Number.isFinite)));
    const accelerated = oceanMesh({ ...view, width }, 5, true);
    assert.ok(accelerated.columns <= 64 && accelerated.rows <= 48);
    assert.ok(accelerated.points.every(point => Object.values(point).every(Number.isFinite)));
  }
});

test('the same world point has identical warping after panning or zooming the camera', () => {
  const origin = { x: 510, y: 330 }, original = warpOceanPoint(origin, view.time, OCEAN_EFFECTS, 3);
  for (const zoom of [.1, 1, 3]) {
    const cameraView = { ...view, width: 432, height: 432, camera: { ...view.camera, zoom, offsetY: -12.96 } };
    // The centre grid vertex is exactly at the world centre (53% anchor minus 3% offset).
    const mesh = oceanMesh(cameraView, 3), point = mesh.points[3 * 7 + 3];
    const u = cameraView.unit * zoom;
    assert.ok(Math.abs(origin.x + (point.sx - 216) / u - original.x) < 1e-8);
    assert.ok(Math.abs(origin.y - (point.sy - 216) / u - original.y) < 1e-8);
  }
});

test('looping flow hides both texture-coordinate resets, including long matches', () => {
  const point = { x: 540, y: 350 };
  const value = time => {
    const frames = oceanFlowFrames(time), weight = frames[1].opacity;
    const sample = frame => { const p = warpOceanPoint(point, time, OCEAN_EFFECTS, frame.age); return Math.sin(p.x / 8) * Math.cos(p.y / 7); };
    return sample(frames[0]) * (1 - weight) + sample(frames[1]) * weight;
  };
  for (const time of [4, 8, 480, 600]) assert.ok(Math.abs(value(time - 1e-6) - value(time + 1e-6)) < 1e-5);
});

test('all shades and the reflection mask are composited before either deformation pass', t => {
  const browser = installCanvas(t), water = new WaterSurface({ useWorker: false }); t.after(() => water.dispose());
  water.layers = WATER_LAYERS.map(layer => ({ ...layer, tile: { width: 256, height: 256 }, patterns: new WeakMap() }));
  let layerFills = 0, reflections = 0, warpedImages = 0;
  browser.context.fillRect = () => { layerFills++; };
  browser.context.drawImage = () => { warpedImages++; };
  water.paintReflections = () => { reflections++; };
  water.paint(browser.context, view);
  assert.equal(layerFills, 4, 'base and all three blue layers share one source');
  assert.equal(reflections, 1, 'reflections enter that same source');
  assert.ok(warpedImages > 0);
  assert.ok(water.ocean.canvas.width <= 1056 && water.ocean.canvas.height <= 768);
  const allocated = browser.stats.canvases;
  water.paint(browser.context, { ...view, time: view.time + .03 });
  assert.equal(browser.stats.canvases, allocated, 'source canvases are reused');
  water.dispose(); assert.equal(water.ocean.canvas, null);
});

test('a paused ocean repeats the same mesh and source view, with independent wave/vortex switches', t => {
  const browser = installCanvas(t), ocean = new OceanSurface(); t.after(() => ocean.dispose());
  const sources = [];
  const paintSource = (ctx, source) => sources.push(source);
  ocean.paint(browser.context, view, paintSource, .5); ocean.paint(browser.context, view, paintSource, .5);
  assert.deepEqual(sources[0], sources[1]);
  for (const effects of [{ waves: [], vortex: OCEAN_EFFECTS.vortex }, { waves: OCEAN_EFFECTS.waves, vortex: null }]) {
    ocean.paint(browser.context, { ...view, oceanEffects: effects }, paintSource, .5);
    assert.ok(sources.at(-1).width > 0);
  }
});

test('combined wave lighting is transparent in calm seas and deterministic while paused', () => {
  const maskView = { ...view, width: 48, height: 32, unit: 2, camera: { ...view.camera, zoom: 1 } };
  const calm = renderWaveLighting({ ...maskView, oceanEffects: { waves: [], vortex: null } });
  assert.ok(calm.every((value, index) => index % 4 !== 3 || value === 0));
  const storm = { ...maskView, oceanEffects: { waves: SEA_STATES.storm.waves, weather: { foam: 2.4 } } };
  const first = renderWaveLighting(storm);
  assert.deepEqual(first, renderWaveLighting(storm));
  assert.notDeepEqual(first, renderWaveLighting({ ...storm, time: storm.time + 1 }));
  assert.ok(first.some((value, index) => index % 4 === 3 && value > 0));
});

test('wave-lighting masks are reused within a 12 Hz interval and released on disposal', t => {
  const browser = installCanvas(t), ocean = new OceanSurface(); t.after(() => ocean.dispose());
  ocean.paintWaves(browser.context, view);
  const uploads = browser.stats.uploads;
  ocean.paintWaves(browser.context, view); ocean.paintWaves(browser.context, { ...view, time: view.time + .01 });
  assert.equal(browser.stats.uploads, uploads);
  assert.ok(ocean.waveMask.canvas.width <= 128 && ocean.waveMask.canvas.height <= 96);
  ocean.paintWaves(browser.context, { ...view, time: view.time + .1 });
  assert.equal(browser.stats.uploads, uploads + 1);
  ocean.dispose(); assert.equal(ocean.waveMask, null);
});

test('accelerated water reuses GPU storage and stops using a lost context', t => {
  const browser = installCanvas(t), calls = { textureStorage: 0, textureUpdate: 0, bufferStorage: 0, draws: 0 };
  let lost = false;
  const gl = new Proxy({ VERSION: 1, getParameter: () => 'WebGL 1', isContextLost: () => lost,
    getShaderParameter: () => true, getProgramParameter: () => true,
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}), createTexture: () => ({}),
    texImage2D: () => { calls.textureStorage++; }, texSubImage2D: () => { calls.textureUpdate++; },
    bufferData: () => { calls.bufferStorage++; }, drawElements: () => { calls.draws++; },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  document.createElement = () => ({ width: 0, height: 0, getContext: () => gl, addEventListener() {} });
  const renderer = new OceanMesh(); t.after(() => renderer.dispose()); assert.equal(renderer.ready, true);
  const mesh = oceanMesh(view, 3, true), source = { width: 640, height: 416 };
  const paint = () => renderer.paint(browser.context, source, [mesh], [{ opacity: 1 }], { x: 0, y: 0 }, .5, view);
  paint(); paint();
  assert.deepEqual(calls, { textureStorage: 1, textureUpdate: 1, bufferStorage: 2, draws: 2 });
  lost = true; assert.equal(renderer.ready, false);
});

test('retained water material skips source repaint, uploads only changed masks and releases textures', t => {
  const browser = installCanvas(t), calls = { uploads: 0, deletes: 0 };
  let lost = false;
  const gl = new Proxy({ VERSION: 1, getParameter: () => 'WebGL 1', isContextLost: () => lost,
    getShaderParameter: () => true, getProgramParameter: () => true,
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}), createTexture: () => ({}),
    texImage2D: () => calls.uploads++, texSubImage2D: () => calls.uploads++, deleteTexture: () => calls.deletes++,
  }, { get: (target, key) => target[key] ?? (() => {}) });
  document.createElement = () => ({ width: 0, height: 0, getContext: kind => kind === 'webgl' ? gl : browser.context, addEventListener() {} });
  const ocean = new OceanSurface(), water = new WaterSurface({ useWorker: false });
  t.after(() => { ocean.dispose(); water.dispose(); });
  water.layers = WATER_LAYERS.map(layer => ({ ...layer, tile: { width: 256, height: 256 }, patterns: new WeakMap() }));
  water.mask = { canvas: { width: 128, height: 96 }, view, revision: 1 };
  let sourcePaints = 0;
  const paint = () => ocean.paint(browser.context, view, () => sourcePaints++, .5, water);
  paint(); paint();
  assert.equal(sourcePaints, 0, 'retained GPU textures replace the per-frame Canvas source');
  assert.equal(calls.uploads, 5, 'three immutable layers and bounded reflection/wave masks');
  water.mask.revision++; paint(); assert.equal(calls.uploads, 6);
  lost = true; paint(); assert.equal(sourcePaints, 1, 'lost context uses the existing Canvas path');
  ocean.dispose(); assert.equal(calls.deletes, 6, 'source texture plus all five material textures');
});
