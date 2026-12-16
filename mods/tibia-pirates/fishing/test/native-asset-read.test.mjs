import test from 'node:test';
import assert from 'node:assert/strict';
import {readNativeAsset,recoverableNativeError} from '../src/native-asset-read.mjs';

test('native reads recover interrupted bodies and temporary service failures without dropping request headers',async()=>{
 let calls=0;const options={credentials:'same-origin',headers:{Range:'bytes=0-5'},signal:new AbortController().signal},waits=[];
 const result=await readNativeAsset(async(url,given)=>{assert.equal(given,options);calls++;if(calls===1)return {status:503};return {status:206,arrayBuffer:async()=>{if(calls===2)throw new TypeError('Interrupted body');return new Uint8Array(6).buffer;}};},'/sectors.bin',options,r=>r.arrayBuffer(),{pause:async ms=>waits.push(ms)});
 assert.equal(result.byteLength,6);assert.equal(calls,3);assert.deepEqual(waits,[150,300]);
});

test('native validation failures are fatal and exhausted transport failures remain identifiable for cooldown recovery',async()=>{
 let calls=0;await assert.rejects(readNativeAsset(async()=>{calls++;return {status:206};},'/sector',{},()=>{throw Error('Invalid range');},{pause:async()=>{}}),/Invalid range/);assert.equal(calls,1);
 calls=0;let failure;try{await readNativeAsset(async()=>{calls++;throw new TypeError('Offline');},'/sector',{},()=>{}, {pause:async()=>{}});}catch(error){failure=error;}assert.equal(calls,3);assert(recoverableNativeError(failure));assert(!recoverableNativeError(Error('Invalid size')));
});
