import {floorAtHeight,landFloorHeight,LAND_LAST_FLOOR,LAND_SURFACE_FLOOR,LAND_STOREY_HEIGHT} from './land-surfaces.mjs';
import {compareNativeEntities} from './native-draw-order.mjs';
import {stairOpensFloor} from './land-solids.mjs';

const creatureFloors=new WeakMap();
function creatureSourceFloor(world,id,point){
 const geometry=world.geometry,revision=geometry.collisionRevision,items=geometry.itemCollisionState;
 const doors=world.doors,doorRevision=world.doorRevision,mechanisms=world.mechanismState?.revision;
 let cache=creatureFloors.get(world);
 if(!cache||cache.geometry!==geometry||cache.revision!==revision||cache.items!==items||
    cache.doors!==doors||cache.doorRevision!==doorRevision||cache.mechanisms!==mechanisms){
  cache={geometry,revision,items,doors,doorRevision,mechanisms,actors:new Map()};
  creatureFloors.set(world,cache);
 }
 const last=cache.actors.get(id);
 if(last&&last.x===point.x&&last.y===point.y&&last.z===point.z&&last.pointFloor===point.floor)return last.floor;
 const floor=world.support(point)?.floor;
 if(floor==null)return floorAtHeight(point.z);
 if(!last&&cache.actors.size>=512)cache.actors.delete(cache.actors.keys().next().value);
 cache.actors.set(id,{x:point.x,y:point.y,z:point.z,pointFloor:point.floor,floor});
 return floor;
}
/** Native floor numbers increase downward. Both cameras use the player's floor, never the boom height. */
export function actorSourceFloor(actor,point=actor?.worldPosition,world){
 if(actor?.water)return actor.water.floor??LAND_SURFACE_FLOOR;
 if(actor?.krakenMotion||actor&&!actor.terrainSupport&&!actor.flight)return LAND_SURFACE_FLOOR;
 if((actor?.terrainSupport||actor?.flight)&&actor.groundSurface?.floor!=null)return actor.groundSurface.floor;
 if(!point)return LAND_SURFACE_FLOOR;
 if(actor?.npc&&actor.id&&Number.isSafeInteger(world?.geometry?.collisionRevision))return creatureSourceFloor(world,actor.id,point);
 return world?.support(point)?.floor??floorAtHeight(point.z);
}
const neighbours=[[0,0],[-1,0],[1,0],[0,-1],[0,1]];
const contains=(r,x,y)=>x>=r[0]&&x<r[0]+r[2]&&y>=r[1]&&y<r[1]+r[3];
const nativeOpenings=new WeakMap(),emptyOpenings=[];
export const OPENING_WINDOW=128;
export function nearbyOpenings(world,point,cache){
 const index=world?.geometry?.index;if(!index||!point)return emptyOpenings;
 const x=Math.floor(point.x/16)*16,y=Math.floor(point.y/16)*16,revision=world.mechanismState?.revision;
 const saved=cache?.openingArea;
 if(saved&&saved.index===index&&saved.x===x&&saved.y===y&&saved.revision===revision)return saved.rows;
 let tiles=nativeOpenings.get(index);
 if(!tiles){
  const unique=new Map(),add=(a,b)=>unique.set(a+':'+b,[a,b,1,1]);
  for(const [a,b,f] of index.holes??[])if(f===7)add(a,b);
  for(const ramp of index.stairs??[])if(ramp[9]===8){
   for(let a=Math.floor(ramp[0]);a<ramp[0]+ramp[2];a++)for(let b=Math.floor(ramp[1]);b<ramp[1]+ramp[3];b++)
    if(stairOpensFloor(ramp,a,b,landFloorHeight(7),7))add(a,b);
  }
  tiles=[...unique.values()];nativeOpenings.set(index,tiles);
 }
 const near=r=>r[0]+r[2]>x-OPENING_WINDOW/2&&r[0]<x+OPENING_WINDOW/2&&r[1]+r[3]>y-OPENING_WINDOW/2&&r[1]<y+OPENING_WINDOW/2;
 const rows=tiles.filter(near);
 for(const r of world.mechanismState?.voids??[])if(floorAtHeight(r[4])===7&&near(r)&&!rows.some(t=>r.slice(0,4).every((v,i)=>v===t[i])))rows.push(r);
 if(cache)cache.openingArea={index,x,y,revision,rows};
 return rows;
}

