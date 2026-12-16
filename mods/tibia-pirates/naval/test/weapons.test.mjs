import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsMatch, SHIP_OBJECTS, TUNING } from '../src/simulation.mjs';

function fixture(id = 'port-0') {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { team: 'azure' });
  const object = SHIP_OBJECTS.find(o => o.id === id);
  actor.local = { ...object.stand }; match.interact('p', id);
  return { match, actor, ship: match.ships[0], object };
}
const run = (match, input, seconds) => { for (let t = 0; t < seconds; t += 1 / 30) { match.input('p', input); match.step(1 / 30); } };

test('a fired cannon stays empty until its nearby operator reloads it', () => {
  const { match, ship } = fixture();
  run(match, { fire: true }, .05);
  const gun = ship.cannons[0]; assert.equal(gun.loaded, false);
  const shots = () => match.events.filter(e => e.type === 'cannon').length;
  run(match, { fire: true }, 8); assert.equal(shots(), 1);
  run(match, { reload: true }, 1); assert.ok(gun.reloadProgress > 0 && gun.reloadProgress < 1);
  const progress = gun.reloadProgress;
  run(match, {}, 1); assert.ok(gun.reloadProgress > progress, 'one reload press continues while the operator stays');
  run(match, { reload: true }, TUNING.cannonCooldown); assert.equal(gun.loaded, true);
  run(match, { fire: true }, .05); assert.equal(shots(), 2);
});

test('walking away stops reloading and a remote reload cannot load an empty cannon', () => {
  const { match, actor, ship } = fixture(); run(match, { fire: true }, .05);
  run(match, { reload: true, moveX: 1 }, .1); assert.equal(actor.stationId, null);
  run(match, { reload: true }, 7); assert.equal(ship.cannons[0].loaded, false);
  assert.equal(ship.cannons[0].reloadProgress, 0);
});

test('two physical harpoon launchers are included in each ship and require an operator', () => {
  assert.equal(SHIP_OBJECTS.filter(o => o.kind === 'harpoon').length, 2);
  const { match, actor, ship } = fixture('harpoon-port');
  run(match, { fire: true }, .05);
  assert.ok(match.projectiles.some(p => p.kind === 'harpoon'));
  assert.equal(ship.harpoons[0].loaded, false);
  match.input('p', { leaveStation: true }); match.step(1 / 30); run(match, { fire: true }, 1);
  assert.equal(actor.stationId, null);
  assert.equal(match.events.filter(e => e.type === 'harpoon').length, 1);
});

test('first E on an empty cannon acquires it and starts a reload; repeated E does not cancel', () => {
  const { match, actor, ship, object } = fixture(), gun = ship.cannons[0];
  gun.loaded = false; gun.reloadProgress = 0;
  actor.stationId = null;
  assert.equal(match.interact('p', object.id), true);
  run(match, {}, .2); assert.ok(gun.reloading); assert.ok(gun.reloadProgress > 0);
  match.interact('p'); assert.equal(actor.stationId, object.id);
  run(match, {}, 5); assert.ok(gun.loaded);
  match.interact('p'); assert.equal(actor.stationId, null, 'loaded weapons still release on E');
});

test('a new click reloads an empty weapon without firing on completion or cycling while held', () => {
  const { match, ship } = fixture(), gun = ship.cannons[0];
  run(match, { fire: true }, .05); run(match, {}, .05);
  run(match, { fire: true }, 6);
  assert.ok(gun.loaded); assert.equal(match.events.filter(e => e.type === 'cannon').length, 1);
  run(match, {}, .05); run(match, { fire: true }, .05);
  assert.equal(match.events.filter(e => e.type === 'cannon').length, 2);
});

