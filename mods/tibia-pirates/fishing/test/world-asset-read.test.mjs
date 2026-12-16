import test from 'node:test';
import assert from 'node:assert/strict';
import {readWorldAsset} from '../src/world-asset-read.mjs';

test('a transient fetch or interrupted body retries the same bounded asset request',async()=>{
 for(const bodyFailure of [false,true]){
  let calls=0;const options={signal:new AbortController().signal,headers:{Range:'bytes=12-23'}};
  const fetchImpl=async(url,actual)=>{assert.equal(url,'/map/scenery/geometry.bin?v=abc');assert.equal(actual,options);if(++calls===1){if(bodyFailure)return {arrayBuffer:()=>Promise.reject(new TypeError('Failed to fetch'))};throw new TypeError('Failed to fetch');}return new Response('geometry');};
  const data=await readWorldAsset(fetchImpl,'/map/scenery/geometry.bin?v=abc',options,r=>r.arrayBuffer(),{pause:async()=>{}});
  assert.equal(new TextDecoder().decode(data),'geometry');assert.equal(calls,2);
 }
});
test('permanent network failure is bounded and names the failed asset',async()=>{
 let calls=0;await assert.rejects(readWorldAsset(async()=>{calls++;throw new TypeError('Failed to fetch');},'/map/world.json',{},r=>r.blob(),{pause:async()=>{}}),/world.json.*3 attempts/);assert.equal(calls,3);
});
test('abort and invalid resource responses are never retried',async()=>{
 const controller=new AbortController();let calls=0;
 await assert.rejects(readWorldAsset(async()=>{calls++;controller.abort();throw new TypeError('Failed to fetch');},'/map/world.json',{signal:controller.signal},r=>r.blob(),{pause:async()=>{}}));assert.equal(calls,1);
 calls=0;await assert.rejects(readWorldAsset(async()=>{calls++;return new Response('bad',{status:503});},'/map/world.json',{},()=>{throw Error('Revision mismatch');},{pause:async()=>{}}),/Revision mismatch/);assert.equal(calls,1);
});
