import * as T from '../../naval/vendor/three/three.module.min.js';

const position=bone=>bone.getWorldPosition(new T.Vector3());
const orientation=bone=>bone.getWorldQuaternion(new T.Quaternion());
const unitY=new T.Vector3(0,1,0);
const smooth=t=>t*t*(3-2*t);

// Grip offsets are in arm lengths (outward, up, forward). Aim angles are in degrees.
const singleReady=[.08,-.39,.48,12,52],shaftReady=[0,-.37,.44,6,58],swordReady=[0,-.34,.49,-15,65];
const aimReady=[0,-.27,.52,0,65];
// Continuous tangents carry the weapon through contact and let it settle at reversals.
function curve(ready,keys){
 const rows=[[0,...ready],...keys,[1,...ready]];
 return rows.map((row,i)=>{
  const slopes=row.slice(1).map((v,j)=>{
   if(!i||i===rows.length-1)return 0;
   const prev=rows[i-1],next=rows[i+1],a=(v-prev[j+1])/(row[0]-prev[0]),b=(next[j+1]-v)/(next[0]-row[0]);
   return a*b>0?2*a*b/(a+b):0;
  });
  return {at:row[0],values:row.slice(1),slopes};
 });
}
const motions={
 single:{seconds:1.18,twist:.46,curves:[
  curve(singleReady,[[.26,.60,.08,-.16,115,40],[.49,.06,-.12,.97,7,16],[.66,-.53,-.31,.32,-102,-18]]),
  curve(singleReady,[[.28,-.45,-.34,.20,-101,-24],[.49,.05,-.09,.95,0,18],[.67,.58,.13,.18,108,52]])]},
 sword:{seconds:1.38,twist:.55,curves:[
  curve(swordReady,[[.30,.40,.19,-.06,117,60],[.50,.02,-.13,.92,4,19],[.69,-.40,-.40,.34,-108,-22]]),
  curve(swordReady,[[.28,-.38,-.45,.20,-109,-29],[.51,0,-.14,.91,-2,12],[.70,.40,.16,.15,103,61]])]},
 shaft:{seconds:1.52,twist:.62,curves:[
  curve(shaftReady,[[.32,.32,.25,-.08,126,76],[.52,.03,-.17,.89,6,22],[.70,-.36,-.50,.28,-96,-32]]),
  curve(shaftReady,[[.31,.42,-.45,.03,112,-41],[.52,.01,-.21,.90,5,3],[.72,-.31,.18,.32,-96,66]])]},
 bow:{seconds:1.12,twist:.23,curves:[
  curve(aimReady,[[.35,.04,-.12,.78,8,83],[.47,.03,-.08,.87,3,86],[.57,.08,-.09,.77,13,79]]),
  curve(aimReady,[[.31,.11,-.05,.69,19,72],[.48,.05,-.03,.86,8,77],[.59,-.04,-.15,.76,-5,69]])]},
 crossbow:{seconds:1.08,twist:.21,curves:[
  curve(aimReady,[[.31,.08,-.17,.56,12,35],[.48,0,-.12,.82,2,9],[.58,.04,-.03,.59,6,28]]),
  curve(aimReady,[[.33,-.09,-.21,.61,-18,24],[.47,-.03,-.15,.81,-5,5],[.57,-.07,-.04,.57,-10,21]])]},
 cast:{seconds:1.14,twist:.34,curves:[
  curve(aimReady,[[.29,.37,.14,.14,70,79],[.51,.05,-.09,.95,3,8],[.66,-.14,-.18,.73,-22,-5]]),
  curve(aimReady,[[.28,-.26,-.28,.36,-63,10],[.50,.02,.02,.93,0,24],[.67,.25,.12,.60,38,66]])]},
 thrown:{seconds:1.16,twist:.48,curves:[
  curve(aimReady,[[.29,.42,.16,-.22,124,51],[.50,.02,-.07,.96,3,5],[.67,-.31,-.35,.57,-62,-24]]),
  curve(aimReady,[[.28,.56,-.32,-.10,108,-19],[.50,.09,-.13,.95,6,6],[.68,-.39,-.08,.43,-75,25]])]}
};
export function attackMotion(def){
 if(def?.wand)return motions.cast;
 if(def?.skill==='distance'){
  if(def.ammoFamily==='bolt'||def.ammo===2543)return motions.crossbow;
  return def.twoHanded||def.ammo?motions.bow:motions.thrown;
 }
 if(def?.twoHanded)return def.skill==='sword'?motions.sword:motions.shaft;
 return motions.single;
}
function sample(keys,t){
 const i=keys.findIndex((key,n)=>n>0&&key.at>=t),a=keys[i-1],b=keys[i],dt=b.at-a.at;
 const u=(t-a.at)/dt,v=1-u;
 return a.values.map((x,j)=>v*v*(1+2*u)*x+u*u*(3-2*u)*b.values[j]+dt*u*v*(v*a.slopes[j]-u*b.slopes[j]));
}
function armChain(skeleton,side){
 const prefix=side==='left'?'Left':'Right',get=name=>skeleton.getBoneByName(prefix+name);
 const arm=get('Arm'),fore=get('ForeArm')??get('Forearm'),hand=get('Hand');
 if(arm&&fore&&hand)return {arm,fore,hand};
}
function rotateWorld(instance,bone,q){
 const poses=instance.heldPose??=new Map();
 if(!poses.has(bone))poses.set(bone,bone.quaternion.clone());
 bone.quaternion.copy(orientation(bone.parent).invert().multiply(q));
}
function pointBone(instance,bone,child,target){
 const at=position(bone),from=position(child).sub(at).normalize(),to=target.clone().sub(at).normalize();
 rotateWorld(instance,bone,new T.Quaternion().setFromUnitVectors(from,to).multiply(orientation(bone)));
}
function placeLimb(instance,upperBone,lowerBone,end,goal,pole,endOrientation){
 const start=position(upperBone),elbow=position(lowerBone),upper=start.distanceTo(elbow),lower=elbow.distanceTo(position(end));
 if(Math.min(upper,lower)<1e-6)return;
 const axis=goal.clone().sub(start),d=T.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+1e-6,upper+lower-1e-6);
 axis.normalize();
 const along=(upper*upper-lower*lower+d*d)/(2*d);
 const perp=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize();
 const bend=start.clone().addScaledVector(axis,along).addScaledVector(perp,Math.sqrt(Math.max(0,upper*upper-along*along)));
 pointBone(instance,upperBone,lowerBone,bend);
 pointBone(instance,lowerBone,end,start.addScaledVector(axis,d));
 rotateWorld(instance,end,endOrientation);
}

