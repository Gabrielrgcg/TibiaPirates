import {applyShoreBanks,shoreHeight,validShoreStandard,nativeWater,surfaceSeaOffset} from '../../naval/src/shore-banks.mjs';
import {assignWallBoundaries,boundaryPrisms,validBoundary} from './world-boundary.mjs';
import {isBoundaryScenery} from './scenery-boundary.mjs';
/** Presentation units: one native tile is one metre. Server collision stays authoritative. */
export {LAND_STOREY_HEIGHT as STOREY_HEIGHT,LAND_GROUND_HEIGHT as GROUND_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {LAND_STOREY_HEIGHT as STOREY_HEIGHT,LAND_GROUND_HEIGHT as GROUND_HEIGHT,LAND_WALL_BODY_HEIGHT,LAND_WALL_HEIGHT,LAND_SLAB_THICKNESS,LAND_ROOF_PITCH_MAX,LAND_ROOF_OFFSET,landFloorHeight,sourceFloor} from '../../naval/src/land-surfaces.mjs';
const at=(x,y,z)=>`${x}:${y}:${z}`;
const directions=[[0,-1,1],[1,0,2],[0,1,4],[-1,0,8]];
export const nativeWallAxis=flags=>flags&(1<<18)?10:flags&(1<<19)?5:0;
export class WorldRegionCapacityError extends Error{constructor(message){super(message);this.code='WORLD_REGION_CAPACITY';}}
export function structureKind({name='',flags=0}){
 if(/^(shallow water|water|sea|ocean|lava)$/.test(name))return 'liquid';
 if((flags&1)&&(flags&(1<<12)))return 'solid-ground';
 if(/\broof$/.test(name))return name==='flat roof'?'flat-roof':'roof';
 if(/\bwindow$/.test(name))return 'window';
 if(/\bwall$/.test(name))return 'wall';
 if(/\bdoor$/.test(name)&&!name.includes('trapdoor'))return name.startsWith('open ')?'open-door':'door';
 if((flags&3)&&!/^(shallow water|water)$/.test(name))return 'floor';
 return null;
}

/** Same 8/32 centre post + half-arms convention as Liga's Extent Wall Set. */
export function wallPrisms(mask,kind='wall'){
 if(kind!=='wall'){
  const vertical=(mask&5)>0&&!(mask&10),p=vertical?[[.375,0,.625,.2,0,1],[.375,.8,.625,1,0,1],[.375,.2,.625,.8,.85,1]]:[[0,.375,.2,.625,0,1],[.8,.375,1,.625,0,1],[.2,.375,.8,.625,.85,1]];
  if(kind==='window')p.push(vertical?[.375,.2,.625,.8,0,.35]:[.2,.375,.8,.625,0,.35]);
  if(kind==='door')p.push(vertical?[.46,.2,.54,.8,0,.85]:[.2,.46,.8,.54,0,.85]);
  return p;
 }
 const p=[[.375,.375,.625,.625,0,1]];
 if(mask&1)p.push([.375,0,.625,.375,0,1]);if(mask&2)p.push([.625,.375,1,.625,0,1]);if(mask&4)p.push([.375,.625,.625,1,0,1]);if(mask&8)p.push([0,.375,.375,.625,0,1]);
 // Merge collinear prisms so a straight run uses one box.
 let changed=true;while(changed){changed=false;outer:for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){const a=p[i],b=p[j];for(const [lo,hi,other,otherHi]of [[0,2,1,3],[1,3,0,2]])if(a[other]===b[other]&&a[otherHi]===b[otherHi]&&(a[hi]===b[lo]||b[hi]===a[lo])){a[lo]=Math.min(a[lo],b[lo]);a[hi]=Math.max(a[hi],b[hi]);p.splice(j,1);changed=true;break outer;}}}
 return p;
}

