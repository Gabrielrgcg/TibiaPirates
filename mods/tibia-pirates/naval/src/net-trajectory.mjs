export const NET=Object.freeze({speed:18,gravity:4.9,range:30,radius:.6,step:1/30});
export function heroProjectileAim(feet,aim={},facing=0){
 const start={x:feet.x,y:feet.y,z:feet.z+.7},dx=aim?.x==null?Math.cos(facing):aim.x-start.x,dy=aim?.y==null?Math.sin(facing):aim.y-start.y,dz=(aim?.z??start.z)-start.z,n=Math.hypot(dx,dy,dz)||1;
 return {start,direction:{x:dx/n,y:dy/n,z:dz/n}};
}
/** The server and aiming guide use the same semi-implicit net drop. */
export function advanceNet(p,dt){const age=p.age+dt;return {x:p.x+p.direction.x*NET.speed*dt,y:p.y+p.direction.y*NET.speed*dt,z:p.z+p.direction.z*NET.speed*dt-NET.gravity*age*dt,age};}
export function netWaterLanding(launch,seaLevel){
 let p={...launch.start,direction:launch.direction,age:0},distance=0;const points=[{...launch.start}];
 while(distance<NET.range-1e-8){
  const dt=Math.min(NET.step,(NET.range-distance)/NET.speed),end=advanceNet(p,dt);
  if(end.z<=seaLevel(end,end.age)){
   let low=0,high=1;const at=t=>({x:p.x+(end.x-p.x)*t,y:p.y+(end.y-p.y)*t,z:p.z+(end.z-p.z)*t});
   for(let i=0;i<12;i++){const t=(low+high)/2,q=at(t);if(q.z>seaLevel(q,p.age+dt*t))low=t;else high=t;}
   const time=p.age+dt*high,landing=at(high);landing.z=seaLevel(landing,time);points.push(landing);return {points,landing,time};
  }
  points.push({x:end.x,y:end.y,z:end.z});p={...p,...end};distance+=NET.speed*dt;
 }
 return {points,landing:null,time:p.age};
}
export function netPreviewPaths(preview,seaLevel){
 if(!preview)return [];const paths=[{kind:'arc',points:preview.points}];
 if(preview.landing){const p=preview.landing;paths.push({kind:'area',points:Array.from({length:33},(_,i)=>{const a=i*Math.PI/16,q={x:p.x+Math.cos(a)*NET.radius,y:p.y+Math.sin(a)*NET.radius};return {...q,z:seaLevel(q,preview.time)+.06};})});}
 return paths;
}