// The shared grip must lie inside both arms' reach. Shorten the reach along the
// intended strike only where either elbow would otherwise have to detach.
function fitBothHands(goal,lead,leadReach,other,otherReach){
 if(goal.distanceToSquared(lead)<leadReach**2&&goal.distanceToSquared(other)<otherReach**2)return;
 const anchor=lead.clone().lerp(other,leadReach/(leadReach+otherReach));
 const ray=goal.clone().sub(anchor),length=ray.length();
 if(!length)return;
 ray.divideScalar(length);
 const limit=(center,radius)=>{
  const delta=anchor.clone().sub(center),b=delta.dot(ray);
  return Math.sqrt(Math.max(0,b*b+radius*radius-delta.lengthSq()))-b;
 };
 goal.copy(anchor).addScaledVector(ray,Math.max(0,Math.min(length,limit(lead,leadReach),limit(other,otherReach))));
}

const unitX=new T.Vector3(1,0,0),unitZ=new T.Vector3(0,0,1);
const limbs=[['left','Left',1],['right','Right',-1]];
const walk={lean:.065,twist:.05,thigh:.055,knee:.07};
const run={lean:.19,twist:.10,thigh:.14,knee:.20};
function turn(instance,bone,axis,angle){
 if(!bone||!angle)return;
 const worldAxis=axis.clone().applyQuaternion(orientation(instance.root));
 const q=new T.Quaternion().setFromAxisAngle(worldAxis,angle).multiply(orientation(bone));
 rotateWorld(instance,bone,q);
}
function gait(instance){
 const anim=instance.animator;
 return anim?.durations[anim.clip]?anim.time/anim.durations[anim.clip]*Math.PI*2:0;
}

