import {finishSinkingAftermath} from '../../naval/test/helpers/sinking-aftermath.mjs';
import {seaHeight} from '../../naval/src/weapon-ballistics.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition,segmentCreatureHit} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {speciesById,catchValue} from '../src/catalog.mjs';
import {KRAKEN_ENCOUNTER,strikePath,strikeHitsShip,armAnimation,animatedArmPoints} from '../src/kraken-encounter.mjs';
import {createLoad} from '../../naval/src/rigid-body.mjs';
const fixture=(competition=false)=>{
  const f=competition?new FishingCompetition({seed:42,linkedKraken:false}):new FishingExpedition({seed:42,linkedKraken:false});
  const actor=f.join('captain',{team:'azure'}),ship=f.ships[0];
  const c=f.creatures.find(c=>c.speciesId==='sea-kraken')??f.spawnCreature(speciesById('sea-kraken'));
  f.creatures=[c];if(competition)f.allCreatures=f.creatures;
  Object.assign(c,{x:ship.x+25,y:ship.y,vx:0,vy:0,nextAttack:0});
  return {f,actor,ship,c};
};
function advance(f,time){const dt=Math.max(0,time-f.time);f.time=time;f.stepEncounters(dt);}
function opening(x){x.f.start();advance(x.f,0);advance(x.f,4);return x.f.krakens.get(x.c.id);}
function destroy(f,arm){for(let i=0;i<3;i++)assert.ok(f.hitTentacle(arm.id));}

test('Kraken starts concealed, cannot be hooked or hit, and does not activate in harbor',()=>{
  const {f,c,ship}=fixture();advance(f,10);
  assert.equal(f.krakens.get(c.id).phase,'hidden');
  assert.equal(f.snapshot().creatures.some(x=>x.id===c.id),false);
  assert.equal(f.hookCreature(c,ship.harpoons[0].id),false);
  assert.equal(segmentCreatureHit({x:c.x-20,y:c.y},{x:c.x+20,y:c.y},c),null);
  assert.equal(f.snapshot().encounters[0].arms.length,0);
});

test('nearest sailing ship triggers once, four-second water transition precedes three valid roots',()=>{
  const x=fixture(true),{f,c,ship}=x;Object.assign(f.ships[1],{x:c.x+5,y:c.y});
  f.start();advance(f,0);const e=f.krakens.get(c.id);
  assert.equal(e.phase,'darkening');assert.equal(e.triggerShipId,f.ships[1].id);
  advance(f,2);assert.equal(e.waterStrength,.5);assert.equal(e.arms.length,0);
  advance(f,4);assert.equal(e.phase,'tentacles');assert.equal(e.arms.length,3);
  assert.deepEqual(e.arms.map(a=>a.variant),['spiral','serpent','hook']);
  for(const a of e.arms){assert.equal(a.hp,15);assert.ok(a.x>0&&a.x<f.map.width&&a.y>0&&a.y<f.map.height);}
  const roots=e.arms.map(a=>[a.x,a.y]);ship.x+=10;advance(f,4.1);assert.ok(e.arms.some((a,i)=>Math.hypot(a.x-roots[i][0],a.y-roots[i][1])>0));assert.ok(e.arms.every((a,i)=>Math.hypot(a.x-roots[i][0],a.y-roots[i][1])<.15));
});

test('three harpoon hits retract an arm without cable, catch, currency or body damage',()=>{
  const x=fixture(),e=opening(x),arm=e.arms[0],before=catchValue(x.c);
  assert.equal(x.f.hitTentacle(arm.id),true);assert.equal(arm.hp,10);
  x.f.hitTentacle(arm.id);x.f.hitTentacle(arm.id);
  assert.equal(arm.hp,0);assert.ok(arm.retractedAt!==null);assert.equal(arm.attack,null);
  assert.equal(x.f.hitTentacle(arm.id),false);assert.equal(x.f.cables.length,0);assert.equal(x.f.cargo.length,0);
  assert.equal(x.c.hp,4200);assert.equal(catchValue(x.c),before);
  assert.equal(x.f.krakens.get(x.c.id).phase,'tentacles');
});

test('all three defeats atomically cancel strikes, then two-second emergence exposes the unchanged body',()=>{
  const x=fixture(),e=opening(x);advance(x.f,5);
  for(const a of e.arms)destroy(x.f,a);
  assert.equal(e.phase,'emerging');assert.ok(e.arms.every(a=>a.attack===null));
  assert.equal(x.f.hookCreature(x.c,x.ship.harpoons[0].id),false);
  advance(x.f,6.99);assert.equal(e.phase,'emerging');
  advance(x.f,7);assert.equal(e.phase,'revealed');
  assert.ok(x.f.snapshot().creatures.some(c=>c.id===x.c.id));
  assert.ok(x.f.hookCreature(x.c,x.ship.harpoons[0].id));
});

