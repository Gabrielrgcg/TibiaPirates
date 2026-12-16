import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FishingRenderer} from '../src/renderer.mjs';
import {krakenReviewExpedition} from '../scripts/preview-kraken-encounter.mjs';
import {setupKrakenReview} from '../src/development-kraken.mjs';
import {linkedArmPoints,LINKED_KRAKEN} from '../src/linked-kraken.mjs';
import {LocalWalker} from '../../naval/src/client-motion.mjs';
import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)));
test('real encounter renderer poses eight separate linked arms with source body art preserved',t=>{
 const browser=installCanvas(t),f=krakenReviewExpedition(),a=f.join('captain');f.start();setupKrakenReview(f,'grabs');
 const before=JSON.stringify(models),r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 r.painter.draw=()=>{};r.update(f.snapshot(),a.id);r.frame(r.received);
 assert.equal(r.viewArms.length,8);assert.equal(new Set(r.viewArms.map(a=>r.tentaclePose(a).pose.revision)).size,8);
 for(const arm of r.viewArms){const p=r.tentaclePose(arm).pose.points,world=linkedArmPoints(arm.encounter,arm,Math.floor(r.encounterTime*12)/12),scale=LINKED_KRAKEN.reach/224;
  assert.ok(Math.abs((world.at(-1).x-arm.x)/scale-p.at(-1).x)<1e-7);assert.equal(p.length,29);
 }
 assert.ok(r.painter.models.has('sea-kraken-linked:0'));assert.equal(JSON.stringify(models),before);
 const player=f.snapshot().crew.find(c=>c.id===a.id),walker=new LocalWalker();walker.phase='live';walker.ship=f.ships[0];
 assert.ok(player.krakenGrab);assert.equal(walker.movable({...player,krakenGrab:null,krakenMotion:null}),true);assert.equal(walker.movable(player),false);
});
test('local review stages show warnings and paired grabs, and a released body can resume swimming',()=>{
 const f=krakenReviewExpedition();f.join('captain');f.start();setupKrakenReview(f,'warning');let e=[...f.krakens.values()][0];assert.ok(e.arms.some(a=>a.state==='warning'));assert.equal(e.arms.some(a=>a.state==='holding'),false);
 setupKrakenReview(f,'grabs');e=[...f.krakens.values()][0];assert.ok(e.arms.some(a=>a.state==='holding'&&a.target.kind==='ship'));assert.ok(e.arms.some(a=>a.state==='carrying'&&a.target.kind==='player'));
 f.krakens.end(e,f.time);f.krakens.resume(f.creatures[0],f.time);assert.equal(e.arms.length,8);assert.ok(e.arms.every(a=>a.state==='roaming'&&a.retractedAt===null));
});

test('surfaced linked arms draw over decks at tip depth without the ordinary creature hull mask',t=>{
 const browser=installCanvas(t),f=krakenReviewExpedition(),a=f.join('captain');f.start();setupKrakenReview(f,'grabs');
 const r=new FishingRenderer(browser.makeCanvas(),{},models,{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>r.dispose());
 r.painter.draw=()=>{};r.update(f.snapshot(),a.id);r.frame(r.received);
 let masks=0;const draws=[];r.clipAboveWaterHulls=()=>masks++;r.waterBodies.hasAbove=()=>true;r.waterBodies.draw=(ctx,body,layer)=>draws.push([body.id,layer]);
 const items=[];r.drawWorldEntities({state:f.snapshot(),items,u:r.unit*r.camera.zoom});
 const arm=r.viewArms.find(a=>a.state==='carrying'&&a.target.kind==='player'),body=r.waterInstances.get('arm:'+arm.id);
 const item=items.find(item=>{draws.length=0;item.draw();return draws.some(([id,layer])=>id===body.id&&layer==='above');});assert.ok(item);
 assert.equal(item.depth,r.project(arm.tip.x,arm.tip.y).y);masks=0;item.draw();assert.equal(masks,0,'linked tips must not be cut out by the hull mask');
 const creatureBody=[...r.waterInstances.values()].find(b=>b.id.startsWith('creature:'));const creatureItem=items.find(item=>{draws.length=0;item.draw();return draws.some(([id])=>id===creatureBody.id);});
 masks=0;creatureItem.draw();assert.equal(masks,1,'ordinary submerged-body occlusion must remain');
});
