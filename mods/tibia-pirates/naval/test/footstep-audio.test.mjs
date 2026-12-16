import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CUES} from '../src/audio-catalog.mjs';
import {AudioJournal} from '../src/audio-journal.mjs';
import {synthesize} from '../scripts/generate-audio.mjs';

test('walking and running use three synthesized wooden steps, with shorter running contacts',async()=>{
 assert.equal(CUES['crew.step'].recipe,'wood');
 assert.equal(CUES['crew.run'].recipe,'wood');
 const hashes=new Set();
 for(let take=0;take<3;take++){
  const walk=synthesize(CUES['crew.step'],take),run=synthesize(CUES['crew.run'],take);
  hashes.add(createHash('sha256').update(walk).digest('hex'));
  assert.equal(walk.readUInt16LE(22),1);
  assert.equal(walk.readUInt32LE(24),22050);
  assert.ok(run.length<walk.length*.85);
  assert.equal(walk.readInt16LE(44),0);
  assert.equal(walk.readInt16LE(walk.length-2),0);
  assert.equal(run.readInt16LE(run.length-2),0);
  assert.notDeepEqual(walk,run);
 }
 assert.equal(hashes.size,3);
});

test('confirmed movement produces faster running cadence and stops when standing still',()=>{
 function contacts(run){
  const actor={id:'pirate',team:'azure',local:{x:0,y:0},moving:true,input:{run}};
  const world={time:0,ships:[{id:'boat',team:'azure',x:0,y:0}],crew:[actor],creatures:[]},journal=new AudioJournal();
  for(let i=0;i<=120;i++){world.time=i/120;actor.local.x=(run?4.2:2.65)*i/120;journal.observe(world);}
  const before=journal.sequence;
  actor.moving=false;for(let i=121;i<=144;i++){world.time=i/120;journal.observe(world);}
  assert.equal(journal.sequence,before);
  const steps=journal.snapshot(world).events.filter(e=>e.cue=== (run?'crew.run':'crew.step'));
  assert.ok(steps.every(e=>e.sourceId==='pirate'&&e.position.x>0));
  return steps.length;
 }
 assert.equal(contacts(false),2);
 assert.equal(contacts(true),3);
});


test('movement flags and a moving support cannot create footsteps without foot displacement',()=>{const actor={id:'pirate',team:'azure',local:{x:0,y:0},moving:true,input:{run:true}},ship={id:'boat',team:'azure',x:0,y:0},world={time:0,ships:[ship],crew:[actor],creatures:[]},journal=new AudioJournal();for(let i=0;i<=60;i++){world.time=i/30;ship.x=i/10;journal.observe(world);}assert.equal(journal.snapshot(world).events.filter(e=>['crew.step','crew.run'].includes(e.cue)).length,0);});
