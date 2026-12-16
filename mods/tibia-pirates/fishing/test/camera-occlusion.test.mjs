import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {CameraOcclusion,bindCameraOcclusion} from '../src/camera-occlusion.mjs';
import {PixelOutline} from '../src/pixel-outline.mjs';
import {PerspectiveRenderer} from '../src/perspective-renderer.mjs';

test('picking skips clipped foreground walls while retaining actors and surfaces behind the target',()=>{
 const cut=new CameraOcclusion();cut.update(new T.Vector3(),new T.Vector3(0,0,4));assert(cut.contains(new T.Vector3(0,0,2)));assert(!cut.contains(new T.Vector3(2,0,2)));assert(!cut.contains(new T.Vector3(0,0,-1)));
 const wall={userData:{owner:{type:'terrain',islandId:'wall'}}},ground={userData:{owner:{type:'terrain',islandId:'ground'}}},hits=[{object:wall,point:new T.Vector3(0,0,2)},{object:ground,point:new T.Vector3(0,0,-1)}],view=Object.create(PerspectiveRenderer.prototype);Object.assign(view,{occlusion:cut,camera:{position:new T.Vector3(0,0,4)},batches:new Map(),ray:()=>({intersectObjects:()=>hits})});assert.equal(view.pick(0,0).islandId,'ground');wall.userData.owner={type:'creature',id:'monster'};assert.equal(view.pick(0,0).id,'monster');cut.update(new T.Vector3(),new T.Vector3(0,0,4),false);wall.userData.owner={type:'terrain',islandId:'wall'};assert.equal(view.pick(0,0).islandId,'wall');
});

test('camera cutaway shares live coordinates across materials and retains existing shader policy',()=>{
 const cut=new CameraOcclusion(),material=new T.MeshBasicMaterial();let calls=0;material.onBeforeCompile=()=>calls++;material.customProgramCacheKey=()=> 'native-paint';bindCameraOcclusion(material,cut.uniforms);const version=material.version;bindCameraOcclusion(material,cut.uniforms);assert.equal(material.version,version);
 const shader={uniforms:{},vertexShader:T.ShaderLib.basic.vertexShader,fragmentShader:T.ShaderLib.basic.fragmentShader};material.onBeforeCompile(shader);assert.equal(calls,1);assert.equal(shader.uniforms.cameraCutTarget,cut.uniforms.cameraCutTarget);assert.match(material.customProgramCacheKey(),/native-paint.*free-orbit/);assert.match(shader.vertexShader,/batchingMatrix\*orbitPoint/);assert(shader.vertexShader.indexOf('vCameraCutPoint=(modelMatrix')>shader.vertexShader.indexOf('#include <project_vertex>'));assert.match(shader.fragmentShader,/if\(cameraObstructed\(\)\)discard/);
 cut.update(new T.Vector3(1,2,3),new T.Vector3(4,5,6));assert.deepEqual(shader.uniforms.cameraCutTarget.value.toArray(),[1,2,3,1]);cut.update(new T.Vector3(),new T.Vector3(),false);assert.equal(shader.uniforms.cameraCutTarget.value.w,0);material.dispose();
});

test('the outline shader uses the same clip after batch transforms without duplicate flag declarations',()=>{
 const cut=new CameraOcclusion(),outline=new PixelOutline({}, {},cut.uniforms);try{const shader={uniforms:{},vertexShader:outline.maskMaterial.vertexShader,fragmentShader:outline.maskMaterial.fragmentShader};outline.maskMaterial.onBeforeCompile(shader);assert.equal((shader.vertexShader.match(/attribute float outlineFlag/g)??[]).length,1);assert(shader.vertexShader.indexOf('vec4 orbitPoint')>shader.vertexShader.indexOf('#include <batching_vertex>'));assert.equal(shader.uniforms.cameraCutTarget,cut.uniforms.cameraCutTarget);assert.match(shader.fragmentShader,/cameraObstructed/);}finally{outline.dispose();}
});

