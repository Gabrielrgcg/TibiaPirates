import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
import {FishingRenderer} from '../src/renderer.mjs';import {FishingExpedition} from '../src/simulation.mjs';import {speciesById} from '../src/catalog.mjs';
import {createTentacleModel,poseTentacle,tentacleSkeleton,TENTACLE_LENGTH} from '../src/tentacle-animation.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';import {BrowserWorker} from '../../naval/test/helpers/worker.mjs';
import {KRAKEN_ENCOUNTER as K} from '../src/kraken-encounter.mjs';
import {CAMERA} from '../../naval/src/client-motion.mjs';
const creatures=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url))),hash=r=>createHash('sha256').update(r.pixels).digest('hex');
function game(){const f=new FishingExpedition({seed:42,linkedKraken:false}),a=f.join('p'),s=f.ships[0],c=f.creatures.find(c=>c.speciesId==='sea-kraken')??f.spawnCreature(speciesById('sea-kraken'));f.creatures=[c];Object.assign(c,{x:s.x+25,y:s.y});f.start();f.stepEncounters(0);f.time=5;f.stepEncounters(5);return{f,a,s,c};}
test('Kraken body stays hidden while three tagged tentacle poses render and remain selectable',t=>{
 const browser=installCanvas(t),{f,a}=game(),r=new FishingRenderer(browser.makeCanvas(),{},creatures,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 f.time+=1;f.stepEncounters(1);
 const calls=[];r.painter.draw=(...args)=>calls.push(args);r.update(f.snapshot(),a.id);r.frame(r.received);
 assert.equal(calls.some(c=>String(c[1]).startsWith('sea-kraken')),false);
 const arms=calls.filter(c=>String(c[1]).startsWith('kraken-arm:'));assert.equal(arms.length,3);assert.ok(arms.every(c=>c[9]?.kind==='tentacle'));
 const arm=r.viewArms[0],render=r.tentaclePose(arm),p=render.pose.points[18],scale=(arm.reach??K.reach)/TENTACLE_LENGTH,point=r.project(arm.x+(p.x*Math.cos(render.heading)-p.y*Math.sin(render.heading))*scale,arm.y+(p.x*Math.sin(render.heading)+p.y*Math.cos(render.heading))*scale,r.seaLevelAt(arm)+render.offset+p.z*scale);assert.equal(r.pickCreature(point.x,point.y)?.id,arm.id);
});
test('actual worker handles tagged tentacle deformation at arbitrary headings identically to the synchronous renderer',async t=>{
 const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
 const message=()=>new Promise((ok,fail)=>{worker.onmessage=e=>ok(e.data);worker.onerror=fail;});const model=createTentacleModel('spiral');
 let reply=message();worker.postMessage({models:{'kraken-arm:spiral':model}});await reply;
 const pose={kind:'tentacle',clip:'attack',time:1.08,points:tentacleSkeleton('spiral','attack',1.08)};reply=message();worker.postMessage({jobs:[{key:'arm:test',kind:'kraken-arm:spiral',angle:137.3,pose,slots:['arm']} ]});
 const result=(await reply).images[0];assert.equal(hash(result),hash(renderSurfaceModel(compileSurfaceModel(poseTentacle(model,pose)),137.3)));
});
test('tentacle pose cache is bounded to 24 rasters and retains an independent last completed frame',t=>{
 const browser=installCanvas(t),r=new FishingRenderer(browser.makeCanvas(),{},creatures,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 for(let i=0;i<40;i++)r.painter.draw(r.ctx,'kraken-arm:spiral',22.7,300,300,1,1,'arm:1','animated-arm',{kind:'tentacle',clip:'idle',time:i/12,points:tentacleSkeleton('spiral','idle',i/12)});
 assert.equal([...r.painter.cache.keys()].filter(k=>k.startsWith('kraken-arm:')).length,24);
 assert.ok(r.painter.fallbacks.get('arm:1').image);assert.ok(r.painter.cache.size<=192);
});


import {renderSurfacePose} from '../../naval/src/surface-pose.mjs';
test('waterline clipping hides submerged primitive pixels in both rendering paths',async t=>{
 const model=createTentacleModel(),points=tentacleSkeleton('spiral','idle',.3),pose={kind:'tentacle',clip:'idle',time:.3,points,waterline:60};
 const compiled=compileSurfaceModel(poseTentacle(model,{clip:'idle',time:.3}));
 const full=renderSurfaceModel(compiled,41),masked=renderSurfacePose(compiled,41,undefined,pose);
 assert.ok(masked.pixels.filter((v,i)=>i%4===3&&v).length<full.pixels.filter((v,i)=>i%4===3&&v).length);
 const worker=new BrowserWorker(new URL('../../naval/src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
 const message=()=>new Promise((ok,fail)=>{worker.onmessage=e=>ok(e.data);worker.onerror=fail;});let reply=message();worker.postMessage({models:{'kraken-arm:spiral':model}});await reply;
 reply=message();worker.postMessage({jobs:[{key:'masked',kind:'kraken-arm:spiral',angle:41,pose,slots:['arm']}]});assert.equal(hash((await reply).images[0]),hash(masked));
});

test('a slow worker keeps the last visible arm image when its pose and heading change',t=>{
 const browser=installCanvas(t),old=Object.getOwnPropertyDescriptor(globalThis,'Worker');let worker;
 globalThis.Worker=class{constructor(){worker=this;this.messages=[];}postMessage(m){this.messages.push(m);}terminate(){}};
 t.after(()=>{if(old)Object.defineProperty(globalThis,'Worker',old);else delete globalThis.Worker;});
 const r=new FishingRenderer(browser.makeCanvas(),{},creatures);t.after(()=>r.dispose());const p=r.painter;
 const pose={kind:'tentacle',clip:'idle',time:0,points:tentacleSkeleton('spiral','idle',0)};
 p.draw(r.ctx,'kraken-arm:spiral',0,200,200,1,1,'arm:test','arm-animation',pose);p.flush();
 const job=worker.messages[1].jobs[0],result=renderSurfaceModel(compileSurfaceModel(poseTentacle(createTentacleModel(),pose)),0);
 worker.onmessage({data:{images:[{...job,...result}]}});const image=p.fallbacks.get('arm:test').image;
 const draws=[];browser.context.drawImage=im=>draws.push(im);
 for(let i=1;i<5;i++)p.draw(r.ctx,'kraken-arm:spiral',i*3,200,200,1,1,'arm:test','arm-animation',{...pose,time:i/12,points:tentacleSkeleton('spiral','idle',i/12)});
 assert.equal(draws.length,4);assert.ok(draws.every(im=>im===image));assert.equal(p.pending.size,1);
});

test('fishing uses a pixel chart while preserving combat zoom and tentacle state',t=>{
 const browser=installCanvas(t),{f,a}=game(),r=new FishingRenderer(browser.makeCanvas(),{},creatures,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 r.painter.draw=()=>{};r.zoom=.3;r.update(f.snapshot(),a.id);
 for(let i=0;i<15;i++)r.frame(r.received+i*100,.1);
 assert.equal(r.zoom,CAMERA.minimum);assert.ok(r.width/(r.unit*r.camera.zoom)<=90);assert.ok(r.height/(r.unit*r.camera.zoom)<=55);assert.equal(r.camera.offsetY,0);
 const arms=r.viewArms.map(a=>a.id);assert.equal(arms.length,3,'camera limits never remove authoritative tentacles');
 const camera={...r.camera};r.toggleChart();for(let i=15;i<30;i++)r.frame(r.received+i*100,.1);
 assert.equal(r.overview,true);assert.deepEqual(r.camera,camera,'the pixel chart never zooms the game camera out');assert.ok(r.chartView);assert.deepEqual(r.viewArms.map(a=>a.id),arms);
 r.toggleChart();r.frame(r.received+3100,.1);assert.ok(r.width/(r.unit*r.camera.zoom)<=90);
});

test('ship and creature fallback traffic cannot evict an active arm last-completed image',t=>{
 const browser=installCanvas(t),r=new FishingRenderer(browser.makeCanvas(),{},creatures,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 const p=r.painter,pose={kind:'tentacle',clip:'idle',time:0,points:tentacleSkeleton('spiral','idle',0)};
 p.draw(r.ctx,'kraken-arm:spiral',0,200,200,1,1,'arm:test','arm-animation',pose);
 const saved=p.fallbacks.get('arm:test'),source=[...p.cache.values()][0];
 for(let i=0;i<80;i++)p.remember('vessel:'+i,'frame:'+i,'hull:pose','hull',source);
 assert.equal(p.fallbacks.get('arm:test'),saved);assert.equal(p.fallbacks.size,65);
});

test('P45 tentacle picking projects and returns the same sampled water height', () => {
  const arm = {hp: 1, x: 10, y: 20, reach: TENTACLE_LENGTH};
  let samples = 0;
  const renderer = {
    viewArms: [arm], unit: 1, camera: {zoom: 1},
    tentaclePose: () => ({heading: 0, offset: 2, pose: {waterline: 0, points: [
      {x: 0, y: 0, z: -1}, {x: 0, y: 0, z: 1}, {x: 0, y: 0, z: 2}
    ]}}),
    seaLevelAt(point) { assert.equal(point, arm); samples++; return 3; },
    project(x, y, z) { return {x: z === 7 ? x : -100, y}; }
  };
  assert.deepEqual(FishingRenderer.prototype.pickCreature.call(renderer, 10, 20)?.aim, {x: 10, y: 20, z: 7});
  assert.equal(samples, 1);
});
