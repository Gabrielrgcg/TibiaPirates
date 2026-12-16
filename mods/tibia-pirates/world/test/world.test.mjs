import test from 'node:test';
import assert from 'node:assert/strict';
import {PersistentWorld} from '../simulation.mjs';
import {WorldStore} from '../store.mjs';
import {lanternFixture} from '../../naval/test/helpers/lantern.mjs';
import {sourceToWorld} from '../../naval/src/lantern/map.mjs';
import {worldView} from '../web/view.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';

test('shoreline elevations retain their source floor for discovery and creature interest',()=>{
 const {world,store}=setup(),c=store.createCharacter('bank-owner',{name:'Bank Mariner',sex:'male'}),a=world.join('bank-owner',c.id);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:1296,height:990,chunks:[[18,18,0,1]]});geometry.install('18:18',{surfaces:[],solids:[],doors:[],banks:[[600,600,7,4644,256|8]]});world.land=new LandWorld(geometry);
 world.heroRuntime.sync(a,{x:600.1,y:600.5,z:.105});a.terrainSupport='bank';a.groundSurface={id:'bank',floor:7};world.flush(a.id);
 assert(world.character(a.id).map.includes('18:18:7'));
 world.spawnIndex.set('18:18:7',[{id:'bank-surface',type:'rat',x:600.1,y:600.5,z:.105,floor:7,respawn:60}]);world.think(.2);assert(world.monsters.has('bank-surface'));world.close();store.close();
});

function setup(){const atlas=lanternFixture();atlas.source=s=>sourceToWorld(s,atlas.layout);atlas.data={spells:[],monsters:[{id:'rat',name:'Rat',hp:20,experience:5,looktype:21,speed:134,armor:1,defense:1,hostile:true,attacks:[{type:'melee',interval:2,chance:100,min:0,max:8,range:1.5}],loot:[],defenses:[],summons:[]}],spawns:[],shop:{buy:{2120:50},sell:{2384:5}}};const store=new WorldStore(),world=new PersistentWorld({store,atlas,now:()=>100000});return {store,world,atlas};}

test('a blocked editor placement does not retain an active character or account lease',()=>{
 const {store,world}=setup(),c=store.createCharacter('editor-owner',{name:'Editor Mariner',sex:'male'}),clear=world.land.clearance.bind(world.land);world.land.clearance=()=>false;
 try{assert.throws(()=>world.join('editor-owner',c.id),/clear ground/);assert.equal(world.crew.length,0);assert.equal(world.characters.has(c.id),false);assert.equal(world.accounts.has('editor-owner'),false);assert.equal(store.db.prepare('SELECT account FROM world_leases WHERE account=?').get('editor-owner'),undefined);world.land.clearance=clear;assert.equal(world.join('editor-owner',c.id).id,c.id);}finally{world.land.clearance=clear;world.close();store.close();}
});
test('world supports 25 independent characters without granting ships, private snapshot leaks or match termination',()=>{
 const {store,world}=setup();for(let i=0;i<25;i++){const account='account:'+i,c=store.createCharacter(account,{name:'Mariner '+String.fromCharCode(65+i)+'on',sex:'male'});world.join(account,c.id);}
 assert.equal(world.crew.length,25);assert.equal(world.ships.length,0);assert.throws(()=>world.join('twenty-six','missing'),/full/);
 const state=world.snapshot(world.crew[0].id);assert.equal(state.crew.some(a=>'items'in a||'quests'in a||'account'in a),false);assert.equal(state.self.id,world.crew[0].id);assert.equal(worldView(state).id,'world:'+state.map.coast.land.revision);assert(Number.isFinite(state.frame.current.x));
 world.step(1/30);assert.equal(world.phase,'live');world.close();store.close();
});
test('MMO input rejects pirate abilities and positions; shared movement updates facing, flags and acknowledgement',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id),start=world.point(a);
 for(const input of [{innate:true},{heroId:'marauder'},{position:{x:1,y:1,z:1}},{fire:true},{card:true}])assert.throws(()=>world.input(a.id,input,1),/MMO|movement/);
 world.input(a.id,{moveX:1,moveY:1,run:true},2);world.step(1/30);const p=world.point(a);assert(p.x>start.x&&p.y>start.y);assert.equal(a.running,true);assert.equal(a.moving,true);assert(Math.abs(a.facing-Math.PI/4)<.01);assert.equal(a.acknowledgedInput.sequence,2);
 assert.throws(()=>world.command(a.id,{action:'reward',gold:100}),/Unknown/);world.close();store.close();
});
test('disconnect retains a combat-exposed character and duplicate login cannot replace it',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);world.update(a,d=>{d.combatUntil=world.epoch()+60;});world.disconnect(a.id);
 assert.equal(world.crew.length,1);assert.equal(a.connected,false);assert.throws(()=>world.join('owner',c.id),/already/);world.close();store.close();
});