test('instance eligibility is uploaded before the colour pass so newly streamed blockers clip immediately',()=>{
 let target=null;const draws=[],renderer={getDrawingBufferSize:v=>v.set(4,4),getRenderTarget:()=>null,setRenderTarget:v=>target=v,getClearColor:c=>c.set(0),getClearAlpha:()=>1,setClearColor(){},clear(){},render(scene){if(scene===world)draws.push({target,flag:geometry.getAttribute('outlineFlag')?.getX(0)});}},outline=new PixelOutline(renderer,{}),world=new T.Scene(),geometry=new T.BoxGeometry(),mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial(),1);world.add(mesh);mesh.count=1;
 try{outline.render(world,new T.Camera(),new Map([['blockers',{mesh,capacity:1,owners:[{type:'terrain'}]}]]));assert.equal(draws[0].target,outline.mask);assert.equal(draws[1].target,outline.color);assert.equal(draws[0].flag,1);assert.equal(draws[1].flag,1);outline.render(world,new T.Camera(),new Map([['actors',{mesh,capacity:1,owners:[{type:'creature'}]}]]));assert.equal(draws[2].flag,0,'creatures must not inherit a previous blocker flag');}finally{outline.dispose();mesh.dispose();mesh.material.dispose();geometry.dispose();}
});

test('the aligned cut follows the projected player, keeps their footing and leaves adjacent roofs opaque',async()=>{
 const {p45WorldClip}=await import('../src/camera-projection.mjs');
 const camera=new T.PerspectiveCamera(),player=new T.Vector3(4,2,4),cut=new CameraOcclusion();
 camera.position.set(4,4,12);camera.lookAt(player);camera.updateMatrixWorld();
 camera.userData.p45Mix=1;
 camera.projectionMatrix.copy(p45WorldClip(608,416,32,{x:0,y:0,offsetY:0})).multiply(camera.matrixWorld);
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 cut.updateProjected(player,camera,true);
 assert(cut.contains(player.clone().add(new T.Vector3(2,4,2))));
 assert(!cut.contains(player.clone().add(new T.Vector3(0,4,0))));
 assert(!cut.contains(player.clone().add(new T.Vector3(-.5,-.9,-.5))));
 cut.updateProjected(player,camera,false);
 assert(!cut.contains(player.clone().add(new T.Vector3(2,4,2))));
});

test('the occupied building opens across its roof footprint while the detached balcony stays drawn',async()=>{
 const {RoomCutaway}=await import('../src/room-cutaway.mjs');
 const slab=(x,y,w,d,f,h)=>({r:[x,y,w,d,h,0,0,0,0,f]});
 const world={geometry:{collisionRevision:1,query:()=>({surfaces:[slab(1,1,3,4,6,3.06),slab(4,3,2,2,6,3.06),slab(5,1,1,1,6,3.06),slab(4,1,1,2,5,4.915)],solids:[]})},ceiling:p=>p.x<4?3.06:null};
 const room=new RoomCutaway();
 try{
  room.update(world,{x:1.5,y:1.5,z:1.205},7);
  assert(room.contains(5.5,4.5,3.06));assert(!room.contains(5.5,1.5,3.06));
  assert(!room.contains(4.5,1.5,4.915),'a higher roof cannot join two separate roof sections');
  assert(!room.contains(2,2,1.205));assert(!room.contains(2,2,2.5));
  room.update(world,{x:0,y:0,z:1.205},7);assert(!room.contains(2,2,3.06));
  room.update(world,{x:0,y:0,z:-.65},8);
  for(const [x,y] of [[0,0],[-9,-6],[9,6]]){assert(room.contains(x,y,1.205));assert(!room.contains(x,y,-.65));}
 }finally{room.dispose();}
});

test('a cave hides the entire upper shore even where its toe is below the cave ceiling',()=>{
 const cut=new CameraOcclusion(true),room=cut.room;
 try{
  room.update({geometry:{}},{x:290.5,y:363.5,z:-.65},8);
  assert(room.contains(292,363,-.48,7));
  assert(!room.contains(292,363,-.48,8));
  assert(!room.contains(330,363,-.48,7));
 }finally{room.dispose();}
});

test('native water reveals a mapped cave bed while dry openings take precedence',async()=>{
 const {PerspectiveEnvironment}=await import('../src/perspective-environment.mjs');
 const e=Object.create(PerspectiveEnvironment.prototype);
 const bounds=new T.Vector3();
 const bed={revision:1,waterLevel:.625,material:{map:null},paintMask(bytes,x,y,size){for(const u of [0,1])bytes[(0-y)*size+u-x]=96;}};
 Object.assign(e,{textures:[],waterUniforms:{uDryWindow:{value:bounds},uDryOpenings:{}}});
 const rows=[[1,0,1,1]],point={x:0,y:0};
 try{
  e.updateOpenings(rows,point,bed);
  const at=(x,y,channel)=>e.dryMap.image.data[2*((y-bounds.y)*bounds.z+x-bounds.x)+channel];
  assert.equal(at(0,0,1),96);assert.equal(at(1,0,0),255);assert.equal(at(1,0,1),0);assert.equal(at(2,0,1),0);
  e.updateOpenings(rows,{x:32,y:0},bed);assert.equal(at(1,0,0),255);
 }finally{e.dryMap?.dispose();}
});

