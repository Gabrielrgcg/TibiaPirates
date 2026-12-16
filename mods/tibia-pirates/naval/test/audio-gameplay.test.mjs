import test from 'node:test';
import assert from 'node:assert/strict';
import {CUES} from '../src/audio-catalog.mjs';
import {playGameplaySound} from '../src/audio-gameplay.mjs';

test('gameplay pitch varies around a base pitch and keeps all positional/playback options',()=>{
 const calls=[],engine={bank:new Map(Object.values(CUES).map(c=>[c.id,c])),play(id,options){calls.push({id,options});return options.rate;}};
 const original={owner:'voyage',position:{x:2,y:3,z:1},sourceId:'gun',volume:.4,variant:2,rate:1.25,pitchCents:100,variationCents:35,random:()=>0};
 assert.equal(playGameplaySound(engine,'weapon.cannon',original),1.25*2**(65/1200));
 assert.equal(playGameplaySound(engine,'weapon.cannon',{...original,random:()=>1}),1.25*2**(135/1200));
 assert.deepEqual(calls[0].options,{owner:'voyage',position:original.position,sourceId:'gun',volume:.4,variant:2,rate:1.25*2**(65/1200)});
 assert.equal(original.pitchCents,100);
 assert.equal(playGameplaySound(engine,'creature.attack',{variationCents:0,random:()=>{throw Error('No randomness requested');}}),1);
});

test('UI, stingers, warnings, ambience and loops never receive gameplay pitch changes',()=>{
 const engine={bank:new Map(Object.values(CUES).map(c=>[c.id,c])),play:(id,options)=>options};
 for(const id of ['ui.click','moment.victory','warning.predator','ambient.wind','anchor.raise']){
  const options=playGameplaySound(engine,id,{rate:1.1,pitchCents:300,random:()=>{throw Error(id);}});
  assert.equal(options.rate,1.1,id);
 }
 assert.equal(playGameplaySound(engine,'crew.step',{rate:1.2,loop:true,random:()=>{throw Error('Loop');}}).rate,1.2);
});
