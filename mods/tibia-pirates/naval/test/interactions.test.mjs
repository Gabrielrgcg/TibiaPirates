import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, SHIP_OBJECTS, localToWorld } from '../src/simulation.mjs';
import { clearance } from '../src/deck-collision.mjs';

function setup() { const match = new ShipWarsMatch({ bots: false }); const player = match.join('p', { team: 'azure' }); return { match, player, ship: match.ships[0] }; }
function tick(match, input, count = 1) { for (let n = 0; n < count; n++) { match.input('p', input); match.step(1 / 30); } }

test('a player spawns on foot; movement and fire do not remotely operate the ship', () => {
  const { match, player, ship } = setup(), start = { ...player.local };
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  assert.equal(player.stationId, null); assert.equal(player.walking, true);
  tick(match, { moveX: 1, forward: 1, turn: 1, fire: true, port: true, starboard: true }, 20);
  assert.ok(Math.hypot(player.local.x - start.x, player.local.y - start.y) > .5);
  assert.equal(ship.throttle, 0); assert.equal(ship.turnRate, 0); assert.equal(match.projectiles.length, 0);
});

test('remote interaction is rejected and a nearby cannon requires a real approach', () => {
  const { match, player } = setup();
  assert.equal(match.interact('p', 'port-0'), false);
  const gun = SHIP_OBJECTS.find(o => o.id === 'port-0');
  player.local = { x: gun.x, y: gun.y + .85 }; const before = { ...player.local };
  assert.equal(match.interact('p', gun.id), true); assert.equal(player.stationId, gun.id);
  assert.deepEqual(player.local, before);
  tick(match, { fire: true }); assert.equal(match.projectiles.length, 1);
  assert.ok(match.ships[0].cannons.find(c => c.id === gun.id).cooldown > 4);
});

test('wheel interaction grants steering but never cannon firing', () => {
  const { match, player, ship } = setup(); player.local = { x: -4.1, y: .55 };
  assert.equal(match.interact('p', 'helm'), true);
  tick(match, { forward: 1, turn: .5, fire: true, port: true, starboard: true }, 30);
  assert.ok(ship.throttle > .4); assert.equal(match.projectiles.length, 0);
  assert.equal(match.interact('p'), true); assert.equal(player.stationId, null); assert.equal(player.walking, true);
});

test('a brief E press survives multiple network inputs before a simulation tick', () => {
  const { match, player } = setup(); player.local = { x: -2, y: -1.3 };
  match.input('p', { interact: true, targetId: 'port-0' });
  match.input('p', { interact: false });
  match.step(1 / 30);
  assert.equal(player.stationId, 'port-0');
  match.step(1 / 30); assert.equal(player.stationId, 'port-0');
  match.input('p', { interact: true });
  match.input('p', {}); match.step(1 / 30);
  assert.equal(player.stationId, null);
});

test('click-to-walk reaches a cannon from spawn before E and firing are allowed', () => {
  const { match, player } = setup(), gun = SHIP_OBJECTS.find(o => o.id === 'port-0');
  const start = { ...player.local };
  match.input('p', { walkToX: gun.stand.x, walkToY: gun.stand.y });
  match.step(1 / 30);
  assert.ok(Math.hypot(player.local.x - start.x, player.local.y - start.y) < .1);
  assert.equal(player.stationId, null);
  tick(match, {}, 50);
  assert.ok(Math.hypot(player.local.x - gun.stand.x, player.local.y - gun.stand.y) < .13);
  tick(match, { interact: true, targetId: gun.id });
  assert.equal(player.stationId, gun.id);
  tick(match, { fire: true }); assert.equal(match.projectiles.length, 1);
  assert.equal(match.ships[0].cannons.filter(c => c.cooldown > 0).length, 1);
});

test('click-to-walk routes around masts to every usable object without teleporting', () => {
  for (const object of SHIP_OBJECTS) {
    const { match, player } = setup();
    match.input('p', { walkToX: object.stand.x, walkToY: object.stand.y });
    let before = { ...player.local };
    for (let n = 0; n < 130; n++) {
      match.step(1 / 30); match.input('p', {});
      assert.ok(Math.hypot(player.local.x - before.x, player.local.y - before.y) < .09);
      before = { ...player.local };
    }
    assert.ok(Math.hypot(player.local.x - object.stand.x, player.local.y - object.stand.y) < .15, object.id + ' not reached');
    assert.equal(match.interact('p', object.id), true, object.id + ' not usable after walking');
  }
});

