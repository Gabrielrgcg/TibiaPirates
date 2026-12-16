import test from 'node:test';
import assert from 'node:assert/strict';
import { createShipWarsServer } from '../server.mjs';
import { shipObjects } from '../src/simulation.mjs';

test('real HTTP clients join opposing ships; commands require a session and increasing sequence', async () => {
  const app = createShipWarsServer({ matchOptions: { bots: false } });
  const address = await app.listen(0), base = `http://127.0.0.1:${address.port}`;
  const post = (path, data, token) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) });
  try {
    const a = await (await post('/api/session', { team: 'azure', name: '<Captain>' })).json();
    const b = await (await post('/api/session', { team: 'coral' })).json();
    assert.equal(a.team, 'azure'); assert.equal(b.team, 'coral');
    assert.equal((await post('/api/input', { input: { hp: 999 } })).status, 401);
    assert.equal((await post('/api/input', { sequence: 1, input: { forward: 1 } }, a.token)).status, 200);
    app.match.step(1 / 30);
    assert.equal(app.match.snapshot().crew.find(c => c.id === a.seatId).acknowledgedInput.sequence, 1);
    assert.equal((await post('/api/input', { sequence: 1, input: {} }, a.token)).status, 409);
    const changedFleet = await post('/api/seat', { team: 'coral', role: 'helm' }, a.token);
    assert.equal(changedFleet.status, 200);
    assert.equal((await changedFleet.json()).team, 'coral');
    assert.equal(app.match.crew.find(c => c.playerId === a.token).stationId, null);
    assert.equal((await post('/api/seat', { role: 'engineer' }, a.token)).status, 200);
    assert.equal((await fetch(base + '/api/events?session=' + a.token)).status, 401, 'a session in the query string is refused');
    const events = await fetch(base + '/api/events', { headers: { Authorization: 'Bearer ' + a.token } });
    const reader = events.body.getReader(), first = await reader.read();
    const message = new TextDecoder().decode(first.value);
    assert.match(message, /event: snapshot/); assert.match(message, /"mode":"ship-wars"/);
    assert.ok(!message.includes(a.token)); await reader.cancel();
    assert.equal((await fetch(base + '/', { headers: { Origin: 'https://unrelated.example' } })).status, 403);
  } finally { await app.close(); }
});

test('HTTP fittings commit a steering pair and anchor commands require physical operation', async () => {
  const app = createShipWarsServer({ matchOptions: { bots: false } });
  const address = await app.listen(0), base = `http://127.0.0.1:${address.port}`;
  const post = (path, data, token) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) });
  try {
    const a = await (await post('/api/session', { team: 'azure' })).json();
    const b = await (await post('/api/session', { team: 'azure' })).json();
    const ship = app.match.ships[0], before = structuredClone(ship.fittings);
    app.match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
    assert.equal((await post('/api/fittings', { action: 'begin' })).status, 401);
    assert.equal((await post('/api/fittings', { action: 'begin' }, a.token)).status, 200);
    assert.equal((await post('/api/fittings', { action: 'begin' }, b.token)).status, 409);
    await post('/api/fittings', { action: 'select', kind: 'wheel' }, a.token);
    const wheel = await (await post('/api/fittings', { action: 'place', x: -4.7, y: .2 }, a.token)).json();
    assert.equal(wheel.refit.stage, 'rudder'); assert.deepEqual(ship.fittings, before);
    assert.equal((await post('/api/fittings', { action: 'finish' }, a.token)).status, 409);
    assert.equal((await post('/api/fittings', { action: 'place', x: 0, y: 0 }, a.token)).status, 409);
    assert.equal((await post('/api/fittings', { action: 'place', x: -6.6, y: .2 }, b.token)).status, 409);
    const rudder = await (await post('/api/fittings', { action: 'place', x: -6.6, y: .2 }, a.token)).json();
    assert.equal(rudder.refit.stage, 'catalog'); assert.equal(ship.fittings.wheel.x, -4.7);
    await post('/api/fittings', { action: 'finish' }, a.token);
    assert.equal((await post('/api/anchor', { action: 'activate' }, a.token)).status, 409);
    const actor = app.match.crew.find(c => c.playerId === a.token), object = shipObjects(ship).find(o => o.id === 'anchor-port');
    actor.local = { ...object.stand }; app.match.interact(a.token, object.id);
    assert.equal((await post('/api/anchor', { action: 'activate' }, a.token)).status, 200);
    assert.equal(app.match.anchors.states[0].phase, 'falling');
    assert.equal((await post('/api/anchor', { action: 'cut' }, b.token)).status, 409);
    assert.equal((await post('/api/anchor', { action: 'cut' }, a.token)).status, 200);
    // Leave headroom so a timer tick before replacement cannot be lost at the supply cap.
    ship.supplies = 50;
    const supplies = ship.supplies, replaceTime = app.match.time;
    assert.equal((await post('/api/anchor', { action: 'replace' }, a.token)).status, 200);
    assert.equal(app.match.anchors.states.length, 0);
    assert.ok(Math.abs(ship.supplies - (supplies - 10 + (app.match.time - replaceTime) * 1.2)) < 1e-8, 'replacement costs 10 supplies while live ticks regenerate supplies');
  } finally { await app.close(); }
});
