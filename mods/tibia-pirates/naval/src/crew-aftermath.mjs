import {speciesById} from './marine-species.mjs';
import {sampleOceanEffects} from './ocean-effects.mjs';

export const FEEDING=Object.freeze({notice:45,biteReach:.85,eatSeconds:2.4,biteInterval:.45,maxClouds:24,cloudSeconds:12});
const predators=new Set(['sea-hammerhead-shark','sea-tiger-shark','sea-great-white-shark','sea-megalodon','sea-orca']);
// Local jaw positions measured from the original Surface Creator recipes.
const mouths={'sea-hammerhead-shark':[60,-3.85,151],'sea-tiger-shark':[60,-3.85,151],'sea-great-white-shark':[60,-3.85,151],'sea-megalodon':[80,-6.25,194.375],'sea-orca':[60,-2.85,162]};
const unavailable=new Set(['dead','lost','cargo','secured','hooked','exhausted']);
const feedingActive=w=>w.phase==='live'||w.phase==='aftermath';
export function predatorMouth(c){
 const s=speciesById(c.speciesId),length=c.bodyLength??s.length,[front,z,extent]=mouths[c.speciesId];
 return {x:c.x+Math.cos(c.heading)*length*front/extent,y:c.y+Math.sin(c.heading)*length*front/extent,z:(c.z??0)+length*z/extent};
}
export function beginRagdoll(world,actor,motion=null){
 const impulse=motion?{x:motion.vx??0,y:motion.vy??0,z:motion.vz??0}:{x:actor.knockback?.x??0,y:actor.knockback?.y??0,z:actor.lift??0};
 actor.ragdoll={id:motion?.id??actor.id+':'+ ++world.serial,at:world.time,impulse};
}
export function bloodSnapshot(clouds){
 const round=n=>Math.round(n*1000)/1000;
 return clouds.map(c=>({id:c.id,x:round(c.x),y:round(c.y),age:round(c.age),life:c.life,radius:round(c.radius),stretch:round(c.stretch),heading:round(c.heading),seed:round(c.seed)}));
}

