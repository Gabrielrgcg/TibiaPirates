import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuTimer } from '../src/gpu-timer.mjs';

test('GPU timing stays unavailable when the browser lacks timer queries',()=>{
  const timer=new GpuTimer({getExtension:()=>null});timer.begin();timer.end();timer.dispose();assert.equal(timer.milliseconds,null);
});
test('GPU timing polls asynchronously, drops disjoint data and frees its query',()=>{
  let available=false,disjoint=false,created=0,deleted=0,active=0;
  const gl={QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,getExtension:()=>({GPU_DISJOINT_EXT:3,TIME_ELAPSED_EXT:4}),getParameter:()=>disjoint,
    createQuery:()=>++created,beginQuery:()=>active++,endQuery:()=>active--,deleteQuery:()=>deleted++,getQueryParameter:(_,key)=>key===1?available:2000000};
  const timer=new GpuTimer(gl,{sampleInterval:1,pollInterval:1});timer.begin();timer.end();timer.begin();assert.equal(created,1);
  available=true;timer.begin();timer.end();assert.equal(timer.milliseconds,2);assert.equal(created,2);
  disjoint=true;timer.begin();timer.end();assert.equal(timer.milliseconds,null);timer.dispose();assert.equal(deleted,created);assert.equal(active,0);
});
