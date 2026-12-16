import {pathCableAnchor,creatureAnchorPoint,creatureAnchorVelocity} from './leviathan.mjs';
import {localToWorld,worldToLocal} from '../../naval/src/naval-core.mjs';
import {pointVelocity,addForceAtPoint} from '../../naval/src/rigid-body.mjs';
export const CABLES=Object.freeze({
  rope:{stiffness:420,damping:95,breakingForce:700,reelSpeed:1.8},
  chain:{stiffness:900,damping:150,breakingForce:1800,reelSpeed:1},
  'reinforced-rope':{stiffness:420,damping:95,breakingForce:1050,reelSpeed:1.8},
  'reinforced-chain':{stiffness:900,damping:150,breakingForce:2600,reelSpeed:1},
});
export const SPOOL_LIMIT=70;
export function cableAttachment(ship,target,cable){
 const a=localToWorld(ship,cable.mount),b=creatureAnchorPoint(target,cable.anchor);
 a.z=(cable.mount.z??0)+(ship.heave??0);b.z=(b.z??target.z??0)+(cable.anchor.z??0);
 return {a,b,distance:Math.hypot(b.x-a.x,b.y-a.y,cable.depthAware?b.z-a.z:0)};
}
export function cableOverload(cable,dt){
 const ratio=cable.tension/cable.breakingForce;
 if(!cable.depthAware)return ratio>1;
 cable.overload=Math.max(0,(cable.overload??0)+(ratio>1?dt:ratio<.9?-dt*2:0));
 return ratio>1.5||cable.overload>=.75-1e-8;
}
export function cableForce(distance,length,separationSpeed,material='rope'){
  const spec=CABLES[material];if(!spec)throw Error('Unknown cable material');
  return distance>length?Math.max(0,spec.stiffness*(distance-length)+spec.damping*separationSpeed):0;
}
export function makeCable(id,ship,target,mount,point,material,weaponId){
  const a=localToWorld(ship,mount),path=target.serpentine?pathCableAnchor(target,point):null;
  const baseZ=path?target.bodyPath[path.index].z+(target.bodyPath[path.index+1].z-target.bodyPath[path.index].z)*path.t:(target.z??0);
  return {id,shipId:ship.id,targetId:target.id,weaponId,mount:{...mount},anchor:{...worldToLocal(target,point),...(ship.forcePrototype?{z:(point.z??baseZ)-baseZ}:{}),...(path?{path}:{})},material,length:Math.hypot(point.x-a.x,point.y-a.y,ship.forcePrototype?(point.z??target.z??0)-(mount.z??0)-(ship.heave??0):0),...(ship.forcePrototype?{depthAware:true,overload:0}:{}),tension:0,breakingForce:CABLES[material].breakingForce,reeling:false,payingOut:false,tow:false,secureProgress:0};
}
/** All endpoints are sampled before either body moves. A broken cable contributes no force. */
export function stepCable(cable,ship,target,input,dt,loads,winchForce=1000){
  const spec=CABLES[cable.material],{a,b,distance}=cableAttachment(ship,target,cable);
  const dx=b.x-a.x,dy=b.y-a.y,dz=cable.depthAware?b.z-a.z:0,va=pointVelocity(ship,a),vb=creatureAnchorVelocity(target,cable.anchor);
  const separation=distance>1e-8?((vb.x-va.x)*dx+(vb.y-va.y)*dy+((target.vz??0)-(ship.heaveVelocity??0))*dz)/distance:0;
  cable.reeling=!cable.tow&&input.reel===true;cable.payingOut=!cable.tow&&input.payOut===true;
  if(cable.payingOut)cable.length=Math.min(SPOOL_LIMIT,cable.length+dt*5);
  else if(cable.reeling)cable.length=Math.max(.5,cable.length-dt*spec.reelSpeed*Math.max(0,1-cable.tension/winchForce));
  cable.tension=cableForce(distance,cable.length,separation,cable.material);
  cable.breakingForce=cable.netPower??spec.breakingForce;
  if(!cable.depthAware&&cable.tow&&target.stamina>0)cable.tension+=target.maxForce*(target.stamina/target.maxStamina)*.15;
  cable.integrity=Math.max(0,1-cable.tension/cable.breakingForce);
  if(input.cut||cableOverload(cable,dt))return false;
  if(distance>1e-8&&cable.tension>0){const force={x:dx/distance*cable.tension,y:dy/distance*cable.tension};addForceAtPoint(loads.get(ship.id),ship,force,a);addForceAtPoint(loads.get(target.id),target,{x:-force.x,y:-force.y},b);if(cable.depthAware){const load=loads.get(target.id);load.z=(load.z??0)-dz/distance*cable.tension;}}
  return true;
}
