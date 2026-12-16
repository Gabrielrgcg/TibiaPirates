import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationClock } from '../src/simulation-clock.mjs';

test('late and uneven timers retain a full second of fixed physics steps', () => {
  for (const interval of [16, 33, 46.875, 75]) {
    const clock = new SimulationClock(30); let steps = 0;
    for (let now = interval; now < 2000; now += interval) steps += clock.advance(now);
    steps += clock.advance(2000);
    assert.equal(steps, 60, `${interval}ms timers slowed the match`);
    assert.ok(clock.delay > 0 && clock.delay <= 1000 / 30);
  }
});

test('pausing an empty match and resetting never replay idle time', () => {
  const clock = new SimulationClock(30);
  assert.equal(clock.advance(25), 0); assert.equal(clock.advance(5000, false), 0);
  assert.equal(clock.advance(5034), 1);
  clock.reset(9000); assert.equal(clock.advance(9010), 0);
});

test('a suspended process has bounded catch-up and keeps fractional time', () => {
  const clock = new SimulationClock(30);
  assert.equal(clock.advance(30000), 7);
  assert.equal(clock.advance(30017), 1);
  assert.ok(clock.advance(30017) === 0);
});

test('tick work consumes the timer budget instead of adding another full interval',()=>{
  const clock=new SimulationClock(30);
  assert.equal(clock.advance(1000/30),1);
  assert.ok(Math.abs(clock.delayAt(1000/30+20)-(1000/30-20))<1e-6);
  assert.equal(clock.delayAt(100),1,'overdue work yields immediately');
  clock.reset(100);assert.ok(Math.abs(clock.delayAt(100)-1000/30)<1e-6);
});

test('ordinary combat stalls retain elapsed time and catch up across bounded turns',()=>{
  const clock=new SimulationClock(30);
  let steps=clock.advance(650);
  assert.ok(steps<=8,'a late tick must leave room for input and HTTP');
  assert.equal(clock.delayAt(650),1,'catch-up should resume promptly');
  for(let n=0;n<4;n++)steps+=clock.advance(650);
  assert.equal(steps,19,'a combat stall must not permanently discard game time');
  steps+=clock.advance(1000);for(let n=0;n<4;n++)steps+=clock.advance(1000);
  assert.equal(steps,30);
});
