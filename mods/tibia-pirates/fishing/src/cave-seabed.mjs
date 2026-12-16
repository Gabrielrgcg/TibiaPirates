import {oceanSand} from './ocean-sand.mjs';
import {oceanFloorRuns,oceanCoverage,oceanNeighbours,EMPTY_SEA,hasOpenOcean} from '../../naval/src/ocean-floor.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {nearbyOpenings} from '../../naval/src/floor-visibility.mjs';
import {LAND_SLAB_THICKNESS,LAND_SURFACE_FLOOR} from '../../naval/src/land-surfaces.mjs';

// Red distinguishes open sightlines (0), coastal cover and mapped passage openings (255).
export const COAST_COVER_BYTE=64;
const size=32; // Native collision sector width in tiles.

// Surface vertices carry bed elevation. The shader raises them to the animated
// sea level, retaining the physical depth even behind a ship or a building.
export function mappedWaterGeometry(sector,left,bottom,rows,coverage,raisedBanks){
 const positions=[],indices=[],grid=new Uint32Array((size+1)*(size+1));
 const vertex=(x,y,z)=>{const id=positions.length/3;positions.push(x,z,-y);return id;};
 const flat=(x,y,z)=>{
  const k=(y-bottom)*(size+1)+x-left;
  if(!grid[k])grid[k]=vertex(x,y,z)+1;
  return grid[k]-1;
 };
 for(const row of rows){
  if(row.triangle){for(const p of row.triangle)indices.push(vertex(...p));continue;}
  const [x,y,width,height,z]=row;
  for(let i=0;i<width;i++){
   const a=x+i,b=a+1;
   const sw=flat(a,y,z+row[5]),se=flat(b,y,z+row[6]),ne=flat(b,y+height,z+row[7]),nw=flat(a,y+height,z+row[8]);
   indices.push(sw,se,nw,se,ne,nw);
  }
 }
 const banks=sector.banks;
 for(let i=0;banks&&i<banks.length;i++){
  if(raisedBanks?.has(i)||banks.metadata[2*i]!==LAND_SURFACE_FLOOR)continue;
  const t=banks.data.subarray(15*i+6,15*i+15);
  const x=Math.floor((t[0]+t[3]+t[6])/3)-left,y=Math.floor((t[1]+t[4]+t[7])/3)-bottom;
  if(coverage[y*size+x])for(let v=0;v<9;v+=3)indices.push(vertex(t[v],t[v+1],t[v+2]));
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeBoundingSphere();
 // The CPU geometry lives on the bed, the animated vertices live at the surface.
 g.boundingSphere.radius+=16;return g;
}

// The exterior seabed and authoritative ocean collision use the same triangles and flat strips.
export function caveSeabedGeometry(sector,left,bottom,level,openings=[],neighbours,openSea=false,runs=oceanFloorRuns(sector,left,bottom,level,openings,neighbours,openSea)){
 const {coverage:cells,rows}=runs;
 const positions=[],uv=[];
 for(const r of rows){
  const [x,y,w,h,z]=r;
  const triangles=r.triangle??[[x,y,z+r[5]],[x+w,y,z+r[6]],[x,y+h,z+r[8]],[x+w,y,z+r[6]],[x+w,y+h,z+r[7]],[x,y+h,z+r[8]]];
  for(const [u,v,height] of triangles){positions.push(u,height,-v);uv.push(u/3,v/3);}
 }
 // Native bank art streams separately. Back it with sand on the same collision
 // slope so its wet footprint already has a bottom when the atlas arrives.
 const bank=sector.banks;
 for(let i=0;bank&&i<bank.length;i++){
  if(runs.raisedBanks?.has(i)||bank.metadata[i*2]!==LAND_SURFACE_FLOOR)continue;
  const t=bank.data.subarray(i*15+6,i*15+15),x=Math.floor((t[0]+t[3]+t[6])/3)-left,y=Math.floor((t[1]+t[4]+t[7])/3)-bottom;
  if(cells[y*size+x])for(let j=6;j>=0;j-=3){positions.push(t[j],t[j+2],-t[j+1]);uv.push(t[j]/3,t[j+1]/3);}
 }
 if(!cells.includes(1))return null;
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 geometry.setAttribute('sourceFloor',new THREE.Float32BufferAttribute(new Float32Array(positions.length/3).fill(LAND_SURFACE_FLOOR),1));
 geometry.setAttribute('orbitGround',new THREE.Uint8BufferAttribute(new Uint8Array(positions.length/3).fill(1),1));
 geometry.userData.coverage=cells;geometry.computeVertexNormals();geometry.computeBoundingBox();return geometry;
}

function sandTexture(){
 const texture=new THREE.DataTexture(oceanSand,96,96);
 texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
 texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;return texture;
}

function rockMaterial(){
 // Offset courses with fractured edges. Wrap both the stones and their shading
 // so the rock can repeat at native pixel density on long foundation faces.
 const width=64,pixels=new Uint8Array(width*width*4);
 const noise=(x,y)=>{const n=Math.imul(x+1,73856093)^Math.imul(y+1,19349663);return ((n^(n>>>13))>>>0)%29;};
 for(let y=0;y<width;y++)for(let x=0;x<width;x++){
  const v=y+2*Math.sin(x*Math.PI/16)+Math.sin((x+y)*Math.PI/8);
  const row=Math.floor(v/12.8),u=x+row*13+2*Math.sin(y*Math.PI/8);
  const a=(u%16+16)%16,b=(v%12.8+12.8)%12.8;
  const grain=noise(x,y)*.33,stone=noise((Math.floor(u/16)%4+4)%4,(row+5)%5);
  const shade=48+stone+grain+(a<1||b<1?-21:b<2.4?18:0);
  pixels.set([shade,shade+4,shade+5,255],4*(y*width+x));
 }
 const texture=new THREE.DataTexture(pixels,width,width);
 texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
 texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
 texture.generateMipmaps=true;texture.needsUpdate=true;
 return new THREE.MeshLambertMaterial({map:texture,side:THREE.DoubleSide});
}

function slabFootings(sector,x,y,level,openings,caps){
 const closed=oceanCoverage(sector,x,y,level,true).map(wet=>1-wet);
 for(const [a,b,w,h] of openings){
  for(let v=Math.max(y,b);v<Math.min(y+size,b+h);v++)
   for(let u=Math.max(x,a);u<Math.min(x+size,a+w);u++)closed[(v-y)*size+u-x]=0;
 }
 const s=sector.surfaces;
 for(let k=0;k<s.length;k+=10){
  if(s[k+9]!==LAND_SURFACE_FLOOR||s[k+5]||s[k+6]||s[k+7]||s[k+8])continue;
  const right=Math.min(x+size,s[k]+s[k+2]),top=Math.min(y+size,s[k+1]+s[k+3]);
  for(let v=Math.max(y,s[k+1]);v<top;v++){
   let start=null;
   for(let u=Math.max(x,s[k]);u<=right;u++){
    if(u<right&&closed[(v-y)*size+u-x]){start??=u;continue;}
    if(start!==null){caps.push([start,v,u,v+1,s[k+4]-LAND_SLAB_THICKNESS-.002]);start=null;}
   }
  }
 }
}

function rockGeometry(walls,caps){
 const count=(walls.length+caps.length)*4;
 const positions=new Float32Array(count*3),uv=new Float32Array(count*2),normals=new Float32Array(count*3);
 const indices=count<65536?new Uint16Array(count/4*6):new Uint32Array(count/4*6);
 let vertex=0;
 // Share corners within a face. Adjoining faces keep their own flat normal and UV axis.
 function face(points,texcoords,nx,ny,nz){
  positions.set(points,vertex*3);uv.set(texcoords,vertex*2);
  for(let i=vertex;i<vertex+4;i++){normals[i*3]=nx;normals[i*3+1]=ny;normals[i*3+2]=nz;}
  indices.set([vertex,vertex+1,vertex+2,vertex,vertex+2,vertex+3],vertex/4*6);
  vertex+=4;
 }
 for(const [x,y,u,v,low,high] of walls){
  const a=(x===u?y:x)/2,b=(x===u?v:u)/2;
  face([x,low,-y,u,low,-v,u,high,-v,x,high,-y],
   [a,low/2,b,low/2,b,high/2,a,high/2],Math.sign(v-y),0,Math.sign(u-x));
 }
 for(const [x,y,u,v,h] of caps){
  face([x,h,-y,u,h,-y,u,h,-v,x,h,-v],
   [x/2,y/2,u/2,y/2,u/2,v/2,x/2,v/2],0,1,0);
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(positions,3));
 g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
 g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
 g.setAttribute('sourceFloor',new THREE.BufferAttribute(new Float32Array(count).fill(LAND_SURFACE_FLOOR),1));
 g.setAttribute('orbitGround',new THREE.BufferAttribute(new Uint8Array(count).fill(1),1));
 g.setIndex(new THREE.BufferAttribute(indices,1));
 return g;
}

export class CaveSeabed{
 constructor(scene,waterLayer=null,waterMaterial=null){this.scene=scene;this.waterLayer=waterLayer;this.waterMaterial=waterMaterial;this.sectors=new Map();this.material=new THREE.MeshLambertMaterial({map:sandTexture(),polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});}
 update(world,point,budget){
  const geometry=world.geometry,mechanisms=world.mechanismState?.revision,epoch=geometry.placementEpoch;
  const sx=Math.floor(point?.x/size),sy=Math.floor(point?.y/size),openSea=hasOpenOcean(geometry.index);
  if(!Object.is(sx,this.sx)||!Object.is(sy,this.sy)||this.geometry!==geometry||this.collision!==geometry.collisionRevision||this.mechanisms!==mechanisms||this.epoch!==epoch){
   const resident=new Map();
   if(openSea&&point){
    // The same five-sector window covers the water mask and the full fog range.
    // Collision may still retain distant sectors from the previous town.
    for(let y=Math.max(0,sy-2);y<=Math.min(Math.ceil(geometry.index.height/size)-1,sy+2);y++)
     for(let x=Math.max(0,sx-2);x<=Math.min(Math.ceil(geometry.index.width/size)-1,sx+2);x++){
      const key=x+':'+y,sector=geometry.cache.get(key)??(!geometry.descriptors.has(key)?EMPTY_SEA:null);
      if(sector)resident.set(key,sector);
     }
   }else for(const [key,sector] of geometry.cache)resident.set(key,sector);
   for(const [key,entry] of this.sectors)if(this.geometry!==geometry||resident.get(key)!==entry.sector){
    this.release(entry);this.sectors.delete(key);
   }
   this.sx=sx;this.sy=sy;this.geometry=geometry;this.collision=geometry.collisionRevision;this.mechanisms=mechanisms;this.epoch=epoch;
   this.revision=(this.revision??0)+1;
   this.waterLevel=geometry.index.shoreline?.profile?.seaLevel??0;
   this.pending=Array.from(resident,([key,sector])=>{
    const [x,y]=key.split(':').map(n=>Number(n)*size);
    const distance=point?(x+size/2-point.x)**2+(y+size/2-point.y)**2:0;
    return {key,sector,x,y,distance};
   }).sort((a,b)=>b.distance-a.distance);
  }
  const level=this.waterLevel;
  let built=false;
  while(this.pending.length){
   if(built&&budget&&!budget.available)break;
   const {key,sector,x,y}=this.pending.pop();
   // A wet sector owns the foundation even when the adjoining passage is across its border.
   const openings=nearbyOpenings(world,{x:x+size/2,y:y+size/2}).filter(r=>
    r[0]<x+size+1&&r[1]<y+size+1&&r[0]+r[2]>x-1&&r[1]+r[3]>y-1);
   const cuts=openings.map(r=>r.slice(0,4).join(':')).join('|'),old=this.sectors.get(key);
   const neighbours=oceanNeighbours(geometry.cache,x/size,y/size);
   if(old&&old.epoch===epoch&&old.cuts===cuts&&neighbours.every((s,i)=>s===old.neighbours[i]))continue;
   this.release(old);
   const runs=oceanFloorRuns(sector,x,y,level,openings,neighbours,openSea,geometry.oceanProfile);
   let bed=caveSeabedGeometry(sector,x,y,level,openings,neighbours,openSea,runs);
   let water=null;
   if(bed&&this.waterLayer){
    water=new THREE.Mesh(mappedWaterGeometry(sector,x,y,runs.rows,runs.coverage,runs.raisedBanks),this.waterMaterial);
    water.renderOrder=1;water.userData.liquid=true;this.waterLayer.add(water);
   }
   if(openSea&&sector.surfaces?.length&&(bed||neighbours.some((s,i)=>s&&oceanCoverage(s,x+(i%3-1)*size,y+(Math.floor(i/3)-1)*size,level,true).includes(1))))
    slabFootings(sector,x,y,level,openings,runs.caps);
   if(!bed&&runs.caps.length){
    bed=new THREE.BufferGeometry();bed.setAttribute('position',new THREE.Float32BufferAttribute([],3));bed.userData.coverage=runs.coverage;
   }
   const mesh=bed?new THREE.Mesh(bed,this.material):null;
   if(mesh&&(runs.walls.length||runs.caps.length)){
    this.rock??=rockMaterial();
    mesh.add(new THREE.Mesh(rockGeometry(runs.walls,runs.caps),this.rock));
   }
   if(mesh&&sector.holdDecks?.length){
    this.hullWood??=new THREE.MeshLambertMaterial({color:0x694628,side:THREE.DoubleSide});
    const underside=sector.holdDecks.map(([a,b,w,h,z])=>[a,b,a+w,b+h,z-LAND_SLAB_THICKNESS]);
    mesh.add(new THREE.Mesh(rockGeometry([],underside),this.hullWood));
   }
   if(mesh){mesh.userData.waterBed=true;mesh.userData.owner={type:'terrain',islandId:'cave-seabed'};this.scene.add(mesh);}
   this.sectors.set(key,{sector,mesh,water,cuts,openings,neighbours,epoch});
   if(!built)this.revision++;
   built=true;
  }
 }
 covers(point){
  if(point.z>=this.waterLevel)return false;
  const x=Math.floor(point.x),y=Math.floor(point.y),sx=Math.floor(x/size),sy=Math.floor(y/size);
  return this.sectors.get(sx+':'+sy)?.mesh?.geometry.userData.coverage[(y-sy*size)*size+x-sx*size]===1;
 }
 paintMask(bytes,left,bottom,width,surfaceMask){
  for(const [key,{mesh}] of this.sectors){
   const cells=mesh?.geometry.userData.coverage;if(!cells)continue;
   const [x,y]=key.split(':').map(n=>Number(n)*size);
   const start=Math.max(0,left-x),end=Math.min(size,left+width-x);
   if(start>=end)continue;
   for(let j=Math.max(0,bottom-y);j<Math.min(size,bottom+width-y);j++)for(let i=start;i<end;i++)
    if(cells[j*size+i])bytes[(y+j-bottom)*width+x+i-left]=255;
  }
  // The camera can cut through a bank while following a swimmer. Keep the cave hidden
  // across that closed upper tile, including a wall face exactly on the water/land seam.
  if(surfaceMask){
   const touchesWater=(x,y)=>{
    for(let j=Math.max(0,y-1);j<Math.min(width,y+2);j++)
     for(let i=Math.max(0,x-1);i<Math.min(width,x+2);i++)if(bytes[j*width+i])return true;
    return false;
   };
   for(const {sector} of this.sectors.values()){
    const r=sector.surfaces;
    for(let k=0;k<r.length;k+=10)if(r[k+9]===LAND_SURFACE_FLOOR){
     const x0=Math.max(0,Math.ceil(r[k]-left-.5)),x1=Math.min(width,Math.ceil(r[k]+r[k+2]-left-.5));
     const y0=Math.max(0,Math.ceil(r[k+1]-bottom-.5)),y1=Math.min(width,Math.ceil(r[k+1]+r[k+3]-bottom-.5));
     for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(touchesWater(x,y))surfaceMask[2*(y*width+x)]=COAST_COVER_BYTE;
    }
   }
   for(let i=0;i<bytes.length;i++)if(bytes[i])surfaceMask[2*i]=COAST_COVER_BYTE;
   // A packed bank can still include the pavement removed by an open mechanism.
   for(const {openings} of this.sectors.values())for(const [x,y,w,h] of openings){
    for(let j=Math.max(0,Math.ceil(y-bottom-.5));j<Math.min(width,y+h-bottom-.5);j++)for(let i=Math.max(0,Math.ceil(x-left-.5));i<Math.min(width,x+w-left-.5);i++){
     const k=2*(j*width+i);if(surfaceMask[k]===COAST_COVER_BYTE)surfaceMask[k]=0;
    }
   }
  }
 }
 release(entry){
  for(const face of entry?.mesh?.children??[])face.geometry.dispose();
  if(entry)for(const mesh of [entry.mesh,entry.water]){mesh?.removeFromParent();mesh?.geometry.dispose();}
 }
 dispose(){
  for(const entry of this.sectors.values())this.release(entry);
  this.sectors.clear();this.material.map.dispose();this.material.dispose();
  this.pending=[];
  this.hullWood?.dispose();this.rock?.map.dispose();this.rock?.dispose();
 }
}
