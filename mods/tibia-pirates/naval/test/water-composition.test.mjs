import test from 'node:test';
import assert from 'node:assert/strict';
import {SurfacePainter} from '../src/renderer.mjs';
import {WaterBodyRenderer} from '../src/water-body-renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {BrowserWorker} from './helpers/worker.mjs';
import {floatingIceModels} from '../src/iceberg-models.mjs';
import {waterAtlasWindow} from '../src/water-atlas.mjs';

test('atlas windows preserve the original sample grid, borders and offscreen rejection',()=>{
 const body={x:-170,y:20,scale:2.3,frame:{surface:{x:100,y:80,heights:{bounds:{left:5,top:7,width:500,height:300}}}}};
 const full=waterAtlasWindow(body,1,null),visible=waterAtlasWindow(body,1,{width:300,height:200});
 assert.ok(visible.width*visible.height<full.width*full.height/2);
 for(const axis of ['x','y']){
  const horizontal=axis==='x',size=horizontal?'width':'height',origin=horizontal?'left':'top',pivot=horizontal?'x':'y',source=body.frame.surface.heights.bounds;
  const step=source[size]*body.scale/full[size];
  const oldStart=body[axis]+(source[origin]-body.frame.surface[pivot])*body.scale,newStart=oldStart+visible[origin]*step;
  assert.ok(Number.isInteger(visible[origin]));assert.ok(newStart<=0);assert.ok(newStart+visible[size]*step>=(horizontal?300:200));
 }
 assert.equal(waterAtlasWindow({...body,x:-3000},1,{width:300,height:200}),null);
 assert.ok(waterAtlasWindow({...body,x:body.frame.surface.x*body.scale-500*body.scale+1},1,{width:300,height:200}),'partially visible geometry survives');
 assert.equal(waterAtlasWindow({...body,x:body.frame.surface.x*body.scale-500*body.scale-20},1,{width:300,height:200}),null);
});

test('water completions keep raw frames without duplicate canvases; evicted frames can be requested again',t=>{
 const browser=installCanvas(t),water=new WaterBodyRenderer({useGPU:false});
 const painter=new SurfacePainter({ice:floatingIceModels['iceberg-1']},false,{onSurface:(key,result)=>water.capture(key,result)});
 t.after(()=>{water.dispose();painter.dispose();});
 const body={id:'island:ice',kind:'ice',family:'ice',degrees:0,x:100,y:100,z:0,scale:1,worldScale:.1,plane:{height:0,dx:0,dy:0}};
 const before={...browser.stats};water.request(painter,browser.context,body);
 assert.equal(browser.stats.canvases,before.canvases);assert.equal(browser.stats.uploads,before.uploads);
 assert.equal(painter.cacheBytes,0);assert.equal(water.frames.size,1);const first=painter.renders;
 water.request(painter,browser.context,body);assert.equal(painter.renders,first);
 water.remove(water.latest.get(body.id));water.request(painter,browser.context,body);assert.equal(painter.renders,first+1);assert.equal(water.frames.size,1);
 assert.equal(browser.stats.canvases,before.canvases);
});

test('worker water completion avoids animated fallback copies and survives worker failure',async t=>{
 const browser=installCanvas(t),original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
 Object.defineProperty(globalThis,'Worker',{configurable:true,writable:true,value:BrowserWorker});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete globalThis.Worker;});
 const water=new WaterBodyRenderer({useGPU:false}),painter=new SurfacePainter({ice:floatingIceModels['iceberg-1']},true,{onSurface:(key,result)=>water.capture(key,result)});
 t.after(()=>{water.dispose();painter.dispose();});
 const body={id:'arm:test',kind:'ice',family:'animated',degrees:17,x:100,y:100,z:0,scale:1,worldScale:.1,plane:{height:0,dx:0,dy:0}},before={...browser.stats};
 water.request(painter,browser.context,body);painter.flush();
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Water worker timeout')),10000);const poll=()=>{if(!painter.busy&&water.frames.size){clearTimeout(timer);resolve();}else setTimeout(poll,5);};poll();});
 assert.equal(browser.stats.canvases,before.canvases);assert.equal(browser.stats.uploads,before.uploads);assert.equal(painter.fallbacks.size,0);
 const prior=water.latest.get(body.id);painter.stopWorker();body.degrees=23;water.request(painter,browser.context,body);painter.flush();
 assert.notEqual(water.latest.get(body.id),prior);assert.equal(painter.cacheBytes,0);
 water.prepare([],null,1);assert.equal(water.frames.size,0);assert.equal(water.latest.size,0);
});

test('metadata completions retain arm/count bounds and cannot be recycled as a sprite canvas',t=>{
 const browser=installCanvas(t),painter=new SurfacePainter({},false);t.after(()=>painter.dispose());const before={...browser.stats};
 for(let i=0;i<40;i++)painter.store('arm-'+i,{width:256,height:256,pose:{kind:'chain'},surface:{}});
 assert.equal(painter.tentacleKeys.size,24);assert.equal(painter.cache.size,24);assert.equal(painter.cacheBytes,0);assert.equal(browser.stats.canvases,before.canvases);
 for(let i=0;i<200;i++)painter.store('water-'+i,{width:256,height:256,surface:{}});
 assert.equal(painter.cache.size,192);const image=painter.store('ordinary',{width:8,height:8,pixels:new Uint8ClampedArray(8*8*4)});
 assert.equal(image.water,undefined);assert.equal(typeof image.getContext,'function');assert.equal(painter.cacheBytes,8*8*4);assert.equal(browser.stats.canvases,before.canvases+1);assert.equal(browser.stats.uploads,before.uploads+1);
});
