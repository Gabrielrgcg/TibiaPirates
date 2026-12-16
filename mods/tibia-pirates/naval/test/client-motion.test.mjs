import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA, scrollZoom, stationZoom, SnapshotBuffer, LocalWalker, interpolateProjectiles, HudSchedule } from '../src/client-motion.mjs';
import { ShipWarsMatch, shipObjects } from '../src/simulation.mjs';
import { moveOnDeck } from '../src/crew-movement.mjs';

test('regular 10/15/30 Hz snapshots play at constant speed after cadence warmup', () => {
  for (const hz of [10, 15, 30]) {
    const buffer = new SnapshotBuffer(); let next = 0, previous;
    for (let frame = 0; frame <= 720; frame++) {
      const now = frame * 1000 / 60;
      while (next * 1000 / hz <= now + 1e-7) { buffer.push({time:next / hz}, next * 1000 / hz); next++; }
      const current = buffer.sample(now).time;
      if (now > 6000) assert.ok(Math.abs((current - previous) * 60 - 1) < .01, `${hz}Hz at ${now}: ${(current - previous)*60}`);
      previous = current;
    }
    assert.ok(buffer.delay >= 1 / hz - 1e-8 && buffer.delay <= .15);
  }
});

test('cadence history ignores same-tick revisions and recovers from a delayed burst', () => {
  const buffer = new SnapshotBuffer();
  for (let n=0;n<15;n++) { buffer.push({time:n/10},n*100); buffer.push({time:n/10},n*100+2); }
  assert.ok(Math.abs(buffer.delay-.1)<1e-8);
  buffer.push({time:1.5},1800);buffer.push({time:1.6},1801);buffer.push({time:1.7},1802);
  assert.ok(buffer.delay>=.1&&buffer.delay<=.15);
  let previous=buffer.sample(1802).time;
  for(let now=1810;now<2000;now+=10){const current=buffer.sample(now).time;assert.ok(current>=previous);previous=current;}
  buffer.push({time:0},2100);assert.equal(buffer.sample(2100).time,0);
});

function fixture({ heading = 0, local } = {}) {
  const match = new ShipWarsMatch({ bots: false });
  match.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
  const actor = match.join('local', { team: 'azure' }), ship = match.ships[0]; ship.heading = heading;
  if (local) actor.local = local;
  const walker = new LocalWalker(); walker.update(match.snapshot(), actor.id, 0);
  return { match, actor, ship, walker };
}

test('walking responds before a network command or snapshot, and key release stops it immediately', () => {
  for (const hz of [30, 60, 144]) {
    const { actor, walker } = fixture(), start = actor.local.x;
    walker.setInput({ moveX: 1 }, 0);
    for (let n = 1; n <= hz / 6; n++) walker.sample(n * 1000 / hz);
    const beforeRelease = walker.sample(1000 / 6);
    assert.ok(Math.abs(beforeRelease.local.x - start - 2.65 / 6) < .001);
    assert.equal(actor.local.x, start, 'prediction cannot mutate authoritative state');
    walker.setInput({}, 1000 / 6);
    assert.equal(walker.sample(200).local.x, beforeRelease.local.x);
    assert.equal(walker.sample(200).moving, false);
  }
});

test('prediction and authority share normalized run speed and fitting collisions at arbitrary headings', () => {
  for (const heading of [0, .63, 2.1]) {
    const { actor, ship, walker } = fixture({ heading, local: { x: .7, y: .4 } });
    walker.setInput({ moveX: 1, moveY: 1, run: true }, 0);
    const cos = Math.cos(heading), sin = Math.sin(heading);
    let local = { ...actor.local };
    for (let n = 1; n <= 24; n++) {
      local = moveOnDeck(local, shipObjects(ship), cos + sin, -sin + cos, 1 / 120, true).local;
      const predicted = walker.sample(n * 1000 / 120);
      assert.ok(Math.hypot(predicted.local.x - local.x, predicted.local.y - local.y) < 1e-8);
    }
  }
});

test('server acknowledgements replay only walking after the consumed input time', () => {
  const { match, actor, walker } = fixture(), start = actor.local.x;
  walker.setInput({ moveX: 1 }, 0); walker.sent(1, 0);
  match.input('local', { moveX: 1 }, 1); match.step(1 / 30);
  const state = match.snapshot(), authority = state.crew.find(c => c.id === actor.id);
  assert.deepEqual(authority.acknowledgedInput, { sequence: 1, elapsed: 1 / 30 });
  walker.sample(80); walker.update(state, actor.id, 80);
  const predicted = walker.sample(80);
  assert.ok(Math.abs(predicted.local.x - start - 2.65 * .08) < .001);
  assert.ok(Math.abs(predicted.local.x - actor.local.x - 2.65 * (.08 - 1 / 30)) < .001);
  assert.equal(authority.inputSequence, undefined); assert.equal(authority.input, undefined);
});

