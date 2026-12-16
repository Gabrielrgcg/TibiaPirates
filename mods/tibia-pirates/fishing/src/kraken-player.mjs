import {beginRagdoll} from '../../naval/src/crew-aftermath.mjs';
import {initializeComponents,componentHits,componentCentre,damageWorldPoint,damageComponent,componentOperational} from '../../naval/src/component-damage.mjs';
import {createCaravelBlueprint,worldToLocal,localToWorld,segmentHullHit} from '../../naval/src/naval-core.mjs';
import {deckContains,deckElevation} from '../../naval/src/deck-geometry.mjs';
import {sampleOceanEffects} from '../../naval/src/ocean-effects.mjs';
import {emitWaterSplash} from '../../naval/src/water-splash.mjs';
export const KRAKEN_PLAYER=Object.freeze({minHold:3,maxHold:10,speed:45,seaSpeed:55,gravity:9.81,radius:.35,height:1.1,maxCollisions:2,maxBounces:4,bounce:.55,skipRetention:.9,maxFlight:8});
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),shipsFor=w=>w.allShips??w.ships;
export function krakenRandom(e,arm,salt){let n=2166136261;for(const c of `${e.seed??0}:${e.id}:${arm.index}:${arm.grabSerial??0}:${salt}`)n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0)/4294967296;}
const sea=(w,p)=>sampleOceanEffects(p,w.time,w.environment.effectsAt()).height;
export function ensureThrowComponents(world,ship){if(!ship.components||ship.damageLayoutRevision!==ship.hardwareRevision)initializeComponents(ship,createCaravelBlueprint(ship));}
const ignoreRole=new Set(['hull','anchor-cable','anchor-body','oar','rowlock','ladder','platform']);
function shipPlan(world,arm,ship,first,second){
 const a=componentCentre(ship,first),b=componentCentre(ship,second),length=Math.hypot(b.x-a.x,b.y-a.y);if(length<.8)return null;
 const floor=Math.max(deckElevation(a,ship),deckElevation(b,ship)),low=Math.max(floor+.15,first.z+first.minZ-KRAKEN_PLAYER.height+.1,second.z+second.minZ-KRAKEN_PLAYER.height+.1),high=Math.min(first.z+first.maxZ,second.z+second.maxZ);
 if(high<low)return null;const z=(low+high)/2+sea(world,ship),speed=KRAKEN_PLAYER.speed;
 for(const runway of [8,5,12,3,16]){
  const t1=runway/speed,t2=(runway+length)/speed;
  const future=t=>({...ship,x:ship.x+ship.vx*t,y:ship.y+ship.vy*t,heading:ship.heading+(ship.turnRate??0)*t}),p=damageWorldPoint(future(t1),a),q=damageWorldPoint(future(t2),b),d=Math.hypot(q.x-p.x,q.y-p.y),dx=(q.x-p.x)/d,dy=(q.y-p.y)/d;
  const vz=KRAKEN_PLAYER.gravity*(t1+t2)/2,release={x:p.x-dx*runway,y:p.y-dy*runway,z:z-vz*t1+KRAKEN_PLAYER.gravity*t1*t1/2};
  if(release.z<.6||Math.hypot(release.x-arm.x,release.y-arm.y,release.z-(arm.z??0))>(arm.reach??22)*.96||deckContains(worldToLocal(ship,release),ship))continue;
  return {mode:'ship',shipId:ship.id,targets:[first.objectId,second.objectId],componentIds:[first.id,second.id],release,velocity:{x:dx*speed,y:dy*speed,z:vz}};
 }return null;
}
export function refreshKrakenThrow(world,e,arm,plan){
 if(plan.mode!=='ship')return plan;const ship=shipsFor(world).find(s=>s.id===plan.shipId&&s.phase==='sailing');if(!ship)return null;
 const parts=plan.componentIds.map(id=>ship.components.find(c=>c.id===id&&!c.destroyed));return parts.every(Boolean)?shipPlan(world,arm,ship,...parts):null;
}
export function planKrakenThrow(world,e,arm,forced=null){
 let plan=null;const mode=forced??(krakenRandom(e,arm,'target')<.5?'ship':'sea');
 if(mode==='ship')for(const ship of shipsFor(world).filter(s=>s.phase==='sailing')){
  ensureThrowComponents(world,ship);const byObject=new Map();
  for(const c of ship.components)if(!c.destroyed&&!ignoreRole.has(c.role)&&Number.isFinite(c.maxZ)&&componentOperational(ship,c.objectId,c.role)&&(!byObject.has(c.objectId)||!c.parent))byObject.set(c.objectId,c);
  const parts=[...byObject.values()].sort((a,b)=>Number(Boolean(a.parent))-Number(Boolean(b.parent))||a.id.localeCompare(b.id)).slice(0,12);
  for(const a of parts){for(const b of parts){if(a===b)continue;plan=shipPlan(world,arm,ship,a,b);if(plan)break;}if(plan)break;}if(plan)break;
 }
 if(!plan){
  const reach=(arm.reach??22)*.82,angle0=krakenRandom(e,arm,'sea-direction')*Math.PI*2,map=world.map;let chosen;
  for(let i=0;i<32;i++){const angle=angle0+i*2.399963,dx=Math.cos(angle),dy=Math.sin(angle),release={x:arm.x+dx*reach,y:arm.y+dy*reach,z:Math.max(2.5,(arm.z??0)+2)},end={x:release.x+dx*150,y:release.y+dy*150};
   if(release.x<2||release.y<2||release.x>map.width-2||release.y>map.height-2||end.x<2||end.y<2||end.x>map.width-2||end.y>map.height-2)continue;
   if(shipsFor(world).some(s=>s.phase==='sailing'&&segmentHullHit(release,end,s)!==null))continue;chosen={release,dx,dy};break;
  }
  if(!chosen){const angle=Math.atan2(map.height/2-arm.y,map.width/2-arm.x),dx=Math.cos(angle),dy=Math.sin(angle);chosen={release:{x:arm.x+dx*reach,y:arm.y+dy*reach,z:2.5},dx,dy};}
  plan={mode:'sea',release:chosen.release,velocity:{x:chosen.dx*KRAKEN_PLAYER.seaSpeed,y:chosen.dy*KRAKEN_PLAYER.seaSpeed,z:3}};
 }
 return {...plan,angularVelocity:(krakenRandom(e,arm,'spin-sign')<.5?-1:1)*(6+krakenRandom(e,arm,'spin-speed')*10)};
}
/** Server-owned world-space actors; hit sets stay private, while snapshots carry only motion scalars. */
export class KrakenPlayerThrows{
 constructor(world,{canDamageShip=()=>true}={}){this.world=world;this.canDamageShip=canDamageShip;this.records=new Map();}
 carry(actor,arm){this.world.releaseActor(actor);actor.krakenMotion={kind:'carried',id:arm.id+':'+(arm.grabSerial??0),armId:arm.id,...arm.tip,vx:0,vy:0,vz:0,angle:0,angularVelocity:0,collisions:0,bounces:0};actor.lift=0;beginRagdoll(this.world,actor,actor.krakenMotion);}
 launch(actor,arm,plan){
  this.world.releaseActor(actor);const old=actor.krakenMotion;actor.krakenMotion={kind:'thrown',id:old?.id??arm.id+':'+(arm.grabSerial??0),mode:plan.mode,...arm.tip,vx:plan.velocity.x,vy:plan.velocity.y,vz:plan.velocity.z,angle:old?.angle??0,angularVelocity:plan.angularVelocity??0,collisions:0,bounces:0,age:0};
  beginRagdoll(this.world,actor,actor.krakenMotion);this.records.set(actor.id,{time:this.world.time,hitObjects:new Set()});this.world.emit('kraken-player-thrown',{actorId:actor.id,mode:plan.mode});
 }
 drop(actor){const m=actor.krakenMotion;if(!m)return;this.launch(actor,{id:m.id,tip:{x:m.x,y:m.y,z:m.z}},{mode:'drop',velocity:{x:0,y:0,z:0},angularVelocity:0});}
 settle(actor,ship=null){
  const m=actor.krakenMotion;if(!m)return;actor.krakenMotion=null;this.records.delete(actor.id);
  if(ship&&!actor.dead){actor.ragdoll=null;actor.local=worldToLocal(ship,m);actor.lift=0;actor.walking=true;actor.destination=null;return;}
  actor.water={x:clamp(m.x,2,this.world.map.width-2),y:clamp(m.y,2,this.world.map.height-2),vx:m.vx,vy:m.vy,angle:m.angle};this.world.killActor(actor,'overboard','kraken');
 }
 close(){for(const a of this.world.crew)if(a.krakenMotion)this.settle(a);this.records.clear();}
 step(dt){
  const w=this.world,ships=shipsFor(w);
  for(const actor of w.crew){let m=actor.krakenMotion;if(!m)continue;
   if(m.kind==='carried'){
    const arm=w.krakens.arm(m.armId);if(actor.dead||actor.disconnected||!arm||!['carrying','whipping'].includes(arm.state)||arm.target?.actorId!==actor.id){this.drop(actor);m=actor.krakenMotion;}else{Object.assign(m,arm.tip);continue;}
   }
   if(actor.disconnected){this.settle(actor);continue;}
   const record=this.records.get(actor.id);if(!record){this.settle(actor);continue;}let remaining=Math.min(.1,Math.max(0,w.time-record.time));record.time=w.time;
   while(remaining>1e-8&&actor.krakenMotion){const h=Math.min(1/120,remaining);remaining-=h;m=actor.krakenMotion;
    const start={x:m.x,y:m.y,z:m.z},end={x:m.x+m.vx*h,y:m.y+m.vy*h,z:m.z+m.vz*h-KRAKEN_PLAYER.gravity*h*h/2};
    if(m.collisions<KRAKEN_PLAYER.maxCollisions&&m.mode!=='drop'){
     const hits=[];for(const ship of ships)if(ship.phase==='sailing'&&this.canDamageShip(actor,ship)){ensureThrowComponents(w,ship);for(const hit of componentHits(w,ship,start,end,KRAKEN_PLAYER.radius,KRAKEN_PLAYER.height))if(!ignoreRole.has(hit.component.role))hits.push(hit);}
     hits.sort((a,b)=>a.entry-b.entry||a.id.localeCompare(b.id));
     for(const hit of hits){if(m.collisions>=2)break;const c=hit.component,key=hit.ship.id+':'+c.objectId;if(record.hitObjects.has(key)||c.destroyed)continue;
      const z0=start.z+m.vz*h*hit.entry-KRAKEN_PLAYER.gravity*(h*hit.entry)**2/2,z1=start.z+m.vz*h*hit.exit-KRAKEN_PLAYER.gravity*(h*hit.exit)**2/2,level=sea(w,hit.ship);
      if(Math.min(z0,z1)>c.z+c.maxZ+level+.2||Math.max(z0,z1)+KRAKEN_PLAYER.height<c.z+c.minZ+level-.2)continue;
      record.hitObjects.add(key);const direction={x:m.vx/Math.hypot(m.vx,m.vy),y:m.vy/Math.hypot(m.vx,m.vy)};
      damageComponent(w,hit.ship,c.id,c.maxHp+1,'kraken',{x:start.x+(end.x-start.x)*hit.entry,y:start.y+(end.y-start.y)*hit.entry},direction);m.collisions++;m.vx*=.84;m.vy*=.84;w.emit('kraken-player-impact',{actorId:actor.id,shipId:hit.ship.id,objectId:c.objectId,collisions:m.collisions});
     }
    }
    Object.assign(m,end);m.vz-=KRAKEN_PLAYER.gravity*h;m.angle+=m.angularVelocity*h;m.age+=h;
    const deck=ships.find(s=>s.team===actor.team&&s.phase==='sailing'&&deckContains(worldToLocal(s,m),s));
    if(deck&&(m.mode==='drop'||m.collisions>=2)&&m.vz<0){const height=deckElevation(worldToLocal(deck,m),deck)+sea(w,deck);if(m.z<=height&&start.z>=height-.1){m.z=height;this.settle(actor,deck);break;}if(m.collisions>=2){m.vx*=Math.exp(-h*8);m.vy*=Math.exp(-h*8);}}
    const surface=sea(w,m);if(m.z<=surface&&m.vz<0){emitWaterSplash(w,{x:m.x,y:m.y,z:surface},m,actor.team);m.z=surface+.015;if(m.mode!=='drop'&&m.bounces<KRAKEN_PLAYER.maxBounces&&Math.hypot(m.vx,m.vy)>12){m.vz=-m.vz*KRAKEN_PLAYER.bounce;m.vx*=KRAKEN_PLAYER.skipRetention;m.vy*=KRAKEN_PLAYER.skipRetention;m.bounces++;w.emit('kraken-water-skip',{actorId:actor.id,bounces:m.bounces});}else{this.settle(actor);break;}}
    if(m.age>KRAKEN_PLAYER.maxFlight||m.x<2||m.y<2||m.x>w.map.width-2||m.y>w.map.height-2){this.settle(actor);break;}
   }
  }
 }
}
