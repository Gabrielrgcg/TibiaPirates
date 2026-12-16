/** Reuse adjacent compatible clip scopes without changing Canvas path coverage or item order. */
export class WaterHullMasks {
 constructor(){this.selections=new Map();}
 begin(shapes,width,height){this.selections.clear();this.shapes=shapes;this.width=width;this.height=height;this.applications=0;this.coverage=new Map();for(const shape of shapes)this.coverage.set(shape,[shape.hull,...shape.holes].map(preparePolygon));}
 selection(depth,bounds=null){
  const indices=[];for(let i=0;i<this.shapes.length;i++)if(depth===null||depth<=this.shapes[i].depth)indices.push(i);
  if(!indices.length)return null;
  const key=indices.join(':');let mask=this.selections.get(key);
  if(!mask){mask=indices.map(i=>this.shapes[i]);this.selections.set(key,mask);}
  if(bounds&&!mask.some(s=>this.coverage.get(s).some(p=>preparedOverlap(p,bounds))))return null;
  return mask;
 }
 clip(ctx,mask){
  ctx.beginPath();ctx.rect(0,0,this.width,this.height);
  for(const shape of mask)for(const polygon of [shape.hull,...shape.holes]){
   polygon.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
  }
  // Keep the original immediate path: Path2D can round differently at fractional DPR.
  ctx.clip('evenodd');this.applications++;
 }
 clipBounds(ctx,{minX,minY,maxX,maxY}){
  const x=(minX+maxX)/2,y=(minY+maxY)/2,w=maxX-minX,h=maxY-minY;
  ctx.beginPath();ctx.rect(0,0,this.width,this.height);ctx.clip();
  // A small nonrectangular clip retains Canvas's clipped-primitive AA path outside hulls.
  ctx.beginPath();ctx.moveTo(x,y-h);ctx.lineTo(x+w,y);ctx.lineTo(x,y+h);ctx.lineTo(x-w,y);ctx.closePath();ctx.clip('evenodd');
 }
}

function preparePolygon(points){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const p of points){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}
 return {points,minX,minY,maxX,maxY,axes:null};
}
function preparedOverlap(polygon,bounds){
 const {points}=polygon,{minX,minY,maxX,maxY}=bounds;
 if(!points.length||polygon.maxX<minX||polygon.minX>maxX||polygon.maxY<minY||polygon.minY>maxY)return false;
 if(!polygon.axes){
  polygon.axes=[];
  for(let i=0;i<points.length;i++){
   const a=points[i],b=points[(i+1)%points.length],nx=a.y-b.y,ny=b.x-a.x;
   let low=Infinity,high=-Infinity;for(const p of points){const d=p.x*nx+p.y*ny;low=Math.min(low,d);high=Math.max(high,d);}
   polygon.axes.push({nx,ny,low,high});
  }
 }
 for(const {nx,ny,low,high}of polygon.axes){
  const boxLow=(nx<0?maxX:minX)*nx+(ny<0?maxY:minY)*ny,boxHigh=(nx<0?minX:maxX)*nx+(ny<0?minY:maxY)*ny;
  if(high<boxLow-1e-8||low>boxHigh+1e-8)return false;
 }
 return true;
}
/** A separating axis proves disjointness; partially visible/crossing polygons always survive. */
export function polygonBoxOverlap(points,bounds){return preparedOverlap(preparePolygon(points),bounds);}
