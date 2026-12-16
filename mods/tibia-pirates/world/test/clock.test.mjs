import test from 'node:test';import assert from 'node:assert/strict';import {createWorldService} from '../server.mjs';
test('late world callbacks retain thirty authoritative physics steps per real second',async t=>{let callback,clock=0,seconds=0;const schedule=fn=>{callback=fn;return {unref(){}};};t.mock.method(globalThis,'setInterval',schedule);t.mock.method(globalThis,'setTimeout',schedule);t.mock.method(globalThis,'clearInterval',()=>{});t.mock.method(globalThis,'clearTimeout',()=>{});const world={crew:[{id:'one'}],store:{pruneTickets(){}},step:dt=>{seconds+=dt;},close(){}},app=createWorldService({world,ticketSecret:'t'.repeat(40),monotonic:()=>clock,now:()=>100000+clock});await app.listen(0);try{for(let i=1;i<=42;i++){clock=i*2000/42;callback();}assert.equal(Math.round(seconds*30),60,'Late callbacks must not slow movement, sailing or combat');}finally{await app.close();}});

test('a catch-up batch sends each due snapshot slot once, including across the wrap',async()=>{
 const {snapshotSlotDue}=await import('../server.mjs');
 const due=(start,steps)=>[0,1,2,3].filter(slot=>snapshotSlotDue(slot,start,steps));
 assert.deepEqual(due(2,0),[]);
 assert.deepEqual(due(2,1),[2]);
 assert.deepEqual(due(3,2),[0,3]);
 assert.deepEqual(due(1,8),[0,1,2,3]);
});
