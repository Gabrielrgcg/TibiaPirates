import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {SPECIES} from '../src/marine-species.mjs';
import {CUES,EVENT_CUES,CREATURE_AUDIO} from '../src/audio-catalog.mjs';
import {attenuation,audioPoint,loadSettings,chooseVictim,CueReceiver,occluded,terrainAudioBlockers,audioAssetFile} from '../src/audio-policy.mjs';
import {AudioJournal} from '../src/audio-journal.mjs';
import {PirateAudioEngine} from '../src/audio-engine.mjs';
import {synthesize} from '../scripts/generate-audio.mjs';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {createPiratesGateway} from '../../gateway/server.mjs';

test('audio falloff has a plateau and exact cutoff independent of source level',()=>{
 const cue=CUES['weapon.cannon'];
 assert.equal(attenuation(cue,0),cue.volume);assert.equal(attenuation(cue,6),cue.volume);
 assert.equal(attenuation(cue,178),cue.volume*.5);
 assert.equal(attenuation(cue,350),0);assert.equal(attenuation(cue,351),0);
 assert.equal(attenuation({...cue,radius:700},0),cue.volume);
 assert.deepEqual(audioPoint({x:3,y:4,z:5}),{x:3,y:5,z:-4});
});
test('settings migrate master and mute without trusting corrupt values',()=>{
 assert.equal(loadSettings({getItem:()=>'{"volume":0.3,"muted":true}'}).volume,.3);
 assert.equal(loadSettings({getItem:()=>'{"volume":0.3,"muted":true}'}).muted,true);
 assert.equal(loadSettings({getItem:()=>'{"volume":4,"output":"invalid"}'}).volume,1);
 assert.equal(loadSettings({getItem:()=>{throw Error();}}).output,'headphones');
});
test('receiver baselines entry/reconnect, deduplicates and changes epochs',()=>{
 const receiver=new CueReceiver(),cue=id=>({id,time:1,cue:'weapon.cannon'});
 assert.deepEqual(receiver.receive({epoch:'a',events:[cue(1)]},1),[]);
 assert.deepEqual(receiver.receive({epoch:'a',events:[cue(1),cue(2)]},1).map(c=>c.id),[2]);
 assert.deepEqual(receiver.receive({epoch:'a',events:[cue(2)]},1),[]);
 receiver.reset();assert.deepEqual(receiver.receive({epoch:'a',events:[cue(3)]},1),[]);
 assert.deepEqual(receiver.receive({epoch:'b',events:[cue(4)]},1),[]);
 assert.deepEqual(receiver.receive({epoch:'b',events:[{...cue(5),time:0}]},4),[]);
});
test('voice priority protects critical cues and respects positional budget',()=>{
 const voices=Array.from({length:32},(_,i)=>({priority:i===0?100:10,spatial:i<24,started:i}));
 assert.notEqual(chooseVictim(voices,{priority:80,spatial:true}),voices[0]);
 assert.equal(chooseVictim(voices,{priority:1,spatial:false}),false);
 assert.equal(chooseVictim([],{priority:1,spatial:false}),null);
});
test('journal captures emitter position and bounds retained cues by age and priority',()=>{
 const world={time:0,ships:[{id:'s',team:'azure',x:10,y:20,heading:0,cannons:[{id:'gun',x:2,y:1}]}],crew:[],creatures:[]};
 const journal=new AudioJournal();journal.event(world,'cannon',{team:'azure',weaponId:'gun'});
 world.ships[0].x=100;assert.equal(journal.snapshot(world).events[0].position.x,12);
 for(let i=0;i<150;i++)journal.add(world,'crew.step',{x:i,y:0,z:1});
 assert.equal(journal.snapshot(world).events.length,96);
 assert.ok(journal.snapshot(world).events.some(c=>c.cue==='weapon.cannon'));
 world.time=3;assert.equal(journal.snapshot(world).events.length,0);
});
test('hidden Kraken bodies never leak ambient locations; disclosed arm events use their tip',()=>{
 const creature={id:'hidden',speciesId:'sea-kraken',x:10,y:10,z:-4,krakenRevealed:false};
 const world={time:0,ships:[],crew:[],creatures:[creature],krakens:{arm:()=>({id:'arm',tip:{x:20,y:30,z:4}})}};
 const journal=new AudioJournal();journal.snapshot(world);world.time=10;assert.equal(journal.snapshot(world).events.length,0);
 journal.event(world,'tentacle-impact',{armId:'arm'});assert.deepEqual(journal.snapshot(world).events[0].position,{x:20,y:30,z:4});
});
test('storm thunder survives snapshot cadence crossing a physics tick boundary',()=>{
 const world={time:16.98,phase:'live',ships:[{id:'s',x:10,y:20}],crew:[],creatures:[],environment:{effectsAt:()=>({seaState:'storm'})}};
 const journal=new AudioJournal();journal.snapshot(world);world.time=17.08;
 assert.equal(journal.snapshot(world).events.filter(e=>e.cue==='weather.thunder').length,1);
 world.time=17.18;assert.equal(journal.snapshot(world).events.filter(e=>e.cue==='weather.thunder').length,1);
});
test('inventory covers every emitted event, effect and creature without fake shark roars',async()=>{
 for(const directory of ['../src/','../../fishing/src/'])for(const file of await readdir(new URL(directory,import.meta.url))){
  if(!file.endsWith('.mjs')||file.startsWith('audio-'))continue;
  const code=await readFile(new URL(directory+file,import.meta.url),'utf8');
  for(const [,event]of code.matchAll(/\bemit\(['"]([\w-]+)['"]/g))assert.ok(Object.hasOwn(EVENT_CUES,event),event);
 }
 for(const species of SPECIES){assert.ok(CREATURE_AUDIO[species.id],species.id);for(const cue of Object.values(CREATURE_AUDIO[species.id]))if(cue)assert.ok(CUES[cue],cue);}
 assert.equal(CREATURE_AUDIO['sea-great-white-shark'].call,null);
 assert.notEqual(CREATURE_AUDIO['sea-blue-whale'].call,CREATURE_AUDIO['sea-humpback-whale'].call);
 for(const cue of Object.values(CUES)){assert.ok(cue.description&&cue.trigger);assert.ok(cue.variants>=3);assert.ok(cue.radius===0||cue.radius>cue.near);}
});
test('terrain muffling intersects blockers, not arbitrary distant geometry',()=>{
 const islands=[{x:5,y:0,radius:1}];
 assert.equal(occluded({x:0,y:0},{x:10,y:0},islands),true);
 assert.equal(occluded({x:0,y:3},{x:10,y:3},islands),false);
 const blockers=terrainAudioBlockers({map:{islands:[{id:'reef',x:5,y:0,radius:1},{id:'ice',x:100,y:0,radius:2}]},icebergs:[{id:'ice',x:4,y:6}]});
 assert.equal(blockers[1].radius,2);assert.equal(blockers[1].x,4);
 assert.equal(occluded({x:0,y:0},{x:10,y:0},blockers),true);
 assert.equal(occluded({x:0,y:6},{x:10,y:6},blockers),true);
});

function audioFixture({decode}={}){
 const param=()=>({value:0,setTargetAtTime(value){this.value=value;},cancelScheduledValues(){}}),node=()=>({connect(){},disconnect(){}});
 const context={state:'running',currentTime:0,destination:node(),resume:async()=>{},suspend:async()=>{context.state='suspended';},close:async()=>{},
  createGain:()=>({...node(),gain:param()}),createDynamicsCompressor:()=>({...node(),threshold:param(),ratio:param(),knee:param(),attack:param(),release:param()}),
  createWaveShaper:node,createBiquadFilter:()=>({...node(),frequency:param(),Q:param()}),
  createPanner:()=>({...node(),positionX:param(),positionY:param(),positionZ:param()}),
  createBufferSource:()=>({...node(),playbackRate:param(),start(){},stop(){this.onended?.();}}),
  decodeAudioData:decode??(async()=>({length:22050,numberOfChannels:1}))};
 context.listener=Object.fromEntries(['position','forward','up'].flatMap(k=>['X','Y','Z'].map(a=>[k+a,param()])));
 const engine=new PirateAudioEngine({storage:null,contextFactory:()=>context,fetchImpl:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)})});
 engine.registerBank(new URL('../assets/audio/',import.meta.url),CUES);engine.ensure();return {engine,context};
}
test('generic playback preserves authored pitch without implicit random variation',async()=>{
 const {engine}=audioFixture();
 const shot=await engine.play('weapon.cannon',{position:{x:1,y:0,z:1},rate:1,variant:0});
 assert.equal(shot.source.playbackRate.value,1);engine.dispose();
});

test('one blast cannot stack the same wood fracture through break and breach aliases',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',sourceId:'boat-a',position:{x:1,y:0,z:1},variant:0};
 assert.ok(await engine.play('hull.break',options));assert.equal(await engine.play('hull.breach',options),false);
 assert.ok(await engine.play('hull.breach',{...options,sourceId:'boat-b'}));assert.equal(engine.stats().voices,2);engine.dispose();
});

