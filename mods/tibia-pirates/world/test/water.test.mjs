import test from 'node:test';
import assert from 'node:assert/strict';
import {testWorld} from './helpers/world.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';
import {ragdollActive} from '../../naval/src/hero-ragdoll.mjs';
import {CameraController} from '../../naval/src/camera.mjs';
import {exportShoreProfile} from '../../naval/src/shore-profile.mjs';
import {shoreStandard,shoreMask,SHORE_WET} from '../../naval/src/shore-banks.mjs';
import {WorldMechanisms} from '../mechanisms.mjs';
import {landFloorHeight,LAND_SURFACE_FLOOR,LAND_LAST_FLOOR} from '../../naval/src/land-surfaces.mjs';

function coast(t){
 const fixture=testWorld(),{world,a}=fixture;t.after(fixture.close);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:1296,height:990,chunks:[[18,18,0,1]]});
 geometry.install('18:18',{surfaces:[[596,600,5,2,-.84,0,0,0,0,7],[601,600,3,2,-.85,0,0,0,0,7]],solids:[],doors:[]});
 world.land=new LandWorld(geometry);
 function fall(x){
  a.terrainSupport=null;a.groundSurface=null;a.flight={x,y:601,z:1,vx:0,vy:0,vz:-1,baseVx:0,baseVy:0};
  for(let i=0;i<30&&a.flight;i++)world.step(1/30);
 }
 return {...fixture,fall};
}

