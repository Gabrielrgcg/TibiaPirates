import {LAND_BODY,LAND_GROUND_HEIGHT,LAND_SURFACE_FLOOR,oceanFloorHeight,triangleSurface} from './land-surfaces.mjs';
import {DEEP_BED} from './ocean-depth.mjs';

const size=32,epsilon=1e-7;
export const SHELF_RUN=3;
// The bounded mainland fits in signed 16-bit coordinates, including its exterior halo.
const tileKey=(x,y)=>(x<<16)|(y&0xffff);
const horizontalEdge=(x,y)=>2*tileKey(x,y),verticalEdge=(x,y)=>2*tileKey(x,y)+1;
const sectorEdges=new WeakMap(),sectorWater=new WeakMap(),sectorHighTerrain=new WeakMap();
const surfaceWall=/^-?\d+:-?\d+:7:\d+$/;
export const EMPTY_SEA=Object.freeze({waters:[],surfaces:[],solids:[],refs:[]});
export const hasOpenOcean=index=>Boolean(index.vertical&&index.shoreline);

// Index just the exterior edges of authored bank triangles. The original native
// curve can cross an edge more than once, particularly in narrow channels.
function shoreEdges(sector){
 let index=sectorEdges.get(sector);if(index)return index;
 index={tiles:new Set(),fringe:new Set(),shelf:null,corners:new Map(),edges:new Map()};
 const bank=sector.banks;
 for(let i=0;bank&&i<bank.length;i++){
  if(bank.metadata[2*i]!==LAND_SURFACE_FLOOR)continue;
  const a=bank.data.subarray(15*i+6,15*i+15),x=Math.floor((a[0]+a[3]+a[6])/3),y=Math.floor((a[1]+a[4]+a[7])/3);
  const tile=tileKey(x,y);
  if(!index.tiles.has(tile)){
   index.tiles.add(tile);
   for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)index.fringe.add(tileKey(x+i,y+j));
  }
  for(let j=0;j<9;j+=3){
   const u=a[j],v=a[j+1],z=a[j+2],ix=Math.round(u),iy=Math.round(v);
   const vertical=Math.abs(ix-u)<epsilon,horizontal=Math.abs(iy-v)<epsilon;
   if(vertical&&horizontal){
    const key=tileKey(ix,iy);index.corners.set(key,Math.min(z,index.corners.get(key)??Infinity));
   }else if(vertical||horizontal){
    const key=vertical?verticalEdge(ix,y):horizontalEdge(x,iy);
    let points=index.edges.get(key);if(!points){points=new Map();index.edges.set(key,points);}
    const t=vertical?v-y:u-x;points.set(t,Math.min(z,points.get(t)??Infinity));
   }
  }
 }
 sectorEdges.set(sector,index);return index;
}

// With a depth profile, off-bank heights come from the profile itself.
function addShelfDistances(index){
 if(index.shelf)return;
 index.shelf=new Map();
 for(const key of index.corners.keys()){
  const x=key>>16,y=key<<16>>16;
  for(let j=-SHELF_RUN;j<=SHELF_RUN;j++)for(let i=-SHELF_RUN;i<=SHELF_RUN;i++){
   const d=Math.hypot(i,j);
   if(d>=SHELF_RUN)continue;
   const k=tileKey(x+i,y+j);index.shelf.set(k,Math.min(d,index.shelf.get(k)??Infinity));
   for(let a=-1;a<=0;a++)for(let c=-1;c<=0;c++)index.fringe.add(tileKey(x+i+a,y+j+c));
  }
 }
}

export function oceanNeighbours(cache,x,y){
 const sectors=[];
 for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)sectors.push(cache.get((x+i)+':'+(y+j)));
 return sectors;
}

