import test from 'node:test';
import assert from 'node:assert/strict';
import {landFloorHeight,floorAtHeight,visibleFloorRange,LAND_LAST_FLOOR} from '../src/land-surfaces.mjs';
import {compileLand} from '../src/land-export.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {buildWorldLayout,worldModel} from '../../fishing/src/coast-world.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {waterHeight} from '../src/weapon-ballistics.mjs';
import {projectileEnvironment,projectileWaterEntry} from '../src/projectile-contact.mjs';

test('all sixteen source floors retain shared elevations, including negative cave heights',()=>{
 assert.equal(LAND_LAST_FLOOR,15);for(let floor=0;floor<=15;floor++)assert.equal(floorAtHeight(landFloorHeight(floor)),floor);
 const catalog=new Map([[1,{name:'dirt floor',flags:1}]]),tiles=Array.from({length:16},(_,z)=>({x:1,y:1,z,items:[{id:1}]})),layout=buildWorldLayout(tiles,catalog,{x:0,y:0});assert.equal(layout.length,16);assert.equal(layout[15].height,landFloorHeight(15));
});

test('a dry cave jump below ocean height hits its ceiling and lands without becoming water',()=>{
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),actor=world.join('p'),z=landFloorHeight(8),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
 geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,8],[0,0,32,32,z+1.75,0,0,0,0,7]],solids:[],doors:[],waters:[[20,20,2,2,z-.1,8]]});world.land=new LandWorld(geometry);actor.terrainSupport='0:0/0';world.heroRuntime.sync(actor,{x:5,y:5,z});
 assert.equal(waterHeight(world,{x:5,y:5,z}),-Infinity);assert.equal(waterHeight(world,{x:20.5,y:20.5,z}),z-.1);assert.equal(waterHeight(world,{x:5,y:5,z:3}),0);
 world.input('p',{jumpTap:true},1);for(let i=0;i<40;i++){world.time+=1/60;world.crewStep(actor,world.ships[0],1/60);}assert.equal(actor.dead,false);assert.equal(actor.water,null);assert.ok(actor.terrainSupport);assert.ok(Math.abs(actor.worldPosition.z-z)<.001);
});
test('negative land surfaces, stairs, landings, portal heights and floor-15 doors are accepted without admitting floor 16',()=>{
 const z=landFloorHeight(15),index={version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],stairs:[[2,2,1.75,1,z,0,1.75,1.75,0,15]],landings:[[3.5,2,.25,1,z+1.75,0,0,0,0,14]],portals:[['0:0/15','0:0/14',2.5,2.5,z,3.5,2.5,z+1.75]]},geometry=new LandGeometry(index);
 geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,15]],solids:[],doors:[['door:2:2:15',2.5,2.5,z,0,0,0,1]]});const world=new LandWorld(geometry);assert.equal(world.support({x:5,y:5,z}).floor,15);assert.ok(world.clearance({x:5,y:5,z}));
 assert.throws(()=>geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,16]],solids:[],doors:[]}));
});

test('source holes fall to real caves, ladders return to an open neighbour, and floor 15 stays sealed',()=>{
 const catalog=new Map([[1,{name:'dirt floor',flags:1}],[2,{name:'hole',flags:1}],[3,{name:'ladder',flags:0}],[4,{name:'earth',flags:1|(1<<12)}],[5,{name:'water',flags:1}]]),definitions=new Map([[2,{floorchange:'down'}]]),items={classes:id=>id===3?['ladder']:[],blocks:id=>id===4,floorChangeDir:id=>definitions.get(id)?.floorchange},tiles=[{x:13,y:3,z:7,items:[{id:2}]},{x:13,y:4,z:7,items:[{id:1}]},{x:13,y:3,z:8,items:[{id:1},{id:3}]},{x:5,y:5,z:15,items:[{id:2}]}],data=compileLand(tiles,{catalog,definitions,items,origin:{x:0,y:32,sourceX:0,sourceY:0},width:32,height:32});
 assert.deepEqual(data.holes,[[13,28,7]]);assert.equal(data.passages.length,2);assert.equal(data.passages.filter(p=>p[9]==='descend').length,1);const ladder=data.passages.find(p=>p[9]==='ladder');assert(ladder);assert.deepEqual(ladder.slice(5,9),[13.5,27.5,landFloorHeight(7),7]);assert.equal(data.boundaries.length,1);
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:data.passages,holes:data.holes});geometry.install('0:0',data.chunks.get('0:0'));const land=new LandWorld(geometry),world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),actor=world.join('p');world.land=land;const lower={x:13.5,y:28.5,z:landFloorHeight(8)},upper={x:13.5,y:27.5,z:landFloorHeight(7)},path=land.route(lower,upper);assert.equal(path.waitingPassage,ladder[0]);
 actor.terrainSupport=land.support(lower).id;actor.groundSurface={floor:8};world.heroRuntime.sync(actor,lower);world.input('p',{interact:true,targetId:ladder[0]},1);world.crewStep(actor,world.ships[0],1/60);assert.deepEqual(actor.worldPosition,upper);assert.equal(actor.groundSurface.floor,7);assert.equal(actor.supportShipId,null);
 actor.flight={x:13.5,y:28.5,z:landFloorHeight(7),vx:0,vy:0,vz:0,baseVx:0,baseVy:0};actor.terrainSupport=null;for(let i=0;i<60&&actor.flight;i++){world.time+=1/60;world.crewStep(actor,world.ships[0],1/60);}assert.equal(actor.dead,false);assert.equal(actor.groundSurface.floor,8);assert.ok(Math.abs(actor.worldPosition.z-lower.z)<.001);
});

