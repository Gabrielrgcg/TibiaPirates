import test from 'node:test';
import assert from 'node:assert/strict';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {StairCuts} from '../src/land-solids.mjs';

test('the landing and steep stair clear a full player beside overlapping masonry',()=>{
 const stair=[8,8,1,1,1.205,0,0,1.855,1.855,7],landing=[8,9,1,1,3.06,0,0,0,0,6],cuts=new StairCuts([stair]);
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],stairs:[stair],landings:[landing]});
 const masonry=[[8,8,1,1,3.06,4.915,0,'upper-wall'],[8,9,1,1,1.205,3.45,0,'rock']];
 g.install('0:0',{surfaces:[stair,landing,[8,7,1,1,1.205,0,0,0,0,7]],solids:masonry.flatMap(r=>cuts.clip(r)),doors:[]});
 const land=new LandWorld(g);let p={x:8.5,y:7.8,z:1.205,floor:7};
 for(const sign of [1,-1])for(let tick=0;tick<32;tick++){
  const m=land.move(p,{x:0,y:sign},1/40,2);assert(m.moving&&m.support,'obstructed at '+p.y);p={...m.point,floor:m.support.floor};
 }
 assert(Math.abs(p.y-7.8)<.001);assert.equal(p.floor,7);
});

test('feet bridge a narrow gap at the landing but can still walk off an open ledge',()=>{
 const ramp=[8,8,2,1,1.205,0,1.855,1.855,0,7],landing=[10,8,1,1,3.06,0,0,0,0,6];
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],stairs:[ramp],landings:[landing]});
 geometry.install('0:0',{surfaces:[ramp,landing,[11.12,8,2,1,3.06,0,0,0,0,6]],solids:[],doors:[]});
 const land=new LandWorld(geometry);let p={x:10.96,y:8.5,z:3.06,floor:6};
 for(let i=0;i<8;i++){const m=land.move(p,{x:1,y:0},1/30,1.5);assert(m.support,'lost footing in a 12 cm join');p=m.point;}
 assert(p.x>11.12);assert.equal(land.support({x:10.5,y:9.25,z:3.06,floor:6}),null);
});

test('editor offsets move scenery while the stair and its landing keep their passage clear',()=>{
 const z=1.205,s=[7,8,1,1,z,0,1.855,1.855,0,7],top=[8,8,1,1,3.06,0,0,0,0,6];
 const g=new LandGeometry({version:1,revision:'e'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],stairs:[s],landings:[top]});
 g.install('0:0',{surfaces:[s,top],surfaceTiles:[7,8,7,100,0,8,8,6,100,0],solids:[[7,9,1,1,z,z+3,0,'prop:7:9:7:224']],doors:[]});
 g.setPlacements({version:1,entries:{'scenery:224':[0,-1,0],'tile:100':[0,.5,0]}});
 const land=new LandWorld(g);let p={x:7.02,y:8.22,z:z+.02*1.855,floor:7};
 for(let i=0;i<20;i++){const m=land.move(p,{x:1,y:0},1/30,2);assert(m.support&&m.moving);p={...m.point,floor:m.support.floor};}
 assert.equal(p.floor,6);assert.equal(p.z,top[4]);
});

test('walking onto a ladder climbs continuously, pauses, reverses, and exits either end',()=>{
 const r=['passage:8:8:7',8.5,8.5,1.205,7,9.5,8.5,3.06,6,'ladder',0];
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[r]});
 geometry.install('0:0',{surfaces:[[6,8,3,1,r[3],0,0,0,0,7],[9,8,3,1,r[7],0,0,0,0,6]],solids:[],doors:[]});
 const land=new LandWorld(geometry);let p={x:8.15,y:8.5,z:r[3],floor:7},support=land.support(p);
 function walk(x,n){for(let i=0;i<n;i++){const m=land.move(p,{x,y:0},1/30,2.65,{climbFrom:support.id});assert(m.support);support=m.support;p={...m.point,floor:support.floor};}}
 walk(1,10);assert(p.z>r[3]&&p.z<r[7]);const halfway=p.z;walk(0,4);assert.equal(p.z,halfway);
 walk(-1,3);assert(p.z<halfway);walk(1,32);assert.equal(p.floor,6);assert.equal(p.z,r[7]);
 walk(-1,42);assert.equal(p.floor,7);assert.equal(p.z,r[3]);
});

test('a lowered earth cap leaves headroom at the ladder mouth and keeps its upper surface',()=>{
 const r=['passage:8:8:9',8.5,8.5,-2.505,9,8.5,7.5,-.65,8,'ladder',0];
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[r]});
 g.install('0:0',{surfaces:[[8,8,1,1,r[3],0,0,0,0,9],[8,7,1,1,r[7],0,0,0,0,8]],solids:[[8,7,1,1,1.21,3.065,0,'terrain:7:4698']],doors:[]});
 g.setPlacements({version:1,entries:{'tile:4698':[0,0,-1.855]}});
 const land=new LandWorld(g),lip={x:8.5,y:7.5,z:r[7],floor:8};
 assert(land.clearance(lip));assert(land.passageLanding(r));assert.equal(land.support({...lip,z:1.21,floor:7}).id,'terrain:7:4698');
});

