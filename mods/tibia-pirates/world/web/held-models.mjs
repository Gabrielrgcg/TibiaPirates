import * as T from '../../naval/vendor/three/three.module.min.js';
import {attackMotion,poseHeldWeapon,posePlayerBody,traceWeaponTip} from './weapon-pose.mjs';
import {buildQuiver} from './quiver.mjs';

const radians=T.MathUtils.degToRad;
// Yaw from the front face toward the outside of the arm. Mirrored at the wrist.
export const SHIELD_GUARD={yaw:68,lean:12,roll:8};
const handBones={left:'LeftHand',right:'RightHand'};
const quiverKey=Symbol('back quiver');

export function heldFrame(asset,clock){
 if(asset.frames.length===1)return 0;
 const phase=clock%asset.duration;
 return Math.max(0,asset.frames.findLastIndex(frame=>frame.at<=phase));
}

export function buildHeldFrame(frame,grip){
 const {image}=frame,bytes=new Uint8Array(image.width*image.height*4);
 let offset=0;
 for(let i=0;i<image.runs.length;i+=2){
  const count=image.runs[i],rgba=image.runs[i+1];
  for(let j=0;j<count;j++){
   bytes[offset++]=rgba;bytes[offset++]=rgba>>>8;bytes[offset++]=rgba>>>16;bytes[offset++]=rgba>>>24;
  }
 }
 const texture=new T.DataTexture(bytes,image.width,image.height);
 texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
 const material=new T.MeshBasicMaterial({map:texture,alphaTest:.5,side:T.DoubleSide});
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(frame.positions,3));
 geometry.setAttribute('uv',new T.Float32BufferAttribute(frame.uv,2));
 geometry.setIndex(frame.indices);
 geometry.scale(...frame.scale);
 geometry.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...frame.rotation.map(radians),'ZYX')));
 geometry.translate(...frame.position.map((v,i)=>v-grip[i]));
 geometry.rotateX(-Math.PI/2);
 geometry.scale(.035,.035,.035);
 const points=geometry.attributes.position,tip=new T.Vector3(),point=new T.Vector3();
 for(let i=0;i<points.count;i++){
  point.fromBufferAttribute(points,i);
  if(point.lengthSq()>tip.lengthSq())tip.copy(point);
 }
 return {at:frame.at,geometry,material,tip};
}

export class HeldModelLibrary{
 constructor(){this.assets=new Map();this.pending=new Map();this.retryAfter=new Map();this.wanted=new Set();}
 async open(){
  const response=await fetch('/world/held-items/index.json',{cache:'no-store'});
  if(!response.ok&&response.status!==404)throw Error('Unable to load the held-item index');
  this.index=response.ok?await response.json():{};
 }
 retain(crew,compiling){
  const wanted=new Set(crew.flatMap(a=>Object.values(a.heldHands??{})));
  if(this.loadDefinitions&&[...wanted].some(id=>!this.wanted.has(id)))void this.loadDefinitions([...wanted]);
  if(crew.some(a=>a.heldHands?.back&&this.isArrow(a.heldHands.back)))wanted.add(quiverKey);
  this.wanted=wanted;
  for(const [id,asset] of this.assets)if(!this.wanted.has(id)){
   this.assets.delete(id);
   const dispose=()=>{for(const frame of asset.frames){frame.geometry.dispose();frame.material.map?.dispose();frame.material.dispose();}};
   // Three polls the material's current GPU program until compileAsync settles.
   if(compiling)compiling.then(dispose,dispose);else dispose();
  }
 }
 isArrow(id){
  const def=this.definition?.(id);
  return id===2544||def?.slot==='ammo'&&def.ammoFamily==='arrow';
 }
 get(id,side){
  if(side==='back'&&this.isArrow(id)){
   if(!this.assets.has(quiverKey))this.assets.set(quiverKey,buildQuiver());
   return this.assets.get(quiverKey);
  }
  const file=this.index?.[id];
  if(this.assets.has(id)||this.pending.has(id)||performance.now()<this.retryAfter.get(id))return this.assets.get(id);
  const art=!file&&this.definition?.(id)?.art;
  if(!file&&!(art&&this.itemPixels))return;
  const work=(async()=>{
   if(file){
    const response=await fetch('/world/held-items/'+file);
    if(!response.ok)throw Error('Unable to load held item '+id);
    const asset=await response.json();
    if(!this.wanted.has(id))return;
    const frames=asset.frames.map(f=>buildHeldFrame(f,asset.grip));
    frames[0].geometry.computeBoundingBox();
    // Native blades can slope either way. Turn their long end toward the actor's front.
    const box=frames[0].geometry.boundingBox,weaponYaw=box.max.x>=-box.min.x?-Math.PI/2:Math.PI/2;
    this.assets.set(id,{id:asset.id,shield:asset.shield,duration:asset.duration,weaponYaw,frames});
   }else{
    const image=await this.itemPixels(art);
    if(!this.wanted.has(id))return;
    const texture=new T.DataTexture(image.data,image.width,image.height);
    texture.flipY=true;texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
    const size=.52/Math.max(image.width,image.height);
    const geometry=new T.PlaneGeometry(size*image.width,size*image.height);
    const material=new T.MeshBasicMaterial({map:texture,alphaTest:.5,side:T.DoubleSide});
    this.assets.set(id,{id,frames:[{at:0,geometry,material}]});
   }
   this.retryAfter.delete(id);
  })().catch(error=>{this.retryAfter.set(id,performance.now()+5000);console.error(error);}).finally(()=>this.pending.delete(id));
  this.pending.set(id,work);
 }
}

