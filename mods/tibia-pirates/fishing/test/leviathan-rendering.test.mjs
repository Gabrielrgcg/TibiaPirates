import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {leviathanModel} from '../src/leviathan-model.mjs';import {LEVIATHAN_BIND,LEVIATHAN_MODEL_EXTENT,LeviathanController,LEVIATHAN} from '../src/leviathan.mjs';
import {surfaceModelAtPose,renderSurfacePose,surfacePoseKey} from '../../naval/src/surface-pose.mjs';import {compileSurfaceModel} from '../../naval/src/surface-compat.mjs';import {BrowserWorker} from '../../naval/test/helpers/worker.mjs';
const source=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)))['sea-leviathan'],model=leviathanModel(source),hash=r=>createHash('sha256').update(r.pixels).digest('hex');
const pose=(points,id)=>({kind:'chain',clip:'leviathan',time:0,revision:id,points});
test('Leviathan chain retains original solids and finite skin at straight, curved and vertical poses',()=>{
 const before=JSON.stringify(source),bound=surfaceModelAtPose(model,pose(LEVIATHAN_BIND,'bind'));
 assert.equal(bound.scene.parts.length,source.scene.parts.length);assert.deepEqual(bound.scene.parts.map(p=>p.id),source.scene.parts.map(p=>p.id));
 for(const [i,p]of bound.scene.parts.entries())assert.ok(Math.hypot(p.x-model.scene.parts[i].x,p.y-model.scene.parts[i].y,p.z-model.scene.parts[i].z)<1e-6);
 const distances=[0];for(let i=1;i<LEVIATHAN_BIND.length;i++)distances.push(distances.at(-1)+Math.hypot(...['x','y','z'].map(k=>LEVIATHAN_BIND[i][k]-LEVIATHAN_BIND[i-1][k])));
 for(const [name,points]of [['straight',distances.map(x=>({x:-x,y:0,z:0}))],['vertical',distances.map(x=>({x:0,y:0,z:x}))],['curve',distances.map(x=>({x:-Math.sin(x/180)*180,y:(1-Math.cos(x/180))*180,z:Math.sin(x/110)*40}))]]){
  const m=surfaceModelAtPose(model,pose(points,name));assert.ok(m.scene.parts.every(p=>[p.x,p.y,p.z,p.rx,p.ry,p.rz].every(Number.isFinite)));
  for(const angle of [0,45,135,225,315])assert.equal(renderSurfacePose(compileSurfaceModel(m),angle).clipped,false,name+' '+angle);
 }
 assert.equal(JSON.stringify(source),before);assert.notEqual(surfacePoseKey(pose(LEVIATHAN_BIND,'a')),surfacePoseKey(pose(LEVIATHAN_BIND,'b')));
});
test('actual worker supports generic chain poses with the same pixels and height maps as synchronous skinning',async t=>{
 const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());const reply=()=>new Promise((ok,fail)=>{worker.onmessage=e=>ok(e.data);worker.onerror=fail;});
 let next=reply();worker.postMessage({models:{leviathan:model}});await next;const p=pose(LEVIATHAN_BIND,'parity');next=reply();worker.postMessage({jobs:[{key:'leviathan:test',kind:'leviathan',angle:135,pose:p,slots:['creature:test'],water:true}]});const result=(await next).images[0];assert.equal(hash(result),hash(renderSurfacePose(compileSurfaceModel(surfaceModelAtPose(model,p)),135)));assert.ok(result.surface.heights.pixels.length);
});

import {FishingRenderer} from '../src/renderer.mjs';import {leviathanReviewExpedition} from '../scripts/preview-leviathan.mjs';import {setupLeviathanReview} from '../src/development-leviathan.mjs';import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
test('actual FishingRenderer registers the articulated skin and draws a readable landing warning',t=>{
 const browser=installCanvas(t),world=leviathanReviewExpedition(),a=world.join('renderer');world.start();setupLeviathanReview(world,'airborne');const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url))),r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 const calls=[],labels=[];r.painter.draw=(...args)=>calls.push(args);browser.context.fillText=text=>labels.push(text);r.update(world.snapshot(),a.id);r.frame(r.received+200);
 assert.ok(r.painter.models.has('sea-leviathan-chain'));assert.ok(calls.some(args=>args[1]==='sea-leviathan-chain'&&args[9].kind==='chain'));assert.ok(labels.some(text=>String(text).startsWith('LEVIATHAN IMPACT')));assert.equal(r.waterInstances.size,1);
});

test('a turning horizontal Leviathan keeps its dorsal spines above its belly',()=>{
 const points=LEVIATHAN_BIND.map(p=>({x:-p.x,y:0,z:0})),m=surfaceModelAtPose(model,pose(points,'facing-left'));
 const body=m.scene.parts.find(p=>p.name==='Serpentine body coil 1'),spine=m.scene.parts.find(p=>p.name==='Gold dorsal spine 1');assert.ok(spine.z>body.z,'turning the head must not roll the entire creature upside-down');
});

import {SurfacePainter} from '../../naval/src/renderer.mjs';
test('generic creature chain skins share the bounded animated-image cache',t=>{
 const browser=installCanvas(t),painter=new SurfacePainter({'sea-leviathan-chain':model},false);t.after(()=>painter.dispose());const pixels=new Uint8ClampedArray(384*384*4);
 for(let i=0;i<40;i++)painter.store('leviathan:'+i,{width:384,height:384,pixels,pose:{kind:'chain'}});
 assert.equal(painter.tentacleKeys.size,24);assert.equal(painter.cache.size,24);assert.ok(browser.stats.canvases<=24);
 const tail=model.scene.parts.find(p=>p.name==='Tail root'),body=model.scene.parts.find(p=>p.name==='Serpentine body coil 9');assert.ok(Math.hypot(tail.x-body.x,tail.y-body.y,tail.z-body.z)<1e-8);
});
