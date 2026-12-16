import {LandScene} from '../../naval/src/land-scene.mjs';
import {CAVE_EARTH_HEIGHT,LAND_SLAB_THICKNESS} from '../../naval/src/land-surfaces.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {CoastWorldView,coastWorldGeometry,coastChunkBytes} from '../src/coast-world-view.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {STOREY_HEIGHT,GROUND_HEIGHT} from '../src/coast-world.mjs';
import {LAND_WALL_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {validatePlacements} from '../src/world-placements.mjs';
import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
const fixture=()=>({version:1,storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,origin:{x:384,y:340},revision:'b'.repeat(64),atlas:{filename:'world-atlas.png',width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records:[[0,0,7,22,0,1,0,0,0,0],[0,0,6,10,0,2,0,0,0,0]]}]});
const descriptor={world:{filename:'world.json',atlas:'world-atlas.png',revision:'b'.repeat(64)}};

test('structural geometry resumes under a deadline and cancels a superseded floor build',async()=>{
 const world=fixture();world.chunks[0].records=Array.from({length:32},(_,i)=>[i%16,Math.floor(i/16),7,22,0,1,0,0,0,0]);
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{
  view.source('/map/manifest.json');await view.loading;const eye=new THREE.Vector3(384,2,-340);let clock=0;
  view.floorVisibility={range:[7,7]};for(let i=0;i<40&&!view.geometryJob;i++)view.update(eye,new PreparationBudget(3,()=>clock++));assert(view.geometryJob);assert.equal(view.meshes.size,0);assert.equal(view.readyNear(eye),false);const superseded=view.geometryJob.job;
  view.floorVisibility={range:[6,7]};for(let i=0;i<100&&!view.readyNear(eye);i++)view.update(eye,new PreparationBudget(4,()=>clock++));assert.equal(superseded.next().done,true,'the superseded geometry job was cancelled');
  assert(view.readyNear(eye));assert.equal(view.geometryJob,null);assert.equal(view.meshes.get(0).userData.floorKey,'6:7:true');const mesh=view.meshes.get(0);view.update(eye,new PreparationBudget(4));assert.equal(view.meshes.get(0),mesh);
 }finally{view.dispose();assert.equal(view.geometryJob,null);}
});
test('changing a roof cut retains common walls while replacement chunks are queued',async()=>{
 const world=fixture();world.chunks.push({x:16,y:0,records:[[16,0,7,10,0,2,0,0,0,0]]});world.chunks[0].records.push([1,0,7,10,0,2,0,0,0,0]);
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{view.source('/map/manifest.json');await view.loading;const eye=new THREE.Vector3(384,2,-340);view.floorVisibility={range:[0,7]};view.update(eye);view.update(eye);const common=view.meshes.get(1);assert(common);common.visible=false;assert(view.supportChunks.includes(common),'camera culling must not withdraw prepared support');view.floorVisibility={range:[7,7]};view.update(eye);assert.equal(view.meshes.get(1),common,'a queued chunk retains its current-floor walls');assert.deepEqual(view.floorUniform.value.toArray(),[7,7]);assert(common.geometry.getAttribute('sourceFloor'));}finally{view.dispose();}
});
test('native cut floors omit the covered storey from 3D buffers and retain current-floor walls',async()=>{
 const world=fixture();world.chunks[0].records.push([1,0,7,10,0,2,0,0,0,0]);
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{view.source('/map/manifest.json');await view.loading;view.floorVisibility={first:7,last:7,range:[7,7]};view.update(new THREE.Vector3(384,2,-340));assert.deepEqual(view.floorRange,[7,7]);assert(view.chunks[0].geometry.boundingBox.max.y<GROUND_HEIGHT+LAND_WALL_HEIGHT+.001);assert(view.chunks[0].geometry.boundingBox.max.y>GROUND_HEIGHT+1,'current-storey walls remain');}finally{view.dispose();}
});
test('live edits retain unrelated terrain and replace only matching wall chunks',async()=>{
 const world=fixture();world.chunks.push({x:16,y:0,records:[[16,0,6,10,0,3,0,0,0,0]]});
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{view.source('/coastal-native/test/manifest.json');await view.loading;const eye=new THREE.Vector3(384,2,-340);view.update(eye);view.update(eye);const first=view.meshes.get(0),other=view.meshes.get(1);assert(first&&other);view.placements=validatePlacements({version:1,entries:{'scenery:1526':[0,0,.1]}});view.update(eye);assert.equal(view.meshes.get(0),first);assert.equal(view.meshes.get(1),other);view.placements=validatePlacements({version:1,entries:{'scenery:1526':[0,0,.1],'wall:2':[.1,0,0]}});view.update(eye);assert.notEqual(view.meshes.get(0),first);assert.equal(view.meshes.get(1),other);}finally{view.dispose();}
});
test('world mesh uses source coordinates, full storeys, upward floors, atlas UVs and finite bounds',()=>{
 const w=fixture(),g=coastWorldGeometry(w.chunks[0],w);assert.equal(g.attributes.position.count,42);
 assert.equal(g.boundingBox.min.x,384);assert.equal(g.boundingBox.min.z,-340);assert.ok(Math.abs(g.boundingBox.max.y-(GROUND_HEIGHT+STOREY_HEIGHT+LAND_WALL_HEIGHT))<1e-6);
 for(let i=0;i<6;i++)assert.equal(g.attributes.normal.getY(i),1);
 assert.ok([...g.attributes.uv.array].every(n=>n>=0&&n<=1));assert.equal(Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,0),coastChunkBytes(w.chunks[0]));g.dispose();
});
test('non-planar hip corners light each roof triangle with its own geometric normal',()=>{
 const world=fixture(),chunk={records:[[0,0,6,23,0,1,0,0,.35,0]]},g=coastWorldGeometry(chunk,world),normal=g.attributes.normal;
 assert.ok(normal.getY(0)>0&&normal.getY(3)>0);assert.notDeepEqual([normal.getX(0),normal.getY(0),normal.getZ(0)],[normal.getX(3),normal.getY(3),normal.getZ(3)]);g.dispose();
});

