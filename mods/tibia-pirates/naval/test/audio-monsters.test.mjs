import test from 'node:test';
import assert from 'node:assert/strict';
import {MonsterAudioState,normalizeWorldCue} from '../src/audio-monsters.mjs';
import {WorldSoundState} from '../src/audio-world.mjs';

test('Leviathan introduction, committed attack, substantial damage and death are distinct and bounded',()=>{
 const audio=new MonsterAudioState(),boss={id:'lev',speciesId:'sea-leviathan',x:10,y:0,z:-1,hp:1000,maxHp:1000,state:'wild'},state={time:0,creatures:[boss]};
 assert.deepEqual(audio.update(state),[]);
 boss.breach={phase:'warning'};state.time=1;assert.deepEqual(audio.update(state).map(e=>e.cue),['leviathan.call']);
 boss.breach=null;state.time=2;audio.update(state);boss.breach={phase:'warning'};state.time=6;assert.deepEqual(audio.update(state).map(e=>e.cue),['leviathan.coil']);
 boss.hp=990;state.time=7;assert.equal(audio.update(state).length,0);
 boss.hp=900;state.time=8;assert.deepEqual(audio.update(state).map(e=>e.cue),['leviathan.pain']);
 boss.hp=800;state.time=8.1;assert.deepEqual(audio.update(state),[]);
 boss.hp=0;boss.state='dead';state.time=9;assert.deepEqual(audio.update(state).map(e=>e.cue),['leviathan.death']);
 state.time=10;assert.deepEqual(audio.update(state),[]);
 audio.reset();assert.deepEqual(audio.update(state),[]);
});
test('new visible bosses introduce themselves; hidden Kraken bodies and disappearance do not make calls',()=>{
 const audio=new MonsterAudioState(),state={time:0,creatures:[]};audio.update(state);
 const kraken={id:'k',speciesId:'sea-kraken',krakenRevealed:false,x:0,y:0,z:-5,hp:100};state.creatures=[kraken];state.time=1;assert.deepEqual(audio.update(state),[]);
 kraken.krakenRevealed=true;state.time=2;assert.deepEqual(audio.update(state).map(e=>e.cue),['kraken.emerge']);
 state.creatures=[];state.time=3;assert.deepEqual(audio.update(state),[]);
});
test('all arms share their Kraken vocal identity; journal trim/Leviathan duplicates are suppressed',()=>{
 const state={encounters:[{id:'e',creatureId:'k',arms:[{id:'arm-a',tip:{x:4,y:5}}]}],creatures:[],events:[{type:'component-break',role:'cannon',time:2,x:1,y:3}]};
 assert.equal(normalizeWorldCue({cue:'kraken.grip',armId:'arm-a',position:{x:4,y:5}},state).sourceId,'k');
 assert.equal(normalizeWorldCue({cue:'kraken.arm',position:{x:4,y:5}},state).sourceId,'k');
 assert.equal(normalizeWorldCue({cue:'impact.metal',time:2,position:{x:1,y:3}},state).cue,'impact.metal-break');
 for(const cue of ['rigging.trim','leviathan.call','leviathan.coil'])assert.equal(normalizeWorldCue({cue},state),null);
});
test('rotation sounds follow measured local mechanism angles and stop after motion ends',()=>{
 const audio=new WorldSoundState(),weapon={id:'gun',x:1,y:0,yaw:0,pitch:0},sail={id:'sail',x:0,y:1,trim:0},ship={id:'boat',team:'a',x:0,y:0,phase:'sailing',cannons:[weapon],sails:[sail]},state={time:0,ships:[ship],crew:[],creatures:[]};
 assert.equal(audio.update(state).loops.size,0);
 state.time=.1;state.camera={yaw:1};assert.equal(audio.update(state).loops.size,0);
 assert.equal(audio.update(state,{ships:[{...ship,cannons:[{...weapon,yaw:2}]}]}).loops.size,0);
 weapon.yaw=.1;sail.trim=.1;state.time=.2;let cues=[...audio.update(state).loops.values()].map(v=>v.cue);assert.ok(cues.includes('weapon.rotate'));assert.ok(cues.includes('rigging.trim'));
 state.time=.6;assert.equal(audio.update(state).loops.size,0);
 weapon.pitch=.15;state.time=.7;assert.ok([...audio.update(state).loops.values()].some(v=>v.cue==='weapon.rotate'));
});
test('confirmed metal-hit particles play once, paired entry/exit contacts merge, and major breaks own their clang',()=>{
 const audio=new WorldSoundState(),state={time:0,ships:[],crew:[],creatures:[],effects:[],events:[]};audio.update(state);
 state.time=.1;state.effects=[{id:1,kind:'material-hit',material:'metal',x:1,y:2,z:1,age:0}];
 assert.deepEqual(audio.update(state).events.map(e=>e.cue),['impact.metal']);
 state.time=.15;state.effects.push({id:2,kind:'material-hit',material:'metal',x:1.3,y:2,z:1,age:0});assert.deepEqual(audio.update(state).events,[]);
 state.time=.3;state.effects=[];audio.update(state);state.time=.4;state.effects=[{id:1,kind:'material-hit',material:'metal',x:1,y:2,z:1,age:.3}];assert.deepEqual(audio.update(state).events,[]);
 state.time=.5;state.effects=[{id:3,kind:'material-hit',material:'wood',x:10,y:0,age:0}];assert.deepEqual(audio.update(state).events,[]);
 state.time=.9;state.events=[{type:'component-break',role:'anchor-body',time:.9,x:20,y:0}];state.effects=[{id:4,kind:'material-hit',material:'metal',x:20,y:0,age:0}];assert.deepEqual(audio.update(state).events,[]);
});
