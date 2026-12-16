import {GRAVITY,solveBallistic,clampAim,advanceBallistic} from './ballistics.mjs';
import {localToWorld,worldToLocal,createCaravelBlueprint,TUNING} from './naval-core.mjs';
import {deckContains,deckElevation} from './deck-geometry.mjs';
import {pointVelocity} from './rigid-body.mjs';
import {sampleOceanEffects} from './ocean-effects.mjs';
import {weaponGeometry,pitchedPoint} from './weapon-geometry.mjs';
import {MORTAR} from './weapon-profile.mjs';

const assemblies=new WeakMap();
export function weaponPiece(ship,weapon){
 let a=assemblies.get(ship);if(!a||a.revision!==ship.hardwareRevision){a={revision:ship.hardwareRevision,parts:createCaravelBlueprint(ship)};assemblies.set(ship,a);}return a.parts.find(p=>p.objectId===weapon.id);
}
export const seaHeight=(world,p,time=world.time)=>sampleOceanEffects(p,time,world.environment.effectsAt()).height;
export function waterHeight(world,p,time=world.time){const local=world.land?.waterLevel?.(p);return local!==null&&local!==undefined?local:world.land?.underground?.(p)?-Infinity:seaHeight(world,p,time);}
export function targetSurface(world,p){
 for(const ship of world.allShips??world.ships)if(ship.phase==='sailing'){
  const local=worldToLocal(ship,p);if(deckContains(local,ship))return deckElevation(local,ship)+seaHeight(world,ship);
 }
 return seaHeight(world,p);
}
export function muzzlePosition(ship,weapon,heading,pitch,heave=ship.heave??0){
 const piece=weaponPiece(ship,weapon),spec=weaponGeometry(piece.kind),p=pitchedPoint(spec.muzzle,spec.pivot,pitch-(spec.restPitch??0));
 const base=localToWorld(ship,weapon);return {x:base.x+(p.x*Math.cos(heading)-p.y*Math.sin(heading))/32,y:base.y+(p.x*Math.sin(heading)+p.y*Math.cos(heading))/32,z:piece.z+p.z/32+heave};
}
export function aimWeapon(world,ship,weapon,kind,input={},limit=kind==='mortar'?MORTAR.traverse:kind==='cannon'?.65:1.1,range=kind==='mortar'?MORTAR.range:kind==='cannon'?TUNING.cannonSpeed*2.65:42){
 const base=ship.heading+(weapon.rotation??(kind==='mortar'?0:(weapon.side==='port'?-1:1)*(kind==='cannon'?Math.PI/2:Math.PI/4)));
 const mount=localToWorld(ship,weapon),requested=Number.isFinite(input.aimX)&&Number.isFinite(input.aimY)?{x:input.aimX,y:input.aimY,z:input.aimZ}:weapon.aim?.requested??{x:mount.x+Math.cos(base)*range,y:mount.y+Math.sin(base)*range};
 const surface=p=>targetSurface(world,p),target=clampAim(mount,requested,base,limit,range,surface);
 let heading=base+(weapon.yaw??0),pitch=weapon.pitch??0,solution,origin;
 const heave=seaHeight(world,ship);
 for(let i=0;i<12;i++){
  origin=muzzlePosition(ship,weapon,heading,pitch,heave);solution=solveBallistic(origin,target,kind,pointVelocity(ship,origin));
  const delta=Math.atan2(Math.sin(solution.heading-base),Math.cos(solution.heading-base));
  heading=base+Math.max(-limit,Math.min(limit,delta));pitch=solution.pitch;
 }
 origin=muzzlePosition(ship,weapon,heading,pitch,heave);solution=solveBallistic(origin,target,kind,pointVelocity(ship,origin));
 // Compensation itself can exceed traverse on a fast, turning platform. Clamp
 // the relative barrel direction and expose where that achievable shot lands.
 const inherited=pointVelocity(ship,origin),velocity={vx:inherited.x+solution.speed*Math.cos(pitch)*Math.cos(heading),vy:inherited.y+solution.speed*Math.cos(pitch)*Math.sin(heading),vz:solution.velocity.vz};
 const landing=advanceBallistic({...origin,...velocity},solution.flightTime);
 weapon.yaw=heading-base;weapon.pitch=pitch;weapon.launchSpeed=solution.speed;
 weapon.aim={requested:{...requested},target:{x:landing.x,y:landing.y,z:landing.z},clamped:target.clamped||Math.hypot(landing.x-target.x,landing.y-target.y)>.02,origin,velocity,flightTime:solution.flightTime};
 return weapon.aim;
}
export function projectileLaunch(world,ship,weapon,kind,input,limit,range){
 const aim=aimWeapon(world,ship,weapon,kind,input,limit,range);
 return {...aim.origin,...aim.velocity,originX:aim.origin.x,originY:aim.origin.y,age:0,ttl:Math.min(12,Math.max(4,aim.flightTime+4)),gravity:GRAVITY};
}
export function trajectoryPoints(aim,count=32){return Array.from({length:count+1},(_,i)=>advanceBallistic({...aim.origin,...aim.velocity},aim.flightTime*i/count));}
