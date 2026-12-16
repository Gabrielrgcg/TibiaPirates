import test from 'node:test';
import assert from 'node:assert/strict';
import { OCEAN_EFFECTS, SEA_STATES, OceanEnvironment, oceanStateLabel, sampleOceanEffects, warpOceanPoint } from '../src/ocean-effects.mjs';
import { FluidEnvironment } from '../vendor/tibiacraft/fluid-physics.mjs';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { FishingExpedition } from '../../fishing/src/simulation.mjs';
import { FishingCompetition } from '../../fishing/src/competition.mjs';
import {makeCable} from '../../fishing/src/cables.mjs';

const vortexOnly = { waves: [], vortex: OCEAN_EFFECTS.vortex };
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test('the vortex pulls inward, circulates, and stays finite at its centre and boundary', () => {
  const v = OCEAN_EFFECTS.vortex;
  for (const radius of [0, .00001, 1, 20, 60, v.radius, v.radius + 1]) {
    const sample = sampleOceanEffects({ x: v.x + radius, y: v.y }, 15, vortexOnly);
    assert.ok(Object.values(sample.current).every(Number.isFinite));
    assert.ok(Math.hypot(sample.current.x, sample.current.y) <= v.pull + v.swirl);
    if (radius > 0 && radius < v.radius) { assert.ok(sample.current.x < 0); assert.ok(sample.current.y > 0); }
    else { near(sample.current.x, 0); near(sample.current.y, 0); }
  }
  const edge = sampleOceanEffects({ x: v.x + v.radius - .001, y: v.y }, 0, vortexOnly);
  assert.ok(Math.hypot(edge.current.x, edge.current.y) < 1e-6);
});

test('waves travel on simulation time; pause, replay and camera changes cannot alter them', () => {
  const effects = { waves: [OCEAN_EFFECTS.waves[0]], vortex: null }, wave = effects.waves[0];
  const point = { x: 250, y: 200 }, time = 5, dt = 2;
  const first = sampleOceanEffects(point, time, effects);
  const travelled = { x: point.x + Math.cos(wave.direction) * wave.speed * dt, y: point.y + Math.sin(wave.direction) * wave.speed * dt };
  near(first.height, sampleOceanEffects(travelled, time + dt, effects).height);
  assert.deepEqual(first, sampleOceanEffects(point, time, effects));
  assert.notDeepEqual(first, sampleOceanEffects(point, time + dt, effects));
  assert.deepEqual(warpOceanPoint(point, time, effects), warpOceanPoint(point, time, effects));
});

test('surface warping is identity outside the vortex, deforms its interior, and is finite at the eye', () => {
  const v = OCEAN_EFFECTS.vortex, outside = { x: v.x + v.radius + 1, y: v.y };
  assert.deepEqual(warpOceanPoint(outside, 10, vortexOnly), outside);
  for (const point of [{ x: v.x, y: v.y }, { x: v.x + 40, y: v.y }]) {
    const warped = warpOceanPoint(point, 10, vortexOnly);
    assert.ok(Number.isFinite(warped.x) && Number.isFinite(warped.y));
    if (point.x !== v.x) assert.notDeepEqual(warped, point);
  }
});

test('the shared environment adds effects to the existing wind and current without mutating settings', () => {
  const environment = new OceanEnvironment(860,{waves:OCEAN_EFFECTS.waves,vortex:OCEAN_EFFECTS.vortex}), base = new FluidEnvironment(860), point = { x: 540, y: 330 };
  environment.advance(7); base.advance(7);
  const fluid = base.sample(point), effect = sampleOceanEffects(point, 7, environment.effects), actual = environment.sample(point);
  assert.deepEqual(actual.wind, fluid.wind);
  assert.deepEqual(actual.ambientCurrent, fluid.current);
  near(actual.current.x, fluid.current.x + effect.current.x); near(actual.current.y, fluid.current.y + effect.current.y);
  assert.deepEqual(environment.effects, {waves:OCEAN_EFFECTS.waves,vortex:OCEAN_EFFECTS.vortex});
});

