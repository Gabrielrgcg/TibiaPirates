import test from 'node:test';import assert from 'node:assert/strict';import {StreamedCoastView} from '../src/streamed-coast-view.mjs';
import {compareFloorDraws} from '../../naval/src/floor-visibility.mjs';
import {nativeRasterJob} from '../src/native-raster.mjs';
const m=()=>({version:2,chunkSize:256,pixelsPerTile:32,tileSize:1,worldHeight:512,origin:{x:64,y:448},floors:[0,7],commandBytes:12,sectors:[[0,6],[6,6]],chunks:[[0,0,0,0,1],[256,0,0,0,1],[1024,0,1,0,1]],atlas:{filename:'atlas.png',width:1024,height:32,sprites:1,revision:'a'.repeat(64)},water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:1536,height:256,stride:32}});
test('normal image loads and explicit animation refreshes replace cached entries without errors',async()=>{
 let decodes=0,closed=0;const view=new StreamedCoastView({fetchImpl:async()=>new Response(new Uint8Array(1)),decode:async()=>{decodes++;return {width:32,height:32,close(){closed++;}};}}),record={file:'water.png',pixelWidth:32,pixelHeight:32};
 try{view.url='/coastal-native/mainland/manifest.json';view.manifest=m();view.load(record);await view.pending.get(record.file).promise;assert.equal(view.error,null);assert(view.cache.has(record.file));view.load(record,true);await view.pending.get(record.file).promise;assert.equal(view.error,null);assert.equal(decodes,2);assert.equal(closed,1);assert.equal(view.stats.animationRefreshes,1);}finally{view.dispose();}
});
test('native phase metadata has an independent revision and decoded memory is charged to command residency',async()=>{
 const body=new TextEncoder().encode('[[0,0,[0,1]]]'),calls=[],view=new StreamedCoastView({fetchImpl:async(url,options)=>{calls.push(url);const phase=url.includes('fidelity.bin'),order=url.includes('draw-order.bin'),floor=url.includes('floors.bin'),size=phase?body.length:order?10:floor?1:6,total=phase?body.length*2:order?20:floor?2:12;return new Response(phase?body:new Uint8Array(size),{status:206,headers:{'Content-Range':`bytes 0-${size-1}/${total}`}});}});
 try{view.url='/coastal-native/mainland/manifest.json';view.atlas={close(){}};view.manifest={...m(),floorCommands:'floors.bin',drawOrder:{filename:'draw-order.bin',revision:'b'.repeat(64),bytes:20},fidelity:{filename:'fidelity.bin',atlas:'fidelity-atlas.png',revision:'c'.repeat(64),bytes:body.length*2,width:1024,height:32,sprites:2,sectors:[[0,body.length],[body.length,body.length]]}};view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert.equal(view.error,null);assert.equal(view.sectorBytes,17+body.length*2+64+16);assert(calls.some(url=>url.endsWith('fidelity.bin?v='+'c'.repeat(64))));}finally{view.dispose();}
});
test('codec-two sectors append validated phase pieces without renumbering original commands and reject corrupt envelopes',async()=>{
 let body=new TextEncoder().encode(JSON.stringify({rows:[],extras:[{chunk:[0,0],point:[0,0],floor:7,order:[0,0,3,0,1],shift:0,frames:[0,1],mask:[0,0]}]}));const view=new StreamedCoastView({fetchImpl:async url=>{const phase=url.includes('fidelity.bin'),order=url.includes('draw-order.bin'),floor=url.includes('floors.bin'),bytes=phase?body:floor?new Uint8Array([7]):new Uint8Array(order?10:6),total=phase?body.length*2:order?20:floor?2:12;return new Response(bytes,{status:206,headers:{'Content-Range':`bytes 0-${bytes.length-1}/${total}`}});}});
 try{view.url='/coastal-native/mainland/manifest.json';view.atlas={close(){}};view.manifest={...m(),floorCommands:'floors.bin',drawOrder:{filename:'draw-order.bin',revision:'b'.repeat(64),bytes:20},fidelity:{codec:2,filename:'fidelity.bin',atlas:'fidelity-atlas.png',revision:'c'.repeat(64),bytes:body.length*2,width:1024,height:32,sprites:2,sectors:[[0,body.length],[body.length,body.length]]}};view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert.equal(view.error,null);const packet=view.sectorCache.get(0);assert.equal(packet.bytes.length,12);assert.deepEqual([...packet.bytes.subarray(0,6)],[0,0,0,0,0,0]);assert.deepEqual(packet.extraIndices.get('0:0'),[1]);view.sectorCache.clear();view.sectorBytes=0;body=new TextEncoder().encode('null');view.manifest.fidelity.bytes=body.length*2;view.manifest.fidelity.sectors=[[0,body.length],[body.length,body.length]];view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert.match(view.error,/Invalid native fidelity payload/);assert.equal(view.retryAt.has('sector:0'),false);}finally{view.dispose();}
});
test('known source floors remain available after sector metadata eviction and force a newly exposed floor raster',()=>{
 const view=new StreamedCoastView(),record={file:'floor',x:0,y:0,sector:0,range:[0,2]};try{view.underground=true;view.cutFloor=8;view.lastFloor=10;view.sectorCache.set(0,{floors:new Uint8Array([8,11])});assert.deepEqual(view.requested(record),[8]);view.cache.set('floor',{record,bytes:0,bitmap:{covered:new Set([8]),close(){}}});view.sectorCache.clear();view.cutFloor=11;view.lastFloor=13;assert.deepEqual(view.requested(record),[11]);assert.equal(view.complete(record),false);}finally{view.dispose();}
});
test('moving an item invalidates its additional animated pieces even when their source mask is in another sector',()=>{
 const view=new StreamedCoastView(),host={floorVisibility:{floor:7,first:0,last:7},ctx:{save(){},restore(){},fillRect(){}},width:100,height:100},state={map:{}};view.source(null);view.draw(host,state);let closed=0;view.cache.set('extra',{bytes:16,record:{sector:0,range:[0,0],extraMasks:[[4,5]]},bitmap:{close(){closed++;}}});view.bytes=16;state.itemMasks={key:'moved',draws:[[4,5]]};view.draw(host,state);assert.equal(closed,1);assert.equal(view.cache.size,0);view.dispose();
});
test('native order sidecars use their own revision and count against the sector cache',async()=>{
 const calls=[],view=new StreamedCoastView({fetchImpl:async(url,options)=>{calls.push(url);const order=url.includes('draw-order.bin'),floor=url.includes('floors.bin'),size=order?10:floor?1:6,total=order?20:floor?2:12;return new Response(new Uint8Array(size),{status:206,headers:{'Content-Range':`bytes 0-${size-1}/${total}`}});}});
 try{view.url='/coastal-native/mainland/manifest.json';view.atlas={close(){}};view.manifest={...m(),floorCommands:'floors.bin',drawOrder:{filename:'draw-order.bin',revision:'b'.repeat(64),bytes:20}};view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert.equal(view.error,null);assert.equal(view.sectorBytes,17);assert.equal(view.sectorCache.get(0).orders.length,10);assert(calls.some(url=>url.endsWith('draw-order.bin?v='+'b'.repeat(64))));}finally{view.dispose();}
});
test('native floors preserve sprite pixels and cover lower actors before painting upper actors',t=>{
 const saved=globalThis.OffscreenCanvas,savedImage=globalThis.ImageData;globalThis.ImageData=class{constructor(data){this.data=data;}};globalThis.OffscreenCanvas=class{constructor(width,height){Object.assign(this,{width,height});}getContext(){return {putImageData:image=>this.pixels=image.data};}};t.after(()=>{globalThis.OffscreenCanvas=saved;globalThis.ImageData=savedImage;});
 const view=new StreamedCoastView();t.after(()=>view.dispose());view.manifest={atlas:{width:64}};view.cutFloor=0;view.lastFloor=7;
 const bytes=new Uint8Array(12);new DataView(bytes.buffer).setUint16(10,1,true);view.sectorCache.set(0,{bytes,floors:new Uint8Array([7,6])});
 const pixels=new Uint8ClampedArray(64*32*4);pixels.set([255,0,0,255],0);pixels.set([0,255,0,255],32*4);
 const bitmap=view.compose({sector:0,range:[0,2],pixelWidth:256,pixelHeight:256},{pixels}),draws=[],host={ctx:{drawImage:b=>draws.push([...b.pixels.subarray(0,4)])},nativeFloorItems:[]};
 assert.equal(bitmap.byteLength,8);assert.deepEqual(bitmap.layers.map(l=>l.floor),[7,6]);
 view.paintChunk(host,bitmap,0,0,256,256,true);assert.equal(draws.length,0);host.nativeFloorItems.push({floor:7,layer:-4,depth:1,draw:()=>draws.push('ship deck')},{floor:7,depth:1,draw:()=>draws.push('player/npc/monster on 7')},{floor:6,depth:1,draw:()=>draws.push('actor on 6')});host.nativeFloorItems.sort(compareFloorDraws).forEach(i=>i.draw());
 assert.deepEqual(draws,[[255,0,0,255],'ship deck','player/npc/monster on 7',[0,255,0,255],'actor on 6']);assert(bitmap.layers.every(l=>l.bitmap.width===0),'temporary layers close after their last deferred draw');
});
test('mainland loads only nearby command sectors, shares them across chunks and releases caches',async()=>{
 const prior=globalThis.OffscreenCanvas;globalThis.OffscreenCanvas=class {getContext(){return {drawImage(){},getImageData(){return {data:new Uint8ClampedArray(1024*32*4)}}}}};
 const calls=[];let closes=0;const view=new StreamedCoastView({bake:r=>({width:r.pixelWidth,height:r.pixelHeight,close(){closes++;}}),decode:async()=>({width:1024,height:32,close(){}}),fetchImpl:async(url,options)=>{calls.push({url,range:options.headers?.Range});if(url.endsWith('manifest.json'))return new Response(JSON.stringify(m()));if(url.includes('sectors.bin'))return new Response(new Uint8Array(6),{status:206,headers:{'Content-Range':options.headers.Range.replace('=',' ')+'/12'}});return new Response(new Uint8Array(1));}});
 try{
  view.source('/coastal-native/mainland/manifest.json');await view.loading;const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:500,height:220,unit:32,camera:{zoom:1},project:()=>({x:0,y:0})},state={map:{coast:{raster:{url:view.url}}}};
  // This test isolates sector/raster loading from the separate sea/chart image paths.
  view.water=view.overview=view.loadingOverview=null;for(let i=0;i<5;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}
  assert.equal(view.stats.error,null);assert.equal(view.stats.drawn,2);assert.equal(calls.filter(c=>c.range).length,1);assert.equal(view.stats.commandBytes,6);
  host.project=()=>({x:-1024,y:0});for(let i=0;i<5;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}assert.equal(calls.filter(c=>c.range).length,2);assert.ok(view.stats.commandBytes<=4*1048576);view.dispose();assert.equal(view.stats.commandBytes,0);assert.equal(view.stats.totalImageBytes,0);assert.ok(closes>=3);
 }finally{view.dispose();globalThis.OffscreenCanvas=prior;}
});

