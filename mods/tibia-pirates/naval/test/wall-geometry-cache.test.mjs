import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipGeometry} from '../src/ship-geometry.mjs';
import {SurfaceGeometryCache} from '../src/surface-geometry-cache.mjs';
import {compileShipSurfaces,SurfacePainter,ShipWarsRenderer} from '../src/renderer.mjs';
import {createCaravelBlueprint,ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../src/surface-compat.mjs';
import {navalSurfaceModel,navalOutlineRaster} from '../src/naval-outline.mjs';
import {damageVariant} from '../src/damage-visuals.mjs';
import {surfaceModelAtPose} from '../src/surface-pose.mjs';
import models from '../assets/models.json' with {type:'json'};
import {installCanvas} from './helpers/canvas.mjs';
import {BrowserWorker} from './helpers/worker.mjs';

test('rigid blueprint placement caches exact rotations and reuses points while ships move',()=>{
 const parts=createCaravelBlueprint(),cache=new ShipGeometry(parts,'test');
 for(const heading of [0,.420001,1.57079632679,2.3,4.5])for(const scale of [.71,1]){
  const ship={id:'test',heading,x:367.27,y:253.19,visualScale:scale};cache.update(ship);
  const rotations=cache.rotations;
  for(const part of parts){
   const entry=cache.place(part,ship),world=entry.world;
   assert.deepEqual(world,localToWorld(ship,{x:part.x*scale,y:part.y*scale}));
   assert.equal(entry.angle,heading+part.rotation*Math.PI/180);
   assert.equal(entry.degrees,entry.angle*180/Math.PI);
   ship.x+=.13;ship.y-=.17;cache.update(ship);
   assert.equal(cache.place(part,ship).world,world);
   assert.deepEqual(world,localToWorld(ship,{x:part.x*scale,y:part.y*scale}));
  }
  assert.equal(cache.rotations,rotations,'translation does not rebuild rotations');
 }
});

test('static and damaged compiled wall geometry is shared without sharing mutable raster outputs',()=>{
 const source=compileShipSurfaces(models),cache=new SurfaceGeometryCache(source),kind='caravel-side';
 const first=cache.get(kind,{contours:true});
 assert.equal(cache.get(kind,{contours:true}),first);assert.equal(cache.builds,1);
 for(const angle of [0,.420001,37.13,90,179.999]){
  const expected=compileSurfaceModel(navalSurfaceModel(kind,source.get(kind).model));
  const a=renderSurfaceModel(first,angle),b=renderSurfaceModel(expected,angle);
  assert.deepEqual(a.pixels,b.pixels);assert.deepEqual(a.depths,b.depths);assert.deepEqual(a.ids,b.ids);
  assert.deepEqual(navalOutlineRaster(a,first).contour,navalOutlineRaster(b,expected).contour);
 }
 const roles=['hull'],damaged=cache.get(kind,{damage:roles,contours:true});
 assert.notEqual(damaged,first);
 assert.equal(cache.get(kind,{damage:roles,contours:true}),damaged);
 const variant=damageVariant(kind,roles);
 assert.deepEqual(renderSurfaceModel(damaged,13.7).pixels,renderSurfaceModel(compileSurfaceModel(navalSurfaceModel(kind,variant??source.get(kind).model)),13.7).pixels);
 assert.equal(cache.get(kind,{contours:true}),first,'repair restores intact geometry');
 source.set('sea-wall-alias',source.get(kind));
 assert.equal(cache.get('sea-wall-alias',{contours:true}).model.options.outline,source.get(kind).model.options.outline,'model aliases retain their own outline policy');
 const replacement=compileSurfaceModel({...source.get(kind).model,options:{...source.get(kind).model.options,shade:0}});
 source.set(kind,replacement);assert.notEqual(cache.get(kind,{contours:true}),first,'replacing a model invalidates by identity');
 const current=cache.get(kind,{contours:true});cache.clear();assert.notEqual(cache.get(kind,{contours:true}),current);
});

test('a whole ship uses one sine/cosine pair per changed heading rather than per wall',t=>{
 const parts=createCaravelBlueprint(),cache=new ShipGeometry(parts,'trig'),ship={heading:.42,x:0,y:0};
 const cos=t.mock.method(Math,'cos'),sin=t.mock.method(Math,'sin');
 cache.update(ship);for(const p of parts)cache.place(p,ship);
 assert.equal(cos.mock.callCount(),1);assert.equal(sin.mock.callCount(),1);
 ship.x=10;ship.y=-20;cache.update(ship);for(const p of parts)cache.place(p,ship);
 assert.equal(cos.mock.callCount(),1);assert.equal(sin.mock.callCount(),1);
 ship.heading+=.000001;cache.update(ship);assert.equal(cos.mock.callCount(),2);assert.equal(sin.mock.callCount(),2);
});

test('nearby static prewarming has bounded work and never prepares articulated poses',()=>{
 const source=compileShipSurfaces(models),cache=new SurfaceGeometryCache(source),kinds=['caravel-side','caravel-bow','caravel-stern'];
 assert.equal(cache.prewarm(kinds,{limit:1,milliseconds:10}),1);
 assert.equal(cache.builds,1);
 const built=cache.get('caravel-side',{contours:true});assert.equal(cache.builds,1);
 assert.equal(cache.prewarm(kinds,{limit:1,milliseconds:10}),1);assert.equal(cache.builds,2);
 assert.equal(cache.get('caravel-side',{contours:true}),built);
 const previous=cache.builds;cache.prewarm(kinds,{milliseconds:0});assert.equal(cache.builds,previous);
 cache.clear();assert.equal(cache.prewarm(kinds,{limit:1,milliseconds:10}),1);
});

test('nearby deck warmup stops at its scheduling limits and invalidates with blueprint revisions',t=>{
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('warmup'),renderer=new ShipWarsRenderer(browser.makeCanvas(),models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 const ship={...world.ships[0],visualScale:1};renderer.camera={x:ship.x,y:ship.y,zoom:1,offsetY:0};let time=0;
 const clock=()=>time+=.01;renderer.prewarmGeometry([ship],{now:clock,milliseconds:2});
 assert.equal(renderer.geometryWarmup.assemblies,1);assert.ok(renderer.geometryWarmup.decks<=8);assert.ok(renderer.geometryWarmup.surfaces<=2);
 const first=renderer.blueprints.get(ship.id);renderer.prewarmGeometry([ship],{now:clock,milliseconds:2});assert.equal(renderer.blueprints.get(ship.id),first);
 renderer.prewarmGeometry([{...ship,deckRevision:(ship.deckRevision??0)+1}],{now:clock,milliseconds:2});assert.notEqual(renderer.blueprints.get(ship.id),first);
 const size=renderer.blueprints.size;renderer.prewarmGeometry([{...ship,id:'distant',x:ship.x+10000}],{now:clock,milliseconds:2});assert.equal(renderer.blueprints.size,size);
 renderer.prewarmGeometry([{...ship,id:'no-budget'}],{now:clock,milliseconds:0});assert.equal(renderer.blueprints.has('no-budget'),false);
 assert.ok(actor.id);
});

test('worker prewarming queues bounded static sources without building unused main-thread copies',t=>{
 installCanvas(t);const painter=new SurfacePainter(models,false);t.after(()=>painter.dispose());
 const messages=[];painter.worker={postMessage:m=>messages.push(m),terminate(){}};
 const kinds=['caravel-side','caravel-bow','caravel-stern'];
 painter.prewarm(kinds);assert.equal(painter.geometry.builds,0);assert.ok(painter.warmKinds.size<=32);
 const queued=painter.warmKinds.size;painter.prewarm(kinds);assert.equal(painter.warmKinds.size,queued);
 painter.pending.set('visible',{key:'visible',kind:'caravel-side',angle:0,contours:true});painter.flush();
 assert.equal(messages[0].jobs[0].key,'visible');assert.equal(messages[0].prewarm.length,1);assert.equal(painter.geometry.builds,0);
 painter.stopWorker();assert.equal(painter.warmKinds.size,0);
});

test('the actual worker compiles warm geometry once and reuses it for a later exact raster',async t=>{
 // This checks cache reuse after warmup. A scheduler pause can consume the entire 2 ms budget.
 const worker=new BrowserWorker(new URL('../src/surface-worker.mjs',import.meta.url),{fixedClock:true});t.after(()=>worker.terminate());
 const exchange=message=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Warmup worker timed out')),10000);
  worker.onmessage=({data})=>{clearTimeout(timer);resolve(data);};worker.onerror=e=>{clearTimeout(timer);reject(e);};worker.postMessage(message);
 });
 await exchange({models});assert.deepEqual((await exchange({jobs:[],prewarm:['caravel-side']})).images,[]);
 const result=await exchange({jobs:[{kind:'caravel-side',key:'warm',angle:37.13,contours:true,slots:['wall']}]});
 assert.equal(result.images[0].geometryBuilds,1);assert.equal(result.images[0].geometryHits,1);
});

