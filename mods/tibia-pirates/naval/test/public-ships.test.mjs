import test from 'node:test';
import assert from 'node:assert/strict';
import { publicShipLayout } from '../src/public-ships.mjs';
import { defaultLayout, fittingItem, shipClass } from '../src/ship-classes.mjs';
import { ShipWarsMatch, shipObjects, createCaravelBlueprint, segmentHullHit } from '../src/simulation.mjs';
import { planDeckPath, walkable } from '../src/navigation.mjs';

const fixture = size => {
  const layout = publicShipLayout('ship-wars', size);
  const game = new ShipWarsMatch({ bots: false, crewSize: size, shipLoadouts: { azure: { layout } } });
  return { game, ship: game.ships[0], actor: game.join('p', { team: 'azure' }) };
};

test('solo preset is shorter and has two broadside guns, one forward harpoon and one sail', () => {
  const { ship } = fixture(1), cls = shipClass(ship);
  assert.ok(cls.length < shipClass('wooden-boat').length);
  assert.equal(ship.cannons.length, 2);
  assert.deepEqual(ship.cannons.map(w => w.side).sort(), ['port', 'starboard']);
  assert.equal(ship.harpoons.length, 1); assert.equal(ship.harpoons[0].rotation, 0);
  assert.ok(ship.harpoons[0].x > 0); assert.equal(ship.harpoons[0].y, 0);
  assert.equal(ship.sails.length, 1);
  const deck = createCaravelBlueprint(ship).filter(p => p.kind === 'deck');
  assert.ok(Math.max(...deck.map(p => p.x)) < 4);
  assert.equal(segmentHullHit({ x: ship.x + 5, y: ship.y - 1 }, { x: ship.x + 5, y: ship.y + 1 }, { ...ship, heading: 0 }), null);
});

test('medium keeps its hull and other fittings, with two guns per side; large gains a central lookout', () => {
  for (const size of [2, 3]) {
    const { ship } = fixture(size);
    assert.equal(shipClass(ship).length, 11); assert.equal(shipClass(ship).beam, 5);
    assert.equal(ship.cannons.filter(w => w.side === 'port').length, 2);
    assert.equal(ship.cannons.filter(w => w.side === 'starboard').length, 2);
    assert.deepEqual(ship.layout.fittings.filter(f => fittingItem(f.model).kind !== 'cannon'), defaultLayout('caravel').fittings.filter(f => fittingItem(f.model).kind !== 'cannon'));
  }
  for (const size of [4, 5]) {
    const { game, ship, actor } = fixture(size), objects = shipObjects(ship);
    assert.equal(ship.cannons.filter(w => w.side === 'port').length, 3);
    assert.equal(ship.cannons.filter(w => w.side === 'starboard').length, 3);
    const lookout = objects.find(o => o.kind === 'lookout'); assert.ok(lookout);
    assert.equal(lookout.x, 0); assert.equal(lookout.y, 0);
    actor.local = { ...lookout.stand };
    assert.equal(game.interact('p', lookout.id), true); assert.equal(actor.lookout.phase, 'climbing');
  }
});

test('every preset station is reachable in combat and fishing, with cosmetic slots unable to alter it', () => {
  for (const mode of ['ship-wars', 'fishing']) for (let size = 1; size <= 5; size++) {
    const layout = publicShipLayout(mode, size, { 'port-0': 'cannon-large', rigging: 'sail-skull' });
    const game = new ShipWarsMatch({ bots: false, crewSize: size, shipLoadouts: { azure: { layout } } });
    const actor = game.join('p', { team: 'azure' }), ship = game.ships[0], objects = shipObjects(ship);
    assert.ok(walkable(actor.local, objects, ship));
    for (const o of objects) if (o.kind !== 'decoration') assert.ok(planDeckPath(actor.local, o.stand, objects, ship).length, `${mode}/${size}/${o.id}`);
    assert.equal(ship.harpoons.length, size === 1 ? 1 : 2);
    if (mode === 'fishing') assert.equal(ship.cannons.length, 0);
    const plain = new ShipWarsMatch({ bots: false, crewSize: size, shipLoadouts: { azure: { layout: publicShipLayout(mode, size) } } });
    assert.deepEqual(objects, shipObjects(plain.ships[0]));
  }
});

test('Shift/run and forged brake inputs do not slow a human-operated vessel', () => {
  const a = fixture(2), b = fixture(2);
  for (const f of [a, b]) {
    f.actor.local = { ...shipObjects(f.ship).find(o => o.id === 'helm').stand }; f.game.interact('p', 'helm');
    f.ship.vx = 4; f.ship.vy = 1;
  }
  for (let i = 0; i < 30; i++) {
    a.game.input('p', {}); b.game.input('p', { brake: true, run: true });
    a.game.step(1 / 30); b.game.step(1 / 30);
  }
  assert.equal(b.ship.vx, a.ship.vx); assert.equal(b.ship.vy, a.ship.vy);
  assert.equal(b.ship.x, a.ship.x); assert.equal(b.ship.y, a.ship.y);
});