/** Body ownership and feeding outcomes are authoritative; joint poses are presentation only. */
export class CrewAftermath{
 constructor(world){this.world=world;world.bloodClouds=[];}
 creatures(){return this.world.creatures??[];}
 eligible(c){return c.hp>0&&!c.summon&&predators.has(c.speciesId)&&!unavailable.has(c.state)&&!c.claimedBy&&!this.world.cables?.some(t=>t.targetId===c.id);}
 actor(c){return this.world.crew.find(a=>a.id===c.feeding?.actorId&&a.ragdoll?.id===c.feeding.lifeId);}
 release(c){
  const a=this.actor(c);if(a?.water?.carrierId===c.id){delete a.water.carrierId;a.water.vx=c.vx;a.water.vy=c.vy;}
  c.feeding=null;
 }
 blood(p,seed=0){
  if(p.summon)return;
  const nearby=this.world.bloodClouds.find(c=>c.age<.5&&Math.hypot(c.x-p.x,c.y-p.y)<3);if(nearby)return;
  const clouds=this.world.bloodClouds;if(clouds.length>=FEEDING.maxClouds)clouds.shift();
  clouds.push({id:++this.world.serial,x:p.x,y:p.y,age:0,life:FEEDING.cloudSeconds,radius:1,stretch:1,heading:0,seed});
 }
 step(dt){
  const w=this.world;
  for(const c of this.creatures())if(c.feeding){const a=this.actor(c);if(!feedingActive(w)||!this.eligible(c)||!a?.dead||!a.water||a.water.consumed)this.release(c);}
  // The MMO manages its living swimmers; this controller releases fallen crew.
  for(const a of w.crew)if(a.water?.carrierId&&(a.dead||!a.water.swimming)&&!this.creatures().some(c=>c.id===a.water.carrierId&&c.feeding?.phase==='carry'&&this.actor(c)===a))delete a.water.carrierId;
  if(!w.bloodClouds.length)return;
  for(const cloud of w.bloodClouds){const flow=w.environment.sample(cloud).current;cloud.x+=flow.x*dt;cloud.y+=flow.y*dt;cloud.age+=dt;cloud.radius=1+Math.sqrt(cloud.age)*.8;cloud.stretch=1+Math.min(2,Math.hypot(flow.x,flow.y)*cloud.age*.14);cloud.heading=Math.atan2(flow.y,flow.x);}
  w.bloodClouds=w.bloodClouds.filter(c=>c.age<c.life);
 }
 course(c){
  const w=this.world;if(!feedingActive(w)||!this.eligible(c)){if(c.feeding)this.release(c);return null;}
  let actor=this.actor(c);
  if(c.feeding?.phase==='carry'&&actor?.water?.carrierId===c.id){
   const ship=(w.allShips??w.ships).find(s=>s.team===actor.team)??w.ships[0];
   return {heading:Math.atan2(c.y-ship.y,c.x-ship.x),rush:true};
  }
  actor=w.crew.filter(a=>a.dead&&a.water&&!(a.water.surfaceZ<-.01)&&!a.krakenMotion&&!a.water.consumed&&!a.water.carrierId&&Math.hypot(a.water.x-c.x,a.water.y-c.y)<=FEEDING.notice)
   .sort((a,b)=>Math.hypot(a.water.x-c.x,a.water.y-c.y)-Math.hypot(b.water.x-c.x,b.water.y-c.y)||a.id.localeCompare(b.id))[0];
  if(!actor){if(c.feeding)this.release(c);if(c.escapeAt!==undefined)return null;const cloud=w.bloodClouds.filter(p=>Math.hypot(p.x-c.x,p.y-c.y)<=180&&Math.hypot(p.x-c.x,p.y-c.y)>2).sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y))[0];return cloud?{heading:Math.atan2(cloud.y-c.y,cloud.x-c.x),rush:true}:null;}
  if(!actor.ragdoll)beginRagdoll(w,actor);
  if(c.feeding?.actorId!==actor.id||c.feeding.lifeId!==actor.ragdoll?.id)c.feeding={actorId:actor.id,lifeId:actor.ragdoll.id,phase:'rush',age:0,biteAt:0};
  c.attackAt=null;c.attackPoint=null;
  const mouth=predatorMouth(c,w),level=sampleOceanEffects(actor.water,w.time,w.environment.effectsAt()).height;
  if(Math.hypot(mouth.x-actor.water.x,mouth.y-actor.water.y)<FEEDING.biteReach&&Math.abs(mouth.z-level)<1){
   c.feeding.phase='carry';actor.water.carrierId=c.id;actor.water.biteAge=0;this.blood(actor.water,c.swimSeed??0);c.feeding.biteAt=FEEDING.biteInterval;
   w.emit('predator-body-bite',{actorId:actor.id,creatureId:c.id});this.carry(c,0);
  }
  return {heading:Math.atan2(actor.water.y-c.y,actor.water.x-c.x),rush:true};
 }
 depth(c,dt){
  if(!c.feeding)return false;
  const level=sampleOceanEffects(c,this.world.time,this.world.environment.effectsAt()).height,target=level-(predatorMouth(c,this.world).z-c.z);
  const dz=target-c.z;c.vz=Math.max(-5,Math.min(5,dz*4));c.z+=Math.sign(dz)*Math.min(Math.abs(dz),Math.abs(c.vz*dt));return true;
 }
 carry(c,dt){
  if(c.feeding?.phase!=='carry')return;const a=this.actor(c);if(!a?.dead||!a.water||a.water.carrierId!==c.id||!this.eligible(c)){this.release(c);return;}
  const f=c.feeding;f.age+=dt;const p=predatorMouth(c,this.world);
  Object.assign(a.water,p,{vx:c.vx,vy:c.vy,heading:c.heading,angle:Math.sin(f.age*9)*.22,biteAge:f.age});
  if(f.age>=f.biteAt){this.blood(p,(c.swimSeed??0)+f.age);f.biteAt+=FEEDING.biteInterval;}
  if(f.age>=FEEDING.eatSeconds){a.water.consumed=true;this.world.emit('predator-body-consumed',{actorId:a.id,creatureId:c.id});this.release(c);}
 }
}
