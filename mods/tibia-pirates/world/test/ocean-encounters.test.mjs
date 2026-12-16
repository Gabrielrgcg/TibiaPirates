import test from 'node:test';
import assert from 'node:assert/strict';
import {createClassicRules} from '../classic.mjs';
import {predatorMouth} from '../../naval/src/crew-aftermath.mjs';
import {testWorld} from './helpers/world.mjs';
import {LandWorld,LandGeometry} from '../../naval/src/land-world.mjs';

function ocean(t){
 const fixture=testWorld(),{world}=fixture;
 t.after(fixture.close);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:1296,height:990,chunks:[[19,18,0,1]]});
 geometry.install('19:18',{surfaces:[[612,592,24,16,.8,0,0,0,0,7]],solids:[],doors:[]});
 world.land=new LandWorld(geometry);
 return fixture;
}

test('one shark approaches exposed swimmers across navigable water and stops biting on escape',t=>{
 const {world,a}=ocean(t),p={x:600,y:600,z:.15};
 world.enterWater(a,p,world.waterContact(p,7));
 world.random=()=>0;
 world.ocean.roll();
 world.ocean.roll();
 const sharks=[...world.monsters.values()].filter(m=>m.type==='ocean-tiger-shark');
 assert.equal(sharks.length,1);
 const shark=sharks[0],start=Math.hypot(shark.x-p.x,shark.y-p.y);
 assert.ok(start>=12);
 for(let i=0;i<160&&a.hp===a.maxHp;i++){world.time+=.1;world.ocean.update(.1,new Map());}
 assert.ok(Math.hypot(shark.x-p.x,shark.y-p.y)<start);
 assert.ok(a.hp<a.maxHp);
 world.place(a,{x:614,y:600,z:.8});
 const hp=a.hp;
 for(let i=0;i<100;i++){world.time+=.1;world.ocean.update(.1,new Map());}
 assert.equal(a.hp,hp);
});

test('a pirate hull carries three combatants and two different weapons without creating player property',t=>{
 const {world,store}=ocean(t);
 const ship=world.ocean.launch({x:580,y:600,heading:0});
 assert.equal(ship.cannons.length,1);
 assert.equal(ship.harpoons.length,1);
 assert.equal([...world.monsters.values()].filter(m=>m.vessel===ship.id).length,3);
 assert.equal(world.fleet.capture(ship),undefined);
 assert.equal(store.objects('ship').length,0);
});

function sharkAttack(t){
 const {world,a}=ocean(t),p={x:600,y:600,z:.15};
 world.update(a,c=>{c.hp=c.maxHp=1000;});
 world.enterWater(a,p,world.waterContact(p,7));
 const spawn=(x,y)=>{const m=world.ocean.monster('ocean-tiger-shark',{x,y,z:0});world.ocean.sharks.add(m);return m;};
 const shark=spawn(599,600);shark.nextAttack=0;
 const step=(n=1)=>{for(let i=0;i<n;i++)world.step(.1);};
 return {world,a,shark,spawn,step};
}

test('a living swimmer is held at the jaw, takes timed damage, and leaves shared blood on the water',t=>{
 const {world,a,shark,step}=sharkAttack(t);step();
 assert.equal(a.water.carrierId,shark.id);
 const first=a.hp;assert.ok(first<a.maxHp);
 const start={...a.water};world.input(a.id,{moveY:1,dive:true},1);step(9);
 assert.equal(a.hp,first);assert.ok(Math.hypot(a.water.x-start.x,a.water.y-start.y)>.4);
 const jaw=predatorMouth(shark);assert.ok(Math.hypot(a.water.x-jaw.x,a.water.y-jaw.y,a.water.z-jaw.z)<.01);
 step(2);assert.ok(first-a.hp>=100);
 const state=world.snapshot(a.id);assert.ok(state.bloodClouds.length>=2);
 assert.equal(state.monsters.find(m=>m.id===shark.id).feeding.phase,'carry');
 step(20);assert.equal(a.water.carrierId,undefined);assert.ok(a.hp>0);
});

