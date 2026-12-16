import test from 'node:test';import assert from 'node:assert/strict';
import {NativeCoastView,validateNativeManifest} from '../src/native-coast-view.mjs';
const manifest=()=>({version:1,id:'test',chunkSize:256,pixelsPerTile:32,tileSize:3,worldHeight:510,floors:[0,7],chunks:[[0,0,'c0_0.png'],[256,0,'c1_0.png'],[512,0,'c2_0.png']]});
test('native manifest only permits bounded same-directory surface chunks',()=>{
 assert.equal(validateNativeManifest(manifest()).chunks.length,3);assert.throws(()=>validateNativeManifest({...manifest(),chunks:[[0,0,'../outside.png']]}));assert.throws(()=>validateNativeManifest({...manifest(),floors:[0,15]}));assert.throws(()=>validateNativeManifest({...manifest(),chunkSize:4096}));
});
test('visible native chunks use bounded concurrent loads, preserve nearest pixels and evict old bitmaps',async()=>{
 let active=0,maxActive=0,closed=0;const requests=[],draws=[],view=new NativeCoastView({byteBudget:2*256*256*4,fetchImpl:async url=>{requests.push(url);if(url.endsWith('manifest.json'))return {ok:true,text:async()=>JSON.stringify(manifest())};active++;maxActive=Math.max(active,maxActive);await new Promise(r=>setImmediate(r));active--;return {ok:true,blob:async()=>({})};},decode:async()=>({width:256,height:256,close(){closed++;}})});
 const ctx={save(){},restore(){},drawImage(...a){draws.push(a)},fillText(){}},host={ctx,width:500,height:220,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})},state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}};
 for(let i=0;i<8;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}assert.equal(view.stats.drawn,2);assert.ok(maxActive<=2);assert.ok(view.stats.bytes<=2*256*256*4);assert.equal(ctx.imageSmoothingEnabled,false);assert.ok(draws.every(a=>a[3]>0&&a[4]>0));assert.ok(!requests.some(u=>u.endsWith('c2_0.png')));
 host.project=()=>({x:-512,y:0});for(let i=0;i<5;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}assert.ok(closed>=1);assert.ok(view.stats.bytes<=2*256*256*4);view.dispose();assert.equal(view.stats.bytes,0);assert.equal(view.stats.pending,0);
});


test('native loading draws a coarse overview under missing details and cancels obsolete requests',async()=>{
 const m=manifest();m.overview={filename:'overview.png',x:0,y:0,width:768,height:256,stride:16};const requests=[],aborted=[];let block=false;
 const view=new NativeCoastView({fetchImpl:async(url,{signal})=>{requests.push(url);if(url.endsWith('manifest.json'))return {ok:true,text:async()=>JSON.stringify(m)};if(block&&!url.endsWith('overview.png'))return new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>{aborted.push(url);reject(new DOMException('Aborted','AbortError'));});});return {ok:true,blob:async()=>({overview:url.endsWith('overview.png')})};},decode:async blob=>({width:blob.overview?48:256,height:blob.overview?16:256,close(){}})});
 const draws=[],ctx={save(){},restore(){},drawImage(...a){draws.push(a)},fillRect(){},translate(){},scale(){},createPattern(){return {}}},host={ctx,width:220,height:220,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})},state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}};
 view.draw(host,state);await view.loading;block=true;view.draw(host,state);assert.equal(view.pending.size,2);host.project=()=>({x:-512,y:0});view.draw(host,state);await new Promise(r=>setImmediate(r));assert.ok(aborted.some(u=>u.endsWith('c0_0.png')));assert.ok(!view.failed.has('c0_0.png'));
 block=false;for(let i=0;i<8;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}assert.ok(view.cache.has('overview.png'));view.cache.delete('c2_0.png');draws.length=0;view.draw(host,state);assert.ok(draws.some(a=>a[0].width===48),'overview fills pending detail');assert.ok(view.stats.bytes<=8*1048576);view.dispose();
});