test('a quick click survives key-up before the tick and Escape cancels reload', () => {
  const { match, actor, ship } = fixture(), gun = ship.cannons[0];
  gun.loaded = false; gun.reloadProgress = 0;
  match.input('p', { fire: true }); match.input('p', {}); match.step(.1);
  assert.ok(gun.reloading);
  match.input('p', { leaveStation: true }); match.step(.1);
  const progress = gun.reloadProgress;
  run(match, {}, 6); assert.equal(gun.loaded, false); assert.equal(gun.reloadProgress, progress); assert.equal(actor.stationId, null);
});

for (const id of ['port-0','harpoon-port','mortar']) test(`${id} reload continues through idle control gaps without movement or damage`, () => {
  const { match, actor, ship } = fixture(id), gun = [...ship.cannons,...ship.harpoons,...ship.mortars].find(w=>w.id===id);
  gun.loaded = false; gun.reloadProgress = 0;
  match.input('p', { interact:true,targetId:id });match.step(.1);
  const before=gun.reloadProgress,position={...actor.local},hp=actor.hp;
  for(let i=0;i<10;i++)match.step(.1);
  assert.equal(gun.reloading,true);assert.ok(gun.reloadProgress>before,'missing packets must not cancel a latched reload');
  assert.deepEqual(actor.local,position);assert.equal(actor.hp,hp);assert.equal(actor.stationId,id);
  for(let i=0;i<140&&!gun.loaded;i++)match.step(.1);
  assert.equal(gun.loaded,true);assert.equal(match.events.filter(e=>e.type==='reload'&&e.weaponId===id).length,1);
  assert.equal(match.events.some(e=>['cannon','harpoon','mortar'].includes(e.type)),false,'stale input cannot fire after loading');
});

test('disconnect still cancels an idle reload and a new occupant cannot inherit it',()=>{
  const {match,ship}=fixture(),gun=ship.cannons[0];gun.loaded=false;gun.reloadProgress=0;
  match.input('p',{reload:true});match.step(.1);match.leave('p');
  const progress=gun.reloadProgress;for(let i=0;i<60;i++)match.step(.1);
  assert.equal(gun.loaded,false);assert.equal(gun.reloadProgress,progress);assert.equal(gun.reloading,false);
});

test('stale fire cannot shoot automatically when an idle reload finishes or the connection resumes',()=>{
  const {match,ship}=fixture(),gun=ship.cannons[0];gun.loaded=false;gun.reloadProgress=0;
  match.input('p',{fire:true});match.step(.1);
  for(let i=0;i<60;i++)match.step(.1);
  assert.equal(gun.loaded,true);assert.equal(match.events.filter(e=>e.type==='cannon').length,0);
  match.input('p',{fire:true});match.step(.1);assert.equal(match.events.filter(e=>e.type==='cannon').length,0);
  match.input('p',{});match.step(.1);match.input('p',{fire:true});match.step(.1);
  assert.equal(match.events.filter(e=>e.type==='cannon').length,1);
});

test('a harpoon hit creates a tether; an operator can reel it and cut it', () => {
  const { match, ship } = fixture('harpoon-port'), target = match.ships[1];
  ship.x = 100; ship.y = 100; ship.heading = 0; target.x = 120; target.y = 100; target.heading = 0;
  match.projectiles.push({ z:1.1, vz:0, id: 'test-rope', kind: 'harpoon', weaponId: 'harpoon-port', team: 'azure', x: 110, y: 100, vx: 100, vy: 0, age: 0, ttl: 3, damage: 15 });
  match.step(.1); assert.equal(match.tethers.length, 1);
  const length = match.tethers[0].length;
  run(match, { reel: true }, .5); assert.ok(match.tethers[0].length < length);
  run(match, { cut: true }, .05); assert.equal(match.tethers.length, 0);
});

test('snapshots publish wind and sea current from the actual physics field', () => {
  const match = new ShipWarsMatch(); match.step(.1);
  for (const ship of match.snapshot().ships) {
    const flow = match.environment.sample(ship);
    assert.deepEqual(ship.wind, flow.wind); assert.deepEqual(ship.current, flow.current);
  }
});
