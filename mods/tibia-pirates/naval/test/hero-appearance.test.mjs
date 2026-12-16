import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PIRATE_HEROES as HEROES } from '../src/heroes.mjs';
import { HeroModelLibrary, HERO_MODELS, MODEL_WORLD_SCALE, nativeOuterOutline, HeroAnimator } from '../src/hero-models.mjs';
import { HeroAppearancePainter, heroP45Camera, HERO_RASTER } from '../src/hero-appearance.mjs';
import {watchModelEdits} from '../src/model-edit-watch.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import { installCanvas } from './helpers/canvas.mjs';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import {NativeAtlas} from '../src/native-atlas.mjs';

const localAsset = async url => {
  const bytes = await readFile(url);
  return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
};

test('a reassigned atlas slot recaptures its returning actor at identical camera coordinates',async t=>{
 installCanvas(t);const library=new HeroModelLibrary({fetchImpl:localAsset});await library.prepare('corsair');await library.prepare('cutthroat');let draws=0,active=null;
 const renderer={domElement:{addEventListener(){},removeEventListener(){}},setPixelRatio(){},setSize(){},setClearColor(){},getRenderTarget:()=>active,setRenderTarget:t=>active=t,clear(){},render(){draws++;},readRenderTargetPixels(){assert.fail('GPU capture must not read back');},dispose(){},forceContextLoss(){}};
 const painter=new HeroAppearancePainter(library,{renderer}),atlas=new NativeAtlas(128);t.after(()=>{painter.dispose();atlas.dispose();});
 const a={id:'a',heroId:'corsair'},b={id:'b',heroId:'cutthroat'},camera=new THREE.PerspectiveCamera(70,1,.025,45);camera.position.set(0,2,4);camera.lookAt(0,0,0);camera.updateMatrixWorld();painter.beginFrame([a,b],0,'watch');
 const capture=actor=>{atlas.begin([actor.id]);assert(painter.perspectiveTile(actor,0,camera,{x:0,y:0,z:0},512,512,()=>({renderer,target:atlas.target,region:atlas.region(actor.id)})));};
 capture(a);const target=atlas.target,slot=atlas.region(a.id);capture(a);assert.equal(draws,1,'unchanged ownership reuses the cached capture');capture(b);assert.equal(draws,2);capture(a);
 assert.equal(atlas.target,target);assert.equal(atlas.region(a.id).x,slot.x);assert.equal(atlas.region(a.id).y,slot.y);assert.equal(draws,3,'the slot contains another model, so the returning actor must redraw even when its pose and camera are unchanged');
});

test('revised heroes retain neutral mirrored anatomy and return to their exact bind pose after movement', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  for (const hero of HEROES) {
    await library.prepare(hero.id); const instance = library.create(hero.id);
    try {
      instance.root.updateMatrixWorld(true);
      for (const part of ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase']) {
        const left = instance.scene.getObjectByName('Left' + part).getWorldPosition(new THREE.Vector3());
        const right = instance.scene.getObjectByName('Right' + part).getWorldPosition(new THREE.Vector3());
        assert.ok(Math.abs(left.x + right.x) < 1e-6 && Math.abs(left.y - right.y) < 1e-6 && Math.abs(left.z - right.z) < 1e-6, `${hero.id}: neutral ${part}`);
      }
      const rest = instance.mesh.skeleton.bones.map(b => b.matrixWorld.clone());
      instance.update({ heroId: hero.id, moving: true }, 0);
      instance.update({ heroId: hero.id, moving: true, running: true }, 350);
      instance.update({ heroId: hero.id, jumping: true }, 600);
      instance.update({ heroId: hero.id }, 3000);
      assert.equal(instance.animator.clip, null);
      assert.ok(instance.mesh.skeleton.bones.every((b, i) => b.matrixWorld.elements.every((v, n) => Math.abs(v - rest[i].elements[n]) < 1e-7)), hero.id + ' neutral restore');
    } finally { instance.dispose(); }
  }
});

