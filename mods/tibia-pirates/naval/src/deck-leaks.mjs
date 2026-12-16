import {constructionDeck,DECK_LEVELS} from './ship-construction.mjs';
import {deckContains} from './deck-geometry.mjs';

/** Match the existing authoritative flood rule: upper construction floors do not admit sea water. */
export const floodingHoles=(ship,holes=ship.deckHoles??[])=>holes.filter(h=>!constructionDeck(ship)||h.z<1);
export const MAX_LEAK_EMITTERS=8;
const key=h=>`${h.x}:${h.y}:${h.z}`;
function emitters(ship,holes){
 const remaining=new Map(holes.map(h=>[key(h),h])),result=[];
 while(remaining.size){
  const first=remaining.values().next().value,group=[first];remaining.delete(key(first));
  for(let i=0;i<group.length;i++)for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){const p=group[i],id=key({x:p.x+dx,y:p.y+dy,z:p.z}),next=remaining.get(id);if(next){remaining.delete(id);group.push(next);}}
  const x=group.reduce((n,p)=>n+p.x,0)/group.length,y=group.reduce((n,p)=>n+p.y,0)/group.length;
  const covered=h=>Boolean(constructionDeck(ship)&&deckContains({...h,z:DECK_LEVELS[1]},ship));
  group.sort((a,b)=>Number(covered(a))-Number(covered(b))||Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y));
  const local=group[0];result.push({local:{x:local.x,y:local.y,z:local.z},covered:covered(local),cells:group.length,opening:Array.from({length:4},()=>({})),quad:Array.from({length:4},()=>({})),lines:Array.from({length:3},()=>[{},{}]),position:{}});
 }
 return result.sort((a,b)=>Number(a.covered)-Number(b.covered)||b.cells-a.cells||a.local.x-b.local.x||a.local.y-b.local.y).slice(0,MAX_LEAK_EMITTERS);
}

/** One small continuous water patch per connected breach; moving ships reuse local topology. */
export class DeckLeakGeometry{
 constructor(){this.entries=new Map();this.builds=0;}
 prepare(ships,time,seaHeight){
  const active=new Set(),frames=[];
  for(const ship of ships){
   active.add(ship.id);const holes=ship.phase==='sailing'?floodingHoles(ship):[];
   if(!holes.length){this.entries.delete(ship.id);continue;}
   const signature=`${ship.deckRevision??0}:${ship.hardwareRevision??0}:${ship.deckHoles.map(key).join('|')}`;
   let entry=this.entries.get(ship.id);if(entry?.signature!==signature){entry={signature,emitters:emitters(ship,holes)};this.entries.set(ship.id,entry);this.builds++;}
   const c=Math.cos(ship.heading),s=Math.sin(ship.heading),world=(out,x,y,z)=>Object.assign(out,{x:ship.x+x*c-y*s,y:ship.y+x*s+y*c,z});
   for(const frame of entry.emitters){
    const p=frame.local;world(frame.position,p.x,p.y,0);const water=seaHeight(frame.position)+.025,deck=p.z+(ship.heave??0),phase=(time*.7+Math.abs(p.x*.17+p.y*.31))%1;
    frame.shipId=ship.id;frame.position.z=water;frame.alpha=.22;frame.deck=deck;
    for(const [i,[dx,dy]]of [[-.48,-.48],[.48,-.48],[.48,.48],[-.48,.48]].entries())world(frame.opening[i],p.x+dx,p.y+dy,deck);
    for(const [i,[dx,dy]]of [[-.26,-.24],[.26,-.24],[.18,.28],[-.18,.28]].entries())world(frame.quad[i],p.x+dx,p.y+dy,water);
    for(let i=0;i<3;i++){const y=-.24+((phase+i/3)%1)*.5,width=.2-Math.abs(y)*.2;world(frame.lines[i][0],p.x-width,p.y+y,water+.018);world(frame.lines[i][1],p.x+width,p.y+y+.025,water+.018);}
    frames.push(frame);
   }
  }
  for(const id of this.entries.keys())if(!active.has(id))this.entries.delete(id);
  return frames;
 }
 dispose(){this.entries.clear();}
}
