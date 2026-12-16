import {clearOfShipBarriers} from './ship-barriers.mjs';
import { NAVAL_CATALOG, fittingItem } from './ship-classes.mjs';
import {hardwareObjects} from './ship-hardware.mjs';
import { clearance, footprintsOverlap } from './deck-collision.mjs';
import { deckContains } from './deck-geometry.mjs';
import {pointedHull} from './pointed-hull.mjs';
import {constructionHull,SHIP_LIMITS,DECK_LEVELS,sailTierAllowed} from './ship-construction.mjs';
import {planDeckPath} from './navigation.mjs';

export const BLUEPRINT_VERSION = 2;
export const MAX_BLUEPRINT_BYTES = 32768;
export const STRUCTURAL_MODELS = Object.freeze(['deck', 'caravel-side', 'caravel-stern', 'caravel-bow', 'caravel-corner','caravel-shoulder','caravel-shoulder-port','caravel-slope']);
export const emptyBlueprint = () => ({ version: 2, classId: 'custom', structures: [], fittings: [] });
export function rectangularHull(length, beam) {
  const parts = [], hx = (length - 1) / 2, hy = (beam - 1) / 2;
  for (let x = -hx; x <= hx; x++) for (let y = -hy; y <= hy; y++) {
    parts.push({ kind: 'deck', x, y, z: .85, rotation: 0 });
    for (const [dx, dy, rotation] of [[0, -1, 0], [1, 0, 90], [0, 1, 180], [-1, 0, 270]]) {
      if (Math.abs(x + dx) > hx || Math.abs(y + dy) > hy) parts.push({ kind: 'caravel-side', x: x + dx * .5, y: y + dy * .5, z: 0, rotation });
    }
  }
  return parts;
}
export function validateBlueprint(raw, owned = NAVAL_CATALOG.items.filter(i => i.included).map(i => i.id), { preview = false, generatedDimensions = null, requireBroadsides = true, requireArmament = true, requireStations = ['helm','rudder','rigging'] } = {}) {
  const fail = error => ({ ok: false, ready: false, error });
  const generated=generatedDimensions?.version===3;
  if(generated&&(!Number.isInteger(generatedDimensions.length)||generatedDimensions.length<7||generatedDimensions.length>SHIP_LIMITS.length||!Number.isInteger(generatedDimensions.width)||generatedDimensions.width<3||generatedDimensions.width>SHIP_LIMITS.width||generatedDimensions.width%2!==1))return fail('Invalid generated hull dimensions.');
  const multi=generated&&(generatedDimensions.deckMode??'open')!=='open';
  let canonical;try{if(multi)canonical=constructionHull(generatedDimensions.length,generatedDimensions.width,generatedDimensions.deckMode);}catch(error){return fail(error.message);}
  if(raw?.construction&&!multi)return fail('Deck construction requires an authoritative generated hull.');
  const limitX=generated?(generatedDimensions.length+1)/2:7.5,limitY=generated?(generatedDimensions.width+1)/2:4.5;
  if (!raw || raw.version !== 2 || raw.classId !== 'custom' || !Array.isArray(raw.structures) || !Array.isArray(raw.fittings)) return fail('Invalid ship blueprint version.');
  if (new TextEncoder().encode(JSON.stringify(raw)).length > (generated?131072:MAX_BLUEPRINT_BYTES) || raw.structures.length > (generated?1000:300) || raw.fittings.length > NAVAL_CATALOG.maxFittings) return fail('The blueprint exceeds the construction limit.');
  const seen = new Set(), structures = [], fittings = [], ids = new Set(), counts = new Map();
  for (const p of raw.structures) {
    if(generated){structures.push(structuredClone(p));continue;}
    if (!STRUCTURAL_MODELS.includes(p?.kind) || ![p.x, p.y, p.z, p.rotation].every(Number.isFinite) || Math.abs(p.x) > limitX || Math.abs(p.y) > limitY || ![0, .85].includes(p.z) || p.rotation % 90 !== 0 || p.x * 2 % 1 || p.y * 2 % 1) return fail('Place structural pieces inside the hull building envelope.');
    const originX=generatedDimensions?(generatedDimensions.length-1)/2:0,originY=generatedDimensions?(generatedDimensions.width-1)/2:0;
    if (p.kind === 'deck' && (p.z !== .85 || !Number.isInteger(p.x+originX) || !Number.isInteger(p.y+originY) || Math.abs(p.x) > 7 || Math.abs(p.y) > 4)) return fail('Deck pieces use whole grid cells.');
    const key = `${p.kind === 'deck' ? 'deck' : 'hull'}:${p.x}:${p.y}`;
    if (seen.has(key)) return fail('Two structural pieces occupy the same location.');
    seen.add(key); structures.push({ kind: p.kind, x: p.x, y: p.y, z: p.kind === 'deck' ? .85 : 0, rotation: ((p.rotation % 360) + 360) % 360 });
  }
  if(generated){
    const key=p=>`${p.kind}:${p.x}:${p.y}:${p.z}:${p.rotation}`;
    const expected=new Map((canonical?.structures??pointedHull(generatedDimensions.length,generatedDimensions.width)).map(p=>[key(p),p]));
    const stable=p=>JSON.stringify(Object.keys(p).sort().map(k=>[k,p[k]]));
    if(structures.length!==expected.size||new Set(structures.map(key)).size!==structures.length||structures.some(p=>!expected.has(key(p))||stable(p)!==stable(expected.get(key(p)))))return fail('Generated hull walls must match the diagonal bow assembly.');
    if(multi&&JSON.stringify(raw.construction)!==JSON.stringify(canonical.construction))return fail('Invalid upper deck or stair assembly.');
  }
  for (const f of raw.fittings) {
    if (fittingItem(f?.model)?.kind === 'repair') continue;
    const item = fittingItem(f?.model);
    if (!item || typeof f.id !== 'string' || !/^[a-z0-9-]{1,29}$/.test(f.id) || ids.has(f.id) || ![f.x, f.y, f.rotation].every(Number.isFinite) || Math.abs(f.x) > (generated?limitX+1:9) || Math.abs(f.y) > (generated?limitY:5)||f.deck!==undefined&&(![0,1].includes(f.deck)||f.deck===1&&!multi)) return fail('Invalid fitting or position.');
    if (!preview && !item.included && !owned.includes(item.id)) return fail(`Unlock ${item.name} before saving.`);
    ids.add(f.id); counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
    if (counts.get(item.id) > item.limit) return fail(`Too many copies of ${item.name}.`);
    fittings.push({ id: f.id, model: item.id, x: Math.floor(f.x * 1000 + .5) / 1000, y: Math.floor(f.y * 1000 + .5) / 1000, rotation: ((f.rotation % 360) + 360) % 360,...(f.deck===undefined?{}:{deck:f.deck}) });
  }
  const layout = { version: 2, classId: 'custom', structures, fittings,...(multi?{construction:structuredClone(canonical.construction)}:{}) };
  const draft = reason => ({ ok: true, layout, ready: false, status: structures.length || fittings.length ? 'draft' : 'empty', reason, spawns: [] });
  const deck = structures.filter(p => p.kind === 'deck').sort((a,b)=>a.x-b.x||a.y-b.y), cells = new Set(deck.map(p => `${p.x},${p.y}`));
  if (!deck.length) return draft('Lay your hull and deck to begin construction.');
  const todo = [deck[0]], reached = new Set([`${deck[0].x},${deck[0].y}`]);
  for (let n = 0; n < todo.length; n++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const p = { x: todo[n].x + dx, y: todo[n].y + dy }, key = `${p.x},${p.y}`;
    if (cells.has(key) && !reached.has(key)) { reached.add(key); todo.push(p); }
    if (!generated&&!cells.has(key) && !seen.has(`hull:${todo[n].x + dx * .5}:${todo[n].y + dy * .5}`)) return draft('Enclose every exposed deck edge with hull pieces.');
  }
  if (reached.size !== cells.size) return draft('Connect every deck piece to the ship.');
  if(!generated)for(const wall of structures.filter(p=>p.kind!=='deck'))if(!deck.some(p=>[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>wall.x===p.x+dx*.5&&wall.y===p.y+dy*.5&&!cells.has(`${p.x+dx},${p.y+dy}`))))return draft('Attach hull pieces to exposed deck edges.');
  const ship = { classId: 'custom', layout }, objects = hardwareObjects(ship,[]);
  const dimensions=generatedDimensions??{length:Math.max(...deck.map(p=>p.x))-Math.min(...deck.map(p=>p.x))+1,width:Math.max(...deck.map(p=>p.y))-Math.min(...deck.map(p=>p.y))+1};
  if(fittings.some(f=>!sailTierAllowed(dimensions,fittingItem(f.model).tier??1)))return fail('This sail requires a larger hull.');
  for (const [kind, limit] of Object.entries({ helm: 1, rudder: 1, repair: 1, rigging: 2, anchor: 2, cannon: 6, harpoon: 2, mortar:1, lookout: 1 })) if (fittings.filter(f => fittingItem(f.model).kind === kind).length > limit) return fail(`Too many ${kind} fittings.`);
  for (const kind of requireStations) if (!fittings.some(f => f.id === kind && fittingItem(f.model).kind === kind)) return draft(`Place the required ${kind} station.`);
  if (!objects.some(o => o.kind === 'anchor')) return draft('Place an anchor.');
  for (const side of requireBroadsides?['port', 'starboard']:[]) if (!objects.some(o => o.kind === 'cannon' && o.side === side)) return draft(`Place a ${side} cannon.`);
  for (const o of objects) if (!deckContains(o, ship)) return draft(`${o.label} needs supporting deck.`);
  const rudder = fittings.find(f => f.id === 'rudder');
  if (!deck.some(p => Math.hypot(p.x - rudder.x, p.y - rudder.y) <= 1.8)) return draft('Attach the rudder to the hull.');
  for (let a = 0; a < objects.length; a++) for (let b = a + 1; b < objects.length; b++) if (Math.abs(objects[a].z-objects[b].z)<.25&&footprintsOverlap(objects[a], objects[b], .04)) return draft(`${objects[a].label} overlaps ${objects[b].label}.`);
  const free = p => (!multi||clearOfShipBarriers(p,ship))&&[[-.2,-.2],[.2,-.2],[.2,.2],[-.2,.2]].every(([x,y]) => deckContains({ ...p,x:p.x+x,y:p.y+y },ship)) && objects.every(o => multi&&Math.abs((p.z??DECK_LEVELS[0])-o.z)>.25||clearance(p, o, .2) >= -.001);
  const queue = [], visited = new Set();
  const start = deck.flatMap(p => [[0,0],[.25,.25],[-.25,-.25]].map(([x,y]) => ({x:p.x+x,y:p.y+y}))).find(free);
  if (!start) return draft('Leave clear walkways for your crew.');
  queue.push(start); visited.add(`${start.x},${start.y}`);
  for (let n = 0; n < queue.length; n++) for (const [dx, dy] of [[.25,0],[-.25,0],[0,.25],[0,-.25]]) {
    const p = { x:queue[n].x+dx,y:queue[n].y+dy }, key = `${p.x},${p.y}`;
    if (!visited.has(key) && free(p)) { visited.add(key); queue.push(p); }
  }
  for (const o of objects.filter(o => o.kind !== 'decoration')) {
    if(multi&&o.z>DECK_LEVELS[0]+.3){if(!planDeckPath({...start,z:DECK_LEVELS[0]},o.stand,objects,ship).length)return draft(`${o.label} has no accessible operating area.`);}
    else if(!queue.some(p => Math.hypot(p.x-o.x,p.y-o.y) <= .95))return draft(`${o.label} has no accessible operating area.`);
  }
  const spawns = [];
  for (const p of queue) if (spawns.every(s => Math.hypot(s.x-p.x,s.y-p.y) >= .45)) { spawns.push(p); if (spawns.length === 5) break; }
  if (spawns.length < 5) return draft('Leave room for five crew spawn positions.');
  if(requireArmament&&!requireBroadsides&&!objects.some(o=>o.kind==='cannon'))return draft('Place at least one cannon.');
  if(multi)for(const p of spawns)p.z=DECK_LEVELS[0];
  return { ok: true, ready: true, status: 'ready', layout: { ...layout, spawns }, spawns };
}