export function buildWorldLayout(tiles,catalog,origin,profile){
 const out=[],walls=new Map(),liquids=new Map();
 for(const t of tiles)if(t.items.some(i=>structureKind(catalog.get(i.id)??{})==='liquid'))liquids.set(at(t.x,t.y,t.z),t.z===7?0:landFloorHeight(t.z)-.1);
 for(const tile of tiles){if(!sourceFloor(tile.z))continue;
  for(const item of tile.items){const definition=catalog.get(item.id);if(!definition)throw Error('Missing map item '+item.id);const kind=structureKind(definition);if(!kind)continue;
   const record={x:tile.x-origin.x,y:tile.y-origin.y,z:tile.z,height:kind==='liquid'?(tile.z===7?0:landFloorHeight(tile.z)-.1):landFloorHeight(tile.z,kind.includes('roof')),kind,id:item.id,tile,item};
   if(kind==='solid-ground'){
    const water=liquids.get(at(tile.x,tile.y,tile.z-1));
    // The source earth tile fills the storey, but must leave a basin under liquid above.
    const top=water===undefined?STOREY_HEIGHT:Math.max(.01,water-(tile.z===8?.1:.5)-record.height);
    record.corners=[top,0,0,0];
   }
   out.push(record);if(['wall','window','door','open-door'].includes(kind))walls.set(at(record.x,record.y,record.z),record);
  }
 }
 for(const r of out.filter(r=>['wall','window','door','open-door'].includes(r.kind))){
  let mask=0;for(const [dx,dy,bit]of directions)if(walls.has(at(r.x+dx,r.y+dy,r.z)))mask|=bit;
  const flags=catalog.get(r.id).flags??0;
  const axis=nativeWallAxis(flags);
  // Native face flags establish the straight run; adjacent walls still contribute junction arms.
  if(axis)mask=r.kind==='wall'?mask|axis:axis;
  if(r.kind!=='wall')mask=(mask&5)&&!(mask&10)?5:10;
  r.mask=mask;
 }
 applyShoreBanks(out,catalog,profile);
 if(profile)for(const r of out)if(r.kind==='liquid'&&nativeWater(catalog.get(r.id)?.name))r.height+=surfaceSeaOffset(r.z,profile);
 const roofSupports=new Set(out.filter(r=>r.kind==='floor'||['wall','window','door','open-door'].includes(r.kind)).map(r=>at(r.x,r.y,r.z)));for(const t of tiles)if(t.items.some(i=>isBoundaryScenery(i.id)))roofSupports.add(at(t.x-origin.x,t.y-origin.y,t.z));
 roofHeights(out.filter(r=>r.kind==='roof'),roofSupports);
 const columns=new Map();for(const r of out){const key=at(r.x,r.y,r.z);if(!columns.has(key))columns.set(key,[]);columns.get(key).push(r);}
 const supportOffsets=layoutSurfaceOffsets(out.filter(r=>!r.shore));for(const r of walls.values())r.height+=supportOffsets.get(at(r.x,r.y,r.z))??0;
 for(const r of walls.values()){
  const above=columns.get(at(r.x,r.y,r.z-1))??[],below=columns.get(at(r.x,r.y,r.z+1))??[],upperWall=above.find(a=>['wall','window','door','open-door'].includes(a.kind)),upperFloor=above.some(a=>a.kind==='floor'),roof=above.find(a=>a.kind.includes('roof'));
  const touching=[];if(r.mask&5||r.mask===0)touching.push(...(columns.get(at(r.x+1,r.y,r.z-1))??[]));if(r.mask&10||r.mask===0)touching.push(...(columns.get(at(r.x,r.y+1,r.z-1))??[]));if((r.mask&5)&&(r.mask&10)||r.mask===0)touching.push(...(columns.get(at(r.x+1,r.y+1,r.z-1))??[]));const edgeFloor=touching.some(a=>a.kind==='floor');
  r.wallHeight=upperWall?upperWall.height-r.height:upperFloor?landFloorHeight(r.z-1)-r.height-LAND_SLAB_THICKNESS:roof?roof.height-r.height-LAND_SLAB_THICKNESS:edgeFloor?landFloorHeight(r.z-1)-r.height:LAND_WALL_HEIGHT;
  r.wallTopCap=!upperWall&&!upperFloor&&!roof;
  r.wallBottomCap=!below.some(a=>['wall','window','door','open-door'].includes(a.kind));
 }
 for(const r of out)if(['wall','window','door','open-door'].includes(r.kind)&&r.wallHeight===undefined){const canonical=walls.get(at(r.x,r.y,r.z));Object.assign(r,{height:canonical.height,wallHeight:canonical.wallHeight,wallTopCap:canonical.wallTopCap,wallBottomCap:canonical.wallBottomCap});}
 return assignWallBoundaries(out);
}

