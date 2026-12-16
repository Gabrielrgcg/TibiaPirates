import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { HEROES, PIRATE_HEROES, heroById, DEFAULT_HERO_ID } from '../src/heroes.mjs';
import { ShipWarsMatch, SHIP_OBJECTS, TUNING } from '../src/simulation.mjs';
import { walkingSpeed, moveOnDeck } from '../src/crew-movement.mjs';
import { actorAppearance } from '../src/hero-appearance.mjs';
import { parseDat } from '../vendor/tibiaweb/tibia-sprites.mjs';
import { stepOars,ROWING } from '../src/oars.mjs';
import { shipObjects, localToWorld } from '../src/naval-core.mjs';
import { FishingExpedition } from '../../fishing/src/simulation.mjs';
import { LocalWalker } from '../src/client-motion.mjs';
import { createShipWarsServer } from '../server.mjs';

test('five unique pirate appearances ship with locally loadable rigs', () => {
  assert.equal(PIRATE_HEROES.length, 5); assert.equal(new Set(PIRATE_HEROES.map(h => h.looktype)).size, 5);
  for(const hero of PIRATE_HEROES){
    const glb=readFileSync(new URL('../assets/pirates/'+hero.id+'-rigged.glb',import.meta.url));
    assert.equal(glb.toString('ascii',0,4),'glTF');
    assert.equal(glb.readUInt32LE(8),glb.length);
    assert.equal(actorAppearance({heroId:hero.id}),hero.id,'hero appearance remains for actors without a wardrobe');
    assert.equal(actorAppearance({heroId:hero.id,character:{outfit:{looktype:128}}}),hero.id,'unlocked heroes keep their model when a character has outfit colors');
    assert.equal(actorAppearance({heroId:hero.id,bot:true,enemyType:'rask',character:{outfit:{looktype:128}}}),'rask','ghost identities retain their authored appearance');
  }
  assert.equal(heroById('quartermaster').looktype, 195, 'approved 8.60 Pirate Skeleton appearance');
});

test('hero health is authoritative at join and respawn, and arbitrary stats cannot be submitted', () => {
  for (const hero of HEROES) {
    const match = new ShipWarsMatch({ bots: false });
    const actor = match.join(hero.id, { heroId: hero.id,heroUnlocks:[hero.id], team: 'azure', maxHp: 99999 });
    assert.equal(actor.heroId, hero.id); assert.equal(actor.hp, hero.hp); assert.equal(actor.maxHp, hero.hp);
    match.input(hero.id, { hp: 99999, maxHp: 99999, speed: 999, heroId: 'constructor', outfit: 'paladin' });
    assert.equal(actor.heroId, hero.id); assert.equal(actor.hp, hero.hp);
    actor.hp = 1; match.respawnActor(actor); assert.equal(actor.hp, hero.hp); assert.equal(actor.heroId, hero.id);
  }
  assert.equal(new ShipWarsMatch().join('invalid', { heroId: 'toString' }).heroId, DEFAULT_HERO_ID);
});

test('hero changes reject damaged, dead, occupied and carried players without healing', () => {
  const match = new ShipWarsMatch({ bots: false }), actor = match.join('p',{heroUnlocks:['corsair','cutthroat','buccaneer','marauder','quartermaster']});
  assert.equal(match.selectHero('p', 'cutthroat').ok, true); assert.equal(actor.hp, heroById('cutthroat').hp);
  actor.hp -= 1; const damaged = actor.hp;
  assert.equal(match.selectHero('p', 'marauder').ok, false); assert.equal(actor.hp, damaged);
  actor.hp = actor.maxHp; actor.stationId = 'helm'; assert.equal(match.selectHero('p', 'marauder').ok, false);
  actor.stationId = null; actor.krakenMotion = { kind: 'carried' }; assert.equal(match.selectHero('p', 'marauder').ok, false);
  actor.krakenMotion = null; actor.dead = true; assert.equal(match.selectHero('p', 'marauder').ok, false);
  actor.dead = false; assert.equal(match.selectHero('p', 'constructor').ok, false);
});

test('server walking and prediction use the same bounded speed for every hero', () => {
  for (const hero of HEROES) {
    assert.equal(walkingSpeed(false, hero.id), 2.65 * hero.speed);
    assert.equal(walkingSpeed(true, hero.id), 4.2 * hero.speed);
    assert.ok(Math.abs(moveOnDeck({ x: 0, y: 0 }, [], 1, 0, .1, false, hero.id).local.x - walkingSpeed(false, hero.id) * .1) < 1e-10);
    const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { heroId: hero.id,heroUnlocks:[hero.id], team: 'azure' }), ship = match.ships[0];
    actor.local = { x: 0, y: .7 }; ship.heading = 0;
    const prediction = new LocalWalker(); prediction.update(match.snapshot(), actor.id, 1000);
    prediction.setInput({ moveX: 1, moveY: 0, run: true }, 1000);
    const expected = { ...actor.local }; match.moveActor(actor, ship, 1, 0, .05, true);
    const predicted = prediction.sample(1050);
    assert.ok(Math.abs(predicted.local.x - actor.local.x) < .001, hero.name);
    assert.ok(actor.local.x > expected.x);
  }
});

