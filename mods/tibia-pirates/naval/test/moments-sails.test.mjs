import {muzzlePosition} from '../src/weapon-ballistics.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoad, addForceAtPoint, pointVelocity, integrateLoad } from '../src/rigid-body.mjs';
import { sailAppearance } from '../src/sail-rigging.mjs';
import { ShipWarsMatch, shipObjects, localToWorld } from '../src/simulation.mjs';

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const calm = match => { match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } }); };
function fixture() {
  const match = new ShipWarsMatch({ bots: false }); calm(match);
  const actor = match.join('p', { team: 'azure' }), ship = match.ships[0];
  ship.x = 200; ship.y = 200; ship.heading = 0; match.ships[1].x = 230; match.ships[1].y = 200; match.ships[1].heading = 0;
  return { match, actor, ship };
}
function operate(f, id = 'rigging-a', playerId = 'p') {
  const actor = f.match.crew.find(c => c.playerId === playerId), object = shipObjects(f.ship).find(o => o.id === id);
  actor.local = { ...object.stand }; assert.ok(f.match.interact(playerId, id));
}
function advance(match, seconds, rate = 30) { for (let n = 0; n < Math.round(seconds * rate); n++) match.step(1 / rate); }

test('forces sum about the centre of mass, including cancellation and different body inertias', () => {
  const body = { x: 10, y: 20, heading: Math.PI / 2, centerOfMass: { x: 2, y: 0 }, mass: 10, inertia: 20, vx: 0, vy: 0, turnRate: 0 };
  const load = createLoad();
  addForceAtPoint(load, body, { x: 10, y: 0 }, { x: 10, y: 22 }); near(load.torque, 0);
  addForceAtPoint(load, body, { x: 0, y: 5 }, { x: 12, y: 22 }); near(load.torque, 10);
  addForceAtPoint(load, body, { x: 0, y: 5 }, { x: 8, y: 22 }); near(load.torque, 0);
  addForceAtPoint(load, body, { x: 0, y: 5 }, { x: 12, y: 22 });
  integrateLoad(body, load, .5); near(body.vx, .5); near(body.vy, .75); near(body.turnRate, .25);
  const marine = { ...body, inertia: 5, turnRate: 0 }; integrateLoad(marine, load, .5); near(marine.turnRate, 1);
});

test('point velocity includes rotation around the centre of mass', () => {
  const v = pointVelocity({ x: 1, y: 2, heading: 0, vx: 3, vy: 4, turnRate: 2 }, { x: 4, y: 7 });
  assert.deepEqual(v, { x: -7, y: 10 });
});

test('two people independently change their own sail area and trim', () => {
  const f = fixture(); f.match.join('q', { team: 'azure' }); operate(f); operate(f, 'rigging', 'q');
  f.match.input('p', { sails: -1, trim: 1 }); f.match.input('q', { sails: 1, trim: -1 }); f.match.step(.1);
  near(f.ship.sails[0].deployment, .705); near(f.ship.sails[1].deployment, .795);
  near(f.ship.sails[0].trim, .08); near(f.ship.sails[1].trim, -.08);
});

test('a brief fold press survives key-up, folds only its mast and restores the previous opening', () => {
  const f = fixture(); operate(f); const before = f.ship.sails[0].deployment;
  f.match.input('p', { toggleSail: true }); f.match.input('p', {}); f.match.step(1 / 30);
  assert.equal(f.ship.sails[0].deployment, 0); assert.equal(f.ship.sails[1].deployment, .75);
  f.match.input('p', { autoTrim: true }); f.match.step(.1); assert.equal(f.ship.sails[0].deployment, 0);
  f.match.input('p', { toggleSail: true }); f.match.step(1 / 30); near(f.ship.sails[0].deployment, before);
  f.match.step(1 / 30); near(f.ship.sails[0].deployment, before);
});

