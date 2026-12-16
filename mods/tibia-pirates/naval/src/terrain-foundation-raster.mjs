const density=8;
export const foundationProjection=p=>({x:p.x-p.z*.5,y:-p.y-p.z*.5});
const edge=(a,b,x,y)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);

/** Static, native P45 raster. The existing water pass applies depth tint, waves and occlusion. */
export function foundationRaster(geometry){
  const {positions,colors}=geometry,vertices=[];
  for(let i=0;i<positions.length;i+=3){const p={x:positions[i],y:positions[i+1],z:positions[i+2]},q=foundationProjection(p);vertices.push({...p,sx:q.x*density,sy:q.y*density});}
  const left=Math.floor(Math.min(...vertices.map(p=>p.sx)))-1,top=Math.floor(Math.min(...vertices.map(p=>p.sy)))-1;
  const width=Math.ceil(Math.max(...vertices.map(p=>p.sx)))-left+1,height=Math.ceil(Math.max(...vertices.map(p=>p.sy)))-top+1;
  const pixels=new Uint8ClampedArray(width*height*4),heights=new Uint8Array(pixels.length),depths=new Float32Array(width*height).fill(-Infinity);
  const min=Math.min(...vertices.map(p=>p.z)),span=Math.max(.0001,Math.max(...vertices.map(p=>p.z))-min);
  for(let i=0;i<vertices.length;i+=3){
    const tri=vertices.slice(i,i+3),[a,b,c]=tri.map(p=>({x:p.sx-left,y:p.sy-top})),area=edge(a,b,c.x,c.y);
    if(area>=-1e-8)continue;
    const [p,q,r]=tri,ab=[q.x-p.x,q.y-p.y,q.z-p.z],ac=[r.x-p.x,r.y-p.y,r.z-p.z],n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
    const shade=.64+.36*Math.max(0,(-.6*n[0]-.8*n[1]+1.5*n[2])/Math.hypot(...n)/1.8027756);
    for(let y=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y)));y<=Math.min(height-1,Math.ceil(Math.max(a.y,b.y,c.y)));y++)for(let x=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x)));x<=Math.min(width-1,Math.ceil(Math.max(a.x,b.x,c.x)));x++){
      const u=edge(b,c,x+.5,y+.5)/area,v=edge(c,a,x+.5,y+.5)/area,w=1-u-v;if(Math.min(u,v,w)<-1e-7)continue;
      const z=p.z*u+q.z*v+r.z*w,depth=(p.x*u+q.x*v+r.x*w)-(p.y*u+q.y*v+r.y*w)+2*z,index=y*width+x;
      if(depth<depths[index])continue;depths[index]=depth;
      for(let channel=0;channel<3;channel++)pixels[index*4+channel]=colors[i*3+channel]*shade*255;
      pixels[index*4+3]=255;const encoded=Math.round((z-min)/span*65535);heights[index*4]=encoded>>8;heights[index*4+1]=encoded&255;heights[index*4+3]=255;
    }
  }
  return {width,height,pixels,clipped:false,surface:{x:-left,y:-top,scale:density,heights:{pixels:heights,min,span,bounds:{left:0,top:0,width,height}}}};
}

export function foundationWaterBody(entry,view){
  const p=view.project(entry.island.x,entry.island.y),u=view.unit*view.camera.zoom;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const ring of entry.geometry.rings)for(const point of ring){const q=foundationProjection(point);left=Math.min(left,p.x+q.x*u);right=Math.max(right,p.x+q.x*u);top=Math.min(top,p.y+q.y*u);bottom=Math.max(bottom,p.y+q.y*u);}
  if(right<0||left>view.width||bottom<0||top>view.height)return null;
  const c=entry.island,height=view.seaLevelAt(c),dx=(view.seaLevelAt({x:c.x+1,y:c.y})-view.seaLevelAt({x:c.x-1,y:c.y}))/2,dy=(view.seaLevelAt({x:c.x,y:c.y+1})-view.seaLevelAt({x:c.x,y:c.y-1}))/2;
  return {id:'island:'+entry.id+':foundation',x:p.x,y:p.y,z:0,scale:u/density,worldScale:1,opacity:1,outlineFade:0,seabed:entry.geometry.seabed,plane:{height,dx,dy},procedural:{key:'foundation:'+entry.signature,raster:()=>foundationRaster(entry.geometry)}};
}