function paint(coverage,x,y,row,value){
 const left=Math.max(0,Math.ceil(row[0]-x-.5)),right=Math.min(size,Math.ceil(row[0]+row[2]-x-.5));
 if(right<=left)return;
 for(let j=Math.max(0,Math.ceil(row[1]-y-.5));j<Math.min(size,Math.ceil(row[1]+row[3]-y-.5));j++)coverage.fill(value,j*size+left,j*size+right);
}
// Some native mountain models contain only their elevated top. Preserve the
// solid land below it when a swimmer looks up from a neighboring wet column.
function highTerrain(sector,x,y){
 if(sectorHighTerrain.has(sector))return sectorHighTerrain.get(sector);
 let heights=null;
 for(const [i,id] of (sector.refs??[]).entries()){
  const k=i*7,z=sector.solids[k+4];
  if(z<=LAND_GROUND_HEIGHT+LAND_BODY.step||!id.startsWith('terrain:7:'))continue;
  heights??=new Float64Array(size*size);
  paint(heights,x,y,sector.solids.slice(k,k+4),z);
 }
 if(heights)for(let k=0;k<sector.surfaces.length;k+=10)
  if(sector.surfaces[k+9]===LAND_SURFACE_FLOOR)paint(heights,x,y,sector.surfaces.slice(k,k+4),0);
 sectorHighTerrain.set(sector,heights);return heights;
}
// Mainland exports omit the plain sea outside the native coastal detail. On that
// map, unoccupied surface columns are ocean; a missing streamed sector is unknown.
export function oceanCoverage(sector,x,y,level,openSea=false){
 const saved=sectorWater.get(sector);if(saved?.level===level&&saved.openSea===openSea)return saved.cells;
 const cells=new Uint8Array(size*size);
 if(openSea){
  cells.fill(1);
  const s=sector.surfaces??[];
  for(let i=0;i<s.length;i+=10)if(s[i+9]===7)paint(cells,x,y,s.slice(i,i+4),0);
  const raisedTerrain=[],wallCells=new Set();
  for(const [i,id] of (sector.refs??[]).entries()){
   const k=i*7;
   if(surfaceWall.test(id)){
    const a=Math.floor(sector.solids[k]+sector.solids[k+2]/2)-x,b=Math.floor(sector.solids[k+1]+sector.solids[k+3]/2)-y;
    if(a>=0&&a<size&&b>=0&&b<size)wallCells.add(b*size+a);
   }else if(/^(?:terrain:7:|prop:-?\d+:-?\d+:7:)/.test(id)){
    const rect=sector.solids.slice(k,k+4);
    if(sector.solids[k+4]<=LAND_GROUND_HEIGHT+LAND_BODY.step)paint(cells,x,y,rect,0);
    else if(id.startsWith('terrain:'))raisedTerrain.push(rect);
   }
  }
  // A mountain cap counts as land except where it overhangs a bare waterfront wall.
  const underWalls=raisedTerrain.length?[...wallCells].filter(i=>cells[i]):[];
  for(const r of raisedTerrain)paint(cells,x,y,r,0);
  for(const i of underWalls)cells[i]=1;
 }
 for(const row of sector.waters)if(row[5]===LAND_SURFACE_FLOOR)paint(cells,x,y,row,Math.abs(row[4]-level)<.001?1:0);
 sectorWater.set(sector,{level,openSea,cells});return cells;
}
const wallReach=new WeakMap();
export function oceanIntersects(sector,x,y,level,openSea,left,bottom,right,top){
 const cells=oceanCoverage(sector,x,y,level,openSea);
 let pad=wallReach.get(sector);
 if(pad===undefined){
  // A waterfront jamb can extend beyond its wet centre tile; its foundation has a 4 cm lip.
  let reach=0;
  for(const [i,id] of (sector.refs??[]).entries()){
   if(surfaceWall.test(id))reach=Math.max(reach,sector.solids[i*7+2]/2,sector.solids[i*7+3]/2);
  }
  pad=reach+.041;wallReach.set(sector,pad);
 }
 const first=Math.max(0,Math.floor(left-x-pad)),last=Math.min(size-1,Math.floor(right-x+pad));
 for(let row=Math.max(0,Math.floor(bottom-y-pad));row<=Math.min(size-1,Math.floor(top-y+pad));row++){
  for(let col=first;col<=last;col++)if(cells[row*size+col])return true;
 }
 return false;
}