test('small server corrections converge without a visible snap and large teleports reset immediately', () => {
  const { match, actor, walker } = fixture();
  walker.setInput({ moveX: 1 }, 0); walker.sample(80); walker.setInput({}, 80);
  const before = walker.sample(80).local.x;
  walker.sent(1, 0); match.input('local', {}, 1); match.step(.08);
  walker.update(match.snapshot(), actor.id, 80);
  assert.equal(walker.sample(80).local.x, before);
  for (let now = 90; now <= 240; now += 10) walker.sample(now);
  assert.ok(Math.abs(walker.sample(240).local.x - actor.local.x) < .015);
  actor.local = { x: -4, y: 1 }; walker.update(match.snapshot(), actor.id, 250);
  assert.deepEqual(walker.sample(250).local, actor.local);
});

test('click walking is predicted through the same obstacle path and a keyboard press cancels it', () => {
  const { walker, actor, ship } = fixture();
  const target = shipObjects(ship).find(o => o.id === 'port-0').stand;
  walker.setInput({ walkTarget: target }, 0);
  const start = { ...actor.local }, position = walker.sample(100).local;
  assert.ok(Math.hypot(position.x - start.x, position.y - start.y) > .1);
  walker.setInput({ moveX: 1 }, 100);
  assert.equal(walker.sample(120).destination, null);
});

test('a click route keeps moving while its input packet is waiting for acknowledgement', () => {
  const { walker, match, actor, ship } = fixture();
  const target = shipObjects(ship).find(o => o.id === 'port-0').stand;
  walker.setInput({ walkTarget: target }, 0);
  walker.sent(1, 10, { walkToX: target.x, walkToY: target.y });
  walker.sample(60); const before = { ...walker.actor.local };
  // No matching input has reached this authority snapshot yet.
  walker.update(match.snapshot(), actor.id, 60);
  assert.ok(Math.hypot(walker.actor.local.x - before.x, walker.actor.local.y - before.y) < .01);
  assert.ok(walker.sample(80).destination);
});

test('death, knockback, refit, helm control, respawn and a new watch override prediction', () => {
  for (const transition of ['death', 'knockback', 'refit', 'helm', 'finished']) {
    const { walker, match, actor, ship } = fixture();
    walker.setInput({ moveX: 1 }, 0); walker.sample(60);
    if (transition === 'death') match.killActor(actor, 'test');
    if (transition === 'knockback') { actor.hp -= 1; actor.knockback = { x: 4, y: 0 }; }
    if (transition === 'refit') ship.refit = { expires: 20 };
    if (transition === 'helm') { actor.stationId = 'helm'; walker.setInput({forward:1,moveX:0,moveY:0},60); }
    if (transition === 'finished') match.phase = 'finished';
    walker.update(match.snapshot(), actor.id, 60);
    assert.deepEqual(walker.sample(120).local, actor.local, transition);
    if (transition === 'death') {
      match.respawnActor(actor); walker.update(match.snapshot(), actor.id, 130);
      assert.deepEqual(walker.sample(130).local, actor.local);
    }
  }
  const { walker, match, actor } = fixture();
  match.time = 1; walker.update(match.snapshot(), actor.id, 10);
  walker.setInput({ moveX: 1 }, 10); walker.sample(60);
  match.time = 0; walker.update(match.snapshot(), actor.id, 60);
  assert.deepEqual(walker.sample(60).local, actor.local);
});

test('prediction stops during a long connection gap instead of walking indefinitely', () => {
  const { walker, actor } = fixture(); walker.setInput({ moveX: 1 }, 0);
  for (let now = 10; now <= 1000; now += 10) walker.sample(now);
  assert.ok(walker.sample(1000).local.x - actor.local.x <= 2.65 * .25 + 1e-8);
});

test('input events just before a delayed animation timestamp cannot advance movement twice', () => {
  const { walker, actor } = fixture(); walker.setInput({ moveX: 1 }, 0);
  walker.sample(20); walker.sample(16); walker.sample(30);
  assert.ok(Math.abs(walker.sample(30).local.x - actor.local.x - 2.65 * .03) < 1e-8);
});

test('uneven snapshot arrivals keep render time monotonic with a bounded adaptive delay', () => {
  const buffer = new SnapshotBuffer(); buffer.push({ time: 0 }, 0);
  const packets = [{ at: 33, time: .033 }, { at: 69, time: .066 }, { at: 150, time: .1 }, { at: 154, time: .133 }, { at: 170, time: .166 }, { at: 205, time: .2 }];
  let last = 0, intermediate = 0;
  for (let now = 0; now <= 400; now += 5) {
    while (packets[0]?.at <= now) { const packet = packets.shift(); buffer.push({ time: packet.time }, packet.at); }
    const sample = buffer.sample(now);
    assert.ok(sample.time >= last - 1e-9); assert.ok(sample.time <= buffer.snapshots.at(-1).state.time);
    assert.ok(sample.time - last <= .006, `render jumped at ${now}`);
    if (sample.alpha > 0 && sample.alpha < 1) intermediate++;
    last = sample.time;
  }
  assert.ok(intermediate > 20); assert.ok(buffer.delay > 1 / 30 && buffer.delay <= .1);
  buffer.push({ time: 0 }, 410); assert.equal(buffer.sample(410).time, 0);
});

