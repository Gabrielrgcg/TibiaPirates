import {extractionSites} from './deck-damage.mjs';
import { deckElevation } from './deck-geometry.mjs';
import { footprint } from './deck-collision.mjs';
import {allWeapons} from './weapon-profile.mjs';

export const USE_RADIUS = .95;
export function interactionArea(object) {
  const { x, y } = footprint(object);
  return { x, y, z: object.z ?? deckElevation(object), radius: Math.max(object.interactionRadius??USE_RADIUS, Math.hypot(object.stand.x - x, object.stand.y - y) + .08) };
}
export const distanceToStation = (actor, object) => { const area = interactionArea(object); return Math.hypot(actor.local.x - area.x, actor.local.y - area.y); };
export const canReachObject = (actor, object, ship = object) => object?.world?Boolean(actor?.worldPosition&&!actor.dead&&!actor.knockdown&&Math.hypot(actor.worldPosition.x-object.x,actor.worldPosition.y-object.y)<=1.4&&Math.abs(actor.worldPosition.z-object.z)<.3):Boolean(actor && object && !actor.dead && !actor.knockdown && !actor.water && !actor.krakenMotion && !actor.krakenGrab&&!(ship?.layout?.construction&&(actor.lift??0)>.25)
  && !object.disabled && object.kind !== 'decoration' && distanceToStation(actor, object) <= interactionArea(object).radius + 1e-7 && (actor.lookout&&actor.lookout.stationId === object.id || Math.abs((actor.z ?? actor.local?.z ?? deckElevation(actor.local, ship)) - (object.z ?? deckElevation(object))) < .25));

// An attached harpoon is still working its line, rather than waiting for ammunition.
export function weaponNeedsReload(ship, stationId, world = {}) {
  const weapon = allWeapons(ship).find(w => w.id === stationId);
  return Boolean(weapon && !weapon.loaded
    && !(world.tethers ?? []).some(t => t.team === ship.team && t.weaponId === stationId)
    && !(world.cables ?? []).some(t => t.shipId === ship.id && t.weaponId === stationId && !t.tow));
}

export function interactionStatus(actor, object, crew = [], ship, world) {
  const occupant = crew.find(other => other.id !== actor.id && other.team === actor.team && other.stationId === object.id && !other.dead);
  const using = actor.stationId === object.id, near = canReachObject(actor, object), busy = Boolean(occupant && !occupant.bot);
  return { using, near, busy, occupant, distance: distanceToStation(actor, object),
    action: busy ? 'In use' : object.kind==='oar'&&(using||near)?'Hold E · Row':(using || near) && weaponNeedsReload(ship, object.id, world) ? 'E · Reload' : using ? 'E · Leave' : near ? occupant?.bot ? 'E · Relieve' : 'E · Use' : 'Walk here' };
}

export function stationLabel(object) {
  if (object.kind === 'fishing-cleat') return object.label;
  if (object.kind === 'stern-net') return object.id === 'net-port' ? 'Port net rope' : 'Starboard net rope';
  if (object.kind === 'oar') return object.side === 'port' ? 'Port oar' : 'Stbd oar';
  if (object.kind === 'lookout') return 'Lookout';
  if (object.kind === 'mortar') return 'Mortar';
  if (object.kind === 'helm') return 'Wheel';
  if (object.kind === 'repair') return 'Repair';
  if (object.kind === 'rigging') return object.id === 'rigging-a' ? 'Aft sail' : 'Main sail';
  if (object.kind === 'cannon') return `${object.side === 'port' ? 'Port' : 'Stbd'} ${Number(object.id.split('-').at(-1)) + 1}`;
  if (object.kind === 'harpoon') return object.side === 'bow' ? 'Bow harpoon' : object.side === 'port' ? 'Port harpoon' : 'Stbd harpoon';
  return object.material === 'chain' ? 'Chain anchor' : 'Rope anchor';
}

/** E and its highlight always select from this same ordered, reachable set. */
export function interactionTarget(actor,ship,world={},objects=[],targetId=null){
  if(!actor||actor.terrainSupport||actor.flight||actor.restrained||actor.supportShipId&&actor.supportShipId!==ship?.id||actor.dead||actor.knockdown||actor.water||actor.krakenMotion||actor.krakenGrab||world.phase!=='live'||ship?.phase!=='sailing'||ship.refit?.owner===actor.id)return null;
  const candidates=[...extractionSites(world,ship),...objects.filter(o=>!['repair','repair-target'].includes(o.kind))];
  const locked=actor.extraction?.targetId??actor.stationId;
  let target=candidates.find(o=>o.id===(targetId??locked));
  if(!targetId&&!locked)target=candidates.filter(o=>canReachObject(actor,o,ship)).sort((a,b)=>distanceToStation(actor,a)-distanceToStation(actor,b)||a.id.localeCompare(b.id))[0];
  if(!target||!canReachObject(actor,target,ship)&&actor.lookout?.stationId!==target.id)return null;
  const other=(world.crew??[]).find(a=>a.id!==actor.id&&!a.dead&&a.team===actor.team&&(a.extraction?.targetId===target.id||a.stationId===target.id));
  const busy=Boolean(other&&(!other.bot||target.kind==='extraction'));
  const action=actor.lookout?'E · Descend':busy?'In use':target.kind==='extraction'?'Hold E · Remove harpoon':interactionStatus(actor,target,world.crew,ship,world).action;
  return {...target,busy,action,occupant:other};
}

/** A depth-tested bracket around the selected object's base, reused by both views. */
export function interactionHighlight(target){
 if(target.kind==='repair-target')return [];
 const shape=footprint(target),hx=shape.type==='box'?shape.hx:shape.radius,hy=shape.type==='box'?shape.hy:shape.radius;
 const z=target.z+.025,top=z+(target.kind==='extraction'?.3:.65);
 const corners=[[-hx,-hy],[hx,-hy],[hx,hy],[-hx,hy]].map(([x,y])=>({x:shape.x+x*shape.cos-y*shape.sin,y:shape.y+x*shape.sin+y*shape.cos,z}));
 return corners.flatMap((p,i)=>[[p,corners[(i+1)%4]],[p,{...p,z:top}]]);
}
