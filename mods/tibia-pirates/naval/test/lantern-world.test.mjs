import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LanternStore} from '../src/lantern/store.mjs';
import {LanternWorld} from '../src/lantern/world.mjs';
import {lanternFixture} from './helpers/lantern.mjs';
import {OBJECTIVES} from '../src/lantern/catalog.mjs';
import {shipObjects} from '../src/naval-core.mjs';
const setup=()=>{const store=new LanternStore(),map=lanternFixture(),world=new LanternWorld({store,atlas:map});return {store,world,map};};
test('a saved legacy pirate falls back to the standard player without erasing world progress',()=>{
 const {store,world}=setup();try{
  store.mutate('legacy',p=>{p.heroId='corsair';p.completed.push('mara');});
  assert.equal(world.join('legacy',{profileId:'legacy'}).heroId,'adventurer');
  assert.ok(store.load('legacy').completed.includes('mara'));
  assert.equal(world.join('forged',{profileId:'other',heroId:'corsair'}),null);
 }finally{store.close();}
});
test('new captains stand on the island and cannot complete distant, elevated, or unearned objectives',()=>{
 const {store,world}=setup();try{
  const a=world.join('alice',{profileId:'alice'});assert.ok(a.terrainSupport);
  assert.equal(world.command('alice',{action:'interact',site:'mara'}).ok,false);
  const site=world.sites.find(s=>s.id==='mara');world.place(a,site);
  assert.equal(world.command('alice',{action:'interact',site:'mara'}).ok,true);
  assert.ok(store.load('alice').completed.includes('mara'));
  assert.equal(world.command('alice',{action:'interact',site:'tower'}).ok,false);
  a.worldPosition.z=site.z+3;assert.equal(world.command('alice',{action:'interact',site:'mara'}).ok,false);
 }finally{store.close();}
});
test('cooperation credits eligible nearby captains without skipping personal construction',()=>{
 const {store,world}=setup();try{
  const a=world.join('alice',{profileId:'alice'}),b=world.join('bob',{profileId:'bob',crew:'alice'});
  store.complete('alice','mara');store.complete('bob','mara');
  const s=world.sites.find(s=>s.id==='wreck');world.place(a,s);world.place(b,{...s,x:s.x+1});
  assert.ok(world.command('alice',{action:'interact',site:s.id}).ok);
  for(let i=0;i<35;i++)world.step(.1);
  assert.ok(store.load('alice').completed.includes('beach-planks'));assert.ok(store.load('bob').completed.includes('beach-planks'));
  assert.ok(!store.load('bob').completed.includes('hull-1'));
 }finally{store.close();}
});
test('ordinary waters block friendly damage and fresh captains cannot launch a veteran ship',()=>{
 const {store,world}=setup();try{
  const a=world.join('alice',{profileId:'alice'}),b=world.join('bob',{profileId:'bob'}),hp=b.hp;
  assert.equal(world.damageActor(b,50,a.team),false);assert.equal(b.hp,hp);
  const p=world.point(b);world.cannonExplosion({...p,x:p.x+.5,z:p.z+.55},a.team);
  assert.equal(b.knockback.x,0,'Friendly cannon fire cannot throw another captain off a dock');assert.equal(b.hp,hp);
  assert.equal(world.attachHarpoon({team:a.team},world.ships.find(s=>s.team===b.team),p,'ship'),false);
  assert.equal(world.command('alice',{action:'depart'}).ok,false);
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('alice',o.id);
  assert.equal(world.command('bob',{action:'depart'}).ok,false);
 }finally{store.close();}
});
test('recovery restores permanent progress and finite simulation time never ends the world',()=>{
 const {store,world}=setup();try{
  const a=world.join('alice',{profileId:'alice'});store.complete('alice','mara');
  world.place(a,{x:100,y:40,z:1.205});world.killActor(a,'overboard');world.step(.1);
  assert.equal(a.dead,false);assert.ok(store.load('alice').completed.includes('mara'));
  world.time=999999;world.step(.1);assert.equal(world.phase,'live');
 }finally{store.close();}
});
test('the ghost-vessel finale grants only eligible world captains a durable, unique victory',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice'});
  store.mutate('alice',p=>p.completed.push('lens','ghost-signal'));
  world.startGhost();assert.equal(world.ghostActive,true);
  world.damageHulls([{ship:world.hostileShip,amount:999999,attackingTeam:actor.team}]);world.step(.1);
  assert.ok(store.load('alice').completed.includes('ghost-victory'));
  const reputation=store.load('alice').reputation;world.step(.1);assert.equal(store.load('alice').reputation,reputation);
  assert.ok(!store.load('bob').completed.includes('ghost-victory'));
 }finally{store.close();}
});
test('a completed captain can board from the landing without the pier floor obstructing the sea target',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice'});
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'&&!['trial-buoy','launch-trial'].includes(o.id)))store.complete('alice',o.id);
  world.place(actor,world.sites.find(s=>s.id==='mara'));
  const result=world.command('alice',{action:'depart'});assert.ok(result.ok,result.error);assert.equal(actor.terrainSupport,null);
  const helm=shipObjects(world.ships[0]).find(o=>o.kind==='helm');actor.local={...helm.stand};
  assert.ok(world.interact('alice',helm.id),'Boarding resets the land elevation so ship stations are reachable');
 }finally{store.close();}
});
test('the active public salvage event uses its event identity and validates physical recovery',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice'});store.mutate('alice',p=>p.completed.push('thais-arrival'));
  world.now=()=>0;const event=world.publicEvent('alice');assert.equal(event.id,'floating-salvage');
  assert.equal(world.command('alice',{action:'public-event'}).ok,false);
  world.board(actor);const ship=world.ships.find(s=>s.team===actor.team);Object.assign(ship,{x:event.x,y:event.y,vx:0,vy:0});
  const result=world.command('alice',{action:'public-event'});assert.ok(result.ok,result.error);assert.equal(world.publicEvent('alice'),null);
 }finally{store.close();}
});
test('a crewmate cannot replace the captain’s live ship with their own refit',()=>{
 const {store,world}=setup();try{
  world.join('alice',{profileId:'alice'});const guest=world.join('bob',{profileId:'bob',crew:'alice'});
  for(const o of OBJECTIVES.filter(o=>o.chapter==='rookgaard'))store.complete('bob',o.id);
  store.mutate('bob',p=>p.salvage=10000);world.place(guest,world.sites.find(s=>s.id==='mara'));
  const result=world.command('bob',{action:'refit',revision:0,operations:[{action:'expand',axis:'length'}]});assert.equal(result.ok,false);
  assert.match(result.error,/captain|own ship/i);assert.equal(store.load('bob').boat.length,7);
 }finally{store.close();}
});
test('construction requires a real, selected hammer swing rather than a truthy forged input',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice'});store.complete('alice','mara');store.complete('alice','beach-planks');
  const site=world.sites.find(s=>s.id==='hull-bow');world.place(actor,site);assert.ok(world.command('alice',{action:'interact',site:site.id}).ok);
  world.input('alice',{hammer:'yes'},1);for(let n=0;n<35;n++)world.step(.1);assert.ok(!store.load('alice').completed.includes('hull-1'));
  world.input('alice',{hammer:true,itemSlot:3},2);world.step(.1);world.input('alice',{itemSlot:3},3);for(let n=0;n<10;n++)world.step(.1);assert.ok(store.load('alice').completed.includes('hull-1'));
 }finally{store.close();}
});
test('walking from the wreck to the first hull project keeps the captain on the pier throughout construction',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice',heroId:'adventurer'});store.complete('alice','mara');store.complete('alice','beach-planks');world.place(actor,world.sites.find(s=>s.id==='wreck'));
  const site=world.sites.find(s=>s.id==='hull-bow'),support=world.land.support(site);let sequence=0;
  const step=(input,seconds)=>{for(let n=0;n<Math.ceil(seconds*30);n++){world.input('alice',input,++sequence);world.step(1/30);}};
  step({landTarget:{x:site.x,y:site.y,surfaceId:support.id},run:true},.2);
  for(let t=0;t<90;t+=.1){if(Math.hypot(world.point(actor).x-site.x,world.point(actor).y-site.y)<1.3)break;step({run:true},.1);}step({},.2);
  assert.ok(world.command('alice',{action:'interact',site:site.id}).ok);step({hammer:true,itemSlot:3},.1);step({},3.3);
  assert.ok(store.load('alice').completed.includes('hull-1'));assert.ok(actor.terrainSupport);assert.ok(Math.hypot(world.point(actor).x-site.x,world.point(actor).y-site.y)<3);
 }finally{store.close();}
});
test('a captain can jump and land on Rookgaard before completing the ship',()=>{
 const {store,world}=setup();try{
  const actor=world.join('alice',{profileId:'alice'});world.place(actor,{x:94,y:45,z:1.205});
  world.input('alice',{jump:true},1);world.step(.1);world.step(.1);world.input('alice',{jump:false},2);world.step(1/30);
  assert.ok(actor.flight);world.step(1/30);assert.ok(actor.flight,'The unfinished-ship guard must let an ordinary land jump finish');
  for(let i=0;i<100;i++)world.step(1/30);assert.ok(actor.terrainSupport);assert.ok(Math.hypot(world.point(actor).x-94,world.point(actor).y-45)<1);
 }finally{store.close();}
});
