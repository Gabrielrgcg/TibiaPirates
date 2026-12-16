import {surfaceHeight,LAND_BODY,LAND_SLAB_THICKNESS} from './land-surfaces.mjs';

function subtract(box,cut){
 const x=Math.max(box[0],cut[0]),y=Math.max(box[1],cut[1]),z=Math.max(box[4],cut[4]),right=Math.min(box[0]+box[2],cut[0]+cut[2]),top=Math.min(box[1]+box[3],cut[1]+cut[3]),ceiling=Math.min(box[5],cut[5]);
 if(x>=right||y>=top||z>=ceiling)return [box];const out=[];
 const put=(a,b,c,d,e,f)=>{if(c-a>.001&&d-b>.001&&f-e>.001)out.push([a,b,c-a,d-b,e,f,...box.slice(6)]);};
 put(box[0],box[1],x,box[1]+box[3],box[4],box[5]);put(right,box[1],box[0]+box[2],box[1]+box[3],box[4],box[5]);
 put(x,box[1],right,y,box[4],box[5]);put(x,top,right,box[1]+box[3],box[4],box[5]);
 put(x,y,right,top,box[4],z);put(x,y,right,top,ceiling,box[5]);return out;
}
/** Source stairs cross supporting walls in 2D. Carve the same headroom in physics and meshes. */
export class StairCuts{
 constructor(stairs=[],passages=[]){
  this.cells=new Map();for(const r of stairs){const horizontal=r[5]!==r[6],lo=horizontal?r[0]:r[1],length=horizontal?r[2]:r[3],cuts=[];
   const ascending=(horizontal?r[6]:r[8])>r[5],start=ascending?-.2:-1,end=length+(ascending?1:.2),radius=LAND_BODY.radius;
   for(let t=start;t<end;t+=.125){
    const a=lo+t,b=Math.min(lo+t+.125,lo+end),x=horizontal?a:r[0],y=horizontal?r[1]:a,w=horizontal?b-a:r[2],h=horizontal?r[3]:b-a,heights=[surfaceHeight(r,x-radius,y-radius),surfaceHeight(r,x+w+radius,y+h+radius)];
    cuts.push([x,y,w,h,Math.min(...heights)-.3,Math.max(...heights)+1.8]);
   }
   for(const cut of cuts)this.add(cut);
  }
  // Edited earth caps can extend down from the floor above an existing ladder mouth.
  for(const p of passages)if(p[9]==='ladder'&&!p[10])for(const i of [1,5]){
   const [x,y,z,floor]=p.slice(i,i+4);
   this.add([x-.5,y-.5,1,1,z,z+LAND_BODY.height+LAND_BODY.step,'terrain:'+(floor-1)+':']);
  }
 }
 add(cut){
  for(let x=Math.floor(cut[0]/4);x<=Math.floor((cut[0]+cut[2])/4);x++)for(let y=Math.floor(cut[1]/4);y<=Math.floor((cut[1]+cut[3])/4);y++){
   const key=x+':'+y;if(!this.cells.has(key))this.cells.set(key,[]);this.cells.get(key).push(cut);
  }
 }
 clip(box){
  const cuts=new Set();for(let x=Math.floor(box[0]/4);x<=Math.floor((box[0]+box[2])/4);x++)for(let y=Math.floor(box[1]/4);y<=Math.floor((box[1]+box[3])/4);y++)for(const cut of this.cells.get(x+':'+y)??[])cuts.add(cut);
  let boxes=[box];for(const cut of cuts)if(!cut[6]||box[7]?.startsWith(cut[6]))boxes=boxes.flatMap(b=>subtract(b,cut));return boxes;
 }
}

/** Keep floors above the low end; cut only where the rising body needs headroom. */
export function stairOpensFloor(r,x,y,height,floor){
 if(r[9]-1!==floor||x+1<=r[0]||x>=r[0]+r[2]||y+1<=r[1]||y>=r[1]+r[3])return false;
 const left=Math.max(x,r[0]),right=Math.min(x+1,r[0]+r[2]),bottom=Math.max(y,r[1]),top=Math.min(y+1,r[1]+r[3]);
 return Math.max(...[[left,bottom],[right,bottom],[right,top],[left,top]].map(([a,b])=>surfaceHeight(r,a,b)))+LAND_BODY.height+LAND_SLAB_THICKNESS>=height;
}
