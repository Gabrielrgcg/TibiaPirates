import {componentHits,componentPose} from './component-damage.mjs';
import {sweepSolid} from './land-world.mjs';
import {seaHeight} from './weapon-ballistics.mjs';

/** Collision normals for traversal; combat keeps its existing hit volumes. */
export function shipTraversalHit(world,ship,start,end,body){
 let first=null;
 for(const hit of componentHits(world,ship,start,end,body.radius,body.height)){
  if(hit.entry<=1e-6)continue;
  const c=hit.component,pose=componentPose(ship,c),yaw=ship.heading+pose.yaw,co=Math.cos(yaw),si=Math.sin(yaw),sc=Math.cos(ship.heading),ss=Math.sin(ship.heading);
  const origin={x:ship.x+pose.x*sc-pose.y*ss,y:ship.y+pose.x*ss+pose.y*sc};
  const local=p=>({x:(p.x-origin.x)*co+(p.y-origin.y)*si,y:-(p.x-origin.x)*si+(p.y-origin.y)*co,z:p.z});
  const a=local(start),b=local(end),level=seaHeight(world,ship);
  for(const part of c.solids??[{box:c.box,minZ:c.minZ??0,maxZ:c.maxZ??1}]){
   const box=part.box,r=[box.left,box.bottom,box.right-box.left,box.top-box.bottom,c.z+part.minZ+level,c.z+part.maxZ+level];
   const contact=sweepSolid(a,b,r,body.radius,body.height);if(!contact||first&&contact.t>=first.t)continue;
   const n=contact.normal;first={...contact,normal:{x:n.x*co-n.y*si,y:n.x*si+n.y*co,z:n.z}};
  }
 }
 return first;
}
