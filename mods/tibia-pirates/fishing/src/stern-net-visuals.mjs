const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const EMPTY=Object.freeze([]),zeroSea=()=>0,ZERO_CURRENT=Object.freeze({x:0,y:0});
const POSITION_KEYS=['x','y','z','vx','vy'],ROPE_KEYS=['length','tension'];
export const NET_VISUALS=Object.freeze({ropeSegments:6,maxBillow:.5,maxShips:5,columns:12,rows:6});
const colors={
 mesh:{css:'#b7ac8a',rgb:[.72,.67,.54],width:.75,alpha:.4},
 rope:{css:'#c6aa79',rgb:[.78,.67,.47],width:1.35,alpha:.95},
 float:{css:'#d4bd8a',rgb:[.83,.74,.54],width:1.6,alpha:.9},
 weight:{css:'#8f8b77',rgb:[.56,.55,.47],width:1.25,alpha:.65},
 warning:{css:'#f3c66c',rgb:[.95,.78,.42],width:1.5,alpha:1},
 danger:{css:'#ff695b',rgb:[1,.4,.35],width:1.5,alpha:1},
};
export const netLineStyle=(kind,ratio=0)=>colors[ratio>.9?'danger':ratio>.7?'warning':kind];
const point=()=>({x:0,y:0,z:0,waterZ:0});
const line=(a=point(),b=point(),kind='mesh')=>({a,b,kind,ratio:0,distance:0});
function worldPoint(out,body,x,y,z,cos=Math.cos(body.heading),sin=Math.sin(body.heading)){
 out.x=body.x+x*cos-y*sin;out.y=body.y+x*sin+y*cos;out.z=z;return out;
}
function netBuffer(){
 const grid=Array.from({length:91},point),ropes=Array.from({length:14},point),lines=[];
 for(let side=0;side<2;side++)for(let k=0;k<6;k++)lines.push(line(ropes[side*7+k],ropes[side*7+k+1],'rope'));
 for(let u=0;u<=12;u++)for(let v=0;v<6;v++)lines.push(line(grid[u*7+v],grid[u*7+v+1]));
 for(let v=0;v<=6;v++)for(let u=0;u<6;u++)lines.push(line(grid[u*14+v],grid[(u+1)*14+v],v===0?'float':v===6?'weight':'mesh'));
 return {grid,ropes,lines};
}

/** Analytic curves: samples are drawing vertices, never simulated joints. */
export function netGeometry(ship,n,time=0,buffer,sea=zeroSea){
 if(n?.phase!=='deployed')return EMPTY;
 buffer??=netBuffer();
 const {grid,ropes,lines}=buffer,c=Math.cos(n.heading),s=Math.sin(n.heading),sc=Math.cos(ship.heading),ss=Math.sin(ship.heading);
 const load=clamp(Math.max(n.ropes[0].tension/n.ropes[0].breakingForce,n.ropes[1].tension/n.ropes[1].breakingForce),0,1),loose=1-load;
 const current=ship.current??ZERO_CURRENT,rx=current.x-n.vx,ry=current.y-n.vy;
 const flow=clamp((rx*c+ry*s)*.15,-.38,.38),speed=Math.min(1,Math.hypot(rx,ry)/4);
 // Three wave samples drive the entire float line; no per-knot water queries.
 const left=worldPoint(ropes[6],n,0,-6,n.z??0,c,s),right=worldPoint(ropes[13],n,0,6,n.z??0,c,s);
 const waterLeft=sea(left),waterRight=sea(right),waterMiddle=sea(n);
 const waveBow=waterMiddle-(waterLeft+waterRight)/2;
 for(let u=0;u<=12;u++)for(let v=0;v<=6;v++){
  const a=u/12,b=v/6,edge=Math.sin(Math.PI*a),belly=Math.sin(Math.PI*b);
  const flutter=Math.sin(time*1.15-b*2.2+a*1.6)*(.025+.065*speed)*loose;
  const bow=clamp(flow+flutter+(n.targetId ? .25 : 0),-.5,.5)*edge*belly;
  const droop=edge*((.025+.1*loose)*(1-b)+(.12+.35*loose)*b);
  const water=waterLeft+(waterRight-waterLeft)*a+waveBow*edge;
  const p=grid[u*7+v];worldPoint(p,n,bow,(a-.5)*12,(n.z??0)+water-b*12-droop,c,s);p.waterZ=water;
 }
 for(let side=0;side<2;side++){
  const r=n.ropes[side],start=ropes[side*7],end=grid[(side?12:0)*7];
  worldPoint(start,ship,r.mount.x,r.mount.y,r.mount.z+(ship.heave??0),sc,ss);
  start.waterZ=ship.heave??0;
  const dx=end.x-start.x,dy=end.y-start.y,dz=end.z-start.z,planar=Math.hypot(dx,dy),ratio=clamp(r.tension/r.breakingForce,0,1);
  const excess=Math.sqrt(Math.max(0,r.length*r.length-planar*planar));
  const sag=Math.min(1.5,.1+excess*.35)*(1-ratio)**2;
  const drift=clamp((current.x*dy-current.y*dx)/(planar||1)*.07,-.15,.15)*(1-ratio);
  for(let k=1;k<=6;k++){
   const t=k/6,bend=4*t*(1-t),p=ropes[side*7+k];
   if(k===6){Object.assign(p,end);continue;}
   p.x=start.x+dx*t+(planar?dy/planar:0)*drift*bend;p.y=start.y+dy*t-(planar?dx/planar:0)*drift*bend;p.z=start.z+dz*t-sag*bend;
   p.waterZ=start.waterZ+(end.waterZ-start.waterZ)*t;
  }
  for(let k=0;k<6;k++)lines[side*6+k].ratio=ratio;
 }
 let previous=null,distance=0;
 for(const l of lines){if(previous!==l.a)distance=0;l.distance=distance;distance+=Math.hypot(l.b.x-l.a.x,l.b.y-l.a.y,l.b.z-l.a.z);previous=l.b;}
 return lines;
}

