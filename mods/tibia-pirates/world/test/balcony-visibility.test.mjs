import test from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {connectedFloorVisibility} from '../../naval/src/floor-visibility.mjs';

test('a nearby balcony and shaft allow sight in both directions, but solid floors still separate actors',t=>{
 const fixture=testWorld(),{world,a}=fixture;t.after(fixture.close);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:1024,height:1024,size:32,chunks:[[18,18,0,1]]});
 geometry.install('18:18',{surfaces:[[600,598,8,4,1.205,0,0,0,0,7],[603,600,1,2,3.06,0,0,0,0,6]],solids:[],doors:[]});
 world.land=new LandWorld(geometry);
 const street={x:600.5,y:600.5,z:1.205},balcony={...street,x:603.1,z:3.06};
 world.place(a,street);
 const hidden=world.store.createCharacter('other',{name:'Other Mariner',sex:'male'});
 world.store.change('other',hidden.id,d=>{d.position=street;});
 const other=world.join('other',hidden.id);world.place(other,{...street,x:603.2});
 world.content.npcs=[{id:'balcony',point:balcony,name:'Observer'}];
 const seen=world.snapshot(a.id);
 assert(seen.npcs.some(n=>n.id==='balcony'));
 const covered=world.snapshot(other.id);
 assert(!covered.npcs.some(n=>n.id==='balcony'),'the same sector includes a viewer directly beneath the slab');
 assert.strictEqual(seen.crew,covered.crew,'both viewers see the same crew and share one encodable list');
 assert.throws(()=>world.interactions.select(a,'balcony'),/floor/);
 world.place(other,balcony);world.time++;
 assert(world.snapshot(other.id).crew.some(c=>c.id===a.id));
 const below={...street,z:-.65};
 assert(!world.actorVisible(street,7,below),'solid surface over basement');
 assert(!world.actorVisible(below,8,street),'the same slab blocks looking up');
 const ray=world.land.ray.bind(world.land);let rays=0;
 world.land.ray=(...args)=>{rays++;return ray(...args);};
 assert(!world.actorVisible({...street,x:600.6},7,below));assert.equal(rays,0,'moving slightly can reuse a proven complete slab');
 const hole={...below,x:599.5};
 assert(world.actorVisible(street,7,hole)&&world.actorVisible(hole,8,street),'diagonal sight through the opening');
 geometry.install('18:18',{surfaces:[],solids:[],doors:[]});
 assert(world.actorVisible(street,7,below),'replacement geometry opens the previously sealed floor');
 const deep={...street,z:street.z-3*1.855};
 assert(world.actorVisible(deep,10,street)&&world.actorVisible(street,7,deep),'a clear three-storey shaft allows sight in both directions');
 const ramp={...street,z:street.z-1.3};
 assert(world.actorVisible(ramp,7,street),'a sloped support can report the landing floor before reaching landing height');
 geometry.install('18:18',{surfaces:[],solids:[[601,600,.3,1,1.21,5,0,'wall']],doors:[]});
 rays=0;
 assert(!world.actorVisible(street,7,{...balcony,x:street.x+15}));
 assert.equal(rays,0,'a wall beside a newly arrived viewer blocks a long ray before distant chunks load');
 assert(!world.actorVisible(street,7,balcony));
 assert(!world.actorVisible(street,7,{...balcony,floor:8,z:street.z-.2}),'an upstairs viewer and a nearby ramp at similar heights still have a wall between them');
 rays=0;
 assert(!world.actorVisible({...street,y:600.55},7,balcony));
 assert.equal(rays,0,'neighboring viewers can intersect the same known solid before traversing the sector');
 assert(!world.actorVisible({...street,y:600.52,z:street.z+.08},7,{...balcony,x:603.15}));
 assert.equal(rays,0,'players at different heights see the same solid even when their targets move');
 assert(world.actorVisible({...street,y:602.5},7,balcony),'an eye ray clearing the end of the wall must be tested again');
});

test('a long sightline finds a wall between the viewer and target before scanning the whole rectangle',t=>{
 const f=testWorld();t.after(f.close);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:1024,height:1024,size:32,chunks:[[18,18,0,1]]});
 geometry.install('18:18',{surfaces:[],solids:[[594,594,.35,1,-1,6,0,'mid-wall']],doors:[]});
 const world=f.world;world.land=new LandWorld(geometry);
 const p={x:584,y:584,z:1.205},q={x:600,y:600,z:3.06,floor:6};
 const ray=world.land.ray.bind(world.land);let full=0;
 world.land.ray=(...args)=>{full++;return ray(...args);};
 assert.equal(world.actorVisible(p,7,q),false);assert.equal(full,0);
 assert.equal(world.actorVisible({...p,y:p.y+3},7,q),true);
});

