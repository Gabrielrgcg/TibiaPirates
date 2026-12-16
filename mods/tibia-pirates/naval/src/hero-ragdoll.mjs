import * as THREE from '../vendor/three/three.module.min.js';

const step=1/120,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const ragdollActive=actor=>Boolean(actor.dead||actor.water&&!actor.water.swimming&&!actor.sharkForm||actor.krakenMotion||actor.knockdown||actor.restrained);
function limits(name){
 if(/ForeArm/i.test(name))return [[-.1,2.2],[-.25,.25],[-.3,.3]];
 if(/^(Left|Right)Leg$/i.test(name))return [[-2.1,.1],[-.15,.15],[-.2,.2]];
 if(/UpLeg/i.test(name))return [[-1.5,1.1],[-.6,.6],[-.65,.65]];
 const n=/Spine|Chest/i.test(name)?.35:/Neck|Head|Foot/i.test(name)?.6:1.6;return [[-n,n],[-n,n],[-n,n]];
}

/** Constrained angular dynamics on the actual skin bones; translations never stretch. */
export class HeroRagdoll{
 constructor(instance){
  this.instance=instance;this.active=false;this.joints=instance.rest.filter(r=>/Arm|Leg|Spine|Chest|Neck|Head|Foot|Tail|tentacle|claw/i.test(r.bone.name)).map((r,i)=>{
   const child=r.bone.children.find(c=>c.isBone&&c.position.lengthSq()>1e-7),axis=child?child.position.clone().normalize():new THREE.Vector3(0,-1,0);
   return {...r,axis,angles:[0,0,0],velocity:[0,0,0],limits:limits(r.bone.name),seed:i};
  });
  this.inverse=new THREE.Quaternion();this.gravity=new THREE.Vector3();this.axis=new THREE.Vector3();this.torque=new THREE.Vector3();this.euler=new THREE.Euler();this.rotation=new THREE.Quaternion();this.pin=new THREE.Vector3();this.velocity=new THREE.Vector3();this.previousVelocity=new THREE.Vector3();this.acceleration=new THREE.Vector3();
 }
 reset(){
  for(const r of this.instance.rest){r.bone.position.copy(r.position);r.bone.quaternion.copy(r.quaternion);r.bone.scale.copy(r.scale);}
  this.instance.scene.quaternion.identity();this.instance.scene.position.set(0,-this.instance.footY,0);this.active=false;this.id=null;
 }
 update(actor,now){
  if(!ragdollActive(actor)){if(this.active)this.reset();return false;}
  const m=actor.krakenMotion,body=actor.water,id=actor.ragdoll?.id??m?.id??actor.deathTime??'body';
  const starting=!this.active||id!==this.id;
  if(starting){
   this.reset();this.active=true;this.id=id;this.now=now;this.remainder=0;
   const impulse=actor.ragdoll?.impulse??{x:m?.vx??0,y:m?.vy??0,z:m?.vz??0};
   for(const j of this.joints){j.angles.fill(0);for(let i=0;i<3;i++)j.velocity[i]=Math.sin(j.seed*2.399+i*1.7)*(.7+Math.min(8,Math.hypot(impulse.x,impulse.y,impulse.z)*.12));}
  }
  const age=Math.max(0,now/1000-(actor.ragdoll?.at??actor.deathTime??0)),fall=clamp(age*3,0,1);
  const scene=this.instance.scene;
  if(m?.kind==='thrown')scene.quaternion.setFromEuler(this.euler.set(Math.sin(m.angle??0)*.55,0,m.angle??0));
  else if(m)scene.quaternion.setFromEuler(this.euler.set(.1,0,Math.sin(age*1.5)*.16));
  else if(body)scene.quaternion.setFromEuler(this.euler.set(Math.PI/2+(body.carrierId ? .12*Math.sin(age*10):0),0,body.angle??Math.sin(age)*.08));
  else scene.quaternion.setFromEuler(this.euler.set(0,0,fall*Math.PI/2));
  scene.position.set(0,0,0);this.instance.root.updateMatrixWorld(true);
  const dt=clamp((now-this.now)/1000,0,.1);
  this.velocity.set(m?.vx??body?.vx??actor.knockback?.x??0,m?.vz??0,-(m?.vy??body?.vy??actor.knockback?.y??0));
  if(starting||dt===0)this.acceleration.set(0,0,0);else this.acceleration.copy(this.previousVelocity).sub(this.velocity).multiplyScalar(.08/dt).clampLength(0,3);
  this.previousVelocity.copy(this.velocity);this.remainder+=dt;this.now=now;
  while(this.remainder>=step-1e-9){
   this.remainder-=step;
   for(const j of this.joints){
    j.bone.parent.getWorldQuaternion(this.inverse).invert();this.gravity.copy(this.acceleration);this.gravity.y-=1;this.gravity.applyQuaternion(this.inverse);
    this.axis.copy(j.axis).applyQuaternion(j.bone.quaternion);this.torque.crossVectors(this.axis,this.gravity).multiplyScalar(body?3:8);
    for(let i=0;i<3;i++){
     const range=j.limits[i];j.velocity[i]+=(this.torque.getComponent(i)-j.angles[i]*1.4-j.velocity[i]*(body?5:2.8))*step;
     const a=j.angles[i]+j.velocity[i]*step;j.angles[i]=clamp(a,range[0],range[1]);if(a!==j.angles[i])j.velocity[i]*=-.12;
    }
    this.rotation.setFromEuler(this.euler.set(...j.angles));j.bone.quaternion.copy(j.quaternion).multiply(this.rotation);j.bone.updateWorldMatrix(false,false);
   }
  }
  this.instance.root.updateMatrixWorld(true);this.instance.hip.getWorldPosition(this.pin);this.instance.root.worldToLocal(this.pin);
  const blend=m||body?1:fall;scene.position.set(-this.pin.x*blend,-this.instance.footY*(1-blend)-this.pin.y*blend+(body||m?0:.18*blend),-this.pin.z*blend);
  return true;
 }
}