/** Map roofs contain no 3D pitch. Infer a low hip from their footprint, sharing vertex heights. */
export function roofHeights(records,ceilings=new Set()){
 const cells=new Map(records.map(r=>[at(r.x,r.y,r.z),r])),distance=new Map(),queue=[];
 for(const r of records)if(directions.some(([dx,dy])=>!cells.has(at(r.x+dx,r.y+dy,r.z)))){distance.set(at(r.x,r.y,r.z),0);queue.push(r);}
 for(let i=0;i<queue.length;i++){const r=queue[i],d=distance.get(at(r.x,r.y,r.z));for(const [dx,dy]of directions){const k=at(r.x+dx,r.y+dy,r.z);if(cells.has(k)&&!distance.has(k)){distance.set(k,d+1);queue.push(cells.get(k));}}}
 const vertex=(x,y,z)=>[[x-1,y-1],[x,y-1],[x,y],[x-1,y]].some(([a,b])=>ceilings.has(at(a,b,z)))?0:Math.min(LAND_ROOF_PITCH_MAX,...[[x-1,y-1],[x,y-1],[x,y],[x-1,y]].map(([a,b])=>cells.has(at(a,b,z))?((distance.get(at(a,b,z))??0)+1)*.35:0));
 for(const r of records)r.corners=[[0,0],[1,0],[1,1],[0,1]].map(([dx,dy])=>vertex(r.x+dx,r.y+dy,r.z));
 return records;
}

