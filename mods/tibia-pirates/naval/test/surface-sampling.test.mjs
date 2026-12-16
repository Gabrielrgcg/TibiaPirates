import test from 'node:test';
import assert from 'node:assert/strict';
import {surfaceSampling,sampledSurface,MAX_WORLD_TEXEL} from '../src/surface-sampling.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../src/surface-compat.mjs';
import {floatingIceModels} from '../src/iceberg-models.mjs';
import {OceanMesh} from '../src/ocean-mesh.mjs';
import {PresentationSettings} from '../src/presentation-settings.mjs';
import {SurfacePainter} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {BrowserWorker} from './helpers/worker.mjs';
import {WaterBodyRenderer} from '../src/water-body-renderer.mjs';

test('large surfaces never exceed the largest rock texel, independent of zoom and DPR',()=>{
 const model=floatingIceModels['iceberg-1'];
 for(const zoom of [.6,1,1.66])for(const sizeM of [1,10,25,50]){
  const view={width:1920,height:960,unit:26,camera:{zoom}},body={x:1100,y:300,scale:26*zoom/32*(sizeM/2.75)};
  const sample=surfaceSampling(body,model,view),density=sample?.density??1;
  assert.ok(body.scale/density<=26*zoom*MAX_WORLD_TEXEL+1e-9);
  if(sample){assert.ok(sample.width<=1920/(body.scale/density)+256);assert.ok(sample.height<=960/(body.scale/density)+256);}
 }
 assert.equal(surfaceSampling({x:100,y:100,scale:26/32*4.2},model,{width:1920,height:960,unit:26,camera:{zoom:1}}),null);
});

test('water output changes independently of object and interface backing resolution',()=>{
 const gl=new Proxy({},{get:()=>()=>{}}),canvas={width:0,height:0},view={width:1920,height:960};
 for(const [pixels,width,height]of [[1,1600,800],[2,960,480],[3,640,320],[4,480,240]]){
  OceanMesh.prototype.begin.call({gl,canvas},null,{...view,waterPixelSize:pixels});assert.equal(canvas.width,width);assert.equal(canvas.height,height);
 }
 const settings=new PresentationSettings();assert.equal(settings.value.waterPixelSize,1);const ratio=settings.pixelRatio(1.5);
 settings.update({waterPixelSize:4});assert.equal(settings.value.waterPixelSize,4);assert.equal(settings.pixelRatio(1.5),ratio);
 settings.update({waterPixelSize:-5});assert.equal(settings.value.waterPixelSize,1);
});

test('larger raster caches stay within their byte budget and release it on disposal',t=>{
 const browser=installCanvas(t);const painter=new SurfacePainter({},false);const pixels=new Uint8ClampedArray(512*512*4);
 for(let i=0;i<40;i++)painter.store('sample-'+i,{width:512,height:512,pixels});
 assert.ok(painter.cacheBytes<=32*1024*1024);assert.equal(painter.cache.size,32);assert.equal(browser.stats.canvases,32,'byte eviction recycles canvases instead of allocating every new heading');painter.dispose();assert.equal(painter.cacheBytes,0);
});

test('enlarged surface jobs share bounded batches without dropping later models',t=>{
 installCanvas(t);const painter=new SurfacePainter({},false);t.after(()=>painter.dispose());
 painter.pending.set('large-a',{key:'large-a',sampling:{density:5}});painter.pending.set('large-b',{key:'large-b',sampling:{density:5}});painter.pending.set('ordinary',{key:'ordinary'});
 assert.deepEqual(painter.takeJobs(8).map(j=>j.key),['large-a','ordinary']);assert.equal(painter.pending.has('large-b'),true);assert.deepEqual(painter.takeJobs(8).map(j=>j.key),['large-b']);
});

test('atlas pressure retains the pixel cap through the existing CPU water path',t=>{
 installCanvas(t);const water=new WaterBodyRenderer({useGPU:false});t.after(()=>{water.gpu=null;water.dispose();});
 const pixels=new Uint8ClampedArray(128*128*4);for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
 const frame={key:'large',width:128,height:128,pixels,surface:{x:64,y:64,scale:1,heights:{min:0,span:1,pixels:new Uint8Array(pixels.length),bounds:{left:0,top:0,width:128,height:128}}}};
 const body={id:'large',x:0,y:0,z:2,worldScale:1,scale:3,maxPixelSize:3,plane:{height:0,dx:0,dy:0},frame};
 const gl=new Proxy({},{get:()=>()=>{}});water.gpu={gl,canvas:{width:0,height:0},uniforms:{},max:64};
 water.prepareGPU([body],null,10);assert.equal(water.tiles.size,0);assert.ok(water.fallbackActive.has(body.id));assert.equal(water.fallbacks.get(body.id).width,128);assert.equal(water.hasAbove(body),true);
});

test('worker and synchronous supersampling retain identical color, depth mapping and sample metadata',async t=>{
 installCanvas(t);const models={'iceberg-1':floatingIceModels['iceberg-1']},painter=new SurfacePainter(models,false);t.after(()=>painter.dispose());
 let direct;painter.onSurface=(_key,result)=>direct=result;
 const job={key:'sampled',kind:'iceberg-1',angle:37.13,water:true,contours:true,slots:['island:large'],sampling:{density:3,left:300,top:330,width:256,height:256}};
 painter.rasterize(job);
 const worker=new BrowserWorker(new URL('../src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
 const exchange=message=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Sample worker timeout')),10000);worker.onmessage=({data})=>{clearTimeout(timer);resolve(data);};worker.onerror=e=>{clearTimeout(timer);reject(e);};worker.postMessage(message);});
 await exchange({models});const result=(await exchange({jobs:[job]})).images[0];
 assert.deepEqual(result.pixels,direct.pixels);assert.deepEqual(result.surface,direct.surface);assert.equal(result.surface.rasterDensity,3);
});
test('cropped supersampling equals the corresponding high-resolution analytic raster',()=>{
 const model=floatingIceModels['iceberg-1'],base=compileSurfaceModel({...model,options:{...model.options,outline:false}}),density=2;
 const full=sampledSurface(base,{density,left:0,top:0,width:640,height:640});
 const region={density,left:173,top:187,width:155,height:163},cropped=sampledSurface(base,region);
 assert.equal(cropped.parts,base.parts);assert.equal(cropped.camera,base.camera);
 for(const heading of [0,.420001,37.13,91]){
  const a=renderSurfaceModel(full,heading),b=renderSurfaceModel(cropped,heading);
  for(let y=0;y<region.height;y++)for(let x=0;x<region.width;x++){
   const i=y*b.width+x,j=(y+region.top)*a.width+x+region.left;
   assert.deepEqual(b.pixels.subarray(i*4,i*4+4),a.pixels.subarray(j*4,j*4+4));assert.equal(b.depths[i],a.depths[j]);
  }
 }
 assert.equal(sampledSurface(base,null),base);
});
