import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createShipWarsServer } from '../server.mjs';
import { createOceanScenario, OCEAN_SCENARIO_DEFAULTS } from '../src/ocean-scenarios.mjs';
import { SEA_STATES, OCEAN_EFFECTS, sampleOceanEffects } from '../src/ocean-effects.mjs';
import { shipObjects, createCaravelBlueprint } from '../src/simulation.mjs';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { installCanvas } from './helpers/canvas.mjs';

test('every sea/effect/class combination uses real playable hulls and authoritative station controls', () => {
  for (const seaState of [...Object.keys(SEA_STATES), 'auto']) for (const effect of ['waves', 'vortex', 'both']) for (const classId of ['wooden-boat', 'caravel', 'galleon']) {
    const { match, scenario } = createOceanScenario({ seaState, effect, classId });
    const actor = match.join('tester', { team: 'azure' }), ship = match.ships[0];
    assert.equal(ship.classId, classId); assert.equal(scenario.seaState, seaState);
    assert.ok(createCaravelBlueprint(ship).some(part => part.kind === 'deck') && ship.cannons.length > 0);
    assert.equal(match.bots, false); assert.equal(ship.throttle, 0);
    assert.ok(ship.sails.every(sail => sail.deployment === 0));
    assert.equal(ship.sail, 0);
    const helm = shipObjects(ship).find(object => object.kind === 'helm');
    actor.local = { ...helm.stand }; assert.ok(match.interact('tester', helm.id));
    match.input('tester', { forward: 1 }); match.step(.1); assert.ok(ship.throttle > 0);
    const effects = match.snapshot().oceanEffects;
    assert.equal(Boolean(effects.vortex), effect !== 'waves');
    if (effect === 'vortex') assert.equal(effects.waves.length, 0);
    else assert.equal(effects.seaState, seaState === 'auto' ? 'wavy' : seaState);
    if (effect !== 'waves') assert.ok(Math.hypot(ship.x - OCEAN_EFFECTS.vortex.x, ship.y - OCEAN_EFFECTS.vortex.y) < OCEAN_EFFECTS.vortex.radius);
  }
});

test('invalid scenario values are refused before replacing a match', () => {
  for (const settings of [{ seaState: 'unknown' }, { effect: 'tsunami' }, { classId: 'custom' }, { time: -1 }, { time: Infinity }, { time: '75' }]) {
    assert.throws(() => createOceanScenario(settings), /Invalid ocean scenario/);
  }
  const { match } = createOceanScenario({ seaState: 'auto', time: 82 });
  assert.equal(match.time, 82); assert.ok(match.snapshot().oceanEffects.weather.blend > 0);
});

test('the vortex test camera keeps the ship and eye visible and still allows panning and following', t => {
  const browser = installCanvas(t), { match } = createOceanScenario({ effect: 'both' });
  const actor = match.join('camera'), renderer = new ShipWarsRenderer(browser.makeCanvas(), {}, { useWorker: false, outfitPainter: { draw() {} } });
  t.after(() => renderer.dispose()); renderer.unit = 16; renderer.focusVortex = true;
  const before = match.snapshot(); renderer.update(before, actor.id, 0); renderer.frame(0);
  for (const point of [match.ships[0], OCEAN_EFFECTS.vortex]) {
    const projected = renderer.project(point.x, point.y);
    assert.ok(projected.x > 0 && projected.x < renderer.width && projected.y > 0 && projected.y < renderer.height);
  }
  const x = renderer.camera.x; renderer.pan.x = 5; renderer.cameraReady = false; renderer.frame(16);
  assert.ok(Math.abs(renderer.camera.x - x - 5) < 1e-6);
  assert.deepEqual(match.snapshot(), before, 'framing cannot move the real ship or crew');
  renderer.followPlayer(); assert.equal(renderer.focusVortex, false); assert.equal(renderer.pan.x, 0);
});

test('scenario controls require explicit sandbox hosting, a local host and a session', async () => {
  const ordinary = createShipWarsServer(); const normal = await ordinary.listen(0);
  try {
    const base = `http://127.0.0.1:${normal.port}`;
    const joined = await (await fetch(base + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    assert.equal((await fetch(base + '/api/ocean-scenario', { method: 'POST', headers: { Authorization: `Bearer ${joined.token}`, 'Content-Type': 'application/json' }, body: '{}' })).status, 404);
    assert.equal((await (await fetch(base + '/api/status')).json()).oceanSandbox, false);
  } finally { await ordinary.close(); }
  assert.throws(() => createShipWarsServer({ oceanSandbox: true, authenticate: async () => ({}) }), /guest local sandbox/);
  const app = createShipWarsServer({ oceanSandbox: true });
  await assert.rejects(app.listen(0, '0.0.0.0'), /bind to localhost/);
  const address = await app.listen(0);
  try {
    const base = `http://127.0.0.1:${address.port}`;
    assert.equal((await fetch(base + '/api/ocean-scenario', { method: 'POST', body: '{}' })).status, 401);
    const badHost = await new Promise((resolve, reject) => {
      const req = request(base + '/api/status', { headers: { Host: 'outside.example' } }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end();
    });
    assert.equal(badHost, 403);
    assert.equal((await (await fetch(base + '/api/status')).json()).oceanSandbox, true);
  } finally { await app.close(); }
});

test('HTTP scenario changes preserve crew sessions and publish the selected real ship immediately', async () => {
  const app = createShipWarsServer({ oceanSandbox: true }); const address = await app.listen(0);
  const base = `http://127.0.0.1:${address.port}`;
  const post = (path, data, token) => fetch(base + '/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) });
  try {
    const a = await (await post('session', { team: 'azure', name: 'Ocean tester' })).json();
    const b = await (await post('session', { team: 'coral' })).json();
    assert.deepEqual(a.oceanScenario, OCEAN_SCENARIO_DEFAULTS);
    const result = await post('ocean-scenario', { seaState: 'storm', effect: 'both', classId: 'galleon' }, a.token);
    assert.equal(result.status, 200); const body = await result.json();
    assert.equal(body.state.ships[0].classId, 'galleon'); assert.equal(body.state.oceanEffects.seaState, 'storm');
    assert.equal(body.state.crew.find(c => c.id === a.seatId).name, 'Ocean tester');
    assert.equal(body.state.crew.find(c => c.id === b.seatId).bot, false);
    assert.equal((await post('input', { sequence: 1, input: {} }, b.token)).status, 200);
    const previous = app.match;
    assert.equal((await post('ocean-scenario', { classId: 'invalid' }, a.token)).status, 400);
    assert.equal(app.match, previous);
    assert.equal((await post('restart', {}, a.token)).status, 200);
    assert.equal(app.match.ships[0].classId, 'galleon');
    assert.equal(app.match.snapshot().oceanEffects.seaState, 'storm');
    const field = sampleOceanEffects(app.match.ships[0], app.match.time, app.match.snapshot().oceanEffects);
    assert.ok(Number.isFinite(field.height));
  } finally { await app.close(); }
});
