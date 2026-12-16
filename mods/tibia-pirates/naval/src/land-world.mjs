import {unpackRoofCoverage} from './roof-coverage.mjs';
import {OceanProfile,DEEP_BED} from './ocean-depth.mjs';
import {oceanFloorRuns,oceanNeighbours,SHELF_RUN,EMPTY_SEA,hasOpenOcean,oceanCoverage,oceanIntersects} from './ocean-floor.mjs';
import {nearbyOpenings} from './floor-visibility.mjs';
import {PackedBanks} from './packed-banks.mjs';
import {validShoreStandard,shoreWaterHeight} from './shore-banks.mjs';
import {tagLandSurfaces} from './land-surface-items.mjs';
import {regionNode,decodeRegionCells,LAND_PORTAL_LIMIT} from './land-regions.mjs';
import {EMPTY_PLACEMENTS,validatePlacements,shiftSolid,shiftDoor,solidOffset,placementOffset} from '../../fishing/src/world-placements.mjs';
import {trimFloorTop} from '../../fishing/src/world-boundary.mjs';
import {StairCuts} from './land-solids.mjs';
import {mechanismGeometry,validMechanisms} from './land-mechanisms.mjs';
import {fixedHullRim,oceanFloorHeight,earthWallBounds,authoredTerrainHeight,surfaceContains,triangleSurface,surfaceHeight,surfaceNormal,landFloorHeight,LAND_GROUND_HEIGHT,LAND_STOREY_HEIGHT,LAND_SLAB_THICKNESS,LAND_VERTICAL_LAYOUT,LAND_BODY,sourceFloor,floorAtHeight} from './land-surfaces.mjs';
export {surfaceHeight} from './land-surfaces.mjs';
// World coordinates: x east, y north, z up. Surface corners: SW, SE, NE, NW.
export {LAND_BODY} from './land-surfaces.mjs';
export const LAND_LIMITS=Object.freeze({index:4*1048576,sector:1048576,total:64*1048576,cache:16*1048576,clientCache:4*1048576});
const profileGeometry=new WeakMap(),mapWorlds=new WeakMap();
export const registerLand=(profile,geometry)=>profileGeometry.set(profile,geometry);
export function attachLand(world,profile){const geometry=profileGeometry.get(profile);if(geometry){world.land=new LandWorld(geometry);mapWorlds.set(world.map,world.land);}}
export const landForMap=map=>mapWorlds.get(map);
export function bindLandMap(world){if(world.land)mapWorlds.set(world.map,world.land);}
const EPS=1e-6;
const keyAt=(x,y,size)=>`${Math.floor(x/size)}:${Math.floor(y/size)}`;
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
// Older profile exports offset all native-water planes; retain their bytes and correct only cached rows.
function scopedWaterPlanes(rows,standard){
 const offset=standard?.profile?.seaLevel??0;if(!offset||standard.waterScope==='surface')return rows;
 return rows.map(r=>{const base=shoreWaterHeight(r[5]);if(r[5]===7||Math.abs(r[4]-base-offset)>1e-7)return r;const scoped=[...r];scoped[4]=base;return scoped;});
}
export function validateLandIndex(index){
 if(index?.authoredModels!==undefined&&(!Array.isArray(index.authoredModels)||index.authoredModels.length>2048||new Set(index.authoredModels).size!==index.authoredModels.length||index.authoredModels.some(id=>!Number.isInteger(id)||id<1||id>65535)))throw Error('Invalid authored terrain identities.');
 if(index?.shoreline&&!validShoreStandard(index.shoreline))throw Error('Shoreline layout mismatch. Rebuild structures and collision together.');
 if(index?.version!==1||index.size!==32||!/^[a-f0-9]{64}$/.test(index.revision)||!finite(index.width,1,2048)||!finite(index.height,1,2048)||!Array.isArray(index.chunks)||index.chunks.length>4096)throw Error('Invalid land collision index.');
 if(index.vertical&&Object.entries(LAND_VERTICAL_LAYOUT).some(([key,value])=>index.vertical[key]!==value))throw Error('Land vertical layout mismatch. Rebuild collision and structures together.');
 let end=0;const keys=new Set();for(const c of index.chunks){
  if(!Array.isArray(c)||c.length!==4||!c.every(Number.isSafeInteger)||c[0]<0||c[1]<0||c[0]*32>=index.width||c[1]*32>=index.height||c[2]!==end||c[3]<1||c[3]>LAND_LIMITS.sector||keys.has(c[0]+':'+c[1]))throw Error('Invalid land collision sector.');
  keys.add(c[0]+':'+c[1]);end+=c[3];
 }if(end>LAND_LIMITS.total)throw Error('Land collision data exceeds its budget.');
 if(index.stairs&&(!Array.isArray(index.stairs)||index.stairs.length>4096||index.stairs.some(r=>!Array.isArray(r)||r.length!==10||!r.every(Number.isFinite)||r[0]<0||r[1]<0||r[2]<1||r[2]>4||r[3]<1||r[3]>4||r[4]<-40||r[4]>30||r.slice(5,9).some(v=>v<0||v>4)||!Number.isInteger(r[9])||!sourceFloor(r[9]))))throw Error('Invalid land stair metadata.');
 if(index.portals){
  if(!Array.isArray(index.portals)||index.portals.length>LAND_PORTAL_LIMIT)throw Error('Invalid land navigation metadata: portal budget '+index.portals?.length);
  const invalid=index.portals.findIndex(p=>!Array.isArray(p)||p.length!==8||!p.slice(0,2).every(s=>typeof s==='string'&&s.length<32&&/^\d+:\d+\/(?:[0-9]|1[0-5])(?::[0-9]{1,4})?$/.test(s))||!p.slice(2).every((n,i)=>finite(n,i%3===2?-40:0,i%3===2?40:2048)));
  if(invalid>=0)throw Error('Invalid land navigation metadata: row '+invalid+' '+JSON.stringify(index.portals[invalid]));
 }
 if(index.landings&&(!Array.isArray(index.landings)||index.landings.length>4096||index.landings.some(r=>!Array.isArray(r)||r.length!==10||!r.every((n,i)=>finite(n,i===4?-40:0,2048))||r[2]<=0||r[3]<=0||r[2]>4||r[3]>4)))throw Error('Invalid land landings.');
 if(index.boundaries&&(!Array.isArray(index.boundaries)||index.boundaries.length>4096||index.boundaries.some(r=>!Array.isArray(r)||r.length!==3||!r.every((n,i)=>finite(n,i===2?-40:0,2048)))))throw Error('Invalid land boundaries.');
 for(const tiles of [index.holes,index.grates,index.mappedLandings])if(tiles&&(!Array.isArray(tiles)||tiles.length>4096||tiles.some(r=>!Array.isArray(r)||r.length!==3||!r.slice(0,2).every(n=>Number.isInteger(n)&&finite(n,0,2048))||!sourceFloor(r[2]))))throw Error('Invalid land openings.');
 const passageIds=new Set();for(const r of index.passages??[]){if(!Array.isArray(r)||r.length!==11||!/^passage:\d+:\d+:(?:[0-9]|1[0-5])$/.test(r[0])||passageIds.has(r[0])||![r[1],r[2],r[5],r[6]].every(n=>finite(n,0,2048))||![r[3],r[7]].every(n=>finite(n,-40,30))||!sourceFloor(r[4])||!sourceFloor(r[8])||Math.abs(r[4]-r[8])!==1||!['ladder','rope','descend'].includes(r[9])||![0,1].includes(r[10]))throw Error('Invalid land passage.');passageIds.add(r[0]);}if(passageIds.size>4096)throw Error('Land passages exceed their budget.');
 for(const name of ['stairItems','stairCarveItems'])if(index[name]&&(!Array.isArray(index[name])||index[name].length>2048||!index[name].every(n=>Number.isInteger(n)&&finite(n,1,65535))))throw Error('Invalid land item metadata.');
 if(index.regions){if(!Array.isArray(index.regions)||index.regions.length>16384)throw Error('Navigation regions exceed their budget.');for(const r of index.regions){if(!Array.isArray(r)||r.length!==4||!r.slice(0,3).every(Number.isSafeInteger)||r[0]<0||r[1]<0||r[0]>=64||r[1]>=64||!sourceFloor(r[2])||typeof r[3]!=='string'||r[3].length>4096)throw Error('Invalid navigation region.');decodeRegionCells(r[3]);}}
 return index;
}
// Unscoped reads use the basin seen by the upper floor.
export const groundQueryFloor=p=>p.floor??(p.z<=landFloorHeight(8)+LAND_BODY.step?floorAtHeight(p.z):undefined);
function appendCaveWall(solids,wall,left,bottom,right,top,minZ,maxZ){
 for(const r of wall.boxes)if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]<=maxZ&&r[5]>=minZ)solids.push([...r]);
}
const isCrossing=(geometry,r)=>geometry.stairTiles?.get(r[0]+':'+r[1])?.some(row=>row.every((v,i)=>v===r[i]));
function attachSurfaceCoverage(r,chunk,geometry){
 if(chunk.roofCoverage&&Math.abs(r[4]-landFloorHeight(r[9],true))<EPS)r.roofCoverage=chunk.roofCoverage;
 else if(chunk.floorCoverage&&Math.abs(r[4]-landFloorHeight(r[9]))<EPS&&r[5]===0&&r[6]===0&&r[7]===0&&r[8]===0&&!isCrossing(geometry,r))r.roofCoverage=chunk.floorCoverage;
}
// Older exports merged usable openings into the surrounding pavement.
function cutPassageRows(rows,cuts,floorIndex,emit){
 for(const [i,row] of rows.entries()){
  const overlaps=cuts.filter(([x,y,,,floor])=>floor===row[floorIndex]&&x<row[0]+row[2]&&x+1>row[0]&&y<row[1]+row[3]&&y+1>row[1]);
  if(!overlaps.length||floorIndex===9&&row.slice(5,9).some(Boolean)){emit(row,i);continue;}
  for(const rect of trimFloorTop(row.slice(0,4),overlaps))emit([...rect,...row.slice(4)],i);
 }
}
export class LandGeometry{
 constructor(index,{readChunk=null,budget=LAND_LIMITS.cache,placementSource=null,surfaceSource=null,depthRuns=null,oceanRise=0}={}){
  this.surfaceSource=surfaceSource;this.placementSource=placementSource;this.placements=EMPTY_PLACEMENTS;this.placementKey=JSON.stringify(EMPTY_PLACEMENTS.entries);this.hasPlacements=false;this.collisionRevision=0;this.placementEpoch=0;this.placementExtent=0;
  validateLandIndex(index);
  this.grates=new Set((index.grates??[]).map(r=>r.join(':')));
  this.cutGrates=new Map();
  for(const [x,y,f] of index.holes??[])if(this.grates.has([x,y,f].join(':'))){
   const key=keyAt(x,y,32);
   if(!this.cutGrates.has(key))this.cutGrates.set(key,[]);
   this.cutGrates.get(key).push([x,y,f]);
  }
  this.mappedLandings=new Set((index.mappedLandings??[]).map(r=>r.join(':')));
  if(this.grates.size)index={...index,holes:(index.holes??[]).filter(r=>!this.grates.has(r.join(':'))),passages:(index.passages??[]).filter(p=>p[9]!=='descend'||!this.grates.has([Math.floor(p[1]),Math.floor(p[2]),p[4]].join(':')))};
  this.index=index;this.oceanProfile=depthRuns?new OceanProfile(index.width,index.height,depthRuns,this.placements,(index.shoreline?.profile?.seaLevel??0)+oceanRise):null;this.authoredModels=new Set(index.authoredModels??[]);this.readChunk=readChunk;this.budget=budget;this.bytes=0;this.cache=new Map();this.descriptors=new Map(index.chunks.map(c=>[c[0]+':'+c[1],c]));this.requests=new Set();this.pinned=new Set();this.knownBytes=new Map();this.installs=this.evictions=0;
  this.regionIndex=new Map((index.regions??[]).map(([x,y,z,data])=>[x+':'+y+'/'+z,data]));this.regionCache=new Map();this.portals=new Map();for(const p of index.portals??[]){for(const [a,b,from,to]of [[p[0],p[1],p.slice(2,5),p.slice(5,8)],[p[1],p[0],p.slice(5,8),p.slice(2,5)]]){if(!this.portals.has(a))this.portals.set(a,[]);this.portals.get(a).push({node:b,from,to});}}
  this.stairTiles=new Map();
  for(const r of [...(index.stairs??[]),...(index.landings??[])]){
   const key=r[0]+':'+r[1],rows=this.stairTiles.get(key)??[];rows.push(r);this.stairTiles.set(key,rows);
  }
  this.holes=new Set((index.holes??[]).map(r=>r.join(':')));
  this.legacyMouths=new Map();
  const inferred=[];
  for(const p of index.passages??[]){
   if(p[9]!=='descend'||p[10]||p[8]!==p[4]+1)continue;
   const x=Math.floor(p[1]),y=Math.floor(p[2]),tile=[x,y,p[4]],id=tile.join(':');
   if(this.holes.has(id))continue;
   this.holes.add(id);inferred.push(tile);
   const sector=keyAt(x,y,32);
   if(!this.legacyMouths.has(sector))this.legacyMouths.set(sector,[]);
   this.legacyMouths.get(sector).push([x,y,1,1,p[4]]);
  }
  if(inferred.length)this.index={...index,holes:[...(index.holes??[]),...inferred]};
  this.passages=new Map();for(const p of index.passages??[]){const key=keyAt(p[1],p[2],32);if(!this.passages.has(key))this.passages.set(key,[]);this.passages.get(key).push(p);if(p[10])continue;const a=this.nodeAt({x:p[1],y:p[2]},p[4]),b=this.nodeAt({x:p[5],y:p[6]},p[8]);if(!this.portals.has(a))this.portals.set(a,[]);this.portals.get(a).push({node:b,from:p.slice(1,4),to:p.slice(5,8),passage:p[0]});}
 }
 walkableCell(x,y,floor){
  if(!this.regionIndex.size)return undefined;
  const key=Math.floor(x/32)+':'+Math.floor(y/32)+'/'+floor,encoded=this.regionIndex.get(key);
  if(!encoded)return false;
  let cells=this.regionCache.get(key);
  if(!cells){cells=decodeRegionCells(encoded);this.regionCache.set(key,cells);}
  return Boolean(cells[(y&31)*32+(x&31)]);
 }
 nodeAt(p,floor){return regionNode(this.regionIndex,this.regionCache,p,floor);}
 get stairCuts(){return this._stairCuts??=new StairCuts(this.index.stairs,this.index.passages);}
 releaseVisuals(){this._stairCuts=null;}
 setPlacements(document){
  document=validatePlacements(document??EMPTY_PLACEMENTS);if(document===this.placements)return;const key=JSON.stringify(document.entries);if(key===this.placementKey){this.placements=document;return;}this.placementKey=key;this.oceanProfile?.update(document);
  this.placements=document;this.tileItems=new Set(Object.entries(document.entries).filter(([k,v])=>k.startsWith('tile:')&&v.some(Boolean)).map(([k])=>Number(k.slice(5))));this.hasPlacements=Object.keys(document.entries).length>0;this.placementEpoch++;this.collisionRevision++;this.placementExtent=0;if(!this.hasPlacements)for(const chunk of this.cache.values()){this.bytes-=chunk.placementBytes??0;chunk.bytes-=chunk.placementBytes??0;chunk.placementBytes=0;chunk.placementReplaced=chunk.placementSolidIndices=null;chunk.placementCells=chunk.placementSurfaces=chunk.placementDoors=chunk.placementTag=null;}
  for(const v of Object.values(document.entries)){this.placementExtent=Math.max(this.placementExtent,Math.abs(v[0]),Math.abs(v[1]));}
 }
 currentPlacements(){if(this.placementSource){const state=this.placementSource();this.setPlacements(state.document??state);if(state.revision&&state.revision!==this.placementRevision){this.placementRevision=state.revision;this.placementDescriptor=Object.freeze({version:1,revision:state.revision});}}return this.placements;}
 placementState(){this.currentPlacements();return this.placementDescriptor??this.placements;}
 doorsNear(p){
  let placements;
  try{placements=this.currentPlacements();}catch(error){this.error=error.message;return [];}
  const radius=1.5+this.placementExtent,result=[];
  for(let x=Math.floor((p.x-radius)/32);x<=Math.floor((p.x+radius)/32);x++){
   for(let y=Math.floor((p.y-radius)/32);y<=Math.floor((p.y+radius)/32);y++){
    const chunk=this.get(x+':'+y);
    for(const door of chunk?.doors??[])result.push(this.hasPlacements?shiftDoor(door,placements):door);
   }
  }
  return result;
 }
 door(id){const m=/^door:(\d+):(\d+):\d+$/.exec(id);if(!m)return null;const row=this.get(keyAt(Number(m[1]),Number(m[2]),32))?.doors.find(d=>d[0]===id);return row?shiftDoor(row,this.currentPlacements()):null;}
 caveWall(row,offset){
  const match=/^terrain:(\d+):(\d+)$/.exec(row[7]);
  if(!match||+match[1]<=7||this.authoredModels.has(+match[2]))return null;
  const floor=+match[1],base=landFloorHeight(floor),[dx,dy,dz]=offset??[0,0,0];
  if(Math.abs(row[4]-base)>.001)return null;
  const [bottom,top]=earthWallBounds(floor,floor,row[5]-base,dz);
  if(Math.abs(row[5]-base-top)<.001&&bottom===0)return null;
  const box=[...row];box[0]+=dx;box[1]+=dy;box[4]=base+bottom+dz;box[5]=base+top+dz;
  const boxes=this.stairCuts.clip(box);
  return {floor,boxes};
 }
 install(key,data){
  if(this.admitted&&!this.admitted.has(key)&&!this.readChunk){this.requests.delete(key);return;}
  if(!this.descriptors.has(key)||!data||!Array.isArray(data.surfaces)||!Array.isArray(data.solids)||!Array.isArray(data.doors)||data.surfaces.length+data.solids.length>16000||data.doors.length>2048)throw Error('Invalid land collision chunk.');
  const [cx,cy]=key.split(':').map(Number),size=this.index.size;
  for(const [list,n]of [[data.surfaces,10],[data.solids,8]])for(const r of list){
   if(!Array.isArray(r)||r.length!==n||!r.slice(0,n===10?10:7).every(Number.isFinite)||!finite(r[0],cx*size-4,(cx+1)*size+4)||!finite(r[1],cy*size-4,(cy+1)*size+4)||!finite(r[2],.001,40)||!finite(r[3],.001,40)||!finite(r[4],-40,30))throw Error('Invalid land collision record.');
   if(n===10&&(!r.slice(5,9).every(v=>finite(v,0,4))||!Number.isInteger(r[9])||!sourceFloor(r[9]))||n===8&&(!finite(r[5],r[4]+.001,40)||![0,1,2].includes(r[6])||typeof r[7]!=='string'||r[7].length>96||r[6]===2&&!/^prop:-?\d+:-?\d+:(?:[0-9]|1[0-5]):[1-9]\d{0,4}$/.test(r[7])))throw Error('Invalid land collision shape.');
  }
  for(const d of data.doors)if(!Array.isArray(d)||d.length!==8||typeof d[0]!=='string'||!/^door:\d+:\d+:(?:[0-9]|1[0-5])$/.test(d[0])||!d.slice(1).every(Number.isFinite)||![0,1].includes(d[4])||![0,1].includes(d[5])||![0,1].includes(d[6]))throw Error('Invalid land door.');
  if(data.waters&&(!Array.isArray(data.waters)||data.waters.length>16000||data.waters.some(r=>!Array.isArray(r)||r.length!==6||!r.every(Number.isFinite)||!sourceFloor(r[5])||!finite(r[4],-40,30)||!finite(r[0],cx*size-1,(cx+1)*size)||!finite(r[1],cy*size-1,(cy+1)*size)||!finite(r[2],.01,32)||!finite(r[3],.01,32))))throw Error('Invalid land water planes.');
  let hullWaterCount=data.hullWaterCount??0;
  if(!Number.isInteger(hullWaterCount)||hullWaterCount<0||hullWaterCount>(data.waters?.length??0))throw Error('Invalid hull water count.');
  if(data.surfaceItems&&(!Array.isArray(data.surfaceItems)||data.surfaceItems.length!==data.surfaces.length||data.surfaceItems.some(n=>!Number.isInteger(n)||n<0||n>65535)))throw Error('Invalid surface item identities.');
  if(data.surfaceTiles&&(!Array.isArray(data.surfaceTiles)||data.surfaceTiles.length%5||data.surfaceTiles.length>400000||data.surfaceTiles.some((n,i)=>!Number.isInteger(n)||n<0||n>(i%5===2?15:i%5===3?65535:i%5===4?1:2048))))throw Error('Invalid source surface tiles.');
  if(data.banks&&(!Array.isArray(data.banks)||data.banks.length>2048||data.banks.some(r=>!Array.isArray(r)||![5,13].includes(r.length)||!r.every(Number.isInteger)||r[0]<cx*32||r[0]>=(cx+1)*32||r[1]<cy*32||r[1]>=(cy+1)*32||!sourceFloor(r[2])||r[3]<1||r[3]>65535||r[4]<1||r[4]>(this.index.shoreline?.profile?16383:2047)||!(r[4]&255)||r.slice(5).some(m=>m<0||m>(this.index.shoreline?.profile?16383:2047)||m&&!(m&255)))))throw Error('Invalid shoreline bank recipes.');
  // Earlier exports anchored some ship trim to the bank below its deck.
  if(data.solids.some(r=>r[6]===2&&r[4]<LAND_GROUND_HEIGHT)){
   const solids=data.solids.map(r=>{
    if(r[6]!==2||r[4]>=LAND_GROUND_HEIGHT)return r;
    const ref=r[7].split(':');
    return fixedHullRim(+ref[4],+ref[3])?[...r.slice(0,4),LAND_GROUND_HEIGHT,LAND_GROUND_HEIGHT+(r[5]-r[4]),0,r[7]]:r;
   });
   data={...data,solids};
  }
  const cuts=this.legacyMouths.get(key);
  if(cuts){
   const surfaces=[],surfaceItems=[],waters=[],hullStart=(data.waters?.length??0)-hullWaterCount;
   cutPassageRows(data.surfaces,cuts,9,(r,i)=>{surfaces.push(r);surfaceItems.push(data.surfaceItems?.[i]??0);});
   hullWaterCount=0;
   cutPassageRows(data.waters??[],cuts,5,(r,i)=>{waters.push(r);if(i>=hullStart)hullWaterCount++;});
   data={...data,surfaces,surfaceItems,waters,banks:data.banks?.filter(([x,y,f])=>!this.holes.has([x,y,f].join(':')))};
  }
  const surfaceTiles=this.surfaceSource?.(key)??Uint16Array.from(data.surfaceTiles??[]);
  for(const [x,y,floor] of this.cutGrates.get(key)??[]){
   const height=landFloorHeight(floor);
   if(data.surfaces.some(r=>r[9]===floor&&Math.abs(r[4]-height)<EPS&&surfaceContains(r,x+.5,y+.5)))continue;
   for(let i=0;i<surfaceTiles.length;i+=5)if(surfaceTiles[i]===x&&surfaceTiles[i+1]===y&&surfaceTiles[i+2]===floor&&!surfaceTiles[i+4]){
    const surfaceItems=[...(data.surfaceItems??data.surfaces.map(()=>0)),surfaceTiles[i+3]];
    data={...data,surfaceItems,surfaces:[...data.surfaces,[x,y,1,1,height,0,0,0,0,floor]]};
    break;
   }
  }
  const banks=new PackedBanks(data.banks,key,data.surfaces.length,this.index.shoreline?.profile);
  const surfaceItems=data.surfaceItems?Uint16Array.from(data.surfaceItems):new Uint16Array(data.surfaces.length);
  const surfaces=new Float64Array(data.surfaces.length*10),solids=new Float64Array(data.solids.length*7),refs=[];
  for(let i=0;i<data.surfaces.length;i++)surfaces.set(data.surfaces[i],i*10);
  for(const row of data.solids){
   const start=refs.length*7;
   for(let j=0;j<7;j++)solids[start+j]=row[j];
   refs.push(row[7]);
  }
  const buckets=Array.from({length:64},()=>({surfaces:[],solids:[],banks:[]}));
  const roofCoverage=unpackRoofCoverage(data.roofCoverage,cx,cy),floorCoverage=unpackRoofCoverage(data.floorCoverage,cx,cy);
  const holdDecks=[];
  if(hullWaterCount){
   const hull=data.waters.slice(-hullWaterCount);
   for(let i=0;i<surfaceTiles.length;i+=5){
    const [x,y,floor,id,roof]=surfaceTiles.subarray(i,i+5);
    if(floor===8&&id===405&&!roof&&hull.some(([u,v,w,h])=>x>=u&&x<u+w&&y>=v&&y<v+h))
     holdDecks.push([x,y,1,1,landFloorHeight(floor),0,0,0,0,7]);
   }
  }
  const caveWalls=new Map();for(const [i,row]of data.solids.entries()){const wall=this.caveWall(row);if(wall)caveWalls.set(i,wall);}
  for(const [name,rows,stride] of [['surfaces',surfaces,10],['solids',solids,7],['banks',banks.data,15]]){
   for(let at=0,index=0;at<rows.length;at+=stride,index++){
    const left=Math.max(0,Math.floor(rows[at]/4)-cx*8),right=Math.min(7,Math.floor((rows[at]+rows[at+2])/4)-cx*8);
    const bottom=Math.max(0,Math.floor(rows[at+1]/4)-cy*8),top=Math.min(7,Math.floor((rows[at+1]+rows[at+3])/4)-cy*8);
    for(let x=left;x<=right;x++)for(let y=bottom;y<=top;y++)buckets[y*8+x][name].push(index);
   }
  }
  let bytes=banks.byteLength+(this.surfaceSource?0:surfaceTiles.byteLength)+surfaceItems.byteLength+surfaces.byteLength+solids.byteLength+refs.reduce((n,r)=>n+r.length*2+16,0)+JSON.stringify(data.doors).length*2+64*96;
  for(const wall of caveWalls.values())bytes+=64+wall.boxes.length*96;
  for(const b of buckets)for(const name of ['surfaces','solids','banks']){b[name]=Uint32Array.from(b[name]);bytes+=b[name].byteLength;}
  this.remove(key);bytes+=holdDecks.length*128+(roofCoverage?roofCoverage.size*64+data.roofCoverage.masks.length*320:0)+(floorCoverage?floorCoverage.size*64+data.floorCoverage.masks.length*320:0);const waters=scopedWaterPlanes(data.waters??[],this.index.shoreline),retained=bytes+waters.length*48;this.knownBytes.set(key,Math.max(retained,this.knownBytes.get(key)??0));this.installs++;this.collisionRevision++;this.cache.set(key,{generation:this.collisionRevision,banks,surfaces,surfaceTiles,surfaceItems,solids,refs,buckets,caveWalls,holdDecks,roofCoverage,floorCoverage,doors:data.doors,waters,hullWaterCount,bytes:retained});this.bytes+=retained;this.requests.delete(key);
  this.trim();
 }
 prefetch(left,bottom,right,top,focus){
  const candidates=[];this.pinned=new Set();
  for(let x=Math.max(0,Math.floor(left/32));x<=Math.min(Math.ceil(this.index.width/32)-1,Math.floor(right/32));x++)for(let y=Math.max(0,Math.floor(bottom/32));y<=Math.min(Math.ceil(this.index.height/32)-1,Math.floor(top/32));y++){
   const key=x+':'+y;if(!this.descriptors.has(key))continue;
   const dx=focus?Math.max(x*32-focus.x,0,focus.x-(x+1)*32):0,dy=focus?Math.max(y*32-focus.y,0,focus.y-(y+1)*32):0;
   if(focus&&dx<2&&dy<2)this.pinned.add(key);
   candidates.push({key,distance:dx*dx+dy*dy,cost:Math.max(this.cache.get(key)?.bytes??0,this.knownBytes.get(key)??0)||Math.max(6144,this.descriptors.get(key)[3]*2)});
  }
  candidates.sort((a,b)=>Number(this.pinned.has(b.key))-Number(this.pinned.has(a.key))||a.distance-b.distance||a.key.localeCompare(b.key));
  this.admitted=new Set();let cost=0;
  for(const c of candidates)if(this.pinned.has(c.key)||cost+c.cost<=this.budget){this.admitted.add(c.key);cost+=c.cost;}
  for(const key of this.requests)if(!this.admitted.has(key))this.requests.delete(key);
  for(const key of this.admitted)if(!this.cache.has(key))this.requests.add(key);
 }
 warmChunk(key){
  this.currentPlacements();
  const cached=this.cache.has(key),chunk=this.get(key);
  if(!chunk||!this.hasPlacements)return true;
  if(!cached)return false;
  this.placementChunk(key,chunk);
  return true;
 }
 trim(){while(this.bytes>this.budget&&this.cache.size>1){const keys=[...this.cache.keys()],key=keys.find(k=>this.admitted&&!this.admitted.has(k))??keys.find(k=>!this.pinned.has(k))??keys.at(-1);this.remove(key);this.evictions++;}}
 accountChunkGrowth(key,chunk,delta){
  chunk.bytes+=delta;
  if(this.cache.get(key)!==chunk)return;
  this.bytes+=delta;
  this.trim();
 }
 remove(key){const entry=this.cache.get(key);if(entry){this.collisionRevision++;this.knownBytes.set(key,Math.max(entry.bytes,this.knownBytes.get(key)??0));this.bytes-=entry.bytes;}this.cache.delete(key);}
 get(key){let entry=this.cache.get(key);if(!entry&&this.readChunk&&this.descriptors.has(key)){try{this.install(key,this.readChunk(this.descriptors.get(key)));entry=this.cache.get(key);}catch{this.error='Land collision unavailable. Rebuild the mainland and restart the service.';}}if(entry){this.cache.delete(key);this.cache.set(key,entry);}else if(this.descriptors.has(key)&&(!this.admitted||this.admitted.has(key)))this.requests.add(key);return entry;}
 query(left,bottom,right,top,minZ=-Infinity,maxZ=Infinity,viewFloor,bankFootprint){
  try{this.currentPlacements();}catch(error){this.error=error.message;return {surfaces:[],solids:[],doors:[],waters:[],missing:true};}
  // Synchronous servers repeatedly probe the same few tiles for movement, support and reach.
  // Keep the original bucket traversal order and always apply the caller's exact bounds.
  if(!this.readChunk||right-left>2||top-bottom>2||bankFootprint)return this.placedQuery(left,bottom,right,top,minZ,maxZ,viewFloor,bankFootprint);
  const x=Math.floor(left),y=Math.floor(bottom),x2=Math.floor(right)+1-1e-10,y2=Math.floor(top)+1-1e-10;
  if(right>x2||top>y2)return this.placedQuery(left,bottom,right,top,minZ,maxZ,viewFloor);
  const low=Math.floor(minZ),high=Math.ceil(maxZ),key=[x,y,x2,y2,low,high,viewFloor].join('/');
  if(this.probeRevision!==this.collisionRevision){this.probes=new Map();this.probeRevision=this.collisionRevision;}
  let rows=this.probes.get(key);
  if(!rows){
   rows=this.placedQuery(x,y,x2,y2,low,high,viewFloor);
   if(rows.missing)return this.placedQuery(left,bottom,right,top,minZ,maxZ,viewFloor);
   if(this.probes.size>=256)this.probes.clear();
   if(rows.surfaces.length+rows.solids.length+rows.waters.length<128)this.probes.set(key,rows);
  }
  const overlaps=r=>r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom;
  return {
   surfaces:rows.surfaces.filter(({r})=>r[4]<=maxZ&&r[4]+Math.max(r[5],r[6],r[7],r[8])>=minZ&&overlaps(r)).map(s=>s.r.triangle||s.r.roofCoverage?s:{...s,r:[...s.r]}),
   solids:rows.solids.filter(r=>r[4]<=maxZ&&r[5]>=minZ&&overlaps(r)).map(r=>[...r]),
   doors:rows.doors.filter(d=>d[1]>=left-1&&d[1]<=right+1&&d[2]>=bottom-1&&d[2]<=top+1),
   waters:rows.waters.filter(r=>r[4]>=minZ&&r[4]<=maxZ&&overlaps(r)),missing:false
  };
 }
 placedQuery(left,bottom,right,top,minZ,maxZ,viewFloor,bankFootprint){
  if(!this.hasPlacements)return this.rawQuery(left,bottom,right,top,minZ,maxZ,false,viewFloor,bankFootprint);
  const data=this.rawQuery(left,bottom,right,top,minZ,maxZ,true,viewFloor,bankFootprint),padding=this.placementExtent+.001,translated=new Set(),translatedSurfaces=new Set();
  data.doors=data.doors.filter(d=>!placementOffset(this.placements,'wall',d[7]).some(Boolean));
  for(let x=Math.max(0,Math.floor((left-padding)/32));x<=Math.min(Math.ceil(this.index.width/32)-1,Math.floor((right+padding)/32));x++)for(let y=Math.max(0,Math.floor((bottom-padding)/32));y<=Math.min(Math.ceil(this.index.height/32)-1,Math.floor((top+padding)/32));y++){
   const key=x+':'+y,chunk=this.get(key);if(!chunk){if(this.descriptors.has(key))data.missing=true;continue;}this.placementChunk(key,chunk);
   for(let bx=Math.floor(left/4);bx<=Math.floor(right/4);bx++)for(let by=Math.floor(bottom/4);by<=Math.floor(top/4);by++){for(const row of chunk.placementCells.get(bx+':'+by)??[])translated.add(row);for(const surface of chunk.placementSurfaces.get(bx+':'+by)??[])translatedSurfaces.add(surface);}
   for(const d of chunk.placementDoors)if(d[1]>=left-1&&d[1]<=right+1&&d[2]>=bottom-1&&d[2]<=top+1)data.doors.push([...d]);
  }
  for(const s of translatedSurfaces){const r=s.r;if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]<=maxZ&&r[4]+Math.max(...r.slice(5,9))>=minZ)data.surfaces.push(s.r.triangle||s.r.roofCoverage?s:{...s,r:[...r]});}
  for(const r of translated){const cut=viewFloor>7&&r.caveWall?.floor===viewFloor?r.caveWall:r.stairCut;if(cut){appendCaveWall(data.solids,cut,left,bottom,right,top,minZ,maxZ);continue;}if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]<=maxZ&&r[5]>=minZ)data.solids.push([...r]);}
  return data;
 }
 placementChunk(key,chunk){
  if(chunk.placementTag===this.placementKey)return;const cells=new Map(),surfaceCells=new Map(),doorItems=new Map(chunk.doors.map(d=>[d[0],d[7]]));let bytes=0;
  chunk.placementSolidIndices=new Set();
  for(const [i,ref]of chunk.refs.entries()){
   const v=solidOffset(ref,this.placements,doorItems);if(!v[0]&&!v[1]&&!v[2])continue;
   chunk.placementSolidIndices.add(i);const original=[...chunk.solids.subarray(i*7,i*7+7),ref],row=shiftSolid(original,this.placements,doorItems);bytes+=96;
   const wall=this.caveWall(original,v);if(wall){row.caveWall=wall;bytes+=64+wall.boxes.length*96;}
   if(row[6]!==1){const boxes=this.stairCuts.clip(row);if(boxes[0]!==row){row.stairCut={boxes};bytes+=32+boxes.length*96;}}
   for(let x=Math.floor(row[0]/4);x<=Math.floor((row[0]+row[2])/4);x++)for(let y=Math.floor(row[1]/4);y<=Math.floor((row[1]+row[3])/4);y++){const cell=x+':'+y;if(!cells.has(cell)){cells.set(cell,[]);bytes+=96;}cells.get(cell).push(row);bytes+=8;}
  }
  chunk.placementReplaced=new Set();const surfaceRows=[];
  let editedTiles=false;if(this.tileItems?.size)for(let i=3;i<chunk.surfaceTiles.length;i+=5)if(this.tileItems.has(chunk.surfaceTiles[i])){editedTiles=true;break;}
  if(editedTiles){const original=Array.from({length:chunk.surfaces.length/10},(_,i)=>Array.from(chunk.surfaces.subarray(i*10,i*10+10))),parts=tagLandSurfaces({surfaces:original},chunk.surfaceTiles,{activeItems:this.tileItems,fixedSurface:r=>isCrossing(this,r)});for(let i=0;i<parts.surfaces.length;i++)if(parts.surfaceItems[i])chunk.placementReplaced.add(parts.surfaceOrigins[i]);for(let i=0;i<parts.surfaces.length;i++)if(chunk.placementReplaced.has(parts.surfaceOrigins[i]))surfaceRows.push({r:parts.surfaces[i],itemId:parts.surfaceItems[i],id:key+'/'+parts.surfaceOrigins[i]+'/p'+i});}
  for(const [i,itemId]of chunk.surfaceItems.entries())if(placementOffset(this.placements,'tile',itemId).some(Boolean)){chunk.placementReplaced.add(i);surfaceRows.push({r:Array.from(chunk.surfaces.subarray(i*10,i*10+10)),itemId,id:key+'/'+i});}
  for(let i=0;i<chunk.banks.length;i++)if(this.tileItems?.has(chunk.banks.item(i)))surfaceRows.push(chunk.banks.get(i));
  for(const source of surfaceRows){const {itemId}=source;const v=placementOffset(this.placements,'tile',itemId);const r=[...source.r];if(!source.r.triangle)attachSurfaceCoverage(r,chunk,this);if(r.roofCoverage){r.roofDx=v[0];r.roofDy=v[1];}r[0]+=v[0];r[1]+=v[1];r[4]+=v[2];const surface=source.r.triangle?triangleSurface(source.r.triangle.map(p=>p.map((n,j)=>n+v[j])),source.r[9],source.id,itemId):{r,id:source.id,itemId};bytes+=source.r.triangle?448:128;for(let x=Math.floor(r[0]/4);x<=Math.floor((r[0]+r[2])/4);x++)for(let y=Math.floor(r[1]/4);y<=Math.floor((r[1]+r[3])/4);y++){const cell=x+':'+y;if(!surfaceCells.has(cell)){surfaceCells.set(cell,[]);bytes+=96;}surfaceCells.get(cell).push(surface);bytes+=8;}}
  chunk.placementSurfaces=surfaceCells;
  chunk.placementDoors=chunk.doors.filter(d=>placementOffset(this.placements,'wall',d[7]).some(Boolean)).map(d=>shiftDoor(d,this.placements));bytes+=chunk.placementDoors.length*96;
  this.accountChunkGrowth(key,chunk,bytes-(chunk.placementBytes??0));
  chunk.placementBytes=bytes;chunk.placementTag=this.placementKey;chunk.placementCells=cells;
 }
 appendOcean(surfaces,solids,chunk,key,x,y,left,bottom,right,top,minZ,maxZ,viewFloor){
   const level=this.index.shoreline?.profile?.seaLevel??0,bedHeight=this.oceanProfile?DEEP_BED:oceanFloorHeight(level);
   if(viewFloor===7)for(const r of chunk.holdDecks??[]){
    if(r[0]<=right&&r[0]+1>=left&&r[1]<=top&&r[1]+1>=bottom&&r[4]-LAND_SLAB_THICKNESS<=maxZ&&r[4]>=minZ)
     surfaces.push({r,id:key+'/hold/'+r[0]+':'+r[1],itemId:405});
   }
   if(viewFloor===7&&minZ<=Math.max(level+LAND_BODY.step,this.oceanProfile?landFloorHeight(7):-Infinity,this.oceanProfile?.highest??level)&&maxZ>=bedHeight&&(chunk.waters.length||hasOpenOcean(this.index))){
    if(!oceanIntersects(chunk,x*32,y*32,level,hasOpenOcean(this.index),left,bottom,right,top))return;
    // Synchronous physics can reach a seam before its neighbour has ever been visited.
    if(this.readChunk){
     for(let sx=Math.max(x-1,Math.floor((left-SHELF_RUN)/32));sx<=Math.min(x+1,Math.floor((right+SHELF_RUN)/32));sx++)
      for(let sy=Math.max(y-1,Math.floor((bottom-SHELF_RUN)/32));sy<=Math.min(y+1,Math.floor((top+SHELF_RUN)/32));sy++)
       if(sx!==x||sy!==y)this.get(sx+':'+sy);
    }
    const neighbours=oceanNeighbours(this.cache,x,y);
    if(!chunk.oceanFloor||chunk.oceanEpoch!==this.placementEpoch||neighbours.some((s,i)=>s?.generation!==chunk.oceanNeighbours[i])){
     const cx=x*32,cy=y*32,openings=nearbyOpenings({geometry:this},{x:cx+16,y:cy+16});
     const {rows,walls,raisedBanks}=oceanFloorRuns(chunk,cx,cy,level,openings,neighbours,hasOpenOcean(this.index),this.oceanProfile);
     // Footing probes usually fit inside one four-metre strip. Keep the original row IDs and order.
     const strips=Array.from({length:8},()=>[]);
     for(let i=0;i<rows.length;i++){
      const r=rows[i],first=Math.max(0,Math.floor((r[1]-cy)/4)),last=Math.min(7,Math.floor((r[1]+r[3]-cy)/4));
      for(let strip=first;strip<=last;strip++)strips[strip].push(i);
     }
     chunk.bedStrips=strips.map(indices=>Uint32Array.from(indices));
     const indexBytes=chunk.bedStrips.reduce((n,strip)=>n+strip.byteLength+64,0);
     const bytes=rows.reduce((n,r)=>n+(r.triangle?448:128),walls.length*128+indexBytes);
     chunk.foundationWalls=walls.map(([a,b,c,d,low,high,dx,dy,bank],i)=>{
      // At natural banks the original slope supports the player's full footprint.
      const cap=bank?Math.min(high-LAND_SLAB_THICKNESS,level-LAND_BODY.step):high-LAND_SLAB_THICKNESS;
      return [Math.min(a,c)+Math.min(0,dx)*.04,Math.min(b,d)+Math.min(0,dy)*.04,
       Math.abs(c-a)||.04,Math.abs(d-b)||.04,low,cap,0,key+'/foundation/'+i];
     });
     this.accountChunkGrowth(key,chunk,bytes-(chunk.oceanBytes??0));
     chunk.oceanEpoch=this.placementEpoch;chunk.raisedBanks=raisedBanks;chunk.oceanBytes=bytes;chunk.oceanFloor=rows;chunk.oceanNeighbours=neighbours.map(s=>s?.generation);
    }
    for(const wall of chunk.foundationWalls)if(wall[0]<=right&&wall[0]+wall[2]>=left&&wall[1]<=top&&wall[1]+wall[3]>=bottom&&wall[4]<=maxZ&&wall[5]>=minZ)solids.push(wall);
    const strip=Math.floor((bottom-y*32)/4),indices=strip===Math.floor((top-y*32)/4)?chunk.bedStrips[strip]:null;
    for(const i of indices??chunk.oceanFloor.keys()){
     const r=chunk.oceanFloor[i];
     if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]<=maxZ&&r[4]+Math.max(r[5],r[6],r[7],r[8])>=minZ)
      surfaces.push({r,id:key+'/bed/'+i,itemId:0,oceanBed:true,shore:true});
    }
    return chunk.raisedBanks;
   }
 }
 rawQuery(left,bottom,right,top,minZ=-Infinity,maxZ=Infinity,omitMoved=false,viewFloor,bankFootprint){
  const surfaces=[],solids=[],doors=[],waters=[];let missing=false;
  for(let x=Math.max(0,Math.floor(left/32));x<=Math.min(Math.ceil(this.index.width/32)-1,Math.floor(right/32));x++)for(let y=Math.max(0,Math.floor(bottom/32));y<=Math.min(Math.ceil(this.index.height/32)-1,Math.floor(top/32));y++){
   const key=x+':'+y,chunk=this.get(key);
   if(!chunk){
    if(this.descriptors.has(key))missing=true;
    else if(viewFloor===7&&hasOpenOcean(this.index)){
     this.emptySea??=new Map();
     if(!this.emptySea.has(key)){if(this.emptySea.size>=25)this.emptySea.delete(this.emptySea.keys().next().value);this.emptySea.set(key,{...EMPTY_SEA,bytes:0,implicit:true});}
     this.appendOcean(surfaces,solids,this.emptySea.get(key),key,x,y,left,bottom,right,top,minZ,maxZ,viewFloor);
    }
    continue;
   }
   const raisedBanks=this.appendOcean(surfaces,solids,chunk,key,x,y,left,bottom,right,top,minZ,maxZ,viewFloor);
   if(omitMoved)this.placementChunk(key,chunk);
   const x1=Math.max(0,Math.floor(left/4)-x*8),x2=Math.min(7,Math.floor(right/4)-x*8);
   const y1=Math.max(0,Math.floor(bottom/4)-y*8),y2=Math.min(7,Math.floor(top/4)-y*8);
   let found;
   if(x1===x2&&y1===y2)found=chunk.buckets[y1*8+x1];
   else{
    found={surfaces:new Set(),solids:new Set(),banks:new Set()};
    for(let bx=x1;bx<=x2;bx++)for(let by=y1;by<=y2;by++){
     const bucket=chunk.buckets[by*8+bx];
     for(const name of ['surfaces','solids','banks'])for(const i of bucket[name])found[name].add(i);
    }
   }
   for(const i of found.surfaces){if(omitMoved&&chunk.placementReplaced.has(i))continue;const at=i*10,a=chunk.surfaces;if(a[at+4]>maxZ||a[at+4]+Math.max(a[at+5],a[at+6],a[at+7],a[at+8])<minZ)continue;if(a[at]<=right&&a[at]+a[at+2]>=left&&a[at+1]<=top&&a[at+1]+a[at+3]>=bottom){const r=Array.from(a.subarray(at,at+10));attachSurfaceCoverage(r,chunk,this);surfaces.push({r,id:key+'/'+i,itemId:chunk.surfaceItems[i]});}}
   for(const i of found.solids){if(omitMoved&&chunk.placementSolidIndices.has(i))continue;const cave=viewFloor>7&&chunk.caveWalls.get(i);if(cave&&cave.floor===viewFloor){appendCaveWall(solids,cave,left,bottom,right,top,minZ,maxZ);continue;}const at=i*7,a=chunk.solids;if(a[at+4]>maxZ||a[at+5]<minZ)continue;if(a[at]<=right&&a[at]+a[at+2]>=left&&a[at+1]<=top&&a[at+1]+a[at+3]>=bottom)solids.push([...a.subarray(at,at+7),chunk.refs[i]]);}
   for(const i of found.banks){
    if(raisedBanks?.has(i)||omitMoved&&this.tileItems?.has(chunk.banks.item(i)))continue;
    if(chunk.banks.intersects(i,left,bottom,right,top,minZ,maxZ,bankFootprint))surfaces.push(chunk.banks.get(i));
   }
   for(const d of chunk.doors)if(d[1]>=left-1&&d[1]<=right+1&&d[2]>=bottom-1&&d[2]<=top+1)doors.push(d);
   for(const r of chunk.waters)if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]>=minZ&&r[4]<=maxZ)waters.push(r);
  }return {surfaces,solids,doors,waters,missing};
 }
 clear(){this.collisionRevision++;this.probes?.clear();this.cache.clear();this.requests.clear();this.pinned.clear();this.knownBytes.clear();this.admitted=null;this.bytes=0;}
}

