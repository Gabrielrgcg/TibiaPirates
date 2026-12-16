import {test} from 'node:test';import assert from 'node:assert/strict';import {boundedNavigationPortals} from '../src/land-regions.mjs';
test('portal budgets preserve every connected region pair before redundant entry points',()=>{
 const a=Array.from({length:8},(_,i)=>['a','b',i]),b=Array.from({length:8},(_,i)=>['b','c',i]),c=[['c','d',0]],groups=new Map([['a:b',a],['b:c',b],['c:d',c]]),portals=boundedNavigationPortals(groups,7);
 assert.equal(portals.length,7);for(const group of groups.values())assert(portals.includes(group[0]));assert.deepEqual(portals,[a[0],b[0],c[0],a[1],b[1],a[2],b[2]]);assert.deepEqual(boundedNavigationPortals(groups,20),[...a,...b,...c]);assert.throws(()=>boundedNavigationPortals(groups,2),/connections/);
});
