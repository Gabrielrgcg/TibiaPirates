import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {WorldSceneryView,createSceneryMaterial} from '../src/world-scenery-view.mjs';
import {GROUND_HEIGHT,STOREY_HEIGHT} from '../src/coast-world.mjs';
import {bindLandCutaway,LandScene} from '../../naval/src/land-scene.mjs';
import {validatePlacements} from '../src/world-placements.mjs';
import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
const revision='c'.repeat(64);
function fixture(heights){
 const geometry=new Uint8Array(108),g=new DataView(geometry.buffer);for(let i=0;i<24;i++)g.setFloat32(i*4,i*.01,true);for(let i=0;i<3;i++)g.setUint32(96+i*4,i,true);
 const placements=new Uint8Array(24),p=new DataView(placements.buffer);for(const [i,x,z,e]of [[0,1,7,0],[1,2,3,8],[2,513,7,0]]){p.setUint16(i*8,x,true);p.setUint16(i*8+2,1,true);p.setUint8(i*8+6,z);p.setUint8(i*8+7,e);}
 const index={version:1,revision,origin:{x:0,y:0},...(heights?{heights}:{}),pages:[{lit:'scenery/p0-lit.png',glow:'scenery/p0-glow.png',width:512,height:32}],models:[{id:2767,offset:0,length:108,vertices:3,indices:3,page:0,bounds:[0,0,0,1,1,1]}],sectors:[[0,0,0,16,2],[512,0,16,8,1]]};
 const resources=new Map([['scenery/index.json',new TextEncoder().encode(JSON.stringify(index))],['scenery/geometry.bin',geometry],['scenery/placements.bin',placements],['scenery/p0-lit.png',new Uint8Array([1])],['scenery/p0-glow.png',new Uint8Array([1])]]),descriptor={filename:'scenery/index.json',revision,files:[...resources].map(([filename,b])=>({filename,bytes:b.length}))};let closed=0;const calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url,range:options.headers?.Range});const name=url.split('/map/')[1].split('?')[0],data=resources.get(name);if(!data)return new Response('',{status:404});if(options.headers?.Range){const [,a,b]=/bytes=(\d+)-(\d+)/.exec(options.headers.Range);return new Response(data.slice(+a,+b+1),{status:206});}return new Response(data);};return {descriptor,index,resources,calls,fetchImpl,decode:async()=>({width:512,height:32,close(){closed++;}}),closed:()=>closed};
}
async function settle(view,eye){for(let i=0;i<12;i++){view.update(eye);await new Promise(r=>setImmediate(r));}}
for(const batching of [false,true])test('any scenery switches between original geometry and on-demand billboard without moving collision; batching='+batching,async()=>{
 const f=fixture(),m=f.index.models[0],pixels=new Uint8Array(16).fill(255);m.id=2700;m.sprite={offset:0,length:16,width:2,height:2,pivot:[2,2],anchor:[.5,0,1],rotation:Math.PI/4};f.resources.set('scenery/sprites.bin',pixels);f.descriptor.files.push({filename:'scenery/sprites.bin',bytes:16});const bytes=new TextEncoder().encode(JSON.stringify(f.index));f.resources.set('scenery/index.json',bytes);f.descriptor.files[0].bytes=bytes.length;
 const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);view.batching=batching;view.selectable=!batching;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);assert.equal(view.stats.instances,2);assert(!view.chunks[0].material.userData.plantBillboard);const solidBounds=view.cameraBounds(eye).map(b=>[...b.min.toArray(),...b.max.toArray()]);
  view.placements=validatePlacements({version:1,entries:{},renderModes:{'scenery:2700':'billboard'}});await settle(view,eye);assert.equal(view.error,null);assert.equal(view.stats.instances,2);assert(view.chunks[0].material.userData.plantBillboard);assert.equal(view.pages.get('sprite:2700').textures[0].isDataTexture,true);assert(f.calls.some(c=>c.url.includes('sprites.bin')&&c.range==='bytes=0-15'));assert.deepEqual(view.cameraBounds(eye).map(b=>[...b.min.toArray(),...b.max.toArray()]),solidBounds);const mesh=view.chunks[0],calls=f.calls.length;view.viewKey='turned';await settle(view,eye);assert.equal(view.chunks[0],mesh);assert.equal(f.calls.length,calls);
  view.placements=validatePlacements({version:1,entries:{'scenery:2700':[.25,.5,.1]},renderModes:{'scenery:2700':'flat'}});await settle(view,eye);assert.equal(view.error,null);assert.equal(view.stats.instances,2);const flat=view.chunks[0];assert(flat.material.userData.sceneryFlat);assert(!flat.material.userData.plantBillboard);assert(flat.material.polygonOffset);assert(view.readyNear(eye));const matrix=new THREE.Matrix4();flat.getMatrixAt(0,matrix);assert(Math.abs(matrix.elements[12]-1.25)<1e-6);assert(Math.abs(matrix.elements[13]-GROUND_HEIGHT-.1)<1e-6);assert(Math.abs(matrix.elements[14]-.5)<1e-6);const callsFlat=f.calls.length;view.viewKey='pitched';await settle(view,eye);assert.equal(view.chunks[0],flat);assert.equal(f.calls.length,callsFlat);view.floorVisibility={floor:7,range:[7,7]};await settle(view,eye);assert.equal(view.stats.instances,1);view.floorVisibility=null;await settle(view,eye);assert.equal(view.stats.instances,2);const box=view.spriteBounds(view.index.models[0]);assert(Math.abs(box[4]-box[1])<1e-6);assert.deepEqual(view.index.models[0].bounds,[0,0,0,1,1,1]);
  view.placements=validatePlacements({version:1,entries:{},renderModes:{'scenery:2700':'model'}});await settle(view,eye);assert(!view.chunks[0].material.userData.plantBillboard);assert.equal(view.stats.instances,2);assert(view.stats.textureBytes<=view.textureBudget);assert(view.stats.bytes<=view.geometryBudget);
 }finally{view.dispose();}assert.equal(view.stats.bytes,0);assert.equal(view.stats.textureBytes,0);
});