test('surface ground has a solid underside when seen as an underground ceiling and its buffers stay accounted',()=>{
 const world=fixture(),chunk={records:[[0,0,7,22,0,1,0,0,0,0]]},outdoor=coastWorldGeometry(chunk,world,[0,7]),cave=coastWorldGeometry(chunk,world,[7,9]);assert.equal(outdoor.attributes.position.count,6);assert.equal(cave.attributes.position.count,36);assert.ok([...cave.attributes.normal.array].some((v,i)=>i%3===1&&v===-1));assert.equal(Object.values(cave.attributes).reduce((n,a)=>n+a.array.byteLength,0),coastChunkBytes(chunk,[7,9]));outdoor.dispose();cave.dispose();
});
test('static world downloads once, retains geometry within budget and disposes bitmap/GPU resources',async()=>{
 const scene=new THREE.Scene(),calls=[];let closes=0;
 const view=new CoastWorldView(scene,{fetchImpl:async url=>{calls.push(url);return {ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:fixture())])};},decode:async()=>({width:1020,height:34,close(){closes++;}}),byteBudget:coastChunkBytes(fixture().chunks[0])});
 view.source('/coastal-native/test/manifest.json');await view.loading;assert.equal(view.stats.error,null);assert.equal(calls.length,3);assert.ok(calls.slice(1).every(u=>u.endsWith('?v='+descriptor.world.revision)));
 const eye=new THREE.Vector3(384,2,-340);view.update(eye);const mesh=view.chunks[0];assert.ok(mesh);view.source('/coastal-native/test/manifest.json');view.update(eye);assert.equal(view.chunks[0],mesh);assert.equal(calls.length,3);assert.ok(view.stats.bytes<=coastChunkBytes(fixture().chunks[0]));assert.ok(view.cameraBounds(eye).length>0);
 let disposed=false;mesh.geometry.addEventListener('dispose',()=>disposed=true);view.dispose();assert.equal(scene.children.length,0);assert.ok(disposed);assert.equal(closes,1);assert.equal(view.bytes,0);
});
test('late async map responses cannot repopulate a disposed world',async()=>{
 let release;const gate=new Promise(r=>release=r),view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async()=>{await gate;return {ok:true,blob:async()=>new Blob([JSON.stringify(descriptor)])};}});
 view.source('/coastal-native/test/manifest.json');const pending=view.loading;view.dispose();release();await pending;assert.equal(view.ready,false);assert.equal(view.stats.error,null);
});
test('over-budget view keeps the nearest working set without rebuilding wanted chunks every frame',async()=>{
 const world=fixture();world.chunks.push({x:16,y:0,records:world.chunks[0].records.map(r=>[r[0]+16,...r.slice(1)])});
 const scene=new THREE.Scene(),view=new CoastWorldView(scene,{byteBudget:coastChunkBytes(fixture().chunks[0]),fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 view.source('/coastal-native/test/manifest.json');await view.loading;
 const eye=new THREE.Vector3(384,2,-340);view.update(eye);const first=view.chunks[0];for(let i=0;i<20;i++)view.update(eye);assert.equal(view.chunks[0],first);assert.equal(view.meshes.size,1);
 view.update(new THREE.Vector3(410,2,-340));assert.equal(view.meshes.size,1);assert.notEqual(view.chunks[0],first);assert.ok(view.bytes<=coastChunkBytes(fixture().chunks[0]));view.dispose();
});

test('land stair cuts are lazy, shared by structural mesh builds and releasable with optional graphics',()=>{
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:512,height:512,size:32,chunks:[[12,10,0,1]],stairs:[[384,339,1.75,1,1.205,0,1.75,1.75,0,7]]});geometry.install('12:10',{surfaces:[],solids:[],doors:[]});assert.equal(geometry._stairCuts,undefined);
 const world=fixture();world.land=new LandWorld(geometry);const g=coastWorldGeometry(world.chunks[0],world);assert.ok(g.attributes.position.count);const cuts=geometry.stairCuts;assert.equal(geometry.stairCuts,cuts);geometry.releaseVisuals();assert.equal(geometry._stairCuts,null);assert.notEqual(geometry.stairCuts,cuts);g.dispose();
});

