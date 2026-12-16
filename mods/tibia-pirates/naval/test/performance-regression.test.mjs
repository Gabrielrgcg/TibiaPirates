import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, speciesById } from '../src/marine-species.mjs';
import { marineBodyHit } from '../src/marine-life.mjs';
import { sweepSphere, heightInterval } from '../src/ballistics.mjs';
import { deckProjectileHit } from '../src/projectile-contact.mjs';
import { segmentBox } from '../src/component-damage.mjs';
import { createCaravelBlueprint, worldToLocal, localToWorld } from '../src/naval-core.mjs';
import { createPerformanceScenario } from '../scripts/performance-scenarios.mjs';

test('shared species lookups preserve catalogue identity and missing-key behavior', () => {
  for (const species of SPECIES) assert.equal(speciesById(species.id), species);
  for (const id of ['missing', 'constructor', '__proto__', undefined, null, 0]) assert.equal(speciesById(id), undefined);
});

test('marine rejection preserves exact swept ellipsoid contact, rotation and body overrides', () => {
  let seed = 42;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  let contacts = 0;
  for (const species of SPECIES) for (let i = 0; i < 100; i++) {
    const c = { speciesId: species.id, x: 10, y: -8, z: -3, heading: random() * Math.PI * 2,
      bodyLength: species.length * .7, bodyWidth: species.width * 1.5 };
    const rx = c.bodyLength / 2, ry = Math.max(.4, c.bodyWidth / 2), rz = Math.max(.3, ry * .6);
    const cos = Math.cos(c.heading), sin = Math.sin(c.heading);
    const point = () => ({ x: c.x + (random() - .5) * rx * 6, y: c.y + (random() - .5) * rx * 6, z: c.z + (random() - .5) * rz * 6 });
    const at = p => ({ x: ((p.x - c.x) * cos + (p.y - c.y) * sin) / rx, y: (-(p.x - c.x) * sin + (p.y - c.y) * cos) / ry, z: (p.z - c.z) / rz });
    const a = point(), b = i % 3 === 0 ? { x: c.x, y: c.y, z: c.z } : point();
    const expected = sweepSphere(at(a), at(b), { x: 0, y: 0, z: 0 }, 1);
    assert.equal(marineBodyHit(a, b, c), expected); if (expected !== null) contacts++;
  }
  assert.ok(contacts > 500);
});

function referenceDeck(ship, a, b, level) {
  const p = worldToLocal(ship, a), q = worldToLocal(ship, b);
  let first = null;
  for (const d of createCaravelBlueprint(ship).filter(p => p.kind === 'deck')) {
    const hit = segmentBox(p, q, { left: d.x - .5, right: d.x + .5, bottom: d.y - .5, top: d.y + .5 }, .08);
    const z = hit && heightInterval(a, b, level + (d.z > .9 ? .85 : 0) - .08, level + d.z + .08, hit);
    if (z && (!first || z.entry < first.entry)) first = { ...z, ship, deck: true };
  }
  return first;
}

test('deck rejection preserves crossed decks, holes, raised levels, heave and revision changes', () => {
  const { world } = createPerformanceScenario('vortex-3'), ship = world.ships[0];
  for (const heading of [0, .7, Math.PI / 2]) for (const level of [-3, 0, 2]) {
    ship.heading = heading;
    for (let i = 0; i < 60; i++) {
      const a = { ...localToWorld(ship, { x: i - 30, y: (i % 7) - 3 }), z: i % 3 ? level + 2 : level + .5 };
      const b = { ...localToWorld(ship, { x: 30 - i, y: 3 - (i % 7) }), z: level - .2 };
      assert.deepEqual(deckProjectileHit(ship, a, b, level), referenceDeck(ship, a, b, level));
    }
  }
  const a = { x: ship.x, y: ship.y, z: 3 }, b = { ...a, z: -2 };
  assert.ok(deckProjectileHit(ship, a, b));
  ship.deckHoles = [{ x: 0, y: 0 }]; ship.deckRevision++;
  assert.equal(deckProjectileHit(ship, a, b), null);
  ship.deckHoles = []; ship.deckRevision++;
  assert.ok(deckProjectileHit(ship, a, b));
});

test('vortex performance fixture has three real ships, fifteen human seats and active ocean forces', () => {
  const { world, players, prepare } = createPerformanceScenario('vortex-3');
  assert.equal(world.ships.length, 3); assert.equal(players.length, 15);
  assert.ok(players.every(p => p && !p.bot)); assert.equal(new Set(players.map(p => p.heroId)).size, 5);
  prepare(); world.step(1 / 30);
  assert.ok(world.ships.every(s => Math.hypot(s.vx, s.vy) > 0));
  assert.equal(world.snapshot().crew.length, 15);
});