function stepIntoAttack(instance,hip,side,phase,load,drive,twist){
 const get=n=>instance.mesh.skeleton.getBoneByName(n),root=orientation(instance.root);
 const front=unitZ.clone().applyQuaternion(root),up=unitY.clone().applyQuaternion(root);
 const feet=[];
 for(const [name,prefix] of limbs){
  const thigh=get(prefix+'UpLeg'),shin=get(prefix+'Leg'),foot=get(prefix+'Foot');
  if(!thigh||!shin||!foot)return;
  feet.push({thigh,shin,foot,lead:name!==side,at:position(foot),q:orientation(foot)});
 }
 const [a,b]=feet;
 const across=a.at.clone().sub(b.at).normalize().multiplyScalar(a.lead?1:-1);
 const length=position(a.thigh).distanceTo(position(a.shin))+position(a.shin).distanceTo(a.at);
 const step=smooth(T.MathUtils.clamp((phase-.06)/.36,0,1))*(1-smooth(T.MathUtils.clamp((phase-.68)/.31,0,1)));
 // A planted rear foot supports the weight transfer. Only the lead foot lifts and advances.
 instance.strikeHip={bone:hip,base:hip.position.clone()};
 hip.position.copy(hip.parent.worldToLocal(position(hip)
  .addScaledVector(front,length*(.24*drive-.10*load))
  .addScaledVector(across,length*(.10*drive-.08*load))
  .addScaledVector(up,-length*(.14*load+.17*drive))));
 turn(instance,hip,unitY,.32*twist);
 for(const f of feet){
  if(f.lead)f.at.addScaledVector(front,length*.41*step).addScaledVector(across,length*.21*step)
   .addScaledVector(up,length*.095*Math.sin(Math.PI*step));
  placeLimb(instance,f.thigh,f.shin,f.foot,f.at,front,f.q);
 }
}

