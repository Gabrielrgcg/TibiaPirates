import {coastalSegmentHit} from './coastal-geometry.mjs';
import {muzzlePosition} from './weapon-ballistics.mjs';
import {localToWorld,worldToLocal} from './naval-core.mjs';
import {terrainBody} from './bounty-map.mjs';
import {heightInterval,sweepSphere} from './ballistics.mjs';
import {segmentBox} from './component-damage.mjs';
import {shoalModels} from './shoal-models.mjs';
import {terrainIndex} from './terrain-index.mjs';
import {landForMap} from './land-world.mjs';

export function tetherTarget(state,tether){
 if(tether.targetKind==='terrain')return state.map.islands?.find(t=>t.id===tether.targetId);
 if(tether.targetKind==='creature')return state.creatures?.find(t=>t.id===tether.targetId&&t.hp>0);
 return state.ships.find(t=>t.id===tether.targetId&&t.phase==='sailing');
}
export function tetherEnd(target,tether){
 return {...localToWorld(target,tether.anchor),z:(tether.targetKind==='ship'||!tether.targetKind?target.heave??0:target.z??0)+(tether.anchor.z??0)};
}
export function harpoonMount(ship,weaponId){
 const weapon=ship.harpoons?.find(w=>w.id===weaponId);if(!weapon)return null;
 const heading=ship.heading+(weapon.rotation??(weapon.side==='port'?-1:1)*Math.PI/4)+(weapon.yaw??0);
 return muzzlePosition(ship,weapon,heading,weapon.pitch??0);
}
export function harpoonAnchor(target,point){return {...worldToLocal(target,point),z:point.z-(target.z??target.heave??0)};}

const terrainGeometry=new WeakMap();
function projectileTerrain(map){
 const islands=map.islands;if(!islands?.length)return null;
 let saved=terrainGeometry.get(islands);
 if(!saved||saved.length!==islands.length||saved.revision!==islands.revision){
  const bodies=[];
  for(const island of islands)if(shoalModels[island.model])bodies.push({...terrainBody(island),island});
  saved={length:islands.length,revision:islands.revision,bodies};terrainGeometry.set(islands,saved);
 }
 return terrainIndex(saved.bodies);
}
export function primitiveEntry(part,p,q){
 const a={x:p.x/(part.sx/2),y:p.y/(part.sy/2),z:p.z/(part.sz/2)},b={x:q.x/(part.sx/2),y:q.y/(part.sy/2),z:q.z/(part.sz/2)};
 if(part.kind==='Sphere')return sweepSphere(a,b,{x:0,y:0,z:0},1);
 if(part.kind==='Cylinder'){
  const slab=heightInterval(a,b,-1,1);if(!slab)return null;
  const dx=b.x-a.x,dy=b.y-a.y,A=dx*dx+dy*dy,B=a.x*dx+a.y*dy,C=a.x*a.x+a.y*a.y-1;
  if(A<1e-12)return C<=0?slab.entry:null;
  const disc=B*B-A*C;if(disc<0)return null;
  const entry=Math.max(slab.entry,(-B-Math.sqrt(disc))/A),exit=Math.min(slab.exit,(-B+Math.sqrt(disc))/A);
  return entry<=exit?entry:null;
 }
 const xy=segmentBox(a,b,{left:-1,right:1,bottom:-1,top:1},0);return xy?heightInterval(a,b,-1,1,xy)?.entry??null:null;
}
// Ray against authored primitives in the same model/rotation/scale as the renderer.
export function harpoonTerrainHit(map,start,end){
 const land=landForMap(map),detail=land?.ray(start,end),coastHit=land?null:coastalSegmentHit(map.coast,start,end);let first=detail?{entry:detail.t,terrain:{id:detail.id,kind:'coast'}}:coastHit===null?null:{entry:coastHit,terrain:{id:map.coast.id,kind:'coast'}};const index=projectileTerrain(map);if(!index)return first;
 // Retain the previous radius-plus-travel guard before testing authored solids.
 const travel=Math.hypot(end.x-start.x,end.y-start.y);
 const candidates=index.segment(start,end,travel+1e-7).sort((a,b)=>index.records.get(a).order-index.records.get(b).order);
 for(const body of candidates){
  const island=body.island;
  const a=worldToLocal(body,start),b=worldToLocal(body,end),scale=island.scale??1;
  if(Math.min(Math.hypot(a.x,a.y),Math.hypot(b.x,b.y))>body.geometry.radius+Math.hypot(end.x-start.x,end.y-start.y))continue;
  for(const part of shoalModels[island.model].scene.parts){
   const inverse=p=>{
    let x=p.x*32/scale-part.x,y=p.y*32/scale-part.y,z=(p.z-(island.z??0))*32/scale-part.z;
    for(const [axis,angle]of [['z',part.rz],['y',part.ry],['x',part.rx]]){const c=Math.cos(-(angle??0)*Math.PI/180),s=Math.sin(-(angle??0)*Math.PI/180);if(axis==='z')[x,y]=[x*c-y*s,x*s+y*c];else if(axis==='y')[x,z]=[x*c+z*s,-x*s+z*c];else[y,z]=[y*c-z*s,y*s+z*c];}
    return {x,y,z};
   };
   const p=inverse({...a,z:start.z}),q=inverse({...b,z:end.z});
   const entry=primitiveEntry(part,p,q);
   if(entry!==null&&(!first||entry<first.entry))first={entry,terrain:island};
  }
 }
 return first;
}
