import {pieceDamageId} from './piece-identity.mjs';
export {pieceDamageId} from './piece-identity.mjs';
import fractures from '../assets/damage/fractures.json' with { type: 'json' };
import constructionFractures from '../assets/ship-construction/fractures.json' with { type: 'json' };
import { sailAppearance } from './sail-rigging.mjs';
import { heroById } from './heroes.mjs';
import {heightInterval} from './ballistics.mjs';
import {sampleOceanEffects} from './ocean-effects.mjs';
import {deckElevation,deckHoleAt} from './deck-geometry.mjs';
import {DECK_DAMAGE} from './deck-damage.mjs';
import {allWeapons,weaponKind} from './weapon-profile.mjs';
import {KNOCKBACK} from './knockdown.mjs';
import {crewBody} from './ghost-crew.mjs';

const waterLevel=(world,ship)=>sampleOceanEffects(ship,world.time,world.environment.effectsAt()).height;
export const crewElevation=(ship,actor)=>actor.lookout?.height??actor.z??(deckElevation(actor.local,ship)+(actor.lift??0));

export const DAMAGE = Object.freeze({ radius: .08, component: 90, player: 85, impulse: 22, lift: .8, repairRate: 30, hpPerSupply: 9 });
export const fractureRecipes = {...fractures.models,...constructionFractures};
const states = new WeakMap();
const sweepShapes = new WeakMap();
const toLocal = (ship,p) => {const c=Math.cos(ship.heading),s=Math.sin(ship.heading),x=p.x-ship.x,y=p.y-ship.y;return{x:x*c+y*s,y:-x*s+y*c};};
export const damageWorldPoint = (ship,p) => {const c=Math.cos(ship.heading),s=Math.sin(ship.heading);return{x:ship.x+p.x*c-p.y*s,y:ship.y+p.x*s+p.y*c};};
export const componentRole = c => c.role ?? c.id.slice(c.id.lastIndexOf(':')+1);
export const componentObject = c => c.objectId ?? c.id.slice(0,c.id.lastIndexOf(':'));
export function componentIndex(ship){let value=states.get(ship);if(!value||value.source!==ship.components){value={source:ship.components,byId:new Map((ship.components??[]).map(c=>[c.id,c]))};states.set(ship,value);}return value.byId;}
export const componentByRole = (ship,objectId,role) => componentIndex(ship).get(`${objectId}:${role}`);
export function componentOperational(ship,objectId,role){
  if(!ship.components)return true;
  const c=componentByRole(ship,objectId,role);if(!c)return true;
  return !c.destroyed && (!c.parent || componentOperational(ship,objectId,c.parent));
}
export function stationOperational(ship,id,kind){
  const support=ship.components?.find(c=>c.objectId===id);if(support&&deckHoleAt(support,ship))return false;
  const roles=({rigging:['mast','sail','rigging'],lookout:['support','platform','ladder'],anchor:['mount','windlass'],oar:['rowlock','oar']})[kind]??[kind];
  return roles.every(role=>componentOperational(ship,id,role));
}
export function initializeComponents(ship,pieces){
  const previous=componentIndex(ship), result=[], ids=new Set();
  for(const piece of pieces){
    if(piece.kind==='deck'||piece.access)continue;
    if(piece.kind==='pirate-heavy-mortar'){
      const id=`${piece.objectId}:mortar`,old=previous.get(id);
      result.push({id,objectId:piece.objectId,role:'mortar',model:piece.kind,x:piece.x,y:piece.y,z:piece.z,rotation:0,box:{left:-.55,right:.55,bottom:-.55,top:.55},minZ:0,maxZ:1.1,maxHp:180,hp:old?.hp??180,destroyed:old?.destroyed??false});continue;
    }
    const recipe=fractureRecipes[piece.kind];if(!recipe)throw Error(`Missing fracture recipe: ${piece.kind}`);
    const objectId=pieceDamageId(piece);
    for(const region of recipe.regions){
      const id=`${objectId}:${region.role}`;if(ids.has(id))continue;ids.add(id);
      const old=previous.get(id);
      result.push({...region,id,objectId,model:piece.kind,x:piece.x,y:piece.y,z:piece.z??0,rotation:(piece.rotation??0)*Math.PI/180,
        hp:old?.hp??region.maxHp,destroyed:old?.destroyed??false});
    }
  }
  for(const fitting of ship.fittings.anchors){
    for(const [role,maxHp]of [['anchor-body',180],['anchor-cable',90]]){
      const id=`${fitting.id}:${role}`;if(ids.has(id))continue;
      const old=previous.get(id);result.push({id,objectId:fitting.id,role,maxHp,hp:old?.hp??maxHp,destroyed:old?.destroyed??false,parent:'mount',model:'anchor-body',x:fitting.x,y:fitting.y,z:.25,
        rotation:0,box:{left:-.15,right:.15,bottom:-.15,top:.15},parts:[]});
    }
  }
  ship.repairHullSites=result.filter(c=>c.role==='hull').map(c=>({x:c.x,y:c.y,z:deckElevation(c,ship)}));
  ship.components=result;ship.damageRevision??=0;ship.damageLayoutRevision=ship.hardwareRevision;states.delete(ship);
  ship.damageBounds={left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity};
  for(const c of result){const r=Math.hypot(Math.max(Math.abs(c.box.left),Math.abs(c.box.right)),Math.max(Math.abs(c.box.bottom),Math.abs(c.box.top)));
    ship.damageBounds.left=Math.min(ship.damageBounds.left,c.x-r);ship.damageBounds.right=Math.max(ship.damageBounds.right,c.x+r);ship.damageBounds.bottom=Math.min(ship.damageBounds.bottom,c.y-r);ship.damageBounds.top=Math.max(ship.damageBounds.top,c.y+r);}
  return result;
}
export function componentPose(ship,c){
  let yaw=c.rotation;
  if(c.role==='rudder')yaw+=ship.rudderAngle??0;
  if(['sail','rigging'].includes(c.role))yaw+=ship.sails.find(s=>s.id===c.objectId)?.trim??0;
  if(['cannon','harpoon','mortar'].includes(c.role))yaw+=allWeapons(ship).find(w=>w.id===c.objectId)?.yaw??0;
  if(c.role==='oar')yaw+=Math.sin(ship.oars?.find(o=>o.id===c.objectId)?.phase??0)*.25;
  return{x:c.x,y:c.y,yaw};
}
const transformPoint=(p,pose)=>{const c=Math.cos(pose.yaw),s=Math.sin(pose.yaw);return{x:pose.x+p.x*c-p.y*s,y:pose.y+p.x*s+p.y*c};};
export function componentCentre(ship,c){const b=c.box;return transformPoint({x:(b.left+b.right)/2,y:(b.bottom+b.top)/2},componentPose(ship,c));}
export function segmentBox(start,end,box,radius=0){
  let entry=0,exit=1;
  const dx=end.x-start.x,dy=end.y-start.y,left=box.left-radius,right=box.right+radius,bottom=box.bottom-radius,top=box.top+radius;
  if(Math.abs(dx)<1e-12){if(start.x<left||start.x>right)return null;}else{const a=(left-start.x)/dx,b=(right-start.x)/dx;entry=Math.max(entry,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));if(entry>exit)return null;}
  if(Math.abs(dy)<1e-12){if(start.y<bottom||start.y>top)return null;}else{const a=(bottom-start.y)/dy,b=(top-start.y)/dy;entry=Math.max(entry,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));if(entry>exit)return null;}
  return{entry,exit};
}
export function segmentCircle(start,end,centre,radius){
  const x=start.x-centre.x,y=start.y-centre.y,dx=end.x-start.x,dy=end.y-start.y,a=dx*dx+dy*dy;
  if(x*x+y*y<=radius*radius)return{entry:0,exit:1};if(a<1e-15)return null;
  const b=x*dx+y*dy,disc=b*b-a*(x*x+y*y-radius*radius);if(disc<0)return null;
  const entry=(-b-Math.sqrt(disc))/a,exit=(-b+Math.sqrt(disc))/a;
  return entry<=1&&exit>=0?{entry:Math.max(0,entry),exit:Math.min(1,exit)}:null;
}
function segmentCapsule(start,end,a,b,radius){
  const yaw=Math.atan2(b.y-a.y,b.x-a.x),pose={x:a.x,y:a.y,heading:yaw};
  const hits=[segmentBox(toLocal(pose,start),toLocal(pose,end),{left:0,right:Math.hypot(b.x-a.x,b.y-a.y),bottom:0,top:0},radius),segmentCircle(start,end,a,radius),segmentCircle(start,end,b,radius)].filter(Boolean);
  return hits.length?{entry:Math.min(...hits.map(h=>h.entry)),exit:Math.max(...hits.map(h=>h.exit))}:null;
}
export function componentHits(world,ship,start,end,radius=DAMAGE.radius,height=0){
  const a=toLocal(world.damagePreviousPoses?.get(ship.id)??ship,start),b=toLocal(ship,end),hits=[];
  if(ship.damageBounds&&!segmentBox(a,b,ship.damageBounds,radius)&&!world.anchors.states.some(anchor=>anchor.shipId===ship.id&&anchor.phase!=='broken'))return hits;
  let prepared=sweepShapes.get(ship);
  const serial=world.damageShapeSerial??world.damageSweepSerial;
  if(!prepared||prepared.source!==ship.components||prepared.serial!==serial){
    prepared={source:ship.components,serial,shapes:new Map()};
    for(const c of ship.components??[]){const pose=componentPose(ship,c);
      const sail=['mast','sail','rigging'].includes(c.role)?sailAppearance(ship,c.objectId):null;
      const box=sail?fractureRecipes[sail.kind]?.regions.find(r=>r.role===c.role)?.box??c.box:c.box;
      const cos=Math.cos(pose.yaw),sin=Math.sin(pose.yaw),cx=(box.left+box.right)/2,cy=(box.bottom+box.top)/2;
      const x=pose.x+cx*cos-cy*sin,y=pose.y+cx*sin+cy*cos,hx=(box.right-box.left)/2,hy=(box.top-box.bottom)/2;
      const ex=Math.abs(cos)*hx+Math.abs(sin)*hy,ey=Math.abs(sin)*hx+Math.abs(cos)*hy;
      prepared.shapes.set(c,{...pose,box,cos,sin,left:x-ex,right:x+ex,bottom:y-ey,top:y+ey});}
    sweepShapes.set(ship,prepared);
  }
  const minX=Math.min(a.x,b.x)-radius,maxX=Math.max(a.x,b.x)+radius,minY=Math.min(a.y,b.y)-radius,maxY=Math.max(a.y,b.y)+radius;
  for(const c of ship.components??[]){
    if(c.destroyed)continue;
    let hit;
    if(c.role==='anchor-cable'||c.role==='anchor-body'){
      const anchor=world.anchors.get({shipId:ship.id,partId:c.objectId});if(anchor?.phase==='broken'||!anchor&&c.role==='anchor-cable')continue;
      const local=anchor?.position?toLocal(ship,anchor.position):{x:c.x,y:c.y};
      hit=c.role==='anchor-cable'?segmentCapsule(a,b,{x:c.x,y:c.y},local,.06+radius):segmentCircle(a,b,local,.2+radius);
    }else{
      const pose=prepared.shapes.get(c);if(pose.right<minX||pose.left>maxX||pose.top<minY||pose.bottom>maxY)continue;
      const ax=a.x-pose.x,ay=a.y-pose.y,bx=b.x-pose.x,by=b.y-pose.y;
      hit=segmentBox({x:ax*pose.cos+ay*pose.sin,y:-ax*pose.sin+ay*pose.cos},{x:bx*pose.cos+by*pose.sin,y:-bx*pose.sin+by*pose.cos},pose.box,radius);
      if(hit&&c.solids&&Number.isFinite(start.z)&&Number.isFinite(end.z)){
        const localA={x:ax*pose.cos+ay*pose.sin,y:-ax*pose.sin+ay*pose.cos},localB={x:bx*pose.cos+by*pose.sin,y:-bx*pose.sin+by*pose.cos},level=waterLevel(world,ship);
        let first=null;
        for(const solid of c.solids){let actual=segmentBox(localA,localB,solid.box,radius);if(actual)actual=heightInterval(start,end,c.z+solid.minZ+level-radius-height,c.z+solid.maxZ+level+radius,actual);if(actual&&(!first||actual.entry<first.entry))first=actual;}
        hit=first;
      }
    }
    if(hit&&Number.isFinite(start.z)&&Number.isFinite(end.z)){
      const level=waterLevel(world,ship),anchor=world.anchors.get({shipId:ship.id,partId:c.objectId});
      const low=c.role==='anchor-body'?(anchor?.position.z??c.z):c.role==='anchor-cable'?Math.min(c.z,anchor?.position.z??c.z):c.z+(c.minZ??0);
      const high=c.role==='anchor-body'?low+.4:c.role==='anchor-cable'?c.z:c.z+(c.maxZ??1);
      hit=heightInterval(start,end,low+level-radius-height,high+level+radius,hit);
    }
    if(hit)hits.push({...hit,component:c,ship,id:`${ship.id}:${c.id}`});
  }
  return hits;
}
export function damageComponent(world,ship,id,amount,team,point=null,direction={x:1,y:0}){
  if(world.phase!=='live'||ship.phase!=='sailing'||team===ship.team||!Number.isFinite(amount)||amount<=0)return false;
  const c=componentIndex(ship).get(id);if(!c)return false;
  if(c.destroyed)return false;
  c.hp=Math.max(0,c.hp-amount);ship.lastDamage=world.time;ship.damageRevision++;
  const centre=componentCentre(ship,c),position=point??damageWorldPoint(ship,centre);
  const material=fractureRecipes[c.model]?.model.scene.parts[c.parts?.[0]]?.material??(c.role.includes('cable')?'fiber':'wood');
  world.effects.push({id:++world.serial,kind:'material-hit',...position,z:c.z+(c.minZ??0),team,age:0,life:1.2,material,direction,seed:world.serial});
  if(world.effects.length>100)world.effects.shift();
  if(c.hp>0)return true;
  const breakOne=(component,emit=true)=>{
    if(component.destroyed)return;
    component.hp=0;component.destroyed=true;ship.damageRevision++;
    world.damageShapeSerial=(world.damageShapeSerial??0)+1;
    const p=damageWorldPoint(ship,componentCentre(ship,component));
    const origin=damageWorldPoint(ship,component),pose=componentPose(ship,component);
    const children=ship.components.filter(child=>child.objectId===component.objectId&&child.parent===component.role),assembly=['mast','support'].includes(component.role);
    const model=['mast','sail','rigging'].includes(component.role)?sailAppearance(ship,component.objectId).kind:component.model;
    if(emit)world.emit('component-break',{shipId:ship.id,componentId:component.id,objectId:component.objectId,role:component.role,model,x:p.x,y:p.y,originX:origin.x,originY:origin.y,z:component.z,heading:ship.heading+pose.yaw,direction,seed:world.serial,
      ...(assembly?{assemblyRoles:[component.role,...children.filter(c=>!c.destroyed).map(c=>c.role)]}:{})});
    for(const child of children)breakOne(child,emit&&!assembly);
  };
  breakOne(c);if(c.role!=='hull'&&c.role!=='decoration')applyConsequences(world,ship);return true;
}
export function applyConsequences(world,ship){
  if(!componentOperational(ship,'helm','helm'))ship.throttle=0;
  for(const sail of ship.sails)if(!stationOperational(ship,sail.id,'rigging')){if(sail.deployment>0)sail.previousDeployment=sail.deployment;sail.deployment=0;}
  for(const actor of world.crew.filter(a=>a.team===ship.team&&a.stationId)){
    const object=world.objectForDamage(actor.stationId,ship);if(!object)continue;
    const roles=object.kind==='lookout'?['support','platform']:null;
    if(object.kind==='anchor')continue;
    if(roles?roles.every(role=>componentOperational(ship,object.id,role)):stationOperational(ship,object.id,object.kind))continue;
    const local=actor.lookout?{...actor.lookout.nest}:actor.local;
    world.releaseActor(actor);actor.local=local;
    if(!world.deckForDamage(local,ship))world.overboard(actor,ship);
  }
  for(const weapon of allWeapons(ship))if(!componentOperational(ship,weapon.id,weaponKind(ship,weapon))){weapon.loaded=false;weapon.reloading=false;weapon.reloadProgress=0;}
  world.tethers=world.tethers.filter(t=>t.team!==ship.team||componentOperational(ship,t.weaponId,'harpoon'));
  for(const fitting of ship.fittings.anchors)if(!['mount','anchor-body','anchor-cable'].every(role=>componentOperational(ship,fitting.id,role))){
    world.anchors.cut({shipId:ship.id,partId:fitting.id});
    world.anchors.forces?.delete(ship.id);world.anchors.torques?.delete(ship.id);
  }
  for(const fitting of ship.fittings.anchors){const anchor=world.anchors.get({shipId:ship.id,partId:fitting.id});
    if(anchor?.phase==='raising'&&!componentOperational(ship,fitting.id,'windlass')){anchor.phase=anchor.ground?'holding':'falling';anchor.retrieval=0;}}
}
export function repairShip(world,ship,dt,actor,target){
  if(!target||!actor||ship.supplies<=0)return;
  dt*=heroById(actor.heroId).repairSpeed;
  ship.repairRevision=(ship.repairRevision??0)+1;
  if(target.repairKind==='deck'){
    const hole=ship.deckHoles?.find(h=>h.x===target.x&&h.y===target.y&&(!ship.layout?.construction||h.z===target.z));if(!hole)return;
    const amount=Math.min(dt/DECK_DAMAGE.repairSeconds,1-hole.progress,ship.supplies/DECK_DAMAGE.repairSupplies);
    hole.progress+=amount;ship.supplies-=amount*DECK_DAMAGE.repairSupplies;
    if(hole.progress>=1-1e-8){ship.deckHoles=ship.deckHoles.filter(h=>h!==hole);ship.deckRevision=(ship.deckRevision??0)+1;ship.damageRevision++;}
  }else if(target.repairKind==='component'){
    const c=componentIndex(ship).get(target.componentId);if(!c||c.parent&&!componentOperational(ship,c.objectId,c.parent)||deckHoleAt(c,ship))return;
    const amount=Math.min(dt*DAMAGE.repairRate,c.maxHp-c.hp,ship.supplies*DAMAGE.hpPerSupply);
    c.hp+=amount;ship.supplies-=amount/DAMAGE.hpPerSupply;
    if(c.hp>=c.maxHp-1e-8){c.hp=c.maxHp;c.destroyed=false;}
    ship.damageRevision++;world.damageShapeSerial=(world.damageShapeSerial??0)+1;
  }else if(target.repairKind==='hull'){
    const amount=Math.min(dt*8,ship.maxHp-ship.hp,ship.supplies*2);ship.hp+=amount;ship.supplies-=amount/2;
  }
}

