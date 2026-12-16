import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {marineBodyHit} from '../src/marine-life.mjs';
import {createLoad} from '../src/rigid-body.mjs';

test('battle wildlife is deterministic, bounded, non-mythic and separate from fishing rewards',()=>{
 const a=new ShipWarsMatch({seed:123,bots:false}),b=new ShipWarsMatch({seed:123,bots:false});
 assert.equal(a.creatures.length,6);assert.equal(a.creatures.filter(c=>c.predator).length,2);assert.ok(a.creatures.every(c=>!c.mythic));assert.deepEqual(a.creatures,b.creatures);assert.equal(a.cargo,undefined);
 for(const c of a.creatures)for(const s of a.ships)assert.ok(Math.hypot(c.x-s.x,c.y-s.y)>25);
});
test('territorial attacks warn and target either fleet under the same rules',()=>{
 for(const team of ['azure','coral']){const w=new ShipWarsMatch({bots:false}),c=w.creatures.find(c=>c.predator),s=w.ships.find(s=>s.team===team);c.x=s.x;c.y=s.y;c.nextAttack=0;
 const loads=new Map(w.creatures.map(c=>[c.id,createLoad()]));w.marine.forces(.01,loads);assert.equal(c.targetId,s.id);assert.ok(c.attackAt>w.time);const hp=s.hp;w.time=c.attackAt;w.marine.forces(.01,loads);assert.ok(s.hp<hp);
 }
});
test('height-aware wildlife collision rejects shots passing overhead',()=>{
 const c=new ShipWarsMatch({bots:false}).creatures[0];assert.equal(marineBodyHit({x:c.x-5,y:c.y,z:10},{x:c.x+5,y:c.y,z:10},c),null);assert.ok(marineBodyHit({x:c.x-5,y:c.y,z:c.z},{x:c.x+5,y:c.y,z:c.z},c)!==null);
});
