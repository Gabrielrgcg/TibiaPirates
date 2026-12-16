import {roofCell,roofRectangles} from '../../naval/src/roof-coverage.mjs';
import {shoreTriangles,shoreWaterHeight,subtractPolygonRect} from '../../naval/src/shore-banks.mjs';
import {EMPTY_PLACEMENTS,placementOffset,recordPlacementKind,recordPlacementKey} from './world-placements.mjs';
import {boxGroundDistance,distanceForFloor,groundRectDistance,terrainPriority} from './render-distance.mjs';
import {bindFloorMask} from './floor-mask.mjs';
import {readWorldAsset} from './world-asset-read.mjs';
import {trimFloorTop} from './world-boundary.mjs';
import {stairOpensFloor} from '../../naval/src/land-solids.mjs';
import {nativeEarthCapHeight,CAVE_EARTH_HEIGHT,CAVE_WALL_RENDER_HEIGHT,earthWallBounds,landFloorHeight,LAND_LAST_FLOOR,LAND_SLAB_THICKNESS,LAND_WALL_HEIGHT,LAND_WALL_BODY_HEIGHT,visibleFloorRange,floorAtHeight} from '../../naval/src/land-surfaces.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {validateCoastWorld,validateCoastWorldDescriptor,modelVolumes,wallTextureBands,worldTextureSlot} from './coast-world.mjs';

