import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WaterBodyRenderer} from '../../naval/src/water-body-renderer.mjs';
import {SurfacePainter} from '../../naval/src/renderer.mjs';
import {encodeSurfaceHeights} from '../../naval/src/water-material.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {BrowserWorker} from '../../naval/test/helpers/worker.mjs';
import {SPECIES} from '../src/catalog.mjs';
import {depthProfile} from '../src/creature-depth.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingRenderer} from '../src/renderer.mjs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)));
const alpha=pixels=>pixels.reduce((sum,n,i)=>sum+(i%4===3?n:0),0);

test('Fishing retains shared terrain bodies in both water passes and ownership tracking',t=>{
 const browser=installCanvas(t),body={id:'island:large',x:50,y:40},draws=[];
 const view=Object.assign(Object.create(FishingRenderer.prototype),{ctx:browser.context,overview:false,waterInstances:new Map(),viewCreatures:[],viewArms:[],viewShips:[],encounterTime:0,
  collectWaterTerrain(){this.waterInstances.set(body.id,body);},drawEncounterWater(){},drawLeviathanSignals(){},clipAboveWaterHulls(){},
  waterBodies:{request(_p,_c,b){assert.equal(b,body);},reflectionView(){return null;},prepare(bodies,_r,_t,owners){assert.ok(bodies.includes(body));assert.ok(owners.has(body.id));},draw(_ctx,b,layer){draws.push([b.id,layer]);},hasAbove(){return true;}}});
 const state={time:0,cables:[]};view.drawWaterEntities({state,u:1});const items=[];view.drawWorldEntities({state,items,u:1});for(const item of items)item.draw();
 assert.deepEqual(draws,[[body.id,'under'],[body.id,'above']]);
});

test('height-only movement reuses a raster and fallback splits/fades the actual body',t=>{
  const browser=installCanvas(t),water=new WaterBodyRenderer({useGPU:false});t.after(()=>water.dispose());
  const painter=new SurfacePainter({shark:models['sea-great-white-shark']},false,{onSurface:(key,result)=>water.capture(key,result)});t.after(()=>painter.dispose());
  const body={id:'shark',kind:'shark',family:'shark',x:400,y:300,z:-.8,scale:1,worldScale:.04,degrees:0,plane:{height:0,dx:0,dy:0}};
  water.request(painter,browser.context,body);water.prepare([body],null,0);
  const count=painter.renders,first=water.fallbacks.get(body.id),above=alpha(first.top),below=alpha(first.below);assert.ok(above>0&&below>0);
  body.z=-8;water.request(painter,browser.context,body);water.prepare([body],null,1);
  assert.equal(painter.renders,count);assert.equal(alpha(water.fallbacks.get(body.id).top),0);assert.ok(alpha(water.fallbacks.get(body.id).below)<below);
  body.z=4;water.prepare([body],null,2);assert.equal(alpha(water.fallbacks.get(body.id).below),0);assert.ok(alpha(water.fallbacks.get(body.id).top)>above);
  body.z=-8;water.prepare([body],null,2);assert.equal(alpha(water.fallbacks.get(body.id).top),0,'paused depth edits must refresh the fallback');
  water.prepare([],null,2,new Set([body.id]));water.request(painter,browser.context,body);water.prepare([body],null,3,new Set([body.id]));assert.equal(painter.renders,count,'a still-live deep owner keeps its cached geometry');
  water.prepare([],null,3);assert.equal(water.stats().textureBytes,0);assert.equal(water.frames.size,0);assert.equal(water.fallbacks.size,0);
});
test('water frame storage has a byte bound and releases vanished owners',t=>{
  installCanvas(t);const water=new WaterBodyRenderer({useGPU:false});t.after(()=>water.dispose());
  for(let i=0;i<40;i++)water.capture('frame:'+i,{width:512,height:512,pixels:new Uint8Array(4),slots:['owner:'+i],surface:{heights:{pixels:new Uint8Array(4)}}});
  assert.ok(water.stats().textureBytes<=32*2**20);assert.ok(water.frames.size<=16);
  water.prepare([],null,0);assert.equal(water.stats().textureBytes,0);
});
test('real worker height maps exactly match synchronous height extraction',async t=>{
  const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
  const message=()=>new Promise((ok,fail)=>{worker.onmessage=e=>ok(e.data);worker.onerror=fail;});
  let reply=message();worker.postMessage({models:{shark:models['sea-great-white-shark']}});await reply;
  reply=message();worker.postMessage({jobs:[{key:'height',kind:'shark',angle:22.7,slots:['shark'],water:true}]});const result=(await reply).images[0];
  const compiled=compileSurfaceModel(models['sea-great-white-shark']),raster=renderSurfaceModel(compiled,22.7),expected=encodeSurfaceHeights(compiled,raster);
  assert.deepEqual(result.surface.heights,expected);assert.deepEqual(result.pixels,raster.pixels);
});
test('calibration matches editable geometry and competition integrates/snapshots vertical motion',()=>{
  for(const s of SPECIES){const parts=models[s.id].scene.parts,extent=Math.max(...parts.map(p=>p.x+p.sx/2))-Math.min(...parts.map(p=>p.x-p.sx/2)),top=Math.max(...parts.map(p=>p.z+p.sz/2))*s.length/extent;assert.ok(Math.abs(depthProfile(s).top-top)<1e-8,s.id);}
  const world=new FishingCompetition({crewSize:1,seed:42}),before=world.creatures.map(c=>c.z);world.start();for(let i=0;i<15;i++)world.step(1/30);
  assert.ok(world.creatures.some((c,i)=>c.z!==before[i]));assert.ok(world.snapshot().creatures.every(c=>Number.isFinite(c.z)&&Number.isFinite(c.vz)));
});
test('depth-aware picking and pointer aim still map to the unchanged XY collider',t=>{
  const browser=installCanvas(t),world=new FishingExpedition({seed:42}),actor=world.join('depth-aim'),ship=world.ships[0],creature=world.creatures[0];
  world.creatures=[creature];Object.assign(creature,{x:ship.x+12,y:ship.y+7,z:-3});
  const renderer=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,useWaterGPU:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
  renderer.update(world.snapshot(),actor.id);renderer.frame(renderer.received+200);
  const shown=renderer.viewCreatures[0],point=renderer.project(shown.x,shown.y,shown.z);assert.equal(renderer.pickCreature(point.x,point.y)?.id,shown.id);
  const aim=renderer.aimAtCreature(point.x,point.y);assert.ok(Math.hypot(aim.x-shown.x,aim.y-shown.y)<1e-8);
});
