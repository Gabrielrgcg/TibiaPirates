import test from 'node:test';import assert from 'node:assert/strict';import {WorldInputSender} from '../web/input.mjs';

test('local held input changes before a busy HTTP sender is free, and disposal stops local changes',async t=>{
 let input={},finish;const changes=[],packets=[];
 const sender=new WorldInputSender({sample:()=>input,onChange:(value,at)=>changes.push({value,at}),now:()=>42,request:p=>{packets.push(p);return new Promise(ok=>finish=ok);}});t.after(()=>{finish?.();return sender.dispose();});
 sender.send();input={moveX:1};sender.send();assert.equal(packets.length,1);assert.deepEqual(changes.at(-1),{value:{moveX:1},at:42});
 input={};sender.send();assert.deepEqual(changes.at(-1).value,{});const stopped=sender.dispose();finish();await stopped;const count=changes.length;sender.send();assert.equal(changes.length,count);
});
test('land input under latency coalesces old idle packets and promptly releases held movement',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:0});let input={},packets=[],complete=[];const sender=new WorldInputSender({sample:()=>input,request:p=>{packets.push(p);return new Promise(resolve=>complete.push(resolve));},now:()=>Date.now()});t.after(()=>{complete.forEach(resolve=>resolve());return sender.dispose();});
 sender.send();for(let n=0;n<100;n++)sender.send();input={moveX:1,moveY:0};sender.send();t.mock.timers.tick(500);assert.equal(packets.length,1);complete.shift()();await new Promise(setImmediate);assert.equal(packets[1].input.moveX,1);
 input={};sender.send({cancelWalk:true,jump:false});t.mock.timers.tick(500);complete.shift()();await new Promise(setImmediate);assert.equal(packets.length,3);assert.equal(packets[2].input.cancelWalk,true);assert.equal(packets[2].input.moveX,undefined);
});

test('two sail presses under latency retain both edges and release between them',async t=>{t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:0});const packets=[],complete=[],sender=new WorldInputSender({sample:()=>({}),request:p=>{packets.push(p);return new Promise(resolve=>complete.push(resolve));},now:()=>Date.now()});t.after(()=>{complete.forEach(resolve=>resolve());return sender.dispose();});sender.send({toggleSail:true});sender.send({toggleSail:true});for(let i=0;i<4;i++){t.mock.timers.tick(500);complete.shift()?.();await new Promise(setImmediate);}assert.deepEqual(packets.slice(0,4).map(p=>p.input.toggleSail),[true,false,true,false]);});


test('world exit drains the single in-flight input before revoking its session',async()=>{let finish,calls=0,closed=false;const sender=new WorldInputSender({sample:()=>({moveX:1}),request:()=>{calls++;return new Promise(resolve=>finish=resolve);}});sender.send();sender.send({jump:true});const stopped=Promise.resolve(sender.dispose()).then(()=>{closed=true;});await new Promise(setImmediate);assert.equal(closed,false);finish();await stopped;sender.send({moveX:-1});await new Promise(setImmediate);assert.equal(calls,1);});

test('a brief manual direction cancels pursuit even when held movement is coalesced behind an in-flight packet',async t=>{const {WorldControls}=await import('../web/game-controls.mjs'),{defaultControls}=await import('../web/controls.mjs');t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:0});const packets=[],complete=[],c=Object.create(WorldControls.prototype);Object.assign(c,{config:defaultControls(),keys:new Set(),root:{querySelectorAll:()=>[],querySelector:()=>null},renderer:{perspectiveActive:false,walker:{cancelRoute(){}}},getState:()=>({self:{controls:{followTarget:'other'}}}),enabled:()=>true});const sender=new WorldInputSender({sample:()=>({moveX:c.keys.has('KeyD')?1:0}),request:p=>{packets.push(p);return new Promise(ok=>complete.push(ok));},now:()=>Date.now()});c.send=extra=>sender.send(extra);t.after(()=>{complete.forEach(ok=>ok());return sender.dispose();});sender.send();c.keyDown({code:'KeyD',target:{},preventDefault(){}});c.keys.delete('KeyD');sender.send();t.mock.timers.tick(100);complete.shift()();await new Promise(setImmediate);assert.equal(packets[1].input.moveX,0);assert.equal(packets[1].input.cancelWalk,true);});

test('ordinary direction input retains its prior flags when no autonomous movement is active',async()=>{const {WorldControls}=await import('../web/game-controls.mjs'),{defaultControls}=await import('../web/controls.mjs'),sent=[],c=Object.create(WorldControls.prototype);Object.assign(c,{config:defaultControls(),keys:new Set(),root:{querySelectorAll:()=>[],querySelector:()=>null},renderer:{perspectiveActive:false,walker:{cancelRoute(){}}},getState:()=>({self:{controls:{}}}),enabled:()=>true,send:input=>sent.push(input)});c.keyDown({code:'KeyD',target:{},preventDefault(){}});assert.deepEqual(sent,[{}]);});

test('held movement repeats do not restart prediction cancellation or request extra input packets',async()=>{
 const {WorldControls}=await import('../web/game-controls.mjs'),{defaultControls}=await import('../web/controls.mjs');
 for(const perspectiveActive of [false,true]){
  let cancels=0,packets=0,prevented=0;
  const c=Object.assign(Object.create(WorldControls.prototype),{config:defaultControls(),keys:new Set(),root:{querySelectorAll:()=>[],querySelector:()=>null},renderer:{perspectiveActive,walker:{cancelRoute(){cancels++;}}},getState:()=>({self:{controls:{}}}),enabled:()=>true,send(){packets++;}});
  const event={code:'KeyD',target:{},preventDefault(){prevented++;}};
  c.keyDown(event);for(let i=0;i<60;i++)c.keyDown({...event,repeat:true});
  assert(c.keys.has('KeyD'));assert.equal(cancels,1);assert.equal(packets,1);assert.equal(prevented,61);
  c.keys.delete('KeyD');c.keyDown(event);assert.equal(cancels,2);assert.equal(packets,2);
 }
});