test('attack warnings lock heading and point; impact damages actual hull once, and can be dodged',()=>{
  const x=fixture(),e=opening(x),arm=e.arms[0];advance(x.f,5);
  assert.ok(arm.attack);const attack=structuredClone(arm.attack),hp=x.ship.hp;
  x.ship.y+=40;advance(x.f,attack.impactAt);
  assert.equal(x.ship.hp,hp);assert.equal(arm.attack.heading,attack.heading);assert.deepEqual(arm.attack.point,attack.point);
  const path=strikePath(arm,attack.heading);Object.assign(x.ship,path[Math.floor(path.length/2)]);x.ship.phase='sailing';
  const hits=strikeHitsShip(arm,x.ship,attack.heading);assert.equal(hits,true);
  advance(x.f,attack.impactAt);assert.equal(x.ship.hp,hp,'an already resolved strike cannot hit a ship that sailed back');
});

test('an impact on a rotated hull applies exactly 25 hull damage and never damages crew',()=>{
  const x=fixture(),e=opening(x),arm=e.arms[0];advance(x.f,5);
  const hit=arm.attack,point=strikePath(arm,hit.heading)[15];Object.assign(x.ship,{...point,heading:.61});
  const hp=x.ship.hp,crew=x.f.crew.map(a=>a.hp);advance(x.f,hit.impactAt);assert.equal(x.ship.hp,hp-25);
  advance(x.f,hit.impactAt+.01);assert.equal(x.ship.hp,hp-25);assert.deepEqual(x.f.crew.map(a=>a.hp),crew);
});

test('retreat preserves defeated and damaged arms, and reacquisition never delivers an overdue instant hit',()=>{
  const x=fixture(),e=opening(x);destroy(x.f,e.arms[0]);x.f.hitTentacle(e.arms[1].id);
  x.ship.x+=200;advance(x.f,40);const hp=x.ship.hp;assert.equal(e.arms[0].hp,0);assert.equal(e.arms[1].hp,10);
  Object.assign(x.ship,e.anchor);advance(x.f,41);assert.equal(x.ship.hp,hp);
  assert.ok(e.arms.filter(a=>a.attack).every(a=>a.attack.impactAt>=42.8));
});

test('surfaced Kraken pursues and attacks without a cable, but respects the encounter leash',()=>{
  const x=fixture(),e=opening(x);for(const a of e.arms)destroy(x.f,a);advance(x.f,6);
  Object.assign(x.c,{x:x.ship.x+6,y:x.ship.y,nextAttack:0});
  const loads=()=>new Map([[x.ship.id,createLoad()],[x.c.id,createLoad()]]);
  x.f.addAdditionalForces(.01,loads());assert.ok(x.c.attackAt>x.f.time);
  x.ship.x=e.anchor.x+130;x.c.attackAt=null;x.f.addAdditionalForces(.01,loads());assert.equal(x.c.attackAt,null);
});

test('competition arm hits are shared, do not claim the body, and normal first-body-hook ownership is retained',()=>{
  const x=fixture(true),e=opening(x);
  for(const a of e.arms)destroy(x.f,a);advance(x.f,6);assert.equal(x.c.claimedBy,undefined);
  Object.assign(x.c,{x:x.ship.x+7,y:x.ship.y});
  assert.ok(x.f.hookCreature(x.c,x.ship.harpoons[0].id,{x:x.c.x,y:x.c.y},x.ship.team));
  const other=x.f.ships[1];assert.equal(x.f.hookCreature(x.c,other.harpoons[0].id,{x:x.c.x,y:x.c.y},other.team),false);
});

test('late snapshots are complete independent copies, and voyage end cancels attacks and fades water',()=>{
  const x=fixture(),e=opening(x);advance(x.f,5);
  const snap=x.f.snapshot();assert.equal(snap.encounters[0].arms.length,3);snap.encounters[0].arms[0].hp=999;
  assert.equal(e.arms[0].hp,15);x.f.finish();assert.ok(e.arms.every(a=>a.attack===null));
  x.f.step(1);x.f.step(1);assert.ok(x.f.snapshot().encounters[0].waterStrength<1);
});

test('posed strike and animation share one impact moment and a bounded twelve-metre reach',()=>{
  assert.equal(KRAKEN_ENCOUNTER.damage,25);assert.equal(KRAKEN_ENCOUNTER.warning,1.8);
  const arm={variant:'spiral',x:0,y:0,bornAt:0,hp:15,attack:{warningAt:1,impactAt:2.8,heading:.4}};
  const pose=armAnimation(arm,2.8);assert.equal(pose.clip,'attack');assert.ok(Math.abs(pose.time-1.08)<1e-8);
  assert.ok(strikePath(arm,.4).every(p=>Math.hypot(p.x,p.y)<=12.01));
});