test('scenery preparation yields, replaces stale floor work and reuses the settled cache',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);view.batching=true;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);const calls=f.calls.length;
  view.dirty=true;view.update(eye,null,new PreparationBudget(0));assert(view.work);assert.equal(view.readyNear(eye),false);
  view.floorVisibility={floor:7,range:[7,7]};let clock=0;for(let i=0;i<64;i++){view.update(eye,null,new PreparationBudget(3,()=>clock++));await new Promise(r=>setImmediate(r));}
  assert.equal(view.work,null);assert(view.readyNear(eye));assert.equal(view.stats.instances,1);assert.equal(f.calls.length,calls);const builds=view.pageBatches.builds;for(let i=0;i<10;i++)view.update(eye,null,new PreparationBudget(2));assert.equal(view.pageBatches.builds,builds);
 }finally{view.dispose();assert.equal(view.work,null);assert.equal(view.stats.bytes,0);}
});
test('moving a native item removes its exact placement and camera obstruction without moving the camera',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);assert.equal(view.stats.instances,2);assert(view.cameraBounds(eye).some(b=>b.min.x===1));view.hiddenItems=new Set(['2767:1:-2:7:0']);await settle(view,eye);assert.equal(view.stats.instances,1);assert(!view.cameraBounds(eye).some(b=>b.min.x===1),'Removed scenery must not keep hiding the camera view');view.hiddenItems=new Set();await settle(view,eye);assert.equal(view.stats.instances,2);assert(view.cameraBounds(eye).some(b=>b.min.x===1));}finally{view.dispose();}
});
for(const batching of [false,true])test('plant billboards retain anchors, floors, bounds and stable batches; batching='+batching,async()=>{
 const f=fixture(),originalBounds=[...f.index.models[0].bounds];f.index.models[0].billboard={page:0,rect:[1,1,24,24],pivot:[24,24],anchor:[.5,0,1],rotation:Math.PI/4};
 const bytes=new TextEncoder().encode(JSON.stringify(f.index));f.resources.set('scenery/index.json',bytes);f.descriptor.files[0].bytes=bytes.length;
 const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});view.batching=batching;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;const eye=new THREE.Vector3(0,2,0);await settle(view,eye);assert.equal(view.error,null);assert.equal(view.stats.instances,2);assert(view.readyNear(eye));
  assert(!f.calls.some(c=>c.url.includes('geometry.bin')),'visual plants never download solid geometry');assert.deepEqual(view.index.models[0].bounds,originalBounds);assert(view.cameraBounds(eye).some(b=>b.max.x===2));
  const mesh=view.chunks[0],matrix=new THREE.Matrix4(),calls=f.calls.length,bounds=mesh.boundingBox.clone();mesh.getMatrixAt(0,matrix);assert.deepEqual(matrix.elements.slice(12,15),[1,Math.fround(GROUND_HEIGHT),1]);assert(mesh.material.userData.plantBillboard);assert(bounds.max.z>2);
  view.viewKey='turned';await settle(view,eye);assert.equal(view.chunks[0],mesh);assert.equal(f.calls.length,calls);
  view.floorVisibility={floor:7,range:[7,7]};await settle(view,eye);assert.equal(view.stats.instances,1);assert(view.readyNear(eye));
  const page=view.pages.get(0);let released=0;page.plantMaterial.addEventListener('dispose',()=>released++);view.dispose();assert.equal(released,1);assert.equal(view.stats.bytes,0);assert.equal(view.stats.batchBytes,0);assert.equal(view.stats.textureBytes,0);
 }finally{view.dispose();}assert.equal(f.closed(),2);
});
test('scenery uses the same native cut range and updates without moving the camera cell',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});try{view.source('/map/manifest.json',f.descriptor);await view.loading;const eye=new THREE.Vector3(0,2,0);await settle(view,eye);assert.equal(view.stats.instances,2);view.floorVisibility={first:7,last:7,range:[7,7]};await settle(view,eye);assert.equal(view.stats.instances,1);view.floorVisibility={first:0,last:7,range:[0,7]};await settle(view,eye);assert.equal(view.stats.instances,2);}finally{view.dispose();}
});
test('distant offscreen scenery is deferred and turning refreshes it without moving',async()=>{
 const f=fixture(),p=new DataView(f.resources.get('scenery/placements.bin').buffer);p.setUint16(8,24,true);p.setUint8(14,7);const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;const eye=new THREE.Vector3(0,2,0);view.viewKey='west';view.viewFrustum={intersectsBox:b=>b.min.x<10};await settle(view,eye);assert.equal(view.stats.instances,1);view.viewKey='east';view.viewFrustum={intersectsBox:()=>true};await settle(view,eye);assert.equal(view.stats.instances,2);}finally{view.dispose();}
});
test('runtime texture-page batches retain floor anchors, readiness and bounded copies',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});view.batching=true;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;const eye=new THREE.Vector3(0,2,0);await settle(view,eye);assert.equal(view.chunks.length,1);const mesh=view.chunks[0];assert(mesh.isBatchedMesh);assert.equal(mesh.instanceCount,2);assert(view.readyNear(eye));assert(view.stats.batchBytes<=view.geometryBudget);assert(Number.isFinite(view.stats.instanceBytes));const matrix=new THREE.Matrix4();mesh.getMatrixAt(1,matrix);assert(Math.abs(matrix.elements[13]-(GROUND_HEIGHT+4*STOREY_HEIGHT+.5))<1e-5);view.floorVisibility={first:7,last:7,range:[7,7]};await settle(view,eye);assert.equal(view.chunks[0].instanceCount,1);assert(view.readyNear(eye));}finally{view.dispose();}assert.equal(view.stats.batchBytes,0);
});
test('runtime camera turns keep resident batches stable and support readiness includes source floors',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});view.batching=true;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;const eye=new THREE.Vector3(0,2,0);view.viewFrustum={intersectsBox:()=>true};for(let i=0;i<12;i++){view.update(eye,[{x:0,z:0,floors:[7]}]);await new Promise(r=>setImmediate(r));}assert.equal(view.stats.instances,1);view.viewKey='turned';view.renderEye=new THREE.Vector3(-12,2,0);view.viewFrustum={intersectsBox:()=>false};const mesh=view.chunks[0];view.update(eye,[{x:0,z:0,floors:[7]}]);assert.equal(view.chunks[0],mesh);for(let i=0;i<12;i++){view.update(eye,[{x:0,z:0,floors:[7,3]}]);await new Promise(r=>setImmediate(r));}assert.equal(view.stats.instances,2,'a newly prepared support floor admits its props without movement');}finally{view.dispose();}
});