test('visible edges outside the raster cache still request their missing sectors',async()=>{
 const previousCanvas=globalThis.OffscreenCanvas,previousImage=globalThis.ImageData;globalThis.OffscreenCanvas=class {constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage(){},putImageData(){},getImageData(){return {data:new Uint8ClampedArray(1024*32*4)}}}}};globalThis.ImageData=class {};
 const calls=[],view=new StreamedCoastView({byteBudget:256*256*4,decode:async()=>({width:1024,height:32,close(){}}),fetchImpl:async(url,options)=>{if(url.endsWith('manifest.json'))return new Response(JSON.stringify(m()));if(url.includes('sectors.bin')){calls.push(options.headers.Range);return new Response(new Uint8Array(6),{status:206,headers:{'Content-Range':options.headers.Range.replace('=',' ')+'/12'}});}return new Response(new Uint8Array(1));}});
 try{view.source('/coastal-native/mainland/manifest.json');await view.loading;view.water=view.overview=view.loadingOverview=null;const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:1280,height:220,unit:32,camera:{zoom:1},project:()=>({x:0,y:0})},state={map:{coast:{raster:{url:view.url}}}};for(let i=0;i<20&&view.stats.drawn<3;i++){view.draw(host,state);await Promise.all([...view.pending.values(),...view.sectorPending.values()].map(r=>r.promise));}assert.equal(view.stats.error,null);assert.equal(view.stats.drawn,3);assert.equal(calls.length,2);assert.ok(view.stats.bytes<=256*256*4);
 }finally{view.dispose();globalThis.OffscreenCanvas=previousCanvas;globalThis.ImageData=previousImage;}
});

