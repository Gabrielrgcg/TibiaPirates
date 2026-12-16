import * as T from '../../naval/vendor/three/three.module.min.js';
import {floorAtHeight,landFloorHeight,LAND_SLAB_THICKNESS,surfaceContains} from '../../naval/src/land-surfaces.mjs';

export const ROOM_SIZE=32;
const AREA=ROOM_SIZE*ROOM_SIZE;

/** One byte per tile in the occupied roof footprint. Sewer cover uses the whole local window. */
export class RoomCutaway{
 constructor(){
  this.tiles=new Uint8Array(AREA);
  this.texture=new T.DataTexture(this.tiles,ROOM_SIZE,ROOM_SIZE,T.RedFormat);
  this.texture.minFilter=this.texture.magFilter=T.NearestFilter;this.texture.needsUpdate=true;
  this.bounds=new T.Vector4();
  this.sourceFloor={value:-1};
 }
 contains(x,y,height,sourceFloor=-1){
  const b=this.bounds;
  const upperFloor=b.w===2&&sourceFloor>=0&&sourceFloor<this.sourceFloor.value;
  if(!b.w||(!upperFloor&&height<b.z))return false;
  const col=Math.floor(x-b.x),row=Math.floor(y-b.y);
  return col>=0&&col<ROOM_SIZE&&row>=0&&row<ROOM_SIZE&&(b.w===2||this.tiles[row*ROOM_SIZE+col]===255);
 }
 update(world,point,floor){
  if(!world||!point){this.bounds.w=0;this.world=null;return;}
  const x=Math.floor(point.x),y=Math.floor(point.y);
  // Quantized origin keeps an entire aligned viewport inside the cave cut, including its projected edges.
  const left=Math.floor(x/8)*8-12,bottom=Math.floor(y/8)*8-12;
  const ceiling=landFloorHeight(floor-1,true)-LAND_SLAB_THICKNESS-.01;
  const b=this.bounds;

  const g=world.geometry,revision=g.collisionRevision,items=g.itemCollisionState,doors=world.doorRevision,mechs=world.mechanismState?.revision;
  const current=this.world===world&&this.geometry===g&&this.revision===revision&&this.items===items&&this.doors===doors&&this.mechs===mechs&&this.floor===floor;
  if(current&&this.x===x&&this.y===y&&(!this.onSlope||this.height===point.z))return;
  if(floor<=7&&current&&b.x===left&&b.y===bottom&&this.contains(point.x,point.y,Infinity)){this.x=x;this.y=y;return;}
  Object.assign(this,{world,geometry:g,revision,items,doors,mechs,floor,x,y});
  this.sourceFloor.value=floor;this.height=point.z;this.onSlope=false;
  if(floor>7){
   const r=world.support?.(point)?.r;
   this.onSlope=Boolean(r?.length===10&&Math.max(r[5],r[6],r[7],r[8])>Math.min(r[5],r[6],r[7],r[8]));
   const openRamp=this.onSlope&&world.ceiling(point)==null;
   b.set(left,bottom,ceiling,openRamp?0:2);
   return;
  }
  b.set(left,bottom,ceiling,0);
  const overhead=world.ceiling(point);
  if(overhead==null)return;
  const coverFloor=Math.min(floor-1,floorAtHeight(overhead));
  const data=g.query(left,bottom,left+ROOM_SIZE,bottom+ROOM_SIZE,point.z+.5,Infinity);
  if(data.missing)this.world=null;
  const tiles=this.tiles;tiles.fill(0);
  const mark=r=>{
   const xmax=Math.min(ROOM_SIZE,Math.ceil(r[0]+r[2]-left)),ymax=Math.min(ROOM_SIZE,Math.ceil(r[1]+r[3]-bottom));
   for(let j=Math.max(0,Math.floor(r[1]-bottom));j<ymax;j++)for(let i=Math.max(0,Math.floor(r[0]-left));i<xmax;i++){
    if(surfaceContains(r,left+i+.5,bottom+j+.5))tiles[j*ROOM_SIZE+i]=1;
   }
  };
  for(const {r} of data.surfaces)if(r[9]===coverFloor)mark(r);
  for(const r of data.solids)if(r[4]>=ceiling&&floorAtHeight(r[4])===coverFloor&&world.solid(r,data,point))mark(r);
  const start=(y-bottom)*ROOM_SIZE+x-left;
  if(!tiles[start])return;
  const queue=[start];tiles[start]=255;
  const visit=i=>{if(tiles[i]===1){tiles[i]=255;queue.push(i);}};
  for(let n=0;n<queue.length;n++){
   const i=queue[n],col=i%ROOM_SIZE;
   if(col>0)visit(i-1);if(col+1<ROOM_SIZE)visit(i+1);
   if(i>=ROOM_SIZE)visit(i-ROOM_SIZE);if(i+ROOM_SIZE<AREA)visit(i+ROOM_SIZE);
  }
  b.w=1;this.texture.needsUpdate=true;
 }
 dispose(){this.texture.dispose();}
}