test('a swimmer sees surface masonry and openings while cave masonry stays below the ocean cover',()=>{
 const cut=new CameraOcclusion(true),bounds=new T.Vector3(1036,805,2);
 const map=new T.DataTexture(new Uint8Array([64,144, 0,0, 255,0, 64,0]),2,2,T.RGFormat);
 const at=(x,y,floor)=>cut.contains(new T.Vector3(x,1.16,-y),floor);
 try{
  cut.setOceanCover(map,bounds,7);
  assert(at(1036.5,805.5,8),'subterranean masonry projects above the water');
  assert(at(1037.5,806.5,8),'occlusion also applies beyond coloured sand');
  assert(!at(1036.5,805.5,7));assert(!at(1037.5,805.5,8));assert(!at(1036.5,806.5,8));
  cut.setOceanCover(map,bounds,8);assert(!at(1036.5,805.5,8),'inside the cave the same wall remains visible');
 }finally{map.dispose();cut.room.dispose();}
});
test('pool bathymetry sees supporting terrain without foreground ships or scenery',()=>{
 const draws=[],world=new T.Scene(),camera=new T.Camera();let target=null;
 const renderer={getDrawingBufferSize:v=>v.set(4,4),getRenderTarget:()=>null,setRenderTarget:v=>target=v,getClearColor:v=>v,setClearColor(){},getClearAlpha:()=>1,clear(){},render(scene){if(scene===world)draws.push([target,ground.visible,ship.visible,water.visible]);}};
 const outline=new PixelOutline(renderer,{}),g=new T.BoxGeometry(),mat=new T.MeshBasicMaterial(),ground=new T.Mesh(g,mat),ship=new T.Mesh(g,mat),water=new T.Mesh(g,new T.MeshBasicMaterial());
 ground.userData.waterBed=true;ship.userData.owner={shipId:'test'};ground.userData.owner={type:'terrain'};water.material.userData.readsTerrainDepth=true;world.add(ground,ship,water);
 try{outline.render(world,camera,new Map(),[ground,ship]);assert.ok(outline.terrainTarget);assert.deepEqual(draws.find(d=>d[0]===outline.terrainTarget),[outline.terrainTarget,true,false,false]);assert.notEqual(outline.terrainDepth.value,outline.mask.depthTexture);}
 finally{outline.dispose();g.dispose();mat.dispose();water.material.dispose();}
});

test('outline and water depth follow the source material group atlas, cutoff and UV transform',()=>{
 const scene=new T.Scene(),camera=new T.Camera(),geom=new T.BoxGeometry(),map=new T.Texture();
 const wood=new T.MeshBasicMaterial({map,alphaTest:.4,opacity:.8,side:T.DoubleSide}),solid=new T.MeshBasicMaterial();
 const mesh=new T.Mesh(geom,[wood,solid]);mesh.userData.waterBed=true;mesh.userData.owner={type:'terrain'};
 const water=new T.Mesh(geom,new T.MeshBasicMaterial());water.material.userData.readsTerrainDepth=true;
 scene.add(mesh,water);map.offset.set(.25,.75);
 const checked=[];
 const renderer={getDrawingBufferSize:v=>v.set(4,4),getRenderTarget:()=>null,setRenderTarget(){},getClearColor:v=>v,getClearAlpha:()=>1,setClearColor(){},clear(){},render(s){
  const m=s.overrideMaterial;if(s!==scene||!m)return;
  m.onBeforeRender(this,s,camera,geom,mesh,{materialIndex:0});
  assert.equal(m.uniforms.spriteMap.value,map);assert.equal(m.uniforms.spriteAlphaCutoff.value,.5);
  assert(m.uniforms.spriteUvTransform.value.equals(map.matrix));assert.equal(m.side,T.DoubleSide);
  m.onBeforeRender(this,s,camera,geom,mesh,{materialIndex:1});
  assert.equal(m.uniforms.spriteAlphaCutoff.value,0);assert.equal(m.uniforms.spriteMap.value,null);
  checked.push(m);
 }};
 const outline=new PixelOutline(renderer,{});
 try{outline.render(scene,camera,new Map(),[mesh]);assert.deepEqual(checked,[outline.bedMaterial,outline.maskMaterial]);}
 finally{outline.dispose();geom.dispose();map.dispose();solid.dispose();wood.dispose();water.material.dispose();}
});
