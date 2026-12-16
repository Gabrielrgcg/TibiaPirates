import { shipClass,layoutDeckIndex } from './ship-classes.mjs';
import {constructionDeck,DECK_LEVELS,stairContains,stairHeight} from './ship-construction.mjs';
/** Solid one-metre deck blocks, including exposed risers on the raised quarterdeck. */
export const deckElevation = (point, ship) => {
 const construction=constructionDeck(ship);
 if(construction){const stair=construction.stairs.find(s=>s.id===point.rampId);return stair?stairHeight(point,stair):Number.isFinite(point.z)?point.z:DECK_LEVELS[point.deck??0];}
 if (ship?.layout?.version === 2) return .85; const c = shipClass(ship); return point.x < -(c.length - 1) / 2 + 1.5 && Math.abs(point.y) < (c.beam - 2) / 2 ? 1.85 : .85;
};
export function deckCellContains(point,cell){
 if(Math.abs(point.x-cell.x)>.5+1e-8||Math.abs(point.y-cell.y)>.5+1e-8)return false;
 if(!cell.outline)return true;
 const x=point.x-cell.x,y=point.y-cell.y;
 return cell.outline.every(([ax,ay],i)=>{const [bx,by]=cell.outline[(i+1)%cell.outline.length];return (bx-ax)*(y-ay)-(by-ay)*(x-ax)>=-1e-8;});
}
export function deckContains(point, ship) {
  if (deckHoleAt(point, ship)) return false;
  if (ship?.layout?.version === 2){
   const construction=constructionDeck(ship),stair=construction?.stairs.find(s=>s.id===point.rampId);
   if(stair&&stairContains(point,stair,.08))return true;
   const z=construction?deckElevation(point,ship):null;
   return layoutDeckIndex(ship).buckets.get(`${Math.floor(point.x)}:${Math.floor(point.y)}`)?.some(p=>(z===null||Math.abs(p.z-z)<.2)&&deckCellContains(point,p))??false;
  }
  const c = shipClass(ship), half = (c.length - 1) / 2, beam = (c.beam - 1) / 2;
  const column = Math.floor(point.x + .5);
  return column >= -half && column <= half && Math.abs(point.y) <= Math.max(0, beam - Math.max(0, column - (half - beam))) + .5;
}

export const deckHoleAt = (point, ship) => ship?.deckHoles?.find(h => (!constructionDeck(ship)||Math.abs(h.z-deckElevation(point,ship))<.2)&&Math.abs(point.x-h.x)<.5-1e-8 && Math.abs(point.y-h.y)<.5-1e-8);

export function deckHeightIndex(blueprint) {
  const heights = new Map();
  for (const part of blueprint) if (part.kind === 'deck') {
    const key = `${part.x}:${part.y}`;
    heights.set(key, Math.max(heights.get(key) ?? -Infinity, part.z));
    if(part.thickness)heights.set(`${key}:${part.z}`,part.z);
  }
  return heights;
}

function deckTopology(part, heights) {
  const top = part.z, bottom = part.thickness?top-part.thickness:top > .9 ? .85 : 0;
  const corners = (part.outline??[[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]).map(([x, y]) => ({ x: part.x + x, y: part.y + y, z: top }));
  const faces = [];
  for (let index=0;index<corners.length;index++) {
    const a=corners[index],b=corners[(index+1)%corners.length],length=Math.hypot(b.x-a.x,b.y-a.y);if(length<1e-8)continue;
    const nx=(b.y-a.y)/length,ny=-(b.x-a.x)/length,key=`${part.x+nx}:${part.y+ny}`;
    const neighbor = Math.max(bottom, (part.thickness?heights.get(`${key}:${top}`):heights.get(key)) ?? bottom);
    const lower = Math.max(bottom, Math.min(top, neighbor));
    if (lower >= top) continue;
    faces.push({ nx, ny, points: [{ ...a, z: lower }, { ...b, z: lower }, b, a] });
  }
  return { sides: faces, top: { kind: 'top', points: corners } };
}

function visibleFaces(topology, c, s) {
  const faces = [];
  for (const {nx, ny, points} of topology.sides) {
    const wx = nx * c - ny * s, wy = nx * s + ny * c;
    if (wx - wy > 1e-8) faces.push({ kind: 'side', shade: wx > .3 ? 'light' : 'dark', points });
  }
  faces.push(topology.top); return faces;
}

export function deckFaces(part, blueprint, heading = 0, heights = deckHeightIndex(blueprint)) {
  return visibleFaces(deckTopology(part, heights), Math.cos(heading), Math.sin(heading));
}

function deckShape(local, c, s, scale, closed = false) {
  const vertices = local.map(p => ({xc:p.x*scale*c,ys:p.y*scale*s,xs:p.x*scale*s,yc:p.y*scale*c,z:p.z*scale}));
  return {local, vertices, screen:vertices.map(()=>({x:0,y:0})), closed};
}

/** Owned by one blueprint revision; projection retains the original arithmetic and stroke coordinates. */
export class DeckGeometry {
  constructor(blueprint, heights = deckHeightIndex(blueprint)) {
    this.blueprint = blueprint; this.entries = new Map(); this.builds = 0;
    for (const part of blueprint) if (part.kind === 'deck') {
      const planks = [-.17, .17].map(v => [{x:part.x-.48,y:part.y+v,z:part.z},{x:part.x+.48,y:part.y+v,z:part.z}]);
      this.entries.set(part, {topology:deckTopology(part, heights), planks});
    }
  }
  get(part, heading, scale = 1) {
    const entry = this.entries.get(part); if (!entry) return;
    if (entry.heading !== heading || entry.scale !== scale) {
      if (this.heading !== heading) { this.c = Math.cos(heading); this.s = Math.sin(heading); this.heading = heading; }
      const c = this.c, s = this.s;
      if(!entry.shapes){
        entry.shapes=entry.topology.sides.map(side=>{
          const face={kind:'side',shade:'dark',points:side.points},shape={...deckShape(face.points,1,0,1,true),face};
          const z=(face.points[0].z+face.points[2].z)/2;shape.midline=deckShape(face.points.slice(0,2).map(p=>({...p,z})),1,0,1);
          return {side,shape};
        });
        entry.top={...deckShape(entry.topology.top.points,1,0,1,true),face:entry.topology.top};
        entry.plankShapes=entry.planks.map(p=>deckShape(p,1,0,1));entry.visible=[];
      }
      const rotate=shape=>{for(let i=0;i<shape.local.length;i++){const p=shape.local[i],v=shape.vertices[i];v.xc=p.x*scale*c;v.ys=p.y*scale*s;v.xs=p.x*scale*s;v.yc=p.y*scale*c;v.z=p.z*scale;}return shape;};
      entry.visible.length=0;
      for(const {side,shape}of entry.shapes){
        const wx=side.nx*c-side.ny*s,wy=side.nx*s+side.ny*c;if(wx-wy<=1e-8)continue;
        shape.face.shade=wx>.3?'light':'dark';rotate(shape);rotate(shape.midline);entry.visible.push(shape);
      }
      entry.visible.push(rotate(entry.top));for(const shape of entry.plankShapes)rotate(shape);
      entry.value={faces:entry.visible,planks:entry.plankShapes};

      entry.heading = heading; entry.scale = scale; this.builds++;
    }
    return entry.value;
  }
}
