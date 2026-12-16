import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {HEROES,GHOST_PROFILES} from '../src/heroes.mjs';
import {equippedCard} from '../src/hero-loadout.mjs';

test('ordinary heroes and bots have no default Nature Call or marine card',()=>{
 const world=new ShipWarsMatch({bots:true,duration:2000}),actor=world.join('no-card',{team:'azure'});
 for(const definition of [...HEROES,...GHOST_PROFILES]){
  actor.heroId=definition.id;assert.equal(equippedCard(actor),undefined);assert.equal(world.heroRuntime.card(actor,{}),false);assert.equal(world.natureCall.cast(actor),false);
 }
 world.input('no-card',{natureCall:true});world.time=1000;world.natureCall.step();
 assert.ok(world.crew.every(a=>!equippedCard(a)));assert.equal(world.creatures.filter(c=>c.summon).length,0);
});

test('summoning selects the equipped monster even at opposite RNG extremes',()=>{
 for(const species of ['sea-megalodon','sea-moby-dick','sea-kraken','sea-leviathan'])for(const random of [0,.999999]){
  const world=new ShipWarsMatch({bots:false}),actor=world.join('card-owner',{team:'azure',cardUnlocks:[species],heroLoadout:{cardId:species,itemId:'hammer'}});
  world.natureCall.random=()=>random;assert.equal(world.natureCall.cast(actor),true);
  assert.deepEqual(world.creatures.filter(c=>c.summon).map(c=>c.speciesId),[species]);
 }
});
