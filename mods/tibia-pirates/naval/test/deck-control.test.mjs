import test from 'node:test';
import assert from 'node:assert/strict';
import { clearance, footprint, footprintsOverlap, slideOnDeck, sweepObject, PLAYER_RADIUS } from '../src/deck-collision.mjs';
import { ShipWarsMatch, shipObjects } from '../src/simulation.mjs';
import { moveOnDeck } from '../src/crew-movement.mjs';
import { canReachObject, interactionArea, interactionStatus, USE_RADIUS } from '../src/interaction.mjs';
import { LocalWalker } from '../src/client-motion.mjs';
import { walkable } from '../src/navigation.mjs';

test('fast movement cannot tunnel through small solid bases at any fitting rotation', () => {
  for (const rotation of [0, 17, 73, 135, 270]) {
    const object = { id: 'test', kind: 'repair', x: 0, y: 0, rotation };
    const direction = rotation * Math.PI / 180, cos = Math.cos(direction), sin = Math.sin(direction);
    const start = { x: -2 * cos, y: -2 * sin }, delta = { x: 4 * cos, y: 4 * sin };
    const hit = sweepObject(start, delta, object), end = slideOnDeck(start, delta, [object]);
    assert.ok(hit && hit.t > 0 && hit.t < .5);
    assert.ok(clearance(end.local, object) >= -1e-6);
    assert.ok(end.local.x * cos + end.local.y * sin <= -.39 - PLAYER_RADIUS + .001);
    assert.deepEqual(end.blockedIds, ['test']);
  }
});

test('diagonal contact slides along a box without the old X/Y axis bias', () => {
  const box = { id: 'chest', kind: 'repair', x: 0, y: 0, rotation: 0 };
  const a = slideOnDeck({ x: -.8, y: 0 }, { x: 1, y: .3 }, [box]);
  assert.ok(Math.abs(a.local.x + .59) < .002);
  assert.ok(Math.abs(a.local.y - .3) < .002);
  const rotated = { ...box, rotation: 90 };
  const b = slideOnDeck({ x: 0, y: -.8 }, { x: -.3, y: 1 }, [rotated]);
  assert.ok(Math.abs(b.local.x + a.local.y) < 1e-6);
  assert.ok(Math.abs(b.local.y - a.local.x) < 1e-6);
});

test('repeated corner contact remains finite, outside the base, and releases immediately in reverse', () => {
  const box = { id: 'chest', kind: 'repair', x: 0, y: 0, rotation: 31 };
  let p = { x: -.8, y: -.8 };
  for (let n = 0; n < 240; n++) {
    p = moveOnDeck(p, [box], 1, 1, 1 / 120, true).local;
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y)); assert.ok(clearance(p, box) >= -1e-6);
  }
  const reversed = moveOnDeck(p, [box], -1, -1, 1 / 60, false);
  assert.ok(reversed.moving); assert.ok(Math.hypot(reversed.local.x - p.x, reversed.local.y - p.y) > .02);
});

test('a straight stop against a base has the same final position at 30, 60 and 144 Hz', () => {
  const object = { id: 'mast', kind: 'rigging', x: 0, y: 0 };
  const values = [30, 60, 144].map(hz => {
    let p = { x: -1, y: 0 };
    for (let n = 0; n < hz; n++) p = moveOnDeck(p, [object], 1, 0, 1 / hz).local;
    return p.x;
  });
  assert.ok(Math.max(...values) - Math.min(...values) < .0001);
  assert.ok(Math.abs(values[0] + .34) < .0001);
});

test('every marked operating point is walkable and grants exactly the visible reach radius', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('test', { team: 'azure' }), ship = match.ships[0];
  const objects = shipObjects(ship);
  for (const object of objects) {
    assert.ok(walkable(object.stand, objects), object.id + ' operating point overlaps a solid base');
    actor.local = { ...object.stand };
    assert.ok(canReachObject(actor, object)); assert.ok(match.interact('test', object.id), object.id);
    match.interact('test', object.id);
  }
  const cannon = objects.find(o => o.id === 'port-1');
  const area = interactionArea(cannon);
  actor.local = { x: area.x + area.radius + .01, y: area.y };
  assert.equal(canReachObject(actor, cannon), false); assert.equal(match.interact('test', cannon.id), false);
  const wheel = objects.find(o => o.id === 'helm');
  actor.local = { x: -3.4, y: wheel.stand.y };
  assert.equal(canReachObject(actor, wheel), false, 'a nearby spot on the lower deck cannot remotely use the wheel');
});