test('native manifest validates a compact repeating sea pattern and low resolution overview',()=>{
 const m={...manifest(),water:{filename:'water.png',width:128,height:128},overview:{filename:'overview.png',x:0,y:0,width:768,height:256,stride:16}};
 assert.equal(validateNativeManifest(m).water.filename,'water.png');assert.throws(()=>validateNativeManifest({...m,water:{filename:'../water.png',width:128,height:128}}));assert.throws(()=>validateNativeManifest({...m,water:{filename:'water.png',width:4096,height:4096}}));
});


test('native map placement and 32px tiles project at exactly one deck-cell size',async()=>{
 const m={...manifest(),tileSize:1,origin:{x:384,y:340}},draws=[];
 const view=new NativeCoastView({fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify(m)})}),state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}},projected=[];
 const host={ctx:{save(){},restore(){},fillRect(){},drawImage(...a){draws.push(a);}},width:30000,height:20000,unit:26,camera:{zoom:1},project:(x,y)=>{projected.push({x,y});return {x:(x-384)*26,y:(340-y)*26};}};
 view.draw(host,state);await view.loading;view.load=()=>{};view.cache.set('c0_0.png',{bitmap:{close(){}},bytes:0});view.draw(host,state);
 assert.deepEqual(projected.at(-1),{x:384,y:340});assert.equal(draws[0][3]/8,26,'eight native tiles per256px chunk equal eight one-metre deck cells');assert.throws(()=>validateNativeManifest({...m,origin:{x:Infinity,y:0}}));view.dispose();
});


test('a wide open-sea view uses repeating water rather than magnifying the coarse chart',async()=>{
 const m={...manifest(),tileSize:1,water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:768,height:256,stride:16}},draws=[];
 const view=new NativeCoastView({fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify(m)})}),state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}},ctx={save(){},restore(){},fillRect(){},drawImage(...a){draws.push(a);},createPattern(){return {};},translate(){},scale(){}},host={ctx,width:1000,height:1000,unit:10,camera:{zoom:1},project:()=>({x:10000,y:10000})};
 view.draw(host,state);await view.loading;view.load=()=>{};for(const [file,width,height]of [['water.png',32,32],['overview.png',48,16]])view.cache.set(file,{bitmap:{width,height,close(){}},bytes:0});view.draw(host,state);assert.equal(draws.length,0);assert.equal(view.stats.drawn,0);view.dispose();
});

test('small camera movements reuse visibility work and local views do not scan the whole map',async()=>{
 const m={...manifest(),chunks:Array.from({length:1200},(_,i)=>[i%40*256,Math.floor(i/40)*256,`c${i%40}_${Math.floor(i/40)}.png`])};
 const view=new NativeCoastView({fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify(m)})}),state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}};
 let offset=20,queries=0,scans=0;const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:200,height:200,unit:32/3,camera:{zoom:1},project:()=>({x:-offset,y:-20})};
 view.draw(host,state);await view.loading;view.load=()=>{};
 const get=view.index.get.bind(view.index),values=view.index.values.bind(view.index);
 view.index.get=key=>{queries++;return get(key);};view.index.values=()=>{scans++;return values();};
 view.draw(host,state);assert.equal(scans,0,'a local view should query nearby coordinates only');assert.ok(queries<=9);
 const initial=queries;offset=25;view.draw(host,state);assert.equal(queries,initial,'sub-chunk movement should reuse its visibility plan');
 offset=300;view.draw(host,state);assert.ok(queries>initial,'crossing a chunk boundary refreshes visibility');
 host.overview=true;view.draw(host,state);host.overview=false;view.draw(host,state);view.dispose();
});

