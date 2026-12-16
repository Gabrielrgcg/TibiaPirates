import test from 'node:test';
import assert from 'node:assert/strict';
import {CameraController} from '../src/camera.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {COLLISION,resolveHullCollision} from '../src/ship-collision.mjs';
import {primitiveEntry,harpoonTerrainHit,tetherEnd} from '../src/harpoon-tether.mjs';
import {shoalModels} from '../src/shoal-models.mjs';

test('C camera cycle has only third person and P45',()=>{
 const c=new CameraController();c.cycle(0);assert.equal(c.mode,'third');c.cycle(1);assert.equal(c.mode,'p45');
 assert.throws(()=>c.select('first',2));
});
test('a swept harpoon hit creates an authoritative fish tether, and death removes it',()=>{
 const w=new ShipWarsMatch({bots:false}),ship=w.ships[0],fish=w.creatures[0],weapon=ship.harpoons[0];w.phase='live';
 Object.assign(fish,{x:ship.x+20,y:ship.y,z:-1,heading:0,hp:100});
 w.projectiles=[{id:'test-shot',kind:'harpoon',team:ship.team,weaponId:weapon.id,x:fish.x-8,y:fish.y,z:fish.z,vx:240,vy:0,vz:0,age:0,ttl:1,damage:15}];
 w.stepWeaponProjectiles(.05);assert.equal(w.projectiles.length,0);assert.equal(w.tethers.length,1);assert.equal(fish.hp,85);assert.equal(w.tethers[0].targetId,fish.id);
 fish.hp=0;w.stepTethers(.1,new Map());assert.equal(w.tethers.length,0);
});
test('rounded terrain rejects empty corners and transformed rock/coral surfaces can be tethered',()=>{
 for(const kind of ['Sphere','Cylinder']){
  const part={kind,sx:2,sy:2,sz:2};assert.equal(primitiveEntry(part,{x:.9,y:.9,z:-2},{x:.9,y:.9,z:2}),null);
  assert.ok(primitiveEntry(part,{x:0,y:0,z:-2},{x:0,y:0,z:2})!==null);
 }
 for(const model of ['rock-1','coral-1']){
  assert.ok(shoalModels[model]);const island={id:model,model,x:100,y:100,z:0,heading:.7,scale:2},part=shoalModels[model].scene.parts[0];
  const c=Math.cos(island.heading),s=Math.sin(island.heading),x=part.x/16,y=part.y/16,z=part.z/16;
  const center={x:100+x*c-y*s,y:100+x*s+y*c,z};
  const hit=harpoonTerrainHit({islands:[island]},{...center,x:center.x-10},{...center,x:center.x+10});assert.equal(hit?.terrain,island);
 }
});
test('reeling, cutting and range loss operate on creature tethers without capture state',()=>{
 const w=new ShipWarsMatch({bots:false}),actor=w.join('angler'),ship=w.ships.find(s=>s.team===actor.team),weapon=ship.harpoons[0],fish=w.creatures[0];
 Object.assign(fish,{x:ship.x+20,y:ship.y,heading:.5,z:-2});actor.stationId=weapon.id;actor.inputTime=w.time;actor.input={reel:true};
 w.attachHarpoon({team:ship.team,weaponId:weapon.id},fish,fish,'creature');const length=w.tethers[0].length;
 const loads=new Map([ship,fish].map(b=>[b.id,{x:0,y:0,torque:0}]));w.stepTethers(1,loads);assert.ok(w.tethers[0].length<length);
 const end=tetherEnd(fish,w.tethers[0]);assert.equal(end.z,fish.z);assert.equal(fish.state,'roaming');
 actor.input={cut:true};w.stepTethers(.1,loads);assert.equal(w.tethers.length,0);
 actor.input={};w.attachHarpoon({team:ship.team,weaponId:weapon.id},fish,fish,'creature');fish.x+=1000;w.stepTethers(.1,loads);assert.equal(w.tethers.length,0);
});
test('deck knockback, knockdown and death preserve the selected camera and chart',()=>{
 for(const actor of [{knockback:{x:30,y:30},knockdown:{}},{dead:true,ragdoll:{}}]){
  const c=new CameraController();c.observe({id:'watch',phase:'live',actor},0);assert.equal(c.mode,'p45');
  c.setChart(true,1);c.observe({id:'watch',phase:'live',actor},2);assert.equal(c.chart,true);
 }
});

