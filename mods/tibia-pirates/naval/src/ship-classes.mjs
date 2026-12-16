import catalog from '../assets/catalog.json' with { type: 'json' };
import {DECK_LEVELS,hydrateConstructionLayout} from './ship-construction.mjs';
export const NAVAL_CATALOG = catalog;
const deckIndexes=new WeakMap(),emptyDeck=[];
/** Refits replace/revision layouts; holes are checked separately against live damage state. */
export function layoutDeckIndex(ship){
  const structures=hydrateConstructionLayout(ship.layout??ship).structures??emptyDeck,revision=ship.hardwareRevision??0;
  let versions=deckIndexes.get(structures),index=versions?.get(revision);
  if(index?.count===structures.length&&index.revision===revision)return index;
  const buckets=new Map(),cells=[];let length=1,beam=1;
  for(const p of structures)if(p.kind==='deck'){
    cells.push(p);
    const x=p.x,y=p.y;length=Math.max(length,Math.abs(x)*2+1);beam=Math.max(beam,Math.abs(y)*2+1);
    for(let ix=Math.floor(x-.5);ix<=Math.floor(x+.5);ix++)for(let iy=Math.floor(y-.5);iy<=Math.floor(y+.5);iy++){
      const key=`${ix}:${iy}`;let bucket=buckets.get(key);if(!bucket){bucket=[];buckets.set(key,bucket);}bucket.push(p);
    }
  }
  index={count:structures.length,revision,buckets,cells,definition:{id:'custom',name:'Guild vessel',family:'caravel',length,beam}};
  if(!versions){versions=new Map();deckIndexes.set(structures,versions);}
  if(versions.size>=8)versions.delete(versions.keys().next().value);versions.set(revision,index);return index;
}
export const shipClass = ship => {
  if (ship?.classId === 'custom') {
    return layoutDeckIndex(ship).definition;
  }
  const cls = catalog.classes.find(c => c.id === (typeof ship === 'string' ? ship : (ship?.classId ?? ship?.id))) ?? catalog.classes[1];
  // Public hull geometry is a named server preset, never a client-provided scale.
  return cls.id === 'wooden-boat' && (ship?.layout?.preset ?? ship?.preset) === 'harbor-small' ? { ...cls, length: 7 } : cls;
};
export const classScale = ship => { const c = shipClass(ship); return { x: c.length / 11, y: c.beam / 5 }; };
export const defaultLayout = (classId = 'caravel') => structuredClone(catalog.defaults[shipClass(classId).id]);
// Renamed ids (catalog.aliases, e.g. the old franchise-style figureheads) resolve to the current id for one release.
export const canonicalModel = id => catalog.aliases?.[id] ?? id;
export const fittingItem = id => { const key = canonicalModel(id); return catalog.items.find(item => item.id === key); };
export function fittingElevation(fitting, ship) {
  const cls = shipClass(ship), item = fittingItem(fitting.model);
  if (item?.kind === 'rudder') return .25;
  if (ship?.classId === 'custom') return ship.layout?.construction?DECK_LEVELS[fitting.deck??0]:.85;
  return fitting.x < -(cls.length - 1) / 2 + 1.5 && Math.abs(fitting.y) < (cls.beam - 2) / 2 ? 1.85 : .85;
}
const layoutCache = new WeakMap();
export function layoutObjects(ship) {
  if (!ship?.layout) return null;
  if (layoutCache.has(ship) && layoutCache.get(ship).revision === ship.hardwareRevision) return layoutCache.get(ship).objects;
  const objects = ship.layout.fittings.filter(f => !['rudder','repair'].includes(fittingItem(f.model)?.kind)).map(f => {
    const item = fittingItem(f.model), z = fittingElevation(f, ship), side = item.kind === 'harpoon' && f.y === 0 ? 'bow' : f.y < 0 ? 'port' : 'starboard';
    return { ...f, classId: ship.classId, preset: ship.layout.preset, kind: item.kind, label: side === 'bow' ? 'Bow harpoon' : item.name, z, radius: 1.3, solid: item.footprint[0], footprintSize: item.footprint,
      side: ['cannon', 'harpoon'].includes(item.kind) ? side : undefined, material: item.kind === 'anchor' ? f.model.split('-')[1] : undefined,
      stand: {...(f.stand??(item.kind==='mortar'?{x:f.x,y:f.y+1}:side === 'bow' ? { x: f.x - .85, y: f.y } : { x: f.x + (item.kind === 'rigging' || item.kind === 'helm' ? .55 : 0), y: f.y + (f.y > 1 ? -.85 : f.y < -1 ? .85 : .65) })),...(ship.layout?.construction?{z}: {})}, nest: item.nest };
  });
  layoutCache.set(ship, { revision: ship.hardwareRevision, objects }); return objects;
}
export function layoutFittings(layout) {
  const shell = { classId: layout.classId, layout }, wheel = layout.fittings.find(f => f.id === 'helm'), rudder = layout.fittings.find(f => f.id === 'rudder');
  return { wheel: wheel ? { ...wheel, z: fittingElevation(wheel, shell) + .1 } : null, rudder: rudder ? { ...rudder, z: .25 } : null,
    anchors: layout.fittings.filter(f => fittingItem(f.model)?.kind === 'anchor').map(f => ({ ...f, z: fittingElevation(f, shell), material: f.model.split('-')[1] })) };
}