test('World ocean raises its mean by 15 cm and retains ripples',t=>{
 const {world}=coast(t),effects=world.environment.effectsAt();
 assert.equal(effects.seaLevel,.15);assert.equal(effects.seaState,'rippled');assert(effects.waves.length>0);
});
test('a falling player walks through 99 cm of water, swims at one metre, and walks back out',t=>{
 const {world,a,fall}=coast(t);fall(600.6);
 assert(a.terrainSupport);assert.equal(a.water,null);assert.equal(world.point(a).z,-.84);
 assert.equal(world.heroRuntime.landPoint(a).floor,7,'land routes start on the actual bank floor even below sea level');
 a.landDestination={x:600.1,y:601,z:-.84};
 world.heroRuntime.routeLand(a,a.worldPosition);
 assert.equal(a.landRouteJob.start.floor,7);
 world.input(a.id,{moveX:1},1);for(let i=0;i<9;i++)world.step(1/30);
 assert(a.water?.swimming);assert(world.point(a).x>=601);
 assert.equal(world.effects.some(e=>e.kind==='splash'),false);
 assert.equal(ragdollActive(a),false);
 const camera=new CameraController();camera.observe({id:'world',actor:a,time:world.time},0);
 assert.equal(camera.ragdoll,false);
 world.input(a.id,{moveX:-1},2);for(let i=0;i<14;i++)world.step(1/30);
 assert(a.terrainSupport);assert.equal(a.water,null);assert(world.point(a).x<601);
});
test('going overboard enters swimming without the crew overboard sound and keeps held movement',t=>{
 const {world,a}=coast(t);
 world.heroRuntime.sync(a,{x:608,y:601,z:1});a.terrainSupport=a.groundSurface=null;
 world.audio.observe(world);
 world.input(a.id,{moveX:1},1);
 world.overboard(a);
 assert(a.water?.swimming);
 const start=world.point(a).x;
 world.step(1/30);
 assert(world.point(a).x>start);
 assert.equal(world.audio.snapshot(world).events.some(e=>e.cue==='crew.overboard'),false);
 assert.equal(world.effects.some(e=>e.kind==='splash'),false);
});
for(let floor=LAND_SURFACE_FLOOR;floor<=LAND_LAST_FLOOR;floor++)test('curved shore round trips in eight directions on floor '+floor,t=>{
 const fixture=testWorld(),{world,a,store,atlas}=fixture;t.after(fixture.close);
 const ground=landFloorHeight(floor),level=floor===7?world.environment.effects.seaLevel:ground-.1;
 const profile=exportShoreProfile({width:32,inclination:45,seaLevel:0,handles:[[.4,1],[.6,0]]});
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),shoreline:shoreStandard(profile),size:32,width:1296,height:990,chunks:[[18,18,0,1]]});
 const banks=[],waters=[],ring=(x,y)=>Math.max(Math.abs(x),Math.abs(y));
 const surfaces=[[599,599,3,3,ground,0,0,0,0,floor]];
 // A dry island surrounded by two rings of curved banks and open water on all sides.
 for(let x=-5;x<=5;x++)for(let y=-5;y<=5;y++){
  const radius=ring(x,y);
  if(radius<=1)continue;
  if(floor>7)waters.push([600+x,600+y,1,1,level,floor]);
  if(radius>3){
   // Include both an exact one-metre bed and deep water without a mapped bottom.
   if(x>0||x===0&&y>0)surfaces.push([600+x,600+y,1,1,level-1,0,0,0,0,floor]);
   continue;
  }
  const mask=shoreMask((dx,dy)=>ring(x+dx,y-dy)===radius-1);
  banks.push([600+x,600+y,floor,4644,mask|(radius===3?SHORE_WET:0)]);
 }
 geometry.install('18:18',{surfaces,solids:[],doors:[],waters,banks});
 world.land=new WorldMechanisms(geometry,store,atlas).attach();
 const center=600.5,hp=a.hp;
 for(const [dx,dy] of [[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]]){
  world.place(a,{x:center,y:center,z:ground,floor});
  for(const sign of [1,-1]){
   const route='floor '+floor+' direction '+dx+','+dy+' leg '+sign;
   let waded=false,reached=false;
   for(let i=0;i<100;i++){
    world.input(a.id,{moveX:dx*sign,moveY:dy*sign},(a.inputSequence??0)+1);world.step(1/30);
    const p=world.point(a),radius=ring(Math.floor(p.x)-600,Math.floor(p.y)-600);
    if(radius<=3){
     assert(a.terrainSupport&&!a.water&&!a.flight,route+' lost footing');
     assert.equal(a.groundSurface.floor,floor,route);
     assert.equal(p.z,world.land.floorPoint(p,floor).z,route);
     if(p.z<level)waded=true;
    }else{
     assert(a.water?.swimming,route+' expected swimming');assert.equal(a.water.floor,floor,route);
    }
    const x=p.x-center,y=p.y-center;
    assert(Math.abs(x*dy-y*dx)<.15,route+' drifted off course');
    const progress=(x*dx+y*dy)/(dx*dx+dy*dy);
    if(sign===1?progress>4:progress<1){reached=true;break;}
   }
   assert(waded&&reached,route+' failed to cross the shallows');assert.equal(a.hp,hp,route);
  }
 }
});
test('a swimmer cannot cross a solid quay or drift through it after movement input expires',t=>{
 const {world,a,fall}=coast(t);
 const geometry=world.land.geometry;
 geometry.install('18:18',{surfaces:[],solids:[[604.6,600,.5,2,-2,2,0,'quay']],doors:[]});
 fall(604);world.input(a.id,{moveX:1},1);
 for(let i=0;i<60;i++)world.step(1/30);
 assert(a.water?.swimming);assert(world.point(a).x<604.41);
});
test('a swimmer cannot pass through the underside of a bank above stepping height',t=>{
 const {world,a,fall}=coast(t);
 world.land.geometry.install('18:18',{surfaces:[[605,600,2,2,.6,0,0,0,0,7]],solids:[],doors:[]});
 fall(604.4);world.input(a.id,{moveX:1},1);
 for(let i=0;i<20;i++)world.step(1/30);
 assert(a.water?.swimming);assert(world.point(a).x<605);
});
test('rejoining inside the sloping earth bank restores footing and lets the player walk out',t=>{
 const {world,a}=coast(t);
 world.land.geometry.install('18:18',{surfaces:[[599,600,1,1,1.205,0,0,0,0,7]],solids:[],doors:[],banks:[[600,600,7,4644,8]]});
 const p={x:600.6,y:600.5,z:.15,floor:7};
 const bank=world.land.floorPoint(p,7);assert(bank.z>p.z+.25);
 a.groundSurface=a.terrainSupport=null;a.water={...p,surfaceZ:p.z,swimming:true,vx:0,vy:0};world.leave(a.id);
 const resumed=world.join('owner',a.id);
 assert.equal(resumed.water,null);assert.equal(world.point(resumed).z,bank.z);
 world.input(a.id,{moveX:-1},1);for(let i=0;i<12;i++)world.step(1/30);
 assert(world.point(resumed).x<600);assert.equal(world.point(resumed).z,1.205);
});
test('an underground pool keeps its own level and the ocean does not fill a dry surface opening',t=>{
 const {world}=coast(t);
 const geometry=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,width:1296,height:990,chunks:[[18,18,0,1]],holes:[[610,600,7]]});
 geometry.install('18:18',{surfaces:[],solids:[],doors:[],waters:[[604,600,1,1,-.75,8]]});
 world.land=new LandWorld(geometry);
 assert.equal(world.waterContact({x:604.5,y:600.5,z:-1.5},8).level,-.75);
 assert.equal(world.waterContact({x:610.5,y:600.5,z:.15},7),null);
});
for(const pvp of [false,true])test('open water permits sustained swimming and reconnect, PvP '+pvp,t=>{
 const {world,a,fall}=coast(t);world.character(a.id).pvp=pvp;world.character(a.id).combatUntil=world.epoch()+60;
 world.random=()=>.9; // Keep this swim and reconnect check clear of random shark encounters.
 fall(608);const hp=a.hp;
 world.input(a.id,{moveY:1},1);for(let i=0;i<219;i++)world.step(.1);
 assert(!a.dead);assert(a.water?.swimming);assert.equal(a.hp,hp);assert(world.point(a).y>601.5);
 const {x,y}=world.point(a);world.leave(a.id);const resumed=world.join('owner',a.id);
 assert(resumed.water?.swimming);assert.equal(world.point(resumed).x,x);assert.equal(world.point(resumed).y,y);
});