export function netStationGeometry(ship,lines=[]){
 const c=Math.cos(ship.heading),s=Math.sin(ship.heading);let at=0;
 for(const o of ship.netStations??[]){
  const z=o.z+(ship.heave??0);
  if(o.kind!=='fishing-cleat')for(let i=0;i<12;i++){
   const a=i*Math.PI/6,b=(i+1)*Math.PI/6,l=lines[at]??(lines[at]=line(point(),point(),'float'));at++;
   worldPoint(l.a,ship,o.x+Math.cos(a)*.3,o.y+Math.sin(a)*.3,z+.22,c,s);worldPoint(l.b,ship,o.x+Math.cos(b)*.3,o.y+Math.sin(b)*.3,z+.22,c,s);
   l.a.waterZ=l.b.waterZ=ship.heave??0;
  }
  for(let axis=0;axis<2;axis++){
   const l=lines[at]??(lines[at]=line(point(),point(),'weight'));at++;
   worldPoint(l.a,ship,o.x-(axis?0:.35),o.y-(axis?.35:0),z+.1,c,s);worldPoint(l.b,ship,o.x+(axis?0:.35),o.y+(axis?.35:0),z+.1,c,s);
   l.a.waterZ=l.b.waterZ=ship.heave??0;
  }
 }
 lines.length=at;return lines;
}

/** One fixed drawing pool per visible fishing ship, shared between both cameras. */
export class SternNetVisuals{
 constructor(){this.entries=new Map();}
 get size(){return this.entries.size;}
 get stats(){let nets=0,points=0,segments=0;for(const e of this.entries.values()){if(e.net){nets++;points+=105;segments+=e.net.lines.length;}points+=e.stations.length*2;segments+=e.stations.length;}return {ships:this.size,nets,points,segments};}
 entry(ship){
  let e=this.entries.get(ship.id);
  if(!e){if(this.entries.size===NET_VISUALS.maxShips)this.entries.delete(this.entries.keys().next().value);e={net:null,stations:[],pose:{},ropes:[{},{}]};this.entries.set(ship.id,e);}
  return e;
 }
 retain(ships){for(const id of this.entries.keys())if(!ships.some(s=>s.id===id))this.entries.delete(id);}
 geometry(ship,time,{previous,alpha=1,sea=zeroSea}={}){
  const n=ship.sternNet,e=this.entry(ship);
  if(n?.phase!=='deployed'){e.net=null;return EMPTY;}
  e.net??=netBuffer();Object.assign(e.pose,n);
  const blend=previous?.id===n.id&&previous.phase===n.phase&&Math.hypot(previous.x-n.x,previous.y-n.y)<50?clamp(alpha,0,1):1;
  for(const key of POSITION_KEYS)e.pose[key]=(previous?.[key]??n[key]??0)+((n[key]??0)-(previous?.[key]??n[key]??0))*blend;
  e.pose.heading=(previous?.heading??n.heading)+Math.atan2(Math.sin(n.heading-(previous?.heading??n.heading)),Math.cos(n.heading-(previous?.heading??n.heading)))*blend;
  for(let i=0;i<2;i++){const r=n.ropes[i],old=previous?.ropes?.[i]??r;Object.assign(e.ropes[i],r);for(const key of ROPE_KEYS)e.ropes[i][key]=old[key]+(r[key]-old[key])*blend;}
  e.pose.ropes=e.ropes;return netGeometry(ship,e.pose,time,e.net,sea);
 }
 stations(ship){const e=this.entry(ship);return netStationGeometry(ship,e.stations);}
 dispose(){this.entries.clear();}
}
