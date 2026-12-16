import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rasterBatch} from '../src/raster-batch.mjs';
import {SurfacePainter} from '../src/renderer.mjs';

test('turning rasters yield after the time budget and preserve unprocessed exact poses',()=>{
 let time=0;const jobs=Array.from({length:8},(_,n)=>({angle:17.123456+n/1000}));
 const batch=rasterBatch(jobs,job=>{time+=5;return job;},{now:()=>time,budget:8});
 assert.deepEqual(batch.images,jobs.slice(0,2));assert.deepEqual(batch.deferred,jobs.slice(2));
 time=0;const slow=rasterBatch(jobs,job=>{time+=100;return job;},{now:()=>time,budget:8});assert.equal(slow.images.length,1);assert.equal(slow.deferred.length,7);
});

test('deferred worker slots get a fair next turn without replacing newer input',t=>{
 const previous=globalThis.Worker;
 globalThis.Worker=class{postMessage(){}terminate(){}};
 t.after(()=>{if(previous)globalThis.Worker=previous;else delete globalThis.Worker;});
 const painter=new SurfacePainter({},true);t.after(()=>painter.dispose());
 painter.pending.set('processed',{key:'processed-new',angle:1.001});
 painter.pending.set('waiting',{key:'waiting-new',angle:2.002});
 painter.worker.onmessage({data:{images:[],deferred:[{key:'waiting-old',angle:2,slots:['waiting']},{key:'cold',angle:3,slots:['cold']}]}});
 assert.deepEqual([...painter.pending.keys()],['waiting','cold','processed']);assert.equal(painter.pending.get('waiting').angle,2.002);assert.equal(painter.pending.get('cold').key,'cold');
});
