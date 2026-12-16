import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ShipWarsMatch, localToWorld, worldToLocal, TUNING } from '../src/simulation.mjs';
import { hullContact } from '../src/ship-collision.mjs';
import { sinkingVisual } from '../src/combat-visuals.mjs';
import { rotateWreckPoint, SinkingTimeline } from '../src/sinking.mjs';
import { compileWreckGeometry, wreckPlacement } from '../src/wreck-geometry.mjs';
import { compileShipSurfaces } from '../src/renderer.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { seabedLevel } from '../src/ship-hardware.mjs';

const models = JSON.parse(readFileSync(new URL('../assets/models.json', import.meta.url)));
const compiled = compileShipSurfaces(models);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('sinking interpolates received samples after the match clock stops and never runs ahead of a paused server', () => {
  const timeline = new SinkingTimeline(), ship = { id: 'azure', phase: 'sinking', sinking: 1, hardwareRevision: 0, lastDamage: 10 };
  timeline.push(ship, 1000); ship.sinking += 1 / 30; timeline.push(ship, 1000 + 1000 / 30);
  near(timeline.sample(ship, 1050), 1 + 1 / 60);
  near(timeline.sample(ship, 10000), ship.sinking);
  ship.phase = 'sailing'; timeline.push(ship, 10100); assert.equal(timeline.frames.size, 0);
  ship.phase = 'sinking'; ship.sinking = 0; timeline.push(ship, 10200); near(timeline.sample(ship, 10210), 0);
});

test('the fatal swept hit records its hull-local position, not the previous blast or the ship centre', () => {
  const match = new ShipWarsMatch({ bots: false }), ship = match.ships[1];
  ship.x = 120; ship.y = 100; ship.heading = 0; ship.hp = 20;
  match.integrateFleet = () => {};
  match.ships[0].x = 80; match.ships[0].y = 80;
  match.projectiles.push({ z:1.1, vz:0, id: 'fatal', team: 'azure', x: 108, y: 101.5, vx: 100, vy: 0, age: 0, ttl: 3, damage: 30 });
  match.step(.1);
  assert.equal(ship.phase, 'sinking');
  near(ship.loss.impact.x, -6.15919921875); near(ship.loss.impact.y, 1.5);
  assert.equal(ship.loss.seabed, seabedLevel(ship, match.map.seed));
  const snapshot = match.snapshot().ships[1]; snapshot.loss.impact.x = 99;
  assert.notEqual(ship.loss.impact.x, 99);
});

test('fatal impacts pull down the struck quadrant and lift the opposite side for every class and heading', () => {
  for (const classId of ['wooden-boat', 'caravel', 'galleon']) for (const heading of [0, .71, 2.2]) for (const x of [-3, 3]) for (const y of [-2, 2]) {
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout: defaultLayout(classId) } } });
    const ship = match.ships[0]; ship.heading = heading;
    const point = { x, y, z: .6 }; match.damage(ship, ship.hp, 'coral', localToWorld(ship, point));
    ship.sinking = 1.3;
    const pose = sinkingVisual(ship), hit = rotateWreckPoint(point, pose), opposite = rotateWreckPoint({ x: -x, y: -y, z: .6 }, pose);
    assert.ok(hit.z + pose.sink < .6, 'the fatal hit goes under first');
    assert.ok(opposite.z + pose.sink > .6, 'the opposite side rises');
    assert.ok(Math.abs(pose.pitch) > .01 && Math.abs(pose.roll) > .01);
    assert.equal(pose.scale, 1, 'the whole model keeps its physical size');
  }
});