test('live project offsets move every matching scenery instance and camera bound without rebaking geometry or textures',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);const mesh=view.chunks[0],before=Array.from(mesh.instanceMatrix.array),geometry=mesh.geometry,bytes=view.stats.bytes,box=view.cameraBounds(eye)[0].clone(),requests=f.calls.length;view.placements=validatePlacements({version:1,entries:{'scenery:2767':[.25,.5,.1]}});await settle(view,eye);const moved=view.chunks[0];assert.equal(moved.geometry,geometry);assert.equal(f.calls.length,requests);for(let i=0;i<moved.count;i++){const at=i*16;assert(Math.abs(moved.instanceMatrix.array[at+12]-before[at+12]-.25)<1e-5);assert(Math.abs(moved.instanceMatrix.array[at+13]-before[at+13]-.1)<1e-5);assert(Math.abs(moved.instanceMatrix.array[at+14]-before[at+14]+.5)<1e-5);}const next=view.cameraBounds(eye)[0];assert(Math.abs(next.min.x-box.min.x-.25)<1e-5);assert(Math.abs(next.min.y-box.min.y-.1)<1e-5);assert(Math.abs(next.min.z-box.min.z+.5)<1e-5);assert.equal(view.stats.bytes,bytes);}finally{view.dispose();}
});

test('roof height anchors align scenery meshes and camera bounds without collision-stream queries',async()=>{
 const f=fixture([[1,-2,7,-890]]),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));const matrix=new THREE.Matrix4();view.chunks[0].getMatrixAt(0,matrix);assert(Math.abs(matrix.elements[13]-GROUND_HEIGHT+.89)<1e-6);assert(view.cameraBounds(new THREE.Vector3(1,1,1)).some(b=>Math.abs(b.min.y-GROUND_HEIGHT+.89)<1e-6));}finally{view.dispose();}
});