test('falling into water forces third person until respawn, including chart and manual overrides',()=>{
 const c=new CameraController(),observe=(actor,time)=>c.observe({id:'watch',phase:'live',actor},time);
 observe({dead:true,water:{x:3,y:5}},0);assert.equal(c.mode,'third');c.cycle(1);c.setChart(true,1);assert.equal(c.mode,'third');assert.equal(c.chart,false);
 observe({dead:true,water:{x:4,y:5}},2);assert.equal(c.mode,'third');observe({dead:false},3);assert.equal(c.mode,'p45');
 c.select('third',4);observe({knockdown:{}},5);observe({},6);assert.equal(c.mode,'third');
});

test('kraken carry and throw still frame in third person with automatic creature cameras disabled',()=>{
 const c=new CameraController();c.configure({cinematic:false});
 c.observe({id:'watch',phase:'live',actor:{krakenMotion:{id:'grip',kind:'carried'}}},0);assert.equal(c.mode,'third');
 c.observe({id:'watch',phase:'live',actor:{krakenMotion:{id:'grip',kind:'thrown'}}},1);assert.equal(c.mode,'third');
 c.configure({cinematic:false});assert.equal(c.mode,'third');
 assert.equal(c.trackShip({kind:'thrown'},{x:10,y:0,z:8},{x:0,y:0,z:1},.05),false);
 c.observe({id:'watch',phase:'live',actor:{}},2);assert.equal(c.mode,'third');
 c.observe({id:'watch',phase:'live',actor:{respawnSerial:1}},3);assert.equal(c.mode,'p45');
});

test('a fresh voyage clock releases a kraken lock even when a standalone host has no match id',()=>{
 const c=new CameraController();c.observe({time:20,actor:{krakenMotion:{id:'grip',kind:'carried'}}},0);assert.equal(c.mode,'third');
 c.observe({time:0,actor:{}},1);assert.equal(c.mode,'p45');
});
test('solid terrain deals three times the previous energy damage without changing the impulse',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.ships[0];Object.assign(a,{x:0,y:0,heading:0,vx:0,vy:4,turnRate:0});
 const b={id:'rock',fixed:true,x:0,y:4,heading:0,vx:0,vy:0,turnRate:0,geometry:{radius:10,bowTips:[],polygons:[[{x:-10,y:-1},{x:10,y:-1},{x:10,y:1},{x:-10,y:1}]]}};
 const hit=resolveHullCollision(a,b);assert.ok(hit?.energyLost>0);assert.equal(hit.damageA,hit.energyLost/COLLISION.energyPerHp*3);assert.equal(hit.damageB,0);
});
test('harpoons attach to fish and fixed terrain and pull without capture',()=>{
 const w=new ShipWarsMatch({bots:false}),ship=w.ships[0],weapon=ship.harpoons[0],fish=w.creatures[0];
 Object.assign(fish,{x:ship.x+20,y:ship.y,z:-1,hp:100});
 assert.equal(typeof w.attachHarpoon,'function');
 w.attachHarpoon({team:ship.team,weaponId:weapon.id},fish,fish,'creature');assert.equal(w.tethers[0].targetKind,'creature');
 const loads=new Map([ship,fish].map(b=>[b.id,{x:0,y:0,torque:0}]));w.tethers[0].length=1;w.stepTethers(.1,loads);
 assert.ok(Math.hypot(loads.get(fish.id).x,loads.get(fish.id).y)>0);assert.equal(fish.state,'roaming');assert.equal(fish.hp,100);
 w.tethers=[];const rock={id:'rock',x:ship.x+20,y:ship.y,z:0,heading:0};w.map.islands=[rock];
 w.attachHarpoon({team:ship.team,weaponId:weapon.id},rock,{x:rock.x,y:rock.y,z:1},'terrain');w.tethers[0].length=1;
 w.stepTethers(.1,loads);assert.equal(w.tethers.length,1);assert.ok(Math.hypot(loads.get(ship.id).x,loads.get(ship.id).y)>0);
});
