import {installCanvas} from '../../naval/test/helpers/canvas.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';

import {WorldLightView} from '../web/world-light-view.mjs';
import {WorldLightField} from '../web/light-field.mjs';
import {ItemCatalogue} from '../items.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {actorProjection,castsWorldShadow,visibleLight,handPosition,fixtureProfile,shadowHull,sunOffset,sunShadowStrength,nearbyFixtures} from '../web/lighting.mjs';

test('one ground projection follows the strongest light reaching the actor',()=>{
 const p={x:2,y:0,z:0},sun={sunX:1,sunY:.5,sunZ:0},lamp={x:0,y:0,z:1.6,radius:5};
 const project=(day,light,strength)=>actorProjection(p,sun,day,[light],()=>strength);
 assert.ok(project(1,lamp,.5).dx<0);
 assert.ok(project(0,lamp,.5).dx>0);
 assert.ok(project(0,{...lamp,x:4},.5).dx<0);
 assert.equal(project(0,lamp,0),null);
 assert.equal(project(0,{...lamp,x:10},1),null);
 assert.ok(Math.hypot(project(0,lamp,.5).dx,project(0,lamp,.5).dy)<=3);
});

test('the player casts a dense shadow near a lamp that fades as incident light falls',()=>{
 const point={x:1,y:0,z:0},lamp={x:0,y:0,z:2,radius:5};
 const project=strength=>actorProjection(point,{},0,[lamp],()=>strength,true);
 assert.ok(project(.8).opacity>.75);assert.ok(project(.4).opacity>.50);
 assert.ok(project(.04).opacity<.25);assert.equal(project(0),null);
});

test('P45 lighting receives the same predicted player and foot position as the sprite on every frame',()=>{
 const snapshot={id:'me',worldPosition:{x:1,y:2,z:1.205}},player={...snapshot,moving:true};
 const state={crew:[snapshot],ships:[]},lights=new WorldLightView({selected:'me',oceanTime:0,presentation:{value:{}}});
 const frames=[];
 lights.field.drawP45=(_host,_items,_sun,actor,_state,_get,_now,_visible,foot)=>frames.push([actor,foot]);
 for(const x of [1.01,1.04,1.07]){
  const playerWorld={...snapshot.worldPosition,x};
  lights.p45({state,player,playerWorld,items:[],visibleCrew:[],alpha:.5,now:x*100});
  assert.deepEqual(frames.at(-1),[player,playerWorld]);
 }
});

test('the native floor overlay leaves the compositor as soon as a 3D transition starts',()=>{
 const host={cameraPose:{opacity:0}},lights=new WorldLightView(host);
 const surface={isConnected:true,hidden:false,remove(){this.isConnected=false;}};
 Object.assign(lights.field,{surface,surfaceAt:10});
 lights.finishFrame(10);assert.equal(surface.isConnected,true);
 host.cameraPose.opacity=.1;lights.finishFrame(10);
 assert.equal(surface.hidden,true);assert.equal(surface.isConnected,false);
});

test('sun shadows fade with storm cover and disappear below the horizon',()=>{
 assert.equal(sunShadowStrength({day:1,sunY:.8,storm:0}),1);
 assert.ok(Math.abs(sunShadowStrength({day:1,sunY:.8,storm:1})-.3)<1e-6);
 assert.equal(sunShadowStrength({day:.4,sunY:-.01,storm:0}),0);
});

