import {actorPoint} from './audio-journal.mjs';
import {crewBody} from './ghost-crew.mjs';
import {crewElevation,componentHits} from './component-damage.mjs';
import {seaHeight} from './weapon-ballistics.mjs';
import {harpoonTerrainHit} from './harpoon-tether.mjs';
import {heroKit} from './hero-loadout.mjs';
import {hasBuff} from './hero-buffs.mjs';
import {deckProjectileHit} from './projectile-contact.mjs';
import {marineBodyHit} from './marine-life.mjs';

export const HANDHELD=Object.freeze({meleeDamage:25,meleeRange:1.5,meleeInterval:.8,pistolDamage:30,pistolRange:25,pistolReload:3});
export function stepHandheld(world,actor,ship,input){
 if(actor.bot||actor.dead||actor.knockdown||actor.water||actor.krakenMotion||actor.krakenGrab||actor.stationId||actor.lookout||!actor.terrainSupport&&!actor.flight&&(ship.refit||ship.phase!=='sailing')||world.phase!=='live')return;
 if(!input.fire||world.time<(actor.handheld?.readyAt??0))return;
 const pistol=heroKit(actor.heroId).weapon==='pistol',start=actorPoint(actor,ship);start.z=(actor.flight?.z??actor.worldPosition?.z??(crewElevation(ship,actor)+seaHeight(world,ship)))+crewBody(actor).height*.72;
 const aim=Number.isFinite(input.aimX)&&Number.isFinite(input.aimY)?{x:input.aimX-start.x,y:input.aimY-start.y,z:(input.aimZ??start.z)-start.z}:{x:Math.cos(actor.facing),y:Math.sin(actor.facing),z:0};
 const length=Math.hypot(aim.x,aim.y,aim.z);if(length<.001)return;
 const direction={x:aim.x/length,y:aim.y/length,z:aim.z/length},range=pistol?HANDHELD.pistolRange:HANDHELD.meleeRange;
 actor.facing=Math.atan2(direction.y,direction.x);
 const end={x:start.x+direction.x*range,y:start.y+direction.y*range,z:start.z+direction.z*range};
 actor.handheld={kind:pistol?'pistol':'melee',firedAt:world.time,readyAt:world.time+(pistol?HANDHELD.pistolReload:HANDHELD.meleeInterval)};
 let hit=null;
 for(const target of world.crew){
  if(target===actor||target.returned||target.dead||target.water||target.team===actor.team||world.friendly?.(target.team,actor.team))continue;
  const vessel=world.ships.find(s=>s.team===target.team),p=actorPoint(target,vessel),body=crewBody(target);
  p.z=(target.flight?.z??target.worldPosition?.z??(crewElevation(vessel,target)+seaHeight(world,vessel)))+body.height*.5;
  const dx=p.x-start.x,dy=p.y-start.y,dz=p.z-start.z;
  let distance=dx*direction.x+dy*direction.y+dz*direction.z;
  if(!pistol){distance=Math.hypot(dx,dy,dz);if(distance>range||dx*direction.x+dy*direction.y<distance*.5)continue;}
  else if(distance<0||distance>range||Math.hypot(dx-direction.x*distance,dy-direction.y*distance)>body.radius+.05||start.z+direction.z*distance<p.z-body.height*.5||start.z+direction.z*distance>p.z+body.height*.5)continue;
  if(!hit||distance<hit.distance)hit={target,distance};
 }
 let stop=range;
 for(const vessel of world.ships){
  const deck=deckProjectileHit(vessel,start,end,seaHeight(world,vessel));
  for(const h of [...componentHits(world,vessel,start,end,.015),...(deck?[deck]:[])])if(h.entry>1e-6)stop=Math.min(stop,h.entry*range);
 }
 const terrain=harpoonTerrainHit(world.map,start,end);if(terrain)stop=Math.min(stop,terrain.entry*range);
 let animal=null;for(const c of world.creatures??[])if(c.hp>0&&!c.summon&&c.escapeAt===undefined&&!['cargo','secured','lost','dead'].includes(c.state)&&(!c.claimedBy||c.claimedBy===actor.team)){const t=marineBodyHit(start,end,c);if(t!==null&&t*range<=stop&&(!hit||t*range<hit.distance)&&(!animal||t<animal.t))animal={c,t};}
 if(animal){world.heroRuntime.damageCreature(animal.c,(pistol?30:25)*(hasBuff(actor,'frenzy',world.time)?1.15:1),actor.team);stop=animal.t*range;}
 if(hit&&hit.distance<=stop+.01&&(!world.allShips||world.campaign)){let damage=pistol?HANDHELD.pistolDamage:HANDHELD.meleeDamage;if(hasBuff(actor,'frenzy',world.time))damage*=1.15;if(!pistol&&hasBuff(actor,'piercing',world.time)){damage+=20;world.knockbackActor(hit.target,{x:direction.x*10,y:direction.y*10},.3);actor.abilities.buffs=actor.abilities.buffs.filter(b=>b.type!=='piercing');}world.damageActor(hit.target,damage,actor.team);stop=hit.distance;}
 if(pistol){world.effect('muzzle',start.x,start.y,actor.team,.16);world.effects.at(-1).z=start.z;}
 world.emit('handheld-attack',{actorId:actor.id,team:actor.team,weapon:pistol?'pistol':'melee',x:start.x,y:start.y,z:start.z});
}
