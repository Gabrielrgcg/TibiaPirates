import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, TUNING, localToWorld } from '../src/simulation.mjs';
import { heroById } from '../src/heroes.mjs';

function fixture(team = 'azure', heroId = 'corsair') {
  const match = new ShipWarsMatch({ bots: false,oceanEffects:{waves:[],vortex:null} }), actor = match.join('p', { team, heroId,heroUnlocks:[heroId] }), ship = match.ships.find(s => s.team === team);
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  ship.heading = 0;
  return { match, actor, ship };
}
function advance(match, seconds, rate = 30) { for (let n = 0; n < Math.round(seconds * rate); n++) match.step(1 / rate); }

test('crew health is authoritative and forged damage/death/impulses are ignored', () => {
  const { match, actor } = fixture();
  assert.ok(match.crew.every(c => c.hp === heroById(c.heroId).hp && c.maxHp === heroById(c.heroId).hp && !c.dead));
  match.input('p', { hp: 9999, dead: true, water: { x: 0, y: 0 }, knockback: { x: 50, y: 50 }, respawnAt: 0 });
  match.step(1 / 30);
  assert.equal(actor.hp, 100); assert.equal(actor.dead, false); assert.equal(actor.water, null); assert.deepEqual(actor.knockback, { x: 0, y: 0 });
});

test('lethal damage releases stations and dead crew cannot move, fire, refit, anchor or switch fleets', () => {
  const { match, actor, ship } = fixture();
  actor.local = { x: 0, y: -1.3 }; assert.ok(match.interact('p', 'port-1'));
  match.damageActor(actor, 45, 'coral'); assert.equal(actor.hp, 55);
  match.damageActor(actor, 70, 'coral'); const before = { ...actor.local };
  assert.equal(actor.dead, true); assert.equal(actor.hp, 0); assert.equal(actor.stationId, null);
  assert.equal(match.interact('p', 'port-1'), false);
  assert.equal(match.refitCommand('p', { action: 'begin' }).ok, false);
  assert.equal(match.anchorCommand('p', 'activate').ok, false);
  assert.equal(match.switchSeat('p', { team: 'coral' }), null);
  assert.equal(match.fireCannon(ship, ship.cannons[1], actor), false);
  match.input('p', { moveX: 1, fire: true, interact: true, walkToX: 4, walkToY: 0 }); match.step(.1);
  assert.deepEqual(actor.local, before); assert.equal(match.projectiles.length, 0);
  match.damageActor(actor, 100, 'coral');
  assert.equal(match.events.filter(e => e.type === 'player-death' && e.actorId === actor.id).length, 1);
});

test('walking off an unguarded deck edge kills immediately and detaches a floating body', () => {
  const { match, actor, ship } = fixture(); actor.local = { x: 5.47, y: 0 };
  match.input('p', { moveX: 1 }); match.step(1 / 30);
  assert.equal(actor.dead, true); assert.equal(actor.hp, 0); assert.equal(actor.deathCause, 'overboard');
  assert.ok(actor.water); assert.equal(actor.water.x, ship.x + actor.local.x);
  const point = { x: actor.water.x, y: actor.water.y }; ship.x += 20; ship.heading += 1.2;
  advance(match, 1);
  assert.equal(actor.water.x, point.x); assert.equal(actor.water.y, point.y, 'the floating body must not follow the ship transform');
});

test('a real cannon impact damages nearby crew, releases the gun and can throw a survivor overboard', () => {
  const { match, actor, ship } = fixture('coral', 'marauder');
  ship.x = 120; ship.y = 100; actor.local = { x: 0, y: -1.75 };
  assert.ok(match.interact('p', 'port-1'));
  const distant = match.crew.find(c => c.team === 'coral' && c !== actor); distant.local = { x: -4.7, y: .9 };
  match.ships[0].x = 100; match.ships[0].y = 100;
  match.projectiles.push({ z:1.1, vz:0, id: 'blast', kind: 'cannon', team: 'azure', x: 120, y: 94, vx: 0, vy: 100, age: 0, ttl: 3, damage: 90 });
  match.step(.1);
  assert.ok(actor.hp > 0 && actor.hp < actor.maxHp); assert.equal(actor.dead, false);
  assert.equal(actor.stationId, null); assert.ok(actor.knockback.y > 0); assert.ok(match.effects.some(e => e.kind === 'explosion'));
  assert.equal(distant.hp, 100);
  advance(match, 1.5);
  assert.equal(actor.dead, true); assert.equal(actor.deathCause, 'overboard'); assert.ok(actor.water);
});

test('blast impulses rotate with the deck and have consistent travel at 30 and 60 Hz', () => {
  const run = rate => {
    const { match, actor, ship } = fixture(); ship.heading = .83; actor.local = { x: .7, y: .7 };
    const point = localToWorld(ship, { x: .7, y: -.5 });
    match.cannonExplosion(point, 'coral');
    assert.ok(Math.abs(actor.knockback.x) < 1e-10); assert.ok(actor.knockback.y > 0);
    advance(match, .1, rate); return actor.local;
  };
  const a = run(30), b = run(60);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .005);
});

