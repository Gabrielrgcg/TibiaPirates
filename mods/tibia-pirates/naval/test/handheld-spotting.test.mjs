import {test} from 'node:test';import assert from 'node:assert/strict';
import {ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
import {stepHandheld} from '../src/handheld-combat.mjs';
import {personalSnapshot} from '../src/personal-spotting.mjs';
import {SnapshotEncoder,SnapshotDecoder} from '../src/snapshot-codec.mjs';
test('pistol belongs to the gunner hero, damages only opposing crew and respects reload',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('a',{team:'azure'}),b=w.join('b',{team:'coral'});
 const ship=w.ships[0],enemy=w.ships[1];Object.assign(ship,{x:100,y:100,heading:0});Object.assign(enemy,{x:110,y:100,heading:Math.PI});
 a.local={x:0,y:0};b.local={x:0,y:0};a.heroId='buccaneer';a.itemSlot=2;
 const input={fire:true,aimX:110,aimY:100,aimZ:1.65};
 for(const s of w.ships)s.components=[];
 stepHandheld(w,a,ship,input);assert.equal(b.hp,b.maxHp-30);
 stepHandheld(w,a,ship,input);assert.equal(b.hp,b.maxHp-30);
 w.time=3;stepHandheld(w,a,ship,input);assert.equal(b.hp,b.maxHp-60);
 a.heroId='corsair';w.time=6;stepHandheld(w,a,ship,input);assert.equal(b.hp,b.maxHp-60);
 assert.equal(ship.hp,ship.maxHp);assert.equal(enemy.hp,enemy.maxHp);
});
test('spotting filters enemy state and metadata, then forgets it when lost or dead',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('a',{team:'azure'});const own=w.ships[0],other=w.ships[1];
 Object.assign(own,{x:100,y:100,heading:0});Object.assign(other,{x:195,y:100,heading:0});a.local={x:0,y:0};
 const state=w.snapshot();state.events=[{type:'cannon',team:'coral',x:195,y:100}];
 assert.equal(personalSnapshot(state,a.id).ships.length,1);
 a.loadout={gold:400,items:['glasses']};a.heroLoadout.itemId='glasses';assert.equal(personalSnapshot(w.snapshot(),a.id).ships.length,2);
 a.dead=true;assert.equal(personalSnapshot(w.snapshot(),a.id).ships.length,1);
 a.dead=false;other.x=300;const hidden=personalSnapshot(w.snapshot(),a.id);
 assert.equal(hidden.ships.length,1);assert.ok(hidden.crew.every(c=>c.team==='azure'));assert.equal(JSON.stringify(hidden).includes('coral-helm'),false);
 assert.equal(localToWorld(own,a.local).x,100);
});
test('melee hits only opposing crew in reach and server state rejects held damage spam',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('a',{team:'azure'}),b=w.join('b',{team:'coral'});
 Object.assign(w.ships[0],{x:100,y:100,heading:0});Object.assign(w.ships[1],{x:101,y:100,heading:0});
 a.local={x:0,y:0};b.local={x:0,y:0};w.crew=[a,b];for(const s of w.ships)s.components=[];
 a.itemSlot=1;stepHandheld(w,a,w.ships[0],{fire:true,aimX:101,aimY:100});assert.equal(b.hp,b.maxHp-25);
 for(let i=0;i<100;i++)stepHandheld(w,a,w.ships[0],{fire:true,aimX:101,aimY:100});assert.equal(b.hp,b.maxHp-25);
 w.time=1;b.team=a.team;stepHandheld(w,a,w.ships[0],{fire:true,aimX:101,aimY:100});assert.equal(b.hp,b.maxHp-25);
});
test('pistol shots stop at real fittings, cannot damage fittings, and require an on-foot living user',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('a',{team:'azure'}),b=w.join('b',{team:'coral'});
 Object.assign(w.ships[0],{x:100,y:100,heading:0});Object.assign(w.ships[1],{x:110,y:100,heading:0});
 a.local={x:-1,y:0};b.local={x:0,y:0};w.crew=[a,b];a.itemSlot=2;a.heroId='buccaneer';
 const hp=w.ships.flatMap(s=>s.components.map(c=>c.hp)),input={fire:true,aimX:110,aimY:100,aimZ:1.65};
 stepHandheld(w,a,w.ships[0],input);assert.equal(b.hp,b.maxHp,'mast blocks the shot');
 assert.deepEqual(w.ships.flatMap(s=>s.components.map(c=>c.hp)),hp);
 for(const state of [{stationId:'helm'},{dead:true},{water:{x:100,y:100}}]){w.time+=4;Object.assign(a,state);const before=a.handheld;stepHandheld(w,a,w.ships[0],input);assert.equal(a.handheld,before);a.stationId=null;a.dead=false;a.water=null;}
});
test('spotting strips unseen projectile origins, events, audio, ropes and stale delta entities',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('a',{team:'azure'}),own=w.ships[0],enemy=w.ships[1];
 Object.assign(own,{x:100,y:100});Object.assign(enemy,{x:400,y:100});a.local={x:0,y:0};const s=w.snapshot();
 s.projectiles=[{id:'shell',team:'coral',x:100,y:100,z:1,age:3,ttl:4,originX:400,originY:100}];
 s.events=[{id:1,type:'hero',actorId:'coral-helm',heroId:'corsair'}];
 s.audio.events=[{id:1,team:'coral',sourceId:enemy.id,position:{x:400,y:100,z:0}}];
 s.tethers=[{id:'rope',team:'azure',targetId:enemy.id,anchor:{x:4,y:1}}];
 const view=personalSnapshot(s,a.id);assert.equal(view.projectiles.length,1);assert.equal(view.projectiles[0].originX,undefined);
 assert.equal(view.projectiles[0].age,0);assert.equal(view.projectiles[0].ttl,.3,'hostile flight lifetime cannot reconstruct an undiscovered launch point');
 assert.equal(view.events.length,0);assert.equal(view.audio.events.length,0);assert.equal(view.tethers.length,0);
 assert.equal(JSON.stringify(view).includes('coral-helm'),false);
 const encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder();
 const visible=personalSnapshot({...s,ships:s.ships.map(v=>v.team==='coral'?{...v,x:150}:v)},a.id);
 let packet=encoder.encode(visible);decoder.receive(packet.event,JSON.parse(packet.data));assert.equal(decoder.state.ships.length,2);
 packet=encoder.encode(view);decoder.receive(packet.event,JSON.parse(packet.data));assert.equal(decoder.state.ships.length,1);assert.equal(decoder.state.crew.some(c=>c.team==='coral'),false);
});
