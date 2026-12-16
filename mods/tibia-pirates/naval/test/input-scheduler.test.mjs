import test from 'node:test';
import assert from 'node:assert/strict';
import {createInputScheduler} from '../src/input-scheduler.mjs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t) {
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:0});
  const packets=[],releases=[];let held=0,press=false;
  const scheduler=createInputScheduler({now:()=>Date.now(),send(){packets.push({held,press});press=false;return new Promise(resolve=>releases.push(resolve));}});
  t.after(()=>scheduler.dispose());
  return {scheduler,packets,releases,change(value,action=false){held=value;press||=action;scheduler.request();}};
}
test('input transitions coalesce behind one request and flush immediately on completion',async t=>{
  const f=fixture(t);f.change(1);assert.equal(f.packets.length,1);
  f.change(-1,true);f.change(0);t.mock.timers.tick(150);assert.equal(f.packets.length,1);
  f.releases.shift()();await flush();assert.deepEqual(f.packets[1],{held:0,press:true});
  f.releases.shift()();await flush();t.mock.timers.tick(34);assert.deepEqual(f.packets[2],{held:0,press:false});
});
test('held controls refresh without animation callbacks and urgent sends respect a 60Hz ceiling',async t=>{
  const f=fixture(t);f.change(1);f.releases.shift()();await flush();
  f.change(0);assert.equal(f.packets.length,1);t.mock.timers.tick(17);assert.equal(f.packets.length,2);
  f.releases.shift()();await flush();t.mock.timers.tick(34);assert.ok(f.packets.length>=3);
});
test('dispose drops pending intent and cancels every scheduled send',async t=>{
  const f=fixture(t);f.change(1);f.change(0,true);f.scheduler.dispose();
  f.releases.shift()();await flush();t.mock.timers.tick(1000);assert.equal(f.packets.length,1);
});
test('an ambiguous timeout consumes a discrete action instead of replaying it',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:0});
  const packets=[],errors=[];let press=true;
  const scheduler=createInputScheduler({now:()=>Date.now(),send(){packets.push({press});press=false;return Promise.reject(Error('timeout'));},onError:e=>errors.push(e.message)});
  t.after(()=>scheduler.dispose());scheduler.request();await flush();
  assert.deepEqual(packets,[{press:true}]);t.mock.timers.tick(34);await flush();
  assert.deepEqual(packets,[{press:true},{press:false}]);assert.equal(errors.length,2);
});