test('cave pools and ocean columns retain distinct water levels and floor visibility',()=>{
 const z=landFloorHeight(9),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,9]],solids:[],doors:[],waters:[[0,0,3,3,0,7],[4,4,2,2,z-.1,9]]});const land=new LandWorld(geometry);assert.equal(land.underground({x:1,y:1,z:.85}),false);assert.equal(land.underground({x:1,y:1,z}),true);assert.equal(land.waterLevel({x:4.5,y:4.5,z}),z-.1);assert.deepEqual(visibleFloorRange(9),[8,10]);assert.deepEqual(visibleFloorRange(7),[0,7]);assert.deepEqual(visibleFloorRange(15),[14,15]);
});
test('cave projectiles ignore virtual ocean water and seabed but splash at a local pool height',()=>{
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),z=landFloorHeight(15),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,15]],solids:[],doors:[],waters:[[20,20,2,2,z-.1,15]]});world.land=new LandWorld(geometry);
 const shot={kind:'cannon',x:5,y:5,z:z+.6,vx:1,vy:0,vz:-1,ttl:3,age:0,team:'azure'},dry=projectileEnvironment(world,shot,.1);assert.equal(dry.water,null);assert.equal(dry.stop,null);assert.ok(dry.end.x>shot.x);assert.equal(projectileEnvironment(world,{...shot,kind:'harpoon',waterEntered:true},.1).stop,null);
 const pool={...shot,x:20.5,y:20.5,z:z-.05},entry=projectileEnvironment(world,pool,.1);assert.ok(entry.water>0&&entry.water<.1);projectileWaterEntry(world,pool,entry.water);assert.ok(world.effects.some(e=>Math.abs(e.z-(z-.1))<1e-6));
});
test('entering a cave pool keeps flight momentum instead of borrowing the moving home ship velocity',()=>{
 const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),actor=world.join('p'),z=landFloorHeight(8)-.1,geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});geometry.install('0:0',{surfaces:[],solids:[],doors:[],waters:[[20,20,2,2,z,8]]});world.land=new LandWorld(geometry);world.ships[0].vx=20;actor.flight={x:21,y:21,z:z+.05,vx:0,vy:0,vz:-1,baseVx:0,baseVy:0};world.heroRuntime.fly(actor,{},.2);assert.ok(actor.water);assert.equal(actor.water.surfaceZ,z);assert.equal(actor.water.floor,8);assert.equal(actor.water.vx,0);assert.equal(actor.water.vy,0);
});
test('solid earth uses sealed tile geometry rather than becoming a walkable cave floor',()=>{
 const [record]=buildWorldLayout([{x:0,y:0,z:8,items:[{id:1}]}],new Map([[1,{name:'earth',flags:1|(1<<12)}]]),{x:0,y:0});assert.equal(record.kind,'solid-ground');assert.equal(worldModel(record),24);
});
test('cave passages require reach, a clear approach, permission and an unoccupied supported destination',()=>{
 const z=landFloorHeight(8),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[['passage:5:5:8',5.5,5.5,z,8,5.5,4.5,z+1.75,7,'ladder',0],['passage:9:5:8',9.5,5.5,z,8,5.5,4.5,z+1.75,7,'ladder',1]]});
 geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,8],[5,4,1,1,z+1.75,0,0,0,0,7]],solids:[],doors:[]});const world=new LandWorld(geometry),p={x:5,y:5.5,z};
 assert.equal(world.interaction(p).id,'passage:5:5:8');assert.equal(world.usePassage('passage:5:5:8',p,[]).ok,true);
 assert.equal(world.usePassage('passage:5:5:8',{...p,z:z+1.75},[]).ok,false);assert.equal(world.usePassage('passage:5:5:8',{...p,x:1},[]).ok,false);
 assert.equal(world.usePassage('passage:5:5:8',p,[{x:5.5,y:4.5,z:z+1.75}]).ok,false);assert.equal(world.usePassage('passage:9:5:8',{...p,x:9},[]).ok,false);
 geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,8],[5,4,1,1,z+1.75,0,0,0,0,7]],solids:[[5.2,5,.1,1,z,z+1.5,0,'wall']],doors:[]});assert.equal(world.usePassage('passage:5:5:8',p,[]).ok,false);
});

