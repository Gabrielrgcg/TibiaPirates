import {KNOCKBACK} from '../../naval/src/knockdown.mjs';
import {stepVertical} from './creature-depth.mjs';
import {speciesById} from './catalog.mjs';
import {worldToLocal,localToWorld,OCEAN} from '../../naval/src/naval-core.mjs';
import {hullGeometry} from '../../naval/src/ship-collision.mjs';
import {pointVelocity} from '../../naval/src/rigid-body.mjs';
import {sweepCapsule3D} from '../../naval/src/ballistics.mjs';
import {crewBody} from '../../naval/src/ghost-crew.mjs';
import {deckElevation} from '../../naval/src/deck-geometry.mjs';
export const LEVIATHAN=Object.freeze({warning:2.5,flight:3,recovery:2.5,recoveryDrag:1.2,cooldown:20,radius:10,hullDamage:450,crewDamage:80,range:45,launchDepth:6.5,arch:15,historyStep:.35,historyLimit:128,rasterHz:10});
// Stations follow the original editable recipe from its muzzle through each body coil to the tail.
const origin={x:88,y:-8,z:5};
export const LEVIATHAN_BIND=Object.freeze([[88,-8,5],[57,-7,2],[36,2,0],[16,10,-2],[-6,9,-1],[-26,0,1],[-43,-14,4],[-60,-26,7],[-77,-27,11],[-91,-14,15],[-104,0,0]].map(([x,y,z])=>Object.freeze({x:x-origin.x,y:y-origin.y,z:z-origin.z})));
export const LEVIATHAN_MODEL_EXTENT=220.5;
export const LEVIATHAN_ORIGIN=Object.freeze(origin);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),point=c=>({x:c.x,y:c.y,z:c.z}),mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
const flightVelocity=(attack,t)=>({x:(attack.landing.x-attack.launch.x)/LEVIATHAN.flight,y:(attack.landing.y-attack.launch.y)/LEVIATHAN.flight,z:(attack.landing.z-attack.launch.z+4*LEVIATHAN.arch*(1-2*t))/LEVIATHAN.flight});
function recoveryPose(c,attack,seconds){
 const t=clamp(seconds,0,LEVIATHAN.recovery),decay=Math.exp(-LEVIATHAN.recoveryDrag*t),travel=-Math.expm1(-LEVIATHAN.recoveryDrag*t)/LEVIATHAN.recoveryDrag;
 const incoming=flightVelocity(attack,1),cruise=c.maxSpeed*c.cruiseFraction,target={x:attack.dx*cruise,y:attack.dy*cruise,z:0},position={},velocity={};
 // Integrate the same drag curve used for velocity so surface contact never resets the head's momentum.
 for(const axis of ['x','y','z']){position[axis]=attack.landing[axis]+target[axis]*t+(incoming[axis]-target[axis])*travel;velocity[axis]=target[axis]+(incoming[axis]-target[axis])*decay;}
 return {position,velocity};
}
export function bodyStations(length=28){const distances=[0];for(let i=1;i<LEVIATHAN_BIND.length;i++)distances.push(distances.at(-1)+distance(LEVIATHAN_BIND[i-1],LEVIATHAN_BIND[i])*length/LEVIATHAN_MODEL_EXTENT);return distances;}
export function followHeadPath(c,trail){
 const head=point(c),stations=bodyStations(c.length);
 if(!trail.length||distance(head,trail[0])>stations.at(-1)*2){trail.length=0;for(let i=0;i<LEVIATHAN.historyLimit;i++)trail.push({x:head.x-Math.cos(c.heading)*i*LEVIATHAN.historyStep,y:head.y-Math.sin(c.heading)*i*LEVIATHAN.historyStep,z:head.z});}
 const prior=trail[0],travel=distance(head,prior),count=Math.floor(travel/LEVIATHAN.historyStep);
 for(let i=1;i<=count;i++)trail.unshift(mix(prior,head,i*LEVIATHAN.historyStep/travel));
 trail.length=Math.min(trail.length,LEVIATHAN.historyLimit);
 const path=[head,...trail.filter((p,i)=>distance(p,i?trail[i-1]:head)>1e-8)],cumulative=[0];
 for(let i=1;i<path.length;i++)cumulative.push(cumulative.at(-1)+distance(path[i-1],path[i]));
 let cursor=1;c.bodyPath=stations.map(at=>{while(cursor<path.length-1&&cumulative[cursor]<at)cursor++;const a=path[cursor-1],b=path[cursor],span=cumulative[cursor]-cumulative[cursor-1];return mix(a,b,(at-cumulative[cursor-1])/span);});
 // A closed loop can place adjacent stations at the same point; retain a finite skin tangent.
 for(let i=1;i<c.bodyPath.length;i++)if(distance(c.bodyPath[i-1],c.bodyPath[i])<1e-6){c.bodyPath[i].x-=Math.cos(c.heading)*.001;c.bodyPath[i].y-=Math.sin(c.heading)*.001;}
 return c.bodyPath;
}
function distanceToHull(p,ship){
 const local=worldToLocal(ship,p);let nearest=Infinity;
 for(const polygon of hullGeometry(ship).polygons){let positive=false,negative=false;
  for(let i=0;i<polygon.length;i++){const a=polygon[i],b=polygon[(i+1)%polygon.length],dx=b.x-a.x,dy=b.y-a.y,cross=dx*(local.y-a.y)-dy*(local.x-a.x);positive ||=cross>1e-8;negative ||=cross< -1e-8;const t=clamp(((local.x-a.x)*dx+(local.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);nearest=Math.min(nearest,Math.hypot(local.x-a.x-t*dx,local.y-a.y-t*dy));}
  if(!positive||!negative)return 0;
 }
 return nearest;
}
export const landingDamage=(distance,maximum)=>distance>LEVIATHAN.radius?0:maximum*(1-.7*distance/LEVIATHAN.radius);
const inactive=c=>c.hp<=0||!(c.forcePrototype&&c.breach?.phase==='leaping')&&(['dead','secured','cargo','lost','exhausted',...(c.forcePrototype?['trapped']:[])].includes(c.state)||c.stamina<=c.maxStamina*.1);
/** Only the head receives a movement trajectory; body stations sample its bounded private history. */
export class LeviathanController extends Map{
 add(c,time=0){if(c.speciesId!=='sea-leviathan'||this.has(c.id))return;const state={trail:[],attack:null,nextLeapAt:time+8+(c.swimSeed??0)*2};this.set(c.id,state);c.serpentine=true;c.pathEpoch=(c.pathEpoch??0)+1;c.breach=null;c.attackAt=null;followHeadPath(c,state.trail);}
 cancel(c){const state=this.get(c.id);if(state)state.attack=null;c.breach=null;c.attackAt=null;}
 cleanup(creatures){const active=new Set(creatures.map(c=>c.id));for(const id of this.keys())if(!active.has(id))this.delete(id);for(const c of creatures)if(c.serpentine&&inactive(c))this.cancel(c);}
 close(creatures){for(const c of creatures)if(c.serpentine)this.cancel(c);}
 begin(c,ship,time,seaLevel,map=OCEAN){
  const state=this.get(c.id);if(!state||inactive(c)||ship.phase!=='sailing')return false;
  const landing={x:clamp(ship.x+clamp((ship.vx??0)*.6,-3,3),10,map.width-10),y:clamp(ship.y+clamp((ship.vy??0)*.6,-3,3),10,map.height-10)},d=Math.hypot(landing.x-c.x,landing.y-c.y),dx=d>.01?(landing.x-c.x)/d:Math.cos(c.heading),dy=d>.01?(landing.y-c.y)/d:Math.sin(c.heading),impactAt=time+LEVIATHAN.warning+LEVIATHAN.flight;
  landing.z=seaLevel(landing,impactAt);const launch={x:clamp(landing.x-dx*16,10,map.width-10),y:clamp(landing.y-dy*16,10,map.height-10),z:landing.z-LEVIATHAN.launchDepth};
  state.attack={started:time,from:point(c),launch,landing,dx,dy,impactAt,hit:false,hitActors:new Set()};c.breach={phase:'warning',started:time,impactAt,landing:{...landing},radius:LEVIATHAN.radius};c.attackAt=impactAt;c.attackPoint={x:landing.x,y:landing.y};return true;
 }
 step(c,{time,dt,ships,crew,seaLevel,damageShip,damageActor,knockbackActor,emit,map=OCEAN}){
  const state=this.get(c.id);if(!state)return;
  const previous=c.bodyPath;
  if(inactive(c)){this.cancel(c);state.nextLeapAt=Math.max(state.nextLeapAt,time+LEVIATHAN.cooldown);if(!['dead','cargo','lost'].includes(c.state)){stepVertical(c,speciesById(c.speciesId),time,dt);followHeadPath(c,state.trail);}return;}
  if(!state.attack&&time>=state.nextLeapAt){const ship=ships.filter(s=>s.phase==='sailing'&&Math.hypot(s.x-c.x,s.y-c.y)<LEVIATHAN.range).sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y)||a.id.localeCompare(b.id))[0];if(ship){this.begin(c,ship,time,seaLevel,map);emit('leviathan-warning',{creatureId:c.id,landing:{...c.breach.landing},impactAt:c.attackAt});}else state.nextLeapAt=time+1;}
  const attack=state.attack;
  if(attack){
   const age=time-attack.started;let position,velocity,phase;
   if(age<LEVIATHAN.warning){const t=clamp(age/LEVIATHAN.warning,0,1),f=t*t*(3-2*t),speed=6*t*(1-t)/LEVIATHAN.warning;position=mix(attack.from,attack.launch,f);velocity={x:(attack.launch.x-attack.from.x)*speed,y:(attack.launch.y-attack.from.y)*speed,z:(attack.launch.z-attack.from.z)*speed};phase='warning';}
   else if(age<LEVIATHAN.warning+LEVIATHAN.flight){const t=(age-LEVIATHAN.warning)/LEVIATHAN.flight;position=mix(attack.launch,attack.landing,t);position.z+=4*LEVIATHAN.arch*t*(1-t);velocity=flightVelocity(attack,t);phase='leaping';}
   else{({position,velocity}=recoveryPose(c,attack,age-LEVIATHAN.warning-LEVIATHAN.flight));phase='recovering';}
   Object.assign(c,position,{vx:velocity.x,vy:velocity.y,vz:velocity.z,heading:Math.atan2(attack.dy,attack.dx),turnRate:0});c.breach.phase=phase;
   if(time>=attack.impactAt&&!attack.hit){
    followHeadPath(c,state.trail);bodyContacts(c,previous,attack,{time,ships,crew,seaLevel,knockbackActor,emit});
    attack.hit=true;c.lastBreachImpact={...attack.landing,time:attack.impactAt,radius:LEVIATHAN.radius};c.attackAt=null;
    const vessels=ships.filter(s=>s.phase==='sailing').map(s=>({ship:s,damage:landingDamage(distanceToHull(attack.landing,s),LEVIATHAN.hullDamage)}));
    for(const a of crew.filter(a=>!a.dead&&!a.water)){const ship=ships.find(s=>s.team===a.team&&s.phase==='sailing');if(!ship)continue;const p=localToWorld(ship,a.local),damage=landingDamage(Math.hypot(p.x-attack.landing.x,p.y-attack.landing.y),LEVIATHAN.crewDamage);if(damage)damageActor(a,damage);}
    for(const {ship,damage}of vessels)if(damage)damageShip(ship,damage);emit('leviathan-impact',{creatureId:c.id,...c.lastBreachImpact});
   }
   if(age>=LEVIATHAN.warning+LEVIATHAN.flight+LEVIATHAN.recovery){state.attack=null;state.nextLeapAt=time+LEVIATHAN.cooldown;c.breach=null;c.attackAt=null;}
  }else stepVertical(c,speciesById(c.speciesId),time,dt);
  if(c.lastBreachImpact&&time-c.lastBreachImpact.time>2)c.lastBreachImpact=null;
  followHeadPath(c,state.trail);
  if(attack&&c.breach?.phase!=='warning')bodyContacts(c,previous,attack,{time,ships,crew,seaLevel,knockbackActor,emit});
 }
}

