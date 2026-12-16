import test from 'node:test';
import assert from 'node:assert/strict';
import {OceanEnvironment,OCEAN_EFFECTS} from '../src/ocean-effects.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';

test('default map vortex rolls once at one percent and expires after two simulation minutes',()=>{
 let spawned=0,example;
 for(let seed=0;seed<10000;seed++){
  const e=new OceanEnvironment(seed),first=e.effectsAt().vortex;
  if(first){spawned++;example??=seed;}
  e.advance(30);assert.equal(Boolean(e.effectsAt().vortex),Boolean(first));
 }
 assert.ok(spawned>=80&&spawned<=120,`one percent population: ${spawned}`);
 const e=new OceanEnvironment(example);e.advance(119.999);assert.ok(e.effectsAt().vortex);e.advance(.0011);assert.equal(e.effectsAt().vortex,null);
 assert.deepEqual(e.effects,OCEAN_EFFECTS);
});

test('explicit effect fixtures retain their vortex and clients cannot enable a rejected map vortex',()=>{
 const e=new OceanEnvironment(42,{waves:[],vortex:OCEAN_EFFECTS.vortex});e.advance(121);assert.deepEqual(e.effectsAt().vortex,OCEAN_EFFECTS.vortex);
 const w=new ShipWarsMatch({seed:42,bots:false});w.join('p');w.input('p',{vortex:true});w.step(1/30);assert.equal(w.snapshot().oceanEffects.vortex,null);
});

test('ordinary map wildlife is halved deterministically and retains predators',()=>{
 const a=new ShipWarsMatch({seed:42,bots:false}),b=new ShipWarsMatch({seed:42,bots:false});
 assert.equal(a.creatures.length,6);assert.deepEqual(a.creatures,b.creatures);assert.ok(a.creatures.some(c=>c.predator));
});

test('Deepwater starts with half its former population and retains a mythic encounter',()=>{
 const a=new FishingExpedition({seed:42}),b=new FishingExpedition({seed:42});
 assert.equal(a.creatures.length,13);assert.deepEqual(a.creatures,b.creatures);assert.equal(a.creatures.filter(c=>c.mythic).length,1);
 const available=new Set();for(let seed=0;seed<25;seed++)for(const c of new FishingExpedition({seed}).creatures)if(!c.mythic)available.add(c.speciesId);
 assert.equal(available.size,17);
});

test('hosted Fishing competitions halve their additional population for two through five ships',()=>{
 for(let count=2;count<=5;count++){
  const w=new FishingCompetition({seed:42,teams:Array.from({length:count},(_,i)=>'team-'+i)});
  assert.equal(w.creatures.length,Math.floor((26+17*(count-1))/2));assert.equal(w.creatures.filter(c=>c.mythic).length,1);
 }
});
