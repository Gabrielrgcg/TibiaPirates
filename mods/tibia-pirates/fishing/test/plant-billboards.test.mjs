import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {isBillboardPlant,plantSpritePixels,plantBillboardSpec,plantBillboardPoint,plantBillboardGeometry,bindPlantBillboard} from '../src/plant-billboards.mjs';
import {createSceneryMaterial} from '../src/world-scenery-view.mjs';
import {validateSceneryIndex} from '../src/world-scenery.mjs';
import {SceneryBatches} from '../src/scenery-batches.mjs';
import {plantAtlasAllocator} from '../scripts/build-plant-billboards.mjs';
import {PixelOutline} from '../src/pixel-outline.mjs';

const spec={page:0,rect:[1,1,32,32],pivot:[16,32],anchor:[.5,0,1],rotation:Math.PI/4};
test('aligned billboard projects the source canvas at its original tile offset, including displacement',()=>{
 const g=plantBillboardGeometry({...spec,rect:[1,1,64,32],nativeOrigin:[-40,-8]},{width:128,height:64});
 try{
  const corners=g.getAttribute('nativeSpritePosition');
  for(const [i,[x,y]] of [[0,0],[64,0],[64,32],[0,32]].entries()){
   const h=corners.getY(i);
   assert.equal((corners.getX(i)-h/2)*32,x-40);
   assert.equal((corners.getZ(i)-h/2)*32,y-8);
   assert(g.boundingBox.containsPoint(new THREE.Vector3().fromBufferAttribute(corners,i)));
  }
 }finally{g.dispose();}
});
test('only explicitly classified small standing plants become billboards',()=>{
 for(const id of [2767,2742,2780,2774,2781,2785,4017,4149,4163])assert(isBillboardPlant(id));
 for(const id of [2700,2723,2724,2727,2728,4526,106,2794,9999])assert(!isBillboardPlant(id));
});
test('sprite RLE retains exact RGBA including alpha and rejects malformed runs',()=>{
 const image={width:2,height:2,runs:[1,0x80402010,2,0,1,0xffaabbcc]};
 assert.deepEqual([...plantSpritePixels(image)],[16,32,64,128,0,0,0,0,0,0,0,0,204,187,170,255]);
 for(const runs of [[5,0],[3,0],[1.5,0],[4,-1],[4,0,1]])assert.throws(()=>plantSpritePixels({...image,runs}));
});
test('export grounds the rotated opaque support at the authored world anchor',()=>{
 const source={id:2767,nativeOrigin:{x:-32,y:-32},image:{width:2,height:2,runs:[1,0xffffffff,2,0,1,0xffffffff]}},anchor={x:16,y:31};let pixels;
 const b=plantBillboardSpec(source,anchor,images=>{pixels=images[0];return [{page:0,x:1,y:1,width:2,height:2}];});
 assert.deepEqual(b.anchor,[-.5,0,-1/32]);assert.deepEqual(b.pivot,[2,2]);assert.deepEqual(pixels.lit,plantSpritePixels(source.image));
 assert.deepEqual(plantBillboardPoint(b,...b.pivot),b.anchor);
 assert(plantBillboardPoint(b,0,0)[1]>0);
});
test('clockwise correction makes northwest height vertical without changing its pivot',()=>{
 const root=plantBillboardPoint(spec,...spec.pivot),tip=plantBillboardPoint(spec,spec.pivot[0]-16,spec.pivot[1]-16);
 assert.deepEqual(root,spec.anchor);assert(Math.abs(tip[0]-root[0])<1e-12);assert(tip[1]>root[1]);
 const g=plantBillboardGeometry(spec,{width:64,height:64});
 try{assert.equal(g.index.count,6);assert.equal(g.attributes.position.count,4);assert.equal(g.attributes.plantPivot.count,4);
  const radius=Math.max(...[0,1,2,3].map(i=>Math.abs(g.attributes.position.getX(i)-spec.anchor[0])));
  for(const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5])for(let i=0;i<4;i++)assert(g.boundingBox.containsPoint(new THREE.Vector3(spec.anchor[0]+radius*Math.cos(angle),g.attributes.position.getY(i),spec.anchor[2]+radius*Math.sin(angle))));
 }finally{g.dispose();}
});
test('billboard shader composes with stock transforms, lighting and cutaway hooks',()=>{
 const m=createSceneryMaterial(null,null);bindPlantBillboard(m);const shader={vertexShader:THREE.ShaderLib.lambert.vertexShader,fragmentShader:THREE.ShaderLib.lambert.fragmentShader};
 try{m.onBeforeCompile(shader);assert.match(shader.vertexShader,/cameraPosition/);assert.match(shader.vertexShader,/batchingMatrix/);assert.match(shader.vertexShader,/instanceMatrix/);assert.match(shader.vertexShader,/plantDelta\.xz/);assert.match(shader.vertexShader,/#include <project_vertex>/);assert.match(m.customProgramCacheKey(),/plant-billboard/);}finally{m.dispose();}
});
test('plant and solid models on the same atlas use distinct stable page batches',()=>{
 const batches=new SceneryBatches(new THREE.Scene()),geometry=plantBillboardGeometry(spec,{width:64,height:64}),solidGeometry=new THREE.BoxGeometry(),material=createSceneryMaterial(null,null),plantMaterial=bindPlantBillboard(createSceneryMaterial(null,null));
 const entry={key:'plant',signature:'1',model:0,page:0,billboard:true,geometry,material:plantMaterial,items:[{x:2,y:3,z:4}]};
 try{batches.update([entry,{...entry,key:'solid',model:1,billboard:false,geometry:solidGeometry,material}]);batches.update([entry,{...entry,key:'solid',model:1,billboard:false,geometry:solidGeometry,material}]);assert.equal(batches.chunks.length,2);const meshes=batches.chunks.slice();batches.update([entry,{...entry,key:'solid',model:1,billboard:false,geometry:solidGeometry,material}]);assert.deepEqual(batches.chunks,meshes);assert.equal(batches.builds,2);}finally{batches.dispose();geometry.dispose();solidGeometry.dispose();material.dispose();plantMaterial.dispose();}
});
test('optional billboard metadata is bounded while old scenery packs remain valid',()=>{
 const index={version:1,revision:'a'.repeat(64),origin:{x:0,y:0},pages:[{lit:'scenery/p0-lit.png',glow:'scenery/p0-glow.png',width:64,height:64}],models:[{id:2767,page:0,offset:0,length:108,vertices:3,indices:3,bounds:[0,0,0,1,1,1]}],sectors:[]};
 assert.equal(validateSceneryIndex(index),index);index.models[0].billboard=structuredClone(spec);assert.equal(validateSceneryIndex(index),index);
 for(const bad of [{page:4},{rect:[60,1,32,32]},{pivot:[NaN,0]},{anchor:[0,Infinity,0]},{rotation:0}]){index.models[0].billboard={...spec,...bad};assert.throws(()=>validateSceneryIndex(index),/scenery/i);}
});
test('incremental plant packing never overwrites existing atlas pixels or transparent reserved tiles',()=>{
 const p={width:16,height:16,lit:new Uint8Array(1024),glow:new Uint8Array(1024)};p.glow[3]=255;p.lit.set([4,5,6,255],0);const before=p.lit.slice(),allocate=plantAtlasAllocator([p]),image={width:2,height:2,lit:new Uint8Array(16),glow:new Uint8Array(16)},a=allocate([image])[0],b=allocate([image])[0];
 assert.deepEqual([...p.lit.subarray(0,4)],[...before.subarray(0,4)]);assert.notDeepEqual(a,b);assert(a.x+3<=b.x||b.x+3<=a.x||a.y+3<=b.y||b.y+3<=a.y);assert.throws(()=>allocate([{...image,width:17}]),/unused plant sprite space/);
});
test('native plant contours bypass the opaque outline mask and restore visibility afterward',()=>{
 const scene=new THREE.Scene(),geometry=new THREE.PlaneGeometry(),material=bindPlantBillboard(createSceneryMaterial(null,null)),mesh=new THREE.Mesh(geometry,material);mesh.userData.owner={type:'terrain'};scene.add(mesh);
 const view=Object.create(PixelOutline.prototype),target={width:2,height:2},seen=[];
 Object.assign(view,{color:target,mask:{},maskMaterial:{},material:{},scene:new THREE.Scene(),camera:new THREE.Camera(),renderer:{getDrawingBufferSize:v=>v.set(2,2),getRenderTarget:()=>null,getClearColor:v=>v,getClearAlpha:()=>1,setRenderTarget(){},setClearColor(){},clear(){},render(s){if(s===scene)seen.push(mesh.visible);}}});
 try{view.render(scene,new THREE.Camera(),new Map(),[mesh]);assert.deepEqual(seen,[false,true]);assert.equal(mesh.visible,true);}finally{geometry.dispose();material.dispose();}
});