test('the draw well mouth can be used from beside its solid rim',()=>{
 const z=landFloorHeight(7),below=landFloorHeight(8),id='passage:5:5:7';
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[[id,5.5,5.5,z,7,5.5,5.5,below,8,'descend',0]]});
 const land=new LandWorld(geometry),p={x:6.5,y:5.5,z},surfaces=[[0,0,32,32,z,0,0,0,0,7],[0,0,32,32,below,0,0,0,0,8]];
 const rim=[5,5,1,1,z,z+2,0,'prop:4:5:7:1368'];
 geometry.install('0:0',{surfaces,solids:[rim],doors:[]});
 assert(land.ray({...p,z:z+1},{x:5.5,y:5.5,z:z+1}));assert(land.usePassage(id,p,[]).ok);
 geometry.install('0:0',{surfaces,solids:[rim,[6.1,5,.1,1,z,z+2,0,'wall']],doors:[]});
 assert.equal(land.usePassage(id,p,[]).ok,false);
});

test('underground solid terrain supports cannot fall upward into the ocean',()=>{const geometry=new LandGeometry({version:1,revision:'d'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});geometry.install('0:0',{surfaces:[],solids:[[0,0,32,32,-2.295,-.545,0,'terrain:9:367']],doors:[]});const land=new LandWorld(geometry),p={x:10,y:10,z:-.545};assert(land.support(p));assert(land.underground(p));assert.equal(waterHeight({land,time:0},p),-Infinity);});

test('crossing a dry cave ledge below sea level lands on its floor before considering ocean water above',()=>{const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),actor=world.join('p'),g=new LandGeometry({version:1,revision:'e'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[[6,0,10,10,-.6,0,0,0,0,8]],solids:[],doors:[]});world.land=new LandWorld(g);actor.terrainSupport=null;actor.flight={x:5.99,y:5,z:-.55,vx:10,vy:0,vz:-1,baseVx:0,baseVy:0};world.heroRuntime.fly(actor,{},.2);assert.equal(actor.water,null);assert(actor.terrainSupport);assert(Math.abs(actor.worldPosition.z+.6)<.001);});

test('a shoreline-clipped earth wall blocks cave walking and flight while the upper basin stays clear',()=>{
 const z=landFloorHeight(8),geo=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
 geo.install('0:0',{surfaces:[[2,2,1,1,z,0,0,0,0,8]],solids:[[3,2,1,1,z,z+.15,0,'terrain:8:376']],doors:[]});
 const land=new LandWorld(geo),start={x:2.5,y:2.5,z,floor:8};
 for(const dz of [0,.45]){
  geo.setPlacements({version:1,entries:{'tile:376':[0,0,dz]}});
  const walk=land.move(start,{x:1,y:0},1,2);
  assert.ok(walk.point.x<2.81&&walk.support?.floor===8,'wall must stop a cave walker before losing support');
  const ray=(floor,h)=>land.ray({...start,z:h,floor},{x:4.5,y:2.5,z:h});
  assert.equal(ray(8,.85)?.id,'terrain:8:376');assert.equal(ray(7,.85),null);
  assert.equal(ray(8,z+.05)?.id,'terrain:8:376','a raised wall stays rooted');
 }
});