test('a shallow basement does not trace distant surface actors in the same height band',t=>{
 const f=testWorld();t.after(f.close);
 const {world}=f,viewer={x:600.5,y:600.5,z:.395,floor:8};
 world.land=new LandWorld(new LandGeometry({version:1,revision:'b'.repeat(64),width:1024,height:1024,size:32,chunks:[]}));
 const interest=world.presentationInterest(viewer,viewer.floor);
 let rays=0;
 world.land.ray=()=>{rays++;return null;};
 const surface={x:670.5,y:600.5,z:1.205,floor:7};
 assert.equal(world.actorVisible(viewer,8,surface,interest),false);
 assert.equal(rays,0);
 assert.equal(world.actorVisible(viewer,8,{...surface,z:.395,floor:8},interest),true);
 assert.equal(world.actorVisible(viewer,8,{...surface,x:608.5},interest),true);
 assert.equal(rays,1);
 const lower={...surface,x:630.5,z:-2.505,floor:9};
 assert.equal(world.actorVisible(viewer,8,lower,interest),true);
 assert.equal(world.actorVisible(viewer,8,{...lower,x:670.5},interest),false);
 assert.equal(rays,2);
});

test('a local awning keeps the balcony in the streaming range, including from the first basement',()=>{
 const point={x:1,y:2,z:1.205},world={ceiling:()=>3.06};
 for(const floor of [6,7,8,9]){
  const range=connectedFloorVisibility({terrainSupport:'land',groundSurface:{floor}},point,world);
  assert(range.first<=floor-1&&range.last>=floor);
 }
});

test('a creature walks across an exterior cave shelf and both cameras keep its surface floor',async t=>{
 const f=testWorld();t.after(f.close);
 const {world,a}=f;
 const {worldView}=await import('../web/view.mjs');
 const {actorSourceFloor}=await import('../../naval/src/floor-visibility.mjs');
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]},
  {depthRuns:Int16Array.from([8,10,9,1,101,1100]),oceanRise:.775});
 g.install('0:0',{surfaces:[[8,10,9,1,-.65,0,0,0,0,8]],waters:[[8,10,9,1,0,7]],solids:[],doors:[]});
 world.land=new LandWorld(g,{walkShoreBanks:true});
 world.environment.effects.seaLevel=.775;
 const player={x:15.5,y:10.5,z:.275,floor:7};
 world.place(a,player);
 world.content.npcs=[];
 const spawn={id:'shelf-rat',type:'rat',floor:7,x:10.5,y:10.5,z:-.65};
 world.spawnIndex.set('0:0:7',[spawn]);
 world.species.set('rat',{id:'rat',name:'Rat',hostile:true,range:1,hp:20,speed:100,looktype:21,attacks:[]});
 for(let i=0;i<6;i++){
  world.time+=.2;world.think(.2);
  const rat=world.monsters.get(spawn.id);
  assert.ok(rat,'exterior creature must spawn on the sand above its old elevation');
  assert.equal(rat.floor,7);assert.equal(rat.z,.275);
 }
 const rat=world.monsters.get(spawn.id);assert(rat.x>spawn.x+1);
 const cave=world.land.support({...spawn,floor:8});assert.equal(cave.floor,8);assert.equal(cave.z,-.65);
 const actor=worldView(world.snapshot(a.id)).crew.find(m=>m.id===rat.id);
 assert.ok(actor);assert.equal(actorSourceFloor(actor,actor.worldPosition),7);
 const saved=world.store.createCharacter('returning',{name:'Returning Scout',sex:'male'});
 world.store.change('returning',saved.id,d=>{d.position={...player,z:1.38};});
 const returning=world.join('returning',saved.id);
 assert.equal(returning.groundSurface.floor,7);assert.equal(returning.water,null);
 assert.equal(world.point(returning).x,player.x);assert.equal(world.point(returning).z,.275);
});

