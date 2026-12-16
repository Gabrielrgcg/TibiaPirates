import test from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';

const friend=f=>{const c=f.store.createCharacter('friend',{name:'Other Mariner',sex:'female'});return f.world.join('friend',c.id);};
test('a self-targeted healing hotkey does not require PvP consent',t=>{const f=testWorld();t.after(()=>f.close());const {world,a}=f;world.rpg.spells.set('light-healing',{id:'light-healing',name:'Light healing',level:1,magicLevel:0,mana:0,soul:0,cooldown:2,kind:'heal',formula:{min:'10',max:'10'}});world.update(a,c=>{c.hp=100;c.spells=['light-healing'];});world.command(a.id,{action:'cast',spellId:'light-healing',targetId:a.id,receipt:'self-heal'});assert.equal(world.character(a.id).hp,110);});
test('authoritative Follow walks to a neighbour and keeps the followed character unharmed',t=>{const f=testWorld();t.after(()=>f.close());const {world,a}=f,b=friend(f),start={...world.point(a)};world.place(b,{...start,x:start.x+4});world.command(a.id,{action:'follow',targetId:b.id});for(let n=0;n<180;n++){if(n%5===0)world.input(a.id,{},n+1);world.step(1/30);}assert(world.point(a).x>start.x+.5);assert.equal(a.attackTarget,null);assert.equal(world.character(b.id).hp,150);});
test('Follow is non-attacking, cancels on manual movement and releases vanished targets',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,b=friend(f),p=world.point(a);world.place(b,{...p,x:p.x+3});
 world.command(a.id,{action:'follow',targetId:b.id});assert.equal(a.followTarget,b.id);assert.equal(a.attackTarget,null);assert.equal(world.snapshot(a.id).self.controls.followTarget,b.id);
 world.input(a.id,{moveX:1},1);assert.equal(a.followTarget,null);world.command(a.id,{action:'follow',targetId:b.id});world.leave(b.id);world.interactions.step(a,1/30);assert.equal(a.followTarget,null);assert.throws(()=>world.command(a.id,{action:'follow',targetId:a.id}),/visible|target/);
});
test('private and channel messages stay in recipient snapshots and reject spoofed or invalid routes',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a,store}=f,b=friend(f),c=store.createCharacter('third',{name:'Third Mariner',sex:'male'}),third=world.join('third',c.id);
 world.command(a.id,{action:'chat',recipient:'Other Mariner',text:'a private note'});
 assert.equal(world.snapshot(b.id).chat.messages.at(-1).text,'a private note');assert.equal(world.snapshot(third.id).chat.messages.length,0);assert.equal(world.snapshot(a.id).events.some(e=>e.text==='a private note'),false);
 world.command(a.id,{action:'chat-join',channel:'help'});world.command(b.id,{action:'chat-join',channel:'help'});world.command(a.id,{action:'chat',channel:'help',text:'channel note'});assert.equal(world.snapshot(b.id).chat.messages.at(-1).channel,'help');assert.equal(world.snapshot(third.id).chat.messages.length,0);
 assert.throws(()=>world.command(third.id,{action:'chat',channel:'help',text:'not joined'}),/join/i);assert.throws(()=>world.command(a.id,{action:'chat',channel:'unknown',text:'bad'}),/channel/i);assert.throws(()=>world.command(a.id,{action:'chat',recipient:'Nobody Online',text:'bad'}),/offline|available/i);assert.throws(()=>world.command(a.id,{action:'chat',recipient:'Other Mariner',channel:'help',text:'ambiguous'}),/route/i);
});
test('chat rate and retention are bounded and a new join never receives private history',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,b=friend(f);for(let n=0;n<6;n++)world.command(a.id,{action:'chat',recipient:b.name,text:'note'+n});assert.throws(()=>world.command(a.id,{action:'chat',text:'spam'}),/quickly|rate/i);
 world.leave(b.id);const again=world.join('friend',b.id);assert.equal(world.snapshot(again.id).chat.messages.length,0);
});

test('Follow releases its deck destination when arriving beside its target',t=>{const f=testWorld();t.after(()=>f.close());const {world,a}=f,b=friend(f);world.place(b,world.point(a));world.command(a.id,{action:'follow',targetId:b.id});a.destination={x:99,y:99};a.path=[a.destination];world.interactions.step(a,1/30);assert.equal(a.followTarget,b.id);assert.equal(a.destination,null);assert.deepEqual(a.path,[]);});