test('only equipped lit torches or active light spells publish an appearance',()=>{
 const actor={items:[{type:2051,slot:'left',uid:'private'},{type:2055,parent:'bag'}],conditions:[]};
 assert.equal(visibleLight(actor,10),'left');
 actor.items[0].slot='ammo';assert.equal(visibleLight(actor,10),'back');
 const origin={x:0,y:0,z:0};assert.ok(handPosition(origin,0,'back').x<0);assert.ok(handPosition(origin,Math.PI/2,'back').y<0);
 actor.items[0].type=2056;
 assert.equal(visibleLight(actor,10),undefined);
 actor.conditions=[{kind:'light',until:12}];
 assert.equal(visibleLight(actor,11),'aura');
 assert.equal(visibleLight(actor,12),undefined);
 assert.ok(handPosition({x:0,y:0,z:1},0,'left').y>handPosition({x:0,y:0,z:1},0,'right').y);
});
test('a low crate casts a finite shadow opposite the torch and a wall blocks to its radius',()=>{
 const crate=[1,-.5,1,1,0,.5],torch={x:0,y:0,z:1};
 const extent=(caster,light)=>shadowHull(caster,light,0,6).map(p=>p[0]);
 assert.equal(Math.max(...extent(crate,torch)),4);
 assert.ok(Math.min(...extent(crate,{...torch,x:3}))<1);
 assert.ok(Math.max(...extent([...crate.slice(0,5),2],torch))>=6);
 assert.deepEqual(shadowHull([1,0,1,1,-3,-1],torch,0,6),[]);
 assert.ok(Math.abs(sunOffset({sunX:.5,sunY:.2,sunZ:0},1)[0])>Math.abs(sunOffset({sunX:.5,sunY:.8,sunZ:0},1)[0]));
});
test('dense scenes reserve the local torch and keep three remote slots through a priority change',()=>{
 const field=new WorldLightField(),p={x:0,y:0,z:1.205};
 field.center=p;field.floor=7;
 const crew=Array.from({length:25},(_,n)=>({id:'p'+n,light:'right',worldPosition:{...p,x:n/2},facing:0}));
 const state={crew,time:0,fixedLights:Array.from({length:48},(_,n)=>[n%8,Math.floor(n/8),7,2059])};
 const select=()=>field.sources(state,crew[0],a=>a.worldPosition);
 for(let i=0;i<4;i++)select();
 crew[1].worldPosition.x=12;crew[8].worldPosition.x=.25;
 for(let i=0;i<6;i++){const sources=select();assert.equal(sources.filter(s=>s.local).length,1);
  assert(sources.filter(s=>s.plain).length<=3);assert.equal(sources.filter(s=>s.kind==='wall').length,32);}
 assert(field.remote.has('p8'));
 field.slow=true;assert.equal(select().filter(s=>s.kind==='wall').length,16);
});

test('nearby storeys receive fixed, carried and spell light without needing a lamp on the receiving storey',t=>{
 installCanvas(t);
 const field=new WorldLightField(),p={x:0,y:0,z:landFloorHeight(7)},player={id:'me',light:'right',worldPosition:p,groundSurface:{floor:7}};
 const state={time:0,crew:[player],fixedLights:[[0,1,7,1480]],events:[{type:'spell-light',time:0,origin:p,position:p,element:'energy'}]};
 field.floor=6;field.center=p;
 const sources=field.sources(state,player,a=>a.worldPosition);
 assert.deepEqual(sources.map(s=>s.kind).sort(),['energy','lamp','torch']);
 assert(sources.every(s=>s.weight>0&&s.weight<1));
 field.floor=0;assert.equal(field.sources(state,player,a=>a.worldPosition).length,0);
});
test('a carried torch creates and releases spill-only atlas layers above and below the player',t=>{
 installCanvas(t);
 t.mock.method(performance,'now',()=>0);
 const field=new WorldLightField(),point={x:0,y:0,z:landFloorHeight(7)};
 t.mock.method(field,'projectActors',()=>{});
 const player={id:'carrier',light:'right',groundSurface:{floor:7}},state={crew:[player],time:0};
 const args={player,point,state,getPosition:()=>point,sun:{sunY:-1},world:{geometry:{query:()=>({})}}};
 const frame=now=>field.updateVisible({...args,now},{localCutaway:true,first:6,last:8});
 frame(100);
 for(const floor of [6,8]){
  const layer=field.lowerFields.get(floor);
  assert.ok(layer?.cache.has(player.id)&&layer.presented);
  assert.ok(!layer.actorShade);
 }
 player.light=null;
 frame(300);
 assert.equal(field.lowerFields.size,0);
 assert.equal(field.atlasGrid,0);
});
test('installed catalogues allow all torch fuel stages in either hand',()=>{
 const native=Array.from({length:7},(_,n)=>({id:n+2050,slot:null}));
 const catalogue=new ItemCatalogue(native);
 for(const item of native)assert.equal(catalogue.get(item.id).slot,'hand');
});

test('expensive adjacent floors share the frame allowance and each gets a turn',t=>{
 const field=new WorldLightField(),player={groundSurface:{floor:7}},point={x:0,y:0,z:landFloorHeight(7)};
 Object.assign(field,{center:point,floor:7,lowerFirst:4,lowerLast:7,lowerScan:field.version,lowerFields:new Map()});
 const visits=[];let elapsed=0;
 t.mock.method(performance,'now',()=>elapsed);
 t.mock.method(field,'update',()=>visits.push(7));
 const presented=[];
 t.mock.method(field,'writeLowerFloor',f=>presented.push(f));
 for(const floor of [4,5,6])field.lowerFields.set(floor,{update(){visits.push(floor);elapsed+=5;}});
 for(const now of [0,34,68]){
  field.updateVisible({point,player,now},{first:4,last:7,localCutaway:true});
  if(now===0)assert.deepEqual(presented.slice().sort(),[4,5,6],'all atlas slots must realign, even for deferred storeys');
 }
 assert.deepEqual(visits,[7,4,7,5,7,6]);
});
test('street lamp collision boxes are transparent to light while adjacent casters retain their shadows',()=>{
 for(const type of [1479,1480,9575,9576,9577,9578,9579,9580,9581,9582,9768,9769]){
  assert.equal(castsWorldShadow('prop:196:373:7:'+type),false);
 }
 for(const ref of ['prop:196:373:7:1738','door:196:373:7','terrain:7:919','item:ground:1480']){
  assert.equal(castsWorldShadow(ref),true);
 }
 assert.equal(fixtureProfile(1479),undefined);assert.equal(fixtureProfile(1480),'lamp');
});

