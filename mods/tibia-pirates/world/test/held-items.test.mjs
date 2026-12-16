import assert from 'node:assert/strict';
import test from 'node:test';
import {heldHands,allowedEquipmentSlots} from '../web/held-hands.mjs';
import {compileHeldItem} from '../scripts/import-held-items.mjs';
import * as T from '../../naval/vendor/three/three.module.min.js';
import {buildHeldFrame,heldFrame,HeldModelLibrary,syncHeldModels,updateHeldPose} from '../web/held-models.mjs';

test('swapping an item while its shader compiles keeps the material alive until compilation finishes',async()=>{
 const library=new HeldModelLibrary(),material=new T.MeshBasicMaterial({map:new T.Texture()}),geometry=new T.BufferGeometry();
 let disposed=false,finish;material.addEventListener('dispose',()=>{disposed=true;});
 const compilation=new Promise(resolve=>{finish=resolve;});
 library.assets.set(2392,{frames:[{material,geometry}]});library.retain([],compilation);
 assert.equal(disposed,false);
 finish();await compilation;assert.equal(disposed,true);
});

test('the ammo slot has its own back mount with either hand configuration',()=>{
 const item=(type,slot)=>({type,slot,parent:'inventory'});
 for(const id of [2544,2050,2051,2162,2384,2666,'world:timber']){
  assert.deepEqual(heldHands([item(id,'ammo'),item(2456,'right')]),{back:id,right:2456});
  assert.deepEqual(heldHands([item(2384,'left'),item(2512,'right'),item(id,'ammo')]),{left:2384,right:2512,back:id});
  assert(allowedEquipmentSlots({id}).includes('ammo'));
 }
 assert.deepEqual(allowedEquipmentSlots({id:2544,slot:'ammo'}),['ammo']);
 assert.deepEqual(allowedEquipmentSlots(undefined),[]);
});

test('a back item shares its asset across players and leaves the wrists free when swimming or changing gear',async()=>{
 const library=new HeldModelLibrary();
 let reads=0;
 library.definition=()=>({art:123});
 library.itemPixels=async()=>{reads++;return {width:2,height:2,data:new Uint8Array(16).fill(255)};};
 const actor={heldHands:{back:2666}};
 library.retain([actor,{heldHands:{back:2666}}]);library.get(2666);library.get(2666);
 await library.pending.get(2666);
 const spine=new T.Bone();spine.name='Spine';
 const skeleton=new T.Skeleton([spine]),entry={instance:{mesh:{skeleton}}};
 try{
  syncHeldModels(entry,actor,library,0);
  const mesh=entry.back.mesh;
  assert.equal(reads,1);assert.equal(mesh.parent,spine);assert(mesh.position.z<0);
  actor.water={swimming:true};syncHeldModels(entry,actor,library,100);
  assert.deepEqual(spine.children,[mesh]);assert(!entry.left&&!entry.right);
  actor.heldHands={};syncHeldModels(entry,actor,library,200);assert(!entry.back);assert.equal(spine.children.length,0);
 }finally{library.retain([]);skeleton.dispose();}
});

test('back-mounted arrow variants share one quiver and other equipped items keep their models',()=>{
 const library=new HeldModelLibrary(),defs=new Map([
  [2544,{slot:'ammo',ammoFamily:'arrow'}],[2545,{slot:'ammo',ammoFamily:'arrow'}],
  [2543,{slot:'ammo',ammoFamily:'bolt'}],[2456,{slot:'hand',ammoFamily:'arrow'}],[2051,{slot:'hand'}]
 ]);
 library.definition=id=>defs.get(id);
 const crew=[...defs.keys()].map(id=>({heldHands:{back:id}}));
 library.retain(crew);
 for(const id of defs.keys())library.assets.set(id,{id,frames:[]});
 const quiver=library.get(2544,'back');
 assert.equal(quiver.frames[0]?.geometry.name,'Arrow quiver');
 assert.equal(library.get(2545,'back'),quiver);
 for(const id of [2543,2456,2051])assert.equal(library.get(id,'back'),library.assets.get(id));
 assert.equal(library.get(2544,'left'),library.assets.get(2544));
 let disposed=false;quiver.frames[0].geometry.addEventListener('dispose',()=>{disposed=true;});
 library.retain([]);assert(disposed);
});