export function posePlayerBody(instance,actor,clock,swim,swinging,phase,variant){
 const rig=instance.mesh.skeleton,get=n=>rig.getBoneByName(n);
 const hip=get('Hips'),chest=get('Spine'),neck=get('neck')??get('Neck');
 const running=actor.running&&actor.moving,jump=instance.animator?.clip==='Jump';
 const stride=gait(instance),wave=Math.sin(stride),tuck=jump?Math.sin(stride/2):0;
 if(swim){
  const cycle=instance.swimCycle??={at:clock,angle:clock*.0032,travel:Number(!!actor.moving)};
  const dt=T.MathUtils.clamp((clock-cycle.at)/1000,0,.15);
  cycle.at=clock;cycle.travel=T.MathUtils.damp(cycle.travel,Number(!!actor.moving),7,dt);
  const blend=(tread,stroke)=>T.MathUtils.lerp(tread,stroke,cycle.travel);
  const angle=cycle.angle+=dt*blend(3.2,5);
  const head=neck??get('Head');
  const headHeight=head&&instance.root.worldToLocal(position(head)).y;
  turn(instance,hip,unitX,blend(.18,1.03));
  turn(instance,chest,unitZ,Math.sin(angle)*blend(.06,.16));
  turn(instance,neck,unitX,blend(-.10,-.46));
  if(head&&instance.scene){
   // Pivot into the stroke at the waterline so the breathing height follows the waves.
   instance.swimBaseY=instance.scene.position.y;
   instance.scene.position.y+=headHeight-instance.root.worldToLocal(position(head)).y;
  }
  const root=orientation(instance.root),up=unitY.clone().applyQuaternion(root),front=unitZ.clone().applyQuaternion(root);
  for(const [side,prefix,sign] of limbs){
   const swing=sign*Math.sin(angle),kick=sign*Math.sin(2*angle);
   turn(instance,get(prefix+'UpLeg'),unitX,.09+kick*blend(.15,.27));
   turn(instance,get(prefix+'Leg'),unitX,.20+.22*Math.max(0,-kick));
   turn(instance,get(prefix+'Foot'),unitX,.18);
   const chain=armChain(rig,side),opposite=get((sign===1?'Right':'Left')+'Arm');
   if(!chain||!opposite)continue;
   const at=position(chain.arm),out=at.clone().sub(position(opposite)).normalize();
   const reach=at.distanceTo(position(chain.fore))+position(chain.fore).distanceTo(position(chain.hand));
   const lift=sign*Math.cos(angle);
   const goal=at.addScaledVector(out,reach*blend(.50+.18*lift,.30+.15*lift))
    .addScaledVector(front,reach*swing*blend(.28,.74))
    .addScaledVector(up,reach*blend(-.40-.18*swing,-.16+.28*lift));
   const bind=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(rig.boneInverses[rig.bones.indexOf(chain.hand)]));
   placeLimb(instance,chain.arm,chain.fore,chain.hand,goal,out,root.clone().multiply(bind.invert()));
  }
  return;
 }
 const held=instance.heldSlots?.[swinging],motion=held?.motion;
 const load=phase>0&&phase<.5?Math.sin(Math.PI*phase/.5):0;
 const drive=phase>.29&&phase<1?Math.sin(Math.PI*(phase-.29)/.71):0;
 const sideSign=swinging==='left'?1:-1;
 const wind=motion?Math.sign(motion.curves[variant][1].values[3]):variant?-1:1;
 const twist=swinging?sideSign*wind*(load-drive)*(motion?.twist??.42):0;
 const step=running?run:walk,walking=actor.moving&&!jump;
 if(hip&&swinging&&!walking&&!jump&&!actor.flight)stepIntoAttack(instance,hip,swinging,phase,load,drive,twist);
 const waist=get('Spine02');
 turn(instance,waist,unitY,.35*twist);
 turn(instance,chest,unitX,.13*tuck+(walking?step.lean:0)-.12*load+.23*drive);
 turn(instance,chest,unitY,twist*(waist ? .65 : 1)+(walking?wave*step.twist:0));
 turn(instance,neck,unitY,-.42*twist);
 turn(instance,neck,unitX,jump?-.07*tuck:running?-.10:0);
 for(const [side,prefix,sign] of limbs){
  const beat=sign*wave,legBeat=walking?beat:0;
  turn(instance,get(prefix+'UpLeg'),unitX,-tuck*(sign===1?.25:.13)-legBeat*step.thigh);
  turn(instance,get(prefix+'Leg'),unitX,tuck*.33+Math.max(0,legBeat)*step.knee);
  const shield=instance.guards?.[side];
  if(shield||(!instance.heldSlots?.[side]&&(actor.moving||jump||swinging===side))){
   const arm=jump?-.22*tuck:running?beat*.13:0;
   const elbow=jump?-.28*tuck:running?-.55:-.10;
   turn(instance,get(prefix+'Arm'),unitX,shield?-.20+beat*.06:arm);
   turn(instance,get(prefix+'ForeArm')??get(prefix+'Forearm'),unitX,shield?-.90:elbow);
   if(swinging===side&&!shield){
    turn(instance,get(prefix+'Arm'),unitX,.33*load-1.48*drive);
    turn(instance,get(prefix+'ForeArm')??get(prefix+'Forearm'),unitX,-.85*load+.12*drive);
    turn(instance,get(prefix+'Arm'),unitY,sideSign*(variant?.65:.18)*(drive-load));
   }
  }
 }
}

const swordHold = [
 // Citizen right-hand grip and support arm, measured in arm lengths from the shoulder midpoint.
 {shift:.030291243,wrist:[.001669879,-.261503747,.796703235],elbow:[.164631193,-.297510004,.406115994],
  rotations:[[-.464493680,.158189025,.279940348,.825139537],[-.550829224,.162992031,.478637210,.664023483],[-.159335327,.040600734,-.047446229,.985247527]]},
 {shift:.058003200,wrist:[.026345842,-.521489663,.790985590],elbow:[-.231299359,-.276206462,.388273653],
  rotations:[[-.461411179,-.239560539,-.310695342,.795725378],[-.385270840,-.274426259,-.219309329,.853322932],[-.159335327,.040600734,-.047446229,.985247527]]}
];
const bindRotations=new WeakMap();
function bindRotation(skeleton,bone){
 if(!bindRotations.has(bone)){
  const inverse=skeleton.boneInverses[skeleton.bones.indexOf(bone)];
  bindRotations.set(bone,new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(inverse)).invert());
 }
 return bindRotations.get(bone);
}