export function advancePiercing(world,shell,end){
  shell.hitIds??=new Set();shell.hullIds??=new Set();
  const hits=[];
  for(const ship of world.ships){
    if(ship.team===shell.team||ship.phase!=='sailing')continue;
    hits.push(...componentHits(world,ship,shell,end));
    for(const actor of world.crew.filter(a=>a.team===ship.team&&!a.dead&&!a.water)){
      const old=world.damagePreviousCrew?.get(actor.id),fraction=Math.min(1,(world.projectilePhysicsTime??0)/(world.damageTickDuration??1));
      const before=Math.max(0,fraction-(world.damagePhysicsStep??0)/(world.damageTickDuration??1));
      const current=actor.worldPosition||actor.flight?world.heroRuntime.point(actor):{...damageWorldPoint(ship,actor.local),z:crewElevation(ship,actor)+waterLevel(world,ship)};
      const position=t=>old?.world?{x:old.world.x+(current.x-old.world.x)*t,y:old.world.y+(current.y-old.world.y)*t}:current;
      const first=position(before),last=position(fraction);
      const body=crewBody(actor);
      const hit=segmentCircle({x:shell.x-first.x,y:shell.y-first.y},{x:end.x-last.x,y:end.y-last.y},{x:0,y:0},body.radius+DAMAGE.radius);
      const floor=current.z;
      const contact=hit&&heightInterval(shell,end,floor-DAMAGE.radius,floor+body.height+DAMAGE.radius,hit);
      if(contact)hits.push({...contact,id:`actor:${actor.id}`,actor,ship});
    }
  }
  for(const t of world.tethers){if(t.team===shell.team)continue;const source=world.ships.find(s=>s.team===t.team),target=world.ships.find(s=>s.id===t.targetId);
    const object=source&&world.objectForDamage(t.weaponId,source);if(!object||!target)continue;
    const hit=segmentCapsule(shell,end,damageWorldPoint(source,object),damageWorldPoint(target,t.anchor),.06+DAMAGE.radius);
    if(hit){const z=Math.max(waterLevel(world,source),waterLevel(world,target));const contact=heightInterval(shell,end,z+.6,z+1.5,hit);if(contact)hits.push({...contact,id:`tether:${t.id}`,tether:t});}
  }
  hits.sort((a,b)=>a.entry-b.entry||a.id.localeCompare(b.id));
  const direction={x:shell.vx/Math.hypot(shell.vx,shell.vy),y:shell.vy/Math.hypot(shell.vx,shell.vy)};
  for(const hit of hits){
    if(shell.hitIds.has(hit.id)||hit.component?.destroyed||hit.actor?.dead||hit.ship?.phase==='sinking')continue;
    shell.hitIds.add(hit.id);
    const point={x:shell.x+(end.x-shell.x)*hit.entry,y:shell.y+(end.y-shell.y)*hit.entry};
    if(hit.actor){const a=hit.actor;
      world.knockbackActor(a,{x:direction.x*KNOCKBACK.strongImpulse,y:direction.y*KNOCKBACK.strongImpulse},.8);world.damageActor(a,85,shell.team);
    }else if(hit.tether){world.tethers=world.tethers.filter(t=>t!==hit.tether);world.effect('material-hit',point.x,point.y,shell.team,1.2);
    }else{
      const structural=hit.component.role==='hull';
      world.damageComponent(hit.ship,hit.component.id,90,shell.team,point,direction);
      const material=fractureRecipes[hit.component.model]?.model.scene.parts[hit.component.parts?.[0]]?.material??'wood';
      world.effects.push({id:++world.serial,kind:'material-hit',x:shell.x+(end.x-shell.x)*hit.exit,y:shell.y+(end.y-shell.y)*hit.exit,team:shell.team,age:0,life:1.2,material,direction,seed:world.serial});
      if(structural&&!shell.hullIds.has(hit.ship.id)){shell.hullIds.add(hit.ship.id);world.damage(hit.ship,90,shell.team,point);}
    }
  }
  if(world.effects.length>100)world.effects.splice(0,world.effects.length-100);
}