test('naval and fishing snapshots publish their authoritative effects without exposing mutable settings', () => {
  for (const world of [new ShipWarsMatch({ bots: false }), new FishingExpedition({ bots: false }),new FishingCompetition()]) {
    const before=structuredClone(world.environment.effectsAt()),snapshot=world.snapshot();
    assert.deepEqual(snapshot.oceanEffects,before);
    snapshot.oceanEffects.waves.push({amplitude:999});snapshot.oceanEffects.vortexSpawn={chance:999};snapshot.oceanEffects.seaState='forged';
    assert.deepEqual(world.environment.effectsAt(),before);
  }
});

test('the vortex moves an unpowered hull inward at both 30 and 60 Hz', () => {
  const run = rate => {
    const world = new ShipWarsMatch({ bots: false }), ship = world.ships[0], v = OCEAN_EFFECTS.vortex;
    ship.x = v.x + 30; ship.y = v.y; ship.heading = 0; ship.throttle = 0;
    ship.sails.forEach(sail => { sail.deployment = 0; });
    world.ships[1].x = 200;
    world.environment.sample = point => ({ wind: { x: 0, y: 0 }, current: sampleOceanEffects(point, world.time, vortexOnly).current });
    for (let n = 0; n < rate * 4; n++) world.step(1 / rate);
    assert.ok(Math.hypot(ship.x - v.x, ship.y - v.y) < 30);
    assert.ok(ship.y > v.y);
    return ship;
  };
  const a = run(30), b = run(60);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .06);
});

test('floating crew and secured Deepwater bodies follow the same inward circulating water', () => {
  const v = OCEAN_EFFECTS.vortex, world = new ShipWarsMatch({ bots: false }), actor = world.join('drifter');
  const ship = world.ships.find(s => s.team === actor.team); ship.x = v.x + 30; ship.y = v.y;
  world.overboard(actor, ship, 'test');
  Object.assign(actor.water, { x: v.x + 30, y: v.y, vx: 0, vy: 0 });
  world.environment.sample = point => ({ current: sampleOceanEffects(point, 0, vortexOnly).current });
  for (let n = 0; n < 30; n++) world.stepBodies(1 / 30, false);
  assert.ok(actor.water.x < v.x + 30 && actor.water.y > v.y);

  const fishing = new FishingExpedition({ bots: false }), body = fishing.creatures[0];
  fishing.creatures = [body]; Object.assign(body, { state: 'secured', x: v.x + 30, y: v.y, vx: 0, vy: 0 });
  const towShip=fishing.ships[0];towShip.x=v.x+34;towShip.y=v.y;body.stamina=0;
  const tow=makeCable('retained-tow',towShip,body,{x:0,y:0},body,'rope',null);tow.tow=true;tow.length+=5;fishing.cables=[tow];
  fishing.environment.sample = point => ({ wind: { x: 0, y: 0 }, current: sampleOceanEffects(point, 0, vortexOnly).current });
  for (let n = 0; n < 120; n++) fishing.integrateFleet(1 / 120, new Map());
  assert.ok(body.x < v.x + 30 && body.y > v.y);
});

test('client input cannot relocate or strengthen the ocean effects', () => {
  const world = new ShipWarsMatch({ bots: false }); world.join('p');
  world.input('p', { oceanEffects: { vortex: { x: 0, y: 0, pull: 9999 } }, current: { x: 999, y: 999 } });
  world.step(1 / 30);
  assert.deepEqual(world.environment.effects, OCEAN_EFFECTS);
});

test('a host can disable effects without changing the seeded fluid field', () => {
  const world = new ShipWarsMatch({ oceanEffects: { waves: [], vortex: null } }), base = new FluidEnvironment(860);
  const point = { x: 540, y: 330 }, sample = world.environment.sample(point);
  assert.deepEqual(sample.current, base.sample(point).current);
  assert.deepEqual(world.snapshot().oceanEffects, { waves: [], vortex: null });
});

test('waves change surface height without adding any horizontal water velocity', () => {
  const effects = { waves: OCEAN_EFFECTS.waves, vortex: null }, point = { x: 350, y: 250 };
  const heights = [];
  for (let time = 0; time <= 20; time += .5) {
    const sample = sampleOceanEffects(point, time, effects);
    assert.deepEqual(sample.current, { x: 0, y: 0 }); heights.push(sample.height);
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) > .5);
  const world = new ShipWarsMatch({ bots: false }), ship = world.ships[0];
  ship.x = point.x; ship.y = point.y; ship.throttle = 0; ship.sails.forEach(s => { s.deployment = 0; });
  world.environment.sample = p => ({ wind: { x: 0, y: 0 }, current: sampleOceanEffects(p, world.time, effects).current });
  for (let n = 0; n < 150; n++) world.step(1 / 30);
  near(ship.x, point.x); near(ship.y, point.y); near(ship.vx, 0); near(ship.vy, 0);
});