test('Corsair keeps lowered blades and Quartermaster raised blades, bound to their respective hands', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  for (const id of ['corsair', 'quartermaster']) {
    const asset = await library.prepare(id), geometry = asset.mesh.geometry;
    for (const hand of ['LeftHand', 'RightHand']) {
      const center = name => {
        const part = geometry.userData.parts.find(p => p.name === name && p.bone === hand);
        assert.ok(part, id + ': ' + hand + ' ' + name);
        const box = new THREE.Box3(), point = new THREE.Vector3();
        for (let v = part.start; v < part.start + part.count; v++) {
          box.expandByPoint(point.fromBufferAttribute(geometry.attributes.position, v));
          assert.equal(asset.mesh.skeleton.bones[geometry.attributes.skinIndex.getX(v)].name, hand);
          assert.equal(geometry.attributes.skinWeight.getX(v), 1);
        }
        return box.getCenter(new THREE.Vector3());
      };
      const grip = center('Leather blade grip'), blade = center('Broad silver blade');
      assert.ok(id === 'corsair' ? blade.y < grip.y : blade.y > grip.y, id + ': original reference sword direction');
    }
  }
});

test('all five runtime GLBs map exactly, retain 24 bones and the three supplied clips', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  assert.equal(MODEL_WORLD_SCALE, 20 / 32);
  for (const hero of HEROES) {
    assert.equal(HERO_MODELS[hero.id], hero.id + '-rigged.glb');
    const asset = await library.prepare(hero.id);
    assert.deepEqual(asset.clips.map(c => c.name), ['Walk', 'Run', 'Jump']);
    assert.equal(asset.mesh.skeleton.bones.length, 24);
    assert.equal(asset.mesh.geometry.getAttribute('skinWeight').itemSize, 4);
    assert.equal(asset.mesh.geometry.groups.length, 0, 'one vertex-colored skinned draw');
    assert.equal(await library.prepare(hero.id), asset);
  }
});

test('actors share geometry/material but never bones, skeletons, mixers or action clocks', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  await library.prepare('corsair');
  const a = library.create('corsair'), b = library.create('corsair'); t.after(() => { a.dispose(); b.dispose(); });
  assert.equal(a.mesh.geometry, b.mesh.geometry); assert.equal(a.mesh.material, b.mesh.material);
  assert.notEqual(a.mesh.skeleton, b.mesh.skeleton);
  assert.notEqual(a.mesh.skeleton.bones[0], b.mesh.skeleton.bones[0]);
  a.update({ heroId: 'corsair', moving: true }, 0);
  a.update({ heroId: 'corsair', moving: true }, 500);
  b.update({ heroId: 'corsair', moving: true, running: true }, 500);
  assert.equal(a.animator.clip, 'Walk'); assert.equal(b.animator.clip, 'Run');
  assert.notEqual(a.animator.time, b.animator.time);
  const unchanged = b.mesh.skeleton.bones[10].quaternion.clone();
  a.update({ heroId: 'corsair', moving: true }, 800);
  assert.ok(b.mesh.skeleton.bones[10].quaternion.equals(unchanged));
});

test('movement switches clips and reference pose; hero speed changes playback without scale changes', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  await library.prepare('cutthroat'); const actor = library.create('cutthroat'); t.after(() => actor.dispose());
  const rest = actor.mesh.skeleton.bones.map(b => b.quaternion.clone()), scale = actor.root.scale.clone();
  actor.update({ heroId: 'cutthroat', moving: true }, 0);
  actor.update({ heroId: 'cutthroat', moving: true }, 500);
  assert.equal(actor.animator.rate, .8);
  actor.update({ heroId: 'cutthroat', moving: true, running: true }, 600);
  assert.equal(actor.animator.clip, 'Run');
  actor.update({ heroId: 'cutthroat', moving: false }, 700);
  assert.equal(actor.animator.clip, null);
  assert.ok(actor.mesh.skeleton.bones.every((b, i) => b.quaternion.angleTo(rest[i]) < 1e-7));
  assert.ok(actor.root.scale.equals(scale));
});

test('jump is edge-triggered, plays once, resumes movement and removes only duplicate vertical displacement', () => {
  const state = new HeroAnimator({ Walk: 1, Run: .6, Jump: 1.8 });
  state.update({ moving: true, jumping: true, jumpId: 1 }, 0);
  assert.equal(state.clip, 'Jump');
  state.update({ moving: true, jumping: true, jumpId: 1 }, 2000);
  assert.equal(state.clip, 'Walk');
  state.update({ moving: true, jumping: true, jumpId: 1 }, 2400);
  assert.equal(state.clip, 'Walk', 'held flag cannot replay jump');
  state.update({ moving: false, jumping: false }, 2500);
  state.update({ moving: false, jumping: true, jumpId: 2, lift: .5 }, 2600);
  assert.equal(state.clip, 'Jump'); assert.equal(state.externalHeight, true);
  state.update({ dead: true, jumping: true }, 2700);
  assert.equal(state.clip, null);
});

