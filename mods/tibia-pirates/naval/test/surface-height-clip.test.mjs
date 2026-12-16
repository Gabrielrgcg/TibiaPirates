import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clipSurfaceHeight} from '../src/surface-height-clip.mjs';
import {SurfacePainter} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {BrowserWorker} from './helpers/worker.mjs';
import models from '../assets/models.json' with {type:'json'};

test('upper sprite slice keeps physical heights and original contours without changing the reusable raster',()=>{
 const raster={width:3,height:1,pixels:new Uint8ClampedArray([9,8,7,255,6,5,4,255,3,2,1,255]),depths:new Float32Array([1,4,7])};
 const compiled={camera:{du:[1,0,0],dv:[0,1,0],w:[0,0,1]},model:{options:{x:0,y:0,scale:1}}},contour=new Float32Array([0,0,1,1,0,4,2,0,7]);
 const clipped=clipSurfaceHeight(raster,compiled,4,contour);
 assert.deepEqual([...clipped.pixels],[9,8,7,0,6,5,4,255,3,2,1,255]);
 assert.deepEqual([...clipped.contour],[1,0,4,2,0,7]);
 assert.equal(raster.pixels[3],255);assert.equal(contour.length,9);
 assert.equal(clipSurfaceHeight(raster,compiled,null,contour).pixels,raster.pixels);
});

test('native mast slice has identical worker and synchronous colors and contour heights',async t=>{
 installCanvas(t);const painter=new SurfacePainter(models,false);t.after(()=>painter.dispose());
 const job={key:'upper-mast',kind:'lateen-tall',angle:37.13,minHeight:100,contours:true,slots:['mast:above']};
 let direct;const store=painter.store.bind(painter);painter.store=(key,raster)=>{direct=raster;return store(key,raster);};painter.rasterize(job);
 const worker=new BrowserWorker(new URL('../src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
 const result=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Height slice worker timeout')),10000);t.after(()=>clearTimeout(timer));worker.onerror=reject;worker.onmessage=({data})=>{if(data.ready)worker.postMessage({jobs:[job]});else if(data.images)resolve(data.images[0]);};worker.postMessage({models});});
 assert.deepEqual(result.pixels,direct.pixels);assert.deepEqual(result.contour,direct.contour);
 assert.ok(result.pixels.some((v,i)=>i%4===3&&v>0),'above-deck mast remains visible');
 assert.ok(result.contour.every((z,i)=>i%3!==2||z>=100));
 painter.rasterize({...job,minHeight:null,key:'full-mast'});
 assert.ok(direct.pixels.filter((v,i)=>i%4===3&&v>0).length>result.pixels.filter((v,i)=>i%4===3&&v>0).length,'base is removed from upper slice');
});