test('roof mesh has genuine wall-cap clearance and a constant-thickness pitched underside',()=>{
 const world=fixture(),wall=coastWorldGeometry({records:[[0,0,7,10,0,1,LAND_WALL_HEIGHT,2,0,0]]},world),roof=coastWorldGeometry({records:[[0,0,6,23,0,2,0,.35,.35,0]]},world);assert.ok(Math.abs(roof.boundingBox.min.y-wall.boundingBox.max.y)<1e-5,'roof meets the wall infill');assert.equal(Array.from(wall.attributes.normal.array).filter((n,i)=>i%3===1&&n>.9).length,0,'the shared wall cap is omitted');
 const p=roof.attributes.position;for(let i=6;i<12;i++){const x=p.getX(i),z=p.getZ(i),top=Array.from({length:6},(_,j)=>j).find(j=>p.getX(j)===x&&p.getZ(j)===z);assert.ok(Math.abs(p.getY(top)-p.getY(i)-LAND_SLAB_THICKNESS)<1e-5,'roof underside follows the roof pitch');}wall.dispose();roof.dispose();
});

test('both wall orientations use the complete front texture on every vertical face',()=>{
 const world=fixture();world.materials=[[0,1,2]];
 for(const model of [5,10,16,17,18,19,20,21]){
  const g=coastWorldGeometry({records:[[0,0,6,model,0,1,LAND_WALL_HEIGHT,3,0,0]]},world),n=g.attributes.normal,uv=g.attributes.uv;
  const signs=new Set();for(let i=0;i<n.count;i++)if(n.getY(i)===0){signs.add([n.getX(i),n.getZ(i)].join(':'));assert.equal(Math.floor(uv.getX(i)*1020/34),1,`model ${model} vertical face must use the full front tile`);}
  assert.equal(signs.size,4);g.dispose();
 }
 // Earth volumes retain their separate side material.
 const ground=coastWorldGeometry({records:[[0,0,6,24,0,1,1,0,0,0]]},world);assert([...ground.attributes.uv.array].some((u,i)=>i%2===0&&Math.floor(u*1020/34)===2));ground.dispose();
});


