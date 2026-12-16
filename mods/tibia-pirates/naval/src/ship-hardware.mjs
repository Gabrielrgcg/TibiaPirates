import { layoutObjects, shipClass, classScale } from './ship-classes.mjs';
import { ShipAnchorSystem, anchorMount } from '../vendor/tibiacraft/ship-anchors.mjs';
import { walkable, onDeck } from './navigation.mjs';
import { footprintsOverlap } from './deck-collision.mjs';
import { deckElevation } from './deck-geometry.mjs';

export const defaultFittings = () => ({
  wheel: { x: -4.5, y: 0, z: 1.95, rotation: 0 }, rudder: { x: -6.55, y: 0, z: .25, rotation: 0 },
  anchors: [{ id: 'anchor-port', x: -4.5, y: -2.1, z: .85, rotation: 0, material: 'rope' }, { id: 'anchor-starboard', x: -4.5, y: 2.1, z: .85, rotation: 180, material: 'chain' }],
});
const objectCache = new WeakMap();
export function hardwareObjects(ship, base) {
  if (ship?.layout) {
    const objects = layoutObjects(ship);
    if (!objects.standsReady) {
      for (const object of objects.filter(o => o.kind !== 'decoration')) {
        const valid = p => walkable(p, objects, ship) && deckElevation(p, ship) === object.z;
        if (!valid(object.stand)) object.stand = [.65,.8,.9].flatMap(r => Array.from({length:24},(_,n)=>({x:object.x+Math.cos(n*Math.PI/12)*r,y:object.y+Math.sin(n*Math.PI/12)*r,...(ship.layout.construction?{z:object.z}:{})}))).find(valid) ?? object.stand;
      }
      objects.standsReady = true;
    }
    return objects;
  }
  if (!ship?.fittings) return base;
  const previous = objectCache.get(ship); if (previous?.revision === ship.hardwareRevision) return previous.objects;
  const objects = base.filter(o => o.kind !== 'anchor' && o.id !== 'helm').map(o => ({ ...o }));
  if (ship.fittings.wheel) {
    const wheel = ship.fittings.wheel, old = base.find(o => o.id === 'helm');
    objects.unshift({ ...old, ...wheel, z: 1.85, stand: { x: wheel.x + .45, y: wheel.y + .55 } });
  }
  for (const a of ship.fittings.anchors) objects.push({ ...a, kind: 'anchor', label: `${a.material === 'chain' ? 'Chain' : 'Rope'} anchor · ${a.id.endsWith('port') ? 'port' : 'starboard'}`, radius: 1.5, solid: .32, stand: { x: a.x + .65, y: Math.sign(a.y) * 1.7 } });
  for (const object of objects.filter(o => o.kind === 'anchor' || o.kind === 'helm')) {
    const valid = p => walkable(p, objects) && deckElevation(p) === deckElevation(object);
    if (!valid(object.stand)) {
      const candidates = [.8, 1.05, 1.2].flatMap(r => Array.from({ length: 16 }, (_, n) => ({ x: object.x + Math.cos(n * Math.PI / 8) * r, y: object.y + Math.sin(n * Math.PI / 8) * r })));
      object.stand = candidates.find(valid) ?? object.stand;
    }
  }
  objectCache.set(ship, { revision: ship.hardwareRevision, objects }); return objects;
}
export function validateFitting(ship, stage, value, objects) {
  const size = classScale(ship);
  const x = value.x / size.x, y = value.y / size.y;
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 20 || Math.abs(y) > 20) return { ok: false, error: 'Choose a position on your ship.' };
  const rotation = Number.isFinite(value.rotation) ? ((value.rotation % 360) + 360) % 360 : 0;
  if (stage === 'rudder') return x >= -6.85 && x <= -6.3 && Math.abs(y) <= 2.2
    ? { ok: true, value: { x: value.x, y: value.y, z: .25, rotation } } : { ok: false, error: 'Place the paired rudder outside the stern, behind the hull.' };
  if (stage === 'wheel' && !(x >= -5 && x <= -3.6 && Math.abs(y) <= 1.1)) return { ok: false, error: 'Place the steering wheel on the raised quarterdeck.' };
  if (stage.startsWith('anchor') && !(x >= -5 && x <= 2.5 && Math.abs(y) >= 1.9 && Math.abs(y) <= 2.25 && onDeck({ x, y }))) return { ok: false, error: 'Mount the anchor on an outer main-deck edge, facing the sea.' };
  const replaced = stage === 'wheel' ? 'helm' : y < 0 ? 'anchor-port' : 'anchor-starboard';
  const candidate = { x: value.x, y: value.y, rotation: stage.startsWith('anchor') ? y < 0 ? 0 : 180 : rotation, kind: stage === 'wheel' ? 'helm' : 'anchor' };
  if (objects.some(o => o.id !== replaced && footprintsOverlap(candidate, o, .12))) return { ok: false, error: 'That fitting overlaps another solid base.' };
  return { ok: true, value: { x, y, z: stage === 'wheel' ? 1.95 : .85, rotation: stage.startsWith('anchor') ? y < 0 ? 0 : 180 : rotation } };
}

/** The water arena has a deterministic solid seabed. The original solver still tests real bottom contact. */
export const seabedLevel = (p, seed = 860) => -8 - Math.floor(Math.sin(p.x / 130 + seed * .01) * 1.5 + Math.cos(p.y / 120) * 1.5);
export function anchorShipView(ship, mass = 110) {
  return {
    id: ship.id, get mass() { return ship.mass ?? mass; }, get pivot() { return ship.centerOfMass ?? { x: 0, y: 0 }; },
    get position() { return { x: ship.x, y: ship.y, z: 0 }; }, get heading() { return ship.heading; }, get phase() { return ship.phase; },
    get vx() { return ship.vx; }, get vy() { return ship.vy; },
    get parts() {
      const anchors = ship.fittings.anchors.map(a => ({ id: a.id, kind: `ship_anchor_${a.material}`, coord: { x: a.x - .5, y: a.y - .5, z: .85 }, rotation: a.rotation }));
      if(ship.layout?.version===2)return [...anchors,...ship.layout.structures.filter(p=>p.kind!=='deck').map((p,n)=>({id:`hull-${n}`,kind:'ship_caravel_side',coord:{x:p.x-.5,y:p.y-.5,z:0},rotation:p.rotation}))];
      const cls = shipClass(ship), half = (cls.length - 1) / 2, beam = (cls.beam - 1) / 2;
      const skirts = [-beam - 1, beam + 1].flatMap(y => Array.from({ length: half * 2 - beam }, (_, n) => ({ id: `skirt-${y}-${n}`, kind: 'ship_caravel_side', coord: { x: n - half - .5, y: y - .5, z: 0 } })));
      return [...anchors, ...skirts];
    },
  };
}
export function hardwareAnchorMount(ship, id) {
  const view = anchorShipView(ship), part = view.parts.find(p => p.id === id); return part ? anchorMount(view, part) : null;
}
export function createAnchorFleet(ships, map, mass) {
  const fleet = new Map(ships.map(ship => [ship.id, anchorShipView(ship, mass)]));
  const world = {
    hasBlockData: p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && p.x >= 0 && p.x < map.width && p.y >= 0 && p.y < map.height && p.z >= -32 && p.z <= 16,
    isSolid: p => p.z <= seabedLevel(p, map.seed), ensureChunk: async () => {},
  };
  const system = new ShipAnchorSystem(world, fleet);
  return { fleet, system, mount(ship, id) { const view = fleet.get(ship.id), part = view.parts.find(p => p.id === id); return part ? anchorMount(view, part) : null; } };
}
