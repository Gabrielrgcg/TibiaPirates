import {edgeWallBoxes,edgeMeshOffset,trimFloorTop} from '../../src/building-footprint.mjs';
import {sceneryComponentBounds} from '../../src/scenery-alignment.mjs';
export const HOUSE_FLOOR=Object.freeze({x:0,y:0,width:6,height:4});
export const PORCH_FLOOR=Object.freeze({x:1,y:4,width:4,height:2});
/** The same fixture feeds math/collision tests and the private native-texture browser scene. */
export function houseFixture({aligned=true,railMeshes=new Map()}={}){
 const walls=[],rails=[];
 for(const edge of ['north','south','west','east'])for(let slot=0;slot<(edge==='north'||edge==='south'?6:4);slot++){
  const kind=edge==='south'&&slot===2?'open-door':edge==='north'&&[1,4].includes(slot)||edge==='west'&&slot===1||edge==='east'&&slot===2?'window':'wall';
  const style=edge==='north'?'framework wall':edge==='east'?'brick wall':edge==='west'?'stone wall':slot%2?'framework wall':'stone wall';
  for(const box of edgeWallBoxes({floor:HOUSE_FLOOR,edge,slot,kind,aligned}))walls.push({box,style,edge,slot,kind});
 }
 const choices=[{id:1516,edge:'south',slot:0},{id:1524,edge:'south',slot:2},{id:1530,corner:'south-east'},{id:1526,edge:'east',slot:0},{id:1519,edge:'west',slot:0},{id:1519,edge:'west',slot:1}];
 for(const choice of choices){const mesh=railMeshes.get(choice.id);if(!mesh)continue;let offset;
  if(aligned)offset=edgeMeshOffset({bounds:mesh.bounds,floor:PORCH_FLOOR,...choice});else{const edge=choice.edge??'south',horizontal=edge==='south'||edge==='north';offset=choice.corner?[PORCH_FLOOR.x+PORCH_FLOOR.width-1,-mesh.bounds[1],PORCH_FLOOR.y+PORCH_FLOOR.height-1]:[horizontal?PORCH_FLOOR.x+choice.slot:PORCH_FLOOR.x+(edge==='east'?PORCH_FLOOR.width-1:0),-mesh.bounds[1],horizontal?PORCH_FLOOR.y+(edge==='south'?PORCH_FLOOR.height-1:0):PORCH_FLOOR.y+choice.slot];}
  const boxes=sceneryComponentBounds(mesh).map(b=>[b[0]+offset[0],b[2]+offset[2],b[3]-b[0],b[5]-b[2],b[1]+offset[1],b[4]+offset[1]]);rails.push({...choice,offset,boxes});
 }
 const solids=[...walls.map(p=>p.box),...rails.flatMap(p=>p.boxes)],cuts=solids.filter(b=>b[4]<1e-6&&b[5]>0),floorTop=[];
 for(const [name,floor]of [['wooden floor',HOUSE_FLOOR],['stone tile',PORCH_FLOOR]])for(let x=floor.x;x<floor.x+floor.width;x++)for(let y=floor.y;y<floor.y+floor.height;y++)for(const rect of aligned?trimFloorTop([x,y,1,1],cuts):[[x,y,1,1]])floorTop.push({rect,tile:[x,y],style:name});
 const face=edge=>walls.filter(w=>w.edge===edge).map(w=>w.box),f=HOUSE_FLOOR,ledges={north:Math.min(...face('north').map(b=>b[1]))-f.y,south:f.y+f.height-Math.max(...face('south').map(b=>b[1]+b[3])),west:Math.min(...face('west').map(b=>b[0]))-f.x,east:f.x+f.width-Math.max(...face('east').map(b=>b[0]+b[2]))};
 return {aligned,walls,rails,solids,floorTop,floors:[HOUSE_FLOOR,PORCH_FLOOR],door:{x:2.5,y:4},ledges,maxExteriorFloorLedge:Math.max(0,...Object.values(ledges))};
}