test('a damaging counter-hit breaks the grip and buys space even with a second shark in reach',t=>{
 const {world,a,shark,spawn,step}=sharkAttack(t);step();
 const second=spawn(shark.x,shark.y);second.nextAttack=0;
 world.hitMonster(a,shark,0,'fire');assert.equal(a.water.carrierId,shark.id);
 world.character(a.id).skills.fist.level=80;world.rpg.random=()=>.8;
 world.command(a.id,{action:'target',targetId:shark.id});step();
 assert.ok(shark.hp<shark.maxHp);assert.equal(a.water.carrierId,undefined);
 const hp=a.hp;step(20);assert.equal(a.hp,hp);
 assert.ok(Math.hypot(shark.x-a.water.x,shark.y-a.water.y)>4);
 world.random=()=>0;world.ocean.roll();world.ocean.roll();
 assert.equal(world.ocean.sharks.size,3,'blood draws an extra shark but nearby packs are capped');
 world.place(a,{x:615,y:600,z:.8});step(140);
 assert.equal(world.bloodClouds.length,0);assert.equal(a.hp,hp);
});

test('removing a shark releases its swimmer immediately and a deep diver cannot be bitten from the surface',t=>{
 const {world,a,shark,spawn,step}=sharkAttack(t);step();
 world.removeMonster(shark.id);assert.equal(a.water.carrierId,undefined);
 const other=spawn(599,600);other.nextAttack=0;
 a.water.diving=true;a.water.z-=4;world.heroRuntime.sync(a,a.water);a.sharkGraceUntil=0;
 const health=a.hp;step(3);assert.equal(a.hp,health);assert.equal(a.water.carrierId,undefined);
 step(23);assert.equal(a.water.carrierId,other.id);assert.ok(Math.abs(a.water.z-other.z)<.2);
 assert.ok(other.z<-2);
});

test('a submerged jaw cannot pull a diver through an obstacle below the line of sight',t=>{
 const {world,a,shark}=sharkAttack(t);
 a.water.diving=true;a.water.z=shark.z=-3;world.heroRuntime.sync(a,a.water);
 const jaw=predatorMouth(shark);
 world.land.sweep=(from,to)=>Math.abs(to.x-jaw.x)<.01&&Math.abs(from.x-to.x)>.01;
 world.ocean.swim(shark,0,[a]);
 assert.equal(a.water.carrierId,undefined);assert.equal(a.hp,a.maxHp);
});

test('a fatal bite releases the swimmer and runs ordinary death recovery during a naval fight',async t=>{
 const {world,a,shark,step}=sharkAttack(t);
 world.rpg.classic=await createClassicRules();t.after(()=>world.rpg.classic.close());
 world.atlas.cities[0].spawn={x:615,y:600,z:.8};world.character(a.id).hp=a.hp=1;
 const geometry=world.land.geometry,loads=[];
 geometry.descriptors.set('18:18',[18,18,0,1]);geometry.descriptors.set('18:19',[18,19,0,1]);
 geometry.readChunk=([x,y])=>{loads.push(x+':'+y);return {surfaces:[],solids:[],doors:[]};};
 world.tethers.push({id:'other-line',team:'raider',targetId:'boat'});
 step();assert.equal(a.dead,true);assert.equal(a.water,null);assert.equal(shark.feeding,null);
 assert.ok(world.store.objects('corpse').length);
 step(12);assert.ok(a.dead);assert.ok(loads.includes('18:19'),'town terrain is prepared during the respawn countdown');
 step(50);assert.equal(a.dead,false);
});

test('a cold town sector loads and indexes placements in separate countdown steps',t=>{
 const {world}=ocean(t),geometry=world.land.geometry,events=[];
 geometry.readChunk=()=>{events.push('load');return {surfaces:[],solids:[],doors:[]};};
 geometry.descriptors.set('18:18',[18,18,0,1]);
 geometry.hasPlacements=true;
 geometry.placementChunk=()=>events.push('placements');
 assert.equal(geometry.warmChunk('18:18'),false);
 assert.deepEqual(events,['load']);
 assert.equal(geometry.warmChunk('18:18'),true);
 assert.deepEqual(events,['load','placements']);
});

test('town return streams terrain and surveys shore habitat on separate ticks',t=>{
 const {world}=ocean(t),geometry=world.land.geometry;
 geometry.readChunk=()=>({surfaces:[],solids:[],doors:[]});
 geometry.descriptors.set('18:18',[18,18,0,1]);
 world.atlas.cities[0].spawn={x:606,y:600,z:0,floor:7};
 const loads=[],surveys=[],footings=[],startSize=world.monsters.size,load=geometry.warmChunk.bind(geometry);
 const rat={id:'return-rat',type:'rat',x:605.5,y:600.5,z:.8,floor:7};
 world.spawnIndex.set('18:18:7',[rat]);
 const support=world.land.support.bind(world.land);
 world.land.support=(p,...args)=>{if(p.x===rat.x&&p.y===rat.y)footings.push(world.time);return support(p,...args);};
 geometry.warmChunk=key=>{loads.push(world.time);return load(key);};
 world.reefCrabs.prepare=()=>{surveys.push(world.time);return null;};
 world.queueTownTerrain({},world.time+6);
 for(let i=0;i<12;i++){world.time+=1/30;world.warmTownTerrain();}
 assert.ok(loads.length&&surveys.length);
 assert.ok(surveys.every(time=>!loads.includes(time)));
 assert.equal(footings.length,1);
 assert.ok(!loads.includes(footings[0])&&!surveys.includes(footings[0]));
 assert.equal(world.monsters.size,startSize);
});