export function oceanFloorRuns(sector,x,y,level,openings=[],neighbours=[sector],openSea=false,profile=null){
 const coverage=oceanCoverage(sector,x,y,level,openSea).slice();
 for(const r of openings)paint(coverage,x,y,r,0);
 if(!coverage.includes(1))return {coverage,rows:[],walls:[],caps:[]};
 const indices=neighbours.filter(Boolean).map(shoreEdges).filter(s=>s.tiles.size);
 if(!profile)for(const index of indices)addShelfDistances(index);
 const height=profile?DEEP_BED:oceanFloorHeight(level),rows=[],bank=shoreEdges(sector);
 const corner=(u,v)=>{let z=Infinity,d=SHELF_RUN;
  const k=tileKey(u,v);
  for(const s of indices){z=Math.min(z,s.corners.get(k)??Infinity);if(!profile)d=Math.min(d,s.shelf.get(k)??SHELF_RUN);}
  return z!==Infinity?Math.max(z,profile?.height(u,v)??z):profile?profile.height(u,v):height+(-.5-height)*(1-d/SHELF_RUN);};
 for(let j=0;j<size;j++){
  let run=null;
  for(let i=0;i<size;i++){
   const u=x+i,v=y+j;
   if(!coverage[j*size+i]||bank.tiles.has(tileKey(u,v))){run=null;continue;}
   const key=tileKey(u,v);
   if(!indices.some(s=>s.fringe.has(key))){
    const sw=profile?profile.height(u,v):height,se=profile?profile.height(u+1,v):sw;
    const ne=profile?profile.height(u+1,v+1):sw,nw=profile?profile.height(u,v+1):sw;
    if(sw===se&&sw===ne&&sw===nw){
     if(run&&run[4]===sw)run[2]++;else{run=[u,v,1,1,sw,0,0,0,0,7];rows.push(run);}
    }else{
     run=null;const base=Math.min(sw,se,ne,nw);rows.push([u,v,1,1,base,sw-base,se-base,ne-base,nw-base,7]);
    }
    continue;
   }
   const corners=[[u,v],[u+1,v],[u+1,v+1],[u,v+1]].map(([a,b])=>[a,b,corner(a,b)]);
   const boundary=[],keys=[horizontalEdge(u,v),verticalEdge(u+1,v),horizontalEdge(u,v+1),verticalEdge(u,v)];
   for(let k=0;k<4;k++){
    boundary.push(corners[k]);
    const points=new Map();
    for(const s of indices)for(const [t,z] of s.edges.get(keys[k])??[])points.set(t,Math.min(z,points.get(t)??Infinity));
    for(const [t,z] of [...points].sort((a,b)=>k<2?a[0]-b[0]:b[0]-a[0]))boundary.push([k%2?corners[k][0]:u+t,k%2?v+t:corners[k][1],Math.max(z,profile?.at(k%2?corners[k][0]:u+t,k%2?v+t:corners[k][1])??z)]);
   }
   const base=corners[0][2];
   if(boundary.every(p=>p[2]===base)){
    if(run&&run[4]===base)run[2]++;else{run=[u,v,1,1,base,0,0,0,0,7];rows.push(run);}continue;
   }
   run=null;
   if(profile&&boundary.length===4){
    const low=Math.min(...corners.map(p=>p[2]));
    rows.push([u,v,1,1,low,...corners.map(p=>p[2]-low),7]);continue;
   }
   const centre=[u+.5,v+.5,corners.reduce((sum,p)=>sum+p[2],0)/4];
   for(let k=0;k<boundary.length;k++)rows.push(triangleSurface([centre,boundary[k],boundary[(k+1)%boundary.length]],7,'',0).r);
  }
 }
 // A mapped bank can dip below a roof. Raise only the submerged facets that
 // intersect the envelope, retaining their original horizontal outline.
 const raisedBanks=new Set();
 for(let i=0;profile&&i<(sector.banks?.length??0);i++){
  if(sector.banks.metadata[i*2]!==7)continue;
  const t=sector.banks.data.subarray(i*15+6,i*15+15);
  const tx=Math.floor((t[0]+t[3]+t[6])/3),ty=Math.floor((t[1]+t[4]+t[7])/3);
  if(!coverage[(ty-y)*size+tx-x])continue;
  const points=[];
  let raised=false;
  for(let j=0;j<9;j+=3){
   const high=Math.max(t[j+2],profile.at(t[j],t[j+1]));
   raised||=high>t[j+2]+epsilon;points.push([t[j],t[j+1],high]);
  }
  if(raised){raisedBanks.add(i);rows.push(triangleSurface(points.reverse(),7,'',0).r);}
 }
 const caps=[],walls=openSea?foundationEdges(sector,x,y,level,coverage,neighbours,openings,caps,height):[];
 return {coverage,rows,walls,caps,raisedBanks};
}