test('saved structural models replace generated geometry, cost and camera bounds while retaining native records',async()=>{
 const {validateCoastWorld}=await import('../src/coast-world.mjs');const world=fixture();world.authoredModels=[918];world.chunks[0].records=[[0,0,7,24,0,918,1.855,0,0,0]];validateCoastWorld(world);const c=world.chunks[0];assert.equal(coastChunkBytes(c),0);const g=coastWorldGeometry(c,world);assert.equal(g.attributes.position.count,0);assert.equal(c.records.length,1);g.dispose();const view=new CoastWorldView(new THREE.Scene());view.world=world;assert.deepEqual(view.cameraBounds(new THREE.Vector3(384,2,-340)),[]);view.dispose();
});


test('an authored-only chunk supplies source-floor support without allocating generated geometry',async()=>{
 const world=fixture();world.authoredModels=[918];world.chunks[0].records=[[0,0,6,24,0,918,1.855,0,0,0]];const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{view.source('/map/manifest.json');await view.loading;view.floorVisibility={range:[6,7]};view.update(new THREE.Vector3(384,3.06,-340));view.update(new THREE.Vector3(384,3.06,-340));assert.equal(view.chunks.length,0);assert.equal(view.bytes,0);assert.deepEqual(view.supportBounds,[{x:384,z:-340,floors:[6]}]);}finally{view.dispose();}
});

test('cold entry leaves prefetch work available for after nearby terrain and furniture are ready',async()=>{
 const world=fixture();world.chunks.push({x:32,y:0,records:[[32,0,7,22,0,1,0,0,0,0]]});
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{
  view.source('/map/manifest.json');await view.loading;const eye=new THREE.Vector3(384,2,-340);
  view.prioritizeEntry=true;for(let i=0;i<4;i++)view.update(eye);
  assert(view.readyNear(eye));assert.equal(view.meshes.size,1);assert(view.pendingChunks>0);
  view.prioritizeEntry=false;view.update(eye);assert.equal(view.meshes.size,2);
 }finally{view.dispose();}
});

test('generated cave wall variants use a shared storey at their source floor and keep the upper basin',()=>{
 const w=fixture(),chunk={x:0,y:0,records:[[0,0,8,24,0,376,.15,0,0,0]]},base=GROUND_HEIGHT-STOREY_HEIGHT;
 w.placements=validatePlacements({version:1,entries:{'tile:376':[0,0,.45]}});
 for(const [floor,lo,hi]of [[8,base,base+CAVE_EARTH_HEIGHT],[9,base+.45,base+.60],[7,null,null]]){
  w.viewFloor=floor;const mesh=coastWorldGeometry(chunk,w,[8,8]),box=mesh.boundingBox;
  if(floor===7)assert.equal(mesh.attributes.position.count,0,'a surface viewer loads no underground earth wall');
  else assert.ok(Math.abs(box.min.y-lo)<1e-5&&Math.abs(box.max.y-hi)<1e-5,'wall bounds for viewer on floor '+floor);
  const bytes=Object.values(mesh.attributes).reduce((sum,a)=>sum+a.array.byteLength,0);
  assert.equal(coastChunkBytes(chunk,[8,8],w.placements,false,false,floor),bytes);mesh.dispose();
 }
});

test('a lowered tile 101 retains its cave silhouette while its upper basin follows the saved offset',()=>{
 const w=fixture(),chunk={x:0,y:0,records:[[0,0,9,24,0,101,.55,0,0,0]]},base=GROUND_HEIGHT-2*STOREY_HEIGHT;
 w.placements=validatePlacements({version:1,entries:{'tile:101':[0,0,-.1]}});
 for(const [viewFloor,top] of [[9,base+CAVE_EARTH_HEIGHT],[8,base+.45]]){
  w.viewFloor=viewFloor;
  const mesh=coastWorldGeometry(chunk,w,[9,9]);
  assert.ok(Math.abs(mesh.boundingBox.min.y-(base-.1))<1e-5);
  assert.ok(Math.abs(mesh.boundingBox.max.y-top)<1e-5);
  mesh.dispose();
 }
});

