import {deckCells} from './deck-index.mjs';
import {deckContains,deckElevation,deckHoleAt} from './deck-geometry.mjs';
import {componentIndex} from './component-damage.mjs';
import {repairCandidates} from './repair-candidates.mjs';

const cache=new WeakMap();
const title=s=>s.replaceAll('-', ' ').replace(/^./,c=>c.toUpperCase());
function catalog(ship){
 const cells=deckCells(ship),holes=(ship.deckHoles??[]).map(h=>`${h.x}:${h.y}:${h.z}`).join('|');
 let value=cache.get(ship);
 if(!value||value.components!==ship.components||value.cells!==cells||value.deck!==ship.deckRevision||value.holes!==holes||value.layout!==ship.layout||value.hardware!==ship.hardwareRevision){
  value={components:ship.components,cells,deck:ship.deckRevision,holes,layout:ship.layout,hardware:ship.hardwareRevision,entries:new Map(),builds:value?.builds??0};cache.set(ship,value);
 }
 return value;
}
function standingPoint(p,ship,cells){
 const construction=Boolean(ship.layout?.construction);
 if(deckContains(p,ship))return {x:p.x,y:p.y,...(construction?{z:p.z}:{})};
 let best=null,distance=Infinity;
 // Strict comparison retains the source deck order for exact distance ties.
 for(const cell of cells){
  if(deckHoleAt(cell,ship))continue;
  const candidate={x:Math.max(cell.x-.28,Math.min(cell.x+.28,p.x)),y:Math.max(cell.y-.28,Math.min(cell.y+.28,p.y)),...(construction?{z:cell.z}:{})};
  if(!deckContains(candidate,ship)||Math.abs(deckElevation(candidate,ship)-p.z)>=.25)continue;
  const next=Math.hypot(candidate.x-p.x,candidate.y-p.y);
  if(next<distance){distance=next;best=candidate;}
 }
 return best;
}
function placement(c,ship,value){
 const b=c.box;
 const entry=value.entries.get(c.id);
 const p=entry?.pose;
 if(p&&c.x===p.x&&c.y===p.y&&c.z===p.z&&c.rotation===p.rotation&&c.role===p.role&&c.objectId===p.objectId&&c.parent===p.parent&&b?.left===p.left&&b?.right===p.right&&b?.bottom===p.bottom&&b?.top===p.top&&c.rampId===p.rampId&&c.deck===p.deck)return entry.site;
 value.builds++;
 const yaw=c.rotation??0,cx=((b?.left??0)+(b?.right??0))/2,cy=((b?.bottom??0)+(b?.top??0))/2;
 const x=c.x+(Math.abs(cx)<1?cx*Math.cos(yaw)-cy*Math.sin(yaw):0),y=c.y+(Math.abs(cy)<1?cx*Math.sin(yaw)+cy*Math.cos(yaw):0),z=deckElevation(c,ship);
 const stand=standingPoint({x,y,z},ship,value.cells);
 const site=stand?Object.freeze({id:`repair:${c.id}`,kind:'repair-target',repairKind:'component',componentId:c.id,objectId:c.objectId,label:title(c.role),x,y,z,stand:Object.freeze(stand),interactionRadius:.95}):null;
 const pose={x:c.x,y:c.y,z:c.z,rotation:c.rotation,role:c.role,objectId:c.objectId,parent:c.parent,left:b?.left,right:b?.right,bottom:b?.bottom,top:b?.top,rampId:c.rampId,deck:c.deck};
 value.entries.set(c.id,{pose,site});return site;
}
/** Placement is retained; eligibility and progress always read current authoritative state. */
export function repairSites(ship){
 if(ship.repairSites)return ship.repairSites;
 const value=catalog(ship),sites=[],byId=componentIndex(ship),support=new Map();
 const supported=c=>{
  if(!c?.parent)return true;
  if(support.has(c.id))return support.get(c.id);
  support.set(c.id,false);
  const parent=byId.get(`${c.objectId}:${c.parent}`),result=!parent?.destroyed&&supported(parent);
  support.set(c.id,result);return result;
 };
 for(const c of repairCandidates(ship.components)){
  if(c.hp>=c.maxHp||c.role.includes('cable')||c.role==='repair'||!supported(c)||deckHoleAt(c,ship))continue;
  const site=placement(c,ship,value);
  // Callers, including ordinary snapshots, own their descriptors and standing points.
  if(site)sites.push({...site,stand:{...site.stand},progress:c.hp/c.maxHp});
 }
 for(const h of ship.deckHoles??[])sites.push({id:`deck:${h.x}:${h.y}${ship.layout?.construction?':'+h.z:''}`,kind:'repair-target',repairKind:'deck',label:'Deck breach',x:h.x,y:h.y,z:h.z,stand:{x:h.x,y:h.y,...(ship.layout?.construction?{z:h.z}:{})},progress:h.progress,interactionRadius:1.15});
 if(ship.hp<ship.maxHp)for(let n=0;n<(ship.repairHullSites??[]).length;n++){const p=ship.repairHullSites[n];sites.push({id:`hull:${n}`,kind:'repair-target',repairKind:'hull',label:'Hull',...p,stand:{x:p.x,y:p.y,...(ship.layout?.construction?{z:p.z}:{})},progress:ship.hp/ship.maxHp,interactionRadius:.95});}
 return sites;
}
export const repairPlacementStats=ship=>({builds:cache.get(ship)?.builds??0,entries:cache.get(ship)?.entries.size??0});
