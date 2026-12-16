import {test} from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';

test('MMO launches from terrain on the press and held Space cannot repeat',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f;let sequence=0;
 const tick=input=>{world.input(a.id,input,++sequence);world.step(1/30);};
 const before=world.point(a),hp=a.hp;
 tick({jump:true});assert.ok(a.flight,'press must launch before release');assert.equal(a.jump.height,1.2);assert.ok(world.point(a).z>before.z);
 const id=a.jump.id;let peak=world.point(a).z;
 for(let i=0;i<90;i++){tick({jump:true});peak=Math.max(peak,world.point(a).z);}
 assert.equal(a.flight,null);assert.ok(a.terrainSupport);assert.equal(a.jump.id,id);assert.equal(a.hp,hp);
 assert.ok(Math.abs(peak-before.z-1.2)<.02,`jump rises ${peak-before.z}m`);
 tick({jump:false});assert.equal(a.flight,null);
 tick({jump:true});assert.ok(a.flight);assert.notEqual(a.jump.id,id);
 assert.equal('jumpCharge' in world.snapshot(a.id).crew.find(c=>c.id===a.id),false);
});
