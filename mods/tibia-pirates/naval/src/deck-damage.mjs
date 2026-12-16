import { hullStructure } from './hull-structure.mjs';
import { deckContains, deckElevation, deckHoleAt } from './deck-geometry.mjs';
import { sampleOceanEffects } from './ocean-effects.mjs';
import { emitWaterSplash } from './water-splash.mjs';
import {MORTAR} from './weapon-profile.mjs';
import {constructionDeck} from './ship-construction.mjs';
import {floodingHoles} from './deck-leaks.mjs';

export const DECK_DAMAGE = Object.freeze({ radius:1.25, floodRate:2, floodCap:12, repairSeconds:3, repairSupplies:10, extractionSeconds:5 });
const position=(ship,p)=>({x:ship.x+p.x*Math.cos(ship.heading)-p.y*Math.sin(ship.heading),y:ship.y+p.x*Math.sin(ship.heading)+p.y*Math.cos(ship.heading)});
const local=(ship,p)=>({x:(p.x-ship.x)*Math.cos(ship.heading)+(p.y-ship.y)*Math.sin(ship.heading),y:-(p.x-ship.x)*Math.sin(ship.heading)+(p.y-ship.y)*Math.cos(ship.heading)});
const water=(world,p)=>sampleOceanEffects(p,world.time,world.environment.effectsAt()).height;
function changed(ship){ship.deckRevision=(ship.deckRevision??0)+1;ship.damageRevision=(ship.damageRevision??0)+1;}

/** Construction breaches affect the impacted floor; legacy quarterdecks retain column damage. */
export function breakDeck(world,ship,point,team){
  if(team===ship.team||ship.phase!=='sailing'||world.phase!=='live')return [];
  const hit=local(ship,point),level=water(world,ship),cells=new Map();
  for(const p of hullStructure(ship))if(p.kind==='deck'&&Math.hypot(p.x-hit.x,p.y-hit.y)<=DECK_DAMAGE.radius&&Math.hypot(p.x-hit.x,p.y-hit.y,p.z+level-point.z)<MORTAR.blastRadius){
    const key=constructionDeck(ship)?`${p.x}:${p.y}:${p.z}`:`${p.x}:${p.y}`;if(!cells.has(key)||cells.get(key).z<p.z)cells.set(key,p);
  }
  const added=[];ship.deckHoles??=[];
  for(const p of [...cells.values()].sort((a,b)=>Math.hypot(a.x-hit.x,a.y-hit.y)-Math.hypot(b.x-hit.x,b.y-hit.y))){
    const old=ship.deckHoles.find(h=>h.x===p.x&&h.y===p.y&&(!constructionDeck(ship)||h.z===p.z));
    if(old){old.progress=0;continue;}
    const hole={x:p.x,y:p.y,z:p.z,progress:0,team};ship.deckHoles.push(hole);added.push(hole);
  }
  if(added.length){
    const wet=floodingHoles(ship,added)[0];
    if(wet){const at=position(ship,wet);Object.assign(emitWaterSplash(world,{...at,z:water(world,at)},{vx:0,vy:0,vz:-3},team,.65),{breachShipId:ship.id,style:'deck-breach',life:.55});}
    changed(ship);
    for(const a of world.crew.filter(a=>a.team===ship.team&&!a.dead&&!a.water&&!a.krakenMotion&&!a.krakenGrab)){
      if(!deckContains(a.local,ship)){if(world.unsupportedActor)world.unsupportedActor(a,ship);else world.overboard(a,ship);}
      else if(a.stationId){const o=world.objectForDamage?.(a.stationId,ship);if(o&&o.kind!=='repair'&&!deckContains(o,ship))world.releaseActor(a);}
    }
    world.tethers=world.tethers.filter(t=>t.targetId!==ship.id||!deckHoleAt(t.anchor,ship));
    world.emit('deck-breach',{shipId:ship.id,tiles:added.map(h=>({x:h.x,y:h.y}))});
  }
  return added;
}

export function stepFlooding(world,ship,dt){
  if(!ship.deckHoles?.length||ship.phase!=='sailing'||world.phase!=='live')return;
  const holes=floodingHoles(ship);if(!holes.length)return;
  const amount=Math.min(DECK_DAMAGE.floodCap,holes.length*DECK_DAMAGE.floodRate)*dt;
  if(world.damage)world.damage(ship,amount,holes[0].team);
  else world.damageShip(amount,ship);
}

export function extractionSites(world,ship){
  if(!ship)return [];
  return (world.tethers??[]).filter(t=>t.team!==ship.team&&t.targetId===ship.id&&deckContains(t.anchor,ship)&&Math.abs(t.anchor.z-deckElevation(t.anchor,ship))<.3)
    .map(t=>({id:t.id,kind:'extraction',label:'Enemy harpoon',...t.anchor,stand:{x:t.anchor.x,y:t.anchor.y,z:t.anchor.z},progress:t.extraction?.progress??0,operatorId:t.extraction?.actorId}));
}
function cancelExtraction(world,actor){
  for(const t of world.tethers??[])if(t.extraction?.actorId===actor.id)delete t.extraction;
  actor.extraction=null;
}
export function stepExtraction(world,ship,actor,input,dt){
  const site=extractionSites(world,ship).find(s=>s.id===(actor.extraction?.targetId??input.targetId));
  const valid=site&&input.useHeld&&!actor.dead&&!actor.water&&!actor.moving&&!actor.lookout&&!actor.krakenMotion&&!actor.krakenGrab&&ship.phase==='sailing'&&world.phase==='live'
    &&Math.hypot(input.moveX??0,input.moveY??0)<.01&&Math.hypot(actor.local.x-site.x,actor.local.y-site.y)<=.95
    &&Math.hypot(actor.knockback?.x??0,actor.knockback?.y??0)<.02
    &&Math.abs((actor.z??deckElevation(actor.local,ship))-site.z)<.25
    &&(!site.operatorId||site.operatorId===actor.id)&&(!actor.extraction||actor.lastHit===actor.extraction.lastHit);
  if(!valid){cancelExtraction(world,actor);return false;}
  const t=world.tethers.find(t=>t.id===site.id);actor.stationId=actor.reloadStationId=actor.destination=null;actor.path=[];
  actor.extraction??={targetId:site.id,progress:0,lastHit:actor.lastHit};actor.extraction.progress=Math.min(DECK_DAMAGE.extractionSeconds,actor.extraction.progress+dt);
  t.extraction={actorId:actor.id,progress:actor.extraction.progress};
  if(actor.extraction.progress>=DECK_DAMAGE.extractionSeconds-1e-8){world.tethers=world.tethers.filter(v=>v!==t);world.emit('harpoon-removed',{actorId:actor.id,tetherId:t.id});actor.extraction=null;}
  return true;
}
