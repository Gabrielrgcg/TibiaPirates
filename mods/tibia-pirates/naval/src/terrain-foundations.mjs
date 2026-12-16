import {seabedLevel} from './ship-hardware.mjs';

const sides=6;
function random(text){
  let value=2166136261;for(const c of text)value=Math.imul(value^c.charCodeAt(0),16777619);
  return ()=>{value=(value+0x6d2b79f5)>>>0;let n=Math.imul(value^value>>>15,1|value);n^=n+Math.imul(n^n>>>7,61|n);return ((n^n>>>14)>>>0)/4294967296;};
}

/** Three open rings: the shelf hides the top and the seabed hides the bottom. Metres, Z up. */
export function foundationGeometry(island,seed=860){
  if(!['rock','coral'].includes(island.kind))return null;
  const scale=island.scale??1,z=island.z??0,heading=island.heading??0,width=island.foundationWidth??1;
  if(![island.x,island.y,scale,z,heading,width].every(Number.isFinite)||scale<=0||width<.5||width>3)throw RangeError('Invalid rock foundation placement.');
  const rng=random(`${seed}:${island.id}:${island.model}`),co=Math.cos(heading),si=Math.sin(heading),top=z-.55*scale;
  const depth=top-seabedLevel(island,seed);if(depth<=0)return null;
  const flare=1+(.9+depth*.12/scale)*width,drift={x:(rng()-.5)*scale*.3,y:(rng()-.5)*scale*.3};
  const points=Array.from({length:sides},(_,i)=>{const angle=(i+(rng()-.5)*.22)*Math.PI*2/sides,radius=.79+rng()*.10;return {x:Math.cos(angle)*radius*scale,y:Math.sin(angle)*radius*scale*.75};});
  const rings=[1,1+(flare-1)*.44,flare].map((factor,level)=>points.map(p=>{
    const variation=level? .97+rng()*.06:1,x=p.x*factor*variation+drift.x*level,y=p.y*factor*variation+drift.y*level;
    return {x:x*co-y*si,y:x*si+y*co,z:level===0?top:level===1?top-depth*(.4+rng()*.12):0};
  }));
  // A buried skirt also spans the existing stepped seabed between ring corners.
  const samples=[{x:0,y:0},...rings[2],...rings[2].map((p,i)=>({x:(p.x+rings[2][(i+1)%sides].x)/2,y:(p.y+rings[2][(i+1)%sides].y)/2}))];
  const bottom=Math.min(...samples.map(p=>seabedLevel({x:island.x+p.x,y:island.y+p.y},seed)))-.35;
  for(const p of rings[2])p.z=bottom;
  const positions=[],colors=[];
  for(let level=0;level<2;level++)for(let i=0;i<sides;i++){
    const j=(i+1)%sides,a=rings[level][i],b=rings[level+1][i],c=rings[level+1][j],d=rings[level][j];
    const shade=.86+rng()*.25,color=[.28,.34,.34].map(v=>v*shade);
    for(const triangle of [[a,b,c],[a,c,d]])for(const p of triangle){positions.push(p.x,p.y,p.z);colors.push(...color);}
  }
  return {rings,seabed:bottom+.35,positions:new Float32Array(positions),colors:new Float32Array(colors)};
}

/** Snapshot metadata may be cloned; retain geometry by placement values, not object identity. */
export class TerrainFoundations{
  constructor(){this.entries=new Map();this.revision=0;}
  sync(map){
    const active=new Set(),result=[];
    for(const island of map.islands??[]){
      if(!['rock','coral'].includes(island.kind))continue;
      active.add(island.id);
      const signature=[map.seed??860,island.id,island.kind,island.model,island.x,island.y,island.z??0,island.heading??0,island.scale??1,island.foundationWidth??1].join(':');
      let entry=this.entries.get(island.id);
      if(entry?.signature!==signature){entry={id:island.id,signature,island,geometry:foundationGeometry(island,map.seed??860)};this.entries.set(island.id,entry);this.revision++;}
      if(entry.geometry)result.push(entry);
    }
    for(const id of this.entries.keys())if(!active.has(id)){this.entries.delete(id);this.revision++;}
    return result;
  }
  clear(){this.entries.clear();this.revision++;}
}