test('restoring a cave wall preserves a stair opening and authored terrain bounds',()=>{
 const z=landFloorHeight(8),g=new LandGeometry({version:1,revision:'d'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],authoredModels:[918],stairs:[[4,4,2,1,z,0,1.855,1.855,0,8]]});
 g.install('0:0',{surfaces:[],doors:[],solids:[[4,3,1,2,z,z+.15,0,'terrain:8:376'],[8,8,1,1,z,z+.15,0,'terrain:8:918']]});
 const read=(x,y,h)=>g.query(x,y,x,y,h,h,8).solids;
 assert.equal(read(4.25,4.5,z+.6).length,0);
 assert.equal(read(4.25,4.05,z+.6).length,0);
 assert.equal(read(4.25,3.95,z+.6)[0]?.[7],'terrain:8:376');
 assert.equal(read(8.5,8.5,z+.6).length,0);
 assert.equal(read(8.5,8.5,z+.1)[0]?.[7],'terrain:8:918');
});

test('a lowered earth variant reaches the same cave ceiling as its neighbors',()=>{
 const floor=9,z=landFloorHeight(floor),top=landFloorHeight(floor-1);
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[],doors:[],solids:[[3,3,1,1,z,top,0,'terrain:9:101'],[4,3,1,1,z,z+.15,0,'terrain:9:101']]});
 g.setPlacements({version:1,entries:{'tile:101':[0,0,-.1]}});
 for(const x of [3.5,4.5]){
  const walls=g.query(x,3.5,x,3.5,top-.02,top-.02,floor).solids;
  assert.ok(walls.some(r=>Math.abs(r[5]-top)<.001&&Math.abs(r[4]-(z-.1))<.001));
 }
});

test('a body drifting through cave water respects walls and the mapped pool footprint',()=>{
 for(const wall of [false,true]){
  const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p'),z=landFloorHeight(9)-.1;
  const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
  g.install('0:0',{surfaces:[],doors:[],waters:[[10,10,wall?6:2,4,z,9]],solids:wall?[[12,10,1,4,z,z+1.8,0,'wall']]:[]});w.land=new LandWorld(g);
  a.flight={x:10.8,y:11,z:z+.05,vx:10,vy:1,vz:-1,baseVx:10,baseVy:1};w.heroRuntime.fly(a,{},.1);
  assert.ok(a.water);const startX=a.water.x,startY=a.water.y;
  for(let i=0;i<30;i++)w.stepBodies(1/30,false);
  assert.ok(a.water.x>startX&&a.water.y>startY,'momentum still moves the body inside the pool');
  assert.ok(wall?a.water.x<=11.801:a.water.x<12,JSON.stringify({wall,startX,body:a.water}));
 }
});

test('a cross-floor route chooses a usable passage when a prop covers the nearer entrance',()=>{
 const z=landFloorHeight(7),down=landFloorHeight(8);
 const passage=x=>['passage:'+x+':5:7',x+.5,5.5,z,7,x+.5,5.5,down,8,'descend',0];
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,
  chunks:[[0,0,0,1]],passages:[passage(5),passage(12)]});
 geometry.install('0:0',{surfaces:[[0,0,32,32,z,0,0,0,0,7],[0,0,32,32,down,0,0,0,0,8]],
  solids:[[5.25,5.25,.5,.5,z,z+1.6,0,'cover']],doors:[]});
 const world=new LandWorld(geometry),start={x:6.5,y:5.5,z};
 const path=world.route(start,{x:5.5,y:5.5,z:down});
 assert.equal(path.waitingPassage,'passage:12:5:7');
 assert.equal(world.usePassage(path.waitingPassage,path.at(-1),[]).ok,true);
});

test('camera picking can ignore a submerged native wall by source floor without opening its collision',()=>{
 const z=landFloorHeight(8),geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]]});
 geometry.install('0:0',{surfaces:[],doors:[],solids:[[5,4,1,1,z,z+1.8,0,'5:4:8:1050'],[7,4,1,1,.3,1.2,0,'7:4:7:1050']]});
 const land=new LandWorld(geometry),start={x:4,y:4.5,z:.9,floor:7},end={x:9,y:4.5,z:.9};
 assert.equal(land.ray(start,end).id,'5:4:8:1050');
 assert.equal(land.ray(start,end,{ignoreHit:(_point,sourceFloor)=>sourceFloor===8}).id,'7:4:7:1050');
});
test('an ocean ray and standing character use the exterior bed above a mapped cave in floor space',()=>{
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]],holes:[[7,5,7]]});
 geometry.install('0:0',{surfaces:[[2,5,8,1,-.65,0,0,0,0,8]],solids:[],doors:[],waters:[[2,5,8,1,0,7]]});
 const world=new LandWorld(geometry,{walkShoreBanks:true}),p={x:5.5,y:5.5,floor:7};
 const bed=world.ray({...p,z:.15},{...p,z:-4});
 assert.equal(bed.point.z,-3);assert.equal(world.support({...p,z:-3}).floor,7);
 assert.equal(world.ray({...p,z:0,floor:8},{...p,z:-4}).point.z,-.65);
 assert(!world.ray({...p,x:7.5,z:-2},{...p,x:7.5,z:-4}),'entrance stays open');
});

