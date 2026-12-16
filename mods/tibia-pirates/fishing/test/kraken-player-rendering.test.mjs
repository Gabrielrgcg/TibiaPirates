import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {FishingRenderer} from '../src/renderer.mjs';import {FishingExpedition} from '../src/simulation.mjs';
import {LocalWalker} from '../../naval/src/client-motion.mjs';import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {krakenReviewExpedition} from '../scripts/preview-kraken-encounter.mjs';import {setupKrakenReview} from '../src/development-kraken.mjs';
import {tentacleRoot} from '../src/linked-kraken.mjs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)));
test('world-space Kraken motion disables prediction, interpolates height and preserves full revolutions',t=>{
 const browser=installCanvas(t),f=new FishingExpedition({seed:42}),a=f.join('p');f.start();const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 a.krakenMotion={id:'flight',kind:'thrown',x:100,y:110,z:4,angle:6};const before=f.snapshot();Object.assign(a.krakenMotion,{x:104,y:114,z:8,angle:10});r.viewBefore=before;r.predictedPlayer={local:{x:0,y:0}};r.selected=a.id;
 const p=r.crewPosition(f.snapshot().crew.find(c=>c.id===a.id),f.ships[0],.5);assert.deepEqual(p,{x:102,y:112,z:6,angle:8});
 const w=new LocalWalker();w.phase='live';w.ship=f.ships[0];assert.equal(w.movable(a),false);
});
test('opening arms use independent linked poses and worker completion cannot displace the carried player',t=>{
 const browser=installCanvas(t),f=krakenReviewExpedition(),actor=f.join('p');f.start();setupKrakenReview(f,'opening');setupKrakenReview(f,'grabs');
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());r.painter.draw=()=>{};r.update(f.snapshot(),actor.id);r.frame(r.received);
 const arm=r.viewArms.find(a=>a.target?.actorId===actor.id),pose=r.tentaclePose(arm).pose;assert.equal(r.viewArms.length,3);assert.equal(pose.clip,'linked');assert.ok(!arm.rigged);
 const tip={x:80,y:-10,z:60},key='completed',smoothTip=r.tentaclePose(arm,{smooth:true}).pose.points.at(-1);r.waterBodies.latest.set('arm:'+arm.id,key);r.waterBodies.frames.set(key,{pose:{...pose,points:[tip]}});
 const root=tentacleRoot(arm.encounter,arm),scale=arm.reach/224,world=r.crewPosition(f.snapshot().crew.find(a=>a.id===actor.id),f.ships[0],1);
 assert.deepEqual(world,{x:root.x+smoothTip.x*scale,y:root.y+smoothTip.y*scale,z:root.z+smoothTip.z*scale,angle:0});assert.ok(Math.hypot(world.x-arm.tip.x,world.y-arm.tip.y,world.z-arm.tip.z)<.1);
 let masks=0;r.clipAboveWaterHulls=()=>masks++;r.waterBodies.hasAbove=()=>true;r.waterBodies.draw=()=>{};const items=[];r.drawWorldEntities({state:f.snapshot(),items,u:r.unit});
 const exposed=items.find(i=>i.depth===r.project(arm.tip.x,arm.tip.y).y);assert.ok(exposed);exposed.draw();assert.equal(masks,0);
});
test('held or thrown body owns the camera despite map overview, fleet focus and manual pan',t=>{
 const browser=installCanvas(t),f=new FishingExpedition({seed:42}),a=f.join('p');f.start();a.krakenMotion={id:'flight',kind:'thrown',x:280,y:270,z:8,angle:2};
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());r.painter.draw=()=>{};r.overview=true;r.focusFleet=true;r.focusVortex=true;r.pan={x:90,y:90};r.update(f.snapshot(),a.id);r.frame(r.received);
 assert.equal(r.overview,false);assert.equal(r.camera.x,276);assert.equal(r.camera.y,274);assert.deepEqual(r.pan,{x:0,y:0});const p=r.project(280,270,8);assert.equal(p.x,r.width/2);assert.equal(p.y,r.height*.53+r.camera.offsetY);
 const rotations=[],draws=[];browser.context.rotate=n=>rotations.push(n);r.outfitPainter.draw=(_ctx,actor,x,y)=>draws.push({actor,x,y});
 r.drawCrew(a,{x:280,y:270,z:8,angle:2},0);
 assert.equal(draws.length,1);assert.equal(draws[0].actor.krakenMotion.angle,2,'the skeletal renderer receives the full world rotation');
 assert.deepEqual({x:draws[0].x,y:draws[0].y},p);assert.deepEqual(rotations,[],'the physical rig is not spun a second time as a flat sprite');
});


test('carried camera and visible arm advance between 12Hz samples, independently of worker completion',t=>{
 const browser=installCanvas(t),f=krakenReviewExpedition(),actor=f.join('smooth');f.start();setupKrakenReview(f,'opening');setupKrakenReview(f,'grabs');
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());r.painter.draw=()=>{};r.update(f.snapshot(),actor.id);r.frame(r.received);
 const arm=r.viewArms.find(a=>a.target?.actorId===actor.id),origin={...arm.tip},time=Math.floor(r.encounterTime*12)/12+.005,positions=[],revisions=[],rasterRevisions=[],authority=JSON.stringify(f.snapshot());
 r.perspective={dispose(){}};r.cameraPose={opacity:1};
 for(let i=0;i<6;i++){
  r.encounterTime=time+i/120;arm.tip={...origin,x:origin.x+i*.06};
  const pose=r.tentaclePose(arm,{smooth:true}).pose;revisions.push(pose.revision);rasterRevisions.push(r.tentaclePose(arm).pose.revision);
  positions.push(r.crewPosition(actor,f.ships[0],1));
 }
 assert.equal(new Set(revisions).size,6,'the carried arm must have a new visual pose each render step');assert.equal(new Set(rasterRevisions).size,1,'worker rasters retain their existing cadence');assert.equal(JSON.stringify(f.snapshot()),authority,'visual updates never advance authoritative simulation');assert.ok(r.armPoses.size<=r.viewArms.length*2);
 for(let i=1;i<positions.length;i++){const step=Math.hypot(...['x','y','z'].map(k=>positions[i][k]-positions[i-1][k]));assert.ok(step>.001&&step<.25,JSON.stringify({i,step}));}
 const before=r.crewPosition(actor,f.ships[0],1);r.cameraPose={opacity:0};r.waterBodies.latest.set('arm:'+arm.id,'stale');r.waterBodies.frames.set('stale',{pose:{clip:'linked',points:[{x:900,y:900,z:900}]}});
 assert.deepEqual(r.crewPosition(actor,f.ships[0],1),before,'changing completed P45 images cannot move the camera');
 r.prepareViewEntities({state:{...f.snapshot(),encounters:[]},before:f.snapshot(),alpha:1});assert.equal(r.armPoses.size,0,'removed arms release both cached pose variants');
 actor.krakenMotion={id:'new-throw',kind:'thrown',x:9,y:8,z:7,angle:6};assert.deepEqual(r.crewPosition(actor,f.ships[0],1),{x:9,y:8,z:7,angle:6});
});