function poseSwordHold(instance,side,lead,support,weight){
 const skeleton=instance.mesh.skeleton,chest=skeleton.getBoneByName('Spine');
 const basis=chest?orientation(chest).multiply(bindRotation(skeleton,chest).clone().invert()):orientation(instance.root);
 const mirror=side==='left'?-1:1;
 const vector=([x,y,z])=>new T.Vector3(mirror*x,y,z).applyQuaternion(basis);
 const center=position(lead.arm).lerp(position(support.arm),.5);
 const arms=[lead,support].map(({arm,fore,hand},i)=>{
  const key=swordHold[i],reach=position(arm).distanceTo(position(fore))+position(fore).distanceTo(position(hand));
  const base=arm.position.clone();
  (instance.heldPositions??=new Map()).set(arm,base);
  arm.position.copy(arm.parent.worldToLocal(position(arm).addScaledVector(vector([0,0,1]),reach*key.shift)));
  const bones=[arm,fore,hand],from=weight<1?bones.map(b=>b.quaternion.clone()):null;
  const rotations=key.rotations.map(([x,y,z,w],j)=>basis.clone()
   .multiply(new T.Quaternion(x,mirror*y,mirror*z,w)).multiply(bindRotation(skeleton,bones[j])));
  return {bones,from,base,reach,rotations,pole:vector(key.elbow),goal:center.clone().addScaledVector(vector(key.wrist),reach)};
 });
 const [a,b]=arms,offset=b.goal.clone().sub(a.goal);
 fitBothHands(a.goal,position(lead.arm),a.reach,position(support.arm).sub(offset),b.reach);
 b.goal.copy(a.goal).add(offset);
 for(const {bones,from,base,rotations,pole,goal} of arms){
  // Seed the authored twist before IK adapts the two segments to the outfit's bind pose.
  bones.forEach((bone,j)=>rotateWorld(instance,bone,rotations[j]));
  if(position(bones[2]).distanceToSquared(goal)>1e-12)placeLimb(instance,...bones,goal,pole,rotations[2]);
  if(from){
   bones.forEach((bone,j)=>bone.quaternion.slerp(from[j],1-weight));
   bones[0].position.lerp(base,1-weight);
  }
 }
}