test('fold commands require the same occupied nearby mast and cannot target a remote sail', () => {
  const f = fixture(); f.match.input('p', { toggleSail: true, stationId: 'rigging' }); f.match.step(.1);
  assert.ok(f.ship.sails.every(s => s.deployment === .75));
  f.match.input('p', {}); operate(f); f.match.input('p', { toggleSail: true }); f.match.interact('p');
  operate(f, 'rigging'); f.match.step(.1); assert.ok(f.ship.sails.every(s => s.deployment === .75));
  f.match.input('p', {}); f.match.input('p', { toggleSail: true }); f.actor.local = { x: -5, y: -1 }; f.match.step(.1);
  assert.ok(f.ship.sails.every(s => s.deployment === .75));
});

test('folded sails survive leaving, bot takeover and refit; snapshots do not share their state', () => {
  const f = fixture(); operate(f, 'rigging'); f.match.input('p', { toggleSail: true }); f.match.step(.1);
  f.match.interact('p'); f.match.bots = true; advance(f.match, 2); assert.equal(f.ship.sails[1].deployment, 0);
  f.match.bots = false; const before = structuredClone(f.ship.sails);
  assert.ok(f.match.refitCommand('p', { action: 'begin' }).ok); assert.ok(f.ship.sails.every(s => s.deployment === 0));
  assert.ok(f.match.refitCommand('p', { action: 'cancel' }).ok); assert.deepEqual(f.ship.sails, before);
  const copy = f.match.snapshot(); copy.ships[0].sails[0].trim = 99; copy.ships[0].centerOfMass.x = 99;
  assert.notEqual(f.ship.sails[0].trim, 99); assert.equal(f.ship.centerOfMass.x, 0);
});

test('each sail uses its own trim and the correct short or tall folded model', () => {
  const f = fixture(); f.ship.sails[0].deployment = 0; f.ship.sails[1].trim = .4;
  assert.deepEqual(sailAppearance(f.ship, 'rigging-a'), { kind: 'mast-short-folded', trim: 0 });
  assert.deepEqual(sailAppearance(f.ship, 'rigging'), { kind: 'lateen-tall', trim: .4 });
  f.ship.sails[1].deployment = 0; assert.equal(sailAppearance(f.ship, 'rigging').kind, 'construction-lateen-tall-folded');
});

test('death discards a queued fold and ship redeployment restores independent initial sails', () => {
  const f = fixture(); operate(f); f.match.input('p', { toggleSail: true }); f.match.killActor(f.actor, 'test');
  f.match.step(.1); assert.equal(f.ship.sails[0].deployment, .75);
  f.ship.sails[0].deployment = 0; f.ship.sails[1].trim = 1;
  f.match.damage(f.ship, f.ship.maxHp, 'coral'); advance(f.match, 9.1);
  assert.equal(f.ship.phase, 'sailing');
  assert.deepEqual(f.ship.sails.map(s => [s.deployment, s.trim]), [[.75, 0], [.75, 0]]);
});

test('wind at one open sail produces rotation of the appropriate sign; folded sails produce no force', () => {
  for (const [open, sign] of [[0, -1], [1, 1], [null, 0]]) {
    const f = fixture(); f.match.environment.sample = () => ({ wind: { x: 0, y: 8 }, current: { x: 0, y: 0 } });
    for (const [n, s] of f.ship.sails.entries()) s.deployment = n === open ? 1 : 0;
    advance(f.match, .5);
    if (sign) { assert.ok(f.ship.turnRate * sign > .001); assert.ok(f.ship.vy > 0); }
    else { near(f.ship.turnRate, 0); near(f.ship.vy, 0); }
  }
});

test('wind pressure uses rotational velocity at the mast', () => {
  const f = fixture(); f.ship.turnRate = .5; f.ship.sails[1].deployment = 0;
  const load = createLoad(); f.match.addSailForces(f.ship, load);
  assert.ok(load.y > 0); assert.ok(load.torque < 0);
});