function bodyContacts(c,previous,attack,{time,ships,crew,seaLevel,knockbackActor,emit}){
 if(!knockbackActor)return;
 for(const actor of crew){
  if(actor.dead||actor.water||actor.krakenMotion||attack.hitActors.has(actor.id))continue;
  const ship=ships.find(s=>s.team===actor.team&&s.phase==='sailing');if(!ship)continue;
  const at=localToWorld(ship,actor.local),body=crewBody(actor),feet={...at,z:(actor.lookout?.height??deckElevation(actor.local,ship))+(actor.lift??0)+seaLevel(at,time)};
  const top={...feet,z:feet.z+body.height};let hit=false;
  for(let i=0;i<c.bodyPath.length-1&&!hit;i++){
   const a=c.bodyPath[i],b=c.bodyPath[i+1],oldA=previous?.[i]??a,oldB=previous?.[i+1]??b,radius=leviathanRadius(c,i)+body.radius;
   const steps=Math.min(32,Math.max(1,Math.ceil(Math.max(distance(oldA,a),distance(oldB,b))/(radius*.5))));
   for(let j=0;j<=steps;j++)if(sweepCapsule3D(feet,top,mix(oldA,a,j/steps),mix(oldB,b,j/steps),radius)!==null){hit=true;break;}
  }
  if(!hit)continue;
  attack.hitActors.add(actor.id);
  const dx=at.x-c.x,dy=at.y-c.y,length=Math.hypot(dx,dy),nx=length>.1?dx/length:attack.dx,ny=length>.1?dy/length:attack.dy;
  knockbackActor(actor,{x:nx*KNOCKBACK.strongImpulse,y:ny*KNOCKBACK.strongImpulse},1.2);
  emit('leviathan-body-hit',{creatureId:c.id,actorId:actor.id});
 }
}