test('travelling terrain builds the floor ahead before a closer chunk behind the player',async()=>{
 const world=fixture();world.chunks=[0,32].map(x=>({x,y:0,records:[[x,0,7,22,0,1,0,0,0,0]]}));
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:world)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{
  view.source('/map/manifest.json');await view.loading;
  const eye=new THREE.Vector3(405,2,-338);view.travelFocus={x:421,z:-338};view.update(eye);
  assert.deepEqual([...view.meshes.keys()],[1]);
 }finally{view.dispose();}
});

test('lower cave walls leave air beneath the slab above the floor-8 room',()=>{
 const w=fixture(),floor=8,wall=9;
 const above={x:0,y:0,records:[[0,0,floor,22,0,431,0,0,0,0]]};
 const ground=coastWorldGeometry(above,w,[8,9]),underside=ground.boundingBox.min.y;
 try{
  for(const viewer of [8,9])for(const shift of [0,.2,-.1])for(const model of [24,5]){
   w.viewFloor=viewer;w.placements=validatePlacements({version:1,entries:{[(model===24?'tile:':'wall:')+'373']:[0,0,shift]}});
   const chunk={x:0,y:0,records:[[0,0,wall,model,0,373,STOREY_HEIGHT,3,0,0]]},mesh=coastWorldGeometry(chunk,w,[8,9]);
   try{
    assert(underside-mesh.boundingBox.max.y>=.00999,'floor 9 geometry must end below the floor 8 slab');
    assert.equal(coastChunkBytes(chunk,[8,9],w.placements,false,false,viewer),mesh.attributes.position.count*32);
   }finally{mesh.dispose();}
  }
 }finally{ground.dispose();}
});

test('connected play retains the same terrain mesh and its cave walls through a return trip',async()=>{
 const map=fixture();map.chunks[0].records.push([1,1,8,10,0,2,0,0,0,0]);
 const view=new CoastWorldView(new THREE.Scene(),{fetchImpl:async url=>({ok:true,blob:async()=>new Blob([JSON.stringify(url.includes('manifest')?descriptor:map)])}),decode:async()=>({width:1020,height:34,close(){}})});
 try{
  view.source('/map/manifest.json');await view.loading;
  let original;
  for(const floor of [7,8,9,8,7]){
   view.floor=floor;view.floorVisibility={floor,range:[0,floor+2],localCutaway:true};
   view.update(new THREE.Vector3(384,2,-340));
   const mesh=view.chunks[0];original??=mesh;
   assert.strictEqual(mesh,original);
   assert(mesh.geometry.attributes.sourceFloor.array.includes(8),'nearby cave geometry is ready before descent');
  }
 }finally{view.dispose();}
});

test('connected earth walls use half-height inland and the submerged basin cap at sea',()=>{
 const world=fixture(),base=GROUND_HEIGHT-STOREY_HEIGHT;
 world.viewFloor=null;world.shoreline={profile:{seaLevel:.625}};
 for(const [cap,expected] of [[STOREY_HEIGHT,.875],[.55,.55]]){
  const chunk={x:0,y:0,records:[[0,0,8,24,0,101,cap,0,0,0]]};
  const mesh=coastWorldGeometry(chunk,world,[0,15]);
  try{assert(Math.abs(mesh.boundingBox.max.y-base-expected)<1e-5);}finally{mesh.dispose();}
 }
});

test('seabed covers mapped ocean over every lower floor and stops at the dry bank',async()=>{
 const {caveSeabedGeometry}=await import('../src/cave-seabed.mjs');
 const sector={waters:[[300,353,4,1,.625,7],[300,354,4,1,-.75,8]],
  solids:[300,353,1,1,-.65,-.1,0],refs:['terrain:8:101'],
  surfaces:[301,353,2,1,-.65,0,0,0,0,8,303,353,1,1,-2.505,0,0,0,0,9]};
 const mesh=caveSeabedGeometry(sector,288,352,.625);
 try{
  assert.equal(mesh.attributes.position.count,6);
  assert.equal(mesh.boundingBox.min.x,300);assert.equal(mesh.boundingBox.max.x,304);
  assert.equal(mesh.boundingBox.max.z,-353);assert.equal(mesh.boundingBox.min.z,-354);
  assert(mesh.boundingBox.max.y<.625-.1);
  assert.deepEqual([...new Set(mesh.attributes.sourceFloor.array)],[7]);
 }finally{mesh.dispose();}
 const opening=caveSeabedGeometry(sector,288,352,.625,[[301,353,1,1]]);
 try{
  assert.equal(opening.attributes.position.count,12,'a mapped entrance splits the seabed strip');
  assert.deepEqual([opening.attributes.position.getX(1),opening.attributes.position.getX(6)],[301,302]);
 }finally{opening.dispose();}

});