test('station cues distinguish walk, use, leave, bot relief and human occupation', () => {
  const object = { id: 'gun', kind: 'cannon', x: 0, y: 0, stand: { x: 0, y: 0 } }, actor = { id: 'a', team: 'azure', local: { x: 2, y: 0 } };
  assert.equal(interactionStatus(actor, object).action, 'Walk here'); actor.local.x = 0;
  assert.equal(interactionStatus(actor, object).action, 'E · Use');
  const occupant = { id: 'b', team: 'azure', stationId: 'gun', bot: true };
  assert.equal(interactionStatus(actor, object, [occupant]).action, 'E · Relieve'); occupant.bot = false;
  assert.equal(interactionStatus(actor, object, [occupant]).busy, true);
  actor.stationId = 'gun'; assert.equal(interactionStatus(actor, object).action, 'E · Leave');
});

test('interaction circles share the exact solid-base center, including rotated and offset fittings', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('test', { team: 'azure' });
  for (const object of shipObjects(match.ships[0])) {
    for (const rotation of [0, 45, 135, 270]) {
      const fitting = { ...object, rotation }, base = footprint(fitting), area = interactionArea(fitting);
      assert.equal(area.x, base.x); assert.equal(area.y, base.y);
      assert.ok(area.radius >= USE_RADIUS);
      actor.local = { ...fitting.stand }; assert.ok(canReachObject(actor, fitting), fitting.id);
    }
  }
  const wheel = shipObjects(match.ships[0]).find(o => o.id === 'helm'), area = interactionArea(wheel);
  actor.local = { x: area.x - area.radius + .001, y: area.y }; assert.ok(canReachObject(actor, wheel));
  actor.local.x = area.x - area.radius - .001; assert.equal(canReachObject(actor, wheel), false);
  assert.equal(area.x, wheel.x); assert.equal(area.y, wheel.y);
});

test('server route cancellation survives key-up before the next tick and a new route starts immediately', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('test', { team: 'azure' });
  match.input('test', { walkToX: -2, walkToY: -1.3 }); match.step(1 / 30);
  assert.ok(actor.destination);
  match.input('test', { cancelWalk: true, moveX: 1 }); match.input('test', {});
  const position = { ...actor.local }; match.step(1 / 30); assert.deepEqual(actor.local, position);
  match.input('test', { walkToX: 2, walkToY: 1 }); assert.ok(actor.destination);
});

test('visual correction cannot pull predicted feet through a fitting', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('test', { team: 'azure' });
  const ship = match.ships[0], mast = shipObjects(ship).find(o => o.id === 'rigging');
  actor.local = { x: mast.x - .35, y: mast.y };
  const walker = new LocalWalker(); walker.update(match.snapshot(), actor.id, 0); walker.error = { x: .7, y: 0 };
  const visual = walker.sample(0);
  assert.ok(clearance(visual.local, mast) >= -1e-6); assert.ok(visual.local.x < mast.x);
});

test('client cancellation rejects an older route snapshot without delaying a new click route', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('test', { team: 'azure' });
  match.input('test', { walkToX: -2, walkToY: -1.3 });
  const walker = new LocalWalker(); walker.update(match.snapshot(), actor.id, 0);
  walker.cancelRoute(); walker.update(match.snapshot(), actor.id, 20); assert.equal(walker.actor.destination, null);
  walker.setInput({ walkTarget: { x: 2, y: 1 } }, 20); assert.ok(walker.actor.destination);
});

test('fitting overlap uses rotated base geometry instead of a separate guessed radius', () => {
  const wheel = { kind: 'helm', x: 0, y: 0, rotation: 45 };
  assert.ok(footprintsOverlap(wheel, { kind: 'repair', x: .45, y: .4, rotation: 0 }));
  assert.equal(footprintsOverlap(wheel, { kind: 'repair', x: 1.2, y: .4, rotation: 0 }), false);
  assert.ok(footprintsOverlap(wheel, { kind: 'rigging', x: .28, y: .28 }));
  assert.equal(footprintsOverlap(wheel, { kind: 'rigging', x: .3, y: .3 }), false, 'the resized helm frees space beyond its smaller base');
});