test('native sprite paint is scene-lit instead of a self-lit scenery material',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));
  const page=view.pages.get(0),material=page.material;assert.equal(material.isMeshLambertMaterial,true);
  assert.equal(material.emissive.getHex(),0,'ordinary scenery has no self-lighting');
  assert.equal(material.map,page.textures[0]);assert.equal(material.emissiveMap,page.textures[1],'native paint remains available to the shader');
 }finally{view.dispose();}
});

test('floor cutaways retain a material lighting policy in the compiled-program cache key',()=>{
 const land=new LandScene(new THREE.Scene()),material=createSceneryMaterial(null,null);material.customProgramCacheKey=()=> 'scene-lighting-policy';
 try{bindLandCutaway(material,land.uniform);assert.match(material.customProgramCacheKey(),/scene-lighting-policy/);}
 finally{material.dispose();land.dispose();}
});
test('map scenery instances repeat geometry, retain source floors and upload only a changed nearby set',async()=>{
 const f=fixture(),scene=new THREE.Scene(),view=new WorldSceneryView(scene,{fetchImpl:f.fetchImpl,decode:f.decode});view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));assert.equal(view.error,null);assert.equal(view.chunks.length,1);assert.equal(view.chunks[0].count,2);assert.equal(view.stats.instances,2);assert.equal(view.stats.bytes,108);const bounds=view.cameraBounds(new THREE.Vector3(0,2,0));assert.ok(bounds.length);assert.equal(view.cameraBounds(new THREE.Vector3(0,2,0))[0],bounds[0],'Static camera bounds must be reused');const mesh=view.chunks[0],matrix=new THREE.Matrix4();mesh.getMatrixAt(1,matrix);assert.ok(Math.abs(matrix.elements[13]-(GROUND_HEIGHT+4*STOREY_HEIGHT+.5))<1e-5);const version=mesh.instanceMatrix.version,calls=f.calls.length;await settle(view,new THREE.Vector3(.5,2,.5));assert.equal(mesh.instanceMatrix.version,version);assert.equal(f.calls.length,calls);assert.ok(f.calls.filter(c=>c.url.includes('.bin')).every(c=>c.range));view.dispose();assert.equal(scene.children.length,0);assert.equal(view.stats.bytes,0);assert.equal(view.stats.textureBytes,0);assert.equal(f.closed(),2);
});
test('moving across the continent releases distant instances; budgets and cancelled loads stay bounded',async()=>{
 const f=fixture(),scene=new THREE.Scene(),view=new WorldSceneryView(scene,{fetchImpl:f.fetchImpl,decode:f.decode,geometryBudget:108,maxInstances:1});view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));assert.equal(view.stats.instances,1);await settle(view,new THREE.Vector3(513,2,1));assert.equal(view.stats.instances,1);assert.equal(view.stats.sectors,1);const matrix=new THREE.Matrix4();view.chunks[0].getMatrixAt(0,matrix);assert.equal(matrix.elements[12],513);assert.ok(view.stats.bytes<=108);view.dispose();
 const pending=new WorldSceneryView(scene,{fetchImpl:async()=>{await new Promise(r=>setImmediate(r));return new Response(JSON.stringify(f.index));},decode:f.decode});pending.source('/map/manifest.json',f.descriptor);const load=pending.loading;pending.dispose();await load;assert.equal(pending.index,null);assert.equal(pending.pending,0);assert.equal(scene.children.length,0);
});
test('upper-floor props wait for their structural chunk instead of floating during streaming',async()=>{
 const f=fixture(),scene=new THREE.Scene(),view=new WorldSceneryView(scene,{fetchImpl:f.fetchImpl,decode:f.decode});view.source('/map/manifest.json',f.descriptor);await view.loading;for(let i=0;i<12;i++){view.update(new THREE.Vector3(0,2,0),[]);await new Promise(r=>setImmediate(r));}assert.equal(view.stats.instances,1);assert.equal(view.stats.deferred,1);for(let i=0;i<12;i++){view.update(new THREE.Vector3(0,2,0),[{x:0,z:0}]);await new Promise(r=>setImmediate(r));}assert.equal(view.stats.instances,2);assert.equal(view.stats.deferred,0);view.dispose();
});
test('a superseded index response cannot replace a newer map source',async()=>{
 const f=fixture(),next={...f.index,revision:'d'.repeat(64),models:[{...f.index.models[0],id:9999}]};let oldReply,newReply;const oldPending=new Promise(ok=>oldReply=ok),newPending=new Promise(ok=>newReply=ok),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:url=>url.includes('v='+f.descriptor.revision)?oldPending:newPending,decode:f.decode});view.source('/map/manifest.json',f.descriptor);const first=view.loading;view.source('/map/manifest.json',{...f.descriptor,revision:next.revision});const second=view.loading;oldReply(new Response(JSON.stringify(f.index)));await first;assert.equal(view.index,null,'A stale map must not appear while its replacement loads');newReply(new Response(JSON.stringify(next)));await second;assert.equal(view.index.models[0].id,9999);view.dispose();
});