test('a verified reconnect resumes the exposed actor instead of replacing health, position or combat state',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);world.update(a,d=>{d.hp=80;d.combatUntil=160;});const p=world.point(a);world.disconnect(a.id);const resumed=world.join('owner',c.id,{resume:true});assert.equal(resumed,a);assert.equal(resumed.hp,80);assert.deepEqual(world.point(resumed),p);assert.equal(world.character(c.id).combatUntil,160);assert.equal(world.crew.length,1);assert.equal(world.disconnected.has(a.id),false);world.close();store.close();
});
test('Rookgaard PvP safety does not prevent ordinary wilderness creatures from attacking',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);assert.equal(world.protected(a),true);world.place(a,{...world.point(a),x:world.point(a).x+12});const p=world.point(a),spawn={id:'rat-spawn',type:'rat',x:p.x+.8,y:p.y,floor:7,respawn:60};
 const key=Math.floor(spawn.x/32)+':'+Math.floor(spawn.y/32)+':7';world.spawnIndex.set(key,[spawn]);world.species.get('rat').attacks[0].min=8;world.random=()=>.99;world.rpg.random=()=>.99;assert.equal(world.safe(a),true);world.think(.2);assert(world.character(c.id).hp<150);assert.equal(world.character(c.id).combatUntil,160);world.close();store.close();
});

test('invalid rope casting consumes nothing and a repeated cast receipt cannot repeat healing or mana use',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);
 for(const s of [{id:'magic-rope',kind:'rope'},{id:'light-healing',kind:'heal',formula:{min:'10',max:'10'}}])world.rpg.spells.set(s.id,{...s,name:s.id,level:1,magicLevel:0,mana:5,soul:0,cooldown:2});
 world.update(a,d=>{d.spells=['magic-rope','light-healing'];d.maxMana=d.mana=20;d.hp=100;});world.land.interaction=()=>null;
 assert.throws(()=>world.command(a.id,{action:'cast',spellId:'magic-rope',receipt:'rope-one'}),/rope spot/i);assert.equal(world.character(a.id).mana,20);
 const request={action:'cast',spellId:'light-healing',receipt:'heal-one'};world.command(a.id,request);world.command(a.id,request);assert.equal(world.character(a.id).mana,15);assert.equal(world.character(a.id).hp,110);world.close();store.close();
});

test('native nested quest containers grant the server’s key metadata once per character',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);store.catalogue.items.set('2089',{id:2089,name:'copper key',stack:1,weight:10});const object={id:'native-test',kind:'native-chest',point:world.point(a),rewards:[{type:1988,children:[{type:2089,actionId:4601}]}]};world.content.objects.push(object);
 const request={action:'interact',targetId:object.id,receipt:'source-chest-one'},panel=world.command(a.id,request).container;world.command(a.id,request);assert.equal(store.amount(world.character(c.id),2089),0);world.command(a.id,{action:'transfer-item',uid:panel.items[0].uid,count:1,from:panel.location,to:{kind:'inventory'},sourceRevision:panel.revision,destinationRevision:world.character(c.id).inventoryRevision,receipt:'take-native-bag'});assert.equal(store.amount(world.character(c.id),2089),1);assert.equal(world.character(c.id).items.find(i=>i.type===2089).actionId,4601);assert.equal(world.command(a.id,{...request,receipt:'source-chest-two'}).container.items.length,0);world.close();store.close();
});