test('open sea retains a physical bed across an empty sector and excludes enclosed cave floors',async()=>{
 const {SHORE_BANK}=await import('../src/shore-banks.mjs'),{LAND_VERTICAL_LAYOUT}=await import('../src/land-surfaces.mjs');
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:64,height:32,vertical:LAND_VERTICAL_LAYOUT,shoreline:SHORE_BANK,chunks:[[0,0,0,1]],holes:[[7,5,7]]});
 g.install('0:0',{surfaces:[[0,5,20,1,-.65,0,0,0,0,8],[2,5,1,1,1.205,0,0,0,0,7]],solids:[],doors:[],waters:[]});
 const w=new LandWorld(g),ray=(x,floor)=>w.ray({x,y:5.5,z:2,floor},{x,y:5.5,z:-4});
 for(const x of [5.5,31.9,32.1,42.5])assert.equal(ray(x,7)?.point.z,-3);
 assert.ok(Math.abs(ray(5.5,8)?.point.z+.65)<1e-6);
 assert.ok(Math.abs(ray(7.5,7)?.point.z+.65)<1e-6);
 assert.equal(w.coveredOcean({x:2.5,y:5.5}),false);
});

test('a sewer grate retains the mapped floor and only permits arrival from below',()=>{
 const tiles=[{x:5,y:4,z:7,items:[{id:1},{id:430}]},{x:5,y:4,z:8,items:[{id:1}]}];
 const data=compileLand(tiles,{catalog:new Map([[1,{name:'floor',flags:1}],[430,{name:'sewer grate',flags:0}]]),definitions:new Map(),items:{classes:id=>id===430?['use-down']:[],blocks:()=>false,floorChangeDir:()=>undefined},origin:{x:0,y:32,sourceX:0,sourceY:0},width:32,height:32});
 assert.deepEqual(data.holes,[]);
 assert.deepEqual(data.grates,[[5,27,7]]);
 assert.equal(data.passages.length,0);
 assert.deepEqual(data.chunks.get('0:0').surfaces.map(r=>r[9]).sort(),[7,8]);
});

test('previously packed open wells cut only their tile from merged ground and water',()=>{
 const top=landFloorHeight(7),bottom=landFloorHeight(8);
 const down=(x,restricted)=>['passage:'+x+':4:7',x+.5,4.5,top,7,x+.5,4.5,bottom,8,'descend',restricted];
 const g=new LandGeometry({version:1,revision:'e'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[down(5,0),down(6,1)]});
 g.install('0:0',{surfaces:[[4,3,3,3,top,0,0,0,0,7],[4,3,3,3,bottom,0,0,0,0,8]],surfaceItems:[724,354],waters:[[4,4,3,1,0,7]],doors:[],solids:[]});
 const land=new LandWorld(g),at=(x,y,z)=>({x:x+.5,y:y+.5,z});
 assert.deepEqual(g.index.holes,[[5,4,7]]);
 assert.equal(land.ray(at(5,4,top+.1),at(5,4,bottom-.1)).point.z,bottom);
 for(const [x,y] of [[4,4],[6,4],[5,3],[5,5]])assert.equal(land.support(at(x,y,top)).floor,7);
 assert.equal(land.waterLevel(at(5,4,.1)),null);
 assert.equal(land.waterLevel(at(6,4,.1)),0);
});

test('a previously cut grate recovers its own mapped floor slab on sector load',()=>{
 const g=new LandGeometry({version:1,revision:'1'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],grates:[[5,4,7]],holes:[[5,4,7]]});
 g.install('0:0',{surfaces:[],solids:[],doors:[],surfaceTiles:[5,4,7,724,0]});
 const s=new LandWorld(g).support({x:5.5,y:4.5,z:landFloorHeight(7)});
 assert.equal(s?.itemId,724);assert.equal(s.floor,7);
});