test('native anchored geometry and camera boxes retain original source placement coordinates',async()=>{
 const f=fixture(),placements=f.resources.get('scenery/placements.bin');Object.assign(f.index.models[0],{id:1526,bounds:[.75,0,0,1,1,1]});placements[14]=7;placements[15]=8;
 const index=new TextEncoder().encode(JSON.stringify(f.index));f.resources.set('scenery/index.json',index);f.descriptor.files.find(x=>x.filename==='scenery/index.json').bytes=index.length;
 const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));assert.equal(view.error,null);const matrix=new THREE.Matrix4();view.chunks[0].getMatrixAt(0,matrix);assert.equal(matrix.elements[12],1);view.chunks[0].getMatrixAt(1,matrix);assert.equal(matrix.elements[12],2);assert(Math.abs(matrix.elements[13]-GROUND_HEIGHT)<1e-6);const bounds=view.cameraBounds(new THREE.Vector3(1,2,1));assert(bounds.some(b=>b.max.x===2));assert(bounds.some(b=>b.max.x===3));}finally{view.dispose();}assert.equal(view.stats.bytes,0);
});

test('repeated props use spatial batches that share geometry instead of submitting the entire city',async()=>{
 const f=fixture(),p=new DataView(f.resources.get('scenery/placements.bin').buffer);p.setUint16(8,24,true);p.setUint8(14,7);const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));assert.equal(view.chunks.length,2);assert.equal(view.chunks[0].geometry,view.chunks[1].geometry);assert.equal(view.stats.bytes,108);assert.equal(view.stats.instances,2);assert(view.chunks.every(m=>m.count===1));}finally{view.dispose();}
});

test('3D preparation prioritizes visible neighbours while an offscreen model is still downloading',async()=>{
 const f=fixture(),bytes=new Uint8Array(216);bytes.set(f.resources.get('scenery/geometry.bin'));bytes.set(bytes.subarray(0,108),108);f.resources.set('scenery/geometry.bin',bytes);f.descriptor.files.find(f=>f.filename==='scenery/geometry.bin').bytes=216;
 f.index.models.push({...f.index.models[0],id:2768,offset:108});const p=new DataView(f.resources.get('scenery/placements.bin').buffer);p.setUint16(8,11,true);p.setUint16(12,1,true);p.setUint8(14,7);
 const index=new TextEncoder().encode(JSON.stringify(f.index));f.resources.set('scenery/index.json',index);f.descriptor.files.find(f=>f.filename==='scenery/index.json').bytes=index.length;
 let release;const held=new Promise(ok=>release=ok),fetchImpl=(url,options)=>options.headers?.Range==='bytes=108-215'?held:f.fetchImpl(url,options),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl,decode:f.decode}),camera=new THREE.PerspectiveCamera(30,1,.1,90);camera.position.set(0,2,8);camera.lookAt(1,2,1);camera.updateMatrixWorld();
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;view.loadFrustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));await settle(view,new THREE.Vector3(0,2,0));assert.equal(view.pending,1);assert(view.readyNear(new THREE.Vector3(0,2,0)));assert.equal(view.nearRequired.length,1);}finally{release(new Response(bytes.subarray(108),{status:206}));await new Promise(r=>setImmediate(r));view.dispose();}
});

test('asset size failures retain bounded diagnostics without accepting a corrupt response',async()=>{const f=fixture(),fetchImpl=async(url,options)=>{const res=await f.fetchImpl(url,options);if(url.includes('geometry.bin'))res.headers.set('Content-Length','999');return res;},view=new WorldSceneryView(new THREE.Scene(),{fetchImpl,decode:f.decode});try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));assert.match(view.error,/byte length mismatch/);assert.deepEqual(view.stats.diagnostic,{name:'scenery/geometry.bin',expected:108,declared:999});assert.equal(view.chunks.length,0);}finally{view.dispose();}});

test('entry diagnostics include unfinished cooperative batching after downloads complete',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);view.batching=true;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;view.update(eye,null,new PreparationBudget(0));assert.equal(view.stats.pending,0);assert.equal(view.stats.pendingBatches,true);await settle(view,eye);assert.equal(view.stats.pending,0);assert.equal(view.stats.pendingBatches,false);assert(view.readyNear(eye));}finally{view.dispose();}
});


