import test from 'node:test';import assert from 'node:assert/strict';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {WorldMechanisms} from '../mechanisms.mjs';import {WorldStore} from '../store.mjs';
import {mechanismGeometry} from '../../naval/src/land-mechanisms.mjs';
test('overlapping openings preserve surrounding floors, lower landings and source metadata',()=>{
 const upper={id:'upper',itemId:352,r:[0,0,4,4,-.65,0,0,0,0,8]},lower={id:'lower',r:[0,0,4,4,-2.505,0,0,0,0,9]},base={index:{revision:'e'.repeat(64)},portals:new Map(),passages:new Map(),query:()=>({surfaces:[upper,lower],solids:[],doors:[],waters:[],missing:false})},state={revision:1,surfaces:[],voids:[[1,1,2,2,-.65],[2,2,2,2,-.65]]},geometry=mechanismGeometry(base,()=>state),land=new LandWorld(geometry),surfaces=geometry.query(0,0,4,4).surfaces;
 assert.equal(surfaces.filter(s=>s.id==='upper').reduce((n,s)=>n+s.r[2]*s.r[3],0),9);
 assert(surfaces.filter(s=>s.id==='upper').every(s=>s.itemId===352));assert.equal(surfaces.find(s=>s.id==='lower'),lower);
 assert(land.support({x:.5,y:2,z:-.65}));assert.equal(land.support({x:1.5,y:1.5,z:-.65}),null);
 assert.equal(land.sweep({x:1.5,y:1.5,z:-.6},{x:1.5,y:1.5,z:-3}).id,'lower');
 assert.equal(land.sweep({x:.5,y:.5,z:-.6},{x:.5,y:.5,z:-3}).id,'upper');
 state.revision++;state.voids=[];assert.equal(geometry.query(0,0,4,4).surfaces[0],upper);
});
test('the sewer bridge cuts only its tiles out of a coalesced dirt floor on server and client',()=>{
 const surface={id:'7:11/82',itemId:352,r:[224,361,4,2,-.65,0,0,0,0,8]},base={query:()=>({surfaces:[surface],solids:[],doors:[],waters:[],missing:false}),index:{revision:'d'.repeat(64)},portals:new Map(),passages:new Map()},store=new WorldStore(),atlas={source:({x,y})=>({x:x-31875.5,y:32567.5-y,z:-.65})},m=new WorldMechanisms(base,store,atlas),server=m.attach(),client=new LandWorld(base);
 try{
  for(const open of [false,true,false]){
   if(m.state.bridge!==open)m.toggleBridge([]);client.applyMechanisms(m.snapshot());
   for(const land of [server,client]){
    for(const x of [226.01,226.5,227.5,227.99])assert(land.support({x,y:362.5,z:-.65}),'dirt floor outside bridge remains supported');
    assert.equal(Boolean(land.support({x:224.5,y:362.5,z:-.65})),open);
    assert(land.support({x:224.5,y:361.5,z:-.65}),'floor beside the bridge remains supported');
    let p={x:226.1,y:362.5,z:-.65};for(let i=0;i<20;i++){const step=land.move(p,{x:1,y:0},1/60,4);assert(step.support,'ordinary walking across 226,362 and 227,362 never enters flight');p=step.point;}
   }
  }
  assert.deepEqual(surface.r,[224,361,4,2,-.65,0,0,0,0,8]);assert.equal(base.query().surfaces[0],surface);
 }finally{store.close();}
});
test('drawbridge state changes shared support and prediction without mutating static geometry',()=>{
 const base={nodeAt:p=>'region:'+Math.floor(p.x/2),query:()=>({surfaces:[],solids:[],doors:[],waters:[],missing:false}),index:{revision:'a'.repeat(64)},portals:new Map(),passages:new Map()},atlas={source:({x,y,z})=>({x:x-32000,y:y-32000,z:-2})},store=new WorldStore(),m=new WorldMechanisms(base,store,atlas),server=m.attach(),client=new LandWorld(base),p={x:100.5,y:205.5,z:-2};
 assert.equal(server.support(p),null);m.toggleBridge([]);client.applyMechanisms(m.snapshot());assert(server.geometry.portals.size>0);assert(client.geometry.portals.size>0);assert(server.support(p));assert(client.support(p));assert.equal(base.query().surfaces.length,0);assert.throws(()=>m.toggleBridge([p]),/occupied/);m.toggleBridge([]);client.applyMechanisms(m.snapshot());assert.equal(client.support(p),null);assert.equal(server.geometry.portals.size,0);assert.equal(base.portals.size,0);store.close();
});
test('the lowered sewer bridge meets the east landing across both channel tiles',t=>{
 const bank=landFloorHeight(8),store=new WorldStore();t.after(()=>store.close());
 const atlas={source:({x,y})=>({x:x-31875.5,y:32567.5-y,z:x===32100||x===32101?bank-.41:bank})};
 const base={index:{},portals:new Map(),passages:new Map(),query:()=>({surfaces:[{id:'banks',r:[223,362,4,1,bank,0,0,0,0,8]}],solids:[],doors:[],waters:[],missing:false})};
 const mechanisms=new WorldMechanisms(base,store,atlas),land=mechanisms.attach();
 const start={x:226.5,y:362.5,z:bank,floor:8};
 assert.equal(land.support({...start,x:225.5}),null);
 mechanisms.toggleBridge([]);
 const crossing=land.move(start,{x:-1,y:0},1,3);
 assert(Math.abs(crossing.point.x-223.5)<1e-6);assert.equal(crossing.point.z,bank);assert.ok(crossing.support);
 mechanisms.toggleBridge([]);assert.equal(land.support({...start,x:224.5}),null);
});

