import {coastalBoxes,COAST_COLORS} from '../../naval/src/coastal-geometry.mjs';
const face=(ctx,points,color)=>{ctx.fillStyle=color;ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fill();};
export function drawCoastalP45(host,state,items){
 const coast=state.map?.coast;if(!coast)return;
 const {ctx}=host;
 for(const b of coastalBoxes(coast)){
  const bottom=b.land?0:b.z,top=host.overview?0:b.top;
  const corners=[[b.x,b.y],[b.x+b.w,b.y],[b.x+b.w,b.y+b.h],[b.x,b.y+b.h]],upper=corners.map(([x,y])=>host.project(x,y,top));
  if(Math.max(...upper.map(p=>p.x))<0||Math.min(...upper.map(p=>p.x))>host.width||Math.max(...upper.map(p=>p.y))+(top-bottom)*host.unit*host.camera.zoom<0||Math.min(...upper.map(p=>p.y))>host.height)continue;
  const lower=corners.map(([x,y])=>host.project(x,y,bottom)),color=COAST_COLORS[b.material];
  items.push({depth:host.project(b.x+b.w/2,b.y).y,draw:()=>{
   ctx.save();if(!host.overview){face(ctx,[lower[0],lower[1],upper[1],upper[0]],'#5a5b48');face(ctx,[lower[1],lower[2],upper[2],upper[1]],'#77745b');}
   face(ctx,upper,color);ctx.restore();
  }});
 }
 const p=coast.ports[0],anchor=host.project(p.x+28,p.y+14,1.4);
 if(anchor.x>0&&anchor.x<host.width&&anchor.y>30&&anchor.y<host.height)items.push({depth:Infinity,draw:()=>{ctx.save();ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.fillStyle='#f2dba1';ctx.fillText(p.name,anchor.x,anchor.y-26);ctx.restore();}});
}
