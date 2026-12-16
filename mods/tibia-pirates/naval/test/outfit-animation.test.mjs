import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {buildOutfitAsset,OutfitModelInstance} from '../src/outfit-models.mjs';

function sourceRig(){
 const scene=new T.Group(),bones=[],add=(name,parent,position)=>{const b=new T.Bone();b.name=name;b.position.set(...position);(parent??scene).add(b);bones.push(b);return b;};
 const hips=add('Hips',null,[0,1,0]);hips.quaternion.setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2);
 const extra=add('Spine01',hips,[0,1e-14,-.1]);add('Spine',extra,[0,1e-14,-.2]);
 for(const side of ['Left','Right']){const leg=add(side+'UpLeg',hips,[side==='Left'?-.1:.1,0,0]),knee=add(side+'Leg',leg,[0,0,.5]);add(side+'Foot',knee,[0,0,.4]);}
 const mesh=new T.SkinnedMesh(new T.BufferGeometry(),new T.MeshBasicMaterial());scene.add(mesh);scene.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));
 const clips=['Walk','Run','Jump'].map((name,i)=>{const amplitude=.2*(i+1),turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),amplitude),q=hips.quaternion.clone().multiply(turn),bend=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),amplitude),identity=[0,0,0,1];return new T.AnimationClip(name,1,[
  new T.QuaternionKeyframeTrack('Hips.quaternion',[0,.5,1],[...hips.quaternion.toArray(),...q.toArray(),...hips.quaternion.toArray()]),
  new T.QuaternionKeyframeTrack('Spine01.quaternion',[0,.5,1],[...identity,...bend.toArray(),...identity]),
  new T.QuaternionKeyframeTrack('LeftLeg.quaternion',[0,.5,1],[...identity,...bend.toArray(),...identity]),
  new T.VectorKeyframeTrack('Hips.position',[0,.5,1],[0,1,0,0,1+.1*amplitude,0,0,1,0]),
  new T.VectorKeyframeTrack('Spine.position',[0,.5,1],[0,1e-14,-.2,0,1e-14,-.2,0,1e-14,-.2])
 ]);});return {scene,mesh,clips};
}
function outfit(){
 const nodes=[{id:'Hips',pivot:{x:0,y:0,z:20},parts:[]},{id:'Spine',parent:'Hips',pivot:{x:0,y:0,z:26},parts:['body']}];
 for(const side of ['Left','Right']){const x=side==='Left'?-2:2;nodes.push({id:side+'UpLeg',parent:'Hips',pivot:{x,y:0,z:20},parts:[]},{id:side+'Leg',parent:side+'UpLeg',pivot:{x,y:0,z:10},parts:[]},{id:side+'Foot',parent:side+'Leg',pivot:{x,y:1,z:2},parts:[side]});}
 const cube=(id,x,z)=>({id,name:id,kind:'Cube',x,y:0,z,sx:4,sy:3,sz:4,color:0xffffffff});return {model:{scene:{rig:{nodes},parts:[cube('body',0,26),cube('Left',-2,2),cube('Right',2,2)]}}};
}
const release=(asset,instance)=>{instance.dispose();asset.mesh.geometry.dispose();asset.mesh.material.dispose();asset.mesh.skeleton.dispose();};

test('all outfit clips preserve joint lengths with near-zero source rest coordinates',()=>{
 const motion=sourceRig();try{for(const clip of ['Walk','Run','Jump']){const asset=buildOutfitAsset(outfit(),motion),instance=new OutfitModelInstance('outfit:128',asset);try{
  const actor={heroId:'corsair',moving:clip!=='Jump',running:clip==='Run',jumping:clip==='Jump',jumpId:1,lift:clip==='Jump'?1:0};instance.update(actor,0);instance.update(actor,500);
  assert.equal(instance.animator.clip,clip);for(const r of instance.rest)if(r.bone!==instance.hip)assert.ok(r.bone.position.distanceTo(r.position)<1e-6,clip+' cannot stretch '+r.bone.name);
  instance.mesh.computeBoundingBox();assert.ok(instance.mesh.boundingBox.getSize(new T.Vector3()).length()<3,clip+' skinned vertices stay within character dimensions');
  assert.ok(instance.mesh.skeleton.getBoneByName('LeftLeg').quaternion.angleTo(instance.rest.find(r=>r.bone.name==='LeftLeg').quaternion)>.1,clip+' bends the leg');
 }finally{release(asset,instance);}}}finally{motion.mesh.material.dispose();motion.mesh.geometry.dispose();motion.mesh.skeleton.dispose();}
});

test('pirate motion transfers in world axes and folds missing spine joints into the outfit hierarchy',()=>{
 const motion=sourceRig(),before=motion.mesh.skeleton.bones.map(b=>b.quaternion.clone()),asset=buildOutfitAsset(outfit(),motion),instance=new OutfitModelInstance('outfit:128',asset);try{
  instance.update({heroId:'corsair',moving:true},0);instance.update({heroId:'corsair',moving:true},500);
  const basis=motion.mesh.skeleton.bones[0].quaternion,delta=basis.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),.2)).multiply(basis.clone().invert());
  assert.ok(instance.hip.getWorldQuaternion(new T.Quaternion()).angleTo(delta)<1e-5,'root turn uses the same world axis as the pirate');
  const spine=delta.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),.2));
  assert.ok(instance.mesh.skeleton.getBoneByName('Spine').getWorldQuaternion(new T.Quaternion()).angleTo(spine)<1e-5,'extra source spine motion is retained');
  assert.ok(motion.mesh.skeleton.bones.every((b,i)=>b.quaternion.angleTo(before[i])<1e-6),'shared pirate rest pose stays immutable');
  instance.update({heroId:'corsair'},600);assert.ok(instance.rest.every(r=>r.bone.quaternion.angleTo(r.quaternion)<1e-6),'idle restores the authored outfit pose');
 }finally{release(asset,instance);motion.mesh.material.dispose();motion.mesh.geometry.dispose();motion.mesh.skeleton.dispose();}
});