test('hunting experience follows actual damage and summoned offspring cannot farm experience or loot',()=>{
 const {store,world}=setup(),one=store.createCharacter('one',{name:'First Mariner',sex:'male'}),two=store.createCharacter('two',{name:'Second Mariner',sex:'male'}),a=world.join('one',one.id),b=world.join('two',two.id);for(const actor of [a,b])world.place(actor,{...world.point(actor),x:world.point(actor).x+20});const point=world.point(a),monster={id:'test-rat',type:'rat',...point,hp:20,maxHp:20,spawn:{respawn:60}};world.monsters.set(monster.id,monster);
 world.hitMonster(a,monster,6,'fire');world.hitMonster(b,monster,14,'fire');assert.equal(world.character(a.id).experience,1);assert.equal(world.character(b.id).experience,3);assert.equal(store.objects('corpse')[0].owner,b.id);
 const summoned={...monster,id:'test-summon',hp:20,summoned:'parent'};world.monsters.set(summoned.id,summoned);world.hitMonster(a,summoned,20,'fire');assert.equal(world.character(a.id).experience,1);assert.equal(store.objects('corpse').length,1);assert.equal(store.object(summoned.id),null);world.close();store.close();
});

test('dead characters acknowledge input releases without moving or spamming stale-input errors',()=>{const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);a.dead=true;const p=world.point(a);assert.equal(world.input(a.id,{moveX:1,run:true},1),true);assert.equal(a.input.moveX,0);assert.deepEqual(world.point(a),p);world.close();store.close();});

test('walking over a collision seam updates the authoritative support surface identifier',()=>{const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);world.place(a,{x:31.5,y:64.5,z:1.205});const before=a.terrainSupport;for(let i=0;i<30;i++){world.input(a.id,{moveX:1,run:true},i+1);world.step(1/30);}assert.notEqual(a.groundSurface.id,before);assert.equal(a.terrainSupport,a.groundSurface.id);world.close();store.close();});


test('forged ordinary item moves cannot access a depot remotely, including nested storage',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);world.update(a,d=>{const bag=d.items.find(i=>i.type===1988);store.moveItem(d,bag.uid,'depot');});const d=world.character(a.id),bag=d.items.find(i=>i.type===1988),food=d.items.find(i=>i.type===2666),club=d.items.find(i=>i.type===2382);
 for(const [uid,parent]of [[bag.uid,'inventory'],[food.uid,'inventory'],[club.uid,bag.uid],[club.uid,'depot']])assert.throws(()=>world.command(a.id,{action:'move-item',uid,parent,receipt:'depot-'+uid+parent}),/depot/i);assert.equal(store.inDepot(world.character(a.id),world.character(a.id).items.find(i=>i.uid===food.uid)),true);world.close();store.close();
});


test('shipyard delivery receipts are replay-safe and reject remote material reservations',()=>{
 const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id);world.update(a,d=>store.addItem(d,'world:timber',4));const request={action:'deliver-boat',npcId:'mara',type:'world:timber',count:4,receipt:'delivered-four'};assert.throws(()=>world.command(a.id,request),/closer|reach|nearby|same floor/i);world.place(a,world.content.npcs.find(n=>n.id==='mara').point);world.command(a.id,request);world.command(a.id,request);assert.equal(world.character(a.id).construction.materials['world:timber'],4);assert.equal(store.amount(world.character(a.id),'world:timber'),0);world.close();store.close();
});


test('private snapshots do not scan every world corpse or historical trade',()=>{const {store,world}=setup(),c=store.createCharacter('owner',{name:'Test Mariner',sex:'male'}),a=world.join('owner',c.id),objects=store.objects.bind(store);store.objects=kind=>{if(['corpse','trade'].includes(kind))throw Error('Whole-world snapshot scan');return objects(kind);};assert.equal(world.snapshot(a.id).self.id,a.id);world.close();store.close();});
test('world item views follow the current vessel pose instead of a cached ground position',()=>{const ship={id:'vessel',team:'vessel',x:10,y:20,heading:Math.PI/2},state={npcs:[],monsters:[],crew:[],ships:[ship],frame:{},map:{coast:{land:{revision:'fixture'}}},time:0,worldItems:[{id:'ground:fixture',uid:'coin',type:2148,count:1,position:{x:0,y:0,z:0},support:{shipId:ship.id,local:{x:1,y:0,z:.85}}}]};const first=worldView(state).worldItems[0].position;assert.equal(first.x,10);assert.equal(first.y,21);ship.x=13;const second=worldView(state).worldItems[0].position;assert.equal(second.x,13);assert.equal(second.y,21);assert(Number.isFinite(second.z));});