const cube=new THREE.BoxGeometry(1,1,1).toNonIndexed();
const cubeP=cube.getAttribute('position'),cubeN=cube.getAttribute('normal');
// A null build floor means resident geometry shared by all connected 3D storeys.
const residentFloors=Object.freeze([0,LAND_LAST_FLOOR]);
const hiddenBelowSurface=(floor,model,viewFloor)=>viewFloor!=null&&viewFloor<=7&&floor>7&&model!==22;
const visibleRecord=(z,model,range,onlyFloor=false,viewFloor)=>!hiddenBelowSurface(z,model,viewFloor)&&z>=range[0]&&z<=range[1]&&(onlyFloor||!(range[0]>=7&&z===range[0]&&model<22));
function recordVolumes(model,floor,cap,boundary,viewFloor,offsetZ,profile){
 const boxes=model===24?[[0,0,1,1,...earthWallBounds(floor,viewFloor===null?floor:viewFloor,cap,offsetZ)]]:modelVolumes(model,cap||LAND_WALL_HEIGHT,boundary);
 if(floor<=7)return boxes;
 const ceiling=(model===24?CAVE_EARTH_HEIGHT:CAVE_WALL_RENDER_HEIGHT)-offsetZ;
 // The export clips earth below native liquid. Preserve that basin in the connected mesh.
 if(model===24&&viewFloor===null&&cap>0&&cap<CAVE_EARTH_HEIGHT)boxes[0][5]=Math.min(boxes[0][5],cap,cap-offsetZ,
  floor===8?nativeEarthCapHeight(shoreWaterHeight(7,profile))-.005-landFloorHeight(floor)-offsetZ:Infinity);
 for(const box of boxes)box[5]=Math.min(box[5],ceiling);
 return boxes.filter(box=>box[5]>box[4]+1e-7);
}
function activeModel(world,model,x,d,z){
 if(!world.land||model<18||model>=22)return model;
 const id='door:'+x+':'+(-d-1)+':'+z,door=world.land.geometry.door(id);return door?(world.land.open(door[0],door)?20:18)+model%2:model;
}
const tileCorners=[[0,1],[1,1],[1,0],[0,0]];
const slabEdgeUV=tileCorners.map((a,i)=>{const b=tileCorners[(i+1)%4];return [a,b,b,a];});
const caps=(model,height,flags,bottom,top)=>({top:model===24||top<height-1e-7||Boolean(flags&1),bottom:model===24||bottom>1e-7||Boolean(flags&2)});
function chunkFloorCuts(chunk,placements){
 const cuts=new Map();for(const r of chunk.records)if(r[3]<22){const offset=placementOffset(placements,'wall',r[5]),key=r.slice(0,3).join(':');if(!cuts.has(key))cuts.set(key,[]);for(const b of modelVolumes(r[3]>=18?20+r[3]%2:r[3],r[6]||LAND_WALL_HEIGHT,r[9]))cuts.get(key).push([b[0]+offset[0],b[1]-offset[1],b[2]-b[0],b[3]-b[1],b[4]+(r[8]??0)+offset[2],b[5]+(r[8]??0)+offset[2]]);}return cuts;
}
function floorCutsFor(record,cuts,placements){const v=placementOffset(placements,'tile',record[5]);return (cuts.get(record.slice(0,3).join(':'))??[]).filter(c=>c[4]-v[2]<1e-6&&c[5]-v[2]>0).map(c=>[c[0]-v[0],c[1]+v[1],c[2],c[3]]);}
function bankFaces(record,cuts,underside,profile){
 let polygons=shoreTriangles(record[10],record[2],record.length===19?record.slice(11):null,profile);for(const cut of cuts)polygons=polygons.flatMap(p=>subtractPolygonRect(p,cut));
 const faces=[],edges=new Map(),key=p=>p.map(n=>Math.round(n*1e9)).join(':');
 for(const p of polygons){for(let i=1;i<p.length-1;i++){faces.push({p:[p[0],p[i+1],p[i]],side:false});if(underside)faces.push({p:[p[0],p[i],p[i+1]].map(a=>[a[0],a[1],a[2]-LAND_SLAB_THICKNESS]),side:false});}if(underside)for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],k=[key(a),key(b)].sort().join('|');if(edges.has(k))edges.delete(k);else edges.set(k,[a,b]);}}
 for(const [a,b]of edges.values())faces.push({p:[a,b,[b[0],b[1],b[2]-LAND_SLAB_THICKNESS],[a[0],a[1],a[2]-LAND_SLAB_THICKNESS]],side:true});return faces;
}
// Early private atlases enlarged just the painted fringe of a connection sprite.
// Recover the intact native ground tile beside that bank from the same regional atlas.
const nativeGroundTiles=new WeakMap();
function bankSlot(world,record){
 const [x,y,floor,,material]=record;
 if(world.bankTexture!==1)return world.materials[material][0];
 let ground=nativeGroundTiles.get(world.chunks);
 if(!ground){
  ground=new Map();const liquid=new Set(world.waterItems);
  for(const chunk of world.chunks)for(const r of chunk.records)
   if(r[3]===22&&!r[10]&&!liquid.has(r[5])&&r.slice(6,10).every(h=>h===0))ground.set(r[0]+':'+r[1]+':'+r[2],world.materials[r[4]][0]);
  nativeGroundTiles.set(world.chunks,ground);
 }
 const reach=Math.ceil(world.shoreline?.profile?.reach??2)+1;
 for(let radius=0;radius<=reach;radius++)for(let j=-radius;j<=radius;j++)for(let i=-radius;i<=radius;i++){
  if(Math.max(Math.abs(i),Math.abs(j))!==radius)continue;
  const slot=ground.get((x+i)+':'+(y+j)+':'+floor);if(slot!==undefined)return slot;
 }
 return world.materials[material][0];
}
const chunkCosts=new WeakMap();
export function coastChunkBytes(...args){const job=coastChunkBytesJob(...args);let step;do{step=job.next();}while(!step.done);return step.value;}
export function* coastChunkBytesJob(chunk,range=[0,15],placements=EMPTY_PLACEMENTS,onlyFloor=false,tagFloors=false,viewFloor){
 const key=range.join(':')+':'+Boolean(onlyFloor)+':'+Boolean(tagFloors)+':'+viewFloor;let cache=chunkCosts.get(chunk);if(cache?.placements!==placements||cache?.profile!==chunk.shoreProfile){cache={placements,profile:chunk.shoreProfile,values:new Map()};chunkCosts.set(chunk,cache);}if(cache.values.has(key))return cache.values.get(key);
 const cuts=chunkFloorCuts(chunk,placements);let total=0;for(const r of chunk.records){yield;total+=recordBytes(r);}
 const result=total*(tagFloors?37/32:1);cache.values.set(key,result);if(cache.values.size>8)cache.values.delete(cache.values.keys().next().value);return result;
 function recordBytes(r){const bytes=0;
 if(r[3]===24&&chunk.authoredModels?.has(r[5]))return bytes;
 if(!visibleRecord(r[2],r[3],range,onlyFloor,viewFloor))return bytes;
 if(r[3]<22||r[3]===24){const height=r[3]===24?r[6]:(r[6]||LAND_WALL_HEIGHT),flags=r[6]?r[7]:3;return bytes+recordVolumes(r[3],r[2],r[6],r[9],viewFloor,placementOffset(placements,recordPlacementKind(r),r[5])[2]+(r[3]<22?(r[8]??0):0),chunk.shoreProfile).reduce((n,[,,,,b,t])=>{const c=caps(r[3],height,flags,b,t);return n+(wallTextureBands(b,t).length*24+(c.top?6:0)+(c.bottom?6:0))*32;},0);}
 if(r[3]===22&&r[10])return bytes+bankFaces(r,floorCutsFor(r,cuts,placements),r[2]!==7||range[0]>=7,chunk.shoreProfile).reduce((n,f)=>n+(f.p.length===4?6:3)*32,0);
 const extra=r[3]===22?(trimFloorTop([0,0,1,1],floorCutsFor(r,cuts,placements)).length-1)*6:0;
 return bytes+((r[3]===25||r[2]===7&&r[3]===22&&range[0]<7?6:36)+extra)*32;
 }
}
export function coastWorldGeometry(chunk,world,range=[0,15]){
 const job=coastWorldGeometryJob(chunk,world,range);let step;do{step=job.next();}while(!step.done);return step.value;
}
export function* coastWorldGeometryJob(chunk,world,range=[0,15]){
 const poolPositions=[],poolFloors=[],positions=[],normals=[],uv=[],floors=[],groundFlags=[],origin=world.origin??{x:384,y:340},floorCuts=chunkFloorCuts(chunk,world.placements);let translation=[0,0,0],sourceFloor,sourceModel;const ranges=[];
 let tileInset=1.5,tileSpan=31;
 const tex=(slot,u,v)=>[(slot%30*34+tileInset+u*tileSpan)/world.atlas.width,1-(Math.floor(slot/30)*34+tileInset+(1-v)*tileSpan)/world.atlas.height];
 const vertex=(p,n,slot,u,v)=>{positions.push(p[0]+translation[0],p[1]+translation[2],p[2]-translation[1]);normals.push(...n);uv.push(...tex(slot,u,v));if(world.floorVisibility){floors.push(sourceFloor);groundFlags.push(sourceModel===22||sourceModel===24&&n[1]>.5?1:0);}};
 const quad=(points,slot,reverse=false,coords=tileCorners)=>{
  const order=reverse?[0,1,2,0,2,3]:[0,2,1,0,3,2];
  for(let t=0;t<6;t+=3){const a=points[order[t]],b=points[order[t+1]],c=points[order[t+2]],u=b.map((v,i)=>v-a[i]),v=c.map((n,i)=>n-a[i]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],length=Math.hypot(...n)||1;for(let j=0;j<3;j++){const i=order[t+j];vertex(points[i],n.map(v=>v/length),slot,...coords[i]);}}
 };
 for(const [recordIndex,record]of chunk.records.entries()){
  yield;
  const [mx,my,z,rawModel,material,id,...corners]=record;sourceFloor=z;sourceModel=rawModel;translation=placementOffset(world.placements,recordPlacementKind(record),id);if(world.selectable)ranges.push([positions.length/9,recordIndex]);
  if(rawModel===24&&(chunk.authoredModels?.has(id)||world.editorStructures?.has(id)))continue;
  if(!visibleRecord(z,rawModel,range,world.onlyFloor,world.viewFloor))continue;
  // The padded coastal atlas meets the repeating seabed at texture edges.
  const nativeFloor=rawModel===23||rawModel===22&&(!record[10]||world.bankTexture===3&&z===7);
  tileInset=nativeFloor?1:1.5;tileSpan=nativeFloor?32:31;
  let model=rawModel;
  const x=origin.x+mx,d=-origin.y+my,height=rawModel===25?shoreWaterHeight(z,world.waterItems?.includes(id)?world.shoreline?.profile:undefined):landFloorHeight(z,rawModel===23)+(rawModel<22?(corners[2]??0):0),slots=world.materials[material];
  model=activeModel(world,model,x,d,z);
  if(world.land&&model>=22&&model!==24&&(world.land.geometry.index.stairs??[]).some(r=>stairOpensFloor(r,x,-d-1,height,z)))continue;
  if(model>=22&&model!==24&&world.land?.geometry.holes.has(x+':'+(-d-1)+':'+z))continue;
  if(model===25&&world.poolMaterial&&!world.selectable&&world.waterItems?.includes(id)){
   for(const [u,v] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]]){
    poolPositions.push(x+u+translation[0],height+translation[2],d+v-translation[1]);poolFloors.push(z);
   }
   continue;
  }
  if(model===22&&record[10]){
   const surfaceSlot=bankSlot(world,record);
   for(const face of bankFaces(record,floorCutsFor(record,floorCuts,world.placements),z!==7||range[0]>=7,world.shoreline?.profile)){
    yield;const points=face.p.map(([u,v,h])=>[x+u,h,d+v]),a=points[0],b=points[1],c=points[2],u=b.map((v,i)=>v-a[i]),v=c.map((n,i)=>n-a[i]),normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],length=Math.hypot(...normal)||1;
    for(const i of face.p.length===4?[0,1,2,0,2,3]:[0,1,2])vertex(points[i],normal.map(n=>n/length),face.side?slots[1]:surfaceSlot,face.side?(Math.abs(normal[0])>Math.abs(normal[2])?face.p[i][1]:face.p[i][0]):face.p[i][0],face.side?(i<2?1:0):1-face.p[i][1]);
   }continue;
  }
  if(model>=22&&model!==24){
   const top=[[x,height+corners[0],d],[x+1,height+corners[1],d],[x+1,height+corners[2],d+1],[x,height+corners[3],d+1]];
   const cuts=model===22?floorCutsFor(record,floorCuts,world.placements):[];
   if(cuts.length){for(const [l,n,w,h]of trimFloorTop([0,0,1,1],cuts)){const coords=[[l,n],[l+w,n],[l+w,n+h],[l,n+h]];const points=coords.map(([u,v])=>[x+u,height,d+v]);for(const i of [0,2,1,0,3,2])vertex(points[i],[0,1,0],slots[0],coords[i][0],1-coords[i][1]);}}else quad(top,slots[0]);
   if(model!==25&&(z!==7||model===23||range[0]>=7)){
    const bottom=top.map(p=>[p[0],p[1]-LAND_SLAB_THICKNESS,p[2]]);
    quad(bottom,slots[0],true);
    for(let i=0;i<4;i++){
     const j=(i+1)%4;
     quad([top[i],top[j],bottom[j],bottom[i]],slots[0],true,slabEdgeUV[i]);
    }
   }
   continue;
  }
  const volumeHeight=model===24?corners[0]:(corners[0]||LAND_WALL_HEIGHT),flags=corners[0]?corners[1]:3,sourceBoxes=recordVolumes(model,z,volumeHeight,corners[3],world.viewFloor,translation[2]+(model<22?(corners[2]??0):0),world.shoreline?.profile);
  const boxes=world.land?sourceBoxes.flatMap(([l,n,r,s,b,t])=>world.land.geometry.stairCuts.clip([x+l,-d-s,r-l,s-n,height+b,height+t]).map(a=>[a[0]-x,-a[1]-a[3]-d,a[0]+a[2]-x,-a[1]-d,a[4]-height,a[5]-height])):sourceBoxes;
  for(const [left,north,right,south,bottom,top]of boxes){const cap=caps(model,volumeHeight,flags,bottom,top);
   for(const [b,t,phase]of wallTextureBands(bottom,top))for(let i=0;i<cubeP.count;i++){
    const nx=cubeN.getX(i),ny=cubeN.getY(i),nz=cubeN.getZ(i);if(ny>0&&(t<top-1e-7||!cap.top)||ny<0&&(b>bottom+1e-7||!cap.bottom))continue;
    const px=(left+right)/2+cubeP.getX(i)*(right-left),py=(b+t)/2+cubeP.getY(i)*(t-b),pd=(north+south)/2+cubeP.getZ(i)*(south-north),slot=worldTextureSlot(model,slots,ny,nz);
    const u=ny?px:nz?px:pd,v=ny?1-pd:(py-phase)/LAND_WALL_BODY_HEIGHT;
    vertex([x+px,height+py,d+pd],[nx,ny,nz],slot,u,v);
   }
  }
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));if(world.floorVisibility){g.setAttribute('sourceFloor',new THREE.Float32BufferAttribute(floors,1));g.setAttribute('orbitGround',new THREE.Uint8BufferAttribute(groundFlags,1));}g.computeBoundingBox();g.computeBoundingSphere();if(world.selectable)g.userData.records=ranges;
 if(poolPositions.length){
  const water=new THREE.BufferGeometry();water.setAttribute('position',new THREE.Float32BufferAttribute(poolPositions,3));water.setAttribute('sourceFloor',new THREE.Float32BufferAttribute(poolFloors,1));
  water.setAttribute('orbitGround',new THREE.Uint8BufferAttribute(new Uint8Array(poolFloors.length).fill(1),1));
  water.computeBoundingBox();g.boundingBox.union(water.boundingBox);g.boundingBox.getBoundingSphere(g.boundingSphere);g.userData.water=water;
  g.addEventListener('dispose',()=>water.dispose());
 }
 return g;
}