test('sharks beyond sight approach drifting blood and lose the trail when it expires',t=>{
 const {world,a,shark,step}=sharkAttack(t);
 world.place(a,{x:615,y:600,z:.8});Object.assign(shark,{x:530,y:600,heading:Math.PI});
 world.aftermath.blood({x:595,y:600});step(30);
 assert.ok(shark.x>540);assert.ok(world.bloodClouds[0].age>2.9);
 step(95);assert.equal(world.bloodClouds.length,0);
});

function playerVessel(world,a){
 const c=world.character(a.id);
 c.boat={id:'owned-boat',name:'Test cutter',owner:c.id,pvp:false,crew:[],hp:1200,cargo:[],trial:{},status:'afloat',position:{x:580,y:600,heading:0},harbor:'thais'};
 const s=world.restoreBoat(c);
 world.fleet.attach(a,s,{x:-1,y:0});
 return s;
}

test('mainland milestone gates pirate targeting, and consent is unnecessary for returning fire',t=>{
 const {world,a}=ocean(t),ship=playerVessel(world,a);
 world.random=()=>0;world.ocean.roll();
 assert.equal(world.ocean.raiders.size,0);
 world.character(a.id).journey={milestones:{mainland:{at:1}}};
 world.ocean.roll();world.ocean.roll();
 assert.equal(world.ocean.raiders.size,1);
 const [raid]=world.ocean.raiders.values();
 assert.equal(world.canDamageShip(a,raid.ship),true);
 assert.equal(world.canDamageShip(a,ship),false);
 world.safePoint=()=>true;
 assert.equal(world.ocean.eligibleShot(raid.ship,ship),false);
 assert.equal(world.canDamageShip(a,raid.ship),false);
});

test('cannon and harpoon fire from their mounts, hit a moving ship, and release at protection',t=>{
 const {world,a}=ocean(t),ship=playerVessel(world,a);
 world.character(a.id).journey={milestones:{mainland:{at:1}}};
 const raider=world.ocean.launch({x:580,y:624,heading:0});
 const raid=world.ocean.raiders.get(raider.id);
 const hp=ship.hp;
 ship.vx=.3;
 for(const gunner of raid.crew.slice(1))world.ocean.gun(raider,gunner,ship,.1);
 assert.deepEqual(world.projectiles.map(p=>p.kind),['cannon','harpoon']);
 // Move the hull while the rounds are in flight.
 for(let i=0;i<250;i++){
  world.time+=.01;ship.x+=ship.vx*.01;world.fleet.projectileStep(.01);
 }
 assert.ok(ship.hp<hp);
 assert.equal(world.tethers.length,1);
 const loads=new Map([ship,raider].map(s=>[s.id,{x:0,y:0,torque:0}]));
 ship.y-=1;world.ocean.tethers(.1,loads);
 assert.ok(world.tethers[0].tension>0);
 assert.ok(loads.get(ship.id).y>0);
 const line=structuredClone(world.tethers[0]);
 ship.y-=10;world.ocean.tethers(.1,loads);assert.equal(world.tethers.length,0);
 world.tethers.push(line);world.safePoint=()=>true;
 world.ocean.tethers(.1,loads);assert.equal(world.tethers.length,0);
 const before=ship.hp;world.ocean.impact({kind:'cannon',team:raider.id},ship,ship,null);assert.equal(ship.hp,before);
});

