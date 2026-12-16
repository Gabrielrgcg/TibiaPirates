import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
import {breakDeck,stepFlooding,DECK_DAMAGE} from '../src/deck-damage.mjs';
import {CUES} from '../src/audio-catalog.mjs';
import {AudioJournal} from '../src/audio-journal.mjs';
import {DeckLeakGeometry,MAX_LEAK_EMITTERS} from '../src/deck-leaks.mjs';
import {WorldSoundState} from '../src/audio-world.mjs';
import {splashGeometry,isImpactSplash} from '../src/water-splash.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {readFileSync} from 'node:fs';

const fixture=()=>{const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}});world.crew=[];return {world,ship:world.ships[1]};};
test('one mortar breach produces one compact water burst rather than a crown per broken tile',()=>{
 const {world,ship}=fixture(),point=localToWorld(ship,{x:0,y:0}),holes=breakDeck(world,ship,{...point,z:.85},'azure');
 assert.ok(holes.length>1);const bursts=world.effects.filter(e=>e.kind==='splash');assert.equal(bursts.length,1);assert.equal(bursts[0].style,'deck-breach');assert.ok(bursts[0].life<=.6);
});
test('flooding retains exact authoritative damage without repeated transient effects',()=>{
 const {world,ship}=fixture();ship.deckHoles=Array.from({length:9},(_,x)=>({x,y:0,z:.85,team:'azure'}));let damage=0;world.damage=(_ship,amount)=>damage+=amount;
 for(let i=0;i<120;i++)stepFlooding(world,ship,1/30);
 assert.ok(Math.abs(damage-DECK_DAMAGE.floodCap*4)<1e-8);assert.equal(world.effects.length,0);assert.equal(world.audio.events.length,0);
});
test('flooding uses synthesized flow with quiet gain and bounded restart cadence',()=>{
 const cue=CUES['hull.flood'];assert.equal(cue.recipe,'water');assert.equal(cue.recording,undefined);assert.equal(cue.loop,true);assert.ok(cue.volume<=.14);assert.ok(cue.cooldown>=1000);
 for(let take=0;take<cue.variants;take++){const wav=readFileSync(new URL(`../assets/audio/hull.flood-${take}.wav`,import.meta.url));assert.equal(wav.readInt16LE(44),wav.readInt16LE(wav.length-2),'native PCM loop seam is exact');}
});
test('break and breach reports from one vessel share one fracture group; other ships stay independent',()=>{
 const {world,ship}=fixture(),journal=new AudioJournal();journal.event(world,'component-break',{shipId:ship.id,role:'hull'});journal.event(world,'deck-breach',{shipId:ship.id});
 assert.ok(journal.events.every(e=>e.sourceId===ship.id));assert.equal(CUES['hull.break'].cooldownGroup,CUES['hull.breach'].cooldownGroup);assert.ok(CUES['hull.break'].cooldownGroup);
});

test('connected holes share stable geometry; repair, removal and changed floors invalidate it',()=>{
 const leaks=new DeckLeakGeometry(),ship={id:'boat',phase:'sailing',x:10,y:20,heading:.2,heave:0,deckHoles:[{x:0,y:0,z:.85},{x:1,y:0,z:.85},{x:4,y:0,z:.85}]};
 const first=leaks.prepare([ship],0,()=>0);assert.equal(first.length,2);assert.equal(first.reduce((n,f)=>n+f.cells,0),3);assert.equal(first[0].lines.length,3);
 const opening=first[0].opening,quad=first[0].quad,lines=first[0].lines;ship.x+=1;ship.heading+=.1;
 const next=leaks.prepare([ship],.1,()=>.1);assert.equal(next[0],first[0]);assert.equal(next[0].opening,opening);assert.equal(next[0].quad,quad);assert.equal(next[0].lines,lines);assert.equal(leaks.builds,1);assert.equal(next[0].position.z,.125);
 ship.deckHoles[0].progress=.5;leaks.prepare([ship],.15,()=>.1);assert.equal(leaks.builds,1,'repair progress does not rebuild unchanged holes');
 for(const f of next)for(const p of [...f.quad,...f.lines.flat()])assert.ok(Math.hypot(p.x-f.position.x,p.y-f.position.y)<.45);
 ship.deckHoles.splice(1,1);assert.equal(leaks.prepare([ship],.2,()=>0).length,2);assert.equal(leaks.builds,2);
 leaks.prepare([],1,()=>0);assert.equal(leaks.entries.size,0);leaks.dispose();
});