test('overlapping seabed and cave are separate for sight, targeting, proximity damage and body contact',async t=>{
 const f=testWorld();t.after(f.close);
 const {world,a}=f,geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
 geometry.install('0:0',{surfaces:[[8,10,9,1,-.65,0,0,0,0,8]],waters:[[8,10,9,1,0,7]],solids:[],doors:[]});
 world.land=new LandWorld(geometry);world.content.npcs=[];
 const cave={x:10.5,y:10.5,z:-.65,floor:8},sea={...cave,floor:7};
 world.place(a,cave);
 const monster={id:'crab',type:'rat',spawn:{floor:7},hp:30,maxHp:30,...sea};
 world.species.set('rat',{id:'rat',name:'Crab',looktype:21});
 world.monsters.set(monster.id,monster);
 assert(!world.snapshot(a.id).monsters.some(m=>m.id===monster.id),'closed cave must hide the exterior crab');
 assert(!world.actorVisible(sea,7,cave),'closed seabed must hide the cave creature');
 assert.throws(()=>world.interactions.select(a,monster.id),/floor/);
 const {creatureTargets,creatureFields}=await import('../creatures.mjs');
 world.protected=()=>false;const spell={type:'physical',radius:1};
 assert.deepEqual(creatureTargets(world,monster,spell,a),[]);
 world.bodies.begin(.2);const actor=world.bodies.index.bodies.get(a.id);
 assert.equal(world.bodies.index.first(actor,cave,{...cave,x:10.7}),null);
 world.fields.set('field',{...sea,id:'field',type:'firefield',initial:20,damage:10,interval:1,until:100,victims:{}});
 const before=a.hp;creatureFields(world);assert.equal(a.hp,before);
 monster.floor=8;assert.deepEqual(creatureTargets(world,monster,spell,a),[a]);
 world.fields.get('field').floor=8;creatureFields(world);assert(a.hp<before);
});

test('an orc warrior sharing the height of a harbor shelf attacks only its cave opponent',t=>{
 const f=testWorld();t.after(f.close);const {world,a}=f;
 const g=new LandGeometry({version:1,revision:'c'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]},
  {depthRuns:Int16Array.from([8,10,9,1,101,1100]),oceanRise:.775});
 g.install('0:0',{surfaces:[[8,10,9,1,.20,0,0,0,0,8]],waters:[[8,10,9,1,0,7]],solids:[],doors:[]});
 world.land=new LandWorld(g,{walkShoreBanks:true});world.environment.effects.seaLevel=.775;
 world.protected=()=>false;world.random=()=>.75;
 const shelf={x:12.25,y:10.5,z:.275,floor:7},cave={...shelf,z:.20,floor:8};
 const other=world.store.createCharacter('below',{name:'Cave Scout',sex:'male'});
 world.store.change('below',other.id,d=>{d.position=cave;});
 const below=world.join('below',other.id);world.place(below,cave);world.place(a,shelf);
 const spawn={id:'port-guard',type:'orc warrior',x:13,y:10.5,z:.20,floor:8};
 world.species.set(spawn.type,{id:spawn.type,name:'Orc Warrior',hostile:true,range:1,hp:100,speed:100,attacks:[{type:'melee',chance:100,interval:2,range:1.5,min:32,max:32}]});
 world.spawnIndex.clear();world.spawnIndex.set('0:0:8',[spawn]);
 world.monsters.set(spawn.id,{...spawn,spawn,hp:100,maxHp:100,target:a.id,lastActive:0,attacks:{}});
 const hp=a.hp,caveHp=below.hp;world.think(.2);
 assert.equal(world.monsters.get(spawn.id).target,below.id);
 assert.equal(a.hp,hp);assert(below.hp<caveHp);
});

test('lowered dry ground keeps a cave hidden while its mapped opening permits a clear sightline',t=>{
 const f=testWorld();t.after(f.close);
 const index={version:1,revision:'d'.repeat(64),width:32,height:32,size:32,chunks:[],holes:[[5,5,7]]};
 f.world.land=new LandWorld(new LandGeometry(index));
 const outside={x:4.5,y:5.5,z:.1,floor:7},inside={...outside,z:-.1,floor:8};
 assert.equal(f.world.actorVisible(outside,7,inside),false);
 assert.equal(f.world.actorVisible(inside,8,outside),false);
 const tunnel={...inside,x:7.5,z:-1.1};
 // The ray crosses the surface plane on the near side of the opening.
 const lip={...outside,x:4.7};
 assert(f.world.actorVisible(lip,7,tunnel));
});
