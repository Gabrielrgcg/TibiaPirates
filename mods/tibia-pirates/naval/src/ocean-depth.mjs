import {CAVE_EARTH_HEIGHT,CAVE_WALL_RENDER_HEIGHT,LAND_LAST_FLOOR,LAND_SURFACE_FLOOR,landFloorHeight} from './land-surfaces.mjs';

export const DEEP_BED=landFloorHeight(LAND_LAST_FLOOR);
export const OCEAN_COVER=.12;
export const WORLD_OCEAN_RISE=.15;
const MIN_SHELF_DEPTH=.5;
const coast=0,tile=1,wall=2,hull=3;
const blend=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

// Runs carry x, y, width, source kind, editable model ID and roof elevation in mm.
export function depthSource(r,aboard){
 const [, ,floor,model,,id]=r;
 if(floor<LAND_SURFACE_FLOOR)return null;
 if(floor===LAND_SURFACE_FLOOR){
  if(aboard||model!==22&&model!==24)return null;
  return [coast,id,0];
 }
 // A plank lower deck belongs to the vessel. Stone rooms below the same hull still count.
 if(aboard&&floor===8&&(id===405||id>=4883&&id<=4905))return null;
 const z=landFloorHeight(floor);
 if(model===22)return [tile,id,Math.round((z+CAVE_WALL_RENDER_HEIGHT)*1000)];
 if(model===23)return [tile,id,Math.round((landFloorHeight(floor,true)+Math.max(0,...r.slice(6,10)))*1000)];
 if(model===24)return [tile,id,Math.round((z+Math.min(CAVE_EARTH_HEIGHT,r[6]??CAVE_EARTH_HEIGHT))*1000)];
 if(model<22)return [wall,id,Math.round((z+(r[8]??0)+Math.min(CAVE_WALL_RENDER_HEIGHT,r[6]||CAVE_WALL_RENDER_HEIGHT))*1000)];
 return null;
}

// A two-pass chamfer distance uses tenths of a tile and is independent of streaming order.
function distances(a,stride){
 for(let i=0;i<a.length;i++){
  const x=i%stride;
  if(x)a[i]=Math.min(a[i],a[i-1]+10);
  if(i>=stride)a[i]=Math.min(a[i],a[i-stride]+10,x?a[i-stride-1]+14:32000,x+1<stride?a[i-stride+1]+14:32000);
 }
 for(let i=a.length-1;i>=0;i--){
  const x=i%stride;
  if(x+1<stride)a[i]=Math.min(a[i],a[i+1]+10);
  if(i+stride<a.length)a[i]=Math.min(a[i],a[i+stride]+10,x?a[i+stride-1]+14:32000,x+1<stride?a[i+stride+1]+14:32000);
 }
}
function channels(coasts,channel,start,count,step){
 let bank=-1;
 for(let n=0;n<count;n++){
  if(coasts[start+n*step])continue;
  if(bank>=0&&n-bank<=24)for(let j=bank+1;j<n;j++){
   const d=Math.min(j-bank,n-j);
   channel[start+j*step]=Math.max(channel[start+j*step],Math.min(3,d));
  }
  bank=n;
 }
}
export class OceanProfile{
 constructor(width,height,runs,placements,seaLevel=0){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>2048||height>2048||!(runs instanceof Int16Array)||runs.length%6)throw Error('Invalid ocean depth sources.');
  this.ceilingMm=Math.floor((seaLevel-MIN_SHELF_DEPTH)*1000+1e-9);
  this.width=width+1;this.rows=height+1;this.runs=runs;this.update(placements);
 }
 update(placements){
  const stride=this.width,count=stride*this.rows,baseline=Math.round(DEEP_BED*1000);
  const shores=new Int16Array(count).fill(32000),ships=shores.slice(),channel=new Uint8Array(count);
  let highest=baseline;
  const roofs=new Int16Array(count).fill(baseline),runs=this.runs;
  for(let k=0;k<runs.length;k+=6){
   const x=runs[k],y=runs[k+1],w=runs[k+2],kind=runs[k+3],id=runs[k+4]&65535,z=runs[k+5];
   const offset=placements?.entries[(kind===wall?'wall:':'tile:')+id];
   const dx=offset?.[0]??0,dy=offset?.[1]??0,dz=offset?.[2]??0;
   const roof=Math.min(this.ceilingMm,Math.ceil(z+1000*(dz+OCEAN_COVER)));
   if(kind===tile||kind===wall)highest=Math.max(highest,roof);
   const left=Math.max(0,Math.floor(x+dx)),right=Math.min(stride-1,Math.ceil(x+w+dx));
   for(let v=Math.max(0,Math.floor(y+dy));v<=Math.min(this.rows-1,Math.ceil(y+1+dy));v++){
    for(let i=v*stride+left;i<=v*stride+right;i++){
     if(kind===coast)shores[i]=0;
     else if(kind===hull)ships[i]=0;
     else roofs[i]=Math.max(roofs[i],roof);
    }
   }
  }
  for(let y=0;y<this.rows;y++)channels(shores,channel,y*stride,stride,1);
  for(let x=0;x<stride;x++)channels(shores,channel,x,this.rows,stride);
  distances(shores,stride);distances(ships,stride);
  const bed=new Int16Array(count);
  for(let i=0;i<count;i++){
   const d=shores[i]/10;
   let z=-.5-2.6*blend(d/11)+(DEEP_BED+3.1)*blend((d-11)/12);
   if(channel[i])z=Math.min(z,-.5-2.5*blend(channel[i]/3));
   z=Math.min(z,-3+3*blend(ships[i]/40));
   bed[i]=Math.max(roofs[i],Math.min(this.ceilingMm,Math.round(z*1000)));
  }
  // Dilate the highest roof outwards, then round its edge over up to eight tiles.
  let previous=roofs,next=new Int16Array(count);
  for(let radius=1;radius<=8;radius++){
   const drop=Math.round(15000*blend(radius/8));
   for(let i=0;i<count;i++){
    const x=i%stride;
    let high=previous[i];
    if(x)high=Math.max(high,previous[i-1]);
    if(x+1<stride)high=Math.max(high,previous[i+1]);
    if(i>=stride)high=Math.max(high,previous[i-stride]);
    if(i+stride<count)high=Math.max(high,previous[i+stride]);
    next[i]=high;bed[i]=Math.max(bed[i],high-drop);
   }
   [previous,next]=[next,previous];
  }
  this.heights=bed;this.highest=Math.max(Math.min(-.5,this.ceilingMm/1000),highest/1000);
 }
 at(x,y){
  const u=Math.floor(x),v=Math.floor(y),dx=x-u,dy=y-v;
  const sw=this.height(u,v),se=this.height(u+1,v),nw=this.height(u,v+1),ne=this.height(u+1,v+1);
  return dx+dy<=1?sw+dx*(se-sw)+dy*(nw-sw):ne+(1-dx)*(nw-ne)+(1-dy)*(se-ne);
 }
 height(x,y){return this.heights[Math.min(this.rows-1,Math.max(0,y))*this.width+Math.min(this.width-1,Math.max(0,x))]/1000;}
}
