import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCapsule3D,sweepPreparedCapsule3D,sweepCapsule3D} from '../src/ballistics.mjs';

// The previous array-based implementation is an independent numerical equivalence oracle.
function sphere(a,b,c,r){
 const d=[b.x-a.x,b.y-a.y,b.z-a.z],p=[a.x-c.x,a.y-c.y,a.z-c.z],A=d.reduce((s,v)=>s+v*v,0),C=p.reduce((s,v)=>s+v*v,0)-r*r;
 if(C<=0)return 0;if(A<1e-15)return null;const B=p.reduce((s,v,i)=>s+v*d[i],0),disc=B*B-A*C;
 if(disc<0)return null;const t=(-B-Math.sqrt(disc))/A;return t>=0&&t<=1?t:null;
}
function reference(a,b,c,d,r){
 const axis=[d.x-c.x,d.y-c.y,d.z-c.z],len=Math.hypot(...axis);if(len<1e-10)return sphere(a,b,c,r);
 const n=axis.map(v=>v/len),v=[b.x-a.x,b.y-a.y,b.z-a.z],p=[a.x-c.x,a.y-c.y,a.z-c.z],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 const h=dot(p,n),dh=dot(v,n),q=p.map((x,i)=>x-h*n[i]),w=v.map((x,i)=>x-dh*n[i]);
 let first=Infinity;for(const centre of [c,d]){const t=sphere(a,b,centre,r);if(t!==null)first=Math.min(first,t);}
 const A=dot(w,w),B=dot(q,w),C=dot(q,q)-r*r,disc=B*B-A*C;
 if(C<=0&&h>=0&&h<=len)first=0;
 if(A>1e-15&&disc>=0)for(const t of [(-B-Math.sqrt(disc))/A,(-B+Math.sqrt(disc))/A])if(t>=0&&t<=1&&h+t*dh>=0&&h+t*dh<=len)first=Math.min(first,t);
 return Number.isFinite(first)?first:null;
}
test('prepared capsule sweeps retain hits, tangencies, stationary starts and long crossing trajectories',()=>{
 let seed=77;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32),point=()=>({x:random()*20-10,y:random()*20-10,z:random()*20-10});
 const cases=[
  [{x:-100,y:1,z:0},{x:100,y:1,z:0},{x:0,y:0,z:-2},{x:0,y:0,z:2},1],
  [{x:0,y:0,z:0},{x:0,y:0,z:0},{x:0,y:0,z:0},{x:0,y:0,z:0},.2],
  [{x:5,y:1,z:0},{x:-5,y:1,z:0},{x:0,y:0,z:0},{x:0,y:0,z:0},1],
 ];
 for(let i=0;i<2000;i++){const c=point();cases.push([point(),point(),c,i%7===0?c:point(),random()*3+.1]);}
 for(const [a,b,c,d,r]of cases){const expected=reference(a,b,c,d,r),prepared=sweepPreparedCapsule3D(a,b,prepareCapsule3D(c,d,r)),direct=sweepCapsule3D(a,b,c,d,r);assert.equal(prepared,expected);assert.equal(direct,expected);}
});