test('click walking completes the stair landing before turning along the upper floor',()=>{
 const world=new ShipWarsMatch({bots:false}),actor=world.join('walker'),ramp=[8,3,1,1.75,1.205,0,0,1.75,1.75,7],geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],stairs:[ramp]});
 geometry.install('0:0',{surfaces:[[0,0,32,32,1.205,0,0,0,0,7],ramp,[9,3,3,2,2.955,0,0,0,0,6]],solids:[],doors:[]});world.land=new LandWorld(geometry);
 const start={x:8.9821491328,y:4.5055032695,z:2.7105032695},goal={x:10,y:4,z:2.955};actor.terrainSupport=world.land.support(start).id;world.heroRuntime.sync(actor,start);
 actor.landDestination=goal;actor.landPath=[{x:9.0008742774,y:4.5062426729,z:2.955},{x:9.0008742774,y:4.0062426729,z:2.955},goal];actor.landDoorRevision=0;
 for(let n=0;n<90;n++){world.time+=1/30;world.input('walker',{},n+1);world.crewStep(actor,world.ships[0],1/30);}
 assert.ok(Math.hypot(actor.worldPosition.x-goal.x,actor.worldPosition.y-goal.y)<.05);assert.ok(Math.abs(actor.worldPosition.z-goal.z)<.025);assert.equal(actor.groundSurface.floor,6);
});

test('hierarchical routes try connected gateways when the nearest chunk exit is walled off',()=>{
 const z=1.205,node=(x,y)=>x+':'+y+'/7',geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1],[0,1,1,1],[1,0,2,1],[1,1,3,1]],portals:[
  [node(1,1),node(1,0),48,32.3,z,48,31.7,z],
  [node(1,1),node(0,1),32.3,48,z,31.7,48,z],
  [node(0,1),node(0,0),16,32.3,z,16,31.7,z],
  [node(0,0),node(1,0),31.7,16,z,32.3,16,z],
 ]});for(const [x,y]of [[0,0],[0,1],[1,0],[1,1]])geometry.install(x+':'+y,{surfaces:[[x*32,y*32,32,32,z,0,0,0,0,7]],solids:x===1?[[32,31.8,32,.4,z,4,0,'wall']]:[],doors:[]});
 const land=new LandWorld(geometry),goal={x:48,y:16,z};let point={x:48,y:48,z};
 for(let i=0;i<8&&Math.hypot(point.x-goal.x,point.y-goal.y)>.05;i++){const path=land.route(point,goal);assert.ok(path.length,'A reachable alternate gateway exists');point=path.at(-1);}
 assert.ok(Math.hypot(point.x-goal.x,point.y-goal.y)<.05);
});

test('bounded distant searches return a verified forward gateway for incremental replanning',()=>{
 const z=1.205,g=new LandGeometry({version:1,revision:'c'.repeat(64),width:96,height:32,size:32,chunks:[[0,0,0,1],[1,0,1,1],[2,0,2,1]],portals:[['0:0/7','1:0/7',31.5,16,z,32.5,16,z],['1:0/7','2:0/7',63.5,16,z,64.5,16,z]]});for(let x=0;x<3;x++)g.install(x+':0',{surfaces:[[x*32,0,32,32,z,0,0,0,0,7]],solids:[],doors:[]});const land=new LandWorld(g),path=land.route({x:30.5,y:16,z},{x:90,y:16,z},{limit:16});assert(path.length);assert(path.at(-1).x>32&&path.at(-1).x<64);
});


test('incremental routes retain a verified detour instead of bouncing between chunk entries',()=>{
 const z=1.205,node=(x,y)=>x+':'+y+'/7',g=new LandGeometry({version:1,revision:'d'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1],[0,1,1,1],[1,0,2,1],[1,1,3,1]],portals:[
 [node(0,0),node(1,0),31.5,16,z,32.5,16,z],[node(1,0),node(1,1),48,31.5,z,48,32.5,z],[node(0,0),node(0,1),16,31.5,z,16,32.5,z],[node(0,1),node(1,1),31.5,48,z,32.5,48,z]
 ]});for(const [x,y]of [[0,0],[0,1],[1,0],[1,1]])g.install(x+':'+y,{surfaces:[[x*32,y*32,32,32,z,0,0,0,0,7]],solids:x===1?[[32,31.8,32,.4,z,4,0,'wall']]:[],doors:[]});g.regionIndex.set('unused','');
 const land=new LandWorld(g),goal={x:48,y:48,z};let point={x:31.5,y:16,z};for(let i=0;i<8&&Math.hypot(point.x-goal.x,point.y-goal.y)>.05;i++){const path=land.route(point,goal);assert(path.length);point=path.at(-1);}assert(Math.hypot(point.x-goal.x,point.y-goal.y)<.05);
});


test('floor-route continuations resume only at the verified landing and current door revision',()=>{
 const world=new ShipWarsMatch({bots:false}),a=world.join('walker');world.land={navigationRevision:3};const p={x:4,y:5,z:2.955},next=[{x:6,y:5,z:2.955}],path=Object.assign([],{waitingPassage:'passage:4:4:7',nextStart:p,continuation:next});
 assert.equal(world.heroRuntime.continueLand(a,p,path,3),true);assert.equal(a.landPath,next);assert.equal(world.heroRuntime.continueLand(a,p,path,2),false);assert.equal(world.heroRuntime.continueLand(a,{...p,z:1.205},path,3),false);
});

test('a continuous walking corridor still routes when the sector graph omits its crossing',()=>{
 const z=1.205,geometry=new LandGeometry({version:1,revision:'b'.repeat(64),width:96,height:32,size:32,
  chunks:[[0,0,0,1],[1,0,1,1],[2,0,2,1]],portals:[['1:0/7','2:0/7',63.5,12,z,64.5,12,z]]});
 for(let x=0;x<3;x++)geometry.install(x+':0',{surfaces:[[x*32,10,32,4,z,0,0,0,0,7]],solids:[],doors:[]});
 const land=new LandWorld(geometry),p={x:10,y:12,z},goal={x:45,y:12,z};
 const path=land.route(p,goal);
 assert.ok(path.length>0);assert.equal(path.at(-1).x,goal.x);
});