test('an ocean swimmer can descend, hold depth, follow the seabed, reconnect and surface',t=>{
 const {world,a,fall}=coast(t),g=world.land.geometry;
 g.install('18:18',{surfaces:[[602,600,8,4,-3,0,0,0,0,7]],solids:[[606,600,1,4,-3,-1.3,0,'rock']],doors:[],waters:[[602,600,8,4,0,7]]});
 world.random=()=>.9;fall(604);
 let seq=0;function hold(actor,input,n){for(let i=0;i<n;i++){world.input(actor.id,input,++seq);world.step(1/30);}}
 hold(a,{dive:true},10);assert(a.water.diving);const mid=a.water.z;assert(mid<a.water.surfaceZ-.2);
 hold(a,{},10);assert.equal(a.water.z,mid);
 hold(a,{dive:true},100);assert(a.water.onSeabed);assert(Math.abs(a.water.z-.85+3)<.1);
 hold(a,{moveY:1},9);assert(a.water.y>601.4);assert(a.water.onSeabed);
 hold(a,{moveX:1},40);assert(a.water.x<605.81,'solid rock stops a submerged swimmer');
 const z=a.water.z;world.leave(a.id);const resumed=world.join('owner',a.id);
 assert(resumed.water.diving);assert(Math.abs(resumed.water.z-z)<.001);
 hold(resumed,{jump:true},100);assert(resumed.water.swimming&&!resumed.water.diving);assert.equal(resumed.water.z,resumed.water.surfaceZ);
});

test('a diver follows a sloped bottom both ways and wades out at a shallow bank',t=>{
 const {world,a,fall}=coast(t),g=world.land.geometry;
 g.install('18:18',{surfaces:[[601,600,2,3,-2.5,0,0,0,0,7],[603,600,4,3,-2.5,0,2,2,0,7],[607,600,1,3,-.5,0,0,0,0,7]],solids:[],waters:[],doors:[]});
 world.random=()=>.9;fall(602);
 let seq=0;function swim(input,n){for(let i=0;i<n;i++){world.input(a.id,input,++seq);world.step(1/30);}}
 swim({dive:true},80);assert(a.water.onSeabed);const flat=a.water.z;
 swim({moveX:1},33);const uphill=a.water.z;assert(uphill>flat+.4&&a.water.onSeabed);
 swim({moveX:-1},20);assert(a.water.onSeabed&&a.water.z<uphill-.3,'follows the descending slope');
 swim({moveX:1},49);assert(!a.water&&a.terrainSupport&&world.point(a).x>607,JSON.stringify(world.point(a)));
});



test('a surface dive cannot use an exposed cave floor beneath a mapped opening',t=>{
 const {world,a,fall}=coast(t);
 const g=new LandGeometry({version:1,revision:'e'.repeat(64),size:32,width:1296,height:990,chunks:[[18,18,0,1]],holes:[[604,601,7]]});
 g.install('18:18',{surfaces:[[602,600,5,3,-3,0,0,0,0,8]],solids:[],waters:[[602,600,5,3,0,7]],doors:[]});
 world.land=new LandWorld(g);fall(604.5);assert(a.water?.swimming);
 for(let i=1;i<=15;i++){world.input(a.id,{dive:true},i);world.step(1/30);}
 assert(!a.water.diving);assert.equal(a.water.z,a.water.surfaceZ);
});

test('a diver can swim under a dock, meet its underside and surface beyond it',t=>{
 const {world,a,fall}=coast(t),g=world.land.geometry;
 g.install('18:18',{surfaces:[[601,600,7,4,-3,0,0,0,0,7]],solids:[[604,600,1,3,-.25,.1,0,'dock']],waters:[],doors:[]});
 world.random=()=>.9;fall(603);
 let seq=0;function hold(input,n){for(let i=0;i<n;i++){world.input(a.id,input,++seq);world.step(1/30);}}
 hold({dive:true},80);assert(a.water.onSeabed);
 hold({moveX:1},17);assert(a.water.x>604.3&&a.water.x<604.8);
 hold({jump:true},80);assert(a.water.diving&&a.water.z<-.75);
 const stopped=a.water.z;hold({jump:true},8);assert.equal(a.water.z,stopped);
 hold({moveX:1},16);assert(a.water.x>605.4);hold({jump:true},80);
 assert(!a.water.diving);assert.equal(a.water.z,a.water.surfaceZ);
});
