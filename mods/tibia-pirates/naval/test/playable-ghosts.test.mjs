import test from 'node:test';
import assert from 'node:assert/strict';
import {HEROES,heroById,validHeroId} from '../src/heroes.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {actorAppearance} from '../src/hero-appearance.mjs';
import {crewBody} from '../src/ghost-crew.mjs';

const profiles={'captain-veyr':'corsair',rask:'buccaneer',brakka:'cutthroat',nix:'marauder',sile:'quartermaster'};
test('the standard player and ten unlockable heroes include ghosts with existing role balance',()=>{
  assert.equal(HEROES.length,11);
  for(const [id,base]of Object.entries(profiles)){
    assert.equal(validHeroId(id),true);
    for(const stat of ['hp','speed','reloadTime','repairSpeed','rowForce','knockback'])assert.equal(heroById(id)[stat],heroById(base)[stat],id+': '+stat);
  }
});
for(const id of Object.keys(profiles))test(`human ${id} retains identity, ordinary collision, damage and respawn rules`,()=>{
  const match=new ShipWarsMatch({bots:false});
  const actor=match.join('human',{team:'azure',heroId:id,heroUnlocks:[id],name:'Captain'});
  assert.equal(actor.bot,false);assert.equal(actor.heroId,id);assert.equal(actorAppearance(actor),id);
  assert.equal(actor.hp,heroById(profiles[id]).hp);assert.deepEqual(crewBody(actor),{radius:.2,height:1.1,ratio:1});
  actor.hp=17;const reconnect=match.join('human',{team:'azure',heroId:'corsair'});assert.equal(reconnect.heroId,id);assert.equal(reconnect.hp,17);
});
