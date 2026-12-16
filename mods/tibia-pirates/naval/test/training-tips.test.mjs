import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAINING_TIPS, trainingTip, TrainingCoach } from '../src/training-tips.mjs';

test('repair coaching teaches slot 3 and yields to the station operated with E',()=>{
 const tip=trainingTip('ship-wars',{phase:'live',hammerEquipped:true},new Set());assert.equal(tip.id,'repair');assert.match(tip.text,/Select 3/);assert.doesNotMatch(tip.text,/hold E.*repair/i);
 assert.equal(trainingTip('ship-wars',{phase:'live',hammerEquipped:true,stationKind:'cannon',weaponLoaded:true},new Set()).id,'aim');
});

test('every Ship Wars mechanic the training covers has a tip', () => {
  const ids = TRAINING_TIPS['ship-wars'].map(t => t.id);
  for (const id of ['walk', 'man-cannon', 'aim', 'reload', 'helm', 'sails', 'anchor', 'harpoon', 'fittings']) assert.ok(ids.includes(id), id);
});

test('every Deepwater mechanic the training covers has a tip', () => {
  const ids = TRAINING_TIPS.fishing.map(t => t.id);
  for (const id of ['walk', 'cast', 'hook', 'reel', 'secure', 'crew']) assert.ok(ids.includes(id), id);
});

test('tips are contextual: the first matching unseen tip wins', () => {
  assert.equal(trainingTip('ship-wars', { phase: 'harbor' }, new Set()), null);
  assert.equal(trainingTip('ship-wars', { phase: 'live' }, new Set()).id, 'walk');
  assert.equal(trainingTip('ship-wars', { phase: 'live', nearbyKind: 'cannon' }, new Set(['walk'])).id, 'man-cannon');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'cannon', weaponLoaded: true }, new Set(['walk'])).id, 'aim');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'cannon', weaponLoaded: false }, new Set(['walk'])).id, 'reload');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'helm' }, new Set(['walk'])).id, 'helm');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'rigging' }, new Set(['walk'])).id, 'sails');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'anchor' }, new Set(['walk'])).id, 'anchor');
  assert.equal(trainingTip('ship-wars', { phase: 'live', stationKind: 'harpoon', weaponLoaded: true }, new Set(['walk'])).id, 'harpoon');
  assert.equal(trainingTip('ship-wars', { phase: 'live', elapsed: 50 }, new Set(['walk'])).id, 'fittings');
  assert.equal(trainingTip('fishing', { phase: 'live', stationKind: 'harpoon', cable: null }, new Set(['walk'])).id, 'cast');
  assert.equal(trainingTip('fishing', { phase: 'live', stationKind: 'harpoon', cable: { attached: true, load: 0.2 } }, new Set(['walk', 'cast'])).id, 'hook');
  assert.equal(trainingTip('fishing', { phase: 'live', stationKind: 'harpoon', cable: { attached: true, load: 0.8 } }, new Set(['walk', 'cast', 'hook'])).id, 'reel');
  assert.equal(trainingTip('fishing', { phase: 'live', targetStamina: 0.08 }, new Set(['walk'])).id, 'secure');
  assert.equal(trainingTip('fishing', { phase: 'live', elapsed: 20 }, new Set(['walk'])).id, 'crew');
});

test('the coach shows each tip only once, one at a time, and can be muted', () => {
  let now = 0;
  const coach = new TrainingCoach('ship-wars', { now: () => now, gap: 4 });
  assert.equal(coach.observe({ phase: 'live' }).id, 'walk');
  assert.equal(coach.observe({ phase: 'live', nearbyKind: 'cannon' }), null, 'a new tip waits for the gap');
  now = 5;
  assert.equal(coach.observe({ phase: 'live', nearbyKind: 'cannon' }).id, 'man-cannon');
  now = 10;
  assert.equal(coach.observe({ phase: 'live', nearbyKind: 'cannon' }), null, 'never repeats');
  assert.deepEqual([...coach.seen], ['walk', 'man-cannon']);
  coach.mute();
  now = 20;
  assert.equal(coach.observe({ phase: 'live', stationKind: 'helm' }), null);
  assert.ok(coach.progress().total >= 9);
});

test('an unknown mode has no tips', () => {
  assert.equal(trainingTip('nope', { phase: 'live' }, new Set()), null);
});
