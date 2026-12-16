// One bit per native texel, in atlas row order from north to south.
export function roofAlphaRows(pixels,width,slot){
 const left=slot%30*34+1,top=Math.floor(slot/30)*34+1,rows=[];
 for(let y=0;y<32;y++){
  let bits=0;
  for(let x=0;x<32;x++)if(pixels[((top+y)*width+left+x)*4+3]>=128)bits|=1<<x;
  rows.push(bits>>>0);
 }
 return rows.every(n=>n===0xffffffff)?null:rows;
}
export const roofCell=(x,y,floor)=>(floor*2049+y)*2049+x;
export function unpackRoofCoverage(data,cx,cy){
 if(!data)return null;
 const {tiles,masks}=data;
 if(!Array.isArray(tiles)||tiles.length%4||tiles.length>65536||!Array.isArray(masks)||masks.length>4096||
    masks.some(m=>!Array.isArray(m)||m.length!==32||m.some(n=>!Number.isInteger(n)||n<0||n>0xffffffff)))throw Error('Invalid roof coverage.');
 const cells=new Map();
 for(let i=0;i<tiles.length;i+=4){
  const [x,y,floor,mask]=tiles.slice(i,i+4);
  if(![x,y,floor,mask].every(Number.isInteger)||x<cx*32||x>=cx*32+32||y<cy*32||y>=cy*32+32||floor<0||floor>15||mask<0||mask>=masks.length)throw Error('Invalid roof tile.');
  cells.set(roofCell(x,y,floor),masks[mask]);
 }
 return cells;
}
export function coveredRoofPoint(r,x,y){
 const u=Math.min(r[0]+r[2]-1e-9,x)-(r.roofDx??0),v=Math.min(r[1]+r[3]-1e-9,y)-(r.roofDy??0);
 const tx=Math.floor(u),ty=Math.floor(v),mask=r.roofCoverage.get(roofCell(tx,ty,r[9]));
 return !mask||Boolean(mask[31-Math.floor((v-ty)*32)]&(1<<Math.floor((u-tx)*32)));
}

// Merge identical runs on adjacent pixel rows for the orbit camera's box probes.
const rectangleCache=new WeakMap();
export function roofRectangles(mask){
 if(rectangleCache.has(mask))return rectangleCache.get(mask);
 const result=[];let previous=new Map();
 for(let y=0;y<32;y++){
  const next=new Map();
  for(let x=0;x<32;){
   if(!(mask[y]&(1<<x))){x++;continue;}
   const left=x++;
   while(x<32&&(mask[y]&(1<<x)))x++;
   const key=left*33+x,rect=previous.get(key)??[left/32,y/32,x/32,0];
   if(!previous.has(key))result.push(rect);
   rect[3]=(y+1)/32;next.set(key,rect);
  }
  previous=next;
 }
 rectangleCache.set(mask,result);return result;
}
