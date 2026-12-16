const cache=new WeakMap(),CELL=32;
export const COAST_COLORS=Object.freeze(['#71844a','#c5b782','#969b8d','#906c46','#c6b898','#a45f45','#394b4a']);

/** Immutable rectangles are shared by collision, ray tests and both camera views. */
export function coastalBoxes(coast){return coastalData(coast).boxes;}
function coastalData(coast){
 let value=cache.get(coast);if(value)return value;
 const boxes=coast.rects.map(([x,y,w,h,material])=>({x,y,w,h,z:-40,top:material===3?1.4:1.2,material,land:true}));
 boxes.push(...coast.props.map(([x,y,w,h,z,top,material])=>({x,y,w,h,z,top,material,land:false})));
 const cells=new Map();for(const box of boxes)for(let x=Math.floor(box.x/CELL);x<=Math.floor((box.x+box.w)/CELL);x++)for(let y=Math.floor(box.y/CELL);y<=Math.floor((box.y+box.h)/CELL);y++){const key=x+':'+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(box);}
 value={boxes,cells};cache.set(coast,value);return value;
}
export function coastalCandidates(coast,left,bottom,right,top){
 const result=new Set(),{cells}=coastalData(coast);
 for(let x=Math.floor(left/CELL);x<=Math.floor(right/CELL);x++)for(let y=Math.floor(bottom/CELL);y<=Math.floor(top/CELL);y++)for(const box of cells.get(x+':'+y)??[])if(box.x<=right&&box.x+box.w>=left&&box.y<=top&&box.y+box.h>=bottom)result.add(box);
 return result;
}
export function coastalSegmentHit(coast,a,b){
 if(!coast)return null;let first=null;
 for(const box of coastalCandidates(coast,Math.min(a.x,b.x),Math.min(a.y,b.y),Math.max(a.x,b.x),Math.max(a.y,b.y))){
  let lo=0,hi=1;
  for(const [axis,min,max]of [['x',box.x,box.x+box.w],['y',box.y,box.y+box.h],['z',box.z,box.top]]){
   const start=a[axis]??0,delta=(b[axis]??0)-start;
   if(Math.abs(delta)<1e-10){if(start<min||start>max){hi=-1;break;}continue;}
   const one=(min-start)/delta,two=(max-start)/delta;lo=Math.max(lo,Math.min(one,two));hi=Math.min(hi,Math.max(one,two));if(lo>hi)break;
  }
  if(lo<=hi&&(first===null||lo<first))first=lo;
 }
 return first;
}