test('mapped seafloor continues across sector boundaries and releases evicted cells',async()=>{
 const {CaveSeabed}=await import('../src/cave-seabed.mjs');
 const sector=(x,earth)=>({waters:[[x,3,32,1,.625,7]],surfaces:[],
  solids:earth?[31,3,1,1,-.65,-.1,0]:[],refs:earth?['terrain:8:101']:[]});
 const geometry={cache:new Map([['0:0',sector(0,true)],['1:0',sector(32,false)]]),
  collisionRevision:1,index:{shoreline:{profile:{seaLevel:.625}}}};
 const bed=new CaveSeabed(new THREE.Scene()),world={geometry},mask=new Uint8Array(64*64);
 try{
  const surfaceMask=new Uint8Array(mask.length*2);
  bed.update(world);bed.paintMask(mask,0,0,64,surfaceMask);
  const at=x=>mask[3*64+x];
  for(const x of [31,32,35,39])assert.equal(at(x),255);
  assert.equal(mask[4*64+31],0,'dry land remains dry');
  assert.equal(surfaceMask[2*(3*64+39)],64,'open water continues to hide underground structures beyond the sand');
  assert.equal(surfaceMask[2*(4*64+31)],0);
  assert(bed.covers({x:31.5,y:3.5,z:-.65}));assert(!bed.covers({x:31.5,y:3.5,z:.7}));
  geometry.cache.delete('0:0');geometry.collisionRevision++;bed.update(world);
  mask.fill(0);bed.paintMask(mask,0,0,64);assert.equal(at(31),0);assert.equal(at(32),255);
 }finally{bed.dispose();}
});

test('cold seabed streaming prioritizes the arrival sector and drops superseded work',async()=>{
 const {CaveSeabed}=await import('../src/cave-seabed.mjs');
 const cache=new Map([0,1,2,8].map(x=>[x+':0',{surfaces:[],solids:[],waters:[],refs:[]}]));
 const geometry={cache,index:{vertical:true,shoreline:{profile:{seaLevel:.625}},width:288,height:32},
  descriptors:new Map(cache),collisionRevision:1};
 const bed=new CaveSeabed(new THREE.Scene()),world={geometry},expired={available:false};
 try{
  bed.update(world,{x:45,y:16},expired);
  assert.deepEqual([...bed.sectors.keys()],['1:0'],'the nearest sector must be ready within the first frame');
  bed.update(world,{x:45,y:16},expired);
  assert.equal(bed.sectors.size,2,'continue preparing after the collision revision has settled');
  bed.update(world,{x:261,y:16},expired);
  assert.deepEqual([...bed.sectors.keys()],['8:0'],'release the old city before building anything else');
  bed.update(world,{x:45,y:16});
  assert.deepEqual([...bed.sectors.keys()].sort(),['0:0','1:0','2:0','3:0']);
 }finally{bed.dispose();}
});