test('animated fittings compile their current pose rather than reusing static geometry',()=>{
 const source=compileShipSurfaces(models),cache=new SurfaceGeometryCache(source),kind='cannon-small';
 for(const pitch of [0,.2,.4]){
  const pose={kind:'weapon',model:kind,pitch},compiled=cache.get(kind,{pose,contours:true});
  const expected=compileSurfaceModel(navalSurfaceModel(kind,surfaceModelAtPose(source.get(kind).model,pose)));
  assert.deepEqual(renderSurfaceModel(compiled,21.3).pixels,renderSurfaceModel(expected,21.3).pixels);
 }
});

test('many distinct wall headings reuse one compiled source and renderer revisions replace placement caches',t=>{
 const browser=installCanvas(t),painter=new SurfacePainter(models,false);t.after(()=>painter.dispose());
 for(const angle of [1.13,2.27,3.31])painter.draw(browser.context,'caravel-side',angle,300,300,1);
 assert.equal(painter.geometry.builds,1);assert.equal(painter.renders,3,'each exact heading retains its own raster');
 const world=new ShipWarsMatch({bots:false}),actor=world.join('wall-cache'),renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 const render=()=>{renderer.update(world.snapshot(),actor.id);renderer.frame(renderer.received+100);return renderer.blueprints.get(world.ships[0].id);};
 const first=render(),geometry=first.geometry;world.ships[0].x+=1;assert.equal(render().geometry,geometry);
 world.ships[0].hardwareRevision++;assert.notEqual(render().geometry,geometry);
 renderer.dispose();assert.equal(renderer.blueprints.size,0);
});

