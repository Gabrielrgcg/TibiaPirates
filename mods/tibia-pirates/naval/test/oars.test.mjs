import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ShipWarsMatch, shipObjects, createCaravelBlueprint } from '../src/simulation.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { canReachObject } from '../src/interaction.mjs';
import { walkable } from '../src/navigation.mjs';
import { oarPose, oarEndpoint, oarModelAtPose, ROWING } from '../src/oars.mjs';
import { compileSurfaceModel, renderSurfaceModel } from '../src/surface-compat.mjs';
import { BrowserWorker } from './helpers/worker.mjs';
import { FishingExpedition } from '../../fishing/src/simulation.mjs';
import { FishingCompetition } from '../../fishing/src/competition.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { installCanvas } from './helpers/canvas.mjs';

const models = JSON.parse(readFileSync(new URL('../assets/oars/models.json', import.meta.url)));
function fixture() {
  const match = new ShipWarsMatch({ bots: false, oceanEffects: { waves: [], vortex: null } });
  const actor = match.join('rower', { team: 'azure' }), ship = match.ships[0];
  match.phase = 'live'; ship.throttle = 0; ship.sails.forEach(s => s.deployment = 0);
  const oar = shipObjects(ship).find(o => o.kind === 'oar');
  actor.local = { ...oar.stand };
  assert.equal(match.interact('rower', oar.id), true);
  return { match, actor, ship, oar };
}
test('two Surface Creator sizes have editable solids, a fixed rowlock and single-frame previews', () => {
  for (const size of ['small', 'large']) {
    const model = models['oar-' + size];
    assert.equal(model.scene.version, 2);
    assert.ok(model.scene.parts.some(p => p.group === 'rowlock'));
    assert.ok(model.scene.parts.some(p => p.name === 'Blade'));
    const source = readFileSync(new URL(`../assets/oars/oar-${size}.aseprite`, import.meta.url));
    assert.equal(source.readUInt16LE(4), 0xa5e0);
    assert.equal(source.readUInt16LE(6), 1, 'native source contains one frame, not a sprite animation');
    const a = renderSurfaceModel(compileSurfaceModel(oarModelAtPose(model, oarPose(0, 1))), 27.3);
    const b = renderSurfaceModel(compileSurfaceModel(oarModelAtPose(model, oarPose(.83, 1))), 27.3);
    assert.notDeepEqual(a.pixels, b.pixels);
    assert.equal(a.clipped || b.clipped, false);
  }
});
test('both ends trace opposite circles about a motionless middle pivot', () => {
  const tilt = ROWING.restTilt, cone = ROWING.cone;
  for (let phase = 0; phase < Math.PI * 2; phase += .09) {
    const pose = oarPose(phase, 1), blade = oarEndpoint(2.8, pose), grip = oarEndpoint(-1.1, pose);
    assert.deepEqual(oarEndpoint(0, pose), { x: 0, y: 0, z: 0 });
    assert.ok(Math.abs(Math.hypot(blade.x, blade.y, blade.z) - 2.8) < 1e-10);
    const axial = blade.x * Math.cos(tilt) - blade.z * Math.sin(tilt);
    assert.ok(Math.abs(axial - 2.8 * Math.cos(cone)) < 1e-10);
    assert.ok(Math.abs(Math.hypot(blade.x - axial * Math.cos(tilt), blade.y, blade.z + axial * Math.sin(tilt)) - 2.8 * Math.sin(cone)) < 1e-10);
    for (const key of ['x', 'y', 'z']) assert.ok(Math.abs(blade[key] / 2.8 + grip[key] / 1.1) < 1e-10);
  }
});
test('each hull gets reachable handles inside and blades outside its rail', () => {
  for (const classId of ['wooden-boat', 'caravel', 'galleon']) {
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: defaultLayout(classId) } });
    const ship = match.ships[0], objects = shipObjects(ship), oars = objects.filter(o => o.kind === 'oar');
    assert.equal(oars.length, 2);
    for (const oar of oars) {
      assert.equal(oar.model, classId === 'wooden-boat' ? 'oar-small' : 'oar-large');
      assert.ok(walkable(oar.stand, objects, ship));
      assert.ok(Math.abs(oar.interactionPoint.y) < Math.abs(oar.y));
      assert.ok(canReachObject({ local: oar.stand }, oar));
      assert.ok(createCaravelBlueprint(ship).some(p => p.objectId === oar.id));
    }
  }
});
test('holding row advances authoritative geometry and applies propulsion only at an occupied reachable oar', () => {
  const { match, actor, ship, oar } = fixture();
  match.input('rower', { row: true, phase: 100, force: 1e9 });
  match.step(.1);
  const state = ship.oars.find(o => o.id === oar.id);
  assert.equal(state.active, true); assert.ok(state.phase > 0 && state.phase < 1);
  assert.ok(state.force > 0 && state.force <= ROWING.force);
  actor.local = { x: 0, y: 0 };
  match.step(.1);
  assert.equal(state.active, false); assert.equal(state.force, 0);
});
test('another human cannot take a handle; release, stale input, death, refit and disconnect stop rowing', () => {
  for (const reason of ['release', 'stale', 'death', 'refit', 'disconnect']) {
    const { match, actor, ship, oar } = fixture();
    const other = match.join('other', { team: 'azure' }); other.local = { ...oar.stand };
    assert.equal(match.interact('other', oar.id), false);
    match.input('rower', { row: true }); match.step(.1);
    if (reason === 'release') match.input('rower', { row: false });
    if (reason === 'stale') match.time += 1;
    if (reason === 'death') match.killActor(actor, 'test');
    if (reason === 'refit') ship.refit = { owner: other.id, expires: 100 };
    if (reason === 'disconnect') match.leave('rower');
    match.step(.1);
    const state = ship.oars.find(o => o.id === oar.id);
    assert.equal(state.active, false, reason); assert.equal(state.force, 0, reason);
  }
});
test('snapshots isolate oar state and do not share mutable rowing records', () => {
  const { match, ship } = fixture(); match.input('rower', { row: true }); match.step(.1);
  const snapshot = match.snapshot(); snapshot.ships[0].oars[0].phase = 999;
  assert.notEqual(ship.oars[0].phase, 999);
});
test('sinking immediately releases the rower and stops its drive force', () => {
  const { match, actor, ship, oar } = fixture(); match.input('rower', { row: true }); match.step(.1);
  match.sinkShip(ship);
  const state = ship.oars.find(o => o.id === oar.id);
  assert.equal(actor.stationId, null); assert.equal(state.active, false); assert.equal(state.force, 0);
});
test('custom guild decks retain two accessible oars at their real outer edges', () => {
  const layout = { ...defaultLayout(), version: 2, classId: 'custom',
    structures: createCaravelBlueprint().filter(p => !p.objectId && !p.kind.startsWith('oar-') && ['deck', 'caravel-side'].includes(p.kind)) };
  const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: layout } });
  const ship = match.ships[0], objects = shipObjects(ship), oars = objects.filter(o => o.kind === 'oar');
  assert.equal(oars.length, 2);
  for (const oar of oars) {
    assert.ok(walkable(oar.stand, objects, ship));
    assert.ok(canReachObject({ local: oar.stand }, oar));
  }
});
test('rowing adds forward motion and a side moment while idle oars add no load', () => {
  const rower = fixture(), idle = fixture();
  for (let n = 0; n < 12; n++) {
    rower.match.input('rower', { row: true }); rower.match.step(1 / 30); idle.match.step(1 / 30);
  }
  const dx = rower.ship.x - idle.ship.x, dy = rower.ship.y - idle.ship.y;
  assert.ok(dx * Math.cos(idle.ship.heading) + dy * Math.sin(idle.ship.heading) > .001);
  assert.notEqual(rower.ship.turnRate, idle.ship.turnRate);
  assert.equal(idle.ship.oars[0].force, 0);
});
test('shared fishing snapshots expose the same mounted oars', () => {
  for (const world of [new FishingExpedition(), new FishingCompetition()]) {
    for (const ship of world.ships) assert.equal(shipObjects(ship).filter(o => o.kind === 'oar').length, 2);
    assert.ok(world.snapshot().ships.every(s => Array.isArray(s.oars)));
  }
});
test('the real raster worker applies continuous pose while preserving fixed rowlock geometry', async t => {
  const worker = new BrowserWorker(new URL('../src/surface-worker.mjs', import.meta.url));
  t.after(() => worker.terminate());
  const pose = oarPose(.713, .9), angle = 37.45;
  const returned = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('oar worker did not respond')), 5000);
    t.after(() => clearTimeout(timeout));
    worker.onerror = reject;
    worker.onmessage = ({ data }) => {
      if (data.ready) worker.postMessage({ jobs: [{ kind: 'oar-large', angle, pose, slots: ['test-oar'] }] });
      else if (data.images) resolve(data.images[0]);
    };
    worker.postMessage({ models: {} });
  });
  const expected = renderSurfaceModel(compileSurfaceModel(oarModelAtPose(models['oar-large'], pose)), angle);
  assert.deepEqual(returned.pixels, expected.pixels);
});
test('a fresh redeployment without an oar sample renders its resting pose after an older rowing snapshot', t => {
  const { match, actor, ship } = fixture(), browser = installCanvas(t);
  const renderer = new ShipWarsRenderer(browser.makeCanvas(), models, { useWorker: false, outfitPainter: { draw() {} } });
  t.after(() => renderer.dispose());
  match.input('rower', { row: true }); match.step(.1);
  renderer.update(match.snapshot(), actor.id, 1000);
  ship.oars = []; match.time += 1 / 30;
  renderer.update(match.snapshot(), actor.id, 1034);
  assert.doesNotThrow(() => renderer.frame(1040));
});