/** 3D depth and the camera sightline handle overhead cover. The streaming range stays stable under a roof. */
export function connectedFloorVisibility(actor,point=actor?.worldPosition,world,cache){
 const floor=actorSourceFloor(actor,point,world);
 const openings=nearbyOpenings(world,point,cache);
 const first=0;
 // The approach already includes both sides of a surface crossing.
 const last=floor>LAND_SURFACE_FLOOR||openings.length?LAND_LAST_FLOOR:LAND_SURFACE_FLOOR;
 if(cache?.connected?.floor===floor&&cache.connected.openings===openings)return cache.connected;
 const result={floor,first,last,openings,range:[first,last],key:first+':'+last,localCutaway:true};
 if(cache)cache.connected=result;
 return result;
}

export function floorVisibility(actor,point=actor?.worldPosition,world,cache){
 const floor=actorSourceFloor(actor,point,world);
 let first=floor>LAND_SURFACE_FLOOR?Math.max(8,floor-2):0;
 const openings=floor<=LAND_SURFACE_FLOOR?nearbyOpenings(world,point,cache):emptyOpenings;
 const last=floor>LAND_SURFACE_FLOOR?Math.min(LAND_LAST_FLOOR,floor+2):LAND_SURFACE_FLOOR+(openings.length?2:0);
 const geometry=world?.geometry;
 const x=point&&Math.floor(point.x)+.5,y=point&&Math.floor(point.y)+.5;
 const revision=geometry?.collisionRevision,items=geometry?.itemCollisionState;
 const doors=world?.doorRevision,mechanisms=world?.mechanismState?.revision;
 const cacheable=cache&&point&&Number.isSafeInteger(revision);
 const sameTile=cacheable&&cache.world===world&&cache.geometry===geometry&&cache.revision===revision&&
  cache.doorState===world.doors&&cache.items===items&&cache.doors===doors&&cache.mechanisms===mechanisms&&
  cache.floor===floor&&cache.tileX===x&&cache.tileY===y&&cache.z===point.z;
 if(sameTile&&cache.x===point.x&&cache.y===point.y&&cache.pointFloor===point.floor)return cache.result;
 let complete=true;
 if(sameTile)first=cache.coveredFirst;
 else if(point&&geometry&&first<floor){
  const offset=(floor-first)*LAND_STOREY_HEIGHT/2;
  const data=geometry.query(x-1,y-offset-1,x+offset+1,y+1);
  complete=!data.missing;
  // Like the native map view, inspect the occupied tile and open cardinal neighbours,
  // both directly above and along P45's covered-floor projection.
  for(const [dx,dy]of neighbours){
   const px=x+dx,py=y+dy;
   if((dx||dy)&&data.solids.some(r=>contains(r,px,py)&&r[4]<point.z+.9&&r[5]>point.z+.9&&world.solid(r,data)))continue;
   for(let upper=floor-1;upper>=first;upper--){
    const shift=(floor-upper)*LAND_STOREY_HEIGHT/2;
    if(data.surfaces.some(({r})=>r[9]===upper&&(contains(r,px,py)||contains(r,px+shift,py-shift)))){first=upper+1;break;}
   }
  }
 }
 // Coverage is tile-based. A sloped ceiling can change inside that same tile.
 const coveredFirst=first;
 const ceiling=point&&(!cacheable||first<floor)?world?.ceiling(point):null;
 if(ceiling!=null){
  // Roofs sit just below their source plane; round to that plane before excluding covered floors.
  const above=floorAtHeight(ceiling);
  first=Math.max(first,Math.min(floor,above+Number(ceiling<landFloorHeight(above)+.3)));
 }
 const previous=cache?.result;
 const result=previous?.floor===floor&&previous.first===first&&previous.openings===openings?previous:{floor,first,last,range:[first,last],key:first+':'+last,openings};
 if(cacheable&&complete){
  cache.world=world;cache.geometry=geometry;cache.revision=revision;cache.items=items;
  cache.doorState=world.doors;cache.doors=doors;cache.mechanisms=mechanisms;cache.floor=floor;cache.coveredFirst=coveredFirst;
  cache.tileX=x;cache.tileY=y;cache.z=point.z;cache.x=point.x;cache.y=point.y;cache.pointFloor=point.floor;
  cache.result=result;
 }else if(cache){
  cache.world=cache.geometry=cache.doorState=cache.items=null;
 }
 return result;
}
export const floorIsVisible=(visibility,floor)=>!visibility||floor>=visibility.first&&floor<=visibility.last;
export function compareFloorDraws(a,b){return (b.floor??7)-(a.floor??7)||compareNativeEntities(a,b)||(a.layer??0)-(b.layer??0)||a.depth-b.depth;}
