import {KRAKEN_PLAYER,krakenRandom} from './kraken-player.mjs';
import {solveChain,localPoint,RIG_REACH} from './chain-solver.mjs';
import {tentacleRadius,tentacleSkeleton,TENTACLE_CLIPS} from './tentacle-animation.mjs';
import {KRAKEN_ENCOUNTER} from './kraken-config.mjs';
import {prepareCapsule3D,sweepPreparedCapsule3D} from '../../naval/src/ballistics.mjs';
import {localToWorld} from '../../naval/src/naval-core.mjs';
import {deckElevation} from '../../naval/src/deck-geometry.mjs';

export const LINKED_KRAKEN=Object.freeze({arms:8,reach:22,rootRadius:2.6,tipSpeed:16,warning:KRAKEN_ENCOUNTER.warning,hold:3,cooldown:4,regrow:8,holdForce:1200,headLength:10,headWidth:7});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
const idleTips=new Map(),IDLE_SAMPLES=30;
function idleEndpoint(variant,time){
 let tips=idleTips.get(variant);if(!tips){tips=Array.from({length:IDLE_SAMPLES},(_,i)=>tentacleSkeleton(variant,'idle',i*TENTACLE_CLIPS.idle.duration/IDLE_SAMPLES).at(-1));idleTips.set(variant,tips);}
 const phase=(time%TENTACLE_CLIPS.idle.duration)/TENTACLE_CLIPS.idle.duration*IDLE_SAMPLES,index=Math.floor(phase),f=phase-index,a=tips[index],b=tips[(index+1)%tips.length];
 return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f};
}
export const linkedArmRoot=(e,arm)=>localPoint({x:e.x,y:e.y,z:e.z??0,heading:e.heading},{x:Math.cos(arm.index*Math.PI/4)*LINKED_KRAKEN.rootRadius,y:Math.sin(arm.index*Math.PI/4)*LINKED_KRAKEN.rootRadius,z:.9});
export const tentacleRoot=(e,arm)=>arm.rigged?linkedArmRoot(e,arm):{x:arm.x,y:arm.y,z:arm.z??0};
export function idleTentacleTip(e,arm,time){if(!arm.rigged){const p=idleEndpoint(arm.variant,Math.max(0,time-arm.bornAt)),scale=arm.reach/RIG_REACH,c=Math.cos(arm.heading),s=Math.sin(arm.heading);return {x:arm.x+(p.x*c-p.y*s)*scale,y:arm.y+(p.x*s+p.y*c)*scale,z:p.z*scale};}const root=linkedArmRoot(e,arm),angle=e.heading+arm.index*Math.PI/4+Math.sin(time*.55+arm.index)*.2;return {x:root.x+Math.cos(angle)*15,y:root.y+Math.sin(angle)*15,z:root.z+3+Math.sin(time+arm.index)*1.2};}
export function createLinkedArms(e,time){return Array.from({length:LINKED_KRAKEN.arms},(_,index)=>{
  const arm={id:e.id+'-linked-'+index,creatureId:e.creatureId,kind:'tentacle',name:'Linked tentacle '+(index+1),rigged:true,index,reach:LINKED_KRAKEN.reach,grabSerial:0,variant:'spiral',hp:KRAKEN_ENCOUNTER.armHp,maxHp:KRAKEN_ENCOUNTER.armHp,state:'roaming',target:null,bornAt:time,retractedAt:null,attack:null,nextGrabAt:time+2+index*.55,holdUntil:0,regrowAt:null};
  Object.assign(arm,linkedArmRoot(e,arm));arm.tip=idleTentacleTip(e,arm,time);return arm;
});}
export function linkedTargetPoint(target,ships,crew){
  const ship=ships.find(s=>s.id===target?.shipId&&s.phase==='sailing');if(!ship)return null;
  if(target.kind==='ship'){const p=localToWorld(ship,target.local);return {...p,z:.9};}
  const actor=crew.find(a=>a.id===target.actorId&&a.team===ship.team&&!a.dead&&!a.water&&!a.lookout&&!a.disconnected&&!a.krakenMotion);
  if(!actor)return null;return {...localToWorld(ship,actor.local),z:deckElevation(actor.local,ship)+.55};
}
function release(arm,time,reason){arm.target=null;arm.grabTurn=false;arm.nextWarningAt=time+1;arm.returnUntil=time+.9;arm.state=arm.hp>0?'roaming':'retracting';arm.holdUntil=0;arm.holdLocal=null;arm.shipOrigin=null;arm.nextGrabAt=time+LINKED_KRAKEN.cooldown;arm.releaseReason=reason;}
export function releaseLinkedArm(arm,time,reason='arm-defeated'){release(arm,time,reason);if(!arm.hp){arm.retractedAt=time;arm.regrowAt=arm.rigged?time+LINKED_KRAKEN.regrow:null;}}
function chooseTarget(e,arm,ships,crew){
  const root=tentacleRoot(e,arm),reserved=new Set(e.arms.filter(a=>a!==arm&&a.target?.actorId).map(a=>a.target.actorId));
  const candidates=[],reservedShips=new Set(e.arms.filter(a=>a!==arm&&a.target?.kind==='ship').map(a=>a.target.shipId));
  for(const ship of ships.filter(s=>s.phase==='sailing')){
    if((arm.index+(arm.grabSerial??0))%2){for(const actor of crew.filter(a=>a.team===ship.team&&!a.dead&&!a.water&&!a.lookout&&!a.disconnected&&!a.krakenMotion&&!reserved.has(a.id)).sort((a,b)=>Number(a.bot)-Number(b.bot)||a.id.localeCompare(b.id)))candidates.push({kind:'player',actorId:actor.id,shipId:ship.id});}
    else if(!reservedShips.has(ship.id)){const anchors=[[-3.5,-1.8],[-3.5,1.8],[3.5,-1.8],[3.5,1.8]].map(([x,y])=>({kind:'ship',shipId:ship.id,local:{x,y}})).sort((a,b)=>distance(root,linkedTargetPoint(a,ships,crew))-distance(root,linkedTargetPoint(b,ships,crew)));candidates.push(...anchors);}
  }
  return candidates.find(target=>{const point=linkedTargetPoint(target,ships,crew);return point&&distance(root,point)<(arm.reach??LINKED_KRAKEN.reach)-.3;})??null;
}
function whipTip(e,arm,time){
 const root=tentacleRoot(e,arm),u=Math.max(0,Math.min(1,(time-arm.whipAt)/TENTACLE_CLIPS.attack.impact)),f=u*u*(3-2*u),plan=arm.throwPlan,angle=Math.atan2(plan.velocity.y,plan.velocity.x),curl=Math.sin(u*Math.PI)*arm.reach*.22;
 const tip={x:arm.whipFrom.x+(plan.release.x-arm.whipFrom.x)*f-Math.sin(angle)*curl,y:arm.whipFrom.y+(plan.release.y-arm.whipFrom.y)*f+Math.cos(angle)*curl,z:arm.whipFrom.z+(plan.release.z-arm.whipFrom.z)*f+Math.sin(u*Math.PI)*arm.reach*.18};
 const d=distance(root,tip),fraction=Math.min(1,arm.reach*.98/Math.max(.001,d));return {x:root.x+(tip.x-root.x)*fraction,y:root.y+(tip.y-root.y)*fraction,z:root.z+(tip.z-root.z)*fraction};
}
export function advanceTentacleGrabs(e,{time,dt,ships,crew,emit,carryPlayer,prepareThrow,refreshThrow,throwPlayer}){
 for(const arm of e.arms){
  if(!arm.hp)continue;const carrying=['carrying','whipping'].includes(arm.state),actor=carrying&&crew.find(a=>a.id===arm.target?.actorId&&!a.dead&&!a.water&&!a.disconnected),sourceShip=carrying&&ships.find(s=>s.id===arm.target?.shipId&&s.phase==='sailing');
  let point=!carrying&&arm.target&&linkedTargetPoint(arm.target,ships,crew);
  if(arm.target&&(carrying?(!actor||!sourceShip):(!point||distance(arm,point)>arm.reach||arm.state==='holding'&&time>=arm.holdUntil))){release(arm,time,carrying?'target-unavailable':!point?'target-unavailable':arm.state==='holding'&&time>=arm.holdUntil?'timeout':'out-of-reach');point=null;}
  if(arm.state==='carrying'&&time>=arm.whipAt){arm.throwPlan=prepareThrow?.(e,arm);if(arm.throwPlan){arm.state='whipping';arm.whipFrom={...arm.tip};}else release(arm,time,'no-throw-route');}
  if(arm.state==='whipping'){
   const updated=refreshThrow?.(e,arm,arm.throwPlan);if(updated)arm.throwPlan={...arm.throwPlan,...updated};else arm.throwPlan=prepareThrow?.(e,arm,'sea')??arm.throwPlan;
   arm.tip=whipTip(e,arm,time);if(actor?.krakenMotion)Object.assign(actor.krakenMotion,arm.tip);
   if(time>=arm.holdUntil){arm.tip={...arm.throwPlan.release};if(actor)throwPlayer?.(actor,arm,arm.throwPlan);release(arm,time,'thrown');}continue;
  }
  if(arm.state==='roaming'&&!arm.attack&&(arm.rigged||arm.grabTurn)&&time>=arm.nextGrabAt&&time>=(arm.returnUntil??0)){
   const target=chooseTarget(e,arm,ships,crew);if(target){arm.grabSerial=(arm.grabSerial??0)+1;arm.target=target;arm.state='warning';arm.warningAt=time;arm.grabAt=time+LINKED_KRAKEN.warning;arm.releaseReason=null;point=linkedTargetPoint(target,ships,crew);emit('kraken-grab-warning',{encounterId:e.id,armId:arm.id,target});}else{arm.nextGrabAt=time+.5;if(!arm.rigged){arm.grabTurn=false;arm.nextWarningAt=time+.5;}}
  }
  if(arm.attack&&!arm.target){arm.tip=idleTentacleTip(e,arm,time);continue;}
  const goal=arm.state==='carrying'?idleTentacleTip(e,arm,time):point??idleTentacleTip(e,arm,time),delta=distance(arm.tip,goal),fraction=Math.min(1,LINKED_KRAKEN.tipSpeed*Math.max(0,dt)/Math.max(.001,delta));
  arm.tip={x:arm.tip.x+(goal.x-arm.tip.x)*fraction,y:arm.tip.y+(goal.y-arm.tip.y)*fraction,z:arm.tip.z+(goal.z-arm.tip.z)*fraction};
  if(arm.state==='holding'){arm.tip={...point};continue;}
  if(arm.state==='carrying'){if(actor?.krakenMotion)Object.assign(actor.krakenMotion,arm.tip);continue;}
  if(arm.state==='warning'&&time>=arm.grabAt){
   if(point&&distance(arm.tip,point)<.75){arm.tip={...point};if(arm.target.kind==='player'){
     const player=crew.find(a=>a.id===arm.target.actorId),duration=KRAKEN_PLAYER.minHold+krakenRandom(e,arm,'hold')*(KRAKEN_PLAYER.maxHold-KRAKEN_PLAYER.minHold);arm.state='carrying';arm.caughtAt=time;arm.whipAt=time+duration;arm.holdUntil=arm.whipAt+TENTACLE_CLIPS.attack.impact;carryPlayer?.(player,arm);
    }else{arm.state='holding';arm.holdUntil=time+LINKED_KRAKEN.hold;const ship=ships.find(s=>s.id===arm.target.shipId);arm.shipOrigin={x:ship.x,y:ship.y};}
    emit('kraken-grab',{encounterId:e.id,armId:arm.id,target:arm.target,until:arm.holdUntil});
   }else if(time>arm.grabAt+.8)release(arm,time,'missed');
  }
 }
}
export function advanceLinked(e,context){
 const {time}=context;e.anchor={x:e.x,y:e.y};e.waterStrength=1;
 for(const arm of e.arms){const root=linkedArmRoot(e,arm);if(distance(arm,root)>LINKED_KRAKEN.reach){release(arm,time,'body-relocated');arm.tip=idleTentacleTip(e,arm,time);arm.nextGrabAt=time+2+arm.index*.55;}Object.assign(arm,root);
  if(!arm.hp&&time>=(arm.regrowAt??Infinity)){arm.hp=arm.maxHp;arm.retractedAt=null;arm.state='roaming';arm.regrowAt=null;arm.nextGrabAt=time+1;}
 }
 advanceTentacleGrabs(e,context);
}
export function linkedArmPoints(e,arm,time){
  const root=tentacleRoot(e,arm),scale=(arm.reach??LINKED_KRAKEN.reach)/RIG_REACH;
  const guide=arm.state==='whipping'?tentacleSkeleton(arm.variant,'attack',Math.max(0,time-arm.whipAt)).map((p,i,points)=>{const x=p.x-points[0].x,y=p.y-points[0].y,z=p.z-points[0].z,angle=Math.atan2(arm.throwPlan.velocity.y,arm.throwPlan.velocity.x);return {x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle),z};}):null;
  const points=solveChain({root:{x:0,y:0,z:0},previous:guide,relaxation:guide?0:.12,target:{x:(arm.tip.x-root.x)/scale,y:(arm.tip.y-root.y)/scale,z:(arm.tip.z-root.z)/scale},phase:Math.sin(time*1.3-arm.index)*.65}).points;
  return points.map(p=>({x:root.x+p.x*scale,y:root.y+p.y*scale,z:root.z+p.z*scale}));
}
const collisionGeometry=new WeakMap(),pickGeometry=new WeakMap();
function armGeometry(e,arm,time,cache,reach,radiusFloor){
  const velocity=arm.throwPlan?.velocity;
  const pose=[time,e.x,e.y,e.z,e.heading,arm.rigged,arm.x,arm.y,arm.z,arm.index,arm.tip.x,arm.tip.y,arm.tip.z,arm.reach,arm.state,arm.variant,arm.whipAt,velocity?.x,velocity?.y];
  const cached=cache.get(arm);
  if(cached?.pose.every((v,i)=>Object.is(v,pose[i])))return cached;
  const points=linkedArmPoints(e,arm,time);
  const segments=points.slice(1).map((p,i)=>prepareCapsule3D(points[i],p,Math.max(radiusFloor,tentacleRadius(i/28)*reach/RIG_REACH)));
  const geometry={pose,points,segments};cache.set(arm,geometry);return geometry;
}
/** Roots/tips can move within the same collision time bin; picking keeps its exact current time. */
export const linkedCollisionGeometry=(e,arm,time)=>armGeometry(e,arm,Math.floor(time*12)/12,collisionGeometry,arm.reach??LINKED_KRAKEN.reach,.2);
export const linkedArmPickGeometry=(e,arm,time)=>armGeometry(e,arm,time,pickGeometry,arm.reach??KRAKEN_ENCOUNTER.reach,0);
export function linkedProjectileHit(e,arm,start,end,time){
  const root=tentacleRoot(e,arm),reach=arm.reach??LINKED_KRAKEN.reach;
  if(Math.min(distance(start,root),distance(end,root))>reach+6+Math.hypot(end.x-start.x,end.y-start.y))return Infinity;
  const geometry=linkedCollisionGeometry(e,arm,time);let first=Infinity;
  for(const segment of geometry.segments){const t=sweepPreparedCapsule3D(start,end,segment);if(t!==null)first=Math.min(first,t);}
  return first;
}
export function applyLinkedHolds(encounters,ships,loads,time){
  const seen=new Set();
  for(const e of encounters)if((e.rigged&&e.phase==='revealed'||e.phase==='tentacles'))for(const a of e.arms){
    if(a.state!=='holding'||a.holdUntil<=time||a.target?.kind!=='ship'||seen.has(a.target.shipId))continue;
    const s=ships.find(s=>s.id===a.target.shipId&&s.phase==='sailing'),load=s&&loads.get(s.id);if(!load)continue;seen.add(s.id);
    let x=(a.shipOrigin.x-s.x)*s.mass*2-s.vx*s.mass*4,y=(a.shipOrigin.y-s.y)*s.mass*2-s.vy*s.mass*4;
    const scale=Math.min(1,LINKED_KRAKEN.holdForce/Math.max(.001,Math.hypot(x,y)));load.x+=x*scale;load.y+=y*scale;load.torque-=s.turnRate*s.inertia*2;
  }
}