test('both hand slots keep two hands on a single handle throughout a strike and clear its tip trail',()=>{
 for(const side of ['left','right']){
  const root=new T.Group(),bones=[];
  for(const [prefix,x] of [['Left',.28],['Right',-.28]]){
   let parent=root;
   for(const [joint,y] of [['Arm',1.5],['ForeArm',-.38],['Hand',-.36]]){
    const b=new T.Bone();b.name=prefix+joint;b.position.set(joint==='Arm'?x:0,y,0);
    parent.add(b);bones.push(b);parent=b;
   }
  }
  root.rotation.y=.8;root.updateMatrixWorld(true);
  const back=new T.Bone();back.name='Spine';root.add(back);bones.push(back);
  const skeleton=new T.Skeleton(bones),entry={instance:{root,mesh:{skeleton},update(){}}};
  const geometry=new T.BoxGeometry(.05,1,.05).translate(0,.4,0),material=new T.MeshBasicMaterial();
  const asset={id:2391,frames:[{geometry,material,at:0}],weaponYaw:0,tip:new T.Vector3(0,.9,0)};
  const library={get:()=>asset,definition:()=>({twoHanded:true,skill:'club'})};
  const actor={heldHands:{[side]:2391},weaponSwing:{side,start:1}},tips=[];
  try{
   for(const clock of [900,1000,1440,1570,1640,1780,1950,2150,2370,2600]){
    syncHeldModels(entry,actor,library,clock);updateHeldPose(entry.instance,actor,clock);
    const mesh=entry[side].mesh,off=skeleton.getBoneByName(side==='left'?'RightHand':'LeftHand');
    const grip=mesh.getWorldPosition(new T.Vector3()),end=mesh.localToWorld(asset.tip.clone());
    const offset=off.getWorldPosition(new T.Vector3()).sub(grip),axis=end.clone().sub(grip).normalize();
    assert.ok(offset.dot(axis)>0&&offset.dot(axis)<.23,'second hand on the handle');
    assert.ok(offset.clone().cross(axis).length()<.04,'support wrist follows the moving handle');
    tips.push(end);
    if(clock===1640)assert.ok(entry.instance.tipTrail?.visible,'visible trace follows the tip through contact');
    if(clock===2150)assert.match(entry.heldKey,/^swing/,'camera still displays the heavy follow-through');
   }
   assert.ok(tips[2].distanceTo(tips[6])>1,'hammer crosses a wide arc from wind-up to finish');
   assert.ok(tips[0].distanceTo(tips[8])>.06,'recovery is still visible after a second');
   assert.ok(tips[0].distanceTo(tips.at(-1))<1e-5,'returns to the ready pose');
   assert.equal(entry.instance.tipTrail.visible,false);
   const off=skeleton.getBoneByName(side==='left'?'RightHand':'LeftHand');
   const spacing=()=>off.getWorldPosition(new T.Vector3()).distanceTo(entry[side].mesh.getWorldPosition(new T.Vector3()));
   const shaftSpacing=spacing();
   library.definition=()=>({twoHanded:true,skill:'sword'});
   syncHeldModels(entry,actor,library,1500);updateHeldPose(entry.instance,actor,1500);
   assert.ok(spacing()<shaftSpacing*.55,'two-handed swords keep both hands together on the hilt');
   const shoulder=name=>skeleton.getBoneByName(name+'Arm');
   const prefix=side==='left'?'Left':'Right',other=side==='left'?'Right':'Left';
   const base=shoulder(prefix).position.clone(),otherBase=shoulder(other).position.clone();
   updateHeldPose(entry.instance,actor,2700);
   const carry=shoulder(prefix).position.clone(),supportCarry=shoulder(other).position.clone();
   assert.ok(carry.distanceTo(base)>.01&&supportCarry.distanceTo(otherBase)>carry.distanceTo(base));
   updateHeldPose(entry.instance,actor,2800);
   assert.ok(shoulder(prefix).position.distanceTo(carry)<1e-8,'holding across frames does not accumulate shoulder shifts');
   actor.heldHands={};syncHeldModels(entry,actor,library,2850);updateHeldPose(entry.instance,actor,2850);
   assert.ok(shoulder(prefix).position.distanceTo(base)<1e-8&&shoulder(other).position.distanceTo(otherBase)<1e-8);
   actor.heldHands={[side]:2391};
   asset.frames[0].tip=new T.Vector3(.38,.9,0);
   library.definition=()=>({twoHanded:true,skill:'axe',name:'guardian halberd'});
   for(const clock of [900,1380,1640,2050,2600]){
    syncHeldModels(entry,actor,library,clock);updateHeldPose(entry.instance,actor,clock);
    const held=entry[side],forward=held.forwardGrip;
    assert.ok(Math.abs(forward.x)<.005&&forward.y>.3,'offset blade keeps the second grip centered on the shaft');
    assert.ok(held.mesh.localToWorld(forward.clone()).distanceTo(off.getWorldPosition(new T.Vector3()))<.005);
   }
   delete asset.frames[0].tip;
   const free=skeleton.getBoneByName(side==='left'?'RightArm':'LeftArm');
   library.definition=()=>({skill:'sword'});
   syncHeldModels(entry,actor,library,1240);updateHeldPose(entry.instance,actor,1240);
   assert.ok(free.quaternion.angleTo(new T.Quaternion())<1e-6,'one-handed strike frees the other arm');
   const lead=side==='left'?'Left':'Right';
   for(const name of ['Arm','ForeArm','Hand']){
    assert.ok(skeleton.getBoneByName(lead+name).quaternion.angleTo(new T.Quaternion())>.01);
   }
   library.definition=()=>({twoHanded:true,skill:'distance'});
   syncHeldModels(entry,actor,library,1240);updateHeldPose(entry.instance,actor,1240);
   assert.equal(entry.instance.tipTrail.visible,false,'ranged release has no melee trace');
   actor.water={swimming:true};actor.moving=true;
   syncHeldModels(entry,actor,library,1300);updateHeldPose(entry.instance,actor,1300);
   assert.equal(entry[side].mesh.parent,back,'swimming carries the equipped model on the back');
   const wrist=skeleton.getBoneByName(lead+'Hand'),start=wrist.getWorldPosition(new T.Vector3());
   actor.moving=false;updateHeldPose(entry.instance,actor,1300);
   assert.ok(start.distanceTo(wrist.getWorldPosition(new T.Vector3()))<1e-6,'stopping preserves stroke phase');
   updateHeldPose(entry.instance,actor,1450);
   assert.ok(start.distanceTo(wrist.getWorldPosition(new T.Vector3()))>.025,'free hand continues treading');
   delete actor.water;actor.moving=false;
   syncHeldModels(entry,actor,library,1500);
   assert.equal(entry[side].mesh.parent,skeleton.getBoneByName(lead+'Hand'));
   actor.heldHands={};syncHeldModels(entry,actor,library,2600);updateHeldPose(entry.instance,actor,2600);
   assert.equal(entry[side],undefined);
   for(const bone of bones)assert.ok(bone.quaternion.angleTo(new T.Quaternion())<1e-6);
   library.definition=()=>({twoHanded:true,skill:'club',attackSpeed:1000});actor.heldHands={[side]:2391};
   syncHeldModels(entry,actor,library,1900);assert.match(entry.heldKey,/^swing/);
   syncHeldModels(entry,actor,library,1960);assert.match(entry.heldKey,/^hands/,'fast weapons recover before their next attack');
  }finally{skeleton.dispose();geometry.dispose();material.dispose();}
 }
});