test('a preempted flood loop cannot restart every audio update',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',sourceId:'boat-a',position:{x:1,y:0,z:1},variant:0};
 const voice=await engine.play('hull.flood',options);assert.ok(voice);engine.stop(voice,0);
 for(let i=0;i<20;i++)assert.equal(await engine.play('hull.flood',options),false);
 assert.ok(await engine.play('hull.flood',{...options,sourceId:'boat-b'}));engine.dispose();
});
test('sail direction changes replace the prior sound only on that ship',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',position:{x:1,y:0,z:1},sourceId:'boat',variant:0};
 const first=await engine.play('rigging.deploy',options);assert.ok(first);
 const reverse=await engine.play('rigging.fold',options);assert.ok(reverse);assert.equal(first.stopping,true);assert.equal(engine.stats().voices,1);
 assert.ok(await engine.play('rigging.deploy',{...options,sourceId:'other'}));assert.equal(engine.stats().voices,2);engine.dispose();
});
test('Kraken vocals share a cooldown across arms while distinct bosses stay independent',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',position:{x:1,y:0,z:1},sourceId:'kraken-a',variant:0};
 assert.ok(await engine.play('kraken.arm',options));assert.equal(await engine.play('kraken.grip',options),false);
 assert.ok(await engine.play('kraken.grip',{...options,sourceId:'kraken-b'}));engine.dispose();
});
test('Kraken emergence preempts arm vocals but duplicate introductions and immediate arm calls stay silent',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',position:{x:1,y:0,z:1},sourceId:'kraken',variant:0};
 const arm=await engine.play('kraken.arm',options);assert.ok(arm);
 assert.ok(await engine.play('kraken.emerge',options));assert.equal(arm.stopping,true);
 assert.equal(await engine.play('kraken.emerge',options),false);assert.equal(await engine.play('kraken.grip',options),false);engine.dispose();
});
test('a late arm decode cannot replace a newer Kraken introduction',async()=>{
 const decodes=[],{engine}=audioFixture({decode:()=>new Promise(resolve=>decodes.push(resolve))}),options={owner:'voyage',position:{x:1,y:0,z:1},sourceId:'kraken',variant:0};
 const arm=engine.play('kraken.arm',options);await new Promise(resolve=>setImmediate(resolve));
 const introduction=engine.play('kraken.emerge',options);await new Promise(resolve=>setImmediate(resolve));
 decodes[1]({length:22050,numberOfChannels:1});assert.ok(await introduction);
 decodes[0]({length:22050,numberOfChannels:1});assert.equal(await arm,false);assert.equal([...engine.voices][0].id,'kraken.emerge');engine.dispose();
});
test('Leviathan death can interrupt a prior vocal rather than being lost to its cooldown',async()=>{
 const {engine}=audioFixture(),options={owner:'voyage',position:{x:1,y:0,z:1},sourceId:'leviathan',variant:0};
 const introduction=await engine.play('leviathan.call',options);assert.ok(introduction);
 assert.ok(await engine.play('leviathan.death',options));assert.equal(introduction.stopping,true);assert.equal(engine.stats().voices,1);engine.dispose();
});