// Emit each wet/dry boundary once, from the wet side. Use the uncut mask
// on the other side: stairs and explicit openings must not acquire a wall.
function foundationEdges(sector,left,bottom,level,coverage,neighbours,openings,caps,low){
 const walls=[],layers=[];
 addWaterfrontWalls(walls,caps,sector,left,bottom,coverage,low);
 const adjacent=(dx,dy)=>dx===0&&dy===0?sector:neighbours.length===9?neighbours[(dy+1)*3+dx+1]:null;
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
  const part=adjacent(dx,dy);
  layers.push(part&&{part,cells:oceanCoverage(part,left+dx*size,bottom+dy*size,level,true),heights:highTerrain(part,left+dx*size,bottom+dy*size)});
 }
 const terrain=layers[4]?.heights;
 if(terrain){
  const heights=terrain.slice();
  for(const rect of openings)paint(heights,left,bottom,rect,0);
  for(let j=0;j<size;j++)for(let i=0;i<size;){
   const start=i,k=j*size+i++,height=heights[k];
   if(!height||coverage[k])continue;
   while(i<size&&heights[j*size+i]===height&&!coverage[j*size+i])i++;
   const rect=[left+start,bottom+j,left+i,bottom+j+1];
   caps.push([...rect,low],[...rect,height-.002]);
  }
 }
 if(layers.every(layer=>!layer||!layer.cells.includes(0)))return walls;
 const banks=shoreEdges(sector).tiles;
 function edge(i,j,dx,dy,x1,y1,x2,y2){
  const u=i+dx,v=j+dy,region=layers[(1+Math.floor(v/size))*3+1+Math.floor(u/size)];
  const index=((v+size)%size)*size+(u+size)%size;
  if(!region||region.cells[index])return;
  const x=left+u+.5,y=bottom+v+.5;
  if(openings.some(r=>x>=r[0]&&y>=r[1]&&x<r[0]+r[2]&&y<r[1]+r[3]))return;
  const surfaces=region.part.surfaces??[];let high=region.heights?.[index]||LAND_GROUND_HEIGHT;
  for(let k=0;k<surfaces.length;k+=10)if(surfaces[k+9]===7&&x>=surfaces[k]&&x<surfaces[k]+surfaces[k+2]&&y>=surfaces[k+1]&&y<surfaces[k+1]+surfaces[k+3]){
   high=surfaces[k+4];break;
  }
  if(high>low)walls.push([left+x1,bottom+y1,left+x2,bottom+y2,low,high,dx,dy,banks.has(tileKey(left+i,bottom+j))]);
 }
 for(let j=0;j<size;j++)for(let i=0;i<size;i++)if(coverage[j*size+i]){
  edge(i,j,-1,0,i,j+1,i,j);edge(i,j,1,0,i+1,j,i+1,j+1);
  edge(i,j,0,-1,i,j,i+1,j);edge(i,j,0,1,i+1,j+1,i,j+1);
 }
 return walls;
}

// Bare structural walls can occupy only a quarter of a wet tile. Carry the
// ground-contact jambs and arms down to the bed, retaining water around them.
function addWaterfrontWalls(walls,caps,sector,left,bottom,coverage,low){
 if(!sector.refs?.length)return;
 const bases=new Map(),boxes=[],solids=sector.solids;
 const hullStart=sector.waters.length-(sector.hullWaterCount??0);
 for(let i=0;i<sector.refs.length;i++){
  const id=sector.refs[i],k=i*7;
  if(!surfaceWall.test(id))continue;
  const x=solids[k],y=solids[k+1],u=x+solids[k+2],v=y+solids[k+3];
  const tx=Math.floor((x+u)/2),ty=Math.floor((y+v)/2);
  if(tx<left||tx>=left+size||ty<bottom||ty>=bottom+size||!coverage[(ty-bottom)*size+tx-left])continue;
  let aboard=false;
  for(let j=hullStart;j<sector.waters.length;j++){
   const [a,b,w,h]=sector.waters[j];
   if(tx>=a&&tx<a+w&&ty>=b&&ty<b+h){aboard=true;break;}
  }
  if(aboard)continue;
  bases.set(id,Math.min(solids[k+4],bases.get(id)??Infinity));boxes.push(i);
 }
 for(const i of boxes){
  const k=i*7,high=solids[k+4];
  if(high<=low||high!==bases.get(sector.refs[i]))continue;
  const x=solids[k],y=solids[k+1],u=x+solids[k+2],v=y+solids[k+3];
  caps.push([x,y,u,v,high-.002]);
  walls.push([x,y,x,v,low,high,1,0],[u,v,u,y,low,high,-1,0],
   [u,y,x,y,low,high,0,1],[x,v,u,v,low,high,0,-1]);
 }
}