test('attack footwork plants and recovers on land, and yields to the existing run and jump',()=>{
 const root=new T.Group(),bones=[];
 const joint=(parent,name,x,y)=>{const b=new T.Bone();b.name=name;b.position.set(x,y,0);parent.add(b);bones.push(b);return b;};
 const hip=joint(root,'Hips',0,.95);
 for(const [name,x] of [['Left',.13],['Right',-.13]]){
  const leg=joint(hip,name+'UpLeg',x,0),shin=joint(leg,name+'Leg',0,-.42);joint(shin,name+'Foot',0,-.43);
 }
 root.rotation.y=.82;root.position.set(3,2,-4);root.updateMatrixWorld(true);
 const skeleton=new T.Skeleton(bones),instance={root,mesh:{skeleton},animator:{durations:{Run:1,Jump:.8},time:.2},update(){}};
 const actor={id:'test',heldHands:{},weaponSwing:{side:'right',start:1}};
 const feet=()=>['LeftFoot','RightFoot'].map(n=>skeleton.getBoneByName(n).getWorldPosition(new T.Vector3()));
 const rest=feet(),hipRest=hip.position.clone();
 try{
  updateHeldPose(instance,actor,1500);
  const [lead,rear]=feet();assert(lead.distanceTo(rest[0])>.2);assert(rear.distanceTo(rest[1])<.001);
  assert(hip.position.distanceTo(hipRest)>.09);assert.deepEqual(root.position.toArray(),[3,2,-4]);
  updateHeldPose(instance,actor,2050);assert(hip.position.distanceTo(hipRest)<1e-7);
  for(const clip of ['Run','Jump']){
   instance.animator.clip=clip;actor.running=actor.moving=clip==='Run';
   updateHeldPose(instance,{...actor,weaponSwing:null},1450);const base=feet();
   updateHeldPose(instance,actor,1500);const attacking=feet();
   assert(attacking.every((p,i)=>p.distanceTo(base[i])<1e-6),clip+' keeps its own footwork during a strike');
  }
 }finally{skeleton.dispose();}
});