test('moving loops follow emitters and release voices when out of hearing range',async()=>{
 const {engine}=audioFixture();engine.update({position:{x:0,y:0,z:1},yaw:0});
 const voice=await engine.play('ambient.wake',{owner:'test',position:{x:2,y:0,z:1},sourceId:'boat'});assert.ok(voice);
 assert.equal(voice.highpass.type,'highpass');assert.equal(voice.highpass.frequency.value,180);
 engine.update({sources:new Map([['boat',{x:20,y:0,z:1}]])});assert.equal(voice.position.x,20);
 engine.update({sources:new Map([['boat',{x:100,y:0,z:1}]])});assert.equal(engine.stats().voices,0);
 engine.dispose();
});
test('pending playback is invalidated on scene disposal and decoded cache stays bounded',async()=>{
 let finish;const {engine}=audioFixture({decode:()=>new Promise(resolve=>{finish=resolve;})});
 const play=engine.play('ui.click',{owner:'leaving'});await new Promise(resolve=>setImmediate(resolve));engine.stopOwner('leaving');finish({length:22050,numberOfChannels:1});assert.equal(await play,false);assert.equal(engine.stats().voices,0);engine.dispose();
 const next=audioFixture({decode:async()=>({length:2*1024*1024,numberOfChannels:1})}).engine;
 await next.preload(Object.keys(CUES).slice(0,12));assert.ok(next.stats().decodedBytes<=32*1024*1024);next.dispose();
});
test('paused and hidden audio drops new playback, resumes loops through scene reconciliation',async()=>{
 const {engine}=audioFixture();const voice=await engine.play('ambient.ocean',{owner:'voyage'});assert.ok(voice);
 engine.update({paused:true});assert.equal(voice.gain.gain.value,0);
 engine.setHidden(true);assert.equal(engine.stats().voices,0);assert.equal(await engine.play('ui.click'),false);engine.setHidden(false);engine.dispose();
});
test('every bank WAV and shared cue matches its recipe, budget, channels and loop seams',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../assets/audio/manifest.json',import.meta.url)));
 assert.ok(manifest.bytes<=16*1024*1024);const files=new Set(Object.values(CUES).flatMap(cue=>Array.from({length:cue.variants},(_,take)=>audioAssetFile(cue,take))));assert.equal(manifest.assets.length,files.size);assert.deepEqual(new Set(manifest.assets.map(a=>a.file)),files);
 for(const cue of Object.values(CUES))for(let variant=0;variant<3;variant++){
  const file=await readFile(new URL('../assets/audio/'+audioAssetFile(cue,variant),import.meta.url));
  assert.ok(file.equals(synthesize(cue,variant)),cue.id);assert.equal(file.toString('ascii',0,4),'RIFF');
  assert.equal(file.readUInt16LE(22),cue.bus==='ambience'&&!cue.radius?2:1);
  let peak=0;for(let i=44;i<file.length;i+=2)peak=Math.max(peak,Math.abs(file.readInt16LE(i)));assert.ok(peak<=14746&&peak>1000,cue.id);
  if(cue.loop){const channels=file.readUInt16LE(22);for(let c=0;c<channels;c++)assert.ok(Math.abs(file.readInt16LE(44+c*2)-file.readInt16LE(file.length-channels*2+c*2))<4000,cue.id+' loop seam');}
 }
});
test('standalone naval, standalone fishing and gateway serve the audio bank with correct MIME',async()=>{
 for(const [app,path]of [[createShipWarsServer(),'/assets/audio/weapon.cannon-0.wav'],[createFishingServer(),'/modules/naval/assets/audio/call.blue-0.wav'],[createPiratesGateway({store:{}}),'/modules/naval/assets/audio/ambient.ocean-0.wav']]){
  try{const address=await app.listen(0,'127.0.0.1'),url=`http://127.0.0.1:${address.port}${path}`,response=await fetch(url);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'audio/wav');assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii',0,4),'RIFF');const head=await fetch(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);}finally{await app.close();}
 }
});
