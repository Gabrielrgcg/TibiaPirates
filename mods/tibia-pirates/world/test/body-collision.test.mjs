import {test} from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {LocalWalker} from '../../naval/src/client-motion.mjs';
import {worldView} from '../web/view.mjs';

function fixture(t,{wall=false,ledge=false}={}){
 const f=testWorld();t.after(()=>f.close());const {world,a,store}=f;
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[0,0,ledge?13.5:32,32,1.205,0,0,0,0,7]],solids:wall?[[13,0,.1,32,1.205,5,0,'wall']]:[],doors:[]});
 world.land=new LandWorld(g);world.content.npcs=[];world.nextThink=world.nextSave=Infinity;
 world.place(a,{x:12,y:12,z:1.205});const c=store.createCharacter('second',{name:'Second Mariner',sex:'male'});store.change('second',c.id,d=>{d.position={x:12.4,y:12,z:1.205};});const b=world.join('second',c.id);world.place(b,{x:12.4,y:12,z:1.205});
 let sequence=0;return {...f,b,tick(input={}){world.input(a.id,input,++sequence);world.step(1/30);}};
}
test('authoritative player movement pushes another player without contact damage',t=>{
 const {world,a,b,tick}=fixture(t);const hp=[a.hp,b.hp];for(let i=0;i<20;i++)tick({moveX:1});
 assert.ok(world.point(b).x>13);assert.ok(world.point(b).x-world.point(a).x>=.4-1e-5);assert.deepEqual([a.hp,b.hp],hp);
});
test('fixed town NPCs stop players and cannot be displaced',t=>{
 const {world,a,b,tick}=fixture(t);world.place(b,{x:20,y:20,z:1.205});const npc={id:'trader',role:'trader',point:{x:12.6,y:12,z:1.205}};world.content.npcs.push(npc);
 for(let i=0;i<20;i++)tick({moveX:1});assert.ok(world.point(a).x<=12.201);assert.equal(npc.point.x,12.6);assert.equal(a.moving,false);assert.equal(a.moveSpeed,0);
});
test('a player cannot push a body through a wall or off a ledge',t=>{
 for(const options of [{wall:true},{ledge:true}]){
  const {world,a,b,tick}=fixture(t,options);for(let i=0;i<40;i++)tick({moveX:1});
  assert.ok(b.terrainSupport&&!b.water&&!b.flight);assert.ok(world.point(b).x<=(options.wall?12.801:13.5));assert.ok(world.point(b).x-world.point(a).x>=.4-1e-5);
 }
});
test('monsters collide and push through the same terrain-safe authority path',t=>{
 const {world,a,b,tick}=fixture(t);world.place(b,{x:20,y:20,z:1.205});const m={id:'rat-body',x:12.4,y:12,z:1.205,hp:20,maxHp:20,type:'rat',spawn:{floor:7}};world.monsters.set(m.id,m);
 for(let i=0;i<10;i++)tick({moveX:1});assert.ok(m.x>12.8);assert.ok(m.x-world.point(a).x>=.4-1e-5);assert.equal(m.hp,20);
 world.bodies.begin(.1);const before=world.point(a);world.bodies.resolve(m,{...m},{x:world.point(a).x+.25,y:12,z:1.205});assert.ok(world.point(a).x<before.x);assert.equal(a.hp,a.maxHp);
});
test('push budgets and recursive chains remain bounded in a crowded corridor',t=>{
 const {world,a,b,tick}=fixture(t);const rows=[b];for(let i=0;i<12;i++){const m={id:'body-'+i,x:12.8+i*.4,y:12,z:1.205,hp:20,type:'rat',spawn:{floor:7}};world.monsters.set(m.id,m);rows.push(m);}
 const start=rows.map(x=>x===b?world.point(b).x:x.x);tick({moveX:1,run:true});
 rows.forEach((x,i)=>assert.ok((x===b?world.point(b).x:x.x)-start[i]<=4.2/30+1e-6));assert.ok(Number.isFinite(world.point(a).x));
});
test('local prediction blocks body crossings without moving remote authority',t=>{
 const {world,a,b}=fixture(t),walker=new LocalWalker();walker.land=world.land;
 walker.update(worldView(world.snapshot(a.id)),a.id,1000);walker.setInput({moveX:1,run:true},1000);const result=walker.sample(1100);
 assert.ok(result.worldPosition.x<=world.point(b).x-.4+1e-5);assert.equal(world.point(b).x,12.4);assert.equal(world.point(a).x,12);
});
test('fixed NPC contact does not slow an airborne player’s vertical fall',t=>{
 const {world,a,b}=fixture(t);world.place(b,{x:20,y:20,z:1.205});world.content.npcs.push({id:'npc',role:'trader',point:{x:12.4,y:12,z:1.205}});
 a.terrainSupport=null;a.flight={x:12,y:12,z:2,vx:3,vy:0,vz:-3,baseVx:0,baseVy:0};world.heroRuntime.sync(a,a.flight);world.bodies.begin(1/30);
 const start=world.point(a);Object.assign(a.flight,{x:12.1,z:1.9});world.bodies.resolve(a,start,world.point(a));
 assert.ok(Math.abs(a.flight.z-1.9)<1e-8);assert.equal(a.flight.vz,-3);assert.ok(a.flight.x<12.001);
});
test('departure, death and despawn release collision entries immediately',t=>{
 const {world,a,b}=fixture(t);world.bodies.begin(1/30);world.leave(b.id);assert.equal(world.bodies.index.bodies.has(b.id),false);
 const m={id:'gone',x:12.4,y:12,z:1.205,hp:20};world.monsters.set(m.id,m);world.bodies.monsters();world.removeMonster(m.id);assert.equal(world.bodies.index.bodies.has(m.id),false);
 world.rpg.death=()=>{};world.die(a);assert.equal(world.bodies.index.bodies.has(a.id),false);
});

