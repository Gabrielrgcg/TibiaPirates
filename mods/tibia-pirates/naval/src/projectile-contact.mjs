import {advanceBallistic,surfaceCrossing,heightInterval} from './ballistics.mjs';
import {componentHits,segmentBox} from './component-damage.mjs';
import {worldToLocal,createCaravelBlueprint} from './naval-core.mjs';
import {seaHeight,waterHeight} from './weapon-ballistics.mjs';
import {seabedLevel} from './ship-hardware.mjs';
import {emitWaterSplash} from './water-splash.mjs';
const decks=new WeakMap();
const deckBottom=d=>d.thickness?d.z-d.thickness:d.z>.9?.85:0;
function clipOutline(a,b,d,hit){
 if(!d.outline)return hit;let {entry,exit}=hit;
 for(let i=0;i<d.outline.length;i++){
  const [x,y]=d.outline[i],[X,Y]=d.outline[(i+1)%d.outline.length],nx=-(Y-y),ny=X-x,length=Math.hypot(nx,ny);if(length<1e-8)continue;
  const f=(a.x-d.x-x)*nx+(a.y-d.y-y)*ny+.08*length,delta=(b.x-a.x)*nx+(b.y-a.y)*ny;
  if(Math.abs(delta)<1e-9){if(f<0)return null;}else if(delta>0)entry=Math.max(entry,-f/delta);else exit=Math.min(exit,-f/delta);
  if(entry>exit)return null;
 }return {entry,exit};
}
export function deckProjectileHit(ship,start,end,level=ship.heave??0){
 const revision=`${ship.hardwareRevision}:${ship.deckRevision??0}`;
 let a=decks.get(ship);if(!a||a.revision!==revision){
  const parts=createCaravelBlueprint(ship).filter(p=>p.kind==='deck');
  a={revision,parts,bounds:{left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity},low:Infinity,high:-Infinity};
  for(const d of parts){a.bounds.left=Math.min(a.bounds.left,d.x-.5);a.bounds.right=Math.max(a.bounds.right,d.x+.5);a.bounds.bottom=Math.min(a.bounds.bottom,d.y-.5);a.bounds.top=Math.max(a.bounds.top,d.y+.5);a.low=Math.min(a.low,deckBottom(d));a.high=Math.max(a.high,d.z);}
  decks.set(ship,a);
 }
 if(!a.parts.length||!heightInterval(start,end,level+a.low-.08,level+a.high+.08))return null;
 const p=worldToLocal(ship,start),q=worldToLocal(ship,end);let first=null;
 if(!segmentBox(p,q,a.bounds,.08))return null;
 for(const d of a.parts){let hit=segmentBox(p,q,{left:d.x-.5,right:d.x+.5,bottom:d.y-.5,top:d.y+.5},.08);
  if(hit)hit=clipOutline(p,q,d,hit);if(!hit)continue;const z=heightInterval(start,end,level+deckBottom(d)-.08,level+d.z+.08,hit);if(z&&(!first||z.entry<first.entry))first={...z,ship,deck:true};
 }return first;
}
export function shipProjectileHit(world,ship,start,end){
 const hits=componentHits(world,ship,start,end),deck=deckProjectileHit(ship,start,end,seaHeight(world,ship));if(deck)hits.push(deck);
 return hits.sort((a,b)=>a.entry-b.entry)[0]??null;
}
export function projectileEnvironment(world,p,dt){
 const travel=Math.min(dt,Math.max(0,p.ttl-p.age)),water=!p.waterEntered?surfaceCrossing(p,travel,q=>waterHeight(world,q)):null;
 const bottom=surfaceCrossing(p,travel,q=>world.land?.underground(q)?-Infinity:seabedLevel(q,world.map.seed));
 const stop=p.kind==='harpoon'?bottom:water;
 return {travel,water,stop,end:advanceBallistic(p,stop??travel)};
}
export function projectileWaterEntry(world,p,t){
 if(t===null||p.waterEntered)return;
 const at=advanceBallistic(p,t);at.z=waterHeight(world,at);emitWaterSplash(world,{x:at.x,y:at.y,z:at.z},at,p.team,p.kind==='harpoon'?.35:undefined);p.waterEntered=true;
}
