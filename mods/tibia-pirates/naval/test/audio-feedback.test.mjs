import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioJournal} from '../src/audio-journal.mjs';
import {CollisionAudio,collisionPlayback,impactGain,menuSoundsEnabled,worldAudioEnabled} from '../src/audio-feedback.mjs';

test('resting terrain contact does not fill the sound journal with full-volume impacts',()=>{
 const world={time:0,ships:[{id:'boat',team:'azure',x:0,y:0}],crew:[],creatures:[]},journal=new AudioJournal();
 for(let i=0;i<240;i++){world.time=i/120;journal.event(world,'terrain-collision',{shipId:'boat',islandId:'reef',x:1,y:0,energyLost:.01,damage:.0005});}
 assert.equal(journal.snapshot(world).events.filter(e=>e.cue==='hull.collision'||e.cue==='hull.scrape').length,0);
});
test('UI sounds are silent throughout gameplay unless the Escape menu is open',()=>{
 for(const state of [{phase:'live'},{phase:'live',campaign:{phase:'combat'}},{phase:'live',campaign:{phase:'paused'}}]){
  assert.equal(menuSoundsEnabled(state,false),false);assert.equal(menuSoundsEnabled(state,true),true);
 }
 for(const phase of ['intro','reward','defeat','complete']){
  const state={phase:'live',campaign:{phase}};assert.equal(menuSoundsEnabled(state,false),true);assert.equal(worldAudioEnabled(state),false);
 }
 assert.equal(worldAudioEnabled({phase:'harbor'}),false);
 assert.equal(worldAudioEnabled({phase:'live',campaign:{phase:'paused'}}),false);
 assert.equal(worldAudioEnabled({phase:'live',campaign:{phase:'combat'}}),true);
});
test('a refreshed client filters old-host microcontacts without requiring a live voyage restart',()=>{
 const contacts=new CollisionAudio(),event={time:1,cue:'hull.collision',position:{x:4,y:5}},raw={type:'terrain-collision',time:1,x:4,y:5,shipId:'boat',islandId:'reef',energyLost:.001};
 assert.equal(collisionPlayback(event,[raw],contacts),null);
 assert.equal(collisionPlayback(event,[],contacts),null);
 const hard=collisionPlayback({...event,time:2},[{...raw,time:2,energyLost:800}],contacts);assert.equal(hard.volume,1);
 assert.equal(collisionPlayback({...event,time:2.01},[{...raw,time:2.01,energyLost:800}],contacts),null);
 const updated={...event,sourceId:hard.sourceId,impactGain:.25};assert.equal(collisionPlayback(updated,[],contacts).volume,.25);
});
test('collision groups stay independent and include rotation-derived energy',()=>{
 const gate=new CollisionAudio(),hit={shipA:'a',shipB:'b',energyLost:100,vx:0,vy:0};
 assert.ok(gate.accept(hit,0));assert.equal(gate.accept({...hit,shipA:'b',shipB:'a'},.1),null);
 assert.ok(gate.accept({...hit,shipB:'c'},.1));
 assert.ok(gate.accept({...hit,energyLost:800},.7));
 for(const energy of [0,-1,NaN,Infinity,8])assert.equal(impactGain(energy),0);
 for(let i=0;i<300;i++)gate.accept({...hit,shipB:String(i)},1);assert.equal(gate.contacts.size,256);
});

test('real collisions scale with energy and sustained contact produces a single report',()=>{
 const world={time:0,ships:[{id:'boat',team:'azure',x:0,y:0}],crew:[],creatures:[]},journal=new AudioJournal();
 const hit=energyLost=>journal.event(world,'terrain-collision',{shipId:'boat',islandId:'reef',x:1,y:0,energyLost});
 hit(100);const first=journal.snapshot(world).events.find(e=>e.cue==='hull.collision');assert.ok(first.impactGain>0&&first.impactGain<1);
 for(let i=1;i<=120;i++){world.time=i/120;hit(100);}
 assert.equal(journal.snapshot(world).events.filter(e=>e.cue==='hull.collision').length,1);
 world.time=1.5;hit(1000);const hard=journal.snapshot(world).events.at(-1);assert.equal(hard.impactGain,1);assert.equal(hard.sourceId,first.sourceId);
});
