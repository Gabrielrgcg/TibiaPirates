import {LAND_BODY} from '../naval/src/land-world.mjs';
import {LAND_SURFACE_FLOOR,LAND_SLAB_THICKNESS} from '../naval/src/land-surfaces.mjs';
import {seaHeight} from '../naval/src/weapon-ballistics.mjs';
import {locomotionFacing,walkingSpeed} from '../naval/src/crew-movement.mjs';
import {shipTraversalHit} from '../naval/src/ship-traversal.mjs';
import {nearbyOpenings} from '../naval/src/floor-visibility.mjs';

export {WORLD_OCEAN_RISE as OCEAN_RISE} from '../naval/src/ocean-depth.mjs';
const SWIM_DEPTH=1;
const SWIM_IMMERSION=.85;

// Multiple swimmers and snapshot viewers can occupy distant sectors on the same tick.
export function worldOpenings(world,point){
 const key=Math.floor(point.x/16)+':'+Math.floor(point.y/16);
 const areas=world.openingAreas??=new Map();
 if(!areas.has(key)){
  if(areas.size>=128)areas.delete(areas.keys().next().value);
  areas.set(key,{});
 }
 return nearbyOpenings(world.land,point,areas.get(key));
}

function openWaterPassage(world,point){
 return worldOpenings(world,point).some(([x,y,w,h])=>point.x>=x&&point.x<x+w&&point.y>=y&&point.y<y+h);
}

// Use still water for footing so a ripple cannot switch a stationary player between gaits.
export function worldWater(world,point,floor){
 let plane=world.land.waterPlane(point);
 if(floor>LAND_SURFACE_FLOOR&&plane?.[5]!==floor){
  plane=world.land.waterPlane({...point,z:point.z+SWIM_DEPTH});
 }
 if(plane&&plane[5]>LAND_SURFACE_FLOOR&&(floor===undefined||plane[5]===floor)){
  return {level:plane[4],surfaceZ:plane[4],floor:plane[5]};
 }
 if(floor>LAND_SURFACE_FLOOR)return null;
 if(!plane||plane[5]!==LAND_SURFACE_FLOOR){
  if(floor===undefined&&world.land.underground(point))return null;
  if(openWaterPassage(world,point))return null;
 }
 return {level:world.environment.effects.seaLevel,surfaceZ:seaHeight(world,point),floor:LAND_SURFACE_FLOOR};
}

export function checkWaterFooting(world,a,p,support,sourceFloor){
 const floor=support?.floor??sourceFloor;
 if(floor<=LAND_SURFACE_FLOOR&&p.z>world.environment.effects.seaLevel)return false;
 const water=worldWater(world,p,floor);
 if(!water||(support?water.level-support.z<SWIM_DEPTH:p.z>water.surfaceZ))return false;
 enterWorldWater(world,a,p,water);return true;
}

export function creatureCanStand(world,support){
 return Boolean(support&&(!support.shore||support.floor!==LAND_SURFACE_FLOOR||world.environment.effects.seaLevel-support.z<SWIM_DEPTH));
}

function footing(world,p,water){
 const support=world.land.support({...p,z:water.level,floor:water.floor},{rise:LAND_BODY.step,drop:SWIM_DEPTH});
 return support?.floor===water.floor&&water.level-support.z<SWIM_DEPTH&&world.land.clearance({...p,z:support.z,floor:support.floor})?support:null;
}

// Water contact can occur inside a bank facet at a seam. Recover only the
// walkable shore at these coordinates, within the swimmer's occupied height.
function embeddedBank(land,p,water){
 const point={x:p.x,y:p.y,z:water.level,floor:water.floor};
 const bank=land.support(point,{rise:LAND_BODY.height-SWIM_IMMERSION,drop:0});
 if(!bank?.shore||bank.floor!==water.floor||!land.clearance({...point,z:bank.z}))return null;
 const feet=water.level-SWIM_IMMERSION;
 return land.clearance({...point,z:feet},bank.z-LAND_SLAB_THICKNESS-feet-LAND_BODY.skin)?bank:null;
}

// water.z is the swimmer's reference height. The feet are below it even at the surface.
const DIVE_SPEED=1.7;
const FIN_CLEARANCE=.08;

function lowestSwimHeight(world,p){
 if(openWaterPassage(world,p))return null;
 const hit=world.land.ray(p,{...p,z:-40});
 return hit&&hit.kind!=='loading'&&hit.normal.z>0?hit.point.z+SWIM_IMMERSION+FIN_CLEARANCE:null;
}

export function swimPathClear(world,from,to){
 const start={...from,z:from.z-SWIM_IMMERSION},end={...to,z:to.z-SWIM_IMMERSION};
 return world.land.clearance(end)&&!world.land.sweep(start,end)&&
  !world.ships.some(ship=>ship.phase==='sailing'&&shipTraversalHit(world,ship,start,end,LAND_BODY));
}