test('land creatures share a stationary rendering frame while players retain their own frames',()=>{
 const {store,world}=setup();
 try{
  const c=store.createCharacter('land-view',{name:'Land Mariner',sex:'male'}),a=world.join('land-view',c.id),state=world.snapshot(a.id);
  state.monsters=Array.from({length:32},(_,i)=>({id:'rat:'+i,name:'Rat',looktype:21,x:i,y:2,z:-.65}));
  const view=worldView(state),rats=view.crew.filter(actor=>actor.nativeLooktype===21);
  assert.equal(rats.length,32);assert.equal(new Set(rats.map(actor=>actor.team)).size,1);
  assert.deepEqual(rats.map(actor=>actor.worldPosition.x),state.monsters.map(m=>m.x));
  assert(view.ships.some(s=>s.team===rats[0].team));assert.notEqual(rats[0].team,a.team);
 }finally{world.close();store.close();}
});

test('town snapshots share nearby loot reads across ticks and refresh on writes and expiry',()=>{
 const {world,store}=setup();try{
  const c=store.createCharacter('loot-owner',{name:'Loot Mariner',sex:'male'}),a=world.join('loot-owner',c.id);
  let now=100,reads=0;world.now=()=>now*1000;
  const near=store.nearObjects.bind(store);store.nearObjects=(...args)=>{reads++;return near(...args);};
  const corpse={id:'loot-return',position:world.point(a),owner:a.id,expires:101,items:[]};
  const snapshot=()=>{world.time+=.1;return world.snapshot(a.id).loot;};
  snapshot();const first=reads;snapshot();assert.equal(reads,first);
  store.save('loot-owner',world.character(a.id));
  snapshot();assert.equal(reads,first,'saving character state leaves nearby loot summaries valid');
  store.putObject('corpse',corpse);assert(world.snapshot(a.id).loot.some(o=>o.id===corpse.id));
  now=101;assert(!snapshot().some(o=>o.id===corpse.id));
  now=100;assert(snapshot().some(o=>o.id===corpse.id));
  assert.throws(()=>store.atomic(()=>{
   store.deleteObject(corpse.id);assert(!world.snapshot(a.id).loot.length);throw Error('roll back');
  }),/roll back/);
  assert(world.snapshot(a.id).loot.some(o=>o.id===corpse.id));store.deleteObject(corpse.id);assert(!snapshot().length);
 }finally{world.close();store.close();}
});

test('watching a mapped hole activates a nearby cave monster and keeps distant cave spawns dormant',()=>{
 const {world,store}=setup();
 try{
  const c=store.createCharacter('shaft-owner',{name:'Shaft Mariner',sex:'male'}),a=world.join('shaft-owner',c.id);
  const geometry=new LandGeometry({version:1,revision:'c'.repeat(64),size:32,width:1296,height:990,chunks:[[18,18,0,1],[19,18,1,1]],holes:[[601,600,7]]});
  const slab=(x,y,w,h,f)=>[x,y,w,h,f===7?1.205:-.65,0,0,0,0,f];
  // The mainland exporter omits the source floor tile at an open shaft.
  geometry.install('18:18',{surfaces:[slab(596,596,12,4,7),slab(596,601,12,7,7),slab(596,600,5,1,7),slab(602,600,6,1,7),slab(596,596,12,12,8)],doors:[],solids:[]});
  geometry.install('19:18',{surfaces:[slab(608,596,8,12,7),slab(608,596,8,12,8)],doors:[],solids:[]});
  world.land=new LandWorld(geometry);world.place(a,{x:600.5,y:600.5,z:1.205});
  for(const x of [601,605,614,652]){
   const key=Math.floor(x/32)+':18:8',spawn={id:'cave-'+x,type:'rat',x:x+.5,y:600.5,z:-.65,floor:8,respawn:60};
   world.spawnIndex.set(key,[...(world.spawnIndex.get(key)??[]),spawn]);
  }
  const visible=world.actorVisible.bind(world);let distantSightChecks=0;
  world.actorVisible=(p,f,q,...args)=>{if(q.x===652.5)distantSightChecks++;return visible(p,f,q,...args);};
  world.think(.2);
  assert.equal(distantSightChecks,0,'distant spawn sites outside every viewer’s interest skip actor sight checks');
  assert.deepEqual(world.snapshot(a.id).monsters.map(m=>m.id),['cave-601']);
  assert.equal(world.monsters.has('cave-605'),false);assert.equal(world.monsters.has('cave-614'),false);
 }finally{world.close();store.close();}
});
