import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalog, validateLayout, includedUnlocks } from '../src/fitting-rules.mjs';
import { defaultLayout, shipClass } from '../src/ship-classes.mjs';
import { ShipWarsMatch, shipObjects, createCaravelBlueprint, segmentHullHit } from '../src/simulation.mjs';
import { deckContains } from '../src/deck-geometry.mjs';
import { stationZoom } from '../src/client-motion.mjs';
import { renderReflectionMask, reflectionBright, REFLECTIONS } from '../src/water-reflections.mjs';
import { walkable, planDeckPath } from '../src/navigation.mjs';
import { canReachObject } from '../src/interaction.mjs';
import { sailAppearance } from '../src/sail-rigging.mjs';
import { installCanvas } from './helpers/canvas.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
const all = [...includedUnlocks(), ...catalog.items.map(i => i.id), ...catalog.classes.map(c => c.id)];
test('catalog tracks 76 source hashes and 72 geometry recipes with linked sail variants', () => {
  const entitlements=JSON.parse(readFileSync(new URL('../../../../server/data-overlay/pirates/cosmetics.json',import.meta.url)));
  assert.deepEqual(entitlements.items.map(i=>i.id),catalog.items.map(i=>i.id));
  assert.equal(catalog.inventory.length, 76); assert.equal(catalog.inventory.filter(i => i.recipe).length, 72);
  for (const entry of catalog.inventory) { assert.match(entry.sourceSha256, /^[a-f0-9]{64}$/); if (entry.recipe) assert.match(entry.recipeSha256, /^[a-f0-9]{64}$/); }
  const models = {...JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url))),...JSON.parse(readFileSync(new URL('../assets/ship-construction/models.json',import.meta.url)))};
  for (const item of catalog.items.filter(i => i.foldedModel)) assert.ok(models[item.foldedModel]);
  assert.ok(!catalog.items.some(i => i.id.endsWith('-folded') || i.id === 'anchor-body'));
});
test('three default layouts validate and use their actual deck/hull dimensions', () => {
  for (const cls of catalog.classes) {
    const layout = defaultLayout(cls.id); assert.equal(validateLayout(layout, all).ok, true, cls.id);
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout, revision: 7 } } }), ship = match.ships[0];
    assert.equal(ship.classId, cls.id); assert.equal(ship.equipmentRevision, 7); assert.equal(ship.maxHp, 1200); assert.equal(ship.mass, 110); assert.equal(ship.inertia, 1650);
    assert.equal(ship.cannons.length, 6); assert.equal(ship.harpoons.length, 2); assert.equal(ship.sails.length, 2);
    assert.ok(deckContains({ x: -(cls.length - 1) / 2, y: 0 }, ship)); assert.ok(!deckContains({ x: -(cls.length + 1) / 2, y: 0 }, ship));
    const deck = createCaravelBlueprint(ship).filter(p => p.kind === 'deck'); assert.equal(Math.max(...deck.map(p => p.x)), (cls.length - 1) / 2);
    assert.ok(segmentHullHit({ x: ship.x - 30, y: ship.y }, { x: ship.x + 30, y: ship.y }, ship) !== null);
  }
});
test('placement enforces ownership, required stations, physical overlaps and compatible mounts', () => {
  const layout = defaultLayout(); layout.fittings.push({ id: 'fit-lookout', model: 'lookout-mast', x: -.8, y: 1.3, rotation: 0 });
  assert.equal(validateLayout(layout).ok, false); assert.equal(validateLayout(layout, all).ok, true);
  layout.fittings.at(-1).x = 0; layout.fittings.at(-1).y = -2.15;
  assert.match(validateLayout(layout, all).error, /overlaps/);
  layout.fittings.pop(); layout.fittings = layout.fittings.filter(f => f.id !== 'helm'); assert.match(validateLayout(layout, all).error, /required/);
  assert.equal(validateLayout(defaultLayout('galleon')).ok, false);
});
test('all classes have reachable stations and fire/reload from their actual placed weapons', () => {
  for (const cls of catalog.classes) {
    const layout = defaultLayout(cls.id), match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout } } });
    const ship = match.ships[0], actor = match.join('gunner', { team: 'azure' }), objects = shipObjects(ship);
    for (const object of objects) {
      assert.ok(walkable(object.stand, objects, ship), `${cls.id}/${object.id} standing point`);
      assert.ok(canReachObject({ local: object.stand }, object), `${cls.id}/${object.id} reach`);
      assert.ok(planDeckPath({ x: -.8, y: .8 }, object.stand, objects, ship).length, `${cls.id}/${object.id} route`);
    }
    const cannon = ship.cannons[0], mount = objects.find(o => o.id === cannon.id);
    actor.local = { ...mount.stand }; assert.ok(match.interact('gunner', cannon.id)); assert.ok(match.fireCannon(ship, cannon, actor));
    const shell = match.projectiles.at(-1), localAngle = ship.heading + cannon.rotation+cannon.yaw;
    assert.ok(Math.abs(Math.atan2(shell.vy - ship.vy, shell.vx - ship.vx) - localAngle) < 1e-8);
    match.reloadWeapon(ship, cannon, actor, 5, true); assert.equal(cannon.loaded, true);
    match.interact('gunner'); const harpoon = ship.harpoons[0]; actor.local = { ...objects.find(o => o.id === harpoon.id).stand };
    assert.ok(match.interact('gunner', harpoon.id)); assert.ok(match.fireHarpoon(ship, harpoon, actor));
  }
});
test('new sail skins retain independent trim and folded geometry', () => {
  const layout = defaultLayout(); layout.fittings.find(f => f.id === 'rigging').model = 'sail-skull';
  const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout } } }), ship = match.ships[0];
  assert.equal(sailAppearance(ship, 'rigging').kind, 'sail-skull'); ship.sails[1].deployment = 0;
  assert.equal(sailAppearance(ship, 'rigging').kind, 'sail-skull-folded');
});
test('the renderer stacks helm and lookout bonuses over the full natural zoom range and restores it', t => {
  const layout=defaultLayout(); layout.fittings.push({id:'fit-lookout',model:'lookout-mast',x:-.8,y:1.3,rotation:0});
  const browser = installCanvas(t), match = new ShipWarsMatch({ bots: false, shipLoadouts:{azure:{layout}} }), actor = match.join('camera');
  const renderer = new ShipWarsRenderer(browser.makeCanvas(), {}, { useWorker: false, outfitPainter: { draw() {} } }); t.after(() => renderer.dispose());
  renderer.painter.draw = () => {}; renderer.water.paint = () => {};
  const settle = (start) => { renderer.update(match.snapshot(), actor.id, start); for (let n = 1; n <= 90; n++) renderer.frame(start + n * 16.67, 1 / 60); };
  let now = 0;
  for (const naturalOut of [.6, 1, 1.2]) {
    renderer.zoom = 1 / naturalOut; actor.stationId = null; settle(now); now += 2000;
    const normal = renderer.camera.zoom;
    assert.ok(Math.abs(normal - 1 / naturalOut) < 1e-6);
    const weapon = match.ships[0].cannons[0];
    actor.stationId = weapon.id; weapon.loaded = false; weapon.reloading = true;
    settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal * 1.22) < 1e-6, 'an idle reload gets a modest close-up');
    renderer.reducedMotion = true; settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal) < 1e-6, 'reduced motion suppresses the temporary zoom');
    renderer.reducedMotion = false; weapon.loaded = true; weapon.reloading = false;
    match.ships[1].cannons[0].reloading = true;
    settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal) < 1e-6, 'completion restores the view; rival reloads cannot zoom it');
    actor.stationId = 'helm'; settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal / 1.5) < 1e-6);
    actor.stationId = 'fit-lookout'; settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal / 2.5) < 1e-6);
    assert.equal(renderer.zoom, 1 / naturalOut, 'station use preserves the natural wheel setting');
    actor.stationId = null; settle(now); now += 2000;
    assert.ok(Math.abs(renderer.camera.zoom - normal) < 1e-6);
  }
});

