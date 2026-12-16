/** World Z is up. The only acceleration is gravity; velocities are metres/second. */
export const GRAVITY=9.81;
export const ARC_FACTORS=Object.freeze({harpoon:.03,cannon:.10,mortar:.50});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function solveBallistic(origin,target,kind='cannon',inherited={}){
 const r=Math.hypot(target.x-origin.x,target.y-origin.y),apex=Math.max(origin.z,target.z)+Math.max(.15,r*ARC_FACTORS[kind]);
 const vz=Math.sqrt(2*GRAVITY*(apex-origin.z)),flightTime=vz/GRAVITY+Math.sqrt(2*(apex-target.z)/GRAVITY);
 const vx=(target.x-origin.x)/flightTime,vy=(target.y-origin.y)/flightTime;
 const relativeVelocity={x:vx-(inherited.x??0),y:vy-(inherited.y??0),z:vz-(inherited.z??0)};
 return {velocity:{vx,vy,vz},relativeVelocity,flightTime,apex,speed:Math.hypot(...Object.values(relativeVelocity)),
  heading:Math.atan2(relativeVelocity.y,relativeVelocity.x),pitch:Math.atan2(relativeVelocity.z,Math.hypot(relativeVelocity.x,relativeVelocity.y))};
}
export function advanceBallistic(p,t){return {...p,x:p.x+p.vx*t,y:p.y+p.vy*t,z:p.z+p.vz*t-GRAVITY*t*t/2,vz:p.vz-GRAVITY*t};}
export function clampAim(origin,target,heading,limit,range,surface){
 const dx=target.x-origin.x,dy=target.y-origin.y,r=Math.hypot(dx,dy),delta=Math.atan2(Math.sin(Math.atan2(dy,dx)-heading),Math.cos(Math.atan2(dy,dx)-heading));
 const a=heading+clamp(delta,-limit,limit),d=Math.min(r,range),p={x:origin.x+Math.cos(a)*d,y:origin.y+Math.sin(a)*d};
 const clamped=r>range||Math.abs(delta)>limit;
 return {...p,z:clamped||!Number.isFinite(target.z)?surface(p):target.z,clamped};
}
/** Intersect the vertical slab with the planar sweep interval. */
export function heightInterval(a,b,low,high,interval={entry:0,exit:1}){
 const dz=b.z-a.z;if(Math.abs(dz)<1e-12)return a.z>=low&&a.z<=high?interval:null;
 const x=(low-a.z)/dz,y=(high-a.z)/dz,entry=Math.max(interval.entry,Math.min(x,y)),exit=Math.min(interval.exit,Math.max(x,y));
 return entry<=exit?{entry,exit}:null;
}
export function sweepSphere(a,b,c,r){
 const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,px=a.x-c.x,py=a.y-c.y,pz=a.z-c.z,A=dx*dx+dy*dy+dz*dz,C=px*px+py*py+pz*pz-r*r;
 if(C<=0)return 0;if(A<1e-15)return null;const B=px*dx+py*dy+pz*dz,disc=B*B-A*C;
 if(disc<0)return null;const t=(-B-Math.sqrt(disc))/A;return t>=0&&t<=1?t:null;
}
export function sweepCapsule3D(a,b,c,d,r){
 return sweepPreparedCapsule3D(a,b,prepareCapsule3D(c,d,r));
}
/** Retained arm segments avoid rebuilding axes and broad-phase bounds for every projectile. */
export function prepareCapsule3D(c,d,r){
 const x=d.x-c.x,y=d.y-c.y,z=d.z-c.z,len=Math.hypot(x,y,z);
 return {c,d,r,len,nx:x/len,ny:y/len,nz:z/len,minX:Math.min(c.x,d.x)-r,maxX:Math.max(c.x,d.x)+r,minY:Math.min(c.y,d.y)-r,maxY:Math.max(c.y,d.y)+r,minZ:Math.min(c.z,d.z)-r,maxZ:Math.max(c.z,d.z)+r};
}
export function sweepPreparedCapsule3D(a,b,segment){
 const {c,d,r,len,nx,ny,nz}=segment;
 const epsilon=1e-10;
 if(Math.max(a.x,b.x)<segment.minX-epsilon||Math.min(a.x,b.x)>segment.maxX+epsilon||Math.max(a.y,b.y)<segment.minY-epsilon||Math.min(a.y,b.y)>segment.maxY+epsilon||Math.max(a.z,b.z)<segment.minZ-epsilon||Math.min(a.z,b.z)>segment.maxZ+epsilon)return null;
 if(len<1e-10)return sweepSphere(a,b,c,r);
 const vx=b.x-a.x,vy=b.y-a.y,vz=b.z-a.z,px=a.x-c.x,py=a.y-c.y,pz=a.z-c.z;
 const h=px*nx+py*ny+pz*nz,dh=vx*nx+vy*ny+vz*nz,qx=px-h*nx,qy=py-h*ny,qz=pz-h*nz,wx=vx-dh*nx,wy=vy-dh*ny,wz=vz-dh*nz;
 let first=Infinity;const hitC=sweepSphere(a,b,c,r),hitD=sweepSphere(a,b,d,r);if(hitC!==null)first=hitC;if(hitD!==null)first=Math.min(first,hitD);
 const A=wx*wx+wy*wy+wz*wz,B=qx*wx+qy*wy+qz*wz,C=qx*qx+qy*qy+qz*qz-r*r,disc=B*B-A*C;
 if(C<=0&&h>=0&&h<=len)first=0;
 if(A>1e-15&&disc>=0){const root=Math.sqrt(disc),enter=(-B-root)/A,exit=(-B+root)/A;if(enter>=0&&enter<=1&&h+enter*dh>=0&&h+enter*dh<=len)first=Math.min(first,enter);if(exit>=0&&exit<=1&&h+exit*dh>=0&&h+exit*dh<=len)first=Math.min(first,exit);}
 return Number.isFinite(first)?first:null;
}
/** Find an entering contact with a spatially varying water/seabed surface. */
export function surfaceCrossing(p,dt,surface){
 const distance=t=>{const q=advanceBallistic(p,t);return q.z-surface(q,t);};
 if(distance(0)<=0)return 0;if(distance(dt)>0)return null;
 let lo=0,hi=dt;for(let i=0;i<24;i++){const m=(lo+hi)/2;if(distance(m)>0)lo=m;else hi=m;}return hi;
}
