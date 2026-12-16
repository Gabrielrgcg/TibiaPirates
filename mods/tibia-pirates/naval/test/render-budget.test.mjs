import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ShipWarsRenderer,SurfacePainter} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {WaterBodyRenderer} from '../src/water-body-renderer.mjs';
const model=JSON.parse(readFileSync(new URL('../assets/models.json',import.meta.url)))['caravel-bow'];

test('re-requesting an evicted water frame cannot leave a stale arm key that crashes recycling',t=>{
  const browser=installCanvas(t),painter=new SurfacePainter({bow:model},false),water=new WaterBodyRenderer({useGPU:false});t.after(()=>{painter.dispose();water.dispose();});
  const raster={width:1,height:1,pixels:new Uint8ClampedArray(4),pose:{kind:'tentacle'}};
  for(let i=0;i<24;i++)painter.store('arm'+i,raster);
  painter.latest.set('arm:0',{key:'arm0',kind:'bow'});painter.draw=()=>{};
  water.request(painter,browser.context,{id:'arm:0',kind:'bow',degrees:0,x:0,y:0,scale:1});
  assert.doesNotThrow(()=>painter.store('arm24',raster));
  assert.equal(painter.tentacleKeys.size,24);for(const key of painter.tentacleKeys)assert.ok(painter.cache.has(key));
});

test('a healthy 30fps presentation does not treat the deliberate frame interval as overload',t=>{
  const browser=installCanvas(t),renderer=new ShipWarsRenderer(browser.makeCanvas(),{}, {useWorker:false,maxFps:30,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
  renderer.configurePresentation({adaptive:true});
  for(let i=0;i<180;i++)renderer.frame(i*1000/30,1/30);
  assert.equal(renderer.presentation.scale,1);
});

test('P45 quality and adaptive pressure resize backing pixels without changing the logical view',t=>{
  const browser=installCanvas(t),target=browser.makeCanvas(),renderer=new ShipWarsRenderer(target,{}, {useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
  renderer.configurePresentation({quality:'low',adaptive:true});
  assert.equal(target.width,960);assert.equal(target.height,600);assert.equal(renderer.width,1280);assert.equal(renderer.height,800);
  for(let i=0;i<180;i++)renderer.presentation.observe(45,1/60);
  const expected=Math.round(1280*renderer.presentation.pixelRatio(1));
  renderer.frame(1000,1/60);assert.equal(target.width,expected);assert.ok(target.width<960);
});

test('surface workers receive bounded batches and queued slots retain their newest pose fairly',t=>{
  const browser=installCanvas(t),previous=Object.getOwnPropertyDescriptor(globalThis,'Worker');let worker;
  globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m){this.messages.push(m);}terminate(){}};
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Worker',previous);else delete globalThis.Worker;});
  const painter=new SurfacePainter({bow:model},true);t.after(()=>painter.dispose());
  for(let i=0;i<12;i++)painter.draw(browser.context,'bow',i+.25,200,200,1,1,'slot'+i);
  painter.flush();assert.equal(worker.messages[1].jobs.length,8);assert.equal(painter.pending.size,4);
  for(let i=0;i<12;i++)painter.draw(browser.context,'bow',i+1.25,200,200,1,1,'slot'+i);
  worker.onmessage({data:{images:[]}});painter.flush();
  assert.deepEqual(worker.messages[2].jobs.slice(0,4).map(j=>j.slots[0]),['slot8','slot9','slot10','slot11']);
  assert.equal(worker.messages[2].jobs[0].angle,9.25);assert.equal(painter.pending.size,4);
});

test('blocked graphics workers spread CPU raster work across frames without starving cold models',t=>{
  const browser=installCanvas(t),previous=Object.getOwnPropertyDescriptor(globalThis,'Worker');let clock=0;
  globalThis.Worker=class{constructor(){throw Error('worker unavailable');}};
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Worker',previous);else delete globalThis.Worker;});
  const painter=new SurfacePainter({bow:model},true,{deferSync:true,now:()=>clock,onRaster:()=>{clock+=9;}});t.after(()=>painter.dispose());
  for(let frame=0;frame<12;frame++){
    const before=painter.renders;
    for(let i=0;i<12;i++)painter.draw(browser.context,'bow',i+frame*.1,200,200,1,1,'slot'+i);
    assert.equal(painter.renders,before,'drawing only queues CPU work');
    painter.flush();assert.equal(painter.renders,before+1,'an over-budget raster yields before the next model');
  }
  for(let i=0;i<12;i++)assert.ok(painter.latest.has('slot'+i),'each model receives a completed frame');
});