test('balanced sail moments cancel and anchor torque enters the accumulator exactly once', () => {
  const f = fixture(); f.match.environment.sample = () => ({ wind: { x: 0, y: 8 }, current: { x: 0, y: 0 } });
  const load = createLoad(); f.match.addSailForces(f.ship, load); near(load.torque, 0); assert.ok(load.y > 0);
  for (const sail of f.ship.sails) sail.deployment = 0;
  let calls = 0; f.match.anchors.step = () => { calls++; f.match.anchors.torques.set(f.ship.id, 165); };
  f.match.step(1 / 120); assert.equal(calls, 1); near(f.ship.turnRate, 165 / 1650 / 120);
});

test('a missing rudder prevents steering input but permits wind torque', () => {
  const f = fixture(); operate(f, 'helm'); f.ship.fittings.rudder = null; f.ship.sails[1].deployment = 0;
  f.match.environment.sample = () => ({ wind: { x: 0, y: 8 }, current: { x: 0, y: 0 } });
  f.match.input('p', { turn: 1 }); f.match.step(.1); assert.ok(f.ship.turnRate < 0);
});

test('taut harpoon cables apply equal opposite forces and moments at both attachments', () => {
  const f = fixture(), target = f.match.ships[1];
  f.match.tethers.push({ id: 'rope', team: 'azure', weaponId: 'harpoon-port', targetId: target.id, anchor: { x: 0, y: 2 }, length: 15 });
  const loads = new Map(f.match.ships.map(s => [s.id, createLoad()])); f.match.stepTethers(1 / 120, loads);
  const a = loads.get(f.ship.id), b = loads.get(target.id); near(a.x + b.x, 0); near(a.y + b.y, 0);
  assert.ok(a.torque > 0); assert.ok(b.torque > 0);
  advance(f.match, .2); assert.ok(f.ship.turnRate > 0); assert.ok(target.turnRate > 0);
  operate(f, 'harpoon-port'); f.match.input('p', { cut: true }); f.match.step(1 / 30); assert.equal(f.match.tethers.length, 0);
});

test('slack cable contributes neither force nor moment', () => {
  const f = fixture(); f.match.tethers.push({ team: 'azure', weaponId: 'harpoon-port', targetId: 'coral', anchor: { x: 0, y: 2 }, length: 40 });
  const loads = new Map(f.match.ships.map(s => [s.id, createLoad()])); f.match.stepTethers(1 / 120, loads);
  for (const load of loads.values()) assert.deepEqual(load, createLoad());
});

test('a harpoon starts with the actual attachment-to-impact length', () => {
  const f = fixture(), target = f.match.ships[1]; target.x = 215;
  f.match.projectiles.push({ z:1.1, vz:0, id: 'hit', kind: 'harpoon', team: 'azure', weaponId: 'harpoon-port', x: 207, y: 201, vx: 40, vy: 0, age: 0, ttl: 1, damage: 0 });
  f.match.step(.1); assert.equal(f.match.tethers.length, 1);
  const t = f.match.tethers[0], weapon=f.ship.harpoons.find(w=>w.id===t.weaponId);
  const heading=f.ship.heading+(weapon.rotation??(weapon.side==='port'?-1:1)*Math.PI/4)+(weapon.yaw??0);
  const a=muzzlePosition(f.ship,weapon,heading,weapon.pitch??0),b=localToWorld(target,t.anchor);
  near(t.length, Math.hypot(b.x - a.x, b.y - a.y));
});

test('combined cable and sail motion converges at 30 and 60 Hz', () => {
  const run = rate => {
    const f = fixture(); f.match.environment.sample = () => ({ wind: { x: 1, y: 7 }, current: { x: .1, y: -.05 } });
    f.ship.sails[1].deployment = 0;
    f.match.tethers.push({ team: 'azure', weaponId: 'harpoon-port', targetId: 'coral', anchor: { x: 0, y: 2 }, length: 23 });
    advance(f.match, 3, rate); return f.ship;
  };
  const a = run(30), b = run(60); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .02); near(a.heading, b.heading, .005);
});