test('a balcony snapshot includes nearby lamps below while reserving room for its own fixtures',()=>{
 const find=nearbyFixtures([[1,1,6,2059],[1,1,7,1480],[1,1,8,1423],[1,1,11,1480]]);
 assert.deepEqual(find({x:1,y:1},6,9).map(row=>row[2]),[6,7,8]);
});
test('fixtures respect floor and range, unlit fixture variants stay dark',()=>{
 assert.equal(fixtureProfile(1479),undefined);assert.equal(fixtureProfile(1480),'lamp');
 assert.ok(fixtureProfile(2059));assert.ok(fixtureProfile(1423));assert.equal(fixtureProfile(2058),undefined);
 const rows=[[0,0,7,2059],[1,1,8,2059],[100,100,7,1423]];
 const find=nearbyFixtures(rows);
 assert.deepEqual(find({x:1,y:0},7),[rows[0]]);
});

test('a ramp retains the lit street through preparation, atlas handoff and the return trip',t=>{
 installCanvas(t);const field=new WorldLightField();
 t.mock.method(field,'projectActors',()=>{});
 let work=0,now=0;
 t.mock.method(performance,'now',()=>work);
 const lamps=Array.from({length:9},(_,i)=>[i,0,7,2059]);
 const state={crew:[],fixedLights:lamps,time:0},player={terrainSupport:true,groundSurface:{floor:7}};
 const world={geometry:{query(){work++;return {};}}},sun={sunY:0};
 const frame=(floor,x=2)=>{
  player.groundSurface.floor=floor;
  field.updateVisible({state,world,player,sun,point:{x,y:0,z:landFloorHeight(floor)},getPosition:()=>null,now:now+=100},{last:7});
 };
 for(let i=0;i<90;i++)frame(7);
 assert.equal(field.fixed.length,9);
 const stamps=field.fixed.map(row=>row.image);
 let reached=false;
 for(let i=0;i<90;i++){
  frame(6,5);
  assert.ok(field.center,'a pending hill region must not disable the street lights');
  if(field.floor===7)continue;
  reached=true;
  const layer=field.lowerFields.get(7);
  assert.ok(layer?.presented,'the first hill frame must contain the previously lit floor');
  assert.equal(layer.groundImage,undefined,'model views need only the shared light atlas');
 }
 assert.ok(reached);
 assert.equal(field.lowerFields.get(7).fixed.length,9);
 assert(field.lowerFields.get(7).fixed.every(s=>stamps.includes(s.image)),'fixtures must reuse their original occlusion stamps');
 for(let i=0;i<90;i++)frame(7,5);
 assert.equal(field.floor,7);assert.equal(field.fixed.length,9);
 assert(field.fixed.every(s=>stamps.includes(s.image)));
 assert.equal(field.lowerFields.size,0);
});

test('reusing an offset street texture clips it to its own atlas tile',t=>{
 const {context}=installCanvas(t),field=new WorldLightField(),image={};
 Object.assign(field,{atlasFloor:5,atlasGrid:2,lowerAtlas:document.createElement('canvas'),center:{x:8,y:0}});
 const draws=[];context.drawImage=(...args)=>draws.push(args);
 field.writeLowerFloor(7,image,{x:0,y:8});
 assert.deepEqual(draws,[[image,32,0,96,96,128,32,96,96]]);
 field.writeLowerFloor(7,image,{x:64,y:0});
 assert.equal(draws.length,1);
});

test('adjacent light regions reuse shadow blockers until a door changes',t=>{
 installCanvas(t);
 const field=new WorldLightField(true),base=landFloorHeight(7);
 const door=[1,1,1,1,base,base+1.5],state={crew:[],time:0};
 let queries=0,doorChecks=0;
 const world={doorRevision:0,geometry:{query(){queries++;return {solids:[door]};}},
  solid(){doorChecks++;return world.doorRevision===0;}};
 const update=x=>field.update({state,world,point:{x,y:0,z:base},player:{groundSurface:{floor:7}},sun:{},now:100},7);
 t.mock.method(performance,'now',()=>0);
 update(0);
 assert.deepEqual(field.solids,[door]);
 const first=queries;
 update(8);
 assert.ok(queries>first&&queries<first*2);
 assert.equal(doorChecks,queries,'overlapping cells retain the evaluated door state');
 world.doorRevision++;
 update(8);
 assert.deepEqual(field.solids,[]);
});

