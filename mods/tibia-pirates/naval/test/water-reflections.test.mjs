import test from 'node:test';
import assert from 'node:assert/strict';
import { REFLECTIONS, reflectionBright, renderReflectionMask } from '../src/water-reflections.mjs';
import { BrowserWorker } from './helpers/worker.mjs';

const noise = { width: 16, height: 16, values: Float32Array.from({ length: 256 }, (_, n) => ((n * 37) % 101) / 100) };
const view = { width: 48, height: 32, camera: { x: 0, y: 0, zoom: 1, offsetY: 0 }, unit: 4, time: 0, displacement: { x: 0, y: 0 } };

test('white reflections use the product of normalized gray levels with a strict threshold', () => {
  assert.equal(reflectionBright(.5, .8, .4), false);
  assert.equal(reflectionBright(.5, .81, .4), true);
  assert.equal(reflectionBright(1, .3, .4), false, 'a bright layer cannot overpower a dark layer');
  assert.equal(reflectionBright(.3, 1, .4), false);
  assert.equal(reflectionBright(1, 1, 1), false);
  assert.equal(reflectionBright(1, 1, .99), true);
  assert.ok(REFLECTIONS.threshold > 0 && REFLECTIONS.threshold < 1);
});

test('reflection layers counterflow without horizontal compression and both change the resulting highlights', () => {
  const [a,b] = REFLECTIONS.layers;
  assert.ok(a.velocity.x*b.velocity.x+a.velocity.y*b.velocity.y < 0);
  for (const layer of [a,b]) assert.equal(layer.stretch?.x ?? 1, layer.stretch?.y ?? 1);
  assert.notEqual(a.metres,b.metres); assert.notEqual(a.rotation,b.rotation);
  const moving = { ...view, time: 3 };
  const mask = renderReflectionMask(noise, moving);
  for (const layer of [0,1]) {
    const settings = { ...REFLECTIONS, layers: REFLECTIONS.layers.map((l,i) => i===layer ? { ...l, velocity: { x:0,y:0 } } : l) };
    assert.notDeepEqual(mask,renderReflectionMask(noise,moving,null,settings), `layer ${layer+1} must contribute its own motion`);
  }
  assert.notDeepEqual(mask,renderReflectionMask(noise,view));
});

test('reflection noise stays world anchored through panning, pauses and common sea-current displacement', () => {
  const first = renderReflectionMask(noise, view);
  assert.deepEqual(first, renderReflectionMask(noise, view));
  assert.deepEqual(first, renderReflectionMask(noise, { ...view, displacement: { x:40,y:-20 } }), 'counterflow is not overwhelmed by common current drift');
  const panned = renderReflectionMask(noise, { ...view, camera: { ...view.camera, x:.25 } });
  for(let y=0;y<view.height;y++) for(let x=0;x<view.width-1;x++) assert.equal(panned[(y*view.width+x)*4+3],first[(y*view.width+x+1)*4+3]);
  for(let i=0;i<first.length;i+=4) assert.deepEqual([...first.slice(i,i+3)], [229,244,255]);
  assert.ok(first.some((v,i)=>i%4===3&&v===255)); assert.ok(first.some((v,i)=>i%4===3&&v===0));
  assert.ok(first.some((v,i)=>i%4===3&&v>0&&v<255), 'soft reflection edges have intermediate alpha');
  const buffer = new Uint8ClampedArray(first.length);
  assert.equal(renderReflectionMask(noise, view, buffer), buffer);
});

test('reflection softness follows the editor smoothstep and retains strict hard thresholds at zero softness', () => {
  const settings = { ...REFLECTIONS, threshold: .5, softness: .1, color: '#e5f4ff' };
  const gray = value => ({ width: 1, height: 1, values: [Math.sqrt(value)] });
  const onePixel = { ...view, width: 1, height: 1 };
  for (const [product, alpha] of [[.35,0],[.4,0],[.45,40],[.5,128],[.55,215],[.6,255],[.65,255]]) {
    const pixel = renderReflectionMask(gray(product), onePixel, null, settings);
    assert.deepEqual([...pixel.slice(0,3)], [229,244,255]);
    assert.ok(Math.abs(pixel[3] - alpha) <= 1, `product ${product} should have alpha ${alpha}, got ${pixel[3]}`);
  }
  const flat = { width: 1, height: 1, values: [.5] };
  assert.equal(renderReflectionMask(flat, onePixel, null, { ...settings, threshold: .25, softness: 0 })[3], 0, 'equality stays dark at a hard threshold');
  assert.equal(renderReflectionMask(flat, onePixel, null, { ...settings, threshold: .24, softness: 0 })[3], 255);
  const previous = new Uint8ClampedArray([255,255,255,255]);
  assert.equal(renderReflectionMask(flat, onePixel, previous, { ...settings, enabled: false })[3], 0, 'disabling clears a reused mask');
});

test('the actual reflection worker produces the same multiplied-noise mask as the fallback', async t => {
  const worker = new BrowserWorker(new URL('../src/water-worker.mjs',import.meta.url)); t.after(()=>worker.terminate());
  const moving = { ...view, time:2.7 };
  const response = new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Reflection worker did not reply')),3000); t.after(()=>clearTimeout(timeout));
    worker.onmessage=event=>resolve(event.data); worker.onerror=reject;
  });
  worker.postMessage({noise}); worker.postMessage({key:'counterflow',view:moving,pixels:new Uint8ClampedArray(view.width*view.height*4),settings:REFLECTIONS});
  const result=await response;
  assert.equal(result.key,'counterflow'); assert.deepEqual(result.pixels,renderReflectionMask(noise,moving));
});