test('authored mountains retain tile offsets, floor bases and model identity without scenery anchors',async()=>{
 const f=fixture([[1,-2,7,900]]);f.index.sectors[0].push(32);f.index.models[0].placementKind='tile';const bytes=new TextEncoder().encode(JSON.stringify(f.index));f.resources.set('scenery/index.json',bytes);f.descriptor.files[0].bytes=bytes.length;const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});view.selectable=true;view.placements=validatePlacements({version:1,entries:{'tile:2767':[.2,.3,.4]}});
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,new THREE.Vector3(0,2,0));const mesh=view.chunks[0],matrix=new THREE.Matrix4();assert.equal(mesh.userData.placementKind,'tile');assert.ok(mesh.geometry.getAttribute('landCarve')?.array.every(v=>v===1),'Authored terrain must share stair cuts with its collision');mesh.getMatrixAt(0,matrix);assert.ok(Math.abs(matrix.elements[12]-1.2)<1e-6);assert.ok(Math.abs(matrix.elements[13]-(GROUND_HEIGHT+.4))<1e-6);assert.ok(Math.abs(matrix.elements[14]-.7)<1e-6);}finally{view.dispose();}
});

test('new nearby floors displace farther texture pages instead of stalling readiness at the texture budget',async()=>{
 const f=fixture(),page=i=>({lit:'scenery/p'+i+'-lit.png',glow:'scenery/p'+i+'-glow.png',width:1024,height:1024});f.index.pages=Array.from({length:4},(_,i)=>page(i));f.index.models=Array.from({length:4},(_,i)=>({...f.index.models[0],id:2767+i,page:i,offset:i*108}));
 const geometry=new Uint8Array(432);for(let i=0;i<4;i++)geometry.set(f.resources.get('scenery/geometry.bin'),i*108);f.resources.set('scenery/geometry.bin',geometry);const placements=new Uint8Array(32),p=new DataView(placements.buffer);for(let i=0;i<4;i++){p.setUint16(i*8,i===0?24:i,true);p.setUint16(i*8+2,1,true);p.setUint16(i*8+4,i,true);p.setUint8(i*8+6,i===0?6:7);}f.index.sectors=[[0,0,0,32,4]];f.resources.set('scenery/placements.bin',placements);for(let i=1;i<4;i++)for(const kind of ['lit','glow'])f.resources.set('scenery/p'+i+'-'+kind+'.png',new Uint8Array([1]));f.resources.set('scenery/index.json',new TextEncoder().encode(JSON.stringify(f.index)));f.descriptor.files=[...f.resources].map(([filename,b])=>({filename,bytes:b.length}));
 const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:async()=>({width:1024,height:1024,close(){}})}),eye=new THREE.Vector3(0,2,0);view.batching=true;
 try{view.source('/map/manifest.json',f.descriptor);await view.loading;view.floorVisibility={floor:7,range:[6,6]};await settle(view,eye);assert.equal(view.error,null);assert(view.pages.has(0));view.floorVisibility={floor:7,range:[6,7]};await settle(view,eye);assert.equal(view.error,null);assert(view.readyNear(eye),'all three nearby pages must replace the far floor page');assert(view.textureBytes<=view.textureBudget);assert(!view.pages.has(0));assert(view.stats.deferred>0);}finally{view.dispose();}
});

test('settled scenery remains ready when a frame has no remaining preparation time',async()=>{const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);view.batching=true;try{view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);assert(view.readyNear(eye));view.update(eye,null,new PreparationBudget(0));assert.equal(view.work,null);assert.equal(view.stats.pendingBatches,false);assert(view.readyNear(eye));}finally{view.dispose();}});

test('camera floor cut removes upstairs ramps, landings and boundary lines in the same room',()=>{
 const scene=new LandScene(new THREE.Scene()),p={x:1,y:1,z:1.205};
 const r=(floor,height)=>[1,1,1,1,height,0,0,0,0,floor];
 const world={support:()=>({floor:7}),ceiling:()=>null,geometry:{index:{stairs:[r(6,3),r(7,1.205)],landings:[r(5,5)],boundaries:[[1,1,1.205],[1,1,3.06]]}}};
 try{
  scene.update(world,p,{first:5,last:7});assert.equal(scene.mesh.geometry.attributes.position.count,18);
  scene.update(world,p,{first:7,last:7});assert.equal(scene.mesh.geometry.attributes.position.count,6);
  assert.equal(scene.gates.geometry.attributes.position.count,20);
  scene.update(world,p,{first:5,last:7});assert.equal(scene.mesh.geometry.attributes.position.count,18);
 }finally{scene.dispose();}
});

for(const batching of [true,false])test('floor cut hides old furniture before any streaming work, batching='+batching,async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 view.batching=batching;view.floorVisibility={first:0,last:7,range:[0,7]};
 const visible=()=>view.chunks.reduce((n,m)=>n+(m.isBatchedMesh?[...m.userData.instances.values()].filter(i=>m.getVisibleAt(i)).length:m.visible?m.count:0),0);
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);assert.equal(visible(),2);
  view.floorVisibility={first:7,last:7,range:[7,7]};view.update(eye,null,new PreparationBudget(0));assert.equal(visible(),1);
  view.floorVisibility={first:0,last:7,range:[0,7]};view.update(eye,null,new PreparationBudget(0));assert.equal(visible(),2);
 }finally{view.dispose();}
});