export function poseHeldWeapon(instance,side,held,t,actor,variant){
 const skeleton=instance.mesh.skeleton,other=side==='left'?'right':'left';
 const lead=armChain(skeleton,side),support=armChain(skeleton,other);
 if(!lead||!support||!held.tip.lengthSq())return;
 const holdWeight=held.closeGrip?1-smooth(Math.min(1,Math.min(t,1-t)/.22)):0;
 if(holdWeight===1){poseSwordHold(instance,side,lead,support,1);return;}
 const root=orientation(instance.root),up=unitY.clone().applyQuaternion(root);
 const front=new T.Vector3(0,0,1).applyQuaternion(root);
 const shoulder=position(lead.arm),farShoulder=position(support.arm);
 const outward=unitX.clone().applyQuaternion(root);
 if(outward.dot(shoulder.clone().sub(farShoulder))<0)outward.negate();
 const reach=shoulder.distanceTo(position(lead.fore))+position(lead.fore).distanceTo(position(lead.hand));
 const keys=held.motion.curves[variant];
 let [x,y,z,yaw,pitch]=sample(keys,t);
 // The grip travels with the gait and settles into the strike from that same carry pose.
 const carry=1-Math.sin(Math.PI*t),stride=Math.sin(gait(instance))*(side==='left'?1:-1);
 const jump=instance.animator?.clip==='Jump',run=actor.running&&actor.moving;
 if(jump||actor.moving){
  const beat=jump?Math.sin(gait(instance)/2):stride;
  if(held.twoHanded){
   y+=carry*(jump? .12*beat:run? .06:.02);
   z-=carry*(jump? .06*beat:run? .09:.025);
   yaw+=carry*(held.closeGrip?-22:30)*(jump?beat:run?1:.45);
   pitch+=carry*((held.closeGrip?5:-22)*(jump?beat:run?1:.5)+beat*4);
  }else{
   y+=carry*(jump? .16*beat:run? .10:.02);
   z+=carry*(jump?-.06*beat:beat*(run? .19:.11));
   yaw+=carry*(jump?15*beat:run?17:4);
   pitch+=carry*(jump?8*beat:beat*(run?11:6));
  }
 }
 const center=held.twoHanded?shoulder.clone().lerp(farShoulder,.5):shoulder.clone();
 const contact=center.addScaledVector(outward,x*reach).addScaledVector(up,y*reach).addScaledVector(front,z*reach);
 const az=T.MathUtils.degToRad(yaw),el=T.MathUtils.degToRad(pitch);
 const direction=front.clone().multiplyScalar(Math.cos(az)*Math.cos(el))
  .addScaledVector(outward,Math.sin(az)*Math.cos(el)).addScaledVector(up,Math.sin(el)).normalize();
 const weaponQ=root.clone().multiply(new T.Quaternion().setFromAxisAngle(unitY,held.asset.weaponYaw??0));
 const correction=new T.Quaternion().setFromUnitVectors(held.tip.clone().normalize().applyQuaternion(weaponQ),direction);
 weaponQ.premultiply(correction);
 const wrist=weaponQ.clone().multiply(held.mesh.quaternion.clone().invert());
 const scale=lead.hand.getWorldScale(new T.Vector3());
 const gripOffset=held.mesh.position.clone().multiply(scale).applyQuaternion(wrist);
 const goal=contact.sub(gripOffset);
 let secondGrip;
 if(held.twoHanded){
  const spacing=Math.min((held.closeGrip? .115:held.ranged? .17:.30)*reach,(held.closeGrip? .18:.43)*held.tip.length()*scale.x);
  secondGrip=held.forwardGrip?held.forwardGrip.clone().multiply(scale).applyQuaternion(weaponQ):direction.clone().multiplyScalar(spacing);
  if(held.motion===motions.bow&&t>0){
   const draw=t<.48?smooth(t/.48):1-smooth(Math.min(1,(t-.48)/.12));
   secondGrip.addScaledVector(front,-reach*.54*draw);
  }
  const otherReach=farShoulder.distanceTo(position(support.fore))+position(support.fore).distanceTo(position(support.hand));
  fitBothHands(goal,shoulder,reach-1e-5,farShoulder.clone().sub(gripOffset).sub(secondGrip),otherReach-1e-5);
 }
 const pole=outward.clone().addScaledVector(up,-.55);
 placeLimb(instance,lead.arm,lead.fore,lead.hand,goal,pole,wrist);
 if(secondGrip){
  const grip=position(held.mesh).add(secondGrip);
  const supportQ=orientation(instance.root).multiply(new T.Quaternion().setFromRotationMatrix(
   new T.Matrix4().extractRotation(skeleton.boneInverses[skeleton.bones.indexOf(support.hand)]).invert()));
  placeLimb(instance,support.arm,support.fore,support.hand,grip,outward.negate().addScaledVector(up,-.55),supportQ.premultiply(correction));
 }
 if(holdWeight>0)poseSwordHold(instance,side,lead,support,holdWeight);
}

// All players share the GPU buffers. Each actor retains at most four short tip segments.
const segmentGeometry=new T.CylinderGeometry(1,1,1,4);
const segmentMaterial=new T.MeshBasicMaterial({color:0xffe1a3,transparent:true,opacity:.58,depthWrite:false});
export function traceWeaponTip(instance,held,start,phase,clock){
 if(!held?.tip||phase<.30||phase>.73){
  if(instance.tipSamples)instance.tipSamples.length=0;
  instance.trailItem=null;
  return;
 }
 if(!instance.tipTrail){
  const trail=instance.tipTrail=new T.Group();instance.root.add(trail);
  for(let i=0;i<4;i++)trail.add(new T.Mesh(segmentGeometry,segmentMaterial));
 }
 const trail=instance.tipTrail,samples=instance.tipSamples??=[];
 if(instance.trailStart!==start||instance.trailItem!==held||samples.at(-1)?.clock>clock)samples.length=0;
 instance.trailStart=start;instance.trailItem=held;
 if(samples.at(-1)?.clock!==clock)samples.push({clock,point:instance.root.worldToLocal(held.mesh.localToWorld(held.tip.clone()))});
 while(samples.length>5||clock-samples[0].clock>155)samples.shift();
 trail.visible=samples.length>1;
 for(const [i,mesh] of trail.children.entries()){
  mesh.visible=i+1<samples.length;if(!mesh.visible)continue;
  const a=samples[i].point,b=samples[i+1].point,delta=b.clone().sub(a),len=delta.length();
  mesh.position.copy(a).lerp(b,.5);mesh.quaternion.setFromUnitVectors(unitY,delta.normalize());
  const radius=.007+.012*(i+1)/samples.length;mesh.scale.set(radius,len,radius);
 }
}