test('a full cache replaces stale scenery with the next seam instead of disabling prefetch',async()=>{
 const m={...manifest(),chunks:[...manifest().chunks,[768,0,'c3_0.png']]},closed=[],requests=[];
 const view=new NativeCoastView({byteBudget:2*256*256*4,fetchImpl:async url=>{requests.push(url);return url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>({})};},decode:async()=>({width:256,height:256,close(){}})});
 const state={map:{coast:{raster:{url:'/coastal-native/test/manifest.json'}}}},host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:220,height:220,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})};
 view.draw(host,state);await view.loading;
 for(const file of ['c0_0.png','c3_0.png'])view.cache.set(file,{bitmap:{close(){closed.push(file);}},bytes:256*256*4});view.bytes=2*256*256*4;
 for(let i=0;i<3;i++){view.draw(host,state);await new Promise(r=>setImmediate(r));}
 assert.ok(requests.some(url=>url.endsWith('c1_0.png')),'the approaching seam is prefetched even after an earlier pan fills the cache');
 assert.ok(view.cache.has('c0_0.png'),'visible detail stays resident');assert.ok(view.cache.has('c1_0.png'));assert.deepEqual(closed,['c3_0.png']);assert.equal(view.bytes,view.byteBudget);view.dispose();
});

test('one static atlas builds every visible sharp chunk without fetching detail PNGs or waiting for another frame',async()=>{
 const m={...manifest(),atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:18,ranges:[[0,1],[1,1],[2,1]],revision:'a'.repeat(64)}},requests=[];let closed=0,bakes=0;
 const view=new NativeCoastView({fetchImpl:async url=>{requests.push(url);return url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>new Blob([new Uint8Array(18)])};},decode:async()=>({width:32,height:32,close(){closed++;}}),bake:async()=>{bakes++;return {width:256,height:256,close(){closed++;}};}});
 await view.prepare('/coastal-native/test/manifest.json');assert.equal(view.stats.atlasBytes,4096);
 const host={ctx:{save(){},restore(){},fillRect(){},drawImage(){}},width:768,height:220,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})};
 view.draw(host,{map:{coast:{raster:{url:view.url}}}});for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
 assert.equal(view.cache.size,3);assert.equal(bakes,3);assert.equal(requests.length,3);assert.ok(requests.slice(1).every(url=>url.endsWith('?v='+m.atlas.revision)));assert.equal(view.stats.pngRequests,0);assert.equal(view.stats.pending,0);view.dispose();assert.equal(closed,4);assert.equal(view.stats.totalImageBytes,0);
});

test('an obsolete locally baked chunk is closed rather than installed after disposal',async()=>{
 let resolveBake,closed=0;const m={...manifest(),chunks:manifest().chunks.slice(0,1),atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:6,ranges:[[0,1]],revision:'a'.repeat(64)}};
 const view=new NativeCoastView({fetchImpl:async url=>url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>new Blob([new Uint8Array(6)])},decode:async()=>({width:32,height:32,close(){closed++;}}),bake:()=>new Promise(resolve=>{resolveBake=resolve;})});
 await view.prepare('/coastal-native/test/manifest.json');const promise=(view.load(view.index.get('0:0')),view.pending.get('c0_0.png').promise);view.dispose();resolveBake({width:256,height:256,close(){closed++;}});await promise;assert.equal(view.cache.size,0);assert.equal(closed,2);
});

test('a corrupt atlas fails preparation and releases its bitmap',async()=>{
 let closed=0;const m={...manifest(),atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:18,ranges:[[0,1],[1,1],[2,1]],revision:'a'.repeat(64)}};
 const view=new NativeCoastView({fetchImpl:async url=>url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>new Blob([new Uint8Array(18)])},decode:async()=>({width:64,height:32,close(){closed++;}})});
 await assert.rejects(view.prepare('/coastal-native/test/manifest.json'),/dimensions/);assert.equal(closed,1);assert.equal(view.stats.atlasBytes,0);view.dispose();
});

test('a prepared static atlas draws sharp scenery on the first viewport frame',async()=>{
 const m={...manifest(),overview:{filename:'overview.png',x:0,y:0,width:768,height:256,stride:16},atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:18,ranges:[[0,1],[1,1],[2,1]],revision:'a'.repeat(64)}},draws=[];
 const view=new NativeCoastView({fetchImpl:async url=>url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>Object.assign(new Blob([new Uint8Array(18)]),{overview:url.includes('overview.png')})},decode:async blob=>({width:blob.overview?48:32,height:blob.overview?16:32,close(){}}),bake:()=>({width:256,height:256,close(){}})});
 await view.prepare('/coastal-native/test/manifest.json');view.draw({ctx:{save(){},restore(){},fillRect(){},drawImage(bitmap){draws.push(bitmap.width);}},width:768,height:220,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})},{map:{coast:{raster:{url:view.url}}}});
 assert.deepEqual(draws,[256,256,256]);assert.equal(view.stats.fallbacks,0);assert.equal(view.stats.localChunks,3);view.dispose();
});

