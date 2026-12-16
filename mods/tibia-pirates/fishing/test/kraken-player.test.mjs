import test from 'node:test';import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';import {speciesById} from '../src/catalog.mjs';
import {KrakenPlayerThrows,planKrakenThrow,KRAKEN_PLAYER,ensureThrowComponents} from '../src/kraken-player.mjs';
import {FishingCompetition} from '../src/competition.mjs';import {setupKrakenReview} from '../src/development-kraken.mjs';
const fixture=()=>{const world=new FishingExpedition({seed:42,linkedKraken:true}),actor=world.join('captain');world.start();const ship=world.ships[0],c=world.creatures.find(c=>c.speciesId==='sea-kraken')??world.spawnCreature(speciesById('sea-kraken'));Object.assign(c,{x:ship.x+14,y:ship.y,z:-1,heading:Math.PI});world.creatures=[c];world.stepEncounters(0);const e=world.krakens.get(c.id),arm=e.arms[1];arm.reach=22;return{world,actor,ship,e,arm};};
test('private rescue fixture shoots the existing carrying arm without resetting the voyage',()=>{
 const x=fixture();setupKrakenReview(x.world,'grabs');const held=x.world.krakens.heldPlayer(x.actor.id,x.world.time),position={x:x.actor.krakenMotion.x,y:x.actor.krakenMotion.y,z:x.actor.krakenMotion.z},time=x.world.time,hull=x.ship.hp;
 setupKrakenReview(x.world,'rescue');assert.equal(held.hp,0);assert.equal(x.actor.krakenMotion.mode,'drop');assert.equal(x.world.time,time);assert.equal(x.ship.hp,hull);
 for(const axis of ['x','y','z'])assert.equal(x.actor.krakenMotion[axis],position[axis]);
});
test('carried player leaves the station and remains attached to a freely moving tip',()=>{
 const x=fixture(),physics=new KrakenPlayerThrows(x.world);x.actor.stationId='helm';x.arm.tip={x:300,y:260,z:5};physics.carry(x.actor,x.arm);assert.equal(x.actor.stationId,null);assert.equal(x.actor.krakenMotion.kind,'carried');
 x.arm.target={kind:'player',actorId:x.actor.id,shipId:x.ship.id};x.arm.state='carrying';x.arm.holdUntil=99;x.arm.tip={x:307,y:263,z:8};physics.step(1/30);assert.deepEqual(['x','y','z'].map(k=>x.actor.krakenMotion[k]),[307,263,8]);
 x.arm.hp=0;physics.step(1/30);assert.equal(x.actor.krakenMotion.kind,'thrown');assert.equal(x.actor.krakenMotion.mode,'drop');
});
test('ship throw plans cross two distinct intact objects and the body breaks exactly two objects',()=>{
 const x=fixture();ensureThrowComponents(x.world,x.ship);const plan=planKrakenThrow(x.world,x.e,x.arm,'ship');assert.equal(plan.mode,'ship');assert.equal(new Set(plan.targets).size,2);
 x.arm.tip={...plan.release};const physics=new KrakenPlayerThrows(x.world);physics.launch(x.actor,x.arm,plan);assert.ok(Math.abs(x.actor.krakenMotion.angularVelocity)>1);
 for(let i=0;i<120&&x.actor.krakenMotion;i++){x.world.time+=1/120;physics.step(1/120);}
 const impacts=x.world.events.filter(e=>e.type==='kraken-player-impact');assert.equal(impacts.length,2);assert.equal(new Set(impacts.map(e=>e.objectId)).size,2);assert.ok(impacts.every(e=>x.ship.components.some(c=>c.objectId===e.objectId&&c.destroyed)));
});
test('sea throws choose an open direction, skip on water at speed and finish through normal overboard respawn',()=>{
 const x=fixture(),physics=new KrakenPlayerThrows(x.world),plan=planKrakenThrow(x.world,x.e,x.arm,'sea');x.arm.tip={...plan.release};physics.launch(x.actor,x.arm,plan);let bounces=0,fast=false;
 for(let i=0;i<1800&&x.actor.krakenMotion;i++){x.world.time+=1/120;physics.step(1/120);const m=x.actor.krakenMotion;if(m){bounces=Math.max(bounces,m.bounces);fast ||=m.bounces>0&&Math.hypot(m.vx,m.vy)>25;}}
 assert.ok(bounces>=2&&fast);assert.equal(x.actor.krakenMotion,null);assert.equal(x.actor.dead,true);assert.ok(x.actor.water);assert.ok(x.actor.respawnAt>x.world.time);
 x.world.time=x.actor.respawnAt;x.world.stepBodies(.01);assert.equal(x.actor.dead,false);assert.equal(x.actor.water,null);
});
test('throw randomness is reproducible without advancing ordinary spawn randomness',()=>{
 const a=fixture(),b=fixture(),planA=planKrakenThrow(a.world,a.e,a.arm,'sea'),planB=planKrakenThrow(b.world,b.e,b.arm,'sea');assert.deepEqual(planA,planB);assert.equal(a.world.random(),b.world.random());assert.ok(KRAKEN_PLAYER.minHold===3&&KRAKEN_PLAYER.maxHold===10);
});