test('Shift runs faster, and continuous movement respects solid deck objects', () => {
  const walking = setup(), running = setup();
  for (const fixture of [walking, running]) {
    fixture.ship.heading = 0; fixture.player.local = { x: 2.5, y: 1 };
  }
  tick(walking.match, { moveX: 1 }); tick(running.match, { moveX: 1, run: true });
  assert.ok(running.player.local.x - 2.5 > (walking.player.local.x - 2.5) * 1.5);
  walking.player.local = { x: 1.4, y: 1 };
  tick(walking.match, { moveY: -1 }, 20);
  assert.ok(walking.player.local.y > 0 && clearance(walking.player.local, SHIP_OBJECTS.find(o => o.id === 'rigging')) >= -1e-6, 'main mast stops the feet at its visible solid base');
});

test('cannon ownership is exclusive and walking away releases control', () => {
  const { match, player } = setup(), other = match.join('other', { team: 'azure' });
  player.local = { x: 0, y: -1.4 }; other.local = { ...player.local };
  assert.equal(match.interact('p', 'port-1'), true);
  assert.equal(match.interact('other', 'port-1'), false);
  tick(match, { moveX: 1, fire: true });
  assert.equal(player.stationId, null); assert.equal(match.projectiles.length, 0);
});

test('the server ignores forged station and position values and role changes cannot teleport', () => {
  const { match, player } = setup(), before = { ...player.local };
  tick(match, { stationId: 'port-0', local: { x: -2, y: -1.4 }, fire: true, targetId: 'port-0' });
  assert.deepEqual(player.local, before); assert.equal(player.stationId, null); assert.equal(match.projectiles.length, 0);
  match.switchSeat('p', { role: 'port' }); assert.deepEqual(player.local, before);
});

test('the freely walking avatar rides the same arbitrary ship transform as TibiaCraft', () => {
  const { match, player, ship } = setup();
  tick(match, { moveX: -.6, moveY: .4, run: true }, 10);
  const before = localToWorld(ship, player.local); ship.heading += .43;
  const after = localToWorld(ship, player.local);
  assert.ok(Math.hypot(before.x - after.x, before.y - after.y) > .1);
});

test('refitting a wheel over a crew member permits walking and click-to-walk out of the overlap', () => {
  for (const click of [false, true]) {
    const { match, player, ship } = setup();
    ship.heading = 0; player.local = { x: -4.7, y: .2 };
    match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
    assert.ok(match.refitCommand('p', { action: 'begin' }).ok);
    assert.ok(match.refitCommand('p', { action: 'select', kind: 'wheel' }).ok);
    assert.ok(match.refitCommand('p', { action: 'place', x: -4.7, y: .2 }).ok);
    assert.ok(match.refitCommand('p', { action: 'place', x: -6.6, y: 0 }).ok);
    assert.ok(match.refitCommand('p', { action: 'finish' }).ok);
    const start = { ...player.local };
    if (click) match.input('p', { walkToX: -3.7, walkToY: 1 });
    for (let n = 0; n < 35; n++) {
      const before = { ...player.local };
      match.input('p', click ? {} : { moveX: 1 }); match.step(1 / 30);
      assert.ok(Math.hypot(player.local.x - before.x, player.local.y - before.y) < .09, 'escape must remain continuous');
    }
    assert.ok(Math.hypot(player.local.x - start.x, player.local.y - start.y) > .6, 'crew must escape the new fitting');
  }
});

test('an existing walking route replans around newly installed hardware', () => {
  const { match, player, ship } = setup();
  ship.heading = 0; player.local = { x: -3.7, y: 1 };
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  match.input('p', { walkToX: -5, walkToY: .8 });
  ship.fittings.wheel = { x: -4.4, y: .8, z: 1.95, rotation: 0 }; ship.hardwareRevision++;
  tick(match, {}, 90);
  assert.ok(Math.hypot(player.local.x + 5, player.local.y - .8) < .15);
});