test('outline fills exterior neighbors only, preserves interior pixels and enclosed holes', () => {
  const W = 9, H = 9, rgba = new Uint8Array(W * H * 4);
  for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) if (x === 2 || x === 6 || y === 2 || y === 6) rgba.set([150, 70, 20, 255], (y * W + x) * 4);
  const outlined = nativeOuterOutline(rgba, W, H);
  assert.deepEqual([...outlined.slice((2 * W + 2) * 4, (2 * W + 2) * 4 + 4)], [150, 70, 20, 255]);
  assert.equal(outlined[(4 * W + 4) * 4 + 3], 0, 'enclosed hole stays unchanged');
  assert.deepEqual([...outlined.slice((1 * W + 2) * 4, (1 * W + 2) * 4 + 4)], [0, 0, 0, 255]);
  assert.equal(outlined[(0 * W + 2) * 4 + 3], 0, 'exactly one native pixel');
});

test('P45 model projection agrees with naval world projection at one shared native scale', () => {
  const camera = heroP45Camera(), half = HERO_RASTER.size / 2;
  for (const [x, y, z] of [[0, 0, 0], [1, 2, 3], [-2, 1, -.5]]) {
    const p = new THREE.Vector3(x, z, -y).project(camera);
    assert.ok(Math.abs((p.x + 1) * half - (HERO_RASTER.x + (x - z * .5) * 32)) < 1e-8);
    assert.ok(Math.abs((1 - p.y) * half - (HERO_RASTER.y - (y + z * .5) * 32)) < 1e-8);
  }
});

test('actor caches cull work, reuse reference rasters and clean independent rigs on hero change, removal and disposal', async t => {
  const browser = installCanvas(t), library = new HeroModelLibrary({ fetchImpl: localAsset });
  for (const h of HEROES) await library.prepare(h.id);
  let draws = 0, rendererDisposals = 0;
  const renderer = { domElement: { addEventListener() {}, removeEventListener() {} }, setPixelRatio() {}, setSize() {}, setClearColor() {}, setRenderTarget() {}, clear() {},
    render() { draws++; }, readRenderTargetPixels() {}, dispose() { rendererDisposals++; }, forceContextLoss() {} };
  const painter = new HeroAppearancePainter(library, { renderer }); t.after(() => painter.dispose());
  const a = { id: 'a', heroId: 'cutthroat', moving: false, deathTime: null }, b = { id: 'b', heroId: 'corsair', moving: true, deathTime: null };
  painter.beginFrame([a, b], 0, 'watch1'); painter.draw(browser.context, a, 100, 200, 1, 0);
  const first = painter.entries.get('a').instance;
  painter.beginFrame([a, b], 200, 'watch1'); painter.draw(browser.context, a, 100, 200, 1, 200);
  assert.equal(draws, 1, 'stationary reference pose does not rerasterize');
  painter.draw(browser.context, b, -999, -999, 1, 200);
  assert.equal(draws, 1, 'offscreen actors do not allocate rigs or rasterize');
  document.hidden = true; painter.draw(browser.context, b, 100, 200, 1, 200); assert.equal(draws, 1); document.hidden = false;
  painter.draw(browser.context, b, 100, 200, 1, 200); assert.equal(painter.entries.size, 2);
  a.heroId = 'quartermaster'; painter.draw(browser.context, a, 100, 200, 1, 200);
  assert.equal(first.disposed, true); assert.equal(painter.entries.get('a').instance.heroId, 'quartermaster');
  const removed = painter.entries.get('b').instance; painter.beginFrame([a], 300, 'watch1'); assert.equal(removed.disposed, true);
  const oldLife = painter.entries.get('a').instance; a.deathTime = 2; painter.draw(browser.context, a, 100, 200, 1, 300); assert.equal(oldLife.disposed, true);
  const oldWatch = painter.entries.get('a').instance; painter.beginFrame([a], 0, 'watch2'); assert.equal(oldWatch.disposed, true);
  painter.dispose(); painter.dispose(); assert.equal(rendererDisposals, 1); assert.equal(library.assets.size, 0);
  await assert.rejects(library.prepare('corsair'), /disposed/);
});