test('P45 retains rasters across roof visibility changes and invalidates only changed door chunks',()=>{
 const view=new StreamedCoastView(),doors=new Map([['door',true]]),land={doorRevision:2,doors},host={selected:'p',floorVisibility:{floor:7,first:0,last:7},landClient:{world:land},ctx:{save(){},restore(){},fillRect(){}},width:400,height:300},state={map:{}};
 view.source(null);view.draw(host,state);assert.equal(view.doorRevision,2);assert.deepEqual(view.doorStates,doors);
 let closes=0;const entry=range=>({record:{sector:0,range},bytes:12,bitmap:{close(){closes++;}}});view.sectorCache.set(0,{doors:[[0,'door',0,0,1]]});view.cache.set('door',entry([0,1]));view.cache.set('other',entry([1,1]));view.bytes=24;
 host.floorVisibility={floor:7,first:6,last:7};view.draw(host,state);assert.equal(view.cache.size,2);assert.equal(closes,0);
 doors.set('door',false);land.doorRevision=3;view.draw(host,state);assert.equal(closes,1);assert.equal(view.cache.size,1);assert(view.cache.has('other'));assert.equal(view.bytes,12);view.dispose();
});

test('native sector exhaustion retries after cooldown and validation failures stay fatal',async()=>{
 let time=0,attempts=0,fail=true;const view=new StreamedCoastView({now:()=>time,readConfig:{pause:async()=>{}},fetchImpl:async()=>{attempts++;if(fail)throw new TypeError('interrupted');return new Response(new Uint8Array(6),{status:206,headers:{'Content-Range':'bytes 0-5/12'}});}});
 view.url='/manifest.json';view.atlas={close(){}};view.manifest=m();view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert.equal(attempts,3);assert(view.sectorFailed.has(0));view.loadSector({sector:0});assert.equal(attempts,3);
 time=2001;fail=false;view.loadSector({sector:0});await view.sectorPending.get(0).promise;assert(view.sectorCache.has(0));assert(!view.sectorFailed.has(0));assert.equal(view.error,null);
 view.fetch=async()=>new Response(new Uint8Array(6),{status:200});view.loadSector({sector:1});await view.sectorPending.get(1).promise;assert(view.sectorFailed.has(1));assert(!view.retryAt.has('sector:1'));view.dispose();
});