function mount(instance,side,held,swimming){
 const skeleton=instance.mesh.skeleton;
 const bone=swimming||side==='back'?(skeleton.getBoneByName('Spine')??skeleton.getBoneByName('Hips')):skeleton.getBoneByName(handBones[side]);
 if(!bone)return;
 const {mesh,asset}=held,sign=side==='left'?1:-1;
 if(mesh.parent===bone)return;
 const inverse=skeleton.boneInverses[skeleton.bones.indexOf(bone)];
 const bindAxes=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(inverse));
 if(side==='back'){
  mesh.position.set(.04,.09,-.36);
  mesh.rotation.set(0,Math.PI,0);
  if(!asset.shield&&held.tip?.lengthSq()){
   mesh.quaternion.setFromUnitVectors(held.tip.clone().normalize(),new T.Vector3(.42,.91,0).normalize());
  }
 }else if(swimming){
  // Two diagonal straps leave space for a shield on the outer layer.
  mesh.position.set(sign*(asset.shield ? .095 : .21),asset.shield?-.10:.10,asset.shield?-.31:-.22);
  mesh.rotation.set(0,Math.PI,0);
  if(!asset.shield&&held.tip?.lengthSq()){
   const along=new T.Vector3(-sign*.46,-.88,0).normalize();
   mesh.quaternion.setFromUnitVectors(held.tip.clone().normalize(),along);
  }
 }else{
  mesh.position.set(asset.shield?sign*.085:0,-.065,.045);
  mesh.rotation.set(asset.shield?radians(SHIELD_GUARD.lean):0,
   asset.shield?sign*radians(SHIELD_GUARD.yaw):asset.weaponYaw??0,
   asset.shield?sign*radians(SHIELD_GUARD.roll):0,'YXZ');
 }
 mesh.position.applyQuaternion(bindAxes);mesh.quaternion.premultiply(bindAxes);
 bone.add(mesh);
}

function swingPhase(slots,swing,clock){
 if(!swing)return -1;
 const elapsed=clock/1000-swing.start,duration=slots?.[swing.side]?.swingSeconds??1;
 return elapsed>=0&&elapsed<duration?elapsed/duration:-1;
}

// The blade tip can sit well off the pole. Intersect the authored mesh partway
// up the handle so the forward palm lands on the shaft, including mirrored art.
function poleGrip(frame){
 const axis=frame.tip.clone().normalize(),at=.38*frame.tip.length();
 const {position}=frame.geometry.attributes,index=frame.geometry.index;
 const a=new T.Vector3(),b=new T.Vector3(),bounds=new T.Box3();
 for(let i=0;i<index.count;i+=3)for(let j=0;j<3;j++){
  a.fromBufferAttribute(position,index.getX(i+j));b.fromBufferAttribute(position,index.getX(i+(j+1)%3));
  const da=a.dot(axis)-at,db=b.dot(axis)-at;
  if(da*db<=0&&da!==db)bounds.expandByPoint(a.lerp(b,da/(da-db)));
 }
 return bounds.isEmpty()?axis.multiplyScalar(at):bounds.getCenter(new T.Vector3());
}