test('all three opening arms drift, retain their area attack and can carry/whip/throw players',()=>{
 const f=new FishingExpedition({seed:42,linkedKraken:false}),actor=f.join('p'),ship=f.ships[0],c=f.creatures.find(c=>c.speciesId==='sea-kraken')??f.spawnCreature(speciesById('sea-kraken'));f.creatures=[c];Object.assign(c,{x:ship.x+25,y:ship.y});f.start();f.stepEncounters(0);f.time=4;f.stepEncounters(4);const e=f.krakens.get(c.id),roots=e.arms.map(a=>({x:a.x,y:a.y}));let carried=false,whipped=false,thrown=false,slam=false;
 for(let i=121;i<1200;i++){f.time=i/30;f.stepEncounters(1/30);for(const a of e.arms){a.forceThrowMode='sea';if(a.target?.actorId===actor.id&&a.state==='carrying'){carried=true;assert.ok(a.whipAt-a.caughtAt>=3&&a.whipAt-a.caughtAt<=10);assert.deepEqual(['x','y','z'].map(k=>actor.krakenMotion[k]),['x','y','z'].map(k=>a.tip[k]));}whipped ||=a.state==='whipping';}thrown ||=actor.krakenMotion?.kind==='thrown';slam ||=f.events.some(e=>e.type==='tentacle-impact');if(carried&&whipped&&thrown&&slam)break;}
 assert.ok(carried&&whipped&&thrown&&slam);assert.equal(e.arms.length,3);assert.equal(c.krakenRevealed,false);assert.ok(e.arms.some((a,i)=>Math.hypot(a.x-roots[i].x,a.y-roots[i].y)>.1));
});
test('a carried player follows the tip after its home ship sails away, and arm defeat drops the player',()=>{
 const x=fixture();for(let i=1;i<200&&!x.actor.krakenMotion;i++){x.world.time=i/30;x.world.stepEncounters(1/30);}const grip=x.world.krakens.heldPlayer(x.actor.id,x.world.time);assert.ok(grip);x.ship.x+=100;x.world.time+=.033;x.world.stepEncounters(.033);assert.equal(x.actor.krakenMotion.kind,'carried');assert.ok(Math.hypot(x.actor.krakenMotion.x-x.ship.x,x.actor.krakenMotion.y-x.ship.y)>60);for(let i=0;i<3;i++)x.world.hitTentacle(grip.id);x.world.stepEncounters(0);assert.equal(x.actor.krakenMotion.kind,'thrown');assert.equal(x.actor.krakenMotion.mode,'drop');
});
test('review can switch three/eight arms and stage either real whip launch without persistent damage',()=>{
 const x=fixture();for(const mode of ['opening','linked'])for(const target of ['ship','sea']){
  setupKrakenReview(x.world,mode);assert.equal([...x.world.krakens.values()][0].arms.length,mode==='opening'?3:8);setupKrakenReview(x.world,'throw-'+target);
  const arm=x.world.krakens.heldPlayer(x.actor.id,x.world.time);assert.equal(arm.state,'whipping');assert.equal(arm.throwPlan.mode,target);
  for(let n=0;n<40&&x.actor.krakenMotion.kind==='carried';n++){x.world.time+=1/30;x.world.stepEncounters(1/30);}assert.equal(x.actor.krakenMotion.kind,'thrown');assert.equal(x.actor.krakenMotion.mode,target);
 }
 setupKrakenReview(x.world,'opening');assert.equal(x.actor.krakenMotion,null);assert.ok((x.ship.components??[]).every(c=>!c.destroyed));
});
test('competition throws damage real ship equipment, snapshots are independent and finish clears physics',()=>{
 const w=new FishingCompetition({seed:42,linkedKraken:true}),actor=w.join('p',{team:'azure'}),ship=w.ships[0];w.start();const c=w.creatures.find(c=>c.speciesId==='sea-kraken')??w.spawnCreature(speciesById('sea-kraken'));Object.assign(c,{x:ship.x+14,y:ship.y,z:-1});w.stepEncounters(0);const e=w.krakens.get(c.id),arm=e.arms[1],plan=planKrakenThrow(w,e,arm,'ship');assert.equal(plan.mode,'ship');arm.tip={...plan.release};w.krakenPlayers.launch(actor,arm,plan);
 const snapshot=w.snapshot();snapshot.crew.find(a=>a.id===actor.id).krakenMotion.x=0;assert.notEqual(actor.krakenMotion.x,0);
 for(let i=0;i<120&&actor.krakenMotion;i++){w.time+=1/120;w.krakenPlayers.step(1/120);}assert.equal(w.events.filter(e=>e.type==='kraken-player-impact').length,2);w.finish();assert.equal(actor.krakenMotion,null);assert.equal(w.krakenPlayers.records.size,0);
});