test('model and atlas eviction preserves the most recently used idle entry',()=>{
 const v=new WorldSceneryView(new THREE.Scene(),{geometryBudget:30,textureBudget:30});
 for(const [id,used] of [[0,3],[1,1],[2,2]]){
  v.geometries.set(id,{used,bytes:10});v.pages.set(id,{used,bytes:10});}
 v.geometryBytes=v.textureBytes=30;
 v.evictGeometries(new Set([2]),10);v.evictPages(new Set([2]),10);
 assert.deepEqual([...v.geometries.keys()],[0,2]);assert.deepEqual([...v.pages.keys()],[0,2]);
 v.dispose();
});

for(const [coldEntry,packedProvider] of [[true,false],[true,true],[false,true]])test('admitted model reads continue between frames under the existing two-request limit, cold='+coldEntry+', packed='+packedProvider,async()=>{
 const f=fixture(),baseGeometry=f.resources.get('scenery/geometry.bin'),stride=packedProvider?8192:108,packed=new Uint8Array(6*stride);
 const placements=new Uint8Array(6*8),records=new DataView(placements.buffer);
 f.index.models=Array.from({length:6},(_,i)=>{
  packed.set(baseGeometry,i*stride);new DataView(packed.buffer).setFloat32(i*stride,i,true);records.setUint16(i*8,i,true);records.setUint16(i*8+4,i,true);records.setUint8(i*8+6,7);
  return {...f.index.models[0],offset:i*stride,id:3000+i};
 });
 f.index.sectors=[[0,0,0,48,6]];f.resources.set('scenery/placements.bin',placements);f.resources.set('scenery/geometry.bin',packed);
 f.resources.set('scenery/index.json',new TextEncoder().encode(JSON.stringify(f.index)));
 f.descriptor.files=[...f.resources].map(([filename,b])=>({filename,bytes:b.length}));
 let active=0,peak=0;const view=new WorldSceneryView(new THREE.Scene(),{decode:f.decode,fetchImpl:async(...args)=>{
  active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));
  try{
   const url=new URL(args[0],'http://local'),spans=url.searchParams.get('spans');
   if(spans){assert(packedProvider);const slices=spans.split(',').map(pair=>{const [first,last]=pair.split('-').map(Number);return packed.slice(first,last+1);});
    f.calls.push({url:args[0],spans});return new Response(Buffer.concat(slices));
   }
   const response=await f.fetchImpl(...args);if(packedProvider&&url.pathname.endsWith('index.json'))response.headers.set('X-Scenery-Spans','1');
   return response;
  }finally{active--;}
 }});
 try{
  view.coldEntry=coldEntry;view.source('/map/manifest.json',f.descriptor);await view.loading;
  const eye=new THREE.Vector3(0,2,0);view.update(eye);while(view.pending)await new Promise(r=>setImmediate(r));
  view.update(eye);while(view.pending)await new Promise(r=>setImmediate(r));
  assert.equal(view.geometries.size,6);assert(peak<=2);
  const reads=f.calls.filter(c=>c.url.includes('geometry.bin'));assert.equal(reads.length,1);
  if(packedProvider)assert(reads[0].spans);else assert.equal(reads[0].range,'bytes=0-647');
  for(const [i,e] of view.geometries){
   assert.equal(e.geometry.attributes.position.getX(0),i);
   assert.equal(e.geometry.attributes.position.array.buffer.byteLength,108,'each model can be evicted independently');
  }
 }finally{view.dispose();}
});

test('a verified entry remains ready during distant prefetch, and is invalidated by a nearby support change',async()=>{
 const f=fixture(),eye=new THREE.Vector3(0,2,0),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 const supports=[{x:0,z:0,floors:[3,7]}];
 view.batching=true;view.floorVisibility={range:[0,7],floor:7};
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;
  for(let i=0;i<12;i++){view.update(eye,supports);await new Promise(r=>setImmediate(r));}
  assert(view.readyNear(eye));
  view.update(eye,[...supports,{x:32,z:0,floors:[3,7]}],new PreparationBudget(0));assert(view.work);assert(view.readyNear(eye));
  view.update(eye,[{x:0,z:0,floors:[7]}],new PreparationBudget(0));assert.equal(view.readyNear(eye),false);
 }finally{view.dispose();}
});

