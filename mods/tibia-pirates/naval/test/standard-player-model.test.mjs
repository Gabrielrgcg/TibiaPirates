import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from '../vendor/three/three.module.min.js';
import {HeroModelLibrary,MODEL_WORLD_SCALE} from '../src/hero-models.mjs';
import {OutfitModelLibrary} from '../src/outfit-models.mjs';
import {localOutfitDirectory,localOutfitPath} from '../src/outfit-assets.mjs';
import {playerGeometry} from '../scripts/import-standard-player.mjs';

test('weighted player import preserves vertices and weights with one uniform game scale',()=>{
 const source={format:'model-editor',version:1,model:{scene:{rig:{nodes:[{id:'Hips',pivot:{x:0,y:0,z:1}}]},parts:[{id:'body',kind:'Mesh',sx:1,sy:1,sz:1,x:0,y:0,z:0,mesh:{positions:[0,0,0,1,0,1,0,1,2],uv:[0,0,1,0,0,1],indices:[0,1,2],jointNames:['Hips'],skinIndices:Array(12).fill(0),skinWeights:[1,0,0,0,1,0,0,0,1,0,0,0]}}]}}};
 const before=structuredClone(source),asset=playerGeometry(source),geometry=asset.geometries[0].geometry;
 try{assert.deepEqual(source,before);assert.equal(geometry.attributes.position.count,3);assert.deepEqual([...geometry.attributes.skinWeight.array],before.model.scene.parts[0].mesh.skinWeights);assert.ok(Math.abs(geometry.attributes.position.getY(2)*MODEL_WORLD_SCALE-1.4)<1e-7);}
 finally{geometry.dispose();}
 assert.throws(()=>playerGeometry({...source,version:99}),/saved rigged/);
 source.model.scene.parts[0].mesh.skinWeights[0]=.2;assert.throws(()=>playerGeometry(source),/sum to one/);
});

let installed;try{installed=await readFile(new URL('134.glb',localOutfitDirectory));}catch(e){if(e.code!=='ENOENT')throw e;}
test('installed saved warrior retains its rig, independent palettes and all movement clips',{skip:!installed},async t=>{
 assert.equal(localOutfitPath('/assets/player/adventurer-rigged.glb'),localOutfitPath('/assets/outfits/134.glb'));
 const previous=globalThis.createImageBitmap;
 globalThis.createImageBitmap=async()=>({width:2048,height:2048,close(){}});
 t.after(()=>{if(previous)globalThis.createImageBitmap=previous;else delete globalThis.createImageBitmap;});
 const library=new HeroModelLibrary({fetchImpl:async()=>({ok:true,arrayBuffer:async()=>installed.buffer.slice(installed.byteOffset,installed.byteOffset+installed.byteLength)})});t.after(()=>library.dispose());
 const shared=new OutfitModelLibrary({fetchImpl:async url=>{assert.ok(url.pathname.endsWith('/assets/outfits/134.glb'));return {ok:true,arrayBuffer:async()=>installed.buffer.slice(installed.byteOffset,installed.byteOffset+installed.byteLength)};}});t.after(()=>shared.dispose());
 const [captain,warrior]=await Promise.all([shared.prepare('adventurer'),shared.prepare('outfit:134')]);assert.equal(captain,warrior);assert.equal(shared.assets.size,1);
 const defaultActor=shared.create('adventurer');t.after(()=>defaultActor.dispose());assert.equal(defaultActor.heroId,'adventurer');
 const asset=await library.prepare('adventurer'),a=library.create('adventurer'),b=library.create('adventurer');t.after(()=>{a.dispose();b.dispose();});
 assert.equal(asset.mesh.skeleton.bones.length,21);assert.deepEqual(asset.clips.map(c=>c.name),['Walk','Run','Jump']);assert.equal(asset.mesh.geometry.userData.parts.length,4);assert.equal(asset.riggedOutfit.looktype,134);assert.ok(asset.riggedOutfit.triangles>=2000&&asset.riggedOutfit.triangles<=3000);
 a.update({heroId:'adventurer',character:{outfit:{head:78,body:113,legs:125,feet:95}}},0);b.update({heroId:'adventurer',character:{outfit:{head:78,body:125,legs:125,feet:95}}},0);
 assert.equal(a.mesh.geometry,b.mesh.geometry);assert.notEqual(a.mesh.skeleton,b.mesh.skeleton);assert.notEqual(a.mesh.material,b.mesh.material);assert.notDeepEqual(a.playerUniforms.body.value,b.playerUniforms.body.value);assert.deepEqual(a.playerUniforms.head.value,b.playerUniforms.head.value);
 const rest=a.mesh.skeleton.bones.map(b=>b.quaternion.clone());a.update({heroId:'adventurer',moving:true},100);a.update({heroId:'adventurer',moving:true},400);
 assert.ok(a.mesh.skeleton.bones.some((b,i)=>!b.quaternion.equals(rest[i])));const point=new T.Vector3();for(let i=0;i<asset.mesh.geometry.attributes.position.count;i+=101){a.mesh.getVertexPosition(i,point);assert.ok(point.toArray().every(Number.isFinite));}
 a.update({heroId:'adventurer'},500);assert.ok(a.mesh.skeleton.bones.every((b,i)=>b.quaternion.angleTo(rest[i])<1e-6));
});

test('Hunter stands with the Citizen arm angles and returns to them after each movement', {skip:!installed}, async t=>{
 const previous=globalThis.createImageBitmap;
 globalThis.createImageBitmap=async()=>({close(){}});
 t.after(()=>{if(previous)globalThis.createImageBitmap=previous;else delete globalThis.createImageBitmap;});
 const library=new OutfitModelLibrary({outfitBase:localOutfitDirectory,fetchImpl:async url=>{
  const bytes=await readFile(url);return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
 }});
 t.after(()=>library.dispose());
 await Promise.all([library.prepare('outfit:128'),library.prepare('outfit:129')]);
 const citizen=library.create('outfit:128'),hunter=library.create('outfit:129');
 t.after(()=>{citizen.dispose();hunter.dispose();});
 const direction=(instance,start,end)=>{
  const position=name=>instance.mesh.skeleton.getBoneByName(name).getWorldPosition(new T.Vector3());
  return position(end).sub(position(start)).normalize();
 };
 function checkStanding(){
  hunter.root.updateMatrixWorld(true);
  hunter.mesh.computeBoundingBox();
  const size=hunter.mesh.boundingBox.getSize(new T.Vector3());
  assert.ok(size.x/size.y<.75,'skinned arms should rest beside the torso');
  for(const side of ['Left','Right']){
   for(const [start,end] of [['Arm','ForeArm'],['ForeArm','Hand']]){
    const reference=direction(citizen,side+start,side+end),actual=direction(hunter,side+start,side+end);
    assert.ok(actual.y<-.9 && actual.angleTo(reference)<.025,side+' '+start+' should hang like Citizen');
   }
  }
 }
 checkStanding();
 let now=0;
 for(const movement of [{moving:true},{moving:true,running:true},{jumping:true,jumpId:1}]){
  hunter.update(movement,now);hunter.update(movement,now+350);
  hunter.update({},now+4000);hunter.update({},now+4250);checkStanding();now+=5000;
 }
});
