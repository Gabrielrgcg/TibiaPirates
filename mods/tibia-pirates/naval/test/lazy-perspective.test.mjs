import test from 'node:test';import assert from 'node:assert/strict';
import {LazyPerspective} from '../src/lazy-perspective.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const view=()=>({disposals:0,warmups:0,async warmup(){this.warmups++;},dispose(){this.disposals++;}});
test('P45 creates no renderer; concurrent first requests prepare one view',async()=>{
 let creates=0;const v=view(),resource=new LazyPerspective({create:async()=>{creates++;return v;}});assert.equal(creates,0);
 const [a,b]=await Promise.all([resource.ensure(),resource.ensure()]);assert.equal(a,v);assert.equal(b,v);assert.equal(creates,1);assert.equal(v.warmups,1);assert.equal(resource.value,v);
 resource.release();assert.equal(resource.value,null);assert.equal(v.disposals,1);resource.release();assert.equal(v.disposals,1);
});
test('returning to P45 during import never reattaches a late view',async()=>{
 const gate=deferred(),v=view(),resource=new LazyPerspective({create:()=>gate.promise});const pending=resource.ensure();resource.release();gate.resolve(v);assert.equal(await pending,null);assert.equal(resource.value,null);assert.equal(v.warmups,0);assert.equal(v.disposals,1);
});
test('cancellation during GPU warmup waits for preparation and serializes re-entry',async()=>{
 const gate=deferred(),first=view(),second=view();first.warmup=()=>gate.promise;let creates=0;
 const resource=new LazyPerspective({create:async()=>++creates===1?first:second}),old=resource.ensure();await Promise.resolve();await Promise.resolve();resource.release();const current=resource.ensure();assert.equal(creates,1);assert.equal(first.disposals,0,'do not destroy a context inside compileAsync');
 gate.resolve();assert.equal(await old,null);assert.equal(await current,second);assert.equal(first.disposals,1);assert.equal(creates,2);resource.release();assert.equal(second.disposals,1);
});
test('failed preparation disposes its view and reports once; cancellation does not report errors',async()=>{
 const errors=[],v=view();v.warmup=async()=>{throw Error('graphics failed');};const r=new LazyPerspective({create:async()=>v,onFailure:e=>errors.push(e.message)});assert.equal(await r.ensure(),null);assert.equal(v.disposals,1);assert.deepEqual(errors,['graphics failed']);assert.equal(r.loading,false);
 const gate=deferred(),cancelled=new LazyPerspective({create:async()=>{await gate.promise;throw Error('late failure');},onFailure:e=>errors.push(e.message)}),pending=cancelled.ensure();cancelled.release();gate.resolve();await pending;assert.equal(errors.length,1);
});
test('a failure callback that releases the newly prepared view cannot dispose it twice',async()=>{
 const v=view(),r=new LazyPerspective({create:async()=>v,onReady:()=>{throw Error('view attach failed');},onFailure:()=>r.release()});assert.equal(await r.ensure(),null);assert.equal(v.disposals,1);assert.equal(r.value,null);
});

test('pending scene shader retirement completes before another context is created',async()=>{
 const gate=deferred(),a=view(),b=view();a.dispose=()=>gate.promise;let creates=0;const r=new LazyPerspective({create:async()=>++creates===1?a:b});await r.ensure();r.release();const next=r.ensure();await Promise.resolve();assert.equal(creates,1);gate.resolve();assert.equal(await next,b);assert.equal(creates,2);r.release();
});