test('a shovel opens only a verified source hole, shares its floor opening, and persists it',()=>{
 const surface={id:'ground/0',r:[10,10,1,1,1.205,0,0,0,0,7]},base={query:()=>({surfaces:[surface],solids:[],doors:[],waters:[],missing:false}),index:{revision:'b'.repeat(64)},portals:new Map(),passages:new Map()},store=new WorldStore(),atlas={source:({x,y,z})=>({x:x>30000?x-32000:x,y:y>30000?y-32000:y,z}),data:{mechanisms:[{id:'grave-one',kind:'shovel',point:{x:10.5,y:10.5,z:1.205},floor:7}]}};
 const m=new WorldMechanisms(base,store,atlas),server=m.attach(),client=new LandWorld(base),p={x:10.5,y:10.5,z:1.205};assert(server.support(p));assert.throws(()=>m.dig('forged'),/hole/i);m.dig('grave-one');client.applyMechanisms(m.snapshot());assert.equal(server.support(p),null);assert.equal(client.support(p),null);assert.equal(new WorldMechanisms(base,store,atlas).attach().support(p),null);store.close();
});

test('matching ordinary keys never grant house, quest, level or sealed-door permissions',()=>{
 const base={query:()=>({surfaces:[],solids:[],doors:[],waters:[],missing:false}),index:{revision:'c'.repeat(64)},portals:new Map(),passages:new Map()},store=new WorldStore(),atlas={source:({x,y,z})=>({x:x-32000,y:y-32000,z}),data:{mechanisms:[{id:'ordinary',kind:'key-door',actionId:4601},{id:'sealed',kind:'key-door',actionId:101}]}},m=new WorldMechanisms(base,store,atlas);
 assert.throws(()=>m.unlock('ordinary',{actionId:4603}),/match/);assert.throws(()=>m.unlock('quest',{actionId:4601}),/match/);assert.throws(()=>m.unlock('sealed',{actionId:101}),/match/);m.unlock('ordinary',{actionId:4601});assert.deepEqual(m.state.keys,['ordinary']);assert.deepEqual(new WorldMechanisms(base,store,atlas).state.keys,['ordinary']);store.close();
});

test('ladder shafts open at the head of the ladder while tool-operated lids follow their state',t=>{
 const store=new WorldStore();t.after(()=>store.close());
 const z=landFloorHeight(7),lower=landFloorHeight(8);
 const ladder=x=>['passage:'+x+':5:8',x+.5,5.5,lower,8,x+.5,4.5,z,7,'ladder',0];
 const base=new LandGeometry({version:1,revision:'b'.repeat(64),width:32,height:32,size:32,chunks:[[0,0,0,1]],passages:[ladder(3),ladder(4)]});
 base.install('0:0',{surfaces:[[0,0,12,12,z,0,0,0,0,7],[0,0,12,12,lower,0,0,0,0,8]],solids:[],doors:[]});
 let now=0;const m=new WorldMechanisms(base,store,{source:()=>({x:30.5,y:30.5,z:lower}),data:{mechanisms:[{id:'lid',kind:'shovel',floor:7,point:{x:4.5,y:5.5,z},type:468}]}},()=>now);
 const client=new LandWorld(base);
 for(const opened of [false,true,false]){
  if(opened)m.dig('lid');else{now+=61;m.expire();}
  client.applyMechanisms(m.snapshot());
  for(const world of [client,m.attach()]){
   assert(world.geometry.holes.has('3:5:7'));
   assert.equal(world.geometry.holes.has('4:5:7'),opened);
   assert.equal(world.support({x:3.5,y:5.5,z}),null);
   assert.equal(Boolean(world.support({x:4.5,y:5.5,z})),!opened);
   assert.equal(world.support({x:3.5,y:4.5,z}).floor,7);
  }
 }
});