test('swimmers keep their breathing height through a stroke and recover the land pose on shore',()=>{
 const root=new T.Group(),scene=new T.Group(),bones=[];root.add(scene);root.rotation.y=.8;root.scale.setScalar(.65);
 const joint=(name,parent,y)=>{const bone=new T.Bone();bone.name=name;bone.position.y=y;parent.add(bone);bones.push(bone);return bone;};
 const hip=joint('Hips',scene,.95),spine=joint('Spine',hip,.32),neck=joint('Neck',spine,.31);
 root.updateMatrixWorld(true);const skeleton=new T.Skeleton(bones);
 const instance={root,scene,mesh:{skeleton},update(){}},actor={heldHands:{},water:{swimming:true},moving:false};
 const surface=neck.getWorldPosition(new T.Vector3()).y;
 try{
  for(let ms=0;ms<=1200;ms+=100){
   actor.moving=ms>=200&&ms<900;updateHeldPose(instance,actor,ms);
   assert.ok(Math.abs(neck.getWorldPosition(new T.Vector3()).y-surface)<1e-6);
   if(ms===800)assert.ok(hip.quaternion.angleTo(new T.Quaternion())>.9,'forward body angle during travel');
  }
  actor.water=null;updateHeldPose(instance,actor,1300);
  assert.equal(scene.position.y,0);assert.ok(hip.quaternion.angleTo(new T.Quaternion())<1e-6);
 }finally{skeleton.dispose();}
});

test('import uses the saved Grip and clip timing for all frames',()=>{
 const part=id=>({id,mesh:{positions:[0,0,0],uv:[0,0],indices:[0]},importMaterial:{map:'tex'}});
 const model={heldItem:{itemId:2392,frames:[{part:'a'},{part:'b'}]},scene:{rig:{nodes:[{id:'Grip',pivot:{x:2,y:-1,z:4}}]},parts:['a','b'].map(part),textures:[{id:'tex',image:{width:1,height:1,runs:[1,0xffffffff]}}]},modelEditor:{clips:[{id:'native-frames',duration:.5,spriteFrames:['a','b'],keyframes:[{time:0},{time:.2}]}]}};
 const asset=compileHeldItem({id:'held-item-2392',group:'Swords'},model);
 assert.deepEqual(asset.grip,[2,-1,4]);
 assert.deepEqual([0,199,200,499,500].map(ms=>heldFrame(asset,ms)),[0,0,1,1,0]);
});

test('a translated Grip stays at the wrist across frame meshes and mirrored shield guards',()=>{
 const source={positions:[2,3,4,2,4,4,3,3,4],indices:[0,1,2],uv:[0,0,1,0,0,1],
  position:[1,0,0],rotation:[0,0,0],scale:[1,1,1],image:{width:1,height:1,runs:[1,0xff332211]}};
 const frames=[0,250].map(at=>buildHeldFrame({...source,at},[3,3,4]));
 const asset={id:2516,shield:true,duration:500,frames};
 const bones=['LeftHand','RightHand'].map(name=>Object.assign(new T.Bone(),{name}));
 const skeleton=new T.Skeleton(bones),entry={instance:{mesh:{skeleton}}};
 const actor={heldHands:{left:2516}},library={get:()=>asset};
 try{
  for(const clock of [0,250]){
   syncHeldModels(entry,actor,library,clock);
   const mesh=entry.left.mesh,pos=mesh.geometry.attributes.position;
   assert.equal(mesh.parent,bones[0]);
   assert.deepEqual([pos.getX(0),pos.getY(0),pos.getZ(0)],[0,0,0]);
   assert.ok(Math.abs(pos.getZ(1)+.035)<1e-7);
   assert.equal(mesh.geometry,frames[clock/250].geometry);
   assert.deepEqual([...mesh.material.map.image.data],[17,34,51,255]);
   assert.equal(mesh.material.map.magFilter,T.NearestFilter);
  }
  const leftNormal=new T.Vector3(0,0,1).applyQuaternion(entry.left.mesh.quaternion);
  actor.heldHands={right:2516};syncHeldModels(entry,actor,library,250);
  assert.equal(bones[0].children.length,0);assert.equal(entry.right.mesh.parent,bones[1]);
  const rightNormal=new T.Vector3(0,0,1).applyQuaternion(entry.right.mesh.quaternion);
  assert.ok(leftNormal.x>.8&&Math.abs(leftNormal.x+rightNormal.x)<1e-6);
  assert.ok(leftNormal.z>0&&Math.abs(leftNormal.z-rightNormal.z)<1e-6);
  const back=new T.Bone();back.name='Spine';skeleton.bones.push(back);skeleton.calculateInverses();
  actor.heldHands.left=2516;actor.water={swimming:true};
  syncHeldModels(entry,actor,library,250);
  assert.equal(entry.left.mesh.parent,back);assert.equal(entry.right.mesh.parent,back);
  assert.ok(entry.left.mesh.position.x*entry.right.mesh.position.x<0,'one back socket per hand');
 }finally{for(const frame of frames){frame.geometry.dispose();frame.material.map.dispose();frame.material.dispose();}skeleton.dispose();}
});
