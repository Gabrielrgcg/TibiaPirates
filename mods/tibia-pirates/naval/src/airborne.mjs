export const JUMP=Object.freeze({height:1.2,gravity:12,terminal:6,steering:8});
export function advanceFlight(a,desired,dt){
 const dx=(desired.x??0)+(a.baseVx??0)-a.vx,dy=(desired.y??0)+(a.baseVy??0)-a.vy,n=Math.hypot(dx,dy),k=Math.min(1,JUMP.steering*dt/(n||1));
 const vx=a.vx+dx*k,vy=a.vy+dy*k,vz=Math.max(-JUMP.terminal,a.vz-JUMP.gravity*dt);
 return {...a,x:a.x+vx*dt,y:a.y+vy*dt,z:a.z+(a.vz+vz)*dt/2,vx,vy,vz};
}

/** Consume the remaining displacement along contact planes without tangential friction. */
export function slideFlight(start,end,sweep,skin=.0001){
 let point={x:start.x,y:start.y,z:start.z},delta={x:end.x-start.x,y:end.y-start.y,z:end.z-start.z},velocity={vx:end.vx,vy:end.vy,vz:end.vz};
 for(let pass=0;pass<4;pass++){
  const target={x:point.x+delta.x,y:point.y+delta.y,z:point.z+delta.z},hit=sweep(point,target,velocity);
  if(!hit)return {...end,...velocity,...target,contact:null};
  point={x:point.x+delta.x*hit.t,y:point.y+delta.y*hit.t,z:point.z+delta.z*hit.t};
  if(hit.stop)return {...end,...velocity,...point,contact:hit};
  const n=hit.normal,moveInto=Math.min(0,delta.x*n.x+delta.y*n.y+delta.z*n.z),speedInto=Math.min(0,velocity.vx*n.x+velocity.vy*n.y+velocity.vz*n.z);
  delta={x:(delta.x-moveInto*n.x)*(1-hit.t),y:(delta.y-moveInto*n.y)*(1-hit.t),z:(delta.z-moveInto*n.z)*(1-hit.t)};
  point.x+=n.x*skin;point.y+=n.y*skin;point.z+=n.z*skin;
  velocity.vx-=speedInto*n.x;velocity.vy-=speedInto*n.y;velocity.vz-=speedInto*n.z;
  if(delta.x*delta.x+delta.y*delta.y+delta.z*delta.z<1e-16)break;
 }
 return {...end,...velocity,...point,contact:null};
}