test('interaction progress has a 32px white frame and a bounded green fill', () => {
  const rectangles = [], ctx = { save() {}, restore() {}, fillRect(...rect) { rectangles.push({ color: this.fillStyle, rect }); } };
  for (const progress of [-1, .5, 2]) {
    rectangles.length = 0;
    ShipWarsRenderer.prototype.drawInteractionProgress.call({ ctx }, 100.3, 40.8, progress);
    assert.deepEqual(rectangles.find(r => r.color === '#ffffff').rect, [84, 41, 32, 6]);
    const fill = rectangles.find(r => r.color === '#56df83').rect;
    assert.equal(fill[2], progress < 0 ? 0 : progress > 1 ? 30 : 15);
  }
});
test('a frozen equipped ship survives sinking, redeployment and snapshot mutations', () => {
  const layout = defaultLayout('galleon'), match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout, revision: 4 } } });
  const ship = match.ships[0]; match.snapshot().ships[0].layout.fittings[0].x = 900; assert.notEqual(ship.layout.fittings[0].x, 900);
  match.damage(ship, 99999, 'coral'); for (let n = 0; n < 280; n++) match.step(1 / 30);
  assert.equal(ship.classId, 'galleon'); assert.deepEqual(ship.layout, layout); assert.equal(ship.equipmentRevision, 4); assert.equal(ship.phase, 'sailing');
});
test('lookout is exclusive, climbs to its nest, descends, and clears on hit and disconnect', () => {
  const layout = defaultLayout(); layout.fittings.push({ id: 'fit-lookout', model: 'lookout-mast', x: -.8, y: 1.3, rotation: 0 });
  const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout } } }), actor = match.join('a', { team: 'azure' }), other = match.join('b', { team: 'azure' });
  actor.local = { ...shipObjects(match.ships[0]).find(o=>o.id==='fit-lookout').stand }; other.local = { ...actor.local };
  assert.equal(match.interact('a', 'fit-lookout'), true); assert.equal(match.interact('b', 'fit-lookout'), false);
  for (let n = 0; n < 35; n++) match.step(1 / 30);
  assert.equal(actor.lookout.phase, 'occupied'); assert.ok(match.snapshot().crew.find(c => c.id === actor.id).z > 2);
  assert.equal(stationZoom(.8, 'helm'), .8 / 1.5); assert.equal(stationZoom(.8, 'lookout'), .8 / 2.5); assert.equal(stationZoom(.8, 'cannon'), .8);
  match.interact('a'); for (let n = 0; n < 35; n++) match.step(1 / 30); assert.equal(actor.lookout, null); assert.equal(actor.stationId, null);
  actor.local = { ...shipObjects(match.ships[0]).find(o=>o.id==='fit-lookout').stand }; match.interact('a', 'fit-lookout'); match.damageActor(actor, 1); assert.equal(actor.lookout, null);
  match.interact('a', 'fit-lookout'); match.leave('a'); assert.equal(actor.lookout, null);
});
test('threshold reflections retain their tint and soft edges, pause deterministically and change with relative motion', () => {
  assert.equal(reflectionBright(.5, .8, .4), false); assert.equal(reflectionBright(.5, .81, .4), true);
  const noise = { width: 16, height: 16, values: Float32Array.from({ length: 256 }, (_, n) => ((n * 37) % 101) / 100) };
  const view = { width: 64, height: 40, camera: { x: 0, y: 0, zoom: 1, offsetY: 0 }, unit: 4, time: 0, displacement: { x: 0, y: 0 } };
  const first = renderReflectionMask(noise, view); assert.deepEqual(first, renderReflectionMask(noise, view));
  assert.ok(first.some((v, i) => i % 4 === 3 && v === 255)); assert.ok(first.some((v, i) => i % 4 === 3 && v === 0));
  assert.notDeepEqual(first, renderReflectionMask(noise, { ...view, time: 10 }));
  for (let i = 0; i < first.length; i += 4) assert.deepEqual([...first.slice(i,i+3)], [229,244,255]);
  assert.ok(first.some((v,i) => i % 4 === 3 && v > 0 && v < 255));
  assert.equal(REFLECTIONS.frequency, 16);
});

