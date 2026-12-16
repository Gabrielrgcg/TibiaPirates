import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, localToWorld, worldToLocal, segmentHullHit, sanitizeInput, ROLES } from '../src/simulation.mjs';

test('two teams have exactly five crew seats, with bots replaced by connected humans', () => {
  const match = new ShipWarsMatch({ bots: false });
  assert.equal(match.snapshot().ships.length, 2);
  assert.equal(match.snapshot().crew.length, 10);
  for (let n = 0; n < 10; n++) assert.ok(match.join(`p${n}`, { team: n < 5 ? 'azure' : 'coral' }));
  assert.equal(match.join('overflow'), null);
  assert.equal(match.snapshot().crew.filter(c => !c.bot).length, 10);
  match.leave('p0');
  assert.equal(match.snapshot().crew.filter(c => c.bot).length, 1);
  assert.equal(ROLES.length, 5);
});

test('local deck points follow continuous ship translation and arbitrary rotation', () => {
  const ship = { x: 10.125, y: -3.2, heading: .7123 };
  const point = { x: 3.2, y: -1.4 };
  const local = worldToLocal(ship, localToWorld(ship, point));
  assert.ok(Math.abs(local.x - point.x) < 1e-10);
  assert.ok(Math.abs(local.y - point.y) < 1e-10);
});

test('a human captain controls only their ship with fractional free movement', () => {
  const match = new ShipWarsMatch({ bots: false });
  const captain = match.join('p', { team: 'azure', role: 'helm' });
  captain.local = { x: -4.1, y: .55 }; match.interact('p', 'helm');
  const ship = match.ships[0], start = ship.x;
  for (let i = 0; i < 90; i++) { match.input('p', { forward: 1, turn: .4 }); match.step(1 / 30); }
  assert.ok(ship.x > start + .1);
  assert.ok(ship.heading > .2);
  assert.notEqual(ship.x, Math.round(ship.x));
  assert.equal(match.ships[1].throttle, 0);
});

test('untrusted input cannot inject positions, hitpoints, roles or non-finite values', () => {
  const value = sanitizeInput({ forward: Infinity, turn: NaN, aimX: 1e99, hp: 100000, x: 99, role: 'helm', fire: 'yes' });
  assert.equal(value.forward, 0);
  assert.equal(value.turn, 0);
  assert.equal(value.fire, false);
  assert.ok(!('hp' in value) && !('x' in value) && !('role' in value));
  const match = new ShipWarsMatch({ bots: false });
  match.join('p', { team: 'azure', role: 'engineer' });
  assert.equal(match.input('unknown', { forward: 1 }), false);
  match.input('p', { forward: 1, hp: -1 });
  match.step(.05);
  assert.equal(match.ships[0].throttle, 0);
  assert.equal(match.ships[0].hp, match.ships[0].maxHp);
});

test('swept projectile collision catches fast shells crossing a rotated hull', () => {
  const ship = { x: 0, y: 0, heading: .35 };
  assert.ok(segmentHullHit({ x: -100, y: 0 }, { x: 100, y: 0 }, ship));
  assert.equal(segmentHullHit({ x: -100, y: 30 }, { x: 100, y: 30 }, ship), null);
});

test('cannon hits damage enemies only and sinking awards one point', () => {
  const match = new ShipWarsMatch({ bots: false });
  const target = match.ships[1];
  target.x = 120; target.y = 100; target.heading = 0; target.hp = 20;
  match.ships[0].x = 100; match.ships[0].y = 100;
  match.projectiles.push({ z:1.1, vz:0, id: 'test', team: 'azure', x: 108, y: 100, vx: 100, vy: 0, age: 0, ttl: 3, damage: 30 });
  match.step(.1);
  assert.equal(target.phase, 'sinking');
  assert.equal(match.score.azure, 1);
  for (let i = 0; i < 60; i++) match.step(1 / 30);
  assert.equal(match.score.azure, 1);
});

test('crew walking is continuous and bounded by the deck while the vessel rotates', () => {
  const match = new ShipWarsMatch({ bots: false });
  const player = match.join('walker', { team: 'azure', role: 'helm' });
  for (let i = 0; i < 30; i++) { match.input('walker', { walking: true, moveX: .7, moveY: -.3 }); match.step(1 / 30); }
  assert.ok(player.walking);
  assert.ok(player.local.x > -4);
  assert.ok(Math.abs(player.local.y) <= 2);
  const before = localToWorld(match.ships[0], player.local);
  match.ships[0].heading += .4;
  const after = localToWorld(match.ships[0], player.local);
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > .1);
});

test('a seeded AI battle stays finite and timeout resolves authoritatively', () => {
  const match = new ShipWarsMatch({ duration: 5 });
  for (let i = 0; i < 180; i++) match.step(1 / 30);
  if(match.phase==='aftermath')finishSinkingAftermath(match);
  assert.equal(match.phase, 'finished');
  assert.ok(['azure', 'coral', 'draw'].includes(match.winner));
  for (const ship of match.ships) for (const key of ['x', 'y', 'heading', 'hp']) assert.ok(Number.isFinite(ship[key]));
});

test('different simulation rates produce the same sailing trajectory within a small integration tolerance', () => {
  const run = rate => {
    const match = new ShipWarsMatch({ bots: false }); const captain = match.join('p', { team: 'azure' });
    captain.local = { x: -4.1, y: .55 }; match.interact('p', 'helm');
    for (let n = 0; n < rate * 5; n++) { match.input('p', { forward: 1, turn: .2 }); match.step(1 / rate); }
    return match.ships[0];
  };
  const a = run(30), b = run(60);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .12);
  assert.ok(Math.abs(a.heading - b.heading) < .03);
});

test('shells ignore the firing team and a third sinking finishes the watch', () => {
  const match = new ShipWarsMatch({ bots: false }), own = match.ships[0], enemy = match.ships[1];
  own.x = 100; own.y = 100; enemy.x = 150; enemy.y = 100;
  match.projectiles.push({ z:1.1, vz:0, id: 'friendly', team: 'azure', x: 95, y: 100, vx: 100, vy: 0, age: 0, ttl: 3, damage: 300 });
  match.step(.1); assert.equal(own.hp, own.maxHp);
  match.score.azure = 2; match.damage(enemy, enemy.hp, 'azure');
  if(match.phase==='aftermath')finishSinkingAftermath(match);
  assert.equal(match.phase, 'finished'); assert.equal(match.winner, 'azure');
});