export function worldModel(r){
 if(r.kind==='liquid')return 25;
 if(r.kind==='solid-ground')return 24;
 if(r.kind==='floor')return 22;if(r.kind==='roof'||r.kind==='flat-roof')return 23;
 if(r.kind==='wall')return r.mask;
 return ({window:16,door:18,'open-door':20})[r.kind]+(r.mask===5?1:0);
}
export function modelPrisms(model){return model===24?[[0,0,1,1,0,1]]:model<16?wallPrisms(model):model<22?wallPrisms(model%2?5:10,model<18?'window':model<20?'door':'open-door'):[];}
/** Native openings retain their height; only wall/jamb/lintel tops extend into the new band. */
export function modelVolumes(model,height=LAND_WALL_HEIGHT,boundary=0){return boundaryPrisms(modelPrisms(model),model<22?boundary:0).map(([l,n,r,s,b,t])=>[l,n,r,s,model===24?b*height:b*LAND_WALL_BODY_HEIGHT,model===24?t*height:t===1?height:t*LAND_WALL_BODY_HEIGHT]);}
export function wallTextureBands(bottom,top){const bands=[];for(let b=bottom;b<top-1e-7;){const phase=Math.floor((b+1e-7)/LAND_WALL_BODY_HEIGHT)*LAND_WALL_BODY_HEIGHT,t=Math.min(top,phase+LAND_WALL_BODY_HEIGHT);bands.push([b,t,phase]);b=t;}return bands;}
/** Scenery anchors follow the highest actual roof or bank surface at the tile centre. */
export function layoutSurfaceOffsets(layout,profile){
 const surfaces=new Map();for(const r of layout)if(r.kind==='floor'||r.kind.includes('roof')){const key=at(r.x,r.y,r.z),height=r.shore?shoreHeight(r.shore,r.z,.5,.5,profile):r.height+(r.corners?(r.corners[0]+r.corners[2])/2:0);if(!surfaces.has(key)||height>surfaces.get(key).height)surfaces.set(key,{height,floor:r.z});}
 return new Map([...surfaces].map(([key,{height,floor}])=>[key,height-landFloorHeight(floor)]).filter(([,offset])=>Math.abs(offset)>1e-7));
}
export function validateCoastWorldDescriptor(value){
 if(!value||value.filename!=='world.json'||value.atlas!=='world-atlas.png'||typeof value.revision!=='string'||!/^[a-f0-9]{64}$/.test(value.revision))throw Error('Invalid 3D coast descriptor.');return value;
}
export function validateCoastWorld(w){
 if((w?.shoreline?.profile||w?.waterItems!==undefined)&&(!Array.isArray(w.waterItems)||w.waterItems.length>512||new Set(w.waterItems).size!==w.waterItems.length||w.waterItems.some(n=>!Number.isInteger(n)||n<1||n>65535)))throw Error('Invalid native water identities.');
 if(w?.shoreline&&!validShoreStandard(w.shoreline))throw Error('Shoreline layout mismatch. Rebuild structures and collision together.');
 if(w?.authoredModels!==undefined&&(!Array.isArray(w.authoredModels)||w.authoredModels.length>2048||new Set(w.authoredModels).size!==w.authoredModels.length||w.authoredModels.some(n=>!Number.isInteger(n)||n<1||n>65535)))throw Error('Invalid authored structural models.');
 // Surface records end in NW/NE/SE/SW; wall records end in height/cap flags/base offset/boundary code.
 const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 if(w?.materials?.length>1800||w?.chunks?.length>512||w?.chunks?.some(c=>c.records?.length>4096))throw new WorldRegionCapacityError('Subdivide the structural world region.');
 if(!w||w.version!==1||w.storeyHeight!==STOREY_HEIGHT||w.groundHeight!==GROUND_HEIGHT||!/^([a-f0-9]{64})$/.test(w.revision)||w.atlas?.filename!=='world-atlas.png'||w.atlas.width!==1020||!integer(w.atlas.height,34,4080)||w.atlas.height%34||!Array.isArray(w.materials)||w.materials.length>1800||!Array.isArray(w.chunks)||w.chunks.length>512)throw Error('Invalid 3D coast resource.');
 if(w.origin&&(!Number.isFinite(w.origin.x)||!Number.isFinite(w.origin.y)||Math.abs(w.origin.x)>2048||Math.abs(w.origin.y)>2048))throw Error('Invalid 3D coast origin.');
 const authoredModels=new Set(w.authoredModels??[]),slots=30*(w.atlas.height/34);for(const m of w.materials)if(!Array.isArray(m)||m.length!==3||!m.every(i=>integer(i,0,slots-1)))throw Error('Invalid 3D coast material.');
 let count=0;const keys=new Set();for(const c of w.chunks){const key=c.x+':'+c.y;if(!integer(c.x,-32,512)||!integer(c.y,-32,512)||c.x%16||c.y%16||keys.has(key)||!Array.isArray(c.records)||c.records.length>4096)throw Error('Invalid 3D coast chunk.');keys.add(key);count+=c.records.length;
  Object.defineProperty(c,'authoredModels',{value:authoredModels,configurable:true});
  Object.defineProperty(c,'shoreProfile',{value:w.shoreline?.profile,configurable:true});
  for(const r of c.records)if(!Array.isArray(r)||![10,11,19].includes(r.length)||(r.length>10&&(r[3]!==22||!Number.isInteger(r[10])||r[10]<1||r[10]>(w.shoreline?.profile?16383:2047)||!(r[10]&255)||r.slice(11).some(m=>!Number.isInteger(m)||m<0||m>(w.shoreline?.profile?16383:2047)||m&&!(m&255))))||!integer(r[0],c.x,c.x+15)||!integer(r[1],c.y,c.y+15)||!sourceFloor(r[2])||!integer(r[3],0,25)||!integer(r[4],0,w.materials.length-1)||!integer(r[5],0,65535)||(r[3]<22?(!Number.isFinite(r[6])||r[6]<0||r[6]>STOREY_HEIGHT+LAND_ROOF_PITCH_MAX+1e-7||!integer(r[7],0,3)||!Number.isFinite(r[8])||r[8]<LAND_ROOF_OFFSET-1e-7||r[8]>LAND_ROOF_OFFSET+LAND_ROOF_PITCH_MAX+1e-7||!validBoundary(r[9])):!r.slice(6,10).every(n=>Number.isFinite(n)&&n>=0&&n<=(r[3]===24?STOREY_HEIGHT:LAND_ROOF_PITCH_MAX))))throw Error('Invalid 3D coast instance: '+JSON.stringify(r));
 }
 if(count>100000)throw new WorldRegionCapacityError('3D coast exceeds its instance budget.');return w;
}

/** Structural walls reuse their complete front face on every vertical orientation. */
export function worldTextureSlot(model,slots,normalY,normalZ){return slots[normalY?0:model<22||normalZ?1:2];}