test('two crew walk onto the bank, fight, and surviving crew return to their own sailing ship',t=>{
 const {world,a}=ocean(t);
 world.place(a,{x:616,y:600,z:.8});
 world.update(a,c=>{c.hp=c.maxHp=10000;});
 const ship=world.ocean.launch({x:607,y:600,heading:0}),raid=world.ocean.raiders.get(ship.id);
 raid.nextLanding=0;
 let seen=false,ashore=false,returned=false;
 for(let i=0;i<1100;i++){
  world.step(.1);
  if(raid.mode==='patrol')seen=true;
  if(!ashore&&raid.crew.slice(1).every(m=>!m.aboard&&!m.crossing&&m.x>=612)){
   ashore=true;
   assert.equal(raid.crew[0].aboard,true);
   world.hitMonster(a,raid.crew[1],1000,'fire');
  }
  if(ashore&&raid.mode==='sailing'){returned=true;break;}
 }
 assert.ok(seen,'approached shoreline and anchored');assert.ok(ashore,'both patrollers walked ashore');
 assert.ok(returned,'departure after surviving patrol returned');
 assert.ok(a.hp<a.maxHp,'shore patrol struck the witness');
 assert.ok(raid.crew[2].aboard);assert.equal(world.monsters.has(raid.crew[1].id),false);
 assert.ok(world.store.objects('corpse').length);assert.equal(world.store.objects('spawn').length,0);
});


test('nearby swimmers share one roll and a slow approach cannot cross a bank',t=>{
 const {world,a,store}=ocean(t),c=store.createCharacter('guest',{name:'Second Swimmer',sex:'male'});
 store.change('guest',c.id,d=>{d.position={x:614,y:600,z:.8};});
 const b=world.join('guest',c.id);
 for(const [i,actor] of [a,b].entries()){const p={x:600+i,y:600,z:.15};world.enterWater(actor,p,world.waterContact(p,7));}
 let rolls=0;world.random=()=>{rolls++;return .9;};
 world.ocean.roll();assert.equal(rolls,1);
 // First bearing is due east across the fixture island. A different bearing must be used.
 world.random=()=>0;world.ocean.roll();
 const [shark]=world.ocean.sharks;assert.ok(shark.y!==600);
 assert.ok(world.snapshot(a.id).monsters.some(m=>m.id===shark.id));
 assert.ok(world.snapshot(b.id).monsters.some(m=>m.id===shark.id));
 world.leave(b.id);world.join('guest',b.id);
 assert.ok(world.snapshot(b.id).monsters.some(m=>m.id===shark.id));
 world.rpg.random=()=>0;
 world.hitMonster(a,shark,1000,'fire');
 assert.equal(world.character(a.id).experience,20);
 const corpse=store.objects('corpse')[0];assert.equal(corpse.items[0].type,2666);
 world.enterWater(a,corpse.position,world.waterContact(corpse.position,7));
 const opened=world.command(a.id,{action:'approach',intent:'open',targetId:corpse.id,receipt:'open-shark'});
 assert.equal(opened.container.items[0].type,2666);
 assert.equal(store.objects('spawn').length,0);
});

test('a blocked route home keeps the hull anchored and a sunken hull leaves its shore party alive',t=>{
 const {world,a}=ocean(t);world.place(a,{x:622,y:600,z:.8});
 const ship=world.ocean.launch({x:607,y:600,heading:0}),raid=world.ocean.raiders.get(ship.id);
 raid.nextLanding=0;
 const stepUntil=(check,n)=>{for(let i=0;i<n&&!check();i++)world.step(.1);assert.ok(check(),JSON.stringify({mode:raid.mode,landing:raid.landing,crew:raid.crew.map(m=>[m.x,m.y,m.z,m.crossing,m.aboard])}));};
 stepUntil(()=>raid.crew.slice(1).every(m=>!m.aboard&&!m.crossing&&m.x>614),700);
 const move=world.land.move.bind(world.land);
 world.land.move=(m,...args)=>m.ocean?{point:m,support:null,blockedIds:[]}:move(m,...args);
 raid.leaveAt=world.time;
 for(let i=0;i<30;i++)world.step(.1);
 assert.equal(raid.mode,'returning');assert.ok(world.anchors.get(raid.anchor));
 world.land.move=move;
 world.sinkShip(ship);
 assert.equal(ship.phase,'sinking');assert.equal(world.store.objects('corpse').length,0);
 assert.equal(world.monsters.has(raid.guard.id),false);
 for(const m of raid.crew.slice(1))assert.equal(world.monsters.get(m.id),m);
});

test('a cannonball can miss a vessel that moves after launch',t=>{
 const {world,a}=ocean(t),target=playerVessel(world,a);
 world.character(a.id).journey={milestones:{mainland:{at:1}}};
 const ship=world.ocean.launch({x:580,y:624,heading:0});
 world.ocean.gun(ship,world.ocean.raiders.get(ship.id).crew[1],target,.1);
 assert.equal(world.projectiles.length,1);
 const hp=target.hp;target.x+=15;
 for(let i=0;i<650;i++)world.fleet.projectileStep(.01);
 assert.equal(world.projectiles.length,0);assert.equal(target.hp,hp);
});