test('cold handoff starts nearby model reads before terrain is built and only presents supported placements',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;view.floorVisibility={floor:7,range:[7,7]};view.coldEntry=true;
  for(let i=0;i<8;i++){view.update(eye,[]);await new Promise(r=>setImmediate(r));}
  assert(view.geometries.get(0)?.geometry);assert.equal(view.chunks.length,0);
  assert(!f.calls.some(c=>c.range==='bytes=16-23'),'far sectors must wait');
  const reads=f.calls.length;view.update(eye,[{x:0,z:0,floors:[7]}]);assert.equal(view.stats.instances,1);assert.equal(f.calls.length,reads);
 }finally{view.dispose();}
});

test('growing structural support during first entry keeps the same location-specific admitted read queue',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;view.coldEntry=true;
  view.update(eye,[],new PreparationBudget(0));const queued=view.modelReads={waiting:new Set([0])};
  view.update(eye,[{x:0,z:0,floors:[7]}],new PreparationBudget(0));assert.equal(view.modelReads,queued);
  view.update(new THREE.Vector3(8,2,8),[],new PreparationBudget(0));assert.equal(view.modelReads,null);
 }finally{view.dispose();}
});

test('first aligned frame prioritizes visible furniture and resumes offscreen groups afterward',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,2,0);
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;
  view.coldEntry=true;view.loadFrustum={intersectsBox:b=>b.min.x<2};await settle(view,eye);
  assert.equal(view.visibleInstances,1);assert(view.readyNear(eye));
  view.coldEntry=false;await settle(view,eye);assert.equal(view.visibleInstances,2);
 }finally{view.dispose();}
});

for(const batching of [false,true])test('approaching scenery warms before its support arrives and reuses those assets on arrival, batching='+batching,async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 view.batching=batching;view.floor=7;view.floorVisibility={floor:7,range:[7,7]};
 const eye=new THREE.Vector3(39,2,1);
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;
  for(let i=0;i<12;i++){view.update(eye,[]);await new Promise(r=>setImmediate(r));}
  assert.ok(view.geometries.get(0)?.geometry);assert.ok(view.pages.get(0)?.material);
  assert.equal(view.chunks.length,0);
  const reads=f.calls.length;
  for(let i=0;i<5;i++)view.update(new THREE.Vector3(6,2,1),[{x:0,z:0,floors:[7]}]);
  assert.equal(view.stats.instances,1);assert.equal(f.calls.length,reads);
 }finally{view.dispose();}
});

test('small repeated movements let sliced scenery batches finish while the player is moving',async()=>{
 const f=fixture(),view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode});
 view.floor=7;view.batching=true;view.floorVisibility={floor:7,range:[7,7]};
 const slice={advance:job=>job.next()};
 try{
  view.source('/map/manifest.json',f.descriptor);await view.loading;
  for(let i=0;i<120;i++){
   view.update(new THREE.Vector3(2*(i%2),2,1),null,slice);
   await new Promise(r=>setImmediate(r));
  }
  assert.ok(view.chunks.some(mesh=>mesh.userData.instances.size),'a visible instance must be submitted before movement stops');
 }finally{view.dispose();}
});

test('surface scenery streams no underground models and restores them when descending',async()=>{
 const f=fixture(),placements=f.resources.get('scenery/placements.bin');placements[6]=8;placements[14]=8;
 const view=new WorldSceneryView(new THREE.Scene(),{fetchImpl:f.fetchImpl,decode:f.decode}),eye=new THREE.Vector3(0,1,0);
 try{
  view.floor=7;view.floorVisibility={floor:7,range:[0,9]};view.source('/map/manifest.json',f.descriptor);await view.loading;await settle(view,eye);
  assert.equal(view.chunks.length,0);assert.equal(view.cameraBounds(eye).length,0);
  assert(!f.calls.some(c=>c.url.includes('geometry.bin')));
  view.floor=8;view.floorVisibility={floor:8,range:[7,9]};await settle(view,eye);
  assert(view.chunks.length>0);assert(view.cameraBounds(eye).length>0);
  view.floor=7;view.floorVisibility={floor:7,range:[0,9]};await settle(view,eye);
  assert.equal(view.chunks.length,0);assert.equal(view.cameraBounds(eye).length,0);
 }finally{view.dispose();}
});

test('authored cave terrain stays below the slab while short basin models keep their saved height',()=>{
 const view=new WorldSceneryView(new THREE.Scene()),floor=8,tile={model:0,z:floor},base=GROUND_HEIGHT-STOREY_HEIGHT;
 try{
  view.index={origin:{x:0,y:0},models:[{id:919,placementKind:'tile',bounds:[0,1.755,0,1,1.923,1]}]};
  view.placements=validatePlacements({version:1,entries:{'tile:919':[.2,0,-.1]}});
  assert(Math.abs(view.placementHeight(tile)+1.923-(GROUND_HEIGHT-.035-.01))<1e-8);
  view.index.models[0].bounds[4]=.55;assert.equal(view.placementHeight(tile),base-.1);
 }finally{view.dispose();}
});