test('actual jump rig returns to reference and keeps supplied vertical motion only when physics has not supplied it', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose()); await library.prepare('marauder');
  const visual = library.create('marauder'), physical = library.create('marauder'); t.after(() => { visual.dispose(); physical.dispose(); });
  visual.update({ jumping: true, heroId: 'marauder' }, 0); physical.update({ jumping: true, lift: 1, heroId: 'marauder' }, 0);
  visual.update({ jumping: true, heroId: 'marauder' }, 500); physical.update({ jumping: true, lift: 1, heroId: 'marauder' }, 500);
  assert.notEqual(visual.hip.position.y, visual.hipY); assert.equal(physical.hip.position.y, physical.hipY);
  visual.update({ jumping: true, heroId: 'marauder' }, 10000); assert.equal(visual.animator.clip, null);
  assert.equal(visual.hip.position.y, visual.hipY);
  for (const state of [{ dead: true }, { water: {} }, { krakenMotion: { kind: 'carried' } }, { krakenMotion: { kind: 'thrown' } }]) {
    visual.update({ heroId: 'marauder', moving: true, ...state }, 11000); assert.equal(visual.animator.clip, null);
  }
});

test('both naval hosts serve exact local GLBs and all pinned loader dependencies', async () => {
  for (const create of [createShipWarsServer, options => createFishingServer({ dataPath: ':memory:', ...options })]) {
    const app = create({ pirateAssets: new URL('../assets/pirates/', import.meta.url) }), address = await app.listen(0), base = 'http://127.0.0.1:' + address.port;
    const prefix = create === createShipWarsServer ? '' : '/modules/naval';
    try {
      for (const hero of HEROES) {
        const response = await fetch(base + prefix + '/assets/pirates/' + HERO_MODELS[hero.id]);
        assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'model/gltf-binary');
        const bytes = new Uint8Array(await response.arrayBuffer()); assert.equal(new TextDecoder().decode(bytes.subarray(0, 4)), 'glTF');
      }
      for (const file of ['three.module.min.js', 'three.core.min.js', 'loaders/GLTFLoader.js', 'utils/SkeletonUtils.js', 'utils/BufferGeometryUtils.js']) {
        const response = await fetch(base + prefix + '/vendor/three/' + file); assert.equal(response.status, 200, file);
        assert.ok((await response.arrayBuffer()).byteLength>0,file+' body');
      }
    } finally { await app.close(); }
  }
});

test('all clip samples and eight facings fit a constant padded raster without fitting the model', async t => {
  const library = new HeroModelLibrary({ fetchImpl: localAsset }); t.after(() => library.dispose());
  const camera = heroP45Camera(), half = HERO_RASTER.size / 2;
  for (const hero of HEROES) {
    const asset = await library.prepare(hero.id), instance = library.create(hero.id);
    try {
      for (const name of [null, 'Walk', 'Run', 'Jump']) {
      const duration = asset.clips.find(c => c.name === name)?.duration ?? 0;
      const samples = name ? Array.from({ length: Math.ceil(duration * HERO_RASTER.fps) + 1 }, (_, i) => Math.min(duration * .99999, i / HERO_RASTER.fps)) : [0];
      for (const time of samples) {
        instance.mixer.stopAllAction();
        if (name) { const action = instance.actions.get(name); action.reset().play(); instance.mixer.setTime(time); }
        instance.root.rotation.set(0, 0, 0); instance.root.updateMatrixWorld(true); instance.mesh.skeleton.update(); instance.mesh.computeBoundingBox();
        const box = instance.mesh.boundingBox;
        for (let facing = 0; facing < 8; facing++) {
          instance.root.rotation.y = facing * Math.PI / 4; instance.root.updateMatrixWorld(true);
          for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
            const p = new THREE.Vector3(x, y, z).applyMatrix4(instance.mesh.matrixWorld).project(camera);
            const px = (p.x + 1) * half, py = (1 - p.y) * half;
            assert.ok(px > 2 && px < HERO_RASTER.size - 3 && py > 2 && py < HERO_RASTER.size - 3, `${hero.id} ${name} ${time} ${facing}: ${px},${py}`);
          }
        }
        assert.equal(instance.root.scale.x, MODEL_WORLD_SCALE);
      }
      }
    } finally { instance.dispose(); }
  }
});