// PR #1 review: the figureheads had One Piece-style names. They are renamed; the old ids stay accepted as aliases for
// one release (migration 027 rewrites stored unlocks and blueprints).
const RENAMED = { 'merry-sheep': 'carlin-ewe', 'sunny-lion': 'darama-lion', 'moby-whale': 'svargrond-whale' };
const FRANCHISE = /merry|sunny|moby|thousand|going.?merry|straw.?hat|luffy|one.?piece/i;
// libraryId, source and recipe stay as provenance: they name files in the upstream TibiaCraft library.
test('figureheads carry original, Tibia-flavoured names; no franchise names in ids, names or files', async () => {
  const models = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url), 'utf8'));
  for (const entry of [...catalog.items, ...catalog.inventory]) for (const key of ['id', 'name', 'model', 'preview']) assert.doesNotMatch(String(entry[key] ?? ''), FRANCHISE, `${entry.id}.${key}`);
  for (const [old, id] of Object.entries(RENAMED)) {
    const item = catalog.items.find(i => i.id === id);
    assert.ok(item, id); assert.equal(item.category, 'Figureheads'); assert.equal(item.model, id);
    assert.ok(models[id], `models.json has ${id}`); assert.equal(models[old], undefined, `models.json dropped ${old}`);
    assert.ok(readFileSync(new URL(`../assets/${item.preview}`, import.meta.url)).length > 0);
  }
});
test('old figurehead ids are aliases for one release: lookups, validation and demo saves map them to the new ids', async () => {
  const { fittingItem, canonicalModel } = await import('../src/ship-classes.mjs');
  const { validateBlueprint } = await import('../src/blueprint.mjs');
  assert.deepEqual(catalog.aliases, RENAMED);
  for (const [old, id] of Object.entries(RENAMED)) { assert.equal(fittingItem(old).id, id); assert.equal(canonicalModel(old), id); }
  assert.equal(canonicalModel('rudder'), 'rudder');
  const raw = { version: 2, classId: 'custom', structures: [], fittings: [{ id: 'merry-sheep', model: 'merry-sheep', x: 0, y: 0, rotation: 0 }] };
  const checked = validateBlueprint(raw, ['carlin-ewe'], { preview: true });
  assert.equal(checked.layout.fittings[0].model, 'carlin-ewe');
});