// The four half-tile probes of one A* expansion overlap. Read their broad phase
// once; the ordinary sweep, support and headroom checks still test exact shapes.
function routeGeometry(base,p){
 const radius=1+LAND_BODY.radius,low=p.z-1,high=p.z+1+LAND_BODY.height;
 const left=p.x-radius,right=p.x+radius,bottom=p.y-radius,top=p.y+radius;
 const floor=groundQueryFloor(p),rows=base.query(left,bottom,right,top,low,high,floor);
 if(rows.missing)return base;
 return {rowCount:rows.surfaces.length+rows.solids.length+rows.waters.length+rows.doors.length,query(x1,y1,x2,y2,z1=-Infinity,z2=Infinity,viewFloor=floor){
  if(viewFloor===floor&&x1>=left&&x2<=right&&y1>=bottom&&y2<=top&&z1>=low&&z2<=high)return rows;
  return base.query(x1,y1,x2,y2,z1,z2,viewFloor);
 }};
}
function solidSourceFloor(id){
 const match=/^(?:terrain:(\d+):\d+|(?:prop:)?-?\d+:-?\d+:(\d+):\d+|door:-?\d+:-?\d+:(\d+))$/.exec(id);
 return match?Number(match[1]??match[2]??match[3]):undefined;
}
function walkable(r){if(r.triangle){const n=surfaceNormal(r);return Math.hypot(n.x,n.y)/n.z<=LAND_BODY.slope+EPS;}return Math.max(Math.hypot((r[6]-r[5])/r[2],(r[8]-r[5])/r[3]),Math.hypot((r[7]-r[8])/r[2],(r[7]-r[6])/r[3]))<=LAND_BODY.slope+EPS;}
const sweepAxes=['x','y','z'];
export function sweepSolid(a,b,r,radius=0,height=0){
 let lo=0,hi=1,normalAxis,sign;
 for(const axis of sweepAxes){
  const min=axis==='x'?r[0]-radius:axis==='y'?r[1]-radius:r[4]-height+LAND_BODY.skin;
  const max=axis==='x'?r[0]+r[2]+radius:axis==='y'?r[1]+r[3]+radius:r[5]-LAND_BODY.skin;
  const start=a[axis],d=b[axis]-start;
  if(Math.abs(d)<EPS){if(start<=min||start>=max)return null;continue;}
  const from=(min-start)/d,to=(max-start)/d,near=Math.min(from,to);
  if(near>=lo-EPS){lo=near;normalAxis=axis;sign=d>0?-1:1;}
  hi=Math.min(hi,Math.max(from,to));if(lo>hi+EPS)return null;
 }
 if(!normalAxis||lo< -EPS||lo>1||hi<0)return null;
 const normal={x:0,y:0,z:0};normal[normalAxis]=sign;
 return {t:Math.max(0,lo),normal};
}
export class LandWorld{
 constructor(geometry,{walkShoreBanks=false}={}){this.geometry=geometry;this.walkShoreBanks=walkShoreBanks;this.doors=new Map();this.doorRevision=0;this.routeJobs=new Map();}
 get navigationRevision(){this.geometry.currentPlacements();return this.geometry.placementEpoch?this.doorRevision+':'+this.geometry.placementEpoch:this.doorRevision;}
 requestRoute(owner,start,goal,options){
  const old=this.routeJobs.get(owner);if(old&&old.revision===this.navigationRevision&&Math.hypot(old.start.x-start.x,old.start.y-start.y)<.5&&Math.abs(old.start.z-start.z)<.25&&old.goal.x===goal.x&&old.goal.y===goal.y&&old.goal.z===goal.z)return old;
  this.cancelRoute(owner);const job={start:{...start},goal:{...goal},revision:this.navigationRevision,iterator:options?.approach?this.localRouteSteps(start,goal,options.limit,options.approach):this.routeSteps(start,goal,options),done:false,path:null};this.routeJobs.set(owner,job);return job;
 }
 cancelRoute(owner){const job=this.routeJobs.get(owner);if(job){job.iterator.return();job.done=true;job.path=[];this.routeJobs.delete(owner);}}
 advanceRoutes(quota=12,budgetMs=4,now=()=>performance.now()){
  if(!this.routeJobs.size)return 0;
  const deadline=now()+budgetMs;let used=0;
  while(this.routeJobs.size&&used<quota&&(used===0||now()<deadline)){
   const [owner,job]=this.routeJobs.entries().next().value;this.routeJobs.delete(owner);
   if(job.revision!==this.navigationRevision){job.iterator.return();job.done=true;job.path=[];continue;}
   const step=job.iterator.next();used++;
   if(step.done){job.done=true;job.path=step.value;job.iterator=null;}else this.routeJobs.set(owner,job);
  }
  return used;
 }
 get revision(){return this.geometry.index.revision;}
 // Use the passage's two authoritative endpoints as a vertical climb followed by a step onto the landing.
 ladderMove(start,direction,dt,speed,from){
  const x=start.x,y=start.y;
  for(let cx=Math.floor((x-2)/32);cx<=Math.floor((x+2)/32);cx++)for(let cy=Math.floor((y-2)/32);cy<=Math.floor((y+2)/32);cy++){
   for(const r of this.geometry.passages?.get(cx+':'+cy)??[]){
    if(r[9]!=='ladder'||r[10])continue;
    let id='ladder:'+r[0];
    const attached=from===id||from===id+'/n'||from===id+'/s';
    if(!attached&&String(from).startsWith('ladder:'))continue;
    if(!attached&&(start.floor!==r[8]||Math.hypot(x-r[5],y-r[6])>1)&&(start.floor!==r[4]||Math.hypot(x-r[1],y-r[2])>1))continue;
    const lower=this.passageLanding(r,true),upper=this.passageLanding(r);
    if(!attached&&(!lower||!upper))continue;
    const foot=lower?.point??{x:r[1],y:r[2],z:r[3]},lip=upper?.point??{x:r[5],y:r[6],z:r[7]};
    const rise=lip.z-foot.z,run=Math.hypot(lip.x-foot.x,lip.y-foot.y);
    if(rise<=0||run<EPS)continue;
    const dx=(lip.x-foot.x)/run,dy=(lip.y-foot.y)/run;
    const bottom=start.floor===r[4]&&Math.abs(start.z-foot.z)<=LAND_BODY.step&&Math.hypot(x-foot.x,y-foot.y)<=LAND_BODY.radius;
    const top=start.floor===r[8]&&Math.abs(start.z-lip.z)<=LAND_BODY.step&&Math.hypot(x-lip.x,y-lip.y)<=LAND_BODY.radius;
    const towardFoot=(foot.y-y)*direction.y>EPS;
    if(attached)id=from;
    else if(bottom&&towardFoot&&Math.abs(direction.y)>Math.abs(direction.x)&&direction.y*dy<=.25)id+=direction.y>0?'/n':'/s';
    const along=id.endsWith('/n')?direction.y:id.endsWith('/s')?-direction.y:direction.x*dx+direction.y*dy;
    const forward=along/Math.max(1,Math.hypot(direction.x,direction.y));
    if(!attached&&top){
     const lids=this.geometry.grates;
     if(lids?.has([Math.floor(r[1]),Math.floor(r[2]),r[8]].join(':'))||lids?.has([Math.floor(x),Math.floor(y),r[8]].join(':')))continue;
    }
    if(!attached&&!(bottom&&forward>.25||top&&forward<-.25))continue;
    const distance=attached?(start.z<lip.z-EPS?start.z-foot.z:rise+(x-foot.x)*dx+(y-foot.y)*dy):top?rise+run:0;
    const next=Math.max(0,Math.min(rise+run,distance+forward*dt*speed));
    const over=Math.max(0,next-rise),point={x:foot.x+dx*over,y:foot.y+dy*over,z:foot.z+Math.min(next,rise),floor:over>0?r[8]:r[4]};
    const support={id,floor:point.floor,z:point.z},body=LAND_BODY;
    const data=this.geometry.query(Math.min(x,point.x)-body.radius,Math.min(y,point.y)-body.radius,Math.max(x,point.x)+body.radius,Math.max(y,point.y)+body.radius,Math.min(start.z,point.z),Math.max(start.z,point.z)+body.height,point.floor);
    // A native ladder reserves its shaft through static scenery. Stateful doors still obstruct it.
    const hit=data.solids.find(s=>s[6]===1&&this.solid(s,data,point)&&sweepSolid(start,point,s,body.radius,body.height));
    const end=next===0||next===rise+run;
    const landing=end&&(next===0?lower:upper);
    const footing=end?landing?.support:support;
    if(data.missing||hit||!footing){
     if(!attached)return null;
     return {point:start,support:{id,z:start.z,floor:start.floor},speed:0,moving:false,blockedIds:hit?[hit[7]]:[],loading:data.missing};
    }
    if(landing)Object.assign(point,landing.point);
    const travel=Math.hypot(point.x-x,point.y-y,point.z-start.z);
    return {point,support:footing,speed:dt?travel/dt:0,moving:travel>body.skin,blockedIds:[],loading:false};
   }
  }
  return null;
 }
 applyDoors(state){
  const values=state?.values;
  if(this.doors.size!==(values?.length??0)||values?.some(([id,open])=>this.doors.get(id)!==open)){
   this.doors=new Map(values);
  }
  this.doorRevision=state?.revision??0;
 }
 applyMechanisms(state){if(!validMechanisms(state))throw Error('Invalid dynamic world geometry.');if(this.mechanismState?.revision===state.revision)return;if(!this.mechanismBase){this.mechanismBase=this.geometry;this.geometry=mechanismGeometry(this.mechanismBase,()=>this.mechanismState);}this.mechanismState=state;this.doorRevision++;for(const id of [...this.routeJobs.keys()])this.cancelRoute(id);}
 doorState(){return {revision:this.doorRevision,values:[...this.doors]};}
 open(id,data){return this.doors.get(id)??Boolean(data?.[6]);}
 // The cave retains its own floor beneath a closed water column. A real opening
 // still admits the same cross-floor rays and movement as a dry entrance.
 coveredOcean(point){
  const x=Math.floor(point.x),y=Math.floor(point.y),revision=this.geometry.collisionRevision,mechanism=this.mechanismState?.revision;
  const old=this.lastOceanTile;
  if(old&&old.x===x&&old.y===y&&old.revision===revision&&old.mechanism===mechanism)return old.covered;
  const sx=Math.floor(x/32),sy=Math.floor(y/32),key=sx+':'+sy,openSea=hasOpenOcean(this.geometry.index);
  const sector=this.geometry.cache?.get(key)??(openSea&&!this.geometry.descriptors?.has(key)?EMPTY_SEA:null);
  const covered=Boolean(sector&&oceanCoverage(sector,sx*32,sy*32,this.geometry.index.shoreline?.profile?.seaLevel??0,openSea)[(y-sy*32)*32+x-sx*32])&&
   !nearbyOpenings(this,point,this.oceanOpenings??={}).some(r=>x>=r[0]&&x<r[0]+r[2]&&y>=r[1]&&y<r[1]+r[3]);
  this.lastOceanTile={x,y,revision,mechanism,covered};return covered;
 }
 solid(r,data,p){if(p?.floor===7&&solidSourceFloor(r[7])>7&&this.coveredOcean(p))return false;if(r[6]===2&&p){const floor=Number(/^prop:-?\d+:-?\d+:(\d+):/.exec(r[7])?.[1]);if(floor!==(p.floor??floorAtHeight(p.z)))return false;}if(r[6]!==1)return true;const door=data.doors.find(d=>d[0]===r[7]);return !this.open(r[7],door);}
 // Native earth banks follow the authored curve. Walking still checks step height and body clearance.
 crossing(r){return isCrossing(this.geometry,r);}
 walkableSurface(s){return (this.walkShoreBanks&&s.shore)||walkable(s.r)||this.crossing(s.r);}
 support(p,{rise=LAND_BODY.step,drop=LAND_BODY.step}={},geometry=this.geometry){
  const data=geometry.query(p.x-LAND_BODY.radius,p.y-LAND_BODY.radius,p.x+LAND_BODY.radius,p.y+LAND_BODY.radius,p.z-drop-.001,p.z+rise+.001,groundQueryFloor(p));let result=null;
  const low=p.z-drop-EPS,high=p.z+rise+EPS;
  for(const s of data.surfaces){
   const r=s.r;
   if(!surfaceContains(r,p.x,p.y))continue;
   const z=surfaceHeight(r,p.x,p.y);
   if(z<low||z>high||(result&&z<=result.z))continue;
   if(s.shore&&r[9]!==(p.floor??floorAtHeight(p.z))&&z<=shoreWaterHeight(r[9]))continue;
   if(p.floor===7&&r[9]>7&&this.coveredOcean(p))continue;
   if(this.walkableSurface(s))result={...s,z,floor:r[9]};
  }
  for(const r of data.solids){
   if(r[5]<low||r[5]>high||(result&&r[5]<=result.z)||r[2]<LAND_BODY.radius*2||r[3]<LAND_BODY.radius*2)continue;
   if(p.x+LAND_BODY.radius<r[0]||p.x-LAND_BODY.radius>r[0]+r[2]||p.y+LAND_BODY.radius<r[1]||p.y-LAND_BODY.radius>r[1]+r[3])continue;
   if(this.solid(r,data,p))result={r,id:r[7],z:r[5],floor:floorAtHeight(r[5])};
  }
  // At a crossing seam the player's foot still rests on the lip until its footprint clears it.
  if(!result)for(const s of data.surfaces){
   const r=s.r;if(!this.crossing(r))continue;
   const x=Math.max(r[0],Math.min(p.x,r[0]+r[2])),y=Math.max(r[1],Math.min(p.y,r[1]+r[3]));
   if(Math.hypot(p.x-x,p.y-y)>LAND_BODY.radius)continue;
   const z=surfaceHeight(r,x,y);
   if(z<=p.z+rise+EPS&&z>=p.z-drop-EPS&&(!result||z>result.z))result={...s,z,floor:r[9]};
  }
  return result;
 }
 floorPoint(p,floor,{nativeItem=false}={}){
  const data=this.geometry.query(p.x,p.y,p.x,p.y,-Infinity,Infinity,floor),heights=[];
  for(const {r,itemId,shore} of data.surfaces){
   if(r[9]!==floor)continue;
   const covered=surfaceContains(r,p.x,p.y);
   // Mapped decorations anchor to the roof slab even over a transparent texel.
   if(!covered&&!(nativeItem&&r.roofCoverage&&!r.triangle&&surfaceContains(r.slice(),p.x,p.y)))continue;
   if(shore){if(covered)heights.push(surfaceHeight(r,p.x,p.y));continue;}
   const base=r[4]-placementOffset(this.geometry.placements,'tile',itemId)[2];
   if(Math.abs(base-landFloorHeight(floor,true))<EPS||covered&&Math.abs(base-landFloorHeight(floor))<EPS&&r.slice(5,9).every(v=>Math.abs(v)<EPS))heights.push(surfaceHeight(r,p.x,p.y));
  }
  return heights.length?{...p,z:authoredTerrainHeight(data.solids,this.geometry.authoredModels,p,floor,Math.max(...heights))}:{...p};
 }
 clearance(p,height=LAND_BODY.height,geometry=this.geometry){
  const r=LAND_BODY.radius,data=geometry.query(p.x-r,p.y-r,p.x+r,p.y+r,p.z,p.z+height,groundQueryFloor(p));
  if(data.missing)return false;
  for(const s of data.solids)if(this.solid(s,data,p)&&p.x+r>s[0]+EPS&&p.x-r<s[0]+s[2]-EPS&&p.y+r>s[1]+EPS&&p.y-r<s[1]+s[3]-EPS&&p.z+height>s[4]+EPS&&p.z<s[5]-EPS)return false;
  for(const {r,shore} of data.surfaces){
   if(p.floor===7&&r[9]>7&&this.coveredOcean(p)||r[4]>=p.z+height-EPS||!surfaceContains(r,p.x,p.y)||shore&&r[9]!==(p.floor??floorAtHeight(p.z)))continue;
   const z=surfaceHeight(r,p.x,p.y);
   if(r[5]!==r[7]&&p.z<z-EPS&&this.crossing(r))return false;
   if(z-LAND_SLAB_THICKNESS>p.z+EPS&&z-LAND_SLAB_THICKNESS<p.z+height-EPS)return false;
  }return true;
 }
 recover(start,geometry=this.geometry){
  if(this.clearance(start,LAND_BODY.height,geometry))return {...start};const data=this.geometry.query(start.x-.6,start.y-.6,start.x+.6,start.y+.6,-Infinity,Infinity,groundQueryFloor(start)),candidates=[],top=authoredTerrainHeight(data.solids,this.geometry.authoredModels,start,start.floor??floorAtHeight(start.z),start.z);
  if(top>start.z&&this.clearance({...start,z:top}))return {...start,z:top};
  for(const r of data.solids)if(this.solid(r,data,start)&&start.z+LAND_BODY.height>r[4]&&start.z<r[5])for(const p of [{...start,x:r[0]-LAND_BODY.radius-LAND_BODY.skin},{...start,x:r[0]+r[2]+LAND_BODY.radius+LAND_BODY.skin},{...start,y:r[1]-LAND_BODY.radius-LAND_BODY.skin},{...start,y:r[1]+r[3]+LAND_BODY.radius+LAND_BODY.skin}])if(Math.hypot(p.x-start.x,p.y-start.y)<=.6&&this.clearance(p)&&this.support(p))candidates.push(p);
  return candidates.sort((a,b)=>Math.hypot(a.x-start.x,a.y-start.y)-Math.hypot(b.x-start.x,b.y-start.y))[0]??{...start};
 }
 beginMovementTick(){
  if(this.geometry.readChunk)this.movementCells??=new Map();
 }
 movementGeometry(p){
  if(!this.movementCells)return this.geometry;
  const x=Math.floor(p.x)+.5,y=Math.floor(p.y)+.5;
  const geometry=this.geometry,nav=this.navigationRevision,revision=geometry.collisionRevision;
  if(this.movementBase!==geometry||this.movementNav!==nav||this.movementRevision!==revision||
     this.movementItems!==geometry.itemCollisionState||this.movementMechanisms!==this.mechanismState){
   this.movementCells.clear();
   this.movementBase=geometry;this.movementNav=nav;this.movementRevision=revision;
   this.movementItems=geometry.itemCollisionState;this.movementMechanisms=this.mechanismState;
  }
  const key=[x,y,p.z,p.floor].join('/');
  let probe=this.movementCells.get(key);
  if(!probe){
   probe=routeGeometry(geometry,{...p,x,y});
   if(probe!==geometry&&probe.rowCount<=96&&geometry.collisionRevision===revision){
    if(this.movementCells.size>=64)this.movementCells.delete(this.movementCells.keys().next().value);
    this.movementCells.set(key,probe);
   }
  }
  return probe;
 }
 move(start,direction,dt,speed,{body=LAND_BODY,geometry=this.movementGeometry(start),climbFrom}={}){
  if(climbFrom&&(direction.x||direction.y||String(climbFrom).startsWith('ladder:'))){
   const climb=this.ladderMove(start,direction,dt,speed,climbFrom);if(climb)return climb;
  }
  let point=this.recover(start,geometry),support=this.support(point,undefined,geometry),loading=false;const blockedIds=new Set(),length=Math.max(1,Math.hypot(direction.x,direction.y)),delta={x:direction.x/length*speed*dt,y:direction.y/length*speed*dt};
  const distanceXY=Math.hypot(delta.x,delta.y);
  let stepLength=body.step*.8;
  if(distanceXY>body.step/2&&this.geometry.stairTiles?.size){
   const x=Math.floor(start.x),y=Math.floor(start.y),endX=Math.floor(start.x+delta.x),endY=Math.floor(start.y+delta.y),tiles=this.geometry.stairTiles;
   if(distanceXY>1||tiles.has(x+':'+y)||tiles.has(endX+':'+endY)||tiles.has(x+':'+endY)||tiles.has(endX+':'+y))stepLength=body.step/2;
  }
  const steps=Math.max(1,Math.ceil(distanceXY/stepLength));
  for(let i=0;i<steps;i++){
   const previous={...point};let dx=delta.x/steps,dy=delta.y/steps;const data=geometry.query(point.x-Math.abs(dx)-body.radius,point.y-Math.abs(dy)-body.radius,point.x+Math.abs(dx)+body.radius,point.y+Math.abs(dy)+body.radius,point.z-body.step,point.z+body.height+body.step,groundQueryFloor(point));
   if(data.missing){loading=true;break;}
   for(let pass=0;pass<3;pass++){
    const end={...point,x:point.x+dx,y:point.y+dy};let hit=null;
    for(const r of data.solids)if(this.solid(r,data,point)){
     if(r[5]<=point.z+body.step+EPS&&r[5]>point.z+EPS&&this.clearance({...end,z:r[5]},body.height,geometry))continue;
     const h=sweepSolid(point,end,r,body.radius,body.height);if(h&&(!hit||h.t<hit.t))hit={...h,id:r[7]};
    }
    if(!hit){point=end;break;}blockedIds.add(hit.id);
    const t=Math.max(0,hit.t-body.skin/(Math.hypot(dx,dy)||1));point.x+=dx*t;point.y+=dy*t;dx*=1-t;dy*=1-t;
    const into=dx*hit.normal.x+dy*hit.normal.y;if(into<0){dx-=into*hit.normal.x;dy-=into*hit.normal.y;}if(Math.hypot(dx,dy)<EPS)break;
   }
   const next=this.support(point,undefined,geometry);
   if(!this.clearance(next?{...point,z:next.z}:point,body.height,geometry)){point=previous;blockedIds.add('clearance');break;}
   if(!next){support=null;break;}point.z=next.z;support=next;
   if(point.x<body.radius||point.y<body.radius||point.x>this.geometry.index.width-body.radius||point.y>this.geometry.index.height-body.radius){point={...start};blockedIds.add('map-edge');break;}
  }
  const distance=Math.hypot(point.x-start.x,point.y-start.y);return {point,support,moving:distance>body.skin*2,speed:dt?distance/dt:0,blockedIds:[...blockedIds],loading};
 }
 sweep(start,end,{radius=LAND_BODY.radius,height=LAND_BODY.height,maxHeight=Infinity,ignoreSolids,ignoreHit,includeSolid=false}={}){
  const dx=end.x-start.x,dy=end.y-start.y;
  let bankFootprint;
  if(radius===0&&height===0&&Math.abs(dx)>2&&Math.abs(dy)>2){
   // Project each bank box onto the normal of the ray. Keep a small margin at shared edges.
   const ax=Math.abs(dx),ay=Math.abs(dy),margin=.01*(ax+ay);
   bankFootprint=(x,y,w,h)=>Math.abs(dy*(2*(x-start.x)+w)-dx*(2*(y-start.y)+h))<=ay*w+ax*h+margin;
  }
  const data=this.geometry.query(Math.min(start.x,end.x)-radius,Math.min(start.y,end.y)-radius,Math.max(start.x,end.x)+radius,Math.max(start.y,end.y)+radius,Math.min(start.z,end.z)-EPS,Math.max(start.z,end.z)+height+LAND_SLAB_THICKNESS+EPS,groundQueryFloor(start),bankFootprint);let first=null;
  const accept=(t,normal,kind,id,solid,sourceFloor)=>{
   if(t< -EPS||t>1||first&&t>=first.t-EPS)return;
   t=Math.max(0,t);
   const point={x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z:start.z+(end.z-start.z)*t};
   if(kind!=='loading'&&(ignoreHit||start.floor===7)){
    if(sourceFloor==null&&solid)sourceFloor=solidSourceFloor(id);
    if(start.floor===7&&sourceFloor>7&&this.coveredOcean(point)||ignoreHit?.(point,sourceFloor))return;
   }
   first={t,normal,kind,id,point};
   if(includeSolid&&solid)first.solid=solid;
  };
  for(const r of data.solids)if(r[4]<maxHeight&&!ignoreSolids?.includes(r[7])&&this.solid(r,data,start)){const hit=sweepSolid(start,end,r,radius,height);if(hit)accept(hit.t,hit.normal,hit.normal.z===1?'floor':hit.normal.z===-1?'ceiling':'wall',r[7],r);}
  for(const s of data.surfaces){
   if(s.r[4]>=maxHeight||s.shore&&height>0&&s.r[9]!==(start.floor??floorAtHeight(start.z)))continue;
   const down=end.z<start.z,offset=down?0:height+LAND_SLAB_THICKNESS;
   const f=t=>{const x=start.x+(end.x-start.x)*t,y=start.y+(end.y-start.y)*t;return start.z+(end.z-start.z)*t+offset-surfaceHeight(s.r,x,y);};
   const from=f(0),to=f(1);if(down?from<-EPS||to>EPS:from>EPS||to<-EPS)continue;
   let lo=0,hi=1;
   if(s.r.triangle||s.r[5]===s.r[6]&&s.r[5]===s.r[7]&&s.r[5]===s.r[8])lo=hi=Math.max(0,Math.min(1,from/(from-to)||0));
   else for(let i=0;i<24;i++){const t=(lo+hi)/2;if(down?f(t)>0:f(t)<0)lo=t;else hi=t;}
   const t=(lo+hi)/2,x=start.x+(end.x-start.x)*t,y=start.y+(end.y-start.y)*t;
   if(surfaceContains(s.r,x,y))accept(t,down?surfaceNormal(s.r,x,y):{x:0,y:0,z:-1},down&&this.walkableSurface(s)?'floor':down?'wall':'ceiling',s.id,null,s.r[9]);
  }
  if(data.missing&&(radius>0||height>0||this.geometry.readChunk))accept(0,{x:0,y:0,z:0},'loading','loading');return first;
 }
 ray(start,end,options={}){return this.sweep(start,end,{radius:0,height:0,...options});}
 ceiling(p){const data=this.geometry.query(p.x,p.y,p.x,p.y);return [...data.surfaces.filter(s=>(!s.shore||s.r[9]===(p.floor??floorAtHeight(p.z)))&&surfaceContains(s.r,p.x,p.y)).map(s=>surfaceHeight(s.r,p.x,p.y)),...data.solids.filter(r=>this.solid(r,data,p)).map(r=>r[4])].filter(z=>z>p.z+.6).sort((a,b)=>a-b)[0]??null;}
 waterPlane(p){
  const {waters}=this.geometry.query(p.x,p.y,p.x,p.y);
  let plane=null,distance=LAND_STOREY_HEIGHT*1.1;
  for(const row of waters){const d=Math.abs(row[4]-p.z);if(row[4]<=p.z+.4&&d<distance){distance=d;plane=row;}}
  return plane;
 }
 waterLevel(p){return this.waterPlane(p)?.[4]??null;}
 driftInPool(body,dx,dy){
  const steps=Math.ceil(Math.hypot(dx,dy)/LAND_BODY.radius);
  for(let i=0;i<steps;i++){
   for(const [axis,delta] of [['x',dx],['y',dy]]){
    if(!delta)continue;
    const start={x:body.x,y:body.y,z:body.surfaceZ,floor:body.floor},end={...start,[axis]:start[axis]+delta/steps};
    const plane=this.waterPlane(end);
    if(plane?.[5]===body.floor&&Math.abs(plane[4]-start.z)<.02&&!this.sweep(start,end))body[axis]=end[axis];
   }
  }
 }
 underground(p){if(p.z>=LAND_GROUND_HEIGHT-.01)return false;const data=this.geometry.query(p.x,p.y,p.x,p.y);if(data.waters.some(r=>r[5]===7&&p.z>=r[4]-.25))return false;return !data.missing&&(data.surfaces.some(s=>s.r[9]>7&&surfaceContains(s.r,p.x,p.y)&&surfaceHeight(s.r,p.x,p.y)<=p.z+.3)||data.solids.some(r=>this.solid(r,data,p)&&floorAtHeight(r[5])>7&&r[5]<=p.z+.3)||data.waters.some(r=>r[5]>7&&r[4]<=p.z+.3));}
 boundary(p){return this.geometry.index.boundaries?.find(r=>Math.hypot(p.x-r[0]-.5,p.y-r[1]-.5)<1.2&&Math.abs(p.z-r[2])<.3)??null;}
 target(p,id=null){const doors=this.geometry.doorsNear?this.geometry.doorsNear(p):this.geometry.query(p.x-1.5,p.y-1.5,p.x+1.5,p.y+1.5).doors;return doors.filter(d=>(!id||d[0]===id)&&Math.abs(p.z-d[3])<=.3&&Math.hypot(p.x-d[1],p.y-d[2])<=1.4).sort((a,b)=>Math.hypot(p.x-a[1],p.y-a[2])-Math.hypot(p.x-b[1],p.y-b[2])||a[0].localeCompare(b[0]))[0]??null;}
 interaction(p,id=null){
  let floor;const d=this.target(p,id),targets=d?[{id:d[0],x:d[1],y:d[2],z:d[3],kind:'door',restricted:Boolean(d[5]),data:d}]:[];
  for(let x=Math.floor((p.x-1.5)/32);x<=Math.floor((p.x+1.5)/32);x++)for(let y=Math.floor((p.y-1.5)/32);y<=Math.floor((p.y+1.5)/32);y++){
   for(const r of this.geometry.passages.get(x+':'+y)??[]){
    if(id&&r[0]!==id)continue;
    const dz=Math.abs(p.z-r[3]);
    if(dz>1)continue;
    const adjacent=Math.abs(Math.floor(p.x)-Math.floor(r[1]))<=1&&Math.abs(Math.floor(p.y)-Math.floor(r[2]))<=1;
    if(r[9]==='rope'?!adjacent:Math.hypot(p.x-r[1],p.y-r[2])>1.4)continue;
    if(dz>.3&&(floor??=this.support(p)?.floor??-1)!==r[4])continue;
    targets.push({id:r[0],x:r[1],y:r[2],z:r[3],kind:r[9],restricted:Boolean(r[10]),data:r});
   }
  }
  return targets.sort((a,b)=>Math.hypot(p.x-a.x,p.y-a.y)-Math.hypot(p.x-b.x,p.y-b.y)||a.id.localeCompare(b.id))[0]??null;
 }
 passageApproach(r,start){
  const points=[[0,0],[.75,0],[-.75,0],[0,.75],[0,-.75]].map(([dx,dy])=>({x:r[1]+dx,y:r[2]+dy,z:r[3]}));
  points.sort((a,b)=>Math.hypot(a.x-start.x,a.y-start.y)-Math.hypot(b.x-start.x,b.y-start.y));
  return points.find(p=>this.support(p)&&this.clearance(p)&&this.usePassage(r[0],p,[]).ok);
 }
 passageLanding(r,bottom=false){
  const [x,y,z,floor]=bottom?r.slice(1,5):r.slice(5,9);
  const offsets=[[0,0],[.25,0],[-.25,0],[0,.25],[0,-.25],[.25,.25],[-.25,.25],[.25,-.25],[-.25,-.25]];
  if(r[9]==='ladder')offsets.push([0,-.5],[0,.5],[-.5,0],[.5,0],[-.5,-.5],[.5,-.5],[-.5,.5],[.5,.5]);
  for(const [dx,dy]of offsets){
   const point={x:x+dx,y:y+dy,z},support=this.support(point,{rise:1,drop:1});
   if(support)point.z=support.z;
   if(support?.floor===floor&&this.clearance(point))return {point,support};
  }return null;
 }
 passageRay(p,r){
  // The native draw well spans two tiles. Its eastern half is the passage mouth.
  const x=Math.floor(r[1]),y=Math.floor(r[2]),floor=r[4],hand=LAND_BODY.height*.85;
  const ignoreSolids=r[9]==='descend'?[`prop:${x-1}:${y}:${floor}:1368`,`prop:${x}:${y}:${floor}:1369`]:undefined;
  return this.ray({...p,z:p.z+hand},{x:r[1],y:r[2],z:r[3]+hand},{ignoreSolids});
 }
 usePassage(id,p,occupants){
  const target=this.interaction(p,id);if(!target||target.kind==='door')return {ok:false,message:'Move closer to the passage on the same floor.'};if(target.restricted)return {ok:false,message:'This passage is restricted.'};
  if(this.passageRay(p,target.data))return {ok:false,message:'The passage is obstructed.'};
  const landing=this.passageLanding(target.data);if(!landing)return {ok:false,message:'The passage destination is blocked or still loading.'};const {point,support}=landing;
  if(occupants.some(q=>Math.abs(q.z-point.z)<LAND_BODY.height&&Math.hypot(q.x-point.x,q.y-point.y)<LAND_BODY.radius*2))return {ok:false,message:'The passage destination is occupied.'};return {ok:true,point,support,message:target.kind==='descend'?'Descended.':'Climbed up.'};
 }
 useDoor(id,p,occupants,time=null,{key=false}={}){
  const d=this.target(p,id);if(!d)return {ok:false,message:'Move closer to this door on the same floor.'};
  if(d[5]&&!key)return {ok:false,message:'This door is locked or restricted.'};
  this.lastDoorUse??=new Map();if(time!==null&&time-(this.lastDoorUse.get(id)??-10)<.2)return {ok:false,message:'Door is moving.'};
  const eye={...p,z:p.z+.6},goal={x:d[1],y:d[2],z:d[3]+.6},hit=this.ray(eye,goal);if(hit&&hit.id!==d[0])return {ok:false,message:'The door is obstructed.'};
  const open=this.open(id,d);if(open&&occupants.some(a=>Math.abs(a.z-d[3])<LAND_BODY.height&&Math.abs(a.x-d[1])<.5+LAND_BODY.radius&&Math.abs(a.y-d[2])<.5+LAND_BODY.radius))return {ok:false,message:'The doorway is occupied.'};
  this.doors.set(id,!open);if(time!==null)this.lastDoorUse.set(id,time);this.doorRevision++;return {ok:true,open:!open,message:!open?'Door opened.':'Door closed.'};
 }
 route(start,goal,options){const search=this.routeSteps(start,goal,options);let step;do{step=search.next();}while(!step.done);return step.value;}
 *routeSteps(start,goal,{limit=4096,direct=false}={}){
  const target=this.support(goal,{rise:.15,drop:.15});if(!target||!this.clearance({...goal,z:target.z}))return [];
  const d=Math.hypot(goal.x-start.x,goal.y-start.y);
  if(direct&&d>0&&d<=6&&Math.abs(target.z-start.z)<.3){
   const straight=this.move(start,{x:(goal.x-start.x)/d,y:(goal.y-start.y)/d},1,d);
   if(straight.support&&!straight.loading&&Math.hypot(straight.point.x-goal.x,straight.point.y-goal.y)<.02&&Math.abs(straight.point.z-target.z)<.025)return [{...goal,z:target.z}];
  }
  const append=(prefix,path)=>{if(prefix?.waitingPassage){const joined=[...prefix];Object.assign(joined,{waitingPassage:prefix.waitingPassage,nextStart:prefix.nextStart,continuation:append(prefix.continuation,path)});return joined;}const joined=[...(prefix??[]),...path];if(path.waitingDoor)joined.waitingDoor=path.waitingDoor;if(path.waitingPassage)Object.assign(joined,{waitingPassage:path.waitingPassage,nextStart:path.nextStart,continuation:path.continuation});return joined;};
  const budget={remaining:limit*4},destination={...goal,z:target.z},initial=this.support(start),node=p=>this.geometry.nodeAt(p,p.floor),from=initial?node({...start,floor:initial.floor}):null,to=node({...goal,floor:target.floor});
  if(Math.hypot(goal.x-start.x,goal.y-start.y)<24&&initial?.floor===target.floor){const direct=yield* this.navigationRouteSteps(start,destination,limit,budget);if(direct.length||direct.waitingDoor)return direct;}
  if(!from||!this.geometry.portals.size)return yield* this.navigationRouteSteps(start,destination,limit,budget);
  // A chunk/floor can contain disconnected rooms. Search gateway entry positions,
  // validating their local connections, instead of assuming every exit is reachable.
  // Floor-connected chunk distances keep distant clicks out of unrelated roofs and caves.
  const reverse=this.geometry.reversePortals??=(()=>{const result=new Map();for(const [node,edges]of this.geometry.portals)for(const edge of edges){if(!result.has(edge.node))result.set(edge.node,[]);result.get(edge.node).push(node);}return result;})();
  const coarse=new Map([[to,0]]),queue=[to];for(let i=0;i<queue.length&&i<16384;i++){if(i%32===0)yield;const node=queue[i];if(coarse.has(from)&&coarse.get(node)>coarse.get(from)+4)break;for(const parent of reverse.get(node)??[])if(!coarse.has(parent)){coarse.set(parent,coarse.get(node)+1);queue.push(parent);}}
  // Tile-centre regions can miss a continuous corridor the player's body fits through.
  // If no portal chain reaches the goal, spend the remaining job budget on actual movement.
  if(!coarse.has(from)&&initial?.floor===target.floor)return yield* this.navigationRouteSteps(start,destination,budget.remaining,budget);
  const distance=p=>Math.hypot(goal.x-p.x,goal.y-p.y)+Math.abs(goal.z-p.z)*4,estimate=n=>(coarse.get(n.node)??4096)*12+distance(n.point)*.25,key=(n,p)=>n+'@'+[p.x,p.y,p.z].map(v=>Math.round(v*1000)).join(':'),open=[{node:from,point:start,cost:0,first:null}],seen=new Map();let waiting=null,partial=null;
  for(let expanded=0;open.length&&expanded<128&&budget.remaining>0;expanded++){
   open.sort((a,b)=>a.cost+estimate(a)-b.cost-estimate(b));const current=open.shift(),currentKey=key(current.node,current.point);if((seen.get(currentKey)??Infinity)<=current.cost)continue;
   if(current.edge){
    const edge=current.edge,passage=edge.passage&&this.geometry.index.passages.find(r=>r[0]===edge.passage),approach=passage&&this.passageApproach(passage,current.parent.point);
    if(passage&&!approach)continue;
    const at=approach?[approach.x,approach.y,approach.z]:edge.passage?edge.from:edge.to,path=yield* this.navigationRouteSteps(current.parent.point,{x:at[0],y:at[1],z:at[2]},Math.min(limit,2048),budget);
    if(path.waitingDoor){waiting??=append(current.parent.first,path);continue;}
    if(!path.length&&Math.hypot(current.parent.point.x-at[0],current.parent.point.y-at[1])>.01)continue;
    if(edge.passage){path.waitingPassage=edge.passage;path.nextStart=current.point;}current.first=append(current.parent.first,path);
   }
   if(this.geometry.regionIndex?.size&&(current.first?.length||current.first?.waitingPassage)&&(coarse.get(current.node)??Infinity)<(coarse.get(from)??0))return current.first;
   seen.set(currentKey,current.cost);if(current.first?.length&&(coarse.get(current.node)??Infinity)<(coarse.get(from)??0)&&(!partial||distance(current.point)<partial.distance))partial={path:current.first,distance:distance(current.point)};
   if(current.node===to){const finish=yield* this.navigationRouteSteps(current.point,destination,limit,budget);if(finish.length&&!finish.waitingDoor)return append(current.first,finish);if(finish.waitingDoor)waiting??=append(current.first,finish);}
   const edges=[...(this.geometry.portals.get(current.node)??[])].sort((a,b)=>distance({x:a.to[0],y:a.to[1],z:a.to[2]})-distance({x:b.to[0],y:b.to[1],z:b.to[2]}));
   for(const edge of edges){
    if(coarse.has(from)&&!coarse.has(edge.node))continue;
    if(open.length>=4096)break;const point={x:edge.to[0],y:edge.to[1],z:edge.to[2]},nextKey=key(edge.node,point),cost=current.cost+Math.hypot(point.x-current.point.x,point.y-current.point.y)+Math.abs(point.z-current.point.z)*4;
    if((seen.get(nextKey)??Infinity)<=cost)continue;
    open.push({node:edge.node,point,cost,parent:current,edge});
   }
  }
  return waiting??partial?.path??[];
 }
 *navigationRouteSteps(start,goal,limit,budget){
  const search=this.localRouteSteps(start,goal,Math.min(limit,budget.remaining));let step;
  do{if(budget.remaining--<=0){search.return();return [];}step=search.next();if(!step.done)yield;}while(!step.done);return step.value;
 }
 localRoute(start,goal,limit){const search=this.localRouteSteps(start,goal,limit);let step;do{step=search.next();}while(!step.done);return step.value;}
 *localRouteSteps(start,goal,limit,approach){
  const target=this.support(goal,{rise:.25,drop:.25});if(!target)return [];
  const nodeKey=p=>`${Math.round(p.x*2)}:${Math.round(p.y*2)}:${Math.round(p.z*100)}`,heuristic=p=>Math.abs(p.x-goal.x)+Math.abs(p.y-goal.y)+Math.abs(p.z-goal.z),first={...start,g:0},open=[first],seen=new Map([[nodeKey(first),first]]);let found=null,waiting=null;
  for(let n=0;open.length&&n<limit;n++){
   yield;
   let best=0;for(let i=1;i<open.length;i++)if(open[i].g+heuristic(open[i])<open[best].g+heuristic(open[best])-EPS||Math.abs(open[i].g+heuristic(open[i])-open[best].g-heuristic(open[best]))<EPS&&heuristic(open[i])<heuristic(open[best]))best=i;
   const p=open.splice(best,1)[0],probe={geometry:routeGeometry(this.geometry,p)};if(approach?.ready(p)){found=p;break;}
   const distance=Math.hypot(p.x-goal.x,p.y-goal.y);if(!approach&&distance<1&&Math.abs(p.z-target.z)<.3){const finish=this.move(p,{x:(goal.x-p.x)/Math.max(distance,EPS),y:(goal.y-p.y)/Math.max(distance,EPS)},1,distance,probe);if(finish.support&&Math.hypot(finish.point.x-goal.x,finish.point.y-goal.y)<.02&&Math.abs(finish.point.z-target.z)<.02){found=p;break;}}
   for(const [dx,dy]of [[.5,0],[-.5,0],[0,.5],[0,-.5]]){
    if(approach?.blocked(p,{x:p.x+dx,y:p.y+dy,z:p.z}))continue;
    const moved=this.move(p,{x:dx,y:dy},1,1,probe);
    for(const id of moved.blockedIds){const door=this.target(p,id);if(door&&!door[5]&&!this.open(id,door)&&(!waiting||heuristic(p)<heuristic(waiting.point)))waiting={point:p,id};}
    if(!moved.support||Math.hypot(moved.point.x-p.x-dx,moved.point.y-p.y-dy)>.02)continue;
    const q={...moved.point,g:p.g+.5,parent:p},key=nodeKey(q),old=seen.get(key);if(old&&old.g<=q.g)continue;seen.set(key,q);open.push(q);
   }
  }
  this.routeStats={visited:seen.size,remaining:open.length,found:Boolean(found),waiting:waiting?.id??null,nearest:Math.min(...[...seen.values()].map(heuristic))};
  if(!found&&!waiting)return [];const route=found&&!approach?[{x:goal.x,y:goal.y,z:target.z,surfaceId:target.id}]:[];if(!found){found=waiting.point;route.waitingDoor=waiting.id;}while(found.parent){route.unshift({x:found.x,y:found.y,z:found.z});found=found.parent;}return route;
 }
}