test('zoomed-out world views retain native detail instead of switching to the chart image',async()=>{
 const m={...manifest(),overview:{filename:'overview.png',x:0,y:0,width:768,height:256,stride:16},atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:18,ranges:[[0,1],[1,1],[2,1]],revision:'a'.repeat(64)}},draws=[],sizes=[];
 const view=new NativeCoastView({byteBudget:256*256*4,fetchImpl:async url=>url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>Object.assign(new Blob([new Uint8Array(18)]),{overview:url.includes('overview.png')})},decode:async blob=>({width:blob.overview?48:32,height:blob.overview?16:32,close(){}}),bake:r=>{sizes.push(r.pixelWidth);return {width:r.pixelWidth,height:r.pixelHeight,close(){}};}});
 await view.prepare('/coastal-native/test/manifest.json');const host={ctx:{save(){},restore(){},fillRect(){},drawImage(bitmap){draws.push(bitmap.width);}},width:384,height:128,unit:32/3,camera:{zoom:.5},project:()=>({x:0,y:0})};
 view.draw(host,{map:{coast:{raster:{url:view.url}}}});assert.deepEqual(draws,[128,128,128]);assert.equal(view.stats.drawn,3);assert.ok(view.bytes<=view.byteBudget);assert.equal(view.plan.coarse,false);
 const baked=sizes.length;view.draw(host,{map:{coast:{raster:{url:view.url}}}});assert.equal(sizes.length,baked,'a stationary zoomed view reuses its detailed rasters');
 host.dpr=2;draws.length=0;view.draw(host,{map:{coast:{raster:{url:view.url}}}});assert.deepEqual(draws,[256,256,256],'raster density accounts for physical screen pixels');assert.ok(view.bytes<=view.byteBudget);
 host.overview=true;draws.length=0;for(let i=0;i<3;i++){view.draw(host,{map:{coast:{raster:{url:view.url}}}});await new Promise(r=>setImmediate(r));}assert.deepEqual(draws,[],'pixel maps never enter native terrain rendering');assert.equal(sizes.length,baked+3,'opening the map must not bake any extra terrain');view.dispose();
});

test('an over-budget atlas view draws uncached edges and returns to full detail without growing the cache',async()=>{
 const m={...manifest(),atlas:{filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:18,ranges:[[0,1],[1,1],[2,1]],revision:'a'.repeat(64)}},draws=[];let closed=0;
 const view=new NativeCoastView({byteBudget:256*256*4,fetchImpl:async url=>url.endsWith('manifest.json')?{ok:true,text:async()=>JSON.stringify(m)}:{ok:true,blob:async()=>new Blob([new Uint8Array(18)])},decode:async()=>({width:32,height:32,close(){}}),bake:r=>({width:r.pixelWidth,height:r.pixelHeight,close(){closed++;}})});
 await view.prepare('/coastal-native/test/manifest.json');const host={ctx:{save(){},restore(){},fillRect(){},drawImage(bitmap){draws.push(bitmap.width);}},width:768,height:256,unit:32/3,camera:{zoom:1},project:()=>({x:0,y:0})},state={map:{coast:{raster:{url:view.url}}}};
 view.draw(host,state);assert.equal(view.stats.drawn,3);assert.equal(view.stats.streamed,2);assert.equal(closed,2);assert.equal(view.bytes,view.byteBudget);assert.equal(view.plan.coarse,false);
 host.camera.zoom=.25;host.width=192;draws.length=0;view.draw(host,state);assert.deepEqual(draws,[64,64,64]);assert.ok(view.bytes<=view.byteBudget);
 host.camera.zoom=1;host.width=200;draws.length=0;view.draw(host,state);assert.deepEqual(draws,[256]);assert.equal(view.stats.detailPixels,256);assert.ok(view.bytes<=view.byteBudget);view.dispose();
});