/** One static index + atlas, nearby merged chunks, bounded retained GPU buffers. */
export class CoastWorldView{
 constructor(scene,{fetchImpl=globalThis.fetch.bind(globalThis),decode=blob=>createImageBitmap(blob,{imageOrientation:'flipY'}),byteBudget=24*1048576}={}){this.scene=scene;this.fetch=fetchImpl;this.decode=decode;this.byteBudget=byteBudget;this.meshes=new Map();this.bytes=0;this.generation=0;this.floorUniform={value:new THREE.Vector2(-1,16)};}
 source(url,knownDescriptor=null){
  const key=url+':'+(knownDescriptor?.revision??'');if(key===this.sourceKey)return;this.clear();this.url=url;this.sourceKey=key;if(!url)return;const generation=this.generation,controller=this.controller=new AbortController();
  this.loading=(async()=>{let bitmap,texture;
   try{
    const read=(path,limit)=>readWorldAsset(this.fetch,path,{credentials:'same-origin',signal:controller.signal},async response=>{if(!response.ok)throw Error('3D coast resource unavailable: '+path.split('?')[0]);const blob=await response.blob();if(blob.size>limit)throw Error('3D coast resource exceeds its budget.');return blob;});
    const manifest=knownDescriptor?{world:knownDescriptor}:JSON.parse(await (await read(url,262144)).text());if(!manifest.world)return;
    const descriptor=validateCoastWorldDescriptor(manifest.world);
    const base=url.slice(0,url.lastIndexOf('/')+1),suffix='?v='+descriptor.revision,world=validateCoastWorld(JSON.parse(await (await read(base+descriptor.filename+suffix,8*1048576)).text()));
    if(world.revision!==descriptor.revision)throw Error('3D coast revision mismatch.');
    bitmap=await this.decode(await read(base+descriptor.atlas+suffix,8*1048576));if(bitmap.width!==world.atlas.width||bitmap.height!==world.atlas.height)throw Error('3D coast atlas dimensions mismatch.');
    if(generation!==this.generation||controller.signal.aborted){bitmap.close();return;}
    texture=new THREE.Texture(bitmap);texture.colorSpace=THREE.SRGBColorSpace;texture.flipY=false;texture.minFilter=texture.magFilter=THREE.NearestFilter;texture.generateMipmaps=false;texture.needsUpdate=true;
    this.world=world;this.entries=world.chunks.map((c,index)=>({c,index,bytes:null}));this.texture=texture;this.bitmap=bitmap;this.material=new THREE.MeshLambertMaterial({map:texture,alphaTest:.5});this.textureBytes=bitmap.width*bitmap.height*4;
    bindFloorMask(this.material,this.floorUniform);
   }catch(error){bitmap?.close();texture?.dispose();if(!controller.signal.aborted)this.error=error.message;}
   finally{if(generation===this.generation)this.loading=null;}
  })();
 }
 update(eye,budget){
  if(!this.world)return;
  const connected=this.floorVisibility?.localCutaway;
  const viewFloor=connected?null:(this.floorVisibility?.floor??this.floor??floorAtHeight(eye.y));
  const range=connected?residentFloors:this.floorVisibility?.range??(this.onlyFloor?[this.floor,this.floor]:visibleFloorRange(this.floor??floorAtHeight(eye.y))),includeFirstWalls=this.onlyFloor||Boolean(this.floorVisibility),floorKey=range.join(':')+':'+Boolean(includeFirstWalls)+(viewFloor>7?':'+viewFloor:'');
  this.floorUniform.value.set(...(this.floorVisibility?.range??[-1,16]));
  if(this.placements!==this.appliedPlacements){
   const before=this.appliedPlacements?.entries??{},after=this.placements?.entries??{},changed=new Set([...new Set([...Object.keys(before),...Object.keys(after)])].filter(key=>!key.startsWith('scenery:')&&(before[key]??[0,0,0]).join(':')!==(after[key]??[0,0,0]).join(':')));
   if(changed.size){for(const [index,mesh]of this.meshes)if(this.world.chunks[index].records.some(r=>changed.has(recordPlacementKey(r))))mesh.userData.placementDirty=true;this.resetEntries();}
   this.appliedPlacements=this.placements;
  }
  if(this.world.viewFloor>7&&viewFloor<=7){
   for(const [index,mesh] of this.meshes)if(this.world.chunks[index].records.some(r=>hiddenBelowSurface(r[2],r[3],viewFloor)))this.remove(index,mesh);
  }
  this.world.editorStructures=this.editorStructures;this.world.viewFloor=viewFloor;this.world.placements=this.placements;this.world.selectable=this.selectable;this.world.onlyFloor=includeFirstWalls;this.world.floorVisibility=this.floorVisibility;if(floorKey!==this.floorKey){this.floorRange=range;this.floorKey=floorKey;this.resetEntries();}
  if(this.land){
   const next=this.land.geometry.holes,previous=this.renderedHoles;
   if(next!==previous){
    this.renderedHoles=next;
    const o=this.world.origin??{x:384,y:340};
    for(const [i,mesh] of this.meshes)if(this.world.chunks[i].records.some(([x,y,f,m])=>{
     if(m<22||m===24)return false;
     const key=[o.x+x,o.y-y-1,f].join(':');return Boolean(next?.has(key))!==Boolean(previous?.has(key));
    }))mesh.userData.placementDirty=true;
   }
   this.world.land=this.land;this.world.poolMaterial=this.poolMaterial;if(this.doorRevision!==this.land.doorRevision){for(const [index,mesh]of this.meshes)if(this.world.chunks[index].records.some(r=>r[3]>=18&&r[3]<22))mesh.userData.placementDirty=true;this.doorRevision=this.land.doorRevision;}}
  this.updated=true;
  const distances=distanceForFloor(connected?undefined:this.floor),focus=this.travelFocus;
  const selectionKey=[eye.x,eye.z,focus?.x,focus?.z,floorKey,distances.prefetch,this.byteBudget].join(':');
  if(this.selectionKey!==selectionKey||this.selectionEntries!==this.entries){
   this.selectionKey=selectionKey;this.selectionEntries=this.entries;
   const o=this.world.origin??{x:384,y:340};
   this.near=this.entries.filter(e=>{
    const x=o.x+e.c.x,z=-o.y+e.c.y;
    e.d=groundRectDistance(x,z,16,16,eye);
    e.priority=terrainPriority(e.d,x,z,16,16,focus);
    return e.d<distances.prefetch;
   }).sort((a,b)=>a.priority-b.priority||a.d-b.d);
  }
  let estimates=0,residentBytes=0;
  for(const e of this.near){
   if(this.prioritizeEntry&&e.d>=12)break;
   if(e.bytes===null){
    if(budget&&(!budget.available||estimates>=2))break;
    estimates++;
    e.costJob??=coastChunkBytesJob(e.c,range,this.placements,includeFirstWalls,Boolean(this.floorVisibility),viewFloor);
    let step;
    if(budget)step=budget.advance(e.costJob);
    else do{step=e.costJob.next();}while(!step.done);
    if(!step.done)break;
    e.bytes=step.value;e.costJob=null;
   }
   residentBytes+=e.bytes;
   // Build admitted ground before estimating more distant chunks.
   const mesh=this.meshes.get(e.index);
   if(budget&&e.bytes>0&&residentBytes<=this.byteBudget&&(!mesh||mesh.userData.placementDirty||mesh.userData.floorKey!==floorKey))break;
  }
  const wanted=[];let reserved=0;
  for(const entry of this.near){if(entry.bytes===null||entry.bytes===0)continue;if(reserved+entry.bytes>this.byteBudget)break;reserved+=entry.bytes;wanted.push(entry);}const keys=new Set(wanted.map(e=>e.index));
  for(const [index,mesh]of this.meshes)if(!keys.has(index)&&(this.entries[index]?.bytes!==null||this.entries[index]?.d>=distances.prefetch)){mesh.visible=false;}
  while(this.bytes>this.byteBudget){const old=[...this.meshes].find(([key])=>!keys.has(key));if(!old)break;this.remove(...old);}
  if(this.geometryJob&&(this.prioritizeEntry&&this.entries[this.geometryJob.index].d>=12||!keys.has(this.geometryJob.index)||this.geometryJob.floorKey!==floorKey||this.geometryJob.placements!==this.placements||this.geometryJob.doors!==this.land?.doorRevision)){this.geometryJob.job.return();this.geometryJob=null;}
  let built=0;
  for(const {c,index,d}of wanted){const old=this.meshes.get(index);if(old)old.visible=boxGroundDistance(old.geometry.boundingBox,this.renderEye??eye)<distances.far;if(this.prioritizeEntry&&d>=12||old&&!old.userData.placementDirty&&old.userData.floorKey===floorKey)continue;if(this.geometryJob&&this.geometryJob.index!==index)continue;if(built++>=1)continue;
    let geometry;
    if(budget){
     this.geometryJob??={index,floorKey,placements:this.placements,doors:this.land?.doorRevision,job:coastWorldGeometryJob(c,{...this.world},this.floorRange)};
     const step=budget.advance(this.geometryJob.job);if(!step.done)break;geometry=step.value;this.geometryJob=null;
    }else{this.geometryJob?.job.return();this.geometryJob=null;geometry=coastWorldGeometry(c,this.world,this.floorRange);}
    const bytes=[...Object.values(geometry.attributes),...Object.values(geometry.userData.water?.attributes??{})].reduce((n,a)=>n+a.array.byteLength,0);
   if(this.meshes.has(index))this.remove(index,this.meshes.get(index));
   while(this.bytes+bytes>this.byteBudget&&this.meshes.size){const old=[...this.meshes].find(([key])=>!keys.has(key));if(!old)break;this.remove(...old);}
   if(bytes>this.byteBudget){geometry.dispose();this.error='3D coast chunk exceeds its buffer budget.';continue;}
   const mesh=new THREE.Mesh(geometry,this.material);
   if(geometry.userData.water){
    const pool=new THREE.Mesh(geometry.userData.water,this.poolMaterial);pool.userData.liquid=true;pool.renderOrder=1;mesh.add(pool);
   }
   mesh.userData.waterBed=Boolean(geometry.attributes.orbitGround);mesh.userData.floorKey=floorKey;mesh.userData.owner={type:'terrain',islandId:'coast-world'};mesh.userData.chunk=c;mesh.userData.world=this.world;mesh.userData.support={x:(this.world.origin?.x??384)+c.x,z:-(this.world.origin?.y??340)+c.y,floors:[...new Set(c.records.filter(r=>visibleRecord(r[2],r[3],this.floorRange,includeFirstWalls,viewFloor)).map(r=>r[2]))]};mesh.userData.bytes=bytes;this.scene.add(mesh);mesh.visible=boxGroundDistance(geometry.boundingBox,this.renderEye??eye)<distances.far;this.meshes.set(index,mesh);this.bytes+=bytes;
  }
  const unfinished=wanted.filter(e=>{const mesh=this.meshes.get(e.index);return !mesh||mesh.userData.placementDirty||mesh.userData.floorKey!==floorKey;});
  const unknown=this.near.filter(e=>e.bytes===null);
  this.pendingChunks=unknown.length+unfinished.length;
  this.pendingDistance=Math.min(unknown[0]?.priority??Infinity,unfinished[0]?.priority??Infinity);
 }
 remove(index,mesh){mesh.removeFromParent();mesh.geometry.dispose();this.bytes-=mesh.userData.bytes;this.meshes.delete(index);}
 get chunks(){return [...this.meshes.values()].filter(m=>m.visible);}
 get supportChunks(){return [...this.meshes.values()];}
 get supportBounds(){
  const bounds=this.supportChunks.map(m=>m.userData.support);for(const e of this.near??[])if(e.bytes===0&&e.c.authoredModels?.size){if(!e.authoredSupport){const floors=[...new Set(e.c.records.filter(r=>r[3]===24&&e.c.authoredModels.has(r[5])&&visibleRecord(r[2],r[3],this.floorRange,true,this.world.viewFloor)).map(r=>r[2]))];e.authoredSupport={x:(this.world.origin?.x??384)+e.c.x,z:-(this.world.origin?.y??340)+e.c.y,floors};}if(e.authoredSupport.floors.length)bounds.push(e.authoredSupport);}return bounds;
 }
 cameraBounds(eye){
  if(!this.world)return [];const o=this.world.origin??{x:384,y:340},result=[];
  for(const c of this.world.chunks){if(Math.abs(o.x+c.x+8-eye.x)>24||Math.abs(-o.y+c.y+8-eye.z)>24)continue;
   for(const [mx,my,z,rawModel,,id, ...corners]of c.records){if(this.floorVisibility&&(z<this.floorVisibility.range[0]||z>this.floorVisibility.range[1])||this.floorRange&&(z<this.floorRange[0]||z>this.floorRange[1])||rawModel===25||hiddenBelowSurface(z,rawModel,this.world.viewFloor))continue;const x=o.x+mx,d=-o.y+my,model=activeModel(this.world,rawModel,x,d,z),h=landFloorHeight(z,model===23)+(model<22?(corners[2]??0):0);if(Math.hypot(x+.5-eye.x,d+.5-eye.z)>16)continue;
    if(model===24&&c.authoredModels?.has(id))continue;
    if(this.world.land&&model>=22&&model!==24&&(this.world.land.geometry.holes.has(x+':'+(-d-1)+':'+z)||(this.world.land.geometry.index.stairs??[]).some(r=>stairOpensFloor(r,x,-d-1,h,z))))continue;
    const levels=model===22&&corners[4]?shoreTriangles(corners[4],z,corners.length===13?corners.slice(5):null,this.world.shoreline?.profile).flatMap(t=>t.map(p=>p[2]-h)):corners;
    const offset=placementOffset(this.placements,recordPlacementKind([0,0,0,rawModel]),id);
    const sector=(model===23||model===22&&!corners[4])&&this.world.land?.geometry.cache?.get(Math.floor(x/32)+':'+Math.floor((-d-1)/32));
    const coverage=model===23?sector?.roofCoverage:model===22&&!corners[4]?sector?.floorCoverage:null;
    const footprint=coverage&&coverage.get(roofCell(x,-d-1,z));
    const boxes=model<22||model===24?recordVolumes(model,z,corners[0],corners[3],this.world.viewFloor,offset[2]+(model<22?(corners[2]??0):0),this.world.shoreline?.profile):(footprint?roofRectangles(footprint):[[0,0,1,1]]).map(rect=>[...rect,Math.min(...levels)-LAND_SLAB_THICKNESS,Math.max(...levels)]);
    for(const [l,n,r,s,b,t]of boxes){const box=new THREE.Box3(new THREE.Vector3(x+l+offset[0],h+b+offset[2],d+n-offset[1]),new THREE.Vector3(x+r+offset[0],h+t+offset[2],d+s-offset[1]));if(box.distanceToPoint(eye)<=15)result.push(box);}
   }
  }return result;
 }
 resetEntries(){for(const e of this.entries??[])e.costJob?.return();this.entries=this.world.chunks.map((c,index)=>({c,index,bytes:null}));}
 readyNear(eye){if(!this.world)return false;const o=this.world.origin??{x:384,y:340};return this.updated&&this.entries.filter(e=>(e.bytes===null||e.bytes>0)&&Math.hypot(Math.max(o.x+e.c.x-eye.x,0,eye.x-o.x-e.c.x-16),Math.max(-o.y+e.c.y-eye.z,0,eye.z+o.y-e.c.y-16))<12).every(e=>{const mesh=this.meshes.get(e.index);return e.bytes!==null&&mesh&&!mesh.userData.placementDirty&&mesh.userData.floorKey===this.floorKey;});}
 get ready(){return Boolean(this.world);}
 get stats(){return {ready:this.ready,chunks:this.meshes.size,pendingChunks:this.pendingChunks??0,bytes:this.bytes,textureBytes:this.textureBytes??0,bitmapBytes:this.bitmap?this.textureBytes:0,records:this.world?.chunks.reduce((n,c)=>n+c.records.length,0)??0,error:this.error??null};}
 clear(){for(const e of this.entries??[])e.costJob?.return();this.geometryJob?.job.return();this.geometryJob=null;this.selectionKey=this.selectionEntries=this.near=null;this.generation++;this.controller?.abort();this.controller=this.loading=null;for(const entry of this.meshes)this.remove(...entry);this.material?.dispose();this.texture?.dispose();this.bitmap?.close();this.world=this.material=this.texture=this.bitmap=this.entries=null;this.textureBytes=0;this.pendingChunks=0;this.pendingDistance=undefined;this.updated=false;this.floorKey=this.floorRange=null;this.error=null;}
 dispose(){this.clear();this.url=this.sourceKey=null;}
}