test('the actual raster worker reuses intact/damaged solids across exact headings and repairs',async t=>{
 // This checks cache reuse after warmup. A scheduler pause can consume the entire 2 ms budget.
 const worker=new BrowserWorker(new URL('../src/surface-worker.mjs',import.meta.url),{fixedClock:true});t.after(()=>worker.terminate());
 const receive=message=>new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Wall worker timed out')),10000);
  worker.onmessage=({data})=>{clearTimeout(timeout);resolve(data);};worker.onerror=error=>{clearTimeout(timeout);reject(error);};worker.postMessage(message);
 });
 await receive({models});
 const jobs=[[],[],['hull'],[]].map((damage,i)=>({key:'wall-'+i,kind:'caravel-side',angle:13.7+i*.001,damage,contours:true,slots:['wall']}));
 const images=[],source=compileShipSurfaces(models).get('caravel-side').model;let remaining=jobs;
 while(remaining.length){const batch=await receive({jobs:remaining});assert.ok(batch.images.length>0);images.push(...batch.images);remaining=batch.deferred;}
 assert.equal(images.length,jobs.length);
 assert.deepEqual(images.map(i=>i.geometryBuilds),[1,1,2,2]);assert.deepEqual(images.map(i=>i.geometryHits),[0,1,1,2]);
 for(let i=0;i<images.length;i++){
  const model=damageVariant(jobs[i].kind,jobs[i].damage)??source,compiled=compileSurfaceModel(navalSurfaceModel(jobs[i].kind,model));
  const expected=renderSurfaceModel(compiled,jobs[i].angle);
  assert.deepEqual(images[i].pixels,expected.pixels);assert.deepEqual(images[i].contour,navalOutlineRaster(expected,compiled).contour);
 }
});