test('prefetch cannot evict visible detail or repeatedly recompose rejected chunks under a tight budget',async()=>{
 let builds=0;const view=new StreamedCoastView({byteBudget:2*256*256*4,bake:r=>{builds++;return {width:r.pixelWidth,height:r.pixelHeight,close(){}};}});view.source=()=>{};view.url='/manifest.json';view.manifest=m();view.atlas={width:1024,height:32,close(){}};view.index=new Map([0,256,512].map(x=>[x+':0',{x,y:0,width:256,height:256,pixelWidth:256,pixelHeight:256,file:'c'+x+'.png',sector:0,range:[0,1]}]));view.sectorCache.set(0,{bytes:new Uint8Array(6)});
 const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:500,height:220,unit:32,camera:{zoom:1},project:()=>({x:0,y:0})};
 for(let i=0;i<12;i++){view.draw(host,{});await Promise.all([...view.pending.values()].map(r=>r.promise));}
 assert.equal(view.drawn,2);assert.equal(view.cache.size,2);assert.equal(view.evictions,0);assert.equal(builds,3);assert.equal(view.prefetchRejected.size,1);assert(view.bytes<=view.byteBudget);view.dispose();
});

test('door rasters invalidate when an applied door map changes at a colliding mechanism revision',()=>{const view=new StreamedCoastView(),land={doorRevision:1,doors:new Map([['door',false]])},host={selected:'p',floorVisibility:{floor:7,first:0,last:7},landClient:{world:land},ctx:{save(){},restore(){},fillRect(){}},width:100,height:100},state={map:{}};try{view.source(null);view.draw(host,state);let closes=0;view.sectorCache.set(0,{doors:[[0,'door',0,0,1]]});view.cache.set('door',{record:{sector:0,range:[0,1]},bytes:12,bitmap:{close(){closes++;}}});view.bytes=12;land.doors=new Map([['door',true]]);view.draw(host,state);assert.equal(closes,1);assert.equal(view.cache.size,0);assert.equal(view.doorStates.get('door'),true);}finally{view.dispose();}});
function animatedFixture(t){
 const priorCanvas=globalThis.OffscreenCanvas,priorImage=globalThis.ImageData;let clock=0;
 globalThis.ImageData=class{constructor(data){this.data=data;}};
 globalThis.OffscreenCanvas=class{constructor(width,height){Object.assign(this,{width,height});}getContext(){return {putImageData:image=>this.pixels=image.data};}};
 t.after(()=>{globalThis.OffscreenCanvas=priorCanvas;globalThis.ImageData=priorImage;});
 const atlas={width:64,pixels:new Uint8ClampedArray(64*32*4),close(){}};atlas.pixels.set([255,0,0,255],0);
 const bytes=new Uint8Array(12),orders=new Uint8Array(20),order=new DataView(orders.buffer);order.setInt16(10,1,true);order.setUint8(14,2);
 const record={file:'animated',sector:0,range:[0,2],x:0,y:0,pixelWidth:256,pixelHeight:256},view=new StreamedCoastView({now:()=>clock});
 view.manifest={atlas:{width:64}};view.atlas=atlas;view.pixelAtlas=true;view.rasterPriority=new Set(['animated']);
 view.sectorCache.set(0,{bytes,orders,floors:new Uint8Array([7,7]),fidelity:[[1,0,[0,1]]]});
 const raster=(b,r,d)=>{const job=nativeRasterJob(atlas,b,r,d);let step;do{step=job.next();}while(!step.done);return step.value;};
 view.rasterizer={run:async(...args)=>raster(...args),dispose(){}};t.after(()=>view.dispose());
 return {view,record,raster,time:n=>{clock=n;},load:async refresh=>{view.load(record,refresh);await view.pending.get('animated')?.promise;}};
}