test('many disconnected breaches have a bounded decorative emitter budget without dropping damage holes',()=>{
 const leaks=new DeckLeakGeometry(),ship={id:'boat',phase:'sailing',x:0,y:0,heading:0,deckHoles:Array.from({length:40},(_,i)=>({x:i*2,y:0,z:.85}))};
 assert.equal(leaks.prepare([ship],0,()=>0).length,MAX_LEAK_EMITTERS);assert.equal(ship.deckHoles.length,40);leaks.dispose();assert.equal(leaks.entries.size,0);
});

test('roof damage stays silent and dry; lower water leaks stop when repaired or sinking',()=>{
 const audio=new WorldSoundState(),leaks=new DeckLeakGeometry(),ship={id:'boat',phase:'sailing',x:0,y:0,heading:0,layout:{version:2,construction:constructionHull(11,5,'two-deck').construction},deckHoles:[{x:0,y:0,z:4}]};
 const state={time:0,ships:[ship],crew:[]};assert.equal(audio.update(state).loops.has('boat:flood'),false);assert.equal(leaks.prepare([ship],0,()=>0).length,0);
 ship.deckHoles.push({x:0,y:0,z:.85});state.time=.1;const sound=audio.update(state);assert.equal([...sound.loops.values()].filter(l=>l.cue==='hull.flood').length,1);assert.equal(sound.events.length,0);assert.equal(leaks.prepare([ship],.1,()=>0)[0].covered,false,'an upper opening exposes the lower leak');
 ship.deckHoles.shift();assert.equal(leaks.prepare([ship],.2,()=>0)[0].covered,true,'intact upper floors cover lower leaks in P45');
 ship.deckHoles=[];state.time=.3;assert.equal(audio.update(state).loops.has('boat:flood'),false);assert.equal(leaks.prepare([ship],.3,()=>0).length,0);
 ship.phase='sinking';ship.deckHoles=[{x:0,y:0,z:.85}];state.time=.4;assert.equal(audio.update(state).loops.has('boat:flood'),false);assert.equal(leaks.prepare([ship],.4,()=>0).length,0);
});

test('breaking only an upper floor does not allocate a water impact below its intact lower deck',()=>{
 const {world,ship}=fixture();ship.classId='custom';ship.layout={version:2,construction:constructionHull(11,5,'two-deck').construction};
 const point=localToWorld(ship,{x:0,y:1}),holes=breakDeck(world,ship,{...point,z:6},'azure');
 assert.ok(holes.length>0);assert.ok(holes.every(h=>h.z===4));assert.equal(world.effects.filter(e=>e.kind==='splash').length,0);
});

test('compact breach impacts preserve ordinary splashes and reject legacy repeating crowns',()=>{
 const compact={kind:'splash',style:'deck-breach',breachShipId:'boat',x:0,y:0,z:0,age:.1,life:.55,scale:.65,seed:1};
 const shape=splashGeometry(compact);assert.equal(shape.triangles.length,0);assert.equal(shape.lines.length,8);assert.ok(shape.droplets.length<=6);assert.equal(isImpactSplash(compact),true);assert.equal(isImpactSplash({...compact,style:undefined}),false);
 const ordinary={...compact,style:undefined,breachShipId:undefined,life:1.6};assert.equal(isImpactSplash(ordinary),true);assert.equal(splashGeometry(ordinary).triangles.length,48);
});