test('harpoons do not cause cannon blast damage or knockback', () => {
  const { match, actor, ship } = fixture('coral'); ship.x = 120; ship.y = 100; actor.local = { x: 0, y: -1.25 };
  match.projectiles.push({ z:1.1, vz:0, id: 'rope', kind: 'harpoon', weaponId: 'harpoon-port', team: 'azure', x: 120, y: 94, vx: 0, vy: 100, age: 0, ttl: 3, damage: 15 });
  match.step(.1);
  assert.equal(actor.hp, 100); assert.deepEqual(actor.knockback, { x: 0, y: 0 });
  assert.equal(match.effects.some(e => e.kind === 'explosion'), false);
});

test('ordinary deaths respawn after six seconds with full health and neutral controls', () => {
  const { match, actor } = fixture(); match.damageActor(actor, 100, 'coral');
  advance(match, TUNING.playerRespawnSeconds - .1); assert.equal(actor.dead, true);
  match.input('p', { interact: true, fire: true, moveX: 1 }); advance(match, .1);
  assert.equal(actor.dead, false); assert.equal(actor.hp, 100); assert.equal(actor.water, null);
  assert.equal(actor.input.fire, false); assert.equal(actor.destination, null); assert.equal(actor.stationId, null);
});

test('sinking detaches every crew member, closes refits and keeps bodies afloat until ship redeployment', () => {
  const { match, actor, ship } = fixture();
  match.refitCommand('p', { action: 'begin' });
  const point = localToWorld(ship, actor.local); match.damage(ship, ship.hp, 'coral');
  const crew = match.crew.filter(c => c.team === ship.team);
  assert.ok(crew.every(c => c.dead && c.water && !c.stationId)); assert.equal(ship.refit, null);
  assert.equal(actor.water.x, point.x); assert.equal(actor.water.y, point.y);
  advance(match, 8); assert.ok(crew.every(c => c.dead && c.water));
  assert.ok(match.snapshot().crew.find(c => c.id === actor.id).respawnIn > .9);
  advance(match, 1); assert.equal(ship.phase, 'sailing'); assert.ok(crew.every(c => !c.dead && !c.water && c.hp === heroById(c.heroId).hp && c.maxHp === heroById(c.heroId).hp));
});

test('the final losing ship continues sinking while floating crew remain after the match ends', () => {
  const { match, actor, ship } = fixture(); match.score.coral = 2;
  match.damage(ship, ship.hp, 'coral'); const time = match.time;
  assert.equal(match.phase, 'aftermath'); assert.equal(match.winner, 'coral');
  advance(match, 12);
  assert.equal(match.phase,'finished');
  assert.ok(Math.abs(match.time-time-10)<1e-6, 'the aftermath advances ten seconds before the clock stops'); assert.equal(ship.sinking, TUNING.respawnSeconds);
  assert.equal(ship.phase, 'sinking'); assert.equal(actor.dead, true); assert.ok(actor.water);
  assert.equal(match.score.coral, 3); assert.equal(match.events.filter(e => e.type === 'respawn').length, 0);
});

test('snapshots copy body positions and impulses rather than sharing live physics objects', () => {
  const { match, actor } = fixture(); actor.local = { x: 5.6, y: 0 }; match.step(.1);
  const saved = match.snapshot().crew.find(c => c.id === actor.id), x = saved.water.x;
  actor.water.x += 10; actor.knockback.x = 9;
  assert.equal(saved.water.x, x); assert.equal(saved.knockback.x, 0);
});

test('a timeout defeat sinks the losing boat without adding a score, while a draw sinks neither', () => {
  const { match, actor, ship } = fixture(); match.duration = .1; match.score.coral = 1;
  match.step(.1);
  finishSinkingAftermath(match);assert.equal(match.phase, 'finished'); assert.equal(match.winner, 'coral');
  assert.equal(ship.phase, 'sinking'); assert.equal(actor.dead, true); assert.ok(actor.water); assert.equal(match.score.coral, 1);
  const draw = new ShipWarsMatch({ bots: false, duration: .1 }); draw.step(.1);
  assert.equal(draw.winner, 'draw'); assert.ok(draw.ships.every(s => s.phase === 'sailing'));
});

test('a full bot battle under a cannon barrage stays finite through deaths, respawns and the final sinking', () => {
  const match = new ShipWarsMatch(), counts = { deaths: 0, respawns: 0 }; let lastEvent = 0;
  match.score.coral = 1;
  for (let tick = 0; tick < (match.duration + 10) * 30; tick++) {
    if (tick % 600 === 60 && match.phase === 'live') {
      const victim = match.crew.find(c => !c.dead), ship = match.ships.find(s => s.team === victim?.team);
      if (victim) match.cannonExplosion(localToWorld(ship, { x: victim.local.x, y: victim.local.y + .1 }), victim.team === 'azure' ? 'coral' : 'azure');
    }
    match.step(1 / 30);
    for (const event of match.events) if (event.id > lastEvent) {
      if (event.type === 'player-death') counts.deaths++;
      if (event.type === 'player-respawn') counts.respawns++;
      lastEvent = event.id;
    }
    for (const actor of match.crew) {
      assert.ok(Number.isFinite(actor.local.x) && Number.isFinite(actor.local.y));
      assert.ok(actor.hp >= 0 && actor.hp <= actor.maxHp);
      if (actor.water) assert.ok([actor.water.x, actor.water.y, actor.water.vx, actor.water.vy].every(Number.isFinite));
    }
  }
  assert.equal(match.phase, 'finished'); assert.ok(counts.deaths > 0); assert.ok(counts.respawns > 0);
  assert.equal(match.projectiles.length, 0); assert.equal(match.tethers.length, 0);
});
