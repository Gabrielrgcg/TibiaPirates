import test from 'node:test';
import assert from 'node:assert/strict';
import { FishingExpedition } from '../src/simulation.mjs';
import { FishingCompetition } from '../src/competition.mjs';
import { shipObjects } from '../../naval/src/naval-core.mjs';
import { interactionStatus } from '../../naval/src/interaction.mjs';

for (const competition of [false, true]) {
  test(`${competition ? 'competition' : 'expedition'}: E and a new click reload, while capture lines retain their actions`, () => {
    const game = competition ? new FishingCompetition({ crewSize: 1 }) : new FishingExpedition({ bots: false });
    const actor = game.join('p', { team: 'azure' }); game.start();
    const ship = game.ships.find(s => s.team === actor.team), weapon = ship.harpoons[0];
    const object = shipObjects(ship).find(o => o.id === weapon.id);
    ship.sails.forEach(s => { s.deployment = 0; }); ship.throttle = ship.vx = ship.vy = 0;
    game.environment.sample = () => ({ wind: { x: 0, y: 0 }, current: { x: 0, y: 0 } });
    const run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) { game.input('p', {}); game.step(1 / 30); } };
    weapon.loaded = false; weapon.reloadProgress = 0; actor.local = { ...object.stand };
    assert.equal(interactionStatus(actor, object, game.crew, ship, game).action, 'E · Reload');
    game.interact('p', weapon.id); run(.2); assert.ok(weapon.reloading);
    game.interact('p'); assert.equal(actor.stationId, weapon.id);
    run(3.1); assert.ok(weapon.loaded);
    weapon.loaded = false; weapon.reloadProgress = 0;
    game.input('p', { fire: true }); game.input('p', {}); game.step(.1);
    assert.ok(weapon.reloading); run(3.1); assert.ok(weapon.loaded);

    const creature = game.creatures[0]; creature.x = ship.x + 5; creature.y = ship.y;
    const line = game.hookCreature(creature, weapon.id, { x: creature.x, y: creature.y }, actor.team);
    assert.ok(line); weapon.loaded = false; weapon.reloadProgress = 0;
    assert.equal(interactionStatus(actor, object, game.crew, ship, game).action, 'E · Leave');
    assert.equal(game.beginReload(ship, actor), false);
    game.reloadWeapon(ship, weapon, actor, 4, true);
    assert.equal(weapon.loaded, false); assert.equal(weapon.reloadProgress, 0);
    assert.ok(game.cables.includes(line), 'reload cannot replace or release a capture line');
    game.interact('p'); assert.equal(actor.stationId, null);
  });
}