function swimHeight(world,body,water,change){
 const p={x:body.x,y:body.y,z:body.z,floor:body.floor};
 const bed=lowestSwimHeight(world,p);
 if(bed===null&&change<0)return;
 const low=bed??body.z;
 const z=Math.min(water.surfaceZ,Math.max(low,body.z+change));
 if(z!==body.z&&!swimPathClear(world,p,{...p,z}))return;
 body.z=z;body.diving=z<water.surfaceZ-.001;body.onSeabed=body.diving&&bed!==null&&z<=bed+.001;
}

function stand(world,a,p,support){
 a.water=null;a.walking=true;a.terrainSupport=support.id;a.groundSurface={id:support.id,floor:support.floor};
 world.heroRuntime.sync(a,{x:p.x,y:p.y,z:support.z});
}

export function enterWorldWater(world,a,p,water,resumeDive=false){
 if(!water||a.dead)return;
 const held=a.input;
 world.releaseActor(a);a.input=held;
 a.flight=a.supportLocal=a.supportShipId=a.activeShipId=a.terrainSupport=a.groundSurface=null;
 a.team=a.id;a.jump=null;a.lift=0;a.knockback={x:0,y:0};
 const support=footing(world,p,water)??embeddedBank(world.land,p,water);
 if(support)stand(world,a,p,support);
 else{
  a.water={swimming:true,x:p.x,y:p.y,z:water.surfaceZ,surfaceZ:water.surfaceZ,floor:water.floor,vx:0,vy:0};
  if(resumeDive&&water.floor===LAND_SURFACE_FLOOR&&p.z<water.surfaceZ)swimHeight(world,a.water,water,p.z-water.surfaceZ);
  world.heroRuntime.sync(a,a.water);
 }
}

export function swimWorld(world,a,input,dt){
 const body=a.water,{floor}=body;
 const direction={x:input.moveX??0,y:input.moveY??0},length=Math.max(1,Math.hypot(direction.x,direction.y));
 const speed=walkingSpeed(false,a.heroId)*(a.locomotionMultiplier??1),before={x:body.x,y:body.y};
 const vertical=Number(input.jump===true)-Number(input.dive===true);
 if(floor===LAND_SURFACE_FLOOR&&vertical!==0&&(body.diving||vertical<0)){
  const water=worldWater(world,body,floor);
  if(water){body.surfaceZ=water.surfaceZ;swimHeight(world,body,water,vertical*DIVE_SPEED*dt);}
 }
 for(const axis of ['x','y']){
  if(!direction[axis])continue;
  const target={x:body.x,y:body.y,z:body.surfaceZ,floor};target[axis]+=direction[axis]/length*speed*dt;
  if(target[axis]<LAND_BODY.radius||target[axis]>world.map[axis==='x'?'width':'height']-LAND_BODY.radius)continue;
  const water=worldWater(world,target,floor);
  if(body.diving){
   if(!water)continue;
   const from={x:body.x,y:body.y,z:body.z,floor};
   const bed=lowestSwimHeight(world,{...target,z:body.z});
   if(bed===null)continue;
   target.z=body.onSeabed&&body.z-bed<=LAND_BODY.step?bed:Math.max(body.z,bed);
   if(target.z-body.z>LAND_BODY.step||!swimPathClear(world,from,target))continue;
   body[axis]=target[axis];body.z=target.z;body.onSeabed=target.z<=bed+.001;
   if(target.z>=water.surfaceZ){const shore=footing(world,target,water);if(shore){stand(world,a,target,shore);break;}body.diving=false;body.onSeabed=false;}
   continue;
  }
  const start={x:body.x,y:body.y,z:body.surfaceZ,floor};
  const support=footing(world,target,water??{level:body.surfaceZ,floor});
  if(!support&&(!water||!world.land.clearance({...target,z:water.level-SWIM_IMMERSION})))continue;
  if(world.land.sweep(start,target)||world.ships.some(ship=>ship.phase==='sailing'&&shipTraversalHit(world,ship,start,target,LAND_BODY)))continue;
  body[axis]=target[axis];
  if(support){stand(world,a,target,support);break;}
 }
 if(a.water){
  const water=worldWater(world,body,floor);
  if(water){
   body.surfaceZ=water.surfaceZ;
   if(body.z>=body.surfaceZ&&body.diving){body.diving=false;body.onSeabed=false;}
   if(!body.diving)body.z=body.surfaceZ;
  }
  world.heroRuntime.sync(a,body);
 }
 const p=world.point(a);a.moveVelocity={x:(p.x-before.x)/dt,y:(p.y-before.y)/dt};
 a.moving=Math.hypot(p.x-before.x,p.y-before.y)>.0002;a.running=false;
 a.facing=locomotionFacing(a,p,direction,input,world.time);
}