test('animation refresh preserves static canvas identity, transparent replacement, draw order and final disposal',async t=>{
 const f=animatedFixture(t);await f.load();const before=f.view.cache.get('animated').bitmap,stable=before.layers[0],oldAnimation=before.layers[1].bitmap;
 f.time(500);await f.load(true);const after=f.view.cache.get('animated').bitmap;
 assert.equal(f.view.error,null);assert.equal(after.layers[0],stable);assert.equal(stable.bitmap.width,1);assert.equal(oldAnimation.width,0);assert.equal(after.layers[1].width,0);
 assert.equal(f.view.bytes,after.byteLength);assert(f.view.bytes<=f.view.byteBudget);
 f.time(1000);await f.load(true);const last=f.view.cache.get('animated').bitmap;assert.equal(last.layers[0],stable);assert.equal(last.layers[1].bitmap.pixels[3],255);
 f.view.dispose();assert.equal(stable.bitmap.width,0);assert.equal(last.layers.length,0);
});

test('aborted or evicted animation refresh cannot take ownership of retained static pixels',async t=>{
 const f=animatedFixture(t);await f.load();const original=f.view.cache.get('animated'),stable=original.bitmap.layers[0].bitmap;let complete;
 f.view.rasterizer.run=(b,r,d)=>new Promise(ok=>{complete=()=>ok(f.raster(b,r,d));});f.time(500);f.view.load(f.record,true);const pending=f.view.pending.get('animated');pending.controller.abort();complete();await pending.promise;
 assert.equal(f.view.cache.get('animated'),original);assert.equal(stable.width,1);
 f.view.load(f.record,true);const evicted=f.view.pending.get('animated');original.bitmap.close();f.view.bytes-=original.bytes;f.view.cache.delete('animated');complete();await evicted.promise;
 assert.equal(f.view.cache.size,0);assert.equal(f.view.bytes,0);assert.equal(f.view.error,null);
});

test('dense visible rasters settle within the byte budget and a new viewport regains native detail',async()=>{
 const view=new StreamedCoastView({byteBudget:400000,bake:r=>({width:r.pixelWidth,height:r.pixelHeight,close(){}})});
 try{
  view.source(null);view.atlas={close(){}};view.manifest={tileSize:1,worldHeight:512};view.index=new Map();
  for(let i=0;i<2;i++)view.index.set(i*256+':0',{x:i*256,y:0,width:256,height:256,pixelWidth:256,pixelHeight:256,file:'chunk'+i,sector:0,range:[0,1]});
  view.sectorCache.set(0,{});view.pump=()=>{};
  const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},project:()=>({x:0,y:0}),unit:32,camera:{zoom:1},width:512,height:256};
  for(let i=0;i<12;i++){
   view.draw(host,{});await Promise.all([...view.pending.values()].map(r=>r.promise));assert.ok(view.bytes<=view.byteBudget);
   if(view.drawn===2)break;
  }
  assert.equal(view.drawn,2);assert.ok(view.plan.side<256);
  const evictions=view.evictions;view.draw(host,{});assert.equal(view.evictions,evictions);
  host.width=256;view.draw(host,{});assert.equal(view.plan.side,256);
 }finally{view.dispose();}
});

test('P45 scans immutable chunk floor metadata once across repeated frames and floor cuts',()=>{
 const view=new StreamedCoastView(),record={x:0,y:0,sector:0,range:[0,2]},floors=new Uint8Array([7,8]);let reads=0;
 try{
  view.sectorCache.set(0,{get floors(){reads++;return floors;}});
  assert.deepEqual(view.requested(record),[7]);const first=reads;assert(first>0);
  view.underground=true;view.cutFloor=8;view.lastFloor=10;
  for(let i=0;i<10;i++)assert.deepEqual(view.requested(record),[8]);
  assert.equal(reads,first);
 }finally{view.dispose();}
});
