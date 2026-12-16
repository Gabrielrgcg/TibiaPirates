import {isSailModel} from './sail-rigging.mjs';
import {AssemblyTransforms,localTransform} from './assembly-transforms.mjs';
/** One blueprint revision owns rigid offsets; world points retain the original arithmetic. */
export class ShipGeometry {
  constructor(parts, shipId) {
    this.entries = new Map(); this.rotations = 0;
    for (const part of parts) this.entries.set(part, {
      part, radians:part.rotation*Math.PI/180,
      slot:`${shipId}:${part.objectId??(part.kind==='rudder'?'rudder':`${part.kind}:${part.x}:${part.y}`)}`,
      isSail:isSailModel(part.kind),
      world:{x:0,y:0}, anchor:{x:0,y:0}, ground:{x:0,y:0},
    });
  }
  update(ship) {
    const scale=ship.visualScale??1;
    if(this.heading===ship.heading&&this.scale===scale)return;
    const c=Math.cos(ship.heading),s=Math.sin(ship.heading);
    for(const entry of this.entries.values()){
      const p=entry.part;
      entry.xc=p.x*scale*c;entry.ys=p.y*scale*s;entry.xs=p.x*scale*s;entry.yc=p.y*scale*c;
      entry.angle=ship.heading+entry.radians;entry.degrees=entry.angle*180/Math.PI;
    }
    this.heading=ship.heading;this.scale=scale;this.rotations++;
  }
  place(part, ship) {
    const entry=this.entries.get(part),world=entry.world;
    world.x=ship.x+entry.xc-entry.ys;world.y=ship.y+entry.xs+entry.yc;
    return entry;
  }
  localMatrix(part,yaw=0){
    if(!this.transforms){
      const parts=[...this.entries.keys()],nodes=[{id:'ship'}],floors=new Set(parts.map(p=>p.deck??0));this.nodeIds=new Map();
      for(const floor of floors)nodes.push({id:'floor:'+floor,parentId:'ship'});
      for(const entry of this.entries.values()){
        const p=entry.part,id='part:'+JSON.stringify([p.objectId??null,p.kind,p.x,p.y,p.z??0,p.rotation??0]);this.nodeIds.set(p,id);
        nodes.push({id,parentId:'floor:'+(p.deck??0),local:localTransform({x:p.x,y:p.y,z:p.z??0,yaw:entry.radians}),channel:id});
      }this.transforms=new AssemblyTransforms(nodes);
    }
    const id=this.nodeIds.get(part);this.transforms.setPose(id,{yaw});return this.transforms.world(id);
  }
}
