import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
import {NatureCall,NATURE_CALL} from '../src/nature-call.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {speciesById} from '../src/marine-species.mjs';
import {LeviathanController,LEVIATHAN} from '../../fishing/src/leviathan.mjs';
import {marineBodyHit} from '../src/marine-life.mjs';
import {creatureRenderModels} from '../../fishing/src/renderer.mjs';
import {linkedArmPoints} from '../../fishing/src/linked-kraken.mjs';

const summoned = roll => {
  const world=new ShipWarsMatch({bots:false,duration:1000});
  world.natureCall=new NatureCall(world,{random:()=>roll});
  const actor=world.join('caller',{team:'azure'});
  actor.heroLoadout={cardId:roll>.9?'sea-leviathan':'sea-kraken',itemId:'net'};world.natureCall.cast(actor);
  return {world,actor,creature:world.creatures.find(c=>c.summon)};
};

test('normal fishing always uses the articulated Kraken and a following Leviathan body',()=>{
  const world=new FishingExpedition({seed:42});
  const kraken=world.creatures.find(c=>c.speciesId==='sea-kraken')??world.spawnCreature(speciesById('sea-kraken'));
  const leviathan=world.creatures.find(c=>c.speciesId==='sea-leviathan')??world.spawnCreature(speciesById('sea-leviathan'));
  assert.equal(kraken.riggedKraken,true);
  assert.equal(world.krakens.get(kraken.id).arms.length,8);
  assert.equal(leviathan.serpentine,true);assert.equal(leviathan.bodyPath.length,11);
});

test('the rigid Kraken and rigid Leviathan are never registered as playable render models',()=>{
  const source=JSON.parse(readFileSync(new URL('../../fishing/assets/creatures.json',import.meta.url)));
  const models=creatureRenderModels(source);
  assert.ok(!Object.keys(models).some(k=>/^sea-(kraken|leviathan):/.test(k)));
  assert.ok(models['sea-kraken-linked:0']);assert.ok(models['sea-leviathan-chain'].rig);
  const groups=new Set(source['sea-kraken'].scene.groups.filter(g=>['Arms','Suckers','Feeding tentacles'].includes(g.name)).map(g=>g.id));
  assert.ok(models['sea-kraken-linked:0'].scene.parts.every(p=>!groups.has(p.group)));
});

test('Nature Call Kraken has eight moving arms, never targets allies and cleans up its controller',()=>{
  const {world,creature}=summoned(.7);
  assert.equal(creature.riggedKraken,true);
  const encounter=world.krakens.get(creature.id);assert.equal(encounter.arms.length,8);
  const before=structuredClone(encounter.arms.map(a=>a.tip));
  world.time=3;world.natureCall.step();world.natureCall.advanceMythics(1/30);
  assert.notDeepEqual(encounter.arms.map(a=>a.tip),before);
  for(const arm of encounter.arms)if(arm.target)assert.equal(arm.target.shipId,world.ships[1].id);
  assert.equal(world.snapshot().encounters.length,1);
  world.time=creature.summon.expiresAt+NATURE_CALL.dive;world.natureCall.step();
  assert.equal(world.krakens.size,0);
});

test('Nature Call Leviathan follows its head and completes a real breach before retreating',()=>{
  const {world,creature}=summoned(.95),enemy=world.ships[1],own=world.ships[0];
  for(const ship of world.ships){for(const sail of ship.sails)sail.deployment=0;ship.hp=ship.maxHp=10000;}
  for(const c of world.creatures)c.predator=false;
  world.environment.sample=()=>({height:0,current:{x:0,y:0},wind:{x:0,y:0}});
  assert.equal(creature.serpentine,true);
  const phases=new Set();let highest=-Infinity,tailAboveHead=false;
  for(let i=0;i<16*30;i++) {
    world.step(1/30);if(creature.breach)phases.add(creature.breach.phase);
    highest=Math.max(highest,creature.z);
    tailAboveHead ||=creature.vz<0&&creature.bodyPath.slice(1).some(p=>p.z>creature.z+1);
  }
  assert.ok(phases.has('warning')&&phases.has('leaping')&&phases.has('recovering'));
  assert.ok(highest>8);assert.ok(tailAboveHead);assert.ok(enemy.hp<enemy.maxHp);assert.equal(own.hp,own.maxHp);
  assert.ok(world.snapshot().creatures.find(c=>c.id===creature.id).bodyPath);
});

test('projectiles collide with the curved body rather than the obsolete rigid silhouette',()=>{
  const {creature}=summoned(.95);
  creature.bodyPath=Array.from({length:11},(_,i)=>({x:creature.x-i*2,y:creature.y+i,z:-2}));
  const p=creature.bodyPath[7];assert.notEqual(marineBodyHit({...p,y:p.y-1},{...p,y:p.y+1},creature),null);
});

test('battle harpoons hit enemy articulated arms and pass through friendly summons',()=>{
  const {world,creature}=summoned(.7);world.time=3;world.natureCall.step();world.natureCall.advanceMythics(.01);
  const e=world.krakens.get(creature.id),arm=e.arms[0],point=linkedArmPoints(e,arm,world.time)[20];
  const shot=team=>({id:'arm-shot',kind:'harpoon',team,x:point.x-.02,y:point.y,z:point.z,vx:1,vy:0,vz:0,age:0,ttl:1,damage:15});
  world.projectiles=[shot('azure')];world.stepWeaponProjectiles(.01);assert.equal(arm.hp,arm.maxHp);
  world.projectiles=[shot('coral')];world.stepWeaponProjectiles(.01);assert.equal(arm.hp,arm.maxHp-5);
});

test('an airborne body contact applies one strong knockback per player per attack and respects height',()=>{
  const world=new FishingExpedition({seed:42,bots:false}),actor=world.join('p');world.start();
  const c=world.creatures.find(c=>c.speciesId==='sea-leviathan')??world.spawnCreature(speciesById('sea-leviathan'));
  const ship=world.ships[0];actor.local={x:0,y:0};
  Object.assign(c,{x:ship.x-20,y:ship.y,z:-4,heading:0});
  const control=new LeviathanController();control.add(c);control.begin(c,ship,0,()=>0);
  const hits=[];const step=time=>control.step(c,{time,dt:1/30,ships:[ship],crew:[actor],seaLevel:()=>0,damageShip(){},damageActor(){},emit(){},knockbackActor:(a,impulse)=>hits.push({id:a.id,impulse})});
  for(let i=0;i<=240;i++)step(i/30);
  assert.equal(hits.length,1);assert.equal(hits[0].id,actor.id);
  assert.ok(Math.hypot(hits[0].impulse.x,hits[0].impulse.y)>=20);
  assert.ok(Number.isFinite(localToWorld(ship,actor.local).x));
  actor.lift=100;hits.length=0;control.begin(c,ship,10,()=>0);
  for(let i=0;i<=240;i++)step(10+i/30);
  assert.equal(hits.length,0,'a body far below a player cannot knock them back');
});
