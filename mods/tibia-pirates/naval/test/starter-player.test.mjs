import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_HERO_ID,PIRATE_HEROES} from '../src/heroes.mjs';
import {eligibleHero,unlockedHeroes} from '../src/hero-entitlements.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
test('the standard adventurer is free and pirate models require authoritative unlocks',()=>{
 assert.equal(DEFAULT_HERO_ID,'adventurer');assert.deepEqual(unlockedHeroes(),['adventurer']);
 for(const h of PIRATE_HEROES){assert.equal(eligibleHero(h.id),false);assert.equal(eligibleHero(h.id,[h.id]),true);}
 const world=new ShipWarsMatch({bots:false});assert.equal(world.join('new').heroId,'adventurer');
 assert.equal(world.selectHero('new','corsair').ok,false);assert.equal(world.join('forged',{heroId:'buccaneer'}),null);
 assert.ok(world.join('earned',{heroId:'buccaneer',heroUnlocks:['buccaneer']}));
});
