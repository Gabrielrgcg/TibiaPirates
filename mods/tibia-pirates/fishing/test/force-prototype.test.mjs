import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {makeCable,stepCable,cableOverload} from '../src/cables.mjs';
import {captureGate} from '../src/capture-rules.mjs';
import {speciesById,validateLoadout} from '../src/catalog.mjs';
import {createLoad} from '../../naval/src/rigid-body.mjs';
import {shipObjects,localToWorld} from '../../naval/src/naval-core.mjs';
import {canReachObject} from '../../naval/src/interaction.mjs';
function fixture(){const w=new FishingExpedition({forcePrototype:true,seed:860}),a=w.join('captain'),s=w.ships[0];w.start();return {w,a,s};}
function animal(w,id='sea-whale-shark'){const c=w.creatures.find(c=>c.speciesId===id)??w.spawnCreature(speciesById(id));Object.assign(c,{x:w.ships[0].x+20,y:w.ships[0].y,z:-4,vx:0,vy:0,vz:0});return c;}
function station(w,a,s,id){w.releaseActor(a);const o=shipObjects(s).find(o=>o.id===id);a.local={...o.stand};a.z=o.z;a.inputTime=w.time;assert.ok(w.interact(a.playerId??a.id,id));return o;}
test('prototype defaults off and creates bounded stock, six reachable cleats and showcase roster only when enabled',()=>{
 const old=new FishingExpedition();assert.equal(old.forcePrototype,false);assert.equal(old.ships[0].rigStock,undefined);
 const {w,s}=fixture();assert.deepEqual(s.rigStock,{rope:4,chain:2});assert.equal(shipObjects(s).filter(o=>o.kind==='fishing-cleat').length,6);
 for(const o of shipObjects(s).filter(o=>o.kind==='fishing-cleat'))assert.ok(canReachObject({local:o.stand,z:o.z},o,s));
 for(const id of ['sea-whale-shark','sea-orca','sea-sperm-whale'])assert.ok(w.creatures.some(c=>c.speciesId===id));assert.equal(w.creatures.length,old.creatures.length);
 assert.deepEqual(validateLoadout({rigStock:{rope:2,chain:4}}).rigStock,{rope:2,chain:4});assert.throws(()=>validateLoadout({rigStock:{rope:7,chain:-1}}));
});
test('prototype requires exhaustion even with low HP and preserves the old capture gate',()=>{
 const {w}=fixture(),c=animal(w);c.hp=1;c.stamina=c.maxStamina;assert.match(captureGate(c),/25%/);c.forcePrototype=false;assert.equal(captureGate(c),null);c.forcePrototype=true;c.stamina=c.maxStamina*.25;assert.equal(captureGate(c),null);
});
test('3D cable length and vertical forces use actual attachment depths without multiplying animal force',()=>{
 const {w,s}=fixture(),c=animal(w);Object.assign(c,{x:s.x+3,y:s.y,z:-4});const t=makeCable('test',s,c,{x:0,y:0,z:0},c,'rope','harpoon-port');assert.equal(t.length,5);t.length=4.9;
 const loads=new Map([[s.id,createLoad()],[c.id,createLoad()]]);assert.ok(stepCable(t,s,c,{},1/120,loads));assert.ok(loads.get(c.id).z>0);assert.ok(Math.abs(loads.get(s.id).x+loads.get(c.id).x)<1e-8);
});
test('overload has a readable accumulation window, decay, immediate shocks and immediate cuts',()=>{
 const t={tension:110,breakingForce:100,depthAware:true};for(let i=0;i<8;i++)assert.equal(cableOverload(t,.08),false);assert.equal(cableOverload(t,.12),true);
 t.overload=.4;t.tension=50;assert.equal(cableOverload(t,.1),false);assert.ok(Math.abs(t.overload-.2)<1e-8);t.tension=151;assert.equal(cableOverload(t,.001),true);
});
test('firing reserves finite stock and successful landing recovers only intact control spools',()=>{
 const {w,a,s}=fixture(),c=animal(w);station(w,a,s,'harpoon-port');a.input={aimX:c.x,aimY:c.y,aimZ:c.z};assert.ok(w.fireHarpoon(s,s.harpoons.find(h=>h.id===a.stationId),a));assert.equal(s.rigStock.rope,3);
 const t=w.hookCreature(c,'harpoon-port',c);assert.ok(t);assert.equal(s.rigStock.rope,3);w.prototype.recover(c,s);assert.equal(s.rigStock.rope,4);
});
test('hold R transfers an attached line to a free same-side cleat and keeps cable extension',()=>{
 const {w,a,s}=fixture(),c=animal(w);station(w,a,s,'harpoon-port');const t=w.hookCreature(c,'harpoon-port',c),before=Math.hypot(c.x-localToWorld(s,t.mount).x,c.y-localToWorld(s,t.mount).y,c.z-(t.mount.z??0))-t.length;
 a.input={reload:true};w.prototype.control(1);assert.equal(t.weaponId,'harpoon-port');a.inputTime=w.time;w.prototype.control(1);assert.match(t.weaponId,/cleat-port/);
 const p=localToWorld(s,t.mount);assert.ok(Math.abs(Math.hypot(c.x-p.x,c.y-p.y,c.z-t.mount.z)-t.length-before)<1e-7);assert.ok(!w.cables.some(l=>l.weaponId==='harpoon-port'));
});
test('docking checks leader, departure, speed, dwell and preserves exactly the banked catch set',()=>{
 const {w,a,s}=fixture();assert.throws(()=>w.prototype.dock(a.playerId),/leave|harbor|ready/i);s.x+=30;w.prototype.control(.1);s.x-=30;s.vx=2;w.prototype.control(3);assert.throws(()=>w.prototype.dock(a.playerId),/speed|ready|seconds/i);
 s.vx=0;w.prototype.control(2.01);w.cargo.push({creatureId:'cargo',speciesId:'sea-bluefin-tuna',value:100,name:'Tuna'});assert.ok(w.prototype.dock(a.playerId));assert.equal(w.phase,'finished');assert.equal(w.result.reason,'returned');assert.equal(w.result.value,100);assert.equal(s.phase,'returned');assert.throws(()=>w.prototype.dock(a.playerId));
});
test('prototype timeout loses unbanked catches; ordinary timed settlement remains unchanged',()=>{
 const {w}=fixture();w.cargo.push({creatureId:'cargo',value:100});assert.equal(w.finish().value,0);const old=new FishingExpedition();old.phase='live';old.cargo.push({value:100});assert.equal(old.finish().value,100);
});
test('competition crews bank independently and cannot dock rivals or lose already banked value',()=>{
 const w=new FishingCompetition({forcePrototype:true,teams:['azure','coral'],crewSize:1});w.join('a',{team:'azure'});w.join('b',{team:'coral'});w.start();const s=w.ships[0];s.x+=30;w.prototype.control(.1);s.x-=30;s.vx=s.vy=0;w.prototype.control(2.01);w.cargoByTeam.azure.push({creatureId:'one',value:100});assert.ok(w.prototype.dock('a'));assert.equal(w.phase,'live');assert.equal(w.standings()[0].value,100);w.finish();assert.equal(w.result.teams.find(t=>t.team==='azure').catches.length,1);assert.equal(w.result.teams.find(t=>t.team==='coral').catches.length,0);
});
test('identical taut parallel lines share equilibrium load and a slack line carries none',()=>{
 function solve(count){const s={id:'s',x:0,y:0,heading:0,vx:0,vy:0,turnRate:0,mass:1000,centerOfMass:{x:0,y:0},forcePrototype:true},c={id:'c',x:10,y:0,z:0,vx:0,vy:0,vz:0,heading:0,turnRate:0,mass:50,centerOfMass:{x:0,y:0}},lines=Array.from({length:count},(_,i)=>makeCable('l'+i,s,c,{x:0,y:0,z:0},c,'chain','h'+i));
 for(let i=0;i<2400;i++){const loads=new Map([[s.id,createLoad()],[c.id,createLoad()]]);for(const l of lines)assert.ok(stepCable(l,s,c,{},1/120,loads));c.vx+=(600+loads.get(c.id).x-c.vx*20)/c.mass/120;c.x+=c.vx/120;}
 return lines[0].tension;}
 assert.ok(Math.abs(solve(1)-600)<2);assert.ok(Math.abs(solve(2)-300)<2);assert.ok(Math.abs(solve(3)-200)<2);
 const {w,s}=fixture(),c=animal(w),l=makeCable('slack',s,c,{x:0,y:0,z:0},c,'rope','h');l.length+=2;const loads=new Map([[s.id,createLoad()],[c.id,createLoad()]]);stepCable(l,s,c,{},.01,loads);assert.equal(l.tension,0);
});
test('ordinary simulation advances windup and fatigue; vertical cable impulses are not overwritten',()=>{
 const {w,s}=fixture(),c=animal(w);w.creatures=[c];w.hookCreature(c,'harpoon-port',c);w.hookCreature(c,'harpoon-starboard',c);
 let phases=new Set();for(let i=0;i<1200;i++){w.step(1/120);if(c.fight)phases.add(c.fight.phase);assert.ok([c.x,c.y,c.z,c.vz].every(Number.isFinite));}assert.ok(phases.has('windup'));assert.ok(phases.has('surge'));
 c.stamina=c.maxStamina*.2;c.fight=null;const low=c.stamina;w.prototype.fight(c,speciesById(c.speciesId),.1,createLoad());const before=c.vz;w.prototype.depth(c,speciesById(c.speciesId),.1,{z:1000});assert.ok(c.vz>before);assert.ok(c.stamina<=low+.01);assert.equal(c.fight.phase,'exhausted');
});
test('stock and attachments survive snapshots and reconnect without replenishment',()=>{
 const {w,a,s}=fixture(),c=animal(w),line=w.hookCreature(c,'harpoon-port',c);line.overload=.4;const stock={...s.rigStock};w.leave(a.playerId);w.reconnect(a.playerId);assert.deepEqual(s.rigStock,stock);assert.equal(line.overload,.4);const snapshot=w.snapshot();snapshot.ships[0].rigStock.rope=99;assert.deepEqual(s.rigStock,stock);
});
test('bots conserve finite spools until the target is inside harpoon range',()=>{
 const {w,s}=fixture(),c=animal(w),a=w.crew.find(a=>a.bot);w.assignBot(a.id,{job:'harpoon',targetId:c.id,side:'port'});station(w,a,s,'harpoon-port');c.x=s.x+150;a.inputTime=w.time;assert.equal(w.crewStep(a,s,.033).fire,false);assert.deepEqual(s.rigStock,{rope:4,chain:2});
});
test('prototype net bots wait for a tired large target before adding trawl drag',()=>{
 const {w,s}=fixture(),a=w.crew.find(a=>a.bot);w.assignBot(a.id,{job:'net',side:'port'});station(w,a,s,'net-port');assert.equal(w.crewStep(a,s,.033).reload,false);const c=animal(w);w.hookCreature(c,'harpoon-port',c);c.stamina=c.maxStamina*.3;assert.equal(w.crewStep(a,s,.033).reload,true);
});
test('mixed rope and chain carry different stiffness shares and payouts relieve load',()=>{
 const {w,s}=fixture(),c=animal(w);c.z=0;c.vx=c.vy=0;s.vx=s.vy=0;const mount={x:0,y:0,z:0},rope=makeCable('r',s,c,mount,c,'rope','a'),chain=makeCable('c',s,c,mount,c,'chain','b');rope.length-=.1;chain.length-=.1;
 const loads=new Map([[s.id,createLoad()],[c.id,createLoad()]]);stepCable(rope,s,c,{},.01,loads);stepCable(chain,s,c,{},.01,loads);assert.ok(chain.tension>rope.tension*2);const before=rope.tension;stepCable(rope,s,c,{payOut:true},.1,loads);assert.ok(rope.tension<before);
});
test('two net operators overcome a load that stalls a solo operator',()=>{
 const {w,a,s}=fixture();station(w,a,s,'net-port');w.sternNets.deploy(s);s.sternNet.ropes.forEach(r=>r.tension=300);a.input={reel:true};a.inputTime=w.time;const before=s.sternNet.distance;w.sternNets.control(1);assert.equal(s.sternNet.distance,before);
 const other=w.crew.find(c=>c.bot);station(w,other,s,'net-starboard');other.input={reel:true};other.inputTime=w.time;w.sternNets.control(1);assert.ok(s.sternNet.distance<before-.39);other.input={payOut:true};w.sternNets.control(1);assert.ok(s.sternNet.distance>before);
});
test('remote or disconnected actors cannot transfer or operate a cleated line',()=>{
 const {w,a,s}=fixture(),c=animal(w),t=w.hookCreature(c,'harpoon-port',c);station(w,a,s,'harpoon-port');a.input={reload:true};a.local.x=0;a.local.y=0;w.prototype.control(3);assert.equal(t.weaponId,'harpoon-port');station(w,a,s,'harpoon-port');a.input={reload:true};a.disconnected=true;w.prototype.control(3);assert.equal(t.weaponId,'harpoon-port');
});
test('recovery phases reduce swimming effort without damping already applied cable forces',()=>{
 const {w}=fixture(),c=animal(w);w.hookCreature(c,'harpoon-port',c);c.fight={phase:'recovery',elapsed:0,cycle:0,exhaustedAt:null};const one={x:0,y:0,torque:0},two={x:10000,y:20000,torque:0};w.prototype.fight(structuredClone(c),speciesById(c.speciesId),0,one);w.prototype.fight(structuredClone(c),speciesById(c.speciesId),0,two);assert.ok(Math.abs(two.x-one.x-10000)<1e-7);assert.ok(Math.abs(two.y-one.y-20000)<1e-7);
});
test('landed animals spend stamina on body-level struggles instead of pulling forever',()=>{
 const {w}=fixture(),c=animal(w);c.state='secured';c.stamina=10;w.prototype.fight(c,speciesById(c.speciesId),5,createLoad());assert.ok(c.stamina<10);
});
test('net bots stow an empty rig after landing when no control lines remain',()=>{
 const {w,s}=fixture(),a=w.crew.find(a=>a.bot),c=animal(w);w.sternNets.deploy(s);c.state='secured';w.cables=[{shipId:s.id,targetId:c.id,tow:true}];w.assignBot(a.id,{job:'net',side:'port'});station(w,a,s,'net-port');assert.equal(w.crewStep(a,s,.033).reload,true);
});
test('showcase profiles expose distinct warned runs, turns and depth behavior',()=>{
 for(const id of ['sea-whale-shark','sea-orca','sea-sperm-whale']){const {w}=fixture(),c=animal(w,id),s=speciesById(id);w.hookCreature(c,'harpoon-port',c);const observed=new Set();for(let i=0;i<160;i++){w.time+=.1;w.prototype.fight(c,s,.1,createLoad());observed.add(c.fight.phase);}for(const phase of ['run','windup','surge','recovery'])assert.ok(observed.has(phase),id+' '+phase);assert.ok(w.events.some(e=>e.type==='creature-surge-warning'));}
});
test('production immutable metadata reuses detached station descriptors and regular snapshots remain independent',()=>{
 const {w,s}=fixture(),one=w.snapshot({immutableMetadata:true}),two=w.snapshot({immutableMetadata:true});assert.equal(one.ships[0].netStations,two.ships[0].netStations);assert.notEqual(one.ships[0].netStations,s.netStations);const regular=w.snapshot();regular.ships[0].netStations[0].x=999;assert.notEqual(s.netStations[0].x,999);
});
test('an exhausted airborne Leviathan keeps its scripted flight and cannot be net captured midair',async()=>{
 const {LEVIATHAN}=await import('../src/leviathan.mjs');const {w,s}=fixture(),c=animal(w,'sea-leviathan');assert.ok(w.leviathans.begin(c,s,0,()=>0));w.time=LEVIATHAN.warning+.1;w.stepLeviathans(.033);assert.equal(c.breach.phase,'leaping');c.stamina=0;c.state='exhausted';assert.match(captureGate(c),/water|flight|air/i);w.time+=.1;w.stepLeviathans(.033);assert.equal(c.breach.phase,'leaping');
});
test('intact retrieval requires the actual attached point within 3 m, not merely a nearby part of a long body',()=>{
 const {w,a,s}=fixture(),c=animal(w);Object.assign(c,{x:s.x+2,y:s.y,z:0,heading:0});const t=w.hookCreature(c,'harpoon-port',c),o=shipObjects(s).find(o=>o.id==='cleat-port-0');t.weaponId=o.id;t.mount={x:o.x,y:o.y,z:o.z+.2};t.anchor.x=5;station(w,a,s,o.id);a.input={reload:true};w.prototype.control(2);assert.ok(w.cables.includes(t));
});
test('prototype mounted work cannot spend a selected handheld net or release its station',()=>{
 const {w,a,s}=fixture();station(w,a,s,'harpoon-port');a.heroLoadout.itemId='net';const before=a.abilities.netCharges;w.input(a.playerId,{itemSlot:3,utility:true,aimX:s.x+10,aimY:s.y,aimZ:0},1);w.step(.033);assert.equal(a.stationId,'harpoon-port');assert.equal(a.abilities.netCharges,before);
});
test('a launcher cannot reserve another spool while its previous harpoon is still in flight',()=>{
 const {w,s}=fixture(),weapon=s.harpoons[0];assert.ok(w.prototype.reserve(s,weapon));const stock={...s.rigStock};assert.equal(w.prototype.reserve(s,weapon),false);assert.deepEqual(s.rigStock,stock);w.prototype.missed({team:s.team,weaponId:weapon.id});assert.ok(w.prototype.reserve(s,weapon));
});

test('banked competition crew cannot be damaged, displaced or selected as combat targets',()=>{
 const w=new FishingCompetition({forcePrototype:true,teams:['azure','coral'],crewSize:1}),a=w.join('a',{team:'azure'});w.join('b',{team:'coral'});w.start();const s=w.ships[0];s.x+=30;w.prototype.control(.1);s.x-=30;s.vx=s.vy=0;w.prototype.control(2.01);w.prototype.dock('a');const hp=a.hp,impulse={...a.knockback};assert.equal(w.damageActor(a,100,'coral'),false);assert.equal(a.hp,hp);assert.equal(w.knockbackActor(a,{x:10,y:10},1),false);assert.deepEqual(a.knockback,impulse);assert.equal(w.heroRuntime.enemy(a,'coral'),false);
});