test('perspective crops retain true model depth, restore renderer state and never mutate the active camera', async t => {
  installCanvas(t); const library = new HeroModelLibrary({ fetchImpl: localAsset }); await library.prepare('corsair');
  let sampledCamera, cleared;
  const clear = new THREE.Color('#224455'), surface = { texture: { uuid: 'depth-test' } };
  const renderer = { domElement: { addEventListener() {}, removeEventListener() {} }, setPixelRatio() {}, setSize() {},
    setClearColor(c, a) { cleared = [c, a]; }, getClearColor(c) { return c.copy(clear); }, getClearAlpha() { return 1; }, getRenderTarget() { return null; },
    setRenderTarget() {}, clear() {}, render(scene, camera) { sampledCamera = camera.clone(); }, readRenderTargetPixels() {assert.fail('GPU crew must not read pixels');}, dispose() {}, forceContextLoss() {} };
  const painter = new HeroAppearancePainter(library, { renderer }); t.after(() => painter.dispose());
  const foot = { x: 12, y: 10, z: 1.85 }, point = new THREE.Vector3(foot.x, foot.z, -foot.y);
  const camera = new THREE.PerspectiveCamera(70, 1280 / 720, .025, 250); camera.position.copy(point).add(new THREE.Vector3(2, 4, 5)); camera.lookAt(point); camera.updateMatrixWorld(true);
  const original = camera.toJSON();
  const tile = painter.perspectiveTile({ id: 'remote', heroId: 'corsair' }, 0, camera, foot, 1280, 720, () => ({ renderer, target: surface }));
  assert.ok(tile); assert.ok(tile.point.equals(point)); assert.deepEqual(camera.toJSON(), original);
  const footProjection = point.clone().project(camera), localFoot = point.clone().applyMatrix4(camera.matrixWorldInverse);
  const pixelScale = 720 * camera.projectionMatrix.elements[5] / (-2 * localFoot.z * 32);
  for (const vertex of [new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(.4, .2, -.5)]) {
    const full = vertex.clone().add(point).project(camera), cropped = vertex.clone().project(sampledCamera);
    assert.ok(Math.abs(full.z - cropped.z) < 1e-10, 'per-pixel depth stays in the active world camera clip space');
    const x = (footProjection.x + 1) * 1280 / 2 + ((cropped.x + 1) * HERO_RASTER.size / 2 - HERO_RASTER.x) * pixelScale;
    const y = (1 - footProjection.y) * 720 / 2 + ((1 - cropped.y) * HERO_RASTER.size / 2 - HERO_RASTER.y) * pixelScale;
    assert.ok(Math.abs(x - (full.x + 1) * 1280 / 2) < 1e-8 && Math.abs(y - (1 - full.y) * 720 / 2) < 1e-8, 'native crop retains exact world projection');
  }
  assert.ok(cleared[0].equals(clear)); assert.equal(cleared[1], 1);
});

test('perspective atlas renders at native tile coordinates and restores the previous target',async t=>{
  installCanvas(t);const library=new HeroModelLibrary({fetchImpl:localAsset});await library.prepare('corsair');
  const atlas=new THREE.WebGLRenderTarget(512,512),region={x:128,y:256,width:128,height:128};let active=null,queued=0,clears=0;
  const renderer={domElement:{addEventListener(){},removeEventListener(){}},setPixelRatio(){},setSize(){},setClearColor(){},
    getRenderTarget:()=>active,setRenderTarget:target=>{active=target;},
    clear(){assert.equal(active,atlas);assert.deepEqual(active.viewport.toArray(),[128,256,128,128]);assert.deepEqual(active.scissor.toArray(),[128,256,128,128]);assert.equal(active.scissorTest,true);clears++;},
    render(){},readRenderTargetPixels(){assert.fail('perspective tile reads are batched');},dispose(){},forceContextLoss(){}};
  const painter=new HeroAppearancePainter(library,{renderer});t.after(()=>{painter.dispose();atlas.dispose();});
  const camera=new THREE.PerspectiveCamera(70,1,.025,250);camera.position.set(0,2,4);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const tile=painter.perspectiveTile({id:'a',heroId:'corsair'},0,camera,{x:0,y:0,z:0},512,512,()=>({renderer,target:atlas,region,changed(actual){assert.equal(actual,region);queued++;}}));
  assert.ok(tile);assert.equal(painter.entries.get('a').image,undefined,'GPU tiles allocate no CPU sprite');assert.equal(queued,1);assert.equal(clears,1);assert.equal(active,null);
  const moved=painter.perspectiveTile({id:'a',heroId:'corsair'},10,camera,{x:0,y:.2,z:0},512,512,()=>({renderer,target:atlas,region,changed(){queued++;}}));
  assert.equal(queued,1,'sub-frame translation does not force another native GPU transfer');
  assert.ok(Math.abs(moved.depthDelta)>0,'cached depth follows the displayed actor translation');
  painter.perspectiveTile({id:'a',heroId:'corsair'},90,camera,{x:0,y:.2,z:0},512,512,()=>({renderer,target:atlas,region,changed(){queued++;}}));
  assert.equal(queued,2,'a new native animation frame can refresh the tile');
});

