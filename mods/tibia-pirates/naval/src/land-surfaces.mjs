import {coveredRoofPoint} from './roof-coverage.mjs';
export const LAND_BODY=Object.freeze({radius:.2,height:1.45,step:.25,slope:1,skin:.0001});
export const LAND_GROUND_HEIGHT=1.205,LAND_WALL_BODY_HEIGHT=1.75;
export const LAND_SLAB_THICKNESS=LAND_WALL_BODY_HEIGHT*.02,LAND_ROOF_CLEARANCE=LAND_SLAB_THICKNESS,LAND_ROOF_PITCH_MAX=.8;
export const LAND_STOREY_HEIGHT=LAND_WALL_BODY_HEIGHT+LAND_SLAB_THICKNESS*3;
// Built architecture keeps its roof clearance. Native cave earth uses a half-wall silhouette.
export const CAVE_EARTH_HEIGHT=LAND_WALL_BODY_HEIGHT/2;
export const CAVE_WALL_RENDER_HEIGHT=LAND_STOREY_HEIGHT-LAND_SLAB_THICKNESS-.01;
// Native surface-water basins end at -0.10 m in the unshifted map.
export const nativeEarthCapHeight=waterLevel=>Math.min(-.095,waterLevel-.12);
// Exterior depth is measured from the authored still-water plane, before the wave offset.
export const oceanFloorHeight=level=>Math.min(-.5,level)-2.5;
export const SEWER_GRATE=430;
export const LAND_SURFACE_FLOOR=7,LAND_LAST_FLOOR=15;
export const fixedHullRim=(id,floor)=>floor===LAND_SURFACE_FLOOR&&id>=4883&&id<=4905;
export const sourceFloor=floor=>Number.isInteger(floor)&&floor>=0&&floor<=LAND_LAST_FLOOR;
export const floorAtHeight=height=>Math.max(0,Math.min(LAND_LAST_FLOOR,Math.round(LAND_SURFACE_FLOOR-(height-LAND_GROUND_HEIGHT)/LAND_STOREY_HEIGHT)));
export const visibleFloorRange=floor=>floor>LAND_SURFACE_FLOOR?[floor-1,Math.min(LAND_LAST_FLOOR,floor+1)]:[0,LAND_SURFACE_FLOOR];
export const LAND_ROOF_OFFSET=-(LAND_SLAB_THICKNESS+LAND_ROOF_CLEARANCE);
export const LAND_WALL_HEIGHT=LAND_STOREY_HEIGHT+LAND_ROOF_OFFSET-LAND_SLAB_THICKNESS;
export const LAND_VERTICAL_LAYOUT=Object.freeze({version:2,storey:LAND_STOREY_HEIGHT,ground:LAND_GROUND_HEIGHT,wallBody:LAND_WALL_BODY_HEIGHT,slab:LAND_SLAB_THICKNESS,roofOffset:LAND_ROOF_OFFSET,roofPitch:LAND_ROOF_PITCH_MAX});
export function landFloorHeight(floor,roof=false){return LAND_GROUND_HEIGHT+(7-floor)*LAND_STOREY_HEIGHT+(roof?LAND_ROOF_OFFSET:0);}
// A clipped cap is the bed of the water above. Its cave-facing side spans the storey.
export function earthWallBounds(floor,viewFloor,cap,offsetZ=0){
 return floor>LAND_SURFACE_FLOOR&&floor===viewFloor?[-Math.max(0,offsetZ),LAND_STOREY_HEIGHT-Math.min(0,offsetZ)]:[0,cap];
}
export const authoredTerrainSolid=(r,ids)=>Boolean(ids?.size&&r[7].startsWith('terrain:')&&ids.has(Number(r[7].slice(r[7].lastIndexOf(':')+1))));
/** A saved terrain cap may raise an existing source floor by a walkable step. */
export function authoredTerrainHeight(solids,ids,p,floor,height){
 if(!ids?.size)return height;let top=height;
 for(const r of solids)if(authoredTerrainSolid(r,ids)&&r[5]>top&&r[5]<=height+LAND_BODY.step+1e-6&&floorAtHeight(r[5])===floor&&p.x>=r[0]-1e-6&&p.x<=r[0]+r[2]+1e-6&&p.y>=r[1]-1e-6&&p.y<=r[1]+r[3]+1e-6)top=r[5];
 return top;
}
/** Triangulation matches the SW/SE/NW and SE/NE/NW rendered faces. */
export function surfaceHeight(r,x,y){
 if(r.triangle){const n=surfaceNormal(r,x,y),p=r.triangle[0];return p[2]-(n.x*(x-p[0])+n.y*(y-p[1]))/n.z;}
 const u=Math.max(0,Math.min(1,(x-r[0])/r[2])),v=Math.max(0,Math.min(1,(y-r[1])/r[3]));
 return r[4]+(u+v<=1?r[5]+u*(r[6]-r[5])+v*(r[8]-r[5]):r[7]+(1-u)*(r[8]-r[7])+(1-v)*(r[6]-r[7]));
}
export function surfaceNormal(r,x,y){
 if(r.triangle){
  if(r.normal)return r.normal;
  const [a,b,c]=r.triangle;
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,length=Math.hypot(nx,ny,nz)*(nz<0?-1:1);
  return r.normal=Object.freeze({x:nx/length,y:ny/length,z:nz/length});
 }
 const u=(x-r[0])/r[2],v=(y-r[1])/r[3],dx=u+v<=1?(r[6]-r[5])/r[2]:(r[7]-r[8])/r[2],dy=u+v<=1?(r[8]-r[5])/r[3]:(r[7]-r[6])/r[3],n=Math.hypot(dx,dy,1);return {x:-dx/n,y:-dy/n,z:1/n};
}

export function surfaceContains(r,x,y){
 if(r.roofCoverage&&!coveredRoofPoint(r,x,y))return false;
 if(!r.triangle)return x>=r[0]&&x<=r[0]+r[2]&&y>=r[1]&&y<=r[1]+r[3];
 const [a,b,c]=r.triangle,cross=(p,q)=>(q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]),v=[cross(a,b),cross(b,c),cross(c,a)];return v.every(n=>n>=-1e-7)||v.every(n=>n<=1e-7);
}
export function triangleSurface(triangle,floor,id,itemId){
 const [a,b,c]=triangle;
 const left=Math.min(a[0],b[0],c[0]),bottom=Math.min(a[1],b[1],c[1]),low=Math.min(a[2],b[2],c[2]);
 const r=[left,bottom,Math.max(a[0],b[0],c[0])-left,Math.max(a[1],b[1],c[1])-bottom,
  low,0,0,Math.max(a[2],b[2],c[2])-low,0,floor];
 r.triangle=triangle;return {r,id,itemId,shore:true};
}
