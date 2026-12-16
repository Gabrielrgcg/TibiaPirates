import test from 'node:test';import assert from 'node:assert/strict';import {cofetchNativeParts} from '../src/native-sector-read.mjs';
test('native cofetch bounds concurrency, preserves result order and drains failures before returning',async()=>{
 let active=0,peak=0;const jobs=Array.from({length:5},(_,i)=>async()=>{active++;peak=Math.max(active,peak);await new Promise(r=>setImmediate(r));active--;return i;});assert.deepEqual(await cofetchNativeParts(jobs),[0,1,2,3,4]);assert.equal(peak,2);
 let started=0;await assert.rejects(cofetchNativeParts([async()=>{throw Error('corrupt');},async()=>{started++;active++;await new Promise(r=>setImmediate(r));active--;},async()=>assert.fail('queued read began after failure')]));assert.equal(started,1);assert.equal(active,0);
});
