import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LanternStore} from '../src/lantern/store.mjs';
import {OBJECTIVES} from '../src/lantern/catalog.mjs';
test('guaranteed island materials are personal, consumed by construction, and never duplicated',()=>{
 const store=new LanternStore();try{
  store.complete('alice','mara');store.complete('alice','beach-planks');assert.equal(store.load('alice').materials.wood,8);
  store.complete('alice','beach-planks');assert.equal(store.load('alice').materials.wood,8);assert.equal(store.load('bob').materials.wood,0);
  store.mutate('alice',p=>{p.materials.wood=0;});assert.throws(()=>store.complete('alice','hull-1'),/wood|material/i);
  store.mutate('alice',p=>{p.materials.wood=8;});
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('alice',o.id);
  const p=store.load('alice');assert.ok(p.boat);assert.ok(!p.boat.items.some(i=>['cannon','mortar','harpoon'].includes(i.kind)));
  assert.ok(Object.values(p.materials).every(n=>n===0));assert.deepEqual(store.complete('alice','fit-harpoon'),p);
 }finally{store.close();}
});