test('selection and portrait viewports preserve complete reference weapons at a common scale', async t => {
  const browser = installCanvas(t), library = new HeroModelLibrary({ fetchImpl: localAsset });
  for (const h of HEROES) await library.prepare(h.id);
  const renderer = { domElement: { addEventListener() {}, removeEventListener() {} }, setPixelRatio() {}, setSize() {}, setClearColor() {}, setRenderTarget() {}, clear() {}, render() {}, readRenderTargetPixels() {}, dispose() {}, forceContextLoss() {} };
  const painter = new HeroAppearancePainter(library, { renderer }); t.after(() => painter.dispose());
  let draw; browser.context.drawImage = (...args) => { draw = args; };
  for (const size of [76, 96]) for (const hero of HEROES) {
    painter.preview(browser.context, { heroId: hero.id }, size, size);
    const [, left, top, width, height] = draw, instance = painter.previews.get(hero.id).instance, vertex = new THREE.Vector3();
    for (let i = 0; i < instance.mesh.geometry.attributes.position.count; i++) {
      instance.mesh.getVertexPosition(i, vertex); vertex.applyMatrix4(instance.mesh.matrixWorld).project(painter.camera);
      const x = left + (vertex.x + 1) * width / 2, y = top + (1 - vertex.y) * height / 2;
      assert.ok(x > width / HERO_RASTER.size && x < size - width / HERO_RASTER.size && y > height / HERO_RASTER.size && y < size - height / HERO_RASTER.size, `${hero.id} clipped in ${size}px preview`);
    }
  }
});

test('first P45 image after GPU-only rendering is seeded before drawing with a previously warm readback',async t=>{
 installCanvas(t);const library=new HeroModelLibrary({fetchImpl:localAsset});await library.prepare('corsair');let sync=0,asyncReads=0,target=null;
 const renderer={domElement:{addEventListener(){},removeEventListener(){}},setPixelRatio(){},setSize(){},setClearColor(){},getRenderTarget:()=>target,setRenderTarget:t=>target=t,clear(){},render(){},
  readRenderTargetPixels(t,x,y,w,h,raw){sync++;raw.fill(255);},readRenderTargetPixelsAsync(){asyncReads++;return Promise.resolve();},dispose(){},forceContextLoss(){}};
 const painter=new HeroAppearancePainter(library,{renderer});t.after(()=>painter.dispose());painter.prepareP45([{id:'seed',heroId:'corsair'}],0);assert.equal(sync,1);
 const camera=new THREE.PerspectiveCamera(70,1,.025,250);camera.position.set(0,2,4);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 const atlas=new THREE.WebGLRenderTarget(128,128);t.after(()=>atlas.dispose());const actor={id:'gpu',heroId:'corsair'};painter.perspectiveTile(actor,0,camera,{x:0,y:0,z:0},512,512,()=>({renderer,target:atlas}));assert.equal(painter.entries.get('gpu').image,undefined);
 painter.prepareP45([actor],0);assert.equal(sync,2);assert.equal(asyncReads,0);assert.equal(painter.entries.get('gpu').imageReady,true);assert.ok(painter.p45Images.get('gpu'));
});
test('one local revision poll refreshes each subscribed family and retries a failed load',async t=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'location');
 Object.defineProperty(globalThis,'location',{value:{hostname:'127.0.0.1'},configurable:true});
 t.after(()=>{if(old)Object.defineProperty(globalThis,'location',old);else delete globalThis.location;});
 let tick,reads=0,tries=0;
 const revisions={heroes:'a',held:'b'},seen=[];
 t.mock.method(globalThis,'setTimeout',fn=>{tick=fn;return 1;});
 t.mock.method(globalThis,'clearTimeout',()=>{tick=null;});
 t.mock.method(globalThis,'fetch',async()=>{reads++;return new Response(JSON.stringify(revisions));});
 const a=watchModelEdits(['heroes'],(family,v)=>{if(!tries++)throw Error('read interrupted');seen.push(v);});
 const b=watchModelEdits(['held'],(family,v)=>seen.push(v));
 try{
  await tick();await tick();await tick();
  assert.deepEqual(seen,['b','a']);assert.equal(reads,3);
  revisions.heroes='c';revisions.held='d';b();await tick();
  assert.deepEqual(seen,['b','a','c']);
 }finally{a();b();}
 assert.equal(tick,null);
});
