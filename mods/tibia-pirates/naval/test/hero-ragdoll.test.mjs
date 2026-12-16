import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {HeroModelLibrary} from '../src/hero-models.mjs';

async function fixture(t){const library=new HeroModelLibrary({fetchImpl:async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};}});await library.prepare('corsair');const instance=library.create('corsair');t.after(()=>{instance.dispose();library.dispose();});return instance;}
test('physical rig joints articulate during throws, retain lengths, and restore the exact living bind pose',async t=>{
 const a=await fixture(t),rest=a.rest.map(r=>r.quaternion.clone()),actor={heroId:'corsair',krakenMotion:{id:'throw',kind:'thrown',angle:1.2,vx:35,vy:2,vz:5},ragdoll:{id:'throw',at:0,impulse:{x:35,y:2,z:5}}};
 a.update(actor,0);a.update(actor,500);assert.equal(a.ragdoll.active,true);assert.ok(a.rest.some((r,i)=>r.bone.quaternion.angleTo(rest[i])>.1));
 for(const r of a.rest)assert.ok(r.bone.position.distanceTo(r.position)<1e-9,'joint length/attachment retained');
 a.update({heroId:'corsair'},1000);assert.equal(a.ragdoll.active,false);assert.ok(a.rest.every((r,i)=>r.bone.quaternion.angleTo(rest[i])<1e-7));assert.equal(a.scene.quaternion.w,1);
});
test('ragdoll solves at a fixed timestep, remains finite after long gaps and never shares actor joint state',async t=>{
 const a=await fixture(t),b=await fixture(t),actor={heroId:'corsair',dead:true,deathTime:0,water:{vx:3,vy:0},ragdoll:{id:'death',at:0,impulse:{x:4,y:2,z:1}}};
 for(let n=0;n<=30;n++)a.update(actor,n*1000/30);for(let n=0;n<=60;n++)b.update(actor,n*1000/60);
 assert.ok(a.rest.every((r,i)=>r.bone.quaternion.angleTo(b.rest[i].bone.quaternion)<1e-6));
 a.update(actor,100000);assert.ok(a.rest.every(r=>r.bone.quaternion.toArray().every(Number.isFinite)));assert.notEqual(a.ragdoll.joints,b.ragdoll.joints);
});

test('a living knocked-down hero uses the actual limp joints and restores its exact standing pose',async t=>{
 const a=await fixture(t),rest=a.rest.map(r=>r.quaternion.clone());
 const actor={heroId:'corsair',knockdown:{since:0,minUntil:.6},knockback:{x:22,y:0},ragdoll:{id:'impact',at:0,impulse:{x:22,y:0,z:1}}};
 a.update(actor,0);a.update(actor,500);assert.equal(a.ragdoll.active,true);assert.equal(a.animator.clip,null);
 assert.ok(a.rest.some((r,i)=>r.bone.quaternion.angleTo(rest[i])>.1));
 a.update({heroId:'corsair'},1000);assert.equal(a.ragdoll.active,false);
 assert.ok(a.rest.every((r,i)=>r.bone.quaternion.angleTo(rest[i])<1e-7));
});