test('strong and dexterous pirates reload faster at the actual cannon and harpoon', () => {
  for (const hero of HEROES) for (const kind of ['cannon', 'harpoon']) {
    const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { heroId: hero.id,heroUnlocks:[hero.id], team: 'azure' }), ship = match.ships[0];
    const object = SHIP_OBJECTS.find(o => o.kind === kind); actor.local = { ...object.stand }; match.interact('p', object.id);
    const weapon = (kind === 'cannon' ? ship.cannons : ship.harpoons).find(w => w.id === object.id); weapon.loaded = false; weapon.reloadProgress = 0;
    const seconds = (kind === 'cannon' ? TUNING.cannonCooldown : TUNING.harpoonReload) * hero.reloadTime;
    match.reloadWeapon(ship, weapon, actor, seconds / 2, true); assert.ok(Math.abs(weapon.reloadProgress - .5) < 1e-10);
    assert.ok(Math.abs(weapon.cooldown - seconds / 2) < 1e-10);
    match.reloadWeapon(ship, weapon, actor, seconds / 2, true); assert.equal(weapon.loaded, true);
  }
});

test('heavy pirates produce stronger authoritative oar strokes', () => {
  for (const hero of HEROES) {
    const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { heroId: hero.id,heroUnlocks:[hero.id], team: 'azure' }), ship = match.ships[0], objects = shipObjects(ship);
    const oar = objects.find(o => o.kind === 'oar'); actor.stationId = oar.id; actor.local = { ...oar.stand }; actor.input = { row: true }; actor.inputTime = 0;
    stepOars(ship, objects, match.crew, 0, 0, true);
    assert.equal(ship.oars.find(o => o.id === oar.id).force, ROWING.force * hero.rowForce);
  }
});

test('blast knockback uses each hero resistance without changing explosion damage', () => {
  for (const hero of HEROES) {
    const match = new ShipWarsMatch({ bots: false,oceanEffects:{waves:[],vortex:null} }), actor = match.join('p', { heroId: hero.id,heroUnlocks:[hero.id], team: 'azure' }), ship = match.ships[0];
    const point = localToWorld(ship, { x: actor.local.x - .9, y: actor.local.y });
    match.cannonExplosion({...point,z:(actor.z??.85)+.55}, 'coral');
    assert.ok(Math.abs(Math.hypot(actor.knockback.x, actor.knockback.y) - TUNING.blastKnockback * .75 * hero.knockback) < 1e-8);
    assert.ok(Math.abs(actor.hp - (hero.hp - TUNING.blastDamage * .75)) < 1e-8);
  }
});

test('Quartermaster repairs faster but pays the same supplies per repaired HP', () => {
  for (const heroId of ['corsair', 'quartermaster']) {
    const match = new ShipWarsMatch({ bots: false }), actor = match.join('p', { heroId,heroUnlocks:['corsair','cutthroat','buccaneer','marauder','quartermaster'], team: 'azure' }), ship = match.ships[0];
    ship.hp = ship.maxHp - 100; ship.supplies = 100;
    match.repairShip(ship,1,actor,{repairKind:'hull'});
    const repaired = ship.hp - (ship.maxHp - 100);
    assert.ok(Math.abs(repaired - 8 * heroById(heroId).repairSpeed) < 1e-10);
    assert.ok(Math.abs(100 - ship.supplies - repaired / 2) < 1e-10);
  }
});

test('fishing supports the same hero roster while in harbor and preserves it after departure', () => {
  const voyage = new FishingExpedition({ bots: false }), actor = voyage.join('p', { heroId: 'marauder',heroUnlocks:['corsair','cutthroat','buccaneer','marauder','quartermaster'] });
  assert.equal(actor.heroId, 'marauder'); assert.equal(voyage.selectHero('p', 'quartermaster').ok, true);
  voyage.start(); assert.equal(voyage.snapshot().crew.find(c => c.id === actor.id).heroId, 'quartermaster');
});

test('hero HTTP selection is session-bound, frozen at boarding and survives a new watch', async t => {
  const app = createShipWarsServer({resolveHeroUnlocks:async()=>['corsair','cutthroat','buccaneer','marauder','quartermaster'], matchOptions: { bots: false } }); t.after(() => app.close());
  const address = await app.listen(0), base = `http://127.0.0.1:${address.port}/api/`;
  const post = (path, data, token) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) });
  const session = await (await post('session', { heroId: 'marauder',heroUnlocks:['corsair','cutthroat','buccaneer','marauder','quartermaster'] })).json();
  assert.equal(session.state.crew.find(c => c.id === session.seatId).heroId, 'marauder');
  assert.equal((await post('hero', { heroId: 'cutthroat' })).status, 401);
  assert.equal((await post('hero', { heroId: 'constructor' }, session.token)).status, 409);
  assert.equal((await post('hero', { heroId: 'cutthroat', hp: 9999 }, session.token)).status, 409);
  await post('restart', {}, session.token);
  const actor = app.match.crew.find(c => c.id === session.seatId);
  assert.equal(actor.heroId, 'marauder'); assert.equal(actor.hp, heroById('marauder').hp);
});

const datPath=new URL('../../../../assets/client/860/Tibia.dat',import.meta.url);
test('private looktypes have the expected facings and animations',{skip:!existsSync(datPath)},()=>{
 const bytes=readFileSync(datPath),dat=parseDat(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
 for(const hero of PIRATE_HEROES){const type=dat.outfits.get(hero.looktype);assert.ok(type,hero.name);assert.equal(type.layers,1);assert.equal(type.patternX,4);assert.ok(type.phases>=3);}
});
