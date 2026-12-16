import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, shipObjects, TUNING } from '../src/simulation.mjs';
import { ANCHOR_RETRIEVAL_SECONDS } from '../vendor/tibiacraft/ship-anchors.mjs';
function fixture() {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { team: 'azure' }), ship = match.ships[0];
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  return { match, actor, ship };
}
function advance(match, seconds) { for (let i = 0; i < Math.round(seconds * 30); i++) { match.input('p', {}); match.step(1 / 30); } }
function operate(f, id = 'anchor-port') {
  const object = shipObjects(f.ship).find(o => o.id === id); f.actor.local = { ...object.stand }; assert.ok(f.match.interact('p', id)); return object;
}
test('placing a wheel automatically requires its rudder; the pair commits atomically', () => {
  const { match, ship } = fixture(), original = structuredClone(ship.fittings);
  assert.equal(match.refitCommand('p', { action: 'begin' }).ok, true);
  match.refitCommand('p', { action: 'select', kind: 'wheel' });
  const placed = match.refitCommand('p', { action: 'place', x: -4.7, y: .2, rotation: 15 });
  assert.equal(placed.refit.stage, 'rudder'); assert.deepEqual(ship.fittings, original);
  assert.equal(match.refitCommand('p', { action: 'finish' }).ok, false);
  assert.equal(match.refitCommand('p', { action: 'place', x: 0, y: 0 }).ok, false);
  const paired = match.refitCommand('p', { action: 'place', x: -6.65, y: .25, rotation: 0 });
  assert.equal(paired.ok, true); assert.equal(paired.refit.stage, 'catalog');
  assert.equal(ship.fittings.wheel.x, -4.7); assert.equal(ship.fittings.rudder.y, .25);
  assert.ok(shipObjects(ship).find(o => o.id === 'helm').x === -4.7);
});
test('cancelled pair placement restores the original pair and other players cannot finish it', () => {
  const { match, ship } = fixture(), original = structuredClone(ship.fittings); match.join('other', { team: 'azure' });
  match.refitCommand('p', { action: 'begin' }); match.refitCommand('p', { action: 'select', kind: 'wheel' });
  match.refitCommand('p', { action: 'place', x: -4.7, y: .2 });
  assert.equal(match.refitCommand('other', { action: 'place', x: -6.6, y: 0 }).ok, false);
  match.refitCommand('p', { action: 'cancel' }); assert.deepEqual(ship.fittings, original); assert.equal(ship.refit, null);
});
test('anchors mount only on a clear outer edge and cannot be replaced while deployed', () => {
  const f = fixture();
  f.match.refitCommand('p', { action: 'begin' }); f.match.refitCommand('p', { action: 'select', kind: 'anchor-chain' });
  assert.equal(f.match.refitCommand('p', { action: 'place', x: 0, y: 0 }).ok, false);
  assert.equal(f.match.refitCommand('p', { action: 'place', x: 0, y: -2.1 }).ok, false, 'cannon overlap');
  assert.equal(f.match.refitCommand('p', { action: 'place', x: -4.5, y: -2.1 }).ok, true);
  assert.equal(f.ship.fittings.anchors[0].material, 'chain');
  f.match.refitCommand('p', { action: 'finish' }); operate(f);
  assert.ok(f.match.anchorCommand('p', 'activate').ok);
  f.match.refitCommand('p', { action: 'begin' }); f.match.refitCommand('p', { action: 'select', kind: 'anchor-rope' });
  assert.equal(f.match.refitCommand('p', { action: 'place', x: -4.5, y: -2.1 }).ok, false);
});
test('an anchor falls to actual seabed, pays out cable and applies holding force without added mass', () => {
  const f = fixture(); operate(f); assert.ok(f.match.anchorCommand('p', 'activate').ok); advance(f.match, 3);
  const anchor = f.match.anchors.states[0]; assert.equal(anchor.phase, 'holding'); assert.ok(anchor.ground);
  assert.ok(anchor.position.z < 0); assert.equal(anchor.force, 0);
  f.ship.x += .8; f.match.anchors.step(1 / 30);
  assert.ok(anchor.force > 0); assert.ok(f.match.anchors.forces.get(f.ship.id).x < 0);
  assert.ok(Math.abs(f.match.anchors.torques.get(f.ship.id)) > 0); assert.equal(f.match.anchorFleet.get(f.ship.id).mass, TUNING.mass);
});
test('rope breaks under a load that chain survives, and broken cable needs nearby replacement', () => {
  for (const [id, expected] of [['anchor-port', 'broken'], ['anchor-starboard', 'holding']]) {
    const f = fixture(); operate(f, id); f.match.anchorCommand('p', 'activate'); advance(f.match, 3);
    const a = f.match.anchors.states[0], mount = f.match.anchorMount(f.ship, id);
    a.position = { x: mount.x + 2, y: mount.y, z: mount.z - 1.44 }; a.length = .2;
    f.match.anchors.step(1 / 30); assert.equal(a.phase, expected);
    if (expected === 'broken') { assert.ok(f.match.anchorCommand('p', 'replace').ok); assert.equal(f.match.anchors.states.length, 0); }
  }
});
test('raising takes 15 seconds and blocks redeployment; cutting immediately releases cable force', () => {
  const f = fixture(); operate(f); f.match.anchorCommand('p', 'activate'); advance(f.match, 3);
  f.match.anchorCommand('p', 'activate'); advance(f.match, ANCHOR_RETRIEVAL_SECONDS - .1);
  assert.equal(f.match.anchors.states[0].phase, 'raising'); assert.equal(f.match.anchorCommand('p', 'activate').ok, false);
  advance(f.match, .1); assert.equal(f.match.anchors.states.length, 0);
  f.match.anchorCommand('p', 'activate'); advance(f.match, 3); assert.ok(f.match.anchorCommand('p', 'cut').ok);
  assert.equal(f.match.anchors.states[0].force, 0); assert.equal(f.match.anchors.states[0].phase, 'broken');
});
test('remote anchor commands are rejected and a missing rudder disables steering', () => {
  const f = fixture(); assert.equal(f.match.anchorCommand('p', 'activate').ok, false);
  f.match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  const wheel = shipObjects(f.ship).find(o => o.id === 'helm'); f.actor.local = { ...wheel.stand }; f.match.interact('p', 'helm');
  f.ship.fittings.rudder = null; f.ship.hardwareRevision++;
  for (let n = 0; n < 30; n++) { f.match.input('p', { turn: 1, forward: 1 }); f.match.step(1 / 30); }
  assert.ok(Math.abs(f.ship.turnRate) < 1e-12);
});

test('a grounded chain restrains real ship motion under an impulse without instantly zeroing velocity', () => {
  const drift = [];
  for (const moored of [false, true]) {
    const f = fixture(); for (const sail of f.ship.sails) sail.deployment = 0; operate(f, 'anchor-starboard');
    if (moored) f.match.anchorCommand('p', 'activate');
    advance(f.match, 3);
    const start = { x: f.ship.x, y: f.ship.y }; f.ship.vx = .5;
    advance(f.match, 1 / 30); assert.ok(Math.hypot(f.ship.vx, f.ship.vy) > .1);
    advance(f.match, 10 - 1 / 30);
    drift.push(Math.hypot(f.ship.x - start.x, f.ship.y - start.y));
    if (moored) assert.equal(f.match.anchors.states[0].phase, 'holding');
  }
  assert.ok(drift[1] < drift[0] * .35, `moored ${drift[1]}m, free ${drift[0]}m`);
});