test('same-tick updates preserve interpolation timing and long runs keep the buffer bounded', () => {
  const buffer = new SnapshotBuffer(); buffer.push({ time: 0, revision: 1 }, 0);
  buffer.push({ time: 0, revision: 2 }, 10);
  assert.equal(buffer.snapshots.length, 1); assert.equal(buffer.snapshots[0].received, 0);
  assert.equal(buffer.sample(10).state.revision, 2);
  for (let n = 1; n < 200; n++) buffer.push({ time: n / 30 }, n * 1000 / 30);
  assert.equal(buffer.snapshots.length, 32);
});

test('resuming a suspended browser renders the current watch instead of slowly replaying old snapshots', () => {
  const buffer = new SnapshotBuffer(); buffer.push({ time: 0 }, 0); buffer.sample(0);
  for (let n = 1; n <= 60; n++) buffer.push({ time: n / 30 }, n * 1000 / 30);
  const resumed = buffer.sample(2000);
  assert.ok(resumed.time >= 1.9 && resumed.time <= 2);
});

test('cannonballs interpolate position and height age, respect birth, and disappear at the removal tick', () => {
  const shell = { id: 'shell', x: 0, y: 1, vx: 19, vy: 2, age: .2, ttl: 2.65 };
  const before = { time: 1, projectiles: [shell] };
  const state = { time: 1.1, projectiles: [{ ...shell, x: 1.9, y: 1.2, age: .3 }] };
  const half = interpolateProjectiles(before, state, .5)[0];
  assert.ok(Math.abs(half.x - .95) < 1e-9); assert.equal(half.y, 1.1); assert.equal(half.age, .25);
  const newShell = { ...shell, id: 'new', age: .02 };
  assert.deepEqual(interpolateProjectiles({ time: 1, projectiles: [] }, { time: 1.1, projectiles: [newShell] }, .5), []);
  assert.equal(interpolateProjectiles(before, { time: 1.1, projectiles: [] }, .5).length, 1);
  assert.equal(interpolateProjectiles(before, { time: 1.1, projectiles: [] }, 1).length, 0);
});

test('routine HUD work runs at 10 Hz while important state changes update on the next frame', () => {
  const hud = new HudSchedule(); hud.invalidate('walking');
  let updates = 0;
  for (let now = 0; now < 1000; now += 10) if (hud.consume(now)) updates++;
  assert.equal(updates, 10); assert.equal(hud.consume(991), false);
  hud.invalidate('dead'); assert.equal(hud.consume(992), true);
  hud.invalidate('dead'); assert.equal(hud.consume(993), false);
});

test('natural zoom ranges from a close 0.6x view to 1.2x zoom-out with a responsive camera', () => {
  assert.equal(CAMERA.zoom, 1); assert.equal(CAMERA.minimum, 1 / 1.2); assert.equal(CAMERA.maximum, 1 / .6);
  assert.ok(1 - Math.exp(-.2 * CAMERA.zoomRate) > .95);
  assert.ok(1 - Math.exp(-.2 * CAMERA.followRate) > .97);
});


test('mouse-wheel zoom stays between natural 0.6x and 1.2x and station bonuses stack after the limit', () => {
  assert.equal(scrollZoom(CAMERA.zoom, 100000), 1 / 1.2);
  assert.equal(scrollZoom(CAMERA.minimum, -100000), 1 / .6);
  const intermediate = scrollZoom(1, 120);
  assert.ok(intermediate > CAMERA.minimum && intermediate < CAMERA.maximum);
  assert.ok(Math.abs(scrollZoom(intermediate, -120) - 1) < 1e-9);
  const closer = scrollZoom(1, -120);
  assert.ok(closer > 1 && closer < CAMERA.maximum);
  assert.ok(Math.abs(scrollZoom(closer, 120) - 1) < 1e-9);
  for (const naturalOut of [.6, 1, 1.2]) {
    const natural = 1 / naturalOut;
    assert.equal(stationZoom(natural, 'cannon'), natural);
    assert.ok(Math.abs(1 / stationZoom(natural, 'helm') - naturalOut * 1.5) < 1e-9);
    assert.ok(Math.abs(1 / stationZoom(natural, 'lookout') - naturalOut * 2.5) < 1e-9);
  }
});
