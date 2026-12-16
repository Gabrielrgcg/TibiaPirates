import {pointFloor,actorFloor} from '../naval/src/actor-floors.mjs';
import {BodyIndex,BodyMover,coincidentNormal,sweepBody} from '../naval/src/body-collision.mjs';
import {creatureCanStand} from './water.mjs';
import {reefCrab,shallowShore} from './reef-crabs.mjs';
import {LAND_BODY} from '../naval/src/land-world.mjs';
import {slideFlight} from '../naval/src/airborne.mjs';
import {shipTraversalHit} from '../naval/src/ship-traversal.mjs';
import {worldToLocal,localToWorld,shipObjects} from '../naval/src/naval-core.mjs';
import {deckContains,deckElevation} from '../naval/src/deck-geometry.mjs';
import {moveOnDeck,walkingSpeed} from '../naval/src/crew-movement.mjs';
import {seaHeight} from '../naval/src/weapon-ballistics.mjs';

const changed=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>1e-8;
export class WorldBodies{
 constructor(world){this.world=world;this.index=new BodyIndex();this.mover=new BodyMover(this.index,{constrain:(b,a,z)=>this.constrain(b,a,z),commit:(b,p)=>this.commit(b,p)});}
 begin(dt){
  this.world.land.beginMovementTick?.();
  this.dt=dt;this.budget=walkingSpeed(true,'adventurer')*dt;this.time=this.world.time;this.index.clear();this.mover.pushes=0;
  for(const n of this.world.content.npcs)this.add(n,'npc');
  for(const m of this.world.monsters.values())this.add(m,'monster');
  for(const a of this.world.crew)if(!a.dead&&!a.water)this.add(a,'player');
 }
 add(entity,kind){
  if(entity.dead||entity.water||entity.hp<=0||entity.ocean&&(entity.aboard||entity.crossing||!entity.vessel)){this.index.remove(entity.id);return null;}
  const old=this.index.bodies.get(entity.id),point=kind==='npc'?entity.point:kind==='monster'?{x:entity.x,y:entity.y,z:entity.z}:this.world.point(entity);
  const body=old??{id:entity.id,entity,kind,radius:LAND_BODY.radius,height:LAND_BODY.height,budget:this.budget};
  body.floor=kind==='player'?actorFloor(entity,point):pointFloor(kind==='monster'?entity:point);
  body.point={x:point.x,y:point.y,z:point.z};body.fixed=kind==='npc'||Boolean(entity.trainingDummy||entity.stationId||entity.lookout);this.index.set(body);return body;
 }
 monsters(){if(this.time!==this.world.time)this.begin(.2);else for(const m of this.world.monsters.values())this.add(m,'monster');}
 settledBlockers(actor,p){
  const body=this.index.bodies.get(actor.id);
  if(!body)return null;
  const neighbours=this.index.query(p,p,8).filter(other=>other.floor===body.floor&&other!==body&&(other.fixed||other.kind==='player'&&!other.entity.pendingAction&&!other.entity.moving)&&Math.abs(other.point.z-p.z)<body.height);
  if(!neighbours.length)return null;
  return (from,to)=>neighbours.some(other=>sweepBody(body,other,from,to));
 }
 approachDirection(actor,p,goal,dt){
  const plan=actor.intentPlan,dx=goal.x-p.x,dy=goal.y-p.y,len=Math.hypot(dx,dy),speed=Math.min(1,len/(dt*3));
  if(!len)return {moveX:0,moveY:0};
  const x=dx/len,y=dy/len,body=this.index.bodies.get(actor.id);
  const steer=(nx,ny)=>({moveX:nx*speed,moveY:ny*speed});
  const ahead=Math.min(.65,len);
  const clear=(nx,ny)=>!this.index.first(body,p,{x:p.x+nx*ahead,y:p.y+ny*ahead,z:p.z});
  if(!body||clear(x,y)){plan.blockedAt=null;return steer(x,y);}
  plan.blockedAt??=this.world.time;
  const side=plan.side??1;
  for(const angle of [Math.PI/6,Math.PI/3,Math.PI/2]){
   for(const turn of [side,-side]){
    const c=Math.cos(angle),s=turn*Math.sin(angle),nx=x*c-y*s,ny=x*s+y*c;
    if(clear(nx,ny)){plan.side=turn;return steer(nx,ny);}
   }
  }
  return steer(x,y);
 }
 constrain(body,from,to){
  if(body.fixed)return from;
  const w=this.world,a=body.entity,dx=to.x-from.x,dy=to.y-from.y,distance=Math.hypot(dx,dy);if(distance<1e-9&&!a.flight)return from;
  if(body.kind==='monster'||a.terrainSupport){
   const p={...from,floor:body.kind==='monster'?pointFloor(a):a.groundSurface?.floor};
   const r=w.land.move(p,{x:dx/distance,y:dy/distance},1,distance);
   if(body.kind==='monster'&&a.type===reefCrab.id&&!shallowShore(r.support,w.environment.effects.seaLevel))return from;
   return r.support&&(body.kind!=='monster'||r.support.floor===pointFloor(a)&&creatureCanStand(w,r.support))&&!r.loading&&Math.abs(r.point.z-from.z)<=LAND_BODY.step+1e-6?{...r.point,floor:r.support.floor}:from;
  }
  if(a.flight){
   const p=slideFlight(from,{...to,vx:0,vy:0,vz:0},(start,end)=>{
    let first=w.land.sweep({...start,floor:a.groundSurface?.floor},end);
    for(const s of w.ships){const hit=shipTraversalHit(w,s,start,end,body);if(hit&&(!first||hit.t<first.t))first=hit;}
    return first?{...first,stop:first.kind==='loading'}:null;
   });return {x:p.x,y:p.y,z:p.z};
  }
  const ship=w.heroRuntime.support(a);if(!ship||ship.phase!=='sailing')return from;
  const local={...worldToLocal(ship,from),z:(a.supportLocal??a.local).z},goal=worldToLocal(ship,to),x=goal.x-local.x,y=goal.y-local.y;
  const r=moveOnDeck(local,shipObjects(ship),x/distance,y/distance,distance/walkingSpeed(false,a.heroId),false,a.heroId,ship);
  return deckContains(r.local,ship)?{...localToWorld(ship,r.local),z:seaHeight(w,ship)+deckElevation(r.local,ship)}:from;
 }
 commit(body,p){
  const w=this.world,a=body.entity;if(body.kind==='npc')return;
  if(body.kind==='monster'){Object.assign(a,{x:p.x,y:p.y,z:p.z,floor:p.floor??a.floor});return;}
  const current=w.point(a);if(!changed(current,p))return;
  if(a.flight)Object.assign(a.flight,p);
  else if(a.terrainSupport){const support=w.land.support({...p,floor:p.floor??a.groundSurface?.floor});if(support){p={x:p.x,y:p.y,z:support.z};a.terrainSupport=support.id;a.groundSurface={id:support.id,floor:support.floor};}}
  else{const ship=w.heroRuntime.support(a),q={...worldToLocal(ship,p),z:p.z-seaHeight(w,ship)};if(a.supportLocal)a.supportLocal=q;else a.local=q;}
  w.heroRuntime.sync(a,p);
 }
 resolve(entity,start,end){
  if(entity.dead||entity.water||entity.hp<=0){this.index.remove(entity.id);return;}
  const kind=this.world.monsters.get(entity.id)===entity?'monster':'player',body=this.index.bodies.get(entity.id)??this.add(entity,kind);if(!body)return;
  body.floor=kind==='monster'?pointFloor(entity):actorFloor(entity,end);
  body.fixed=Boolean(entity.trainingDummy||entity.stationId||entity.lookout);
  if(changed(start,end)||changed(body.point,start))this.mover.move(body,start,end,{validated:true});
  // A reconnect can start inside several bodies. Resolve their combined pressure
  // once within the same terrain, collision and per-tick displacement limits.
  if(!body.fixed&&body.budget>1e-8){
   let x=0,y=0;const overlapping=new Set();
   for(const other of this.index.query(body.point,body.point,body.radius)){
    if(other.floor!==body.floor||other===body||other.entity.dead||other.entity.hp<=0||body.point.z+body.height<=other.point.z||body.point.z>=other.point.z+other.height)continue;
    const dx=body.point.x-other.point.x,dy=body.point.y-other.point.y,d=Math.hypot(dx,dy),overlap=body.radius+other.radius-d;
    if(overlap<=1e-7)continue;
    if(!other.fixed)overlapping.add(other.id);
    const normal=d>1e-8?{x:dx/d,y:dy/d}:coincidentNormal(body.id,other.id);
    x+=normal.x*(overlap+LAND_BODY.skin);y+=normal.y*(overlap+LAND_BODY.skin);
   }
   const d=Math.hypot(x,y);
   if(d>1e-8){
    const scale=Math.min(1,body.budget/d),before={...body.point};
    // Existing mobile overlaps share the correction across their own turns.
    // New contacts and fixed bodies still block the full swept path.
    this.mover.move(body,before,{...before,x:before.x+x*scale,y:before.y+y*scale},{ancestors:overlapping,push:false});
    body.budget=Math.max(0,body.budget-Math.hypot(body.point.x-before.x,body.point.y-before.y));
   }
  }
  if(kind==='player'&&!entity.flight){
   const p=this.world.point(entity),dx=p.x-start.x,dy=p.y-start.y,distance=Math.hypot(dx,dy,String(entity.terrainSupport).startsWith('ladder:')?p.z-start.z:0);
   entity.moving=entity.moving&&distance>LAND_BODY.skin*2;entity.running=entity.running&&entity.moving;entity.moveSpeed=entity.moving?distance/this.dt:0;entity.moveVelocity={x:dx/this.dt,y:dy/this.dt};
  }
 }
}
