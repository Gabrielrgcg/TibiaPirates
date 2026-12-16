import {GRAVITY} from './ballistics.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Refreshed clients also suppress the old host's recurring generic breach crowns.
export const isImpactSplash=e=>e.kind==='splash'&&(!e.breachShipId||e.style==='deck-breach');
export function waterSplash(point,velocity={},seed=1,scale){
 return {kind:'splash',...point,scale:clamp(scale??Math.sqrt(Math.abs(velocity.vz??0)/6),.3,3),direction:Math.atan2(velocity.vy??0,velocity.vx??0),seed,age:0,life:1.6};
}
export function emitWaterSplash(world,point,velocity,team,scale){
 const effect={id:++world.serial,team,...waterSplash(point,velocity,world.serial,scale)};
 if(world.effects.length>=100)world.effects.shift();world.effects.push(effect);return effect;
}
/** Camera-independent world geometry, shared by Canvas and perspective. */
export function splashGeometry(e,{detail=1}={}){
 const t=clamp(e.age/e.life,0,1),scale=e.scale??1,z=e.z??0,lines=[],droplets=[],triangles=[];
 if(t>=1)return {lines,droplets,triangles,alpha:0};
 let seed=e.seed??e.id??1;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const at=(r,a,h=0)=>({x:e.x+Math.cos(a)*r,y:e.y+Math.sin(a)*r,z:z+h});
 const compact=e.style==='deck-breach',ringCount=compact?8:Math.max(8,Math.round(32*detail)),spokes=compact?0:Math.max(4,Math.round(12*detail)),crownCount=compact?0:Math.max(8,Math.round(24*detail));
 const ring=(radius,height)=>{for(let i=0;i<ringCount;i++)lines.push([at(radius,i*Math.PI*2/ringCount,height),at(radius,(i+1)*Math.PI*2/ringCount,height)]);};
 if(compact)ring(scale*(.15+.3*t),.025);else{ring(scale*(.18+2.4*t),.025);ring(scale*(.12+1.8*t),.035);}
 const rise=scale*2.4*Math.sin(Math.PI*Math.min(1,t*1.8))*(1-t),crown=scale*(.15+t*.9);
 for(let i=0;i<spokes;i++){const a=i*Math.PI*2/spokes;lines.push([at(crown*.35,a),at(crown,a,Math.max(0,rise*(i%2?.7:1)))]);}
 for(let i=0;i<crownCount;i++){
  const a=i*Math.PI*2/crownCount,b=(i+1)*Math.PI*2/crownCount,lowA=at(crown*.35,a,.02),lowB=at(crown*.35,b,.02),topA=at(crown,a,rise*(i%2?.65:1)),topB=at(crown,b,rise*(i%2?1:.65));
  triangles.push([lowA,lowB,topA],[lowB,topB,topA]);
 }
 for(let i=0;i<(compact?6:Math.max(6,Math.round(24*detail)));i++){
  const a=random()*Math.PI*2,speed=(compact?.15+random()*.3:.7+random()*2)*scale,vz=(compact?1.2+random()*.5:3+random()*3)*Math.sqrt(scale),radius=(.025+random()*.035)*scale,age=e.age;
  const height=vz*age-GRAVITY*age*age/2;if(height<=0)continue;
  const drift=(e.direction??0),p={x:e.x+Math.cos(a)*speed*age+Math.cos(drift)*scale*.15*age,y:e.y+Math.sin(a)*speed*age+Math.sin(drift)*scale*.15*age,z:z+height};
  droplets.push({...p,radius});
 }
 return {lines,droplets,triangles,alpha:(1-t)**1.5};
}
