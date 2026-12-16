import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldSoundState,sailingWash,shipStrain,submergedPirate} from '../src/audio-world.mjs';
import {CUES} from '../src/audio-catalog.mjs';
test('local sounds have no dependency on source recordings',()=>{
 for(const cue of Object.values(CUES)){
  assert.equal(cue.recording,undefined);assert.equal(cue.recordings,undefined);
  assert.ok(!cue.recipe.startsWith('recorded'));
 }
});
test('water crossfades with sailing speed and is silent while resting',()=>{
 assert.deepEqual(sailingWash(0),{slow:0,fast:0});
 assert.ok(sailingWash(.7).slow>0);assert.equal(sailingWash(.7).fast,0);
 assert.ok(sailingWash(3).slow>0&&sailingWash(3).fast>0);
 assert.equal(sailingWash(6).slow,0);assert.ok(sailingWash(6).fast>0);
});
test('hull creaks require opposing substantial loads, not slack or ordinary aligned towing',()=>{
 const ship={mass:110,vx:2,vy:0};
 assert.ok(shipStrain(ship,[{x:-80,y:0}])>0);
 assert.equal(shipStrain(ship,[{x:80,y:0}]),0);
 assert.equal(shipStrain(ship,[{x:-1,y:0}]),0);
 assert.ok(shipStrain({...ship,vx:0},[{x:80,y:0},{x:-80,y:0}])>0);
 assert.ok(shipStrain({...ship,mass:5000,vx:0,heading:0,throttle:1},[{x:-90,y:0}])>0);
 assert.equal(shipStrain({...ship,vx:0},[{x:80,y:0},{x:80,y:0}]),0);
});
test('bubbles are for live submerged bodies, with rescue/death and floating states silent',()=>{
 assert.ok(submergedPirate({water:{x:0,y:0,z:-1}}));
 for(const actor of [{water:{x:0,y:0,z:0}},{dead:true,water:{z:-2}},{water:{x:0,y:0}},{local:{x:0,y:0}}])assert.equal(submergedPirate(actor),null);
 assert.ok(submergedPirate({krakenMotion:{x:0,y:0,z:-1}}));
});
test('sustained rope wars use bounded pulses and stop when forces vanish',()=>{
 const ship={id:'boat',team:'azure',x:0,y:0,vx:2,vy:0,mass:110,phase:'sailing',harpoons:[]},target={id:'target',x:-10,y:0,z:-1};
 const state={time:0,ships:[ship],crew:[],creatures:[target],cables:[{id:'rope',shipId:'boat',targetId:'target',tension:600,breakingForce:700}]};
 const sounds=new WorldSoundState();assert.deepEqual(sounds.update(state).events,[]);
 state.time=3.1;const events=sounds.update(state).events;assert.ok(events.some(e=>e.cue==='hull.strain'));assert.ok(events.some(e=>e.cue==='cable.rope'));
 state.time=3.2;assert.deepEqual(sounds.update(state).events,[]);
 state.cables=[];state.time=7;assert.deepEqual(sounds.update(state).events,[]);assert.equal(sounds.pulses.has('rope:rope'),false);assert.equal(sounds.pulses.get('hull:boat').active,false);
 sounds.reset();assert.equal(sounds.pulses.size,0);
});
test('incoming harpoons strain the target; missing targets and reconnects reveal no old pulses',()=>{
 const state={time:0,audio:{epoch:'first'},ships:[{id:'source',team:'a',x:0,y:0,phase:'sailing'},{id:'target',team:'b',x:10,y:0,vx:2,vy:0,phase:'sailing'}],crew:[],tethers:[{id:'line',team:'a',targetId:'target',targetKind:'ship',length:5,tension:90,breakingForce:90}]};
 const sounds=new WorldSoundState();sounds.update(state);state.time=3.1;assert.ok(sounds.update(state).events.some(e=>e.cue==='hull.strain'&&e.sourceId==='target'));
 state.audio.epoch='reconnected';assert.deepEqual(sounds.update(state).events,[]);
 state.ships.pop();state.time=7;assert.deepEqual(sounds.update(state).events,[]);assert.equal(sounds.pulses.has('rope:line'),false);
});
test('a newly loaded rope creaks immediately after the entry baseline',()=>{
 const state={time:0,ships:[{id:'boat',x:0,y:0,phase:'sailing'}],crew:[],creatures:[{id:'fish',x:10,y:0}],cables:[]},sounds=new WorldSoundState();sounds.update(state);
 state.time=.1;state.cables=[{id:'new',shipId:'boat',targetId:'fish',tension:600,breakingForce:700}];
 assert.ok(sounds.update(state).events.some(e=>e.cue==='cable.rope'));
});
