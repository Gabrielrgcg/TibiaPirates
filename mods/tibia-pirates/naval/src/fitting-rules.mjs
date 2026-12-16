import {sailTierAllowed} from './ship-construction.mjs';
import { NAVAL_CATALOG as catalog, shipClass, defaultLayout, fittingItem, fittingElevation, layoutObjects } from './ship-classes.mjs';
import { deckContains } from './deck-geometry.mjs';
import { footprintsOverlap, clearance } from './deck-collision.mjs';
import { validateBlueprint } from './blueprint.mjs';
export { catalog };
export const includedUnlocks = () => ['caravel', ...catalog.items.filter(i => i.included).map(i => i.id)];
export function mountValid(f, cls, item) {
  if(!sailTierAllowed({length:cls.length,width:cls.beam},item.tier??1))return false;
  if(item.kind==='mortar'&&cls.id==='wooden-boat')return false;
  const half = (cls.length - 1) / 2, edge = cls.beam / 2, z = fittingElevation(f, cls);
  if (item.mount === 'stern') return Math.abs(f.x + half + 1.55) <= .4 && Math.abs(f.y) <= edge - .3;
  if (item.mount === 'bow') return f.x >= half - .5 && f.x <= half + 1.6 && Math.abs(f.y) <= 1;
  if (!deckContains(f, cls)) return false;
  if (item.mount === 'quarterdeck') return z === 1.85;
  if (item.mount === 'stern-deck') return f.x <= -half + 2;
  if (item.mount === 'mast') return Math.abs(f.y) <= .65 && z === .85;
  if (item.kind === 'harpoon') return Math.abs(f.y) >= .5 && f.x >= 0;
  if (item.mount === 'rail') return Math.abs(f.y) >= edge - (item.kind === 'harpoon' ? 1.6 : .85);
  return true;
}
export function validateLayout(layout, owned = includedUnlocks(), { preview = false } = {}) {
  if (layout?.version === 2) return validateBlueprint(layout, owned, { preview });
  const fail = error => ({ ok: false, error });
  if (!layout || !catalog.classes.some(c => c.id === layout.classId) || !Array.isArray(layout.fittings)) return fail('Choose a known ship class and fittings.');
  const cls = shipClass(layout.classId), unlocks = new Set(owned);
  if (!preview && !unlocks.has(cls.id)) return fail('Your guild has not unlocked this ship.');
  if (layout.fittings.length > catalog.maxFittings) return fail('This ship has too many fittings.');
  const ids = new Set(), counts = new Map(), kinds = new Map(), fittings = [];
  for (const raw of layout.fittings) {
    if (fittingItem(raw?.model)?.kind === 'repair') continue;
    const item = fittingItem(raw?.model);
    if (!item || typeof raw.id !== 'string' || !/^[a-z0-9-]{1,29}$/.test(raw.id) || ids.has(raw.id)) return fail('A fitting model or identifier is invalid.');
    if (![raw.x, raw.y, raw.rotation].every(Number.isFinite) || Math.abs(raw.x) > 20 || Math.abs(raw.y) > 20) return fail('Fitting coordinates are invalid.');
    if (!preview && !item.included && !unlocks.has(item.id)) return fail(`Unlock ${item.name} before saving.`);
    const f = { id: raw.id, model: item.id, x: Math.round(raw.x * 1000) / 1000, y: Math.round(raw.y * 1000) / 1000, rotation: ((raw.rotation % 360) + 360) % 360 };
    if (!mountValid(f, cls, item)) return fail(`${item.name} needs a compatible ${item.mount} position.`);
    ids.add(f.id); counts.set(item.id, (counts.get(item.id) ?? 0) + 1); kinds.set(item.kind, (kinds.get(item.kind) ?? 0) + 1);
    if (counts.get(item.id) > item.limit) return fail(`Too many copies of ${item.name}.`);
    fittings.push(f);
  }
  for (const [kind, limit] of Object.entries({ helm: 1, rudder: 1, repair: 1, rigging: 2, anchor: 2, cannon: 6, harpoon: 2, mortar:1, lookout: 1 })) if ((kinds.get(kind) ?? 0) > limit) return fail(`This class supports at most ${limit} ${kind} fittings.`);
  for (const required of defaultLayout(cls.id).fittings) {
    if(fittingItem(required.model).kind==='mortar')continue;
    const candidate = fittings.find(f => f.id === required.id);
    if (!candidate || fittingItem(candidate.model).kind !== fittingItem(required.model).kind) return fail(`Keep the required ${required.id} station.`);
  }
  const ship = { classId: cls.id, layout: { classId: cls.id, fittings } }, objects = layoutObjects(ship);
  // Base geometry, rather than sail/lantern overhangs, determines collisions.
  for (let a = 0; a < objects.length; a++) for (let b = a + 1; b < objects.length; b++) {
    if (fittingElevation(objects[a], ship) === fittingElevation(objects[b], ship) && footprintsOverlap(objects[a], objects[b], .04)) return fail(`${objects[a].label} overlaps ${objects[b].label}.`);
  }
  const free = p => deckContains(p, cls) && objects.every(o => clearance(p, o, .2) >= -.001);
  // Flood the physical deck with player-radius clearance; all operating positions must be reachable.
  const step = .2, key = p => `${Math.round(p.x / step)},${Math.round(p.y / step)}`, queue = [], reached = new Set();
  const start = { x: -.8, y: .8 }; if (!free(start) || Array.from({length:5},(_,n)=>({x:-.9+n*.3,y:.7})).some(p=>!free(p))) return fail('Keep the crew spawn area clear.');
  queue.push(start); reached.add(key(start));
  for (let n = 0; n < queue.length; n++) for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
    const p = { x: queue[n].x + dx, y: queue[n].y + dy }, id = key(p);
    if (!reached.has(id) && free(p)) { reached.add(id); queue.push(p); }
  }
  for (const object of objects.filter(o => o.kind !== 'decoration')) {
    const reachable = queue.some(p => Math.hypot(p.x - object.x, p.y - object.y) <= .95 && fittingElevation(p, ship) === object.z);
    if (!reachable) return fail(`${object.label} has no accessible operating area.`);
  }
  return { ok: true, layout: ship.layout };
}