test('ocean occlusion also covers the closed bank beside water where camera cutaway can reveal cave wall ends',async()=>{
 const {CaveSeabed}=await import('../src/cave-seabed.mjs');
 const bed=new CaveSeabed(new THREE.Scene()),size=32,mask=new Uint8Array(size*size*2);
 // Native surface water at x=11, with a closed strip of surface ground immediately west.
 const sector={waters:[[11,10,2,2,.625,7]],surfaces:[9,10,2,2,1.205,0,0,0,0,7],refs:[],solids:[]};
 try{
  bed.update({geometry:{cache:new Map([['0:0',sector]]),collisionRevision:1,index:{shoreline:{profile:{seaLevel:.625}}}}});
  bed.paintMask(new Uint8Array(size*size),0,0,size,mask);
  const at=(x,y)=>mask[2*(y*size+x)];
  assert.equal(at(10,11),64);assert.equal(at(11,11),64);
  assert.equal(at(9,11),0);assert.equal(at(11,12),0,'an uncovered opening stays visible');
  bed.update({geometry:{cache:new Map([['0:0',sector]]),collisionRevision:2,index:{shoreline:{profile:{seaLevel:.625}},holes:[[10,11,7]]}}});
  mask.fill(0);bed.paintMask(new Uint8Array(size*size),0,0,size,mask);
  assert.equal(at(10,11),0,'an open shaft in a packed bank cannot hide the cave');assert.equal(at(10,10),64);
 }finally{bed.dispose();}
});
test('each point of a shore top samples its original position on the 32 pixel map tile',()=>{
 const world=fixture();world.origin={x:0,y:0};
 world.chunks[0].records=[[0,0,7,22,0,1,0,0,0,0,8]];
 const g=coastWorldGeometry(world.chunks[0],world),p=g.attributes.position,uv=g.attributes.uv;
 try{for(let i=0;i<p.count;i++){
  assert(Math.abs(uv.getX(i)*1020-1.5-31*p.getX(i))<.0001);
  assert(Math.abs((1-uv.getY(i))*34-1.5-31*p.getZ(i))<.0001,'tile v follows the mapped horizontal position');
 }}finally{g.dispose();}
});
test('a submerged shore toe reaches the same deep floor as the open water mesh',async()=>{
 const {PackedBanks}=await import('../../naval/src/packed-banks.mjs');
 const {oceanFloorHeight}=await import('../../naval/src/land-surfaces.mjs');
 const {oceanFloorRuns}=await import('../../naval/src/ocean-floor.mjs');
 const {caveSeabedGeometry}=await import('../src/cave-seabed.mjs');
 const bottom=oceanFloorHeight(.625);
 const bank={waters:[[31,0,1,1,.625,7]],banks:new PackedBanks([[31,0,7,4644,256|8]],'0:0',0)};
 const wet={waters:[[32,0,5,1,.625,7]]},rows=oceanFloorRuns(wet,32,0,.625,[],[bank,wet]).rows;
 const shoreZ=Math.min(...Array.from({length:bank.banks.length},(_,i)=>bank.banks.get(i).r.triangle).flat().filter(p=>p[0]===32).map(p=>p[2]));
 const seam=rows.flatMap(r=>r.triangle??[]).filter(p=>p[0]===32);
 assert(seam.length&&seam.every(p=>Math.abs(p[2]-shoreZ)<1e-7),'bank and sand meet across the sector boundary');
 assert(rows.some(r=>r.triangle?.some(p=>p[2]>bottom&&p[2]<shoreZ))&&rows.some(r=>r[4]===bottom));
 const g=caveSeabedGeometry({waters:[[0,0,3,1,.625,7]],refs:[],solids:[],surfaces:[]},0,0,.625,[[1,0,1,1]]);
 try{assert.equal(g.attributes.position.count,12);assert.equal(g.boundingBox.min.y,bottom);assert(.775-bottom>2);}finally{g?.dispose();}
});
test('mapped cave water draws in the transparent water pass; a neighbouring lava tile keeps its own atlas material',()=>{
 const world=fixture();world.origin={x:0,y:0};world.waterItems=[4608];
 world.poolMaterial={};world.chunks[0].records=[[0,0,8,25,0,4608,0,0,0,0],[1,0,8,25,0,598,0,0,0,0]];
 const g=coastWorldGeometry(world.chunks[0],world,[7,8]);
 try{assert.equal(g.attributes.position.count,6);assert.equal(g.userData.water.attributes.position.count,6);
  assert([...g.userData.water.attributes.sourceFloor.array].every(f=>f===8));
  assert.deepEqual([...g.userData.water.attributes.orbitGround.array],[1,1,1,1,1,1]);
  assert.equal(g.boundingBox.min.x,0);assert.equal(g.boundingBox.max.x,2);
 }finally{g.dispose();}
});
test('mapped ocean banks use all 32 texels per metre at the physical seabed seam',()=>{
 const world=fixture();world.bankTexture=3;world.origin={x:0,y:0};world.chunks[0].records=[[0,0,7,22,0,1,0,0,0,0,8]];
 const g=coastWorldGeometry(world.chunks[0],world),p=g.attributes.position,uv=g.attributes.uv;
 try{for(let i=0;i<p.count;i++){
  assert(Math.abs(uv.getX(i)*1020-1-32*p.getX(i))<.0001);
  assert(Math.abs((1-uv.getY(i))*34-1-32*p.getZ(i))<.0001);
 }}finally{g.dispose();}
});
test('mapped water uses only wet triangles and carries bottom height across the bank seam',async()=>{
 const {mappedWaterGeometry}=await import('../src/cave-seabed.mjs');
 const {PackedBanks}=await import('../../naval/src/packed-banks.mjs');
 const {oceanFloorRuns}=await import('../../naval/src/ocean-floor.mjs');
 const sector={waters:[[0,0,4,1,.625,7]],banks:new PackedBanks([[0,0,7,4644,8]],'0:0',0)};
 const {rows,coverage}=oceanFloorRuns(sector,0,0,.625,[[2,0,1,1]]);
 const g=mappedWaterGeometry(sector,0,0,rows,coverage);
 const p=g.attributes.position,tiles=new Set(),bed=new Set();
 for(let i=0;i<g.index.count;i+=3){
  const [a,b,c]=g.index.array.subarray(i,i+3);
  tiles.add(Math.floor((p.getX(a)+p.getX(b)+p.getX(c))/3));bed.add(p.getY(a));
 }
 assert.deepEqual([...tiles].sort(),[0,1,3]);assert(bed.size>2);g.dispose();
});
test('the cutaway identifies structural floors separately from walls in a mixed chunk',()=>{
 const world=fixture();world.floorVisibility=true;
 const g=coastWorldGeometry(world.chunks[0],world),flags=g.attributes.orbitGround;
 assert.ok(flags);assert(flags.array.includes(0));assert(flags.array.includes(1));g.dispose();
});
test('a full sector of animated open sea shares vertices along tile edges',async()=>{
 const {mappedWaterGeometry}=await import('../src/cave-seabed.mjs');
 const rows=Array.from({length:32},(_,y)=>[0,y,32,1,-3]);
 const g=mappedWaterGeometry({},0,0,rows,new Uint8Array(1024).fill(1));
 try{assert.equal(g.index.count,32*32*6);assert.equal(g.attributes.position.count,33*33);}finally{g.dispose();}
});