export const leviathanRadius=(c,index)=>(c.length/28)*(index===0?2.5:2.2-1.5*index/(LEVIATHAN_BIND.length-2));
export function closestBodyPoint(c,p){
 let best=null;for(let index=0;index<c.bodyPath.length-1;index++){
  const a=c.bodyPath[index],b=c.bodyPath[index+1],dx=b.x-a.x,dy=b.y-a.y,t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1),at=mix(a,b,t),d=Math.hypot(p.x-at.x,p.y-at.y);
  if(!best||d<best.distance)best={index,t,point:at,distance:d,heading:Math.hypot(dx,dy)>.0001?Math.atan2(dy,dx):c.heading};
 }return best;
}
export function pathCableAnchor(c,p){const near=closestBodyPoint(c,p),dx=p.x-near.point.x,dy=p.y-near.point.y,cos=Math.cos(near.heading),sin=Math.sin(near.heading);return {index:near.index,t:near.t,x:dx*cos+dy*sin,y:-dx*sin+dy*cos};}
export function creatureAnchorPoint(c,anchor){
 if(!anchor.path||!c.bodyPath)return {...localToWorld(c,anchor),z:c.z};
 const {index,t,x,y}=anchor.path,a=c.bodyPath[index],b=c.bodyPath[index+1],center=mix(a,b,t),heading=Math.hypot(b.x-a.x,b.y-a.y)>.0001?Math.atan2(b.y-a.y,b.x-a.x):c.heading,cos=Math.cos(heading),sin=Math.sin(heading);
 return {x:center.x+x*cos-y*sin,y:center.y+x*sin+y*cos,z:center.z};
}

/** A following station advances along the stored path, rather than rotating rigidly around the head. */
export function creatureAnchorVelocity(c,anchor){
 if(!anchor.path||!c.bodyPath)return pointVelocity(c,creatureAnchorPoint(c,anchor));
 const a=c.bodyPath[anchor.path.index],b=c.bodyPath[anchor.path.index+1],d=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),speed=Math.hypot(c.vx,c.vy,c.vz);
 return {x:(a.x-b.x)/d*speed,y:(a.y-b.y)/d*speed};
}