test('sea states range from flat calm water to storm and long big-wave swells', () => {
  for (const name of ['calm', 'rippled', 'wavy', 'rough', 'storm', 'big-waves']) {
    const environment = new OceanEnvironment(860, { ...OCEAN_EFFECTS, seaState: name, vortex: null });
    const effects = environment.effectsAt();
    assert.equal(effects.seaState, name); assert.equal(effects.weather.automatic, false);
    assert.deepEqual(effects.waves, SEA_STATES[name].waves);
    assert.deepEqual(sampleOceanEffects({ x: 350, y: 250 }, 4, effects).current, { x: 0, y: 0 });
  }
  assert.equal(SEA_STATES.calm.waves.length, 0);
  const amplitude = name => SEA_STATES[name].waves.reduce((sum, wave) => sum + wave.amplitude, 0);
  assert.ok(amplitude('rippled') < amplitude('wavy'));
  assert.ok(amplitude('wavy') < amplitude('rough'));
  assert.ok(amplitude('rough') < amplitude('storm'));
  assert.ok(amplitude('storm') < amplitude('big-waves'));
});

test('automatic weather changes gradually on simulation time and replays deterministically', () => {
  const environment = new OceanEnvironment(860), point = { x: 350, y: 250 };
  assert.equal(environment.effectsAt().seaState, 'wavy');
  environment.advance(82);
  const middle = environment.effectsAt();
  assert.equal(middle.weather.next, 'rough');
  assert.ok(middle.weather.blend > 0 && middle.weather.blend < 1);
  assert.deepEqual(environment.effectsAt(), middle, 'pausing cannot advance weather');
  const replay = new OceanEnvironment(860); replay.advance(82); assert.deepEqual(replay.effectsAt(), middle);
  const height = time => {
    const ocean = new OceanEnvironment(860); ocean.advance(time);
    return sampleOceanEffects(point, time, ocean.effectsAt()).height;
  };
  for (const boundary of [75, 90, 165, 180]) assert.ok(Math.abs(height(boundary - 1e-5) - height(boundary + 1e-5)) < 1e-3);
  environment.advance(8); assert.equal(environment.effectsAt().seaState, 'rough');
  assert.equal(environment.effectsAt().weather.automatic, true);
});

test('sea-state selection changes waves without changing wind or ambient current', () => {
  const point = { x: 350, y: 250 }, base = new FluidEnvironment(860); base.advance(123);
  for (const name of Object.keys(SEA_STATES)) {
    const ocean = new OceanEnvironment(860, { ...OCEAN_EFFECTS, seaState: name, vortex: null }); ocean.advance(123);
    const sample = ocean.sample(point), original = base.sample(point);
    assert.deepEqual(sample.wind, original.wind); assert.deepEqual(sample.current, original.current);
  }
});

test('naval battles honour fixed swells while both fishing hosts publish calm weather', () => {
  const settings = { ...OCEAN_EFFECTS, seaState: 'big-waves', vortex: null };
  for (const [world,expected] of [[new ShipWarsMatch({ oceanEffects: settings }),'big-waves'],[new FishingExpedition({ oceanEffects: settings }),'calm'],[new FishingCompetition({ oceanEffects: settings }),'calm']]) {
    const snapshot = world.snapshot();
    assert.equal(snapshot.oceanEffects.seaState,expected);
    assert.deepEqual(snapshot.oceanEffects.waves,SEA_STATES[expected].waves);
    assert.equal(oceanStateLabel(snapshot.oceanEffects),SEA_STATES[expected].label);
  }
  const ocean = new OceanEnvironment(860); ocean.advance(82);
  assert.equal(oceanStateLabel(ocean.effectsAt()), 'Wavy → Rough');
  assert.throws(() => new OceanEnvironment(860, { ...OCEAN_EFFECTS, seaState: 'unknown' }), /Unknown sea state/);
});
