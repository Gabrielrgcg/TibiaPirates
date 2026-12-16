import test from 'node:test';import assert from 'node:assert/strict';
import {nativeRasterJob,NativeRasterizer} from '../src/native-raster.mjs';
import {sampleNativeAtlasChunk} from '../src/native-atlas.mjs';
const drain=job=>{let step;do{step=job.next();}while(!step.done);return step.value;};

test('ordered animation refresh reuses static groups and redraws complete animated groups including transparent phases',()=>{
 const atlas={width:64,pixels:new Uint8ClampedArray(64*32*4)};atlas.pixels.set([255,0,0,255],0);
 const bytes=new Uint8Array(12),orders=new Uint8Array(20),v=new DataView(orders.buffer);v.setInt16(10,1,true);v.setUint8(14,2);
 const record={range:[0,2],pixelWidth:256},descriptor={orders,floors:new Uint8Array([7,7]),requestedFloors:[7],animatedCommands:new Set([1])};
 const full=drain(nativeRasterJob(atlas,bytes,record,descriptor));assert.equal(full.length,2);
 const refresh=drain(nativeRasterJob(atlas,bytes,record,{...descriptor,reuseGroups:new Set(full.map(l=>l.groupKey)),animationOverrides:new Map([[1,1]])}));
 assert.equal(refresh.filter(l=>l.reuse).length,1,'static group is retained without raster pixels');
 const animated=refresh.find(l=>!l.reuse);assert(animated,'transparent animation still replaces its previous group');assert.equal(animated.width,0);assert.equal(animated.pixels.length,0);
});
test('aborted worker jobs retain credits until acknowledgement and queued cancellations never post buffers',async()=>{
 let worker;class FakeWorker{constructor(){worker=this;this.messages=[];}postMessage(data){this.messages.push(data);}terminate(){}}
 const r=new NativeRasterizer({width:32,pixels:new Uint8ClampedArray(4096)},{WorkerImpl:FakeWorker}),record={range:[0,1],pixelWidth:256},start=c=>r.run(new Uint8Array(6),record,{requestedFloors:[7]},c.signal),a=new AbortController(),b=new AbortController(),c=new AbortController();
 const first=start(a),second=start(b);a.abort();b.abort();await Promise.all([assert.rejects(first,{name:'AbortError'}),assert.rejects(second,{name:'AbortError'})]);
 const waiting=start(c);assert.equal(worker.messages.filter(m=>m.bytes).length,2);assert.equal(worker.messages.filter(m=>m.cancel).length,2);c.abort();await assert.rejects(waiting,{name:'AbortError'});
 const final=r.run(new Uint8Array(6),record,{requestedFloors:[7]});worker.onmessage({data:{id:1,cancelled:true}});assert.equal(worker.messages.filter(m=>m.bytes).length,3);worker.onmessage({data:{id:4,layers:[]}});assert.deepEqual(await final,[]);r.dispose();
});
test('cropped native layers retain every sampled pixel and floor, including empty coverage',()=>{
 const pixels=new Uint8ClampedArray(64*32*4);for(let y=5;y<20;y++)for(let x=7;x<19;x++)pixels.set([x,y,33,255],(y*64+x)*4);
 const bytes=new Uint8Array(12),v=new DataView(bytes.buffer);v.setInt16(0,90,true);v.setInt16(2,120,true);v.setUint16(10,1,true);const record={range:[0,2],pixelWidth:256},descriptor={floors:new Uint8Array([7,6]),requestedFloors:[7,6,5]},layers=drain(nativeRasterJob({pixels,width:64},bytes,record,descriptor));
 assert.deepEqual(layers.map(l=>l.floor),[7,6,5]);assert.equal(layers[1].pixels.length,0);assert.equal(layers[2].pixels.length,0);
 const layer=layers[0],restored=new Uint8ClampedArray(256*256*4);for(let y=0;y<layer.height;y++)restored.set(layer.pixels.subarray(y*layer.width*4,(y+1)*layer.width*4),((y+layer.y)*256+layer.x)*4);
 assert.deepEqual(restored,sampleNativeAtlasChunk(pixels,64,bytes,[0,2],256,{floors:descriptor.floors,minFloor:7,maxFloor:7}));assert(layer.pixels.length<256*256*4);
});
test('cooperative native composition yields and honours cancellation without worker support',async()=>{
 const atlas={width:32,pixels:new Uint8ClampedArray(4096)},r=new NativeRasterizer(atlas,{WorkerImpl:null}),controller=new AbortController(),bytes=new Uint8Array(60000),record={range:[0,10000],pixelWidth:256};let returned=false;
 const pending=r.run(bytes,record,{requestedFloors:[7]},controller.signal).then(()=>{returned=true;});assert.equal(returned,false);controller.abort();await assert.rejects(pending,{name:'AbortError'});r.dispose();
});

test('worker raster jobs transfer the atlas once and release pending jobs on abort or disposal',async()=>{
 let worker;class FakeWorker{constructor(){worker=this;this.messages=[];}postMessage(data,transfers){this.messages.push({data,transfers});}terminate(){this.closed=true;}}
 const atlas={width:32,pixels:new Uint8ClampedArray(4096)},buffer=atlas.pixels.buffer,r=new NativeRasterizer(atlas,{WorkerImpl:FakeWorker});assert.equal(atlas.pixels,null);assert.equal(worker.messages[0].transfers[0],buffer);
 const c=new AbortController(),record={range:[0,1],pixelWidth:256},p=r.run(new Uint8Array(6),record,{requestedFloors:[7]},c.signal);assert.equal(r.jobs.size,1);c.abort();await assert.rejects(p,{name:'AbortError'});assert.equal(r.jobs.size,0);worker.onmessage({data:{id:1,layers:[]}});
 const pending=r.run(new Uint8Array(6),record,{requestedFloors:[7]});r.dispose();await assert.rejects(pending,{name:'AbortError'});assert(worker.closed);assert.equal(r.jobs.size,0);
});