test('real harpoon sweeps hit arms in either mode and simultaneous finishing shots cancel same-tick strikes',()=>{
 for(const competition of [false,true]){
  const x=fixture(competition),e=opening(x);x.f.time=5;
  for(const arm of e.arms){arm.hp=5;arm.attack={heading:arm.heading,warningAt:3.2,impactAt:5,point:{...x.ship},applied:false};
   const p=animatedArmPoints(arm,x.f.krakens.time,seaHeight(x.f,arm))[18];
   x.f.projectiles.push({id:arm.id+'-shot',kind:'harpoon',team:x.ship.team,weaponId:x.ship.harpoons[0].id,x:p.x-.01,y:p.y,z:p.z,vz:0,vx:40,vy:0,age:0,ttl:1.5});
  }
  const hp=x.ship.hp;x.f.stepFishingProjectiles(.1);x.f.stepEncounters(.1);
  assert.equal(x.f.projectiles.length,0);assert.equal(e.phase,'emerging');assert.equal(x.ship.hp,hp);assert.equal(x.f.cables.length,0);
 }
});

test('competition keeps unique creature identities when additional teams are populated',()=>{
 const f=new FishingCompetition({seed:42});assert.equal(new Set(f.creatures.map(c=>c.id)).size,f.creatures.length);
});

import {captureEligibility} from '../src/simulation.mjs';
import {fishingTargets,encounterLabel} from '../src/encounter-view.mjs';
test('concealed targets are absent from snapshots and bot orders, and arms cannot be secured',()=>{
 const x=fixture();x.f.start();const bot=x.f.crew.find(a=>a.bot);
 assert.throws(()=>x.f.assignBot(bot.id,{job:'harpoon',targetId:x.c.id}),/exposed/);
 x.f.stepEncounters(0);advance(x.f,4);const arm=x.f.krakens.get(x.c.id).arms[0];
 assert.equal(fishingTargets(x.f.snapshot()).length,3);assert.ok(encounterLabel(x.f.snapshot().encounters[0]).includes('3 / 3'));
 assert.match(captureEligibility(x.ship,arm,{},0,6),/cannot be secured/);
 assert.equal(x.f.hookCreature(arm,x.ship.harpoons[0].id),false);
 x.f.assignBot(bot.id,{job:'harpoon',targetId:arm.id});assert.equal(x.f.orders[bot.id].targetId,arm.id);
});

test('root placement avoids rotated ships and stays in bounds near map edges',()=>{
 const x=fixture(true);Object.assign(x.ship,{x:12,y:12,heading:.78});Object.assign(x.c,{x:20,y:20});
 Object.assign(x.f.ships[1],{x:24,y:12,heading:1.9});const e=opening(x);
 for(const arm of e.arms){assert.ok(arm.x>=2&&arm.y>=2);assert.ok(arm.x<=x.f.map.width-2&&arm.y<=x.f.map.height-2);}
 assert.equal(new Set(e.arms.map(a=>a.x+':'+a.y)).size,3);
});

test('a sinking ship does not trigger an encounter or receive an opening strike',()=>{
 const x=fixture();x.ship.phase='sinking';x.f.start();advance(x.f,1);assert.equal(x.f.krakens.get(x.c.id).phase,'hidden');
});

test('capturing a revealed Kraken fades the water without minting tentacle rewards',()=>{
 const x=fixture(),e=opening(x);for(const a of e.arms)destroy(x.f,a);advance(x.f,6);
 const reward=catchValue(x.c);x.c.state='secured';advance(x.f,6.1);assert.equal(e.phase,'ended');advance(x.f,8.1);assert.equal(e.waterStrength,0);
 assert.equal(catchValue(x.c),reward);assert.equal(x.f.finish().value,0,'an unsecured body is not a free reward');
});

test('a fatal slam cancels the entire opening immediately, including later arms in the same tick',()=>{
 const x=fixture(),e=opening(x);advance(x.f,5);const arm=e.arms[0],point=strikePath(arm,arm.attack.heading)[15];
 Object.assign(x.ship,{...point,hp:1});advance(x.f,arm.attack.impactAt);
 assert.equal(x.f.phase,'aftermath');assert.ok(e.arms.every(a=>a.attack===null));finishSinkingAftermath(x.f);assert.equal(x.f.phase,'finished');
});

test('releasing a captured Kraken preserves cleared arms and restores the surfaced encounter',()=>{
 const x=fixture(),e=opening(x);for(const a of e.arms)destroy(x.f,a);advance(x.f,6);x.c.state='secured';advance(x.f,6.1);
 assert.equal(e.phase,'ended');x.f.releaseCatch(x.c.id);assert.equal(e.phase,'revealed');assert.ok(e.arms.every(a=>a.hp===0));
});