test('the wreck rotation is rigid, continuous and settles all class assemblies on the actual seabed', () => {
  for (const classId of ['wooden-boat', 'caravel', 'galleon']) {
    const match = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout: defaultLayout(classId) } } });
    const ship = match.ships[0]; match.damage(ship, ship.hp, 'coral', localToWorld(ship, { x: 4, y: -2 }));
    const geometry = compileWreckGeometry(ship, compiled);
    assert.ok(geometry.vertices.length > 10000);
    let previous = null;
    for (let time = 0; time <= TUNING.respawnSeconds; time += .05) {
      ship.sinking = time; const pose = sinkingVisual(ship), placement = wreckPlacement(geometry, ship, pose, match.map.seed);
      const a = rotateWreckPoint({ x: 4, y: 2, z: 1 }, pose), b = rotateWreckPoint({ x: -3, y: 1, z: 5 }, pose);
      near(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), Math.sqrt(66));
      assert.ok(placement.clearance >= -1e-5, 'no geometry passes through the seabed');
      if (previous) assert.ok(Math.abs(placement.z - previous.z) < .5, 'descent has no snapping');
      previous = placement;
    }
    ship.sinking = TUNING.respawnSeconds;
    const terminal = wreckPlacement(geometry, ship, sinkingVisual(ship), match.map.seed);
    near(terminal.clearance, 0);
    assert.ok(terminal.z < -2, 'the ship physically descends underwater');
    assert.equal(sinkingVisual(ship).scale, 1);
  }
});

test('redeployment clears fatal-hit metadata and a final defeat reaches the same terminal wreck pose', () => {
  const match = new ShipWarsMatch({ bots: false }), ship = match.ships[0];
  match.damage(ship, ship.hp, 'coral', localToWorld(ship, { x: -3, y: 2 }));
  match.stepSinking(ship, TUNING.respawnSeconds);
  assert.equal(ship.phase, 'sailing'); assert.equal(ship.loss, null);
  match.score.coral = 2; match.damage(ship, ship.hp, 'coral');
  for (let n = 0; n < 110; n++) match.step(.1);
  assert.equal(match.phase, 'finished'); assert.equal(ship.sinking, TUNING.respawnSeconds);
  assert.ok(Number.isFinite(sinkingVisual(ship).roll));
});

test('ramming uses the hull contact as the fatal breach and invalid or friendly hits cannot replace it', () => {
  const match = new ShipWarsMatch({ bots: false }), [a,b] = match.ships;
  a.x = 100; a.y = 100; a.heading = 0; a.vx = 8; a.hp = 1;
  b.x = 111; b.y = 100; b.heading = 0; b.vx = -8;
  match.damage(a, Infinity, 'coral', { x: 999, y: 999 });
  match.damage(a, 100, 'azure', { x: 999, y: 999 });
  assert.equal(a.lastImpact, null); const impact = hullContact(a,b).point; match.resolveShipCollision();
  assert.equal(a.phase, 'sinking'); assert.ok(a.loss.impact.x > 5);
  near(a.loss.impact.x, worldToLocal(a, impact).x); near(a.loss.impact.y, worldToLocal(a, impact).y);
  const loss = structuredClone(a.loss); match.damage(a, 100, 'coral', { x: -999, y: -999 });
  assert.deepEqual(a.loss, loss);
});

test('the assembled mesh retains folded sails, equipped appearances and v2 cylinders without changing source recipes', () => {
  const match = new ShipWarsMatch({ bots: false }), ship = match.ships[0]; ship.sails[0].deployment = 0;
  const before = JSON.stringify(models), folded = compileWreckGeometry(ship, compiled);
  assert.ok(folded.kinds.includes('mast-short-folded')); assert.ok(!folded.kinds.includes('mast-short-open'));
  assert.ok(folded.kinds.includes('cannon-small')); assert.ok(folded.kinds.includes('anchor-body'));
  assert.equal(JSON.stringify(models), before);
  const cylinder = { kind: 'Cylinder', x: 0, y: 0, z: 1, sx: 32, sy: 32, sz: 32, rx: 0, ry: 0, rz: 0, color: 0xffffffff };
  const altered = new Map(compiled), source = compiled.get('cannon-small').model;
  altered.set('cannon-small', { model: { ...source, scene: { version: 2, parts: [cylinder] } } });
  const result = compileWreckGeometry(ship, altered);
  assert.ok(result.vertices.every(Number.isFinite));
});