test('sun casters stay anchored over the same street across changes of player height',()=>{
 const field=new WorldLightField(),state={},slab=[1,1,4,3,1.205,0,0,0,0,7];
 const cave=[1,1,4,3,landFloorHeight(14),0,0,0,0,14];
 const world={geometry:{collisionRevision:0,query:(x,y,x2,y2,bottom,top)=>({surfaces:[slab,cave].filter(r=>r[4]>=bottom&&r[4]<=top).map(r=>({r,id:r[9]})),solids:[]})}};
 const point={x:3,y:2,z:1.205};
 let street;
 for(let i=0;i<100&&!street;i++)street=field.sunRegion(world,state,point);
 assert(street?.boxes.some(b=>b[0]===1&&b[1]===1&&b[2]===4),'street physically shades the cave');
 assert(street.boxes.some(b=>b[5]===cave[4]),'the roof over the deepest cave is also a physical caster');
 assert.strictEqual(field.sunRegion(world,state,{...point,z:-.65}),street);
});

test('descending keeps the upstairs lamp and actor shadow in the secondary atlas',t=>{
 installCanvas(t);
 const field=new WorldLightField(),sun={day:0,sunY:-1,storm:0};
 const actor={id:'upper',worldPosition:{x:1,y:1,z:landFloorHeight(7)}};
 const state={crew:[actor],fixedLights:[[0,1,7,2059]],time:0};
 const player={id:'me',terrainSupport:true,groundSurface:{floor:7}};
 const world={geometry:{query(){return {};}}};
 const painted=[];
 t.mock.method(WorldLightField.prototype,'projectActors',function(...args){painted.push(this.floor);});
 let now=0;
 for(const floor of [7,8]){
  player.groundSurface.floor=floor;
  for(let n=0;n<40;n++)field.updateVisible({state,player,point:{x:2,y:1,z:landFloorHeight(floor)},world,sun,getPosition:a=>a.worldPosition,now:now+=100},{localCutaway:true,first:0,last:10});
 }
 const upstairs=field.lowerFields.get(7);
 assert.equal(upstairs.fixed.length,1);
 assert(upstairs.presented&&upstairs.actorShade&&field.otherShadows);
 assert(field.atlasFloor<7);
 assert(painted.includes(7)&&painted.includes(8));
});

test('night skips sun caster geometry and dawn picks up the current region',()=>{
 const field=new WorldLightField();let calls=0;
 const world={geometry:{query(){calls++;return {solids:[],surfaces:[]};}}};
 const point={x:4,y:8,z:1.205},state={};
 for(let i=0;i<5;i++)assert.equal(field.sunRegion(world,state,point,-.1),undefined);
 assert.equal(calls,0);
 let region;for(let i=0;i<100&&!region;i++)region=field.sunRegion(world,state,point,.1);
 assert.ok(region);const dayCalls=calls;
 assert.equal(field.sunRegion(world,state,{...point,x:80},-.1),undefined);
 assert.equal(calls,dayCalls);
});

test('actor sunlight samples the receiver and caster paths without a synchronous canvas readback',t=>{
 installCanvas(t);
 const field=new WorldLightField(),point={x:0,y:0,z:landFloorHeight(7)},player={id:'captain',terrainSupport:true};
 Object.assign(field,{center:point,floor:7,outdoors:true,figurePath:{},regionKey:'town'});
 field.allocate();
 let covered=false,ground=true,samples=0;
 field.sunKey='early';
 field.shade={width:128,height:128,getContext:()=>({isPointInPath:()=>{samples++;return covered;},getImageData(){throw Error('synchronous shadow readback');}})};
 field.receivers={getContext:()=>({isPointInPath:()=>ground})};
 field.regions.set('town',{});
 const update=()=>field.projectActors({crew:[player]},player,point,()=>point,{sunY:.8,sunX:.4,sunZ:0,day:1,storm:0},[]);
 update();assert.equal(field.playerLit,true);
 update();assert.equal(samples,4,'stationary actors reuse exact coverage of the same texel');
 point.x+=.5;field.center={x:0,y:0};update();assert.equal(samples,8,'movement samples a new texel');
 covered=true;field.sunKey='late';update();assert.equal(field.playerLit,false);
 ground=false;field.receivers={...field.receivers};update();assert.equal(field.playerLit,true);
});