test('coincident player spawns separate in two dimensions without input or damage',t=>{
 const {world,a,b,store,tick}=fixture(t),crew=[a,b],start={x:12,y:12,z:1.205};
 for(const name of ['Amber','Berry','Clove','Dune']){
  const c=store.createCharacter(name,{name:name+' Mariner',sex:'male'});store.change(name,c.id,d=>{d.position={...start};});crew.push(world.join(name,c.id));
 }
 for(const actor of crew)world.place(actor,start);
 for(let i=0;i<20;i++)tick();
 const points=crew.map(actor=>world.point(actor));
 assert.ok(Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y))>.2);
 for(const actor of crew){assert.equal(actor.hp,a.hp);assert.equal(world.point(actor).z,start.z);}
});

test('25 overlapping players can approach one chart through ordinary movement',t=>{
 const {world,a,b,store}=fixture(t),crew=[a,b],start={x:12,y:12,z:1.205};
 const chart={id:'crowd-chart',name:'Chart',kind:'chart',point:{...start,x:16}};
 world.content.objects.push(chart);
 for(let i=0;i<23;i++){
  const name='Crew '+String.fromCharCode(65+i)+'on';
  const c=store.createCharacter(name,{name,sex:'male'});
  store.change(name,c.id,d=>{d.position={...start};});
  crew.push(world.join(name,c.id));
 }
 for(const actor of crew){
  world.place(actor,start);
  world.command(actor.id,{action:'approach',targetId:chart.id,intent:'interact',receipt:'chart-'+actor.id});
 }
 for(let i=0;i<300;i++){
  if(i%5===0)for(const actor of crew)world.input(actor.id,{},i+1);
  world.step(1/30);
 }
 assert.equal(crew.filter(actor=>world.character(actor.id).quests.chart?.[chart.id]).length,crew.length);
});

test('unavailable spawn geometry retries and a door change invalidates a confirmed obstruction',t=>{
 const {world}=fixture(t),geometry=world.land.geometry,query=geometry.query.bind(geometry);
 const spawn={id:'blocked-rat',type:'rat',x:15,y:12,z:1.205,floor:7,respawn:60};
 world.spawnIndex=new Map([['0:0:7',[spawn]]]);
 world.species.set('rat',{id:'rat',hp:20,speed:134,hostile:false,attacks:[],defenses:[],summons:[]});
 let missing=true,blocked=true,reads=0;
 geometry.readChunk=()=>{throw Error('outside the fixture');};
 geometry.query=(...bounds)=>{
  const rows=query(...bounds);
  if(bounds[0]<spawn.x&&bounds[2]>spawn.x){
   reads++;
   if(missing||blocked)return {...rows,surfaces:[],solids:[],missing};
  }
  return rows;
 };
 world.think(.2);assert.ok(reads>0);assert.ok(!world.blockedSpawns.has(spawn.id));
 missing=false;world.think(.2);assert.ok(world.blockedSpawns.has(spawn.id));
 reads=0;world.think(.2);assert.equal(reads,0);
 blocked=false;world.land.doorRevision++;world.think(.2);
 assert.ok(world.monsters.has(spawn.id));
});