for(const [kind,model,id] of [['bridge floor',22,434],['roof',23,941]])test(kind+' side faces sample only the matching sprite edge',()=>{
 const w=fixture(),chunk={x:0,y:0,records:[[0,0,6,model,0,id,0,0,0,0]]};
 const g=coastWorldGeometry(chunk,w),uv=g.getAttribute('uv');
 for(let face=12;face<36;face+=6){
  const us=new Set(),vs=new Set();
  for(let i=face;i<face+6;i++){us.add(uv.getX(i));vs.add(uv.getY(i));}
  assert(us.size===1||vs.size===1);
 }
 g.dispose();
});

test('stair mesh leaves the mapped bridge landing visible and keeps an unmapped landing solid',()=>{
 const upper=[5,6,1,1,3.06,0,0,0,0,6],other=[8,6,...upper.slice(2)];
 const geometry=new LandGeometry({version:1,revision:'d'.repeat(64),width:32,height:32,size:32,chunks:[],mappedLandings:[[5,6,6]],landings:[upper,other]});
 const view=new LandScene(new THREE.Scene());
 try{
  view.update(new LandWorld(geometry),{x:5.5,y:6.5,z:3.06},{floor:6,first:6,last:6,localCutaway:true});
  const p=view.mesh.geometry.getAttribute('position');
  assert.equal(p.count,6);
  for(let i=0;i<p.count;i++)assert(p.getX(i)>=8);
 }finally{view.dispose();}
});