export function syncHeldModels(entry,actor,library,clock){
 const hands=actor.heldHands;
 const swimming=!!actor.water?.swimming;
 let key='';
 entry.instance.guards??={};
 for(const side of ['left','right','back']){
  const id=hands?.[side],asset=id&&library.get(id,side),slot=entry[side];
  if(side!=='back')entry.instance.guards[side]=Boolean(asset?.shield);
  if(slot&&(slot.asset!==asset||slot.id!==id)){
   slot.mesh.removeFromParent();delete entry[side];entry.heldKey=null;
  }
  if(!asset)continue;
  const phase=heldFrame(asset,clock),frame=asset.frames[phase];
  if(!entry[side]){
   const mesh=new T.Mesh(frame.geometry,frame.material);mesh.name=(handBones[side]??'Back')+' item '+id;
   entry[side]={id,mesh,phase,asset};
  }else if(slot.phase!==phase){
   slot.mesh.geometry=frame.geometry;slot.mesh.material=frame.material;slot.phase=phase;
  }
  const held=entry[side];
  if(!held)continue;
  if(side==='back'){
   held.tip=asset.frames[0].tip??asset.tip;
   mount(entry.instance,side,held,swimming);
   key+='back'+id+'/'+phase;
   continue;
  }
  const def=library.definition?.(id);
  held.twoHanded=!!def?.twoHanded;held.ranged=def?.skill==='distance'||!!def?.wand;
  held.weapon=!!(def?.skill||def?.wand||held.twoHanded)&&!asset.shield;
  held.closeGrip=held.twoHanded&&def?.skill==='sword';
  held.motion=attackMotion(def);
  held.swingSeconds=held.weapon?Math.min(held.motion.seconds,def?.attackSpeed>0?def.attackSpeed*.00095:Infinity):1;
  held.tip=frame.tip??asset.tip;
  held.forwardGrip=held.twoHanded&&frame.tip&&/halberd|lance|naginata|glaive|poleaxe|pike|trident|scythe/i.test(def.name??'')?
   (frame.forwardGrip??=poleGrip(frame)):null;
  mount(entry.instance,side,held,swimming);
  key+=side+id+'/'+phase+'/'+(held.closeGrip?'sword':held.twoHanded?'shaft':held.weapon?'armed':'item');
 }
 entry.instance.heldSlots={left:entry.left,right:entry.right};
 const active=swingPhase(entry.instance.heldSlots,actor.weaponSwing,clock)>=0;
 key=(swimming?'back':active?'swing'+Math.floor(clock*24/1000):'hands')+key;
 if(entry.heldKey!==key){entry.heldKey=key;entry.key=entry.perspectiveCadence=null;}
}

export function updateHeldPose(instance,actor,clock){
 // Restore the previous additive pose before the locomotion mixer samples the next frame.
 for(const [bone,base] of instance.heldPose??[])bone.quaternion.copy(base);
 instance.heldPose?.clear();
 for(const [bone,base] of instance.heldPositions??[])bone.position.copy(base);
 instance.heldPositions?.clear();
 if(instance.strikeHip){instance.strikeHip.bone.position.copy(instance.strikeHip.base);instance.strikeHip=null;}
 if(instance.swimBaseY!==undefined){
  instance.scene.position.y=instance.swimBaseY;instance.swimBaseY=undefined;
 }
 instance.update(actor,clock);
 if(instance.tipTrail)instance.tipTrail.visible=false;
 const slots=instance.heldSlots??{};
 const phase=swingPhase(slots,actor.weaponSwing,clock);
 const swinging=phase>0?actor.weaponSwing.side:null;
 const twoHand=slots.left?.twoHanded?'left':slots.right?.twoHanded?'right':null;
 const swim=!!actor.water?.swimming;
 const active=!actor.dead&&!instance.ragdoll?.active&&(actor.heldHands||swim);
 if(swinging&&instance.swingAt!==actor.weaponSwing.start){
  instance.swingAt=actor.weaponSwing.start;instance.swingVariant=attackVariant(actor);
 }
 const variant=swinging?instance.swingVariant:0;
 if(!swim||!active)instance.swimCycle=null;
 if(active){
  posePlayerBody(instance,actor,clock,swim,swinging,phase,variant);
  if(!swim)for(const side of ['left','right']){
   const held=slots[side];
   if(held?.weapon&&held.tip&&(!twoHand||twoHand===side))
    poseHeldWeapon(instance,side,held,side===swinging?phase:0,actor,variant);
  }
  if(instance.heldPose?.size){instance.root.updateMatrixWorld(true);instance.mesh.skeleton.update();}
 }
 const attack=active&&!swim&&swinging?slots[swinging]:null;
 traceWeaponTip(instance,attack?.weapon&&!attack.ranged?attack:null,actor.weaponSwing?.start,phase,clock);
}

// Mix the replicated event time and actor id once per swing; spectators see the same variation.
function attackVariant(actor){
 let n=Math.round(actor.weaponSwing.start*1000);
 for(const c of String(actor.id??''))n=Math.imul(n^c.charCodeAt(0),16777619);
 n=Math.imul(n^(n>>>16),0x45d9f3b);
 return (n^(n>>>16))&1;
}
