import {modelVolumes} from './coast-world.mjs';
import {LAND_WALL_BODY_HEIGHT} from '../../naval/src/land-surfaces.mjs';
const EDGES=new Set(['north','south','west','east']),EPS=1e-9;
function checkFloor(floor){if(!floor||![floor.x,floor.y,floor.width,floor.height].every(Number.isFinite)||!Number.isInteger(floor.width)||!Number.isInteger(floor.height)||floor.width<1||floor.height<1)throw Error('Invalid building footprint.');}
function check(floor,edge,slot){checkFloor(floor);if(!EDGES.has(edge)||!Number.isInteger(slot)||slot<0||slot>=(edge==='north'||edge==='south'?floor.width:floor.height))throw Error('Invalid building boundary placement.');}
/** World-space boxes: x / map-y / width / depth / bottom / top. North/south own corner joints. */
export function edgeWallBoxes({floor,edge,slot,kind='wall',height=LAND_WALL_BODY_HEIGHT,aligned=true}){
 check(floor,edge,slot);if(!['wall','window','open-door'].includes(kind)||!Number.isFinite(height)||height<=0)throw Error('Invalid perimeter wall.');
 const horizontal=edge==='north'||edge==='south',model=kind==='wall'?(horizontal?10:5):(kind==='window'?16:20)+(horizontal?0:1),volumes=modelVolumes(model,height),cross=horizontal?1:0,lo=Math.min(...volumes.map(b=>b[cross])),hi=Math.max(...volumes.map(b=>b[cross+2])),thickness=hi-lo;
 let x=horizontal?floor.x+slot:floor.x+(edge==='east'?floor.width-1:0),y=horizontal?floor.y+(edge==='south'?floor.height-1:0):floor.y+slot;
 if(aligned){if(edge==='north')y=floor.y-lo;else if(edge==='south')y=floor.y+floor.height-hi;else if(edge==='west')x=floor.x-lo;else x=floor.x+floor.width-hi;}
 return volumes.flatMap(([l,n,r,s,b,t])=>{t=Math.min(t,height);let left=x+l,north=y+n,right=x+r,south=y+s;if(aligned&&!horizontal){north=Math.max(north,floor.y+thickness);south=Math.min(south,floor.y+floor.height-thickness);}return right-left>EPS&&south-north>EPS&&t-b>EPS?[[left,north,right-left,south-north,b,t]]:[];});
}
/** Position an existing mesh by its actual outer bounds; no geometry scaling or rotation. */
export function edgeMeshOffset({bounds:b,floor,edge,slot,corner}){
 if(!Array.isArray(b)||b.length!==6||!b.every(Number.isFinite)||[0,1,2].some(a=>b[a]>b[a+3]))throw Error('Invalid boundary mesh bounds.');
 checkFloor(floor);if(b[3]-b[0]>floor.width+EPS||b[5]-b[2]>floor.height+EPS)throw Error('Boundary mesh exceeds the footprint.');
 if(corner){const parts=corner.split('-');if(parts.length!==2||!['north','south'].includes(parts[0])||!['east','west'].includes(parts[1]))throw Error('Invalid building corner.');return [parts[1]==='east'?floor.x+floor.width-b[3]:floor.x-b[0],-b[1],parts[0]==='south'?floor.y+floor.height-b[5]:floor.y-b[2]];}
 check(floor,edge,slot);const horizontal=edge==='north'||edge==='south',a=horizontal?0:2,size=b[a+3]-b[a],min=horizontal?floor.x:floor.y,max=min+(horizontal?floor.width:floor.height);if(size>max-min+EPS)throw Error('Boundary mesh exceeds the footprint.');const center=Math.max(min+size/2,Math.min(max-size/2,min+slot+.5)),offset=[0,-b[1],0];offset[a]=center-(b[a]+b[a+3])/2;
 if(edge==='north')offset[2]=floor.y-b[2];else if(edge==='south')offset[2]=floor.y+floor.height-b[5];else if(edge==='west')offset[0]=floor.x-b[0];else offset[0]=floor.x+floor.width-b[3];return offset;
}
export {trimFloorTop} from './world-boundary.mjs';
