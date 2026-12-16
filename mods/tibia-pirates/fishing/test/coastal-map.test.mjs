import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {compactCoastGrid,validateCoastalMap,FishingCoast} from '../src/coastal-map.mjs';
import {coastalSegmentHit,coastalBoxes,coastalCandidates} from '../../naval/src/coastal-geometry.mjs';
import {harpoonTerrainHit} from '../../naval/src/harpoon-tether.mjs';
import {hullContact,hullGeometry,resolveHullCollision} from '../../naval/src/ship-collision.mjs';
import {forceVoyageView} from '../src/force-prototype-ui.mjs';

const profile=()=>({version:1,id:'test-coast',name:'Test Coast',width:768,height:512,cellSize:6,rects:[[480,0,48,512,0]],props:[[490,250,10,8,1.2,5,4]],ports:[{id:'test-port',name:'Test Port',x:440,y:256,radius:20,heading:Math.PI}]});
test('coast grid compaction preserves water passages and bounds rectangle sizes',()=>{
 const grid=[[1,1,0,2],[1,1,0,2],[0,1,0,2]],rects=compactCoastGrid(grid,3,2);
 const restored=grid.map(row=>row.map(()=>0));for(const [x,y,w,h,kind]of rects){assert.ok(w<=6&&h<=6);for(let j=y/3;j<(y+h)/3;j++)for(let i=x/3;i<(x+w)/3;i++){assert.equal(restored[j][i],0);restored[j][i]=kind+1;}}
 assert.deepEqual(restored,grid);
});
test('coast profiles reject unbounded, malformed or landlocked ports and detach supplied data',()=>{
 const input=profile(),coast=validateCoastalMap(input);input.ports[0].x=99;assert.equal(coast.ports[0].x,440);assert.ok(Object.isFrozen(coast.rects));
 assert.throws(()=>validateCoastalMap({...profile(),rects:[[NaN,0,4,4,0]]}));assert.throws(()=>validateCoastalMap({...profile(),rects:Array(2049).fill([1,1,1,1,0])}));
 const bad=profile();bad.ports[0].x=490;assert.throws(()=>validateCoastalMap(bad),/water|clearance/i);
 const native=profile();native.raster={url:'/coastal-native/thais/manifest.json'};assert.deepEqual(validateCoastalMap(native).raster,native.raster);native.raster.url='https://outside.invalid/map.json';assert.throws(()=>validateCoastalMap(native),/raster/i);
});
test('only an opted-in coastal voyage starts and banks at its named city port',()=>{
 const legacy=new FishingExpedition();assert.equal(legacy.map.coast,undefined);
 const standard=new FishingExpedition({coastalMap:profile()});assert.equal(standard.map.coast.id,'test-coast');assert.equal(standard.forcePrototype,false);
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),a=w.join('captain'),s=w.ships[0];assert.equal(s.x,440);assert.equal(s.heading,Math.PI);w.start();assert.equal(s.extraction.name,'Test Port');
 s.x-=30;w.prototype.control(.1);s.x=440;s.vx=s.vy=0;w.prototype.control(2.01);assert.ok(w.prototype.dock(a.playerId));assert.equal(w.result.reason,'returned');
});
test('coast collision protects the whole ship and ordinary animals without sinking or teleporting them',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),s=w.ships[0];w.join('captain');w.start();Object.assign(s,{x:479,y:256,vx:5,vy:0,heading:0});w.coast.resolve();for(const b of w.coast.nearby(s,20))assert.equal(hullContact(s,b),null);assert.ok(s.x<480);assert.ok(Number.isFinite(s.vx));
 const c=w.creatures.find(c=>!c.mythic);Object.assign(c,{x:481,y:256,vx:2,vy:0});w.coast.resolve();assert.equal(w.coast.blocked(c,Math.min(3,c.width/2)),false);
});
test('coastal solid rays block nets and harpoons at all submerged heights but permit open water',()=>{
 const map={coast:validateCoastalMap(profile())};assert.equal(coastalSegmentHit(map.coast,{x:400,y:100,z:-4},{x:500,y:100,z:-4}),.8);
 assert.ok(harpoonTerrainHit(map,{x:400,y:100,z:-4},{x:500,y:100,z:-4}));assert.equal(harpoonTerrainHit(map,{x:400,y:100,z:15},{x:500,y:100,z:15}),null);
 assert.equal(coastalSegmentHit(map.coast,{x:400,y:100,z:-4},{x:450,y:100,z:-4}),null);assert.equal(coastalBoxes(map.coast).length,2);
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),s=w.ships[0];Object.assign(s,{x:470,y:256,heading:Math.PI});assert.equal(w.sternNets.deploy(s),false);
});
test('coast metadata stays bounded, immutable in broadcasts and absent from ordinary snapshots',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),one=w.snapshot({immutableMetadata:true}),two=w.snapshot({immutableMetadata:true});assert.equal(one.map,two.map);assert.ok(JSON.stringify(one.map).length<96000);const detached=w.snapshot();detached.map.coast.ports[0].x=0;assert.equal(w.map.coast.ports[0].x,440);
});
test('decorative land does not let an overboard crew member swim inland',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),a=w.join('captain');w.start();a.water={x:480.1,y:256,vx:2,vy:0};w.coast.resolve();assert.equal(w.coast.blocked(a.water),false);assert.ok(a.water.x<480);
});
test('a fired fishing harpoon cannot attach through the shoreline and its spool remains spent',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),s=w.ships[0];w.join('captain');w.start();const c=w.creatures.find(c=>!c.mythic);w.creatures=[c];Object.assign(c,{x:540,y:256,z:0});const weapon=s.harpoons[0];w.prototype.reserve(s,weapon);
 w.projectiles=[{id:'coast-shot',kind:'harpoon',weaponId:weapon.id,team:s.team,x:460,y:256,z:1,vx:1000,vy:0,vz:0,age:0,ttl:1,waterEntered:true}];w.stepFishingProjectiles(.1);assert.equal(w.cables.length,0);assert.equal(w.projectiles.length,0);assert.equal(s.rigStock.rope,3);assert.equal(weapon.pendingSpool,undefined);
});
test('the real snapshot enables Dock & bank for the leader seat without requiring a hidden player identity',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),a=w.join('captain');w.start();w.ships[0].extraction.ready=2;w.ships[0].extraction.left=true;const state=w.snapshot(),ship=state.ships[0],actor=state.crew.find(c=>c.id===a.id);assert.equal(actor.playerId,undefined);assert.equal(forceVoyageView(state,ship,actor).canDock,true);assert.equal(forceVoyageView(state,ship,state.crew.find(c=>c.id!==a.id)).canDock,false);
});


test('coastal lookup excludes distant rectangles inside the same spatial bucket',()=>{
 const coast={rects:[[0,0,4,4,0],[20,20,2,2,0]],props:[]};const hits=[...coastalCandidates(coast,1,1,2,2)];assert.equal(hits.length,1);assert.equal(hits[0].x,0);assert.equal([...coastalCandidates(coast,19,19,21,21)].length,1);
});

test('clear-water bodies stop after one unchanged shore-collision pass',()=>{
 const w=new FishingExpedition({forcePrototype:true,coastalMap:profile()}),s=w.ships[0];w.join('captain');w.start();
 const c=w.creatures.find(c=>!c.mythic);w.creatures=[c];Object.assign(s,{x:100,y:100});Object.assign(c,{x:150,y:100});
 let queries=0;const nearby=w.coast.nearby.bind(w.coast);w.coast.nearby=(...args)=>{queries++;return nearby(...args);};
 const before=[s.x,s.y,s.vx,s.vy,c.x,c.y,c.vx,c.vy];w.coast.resolve();assert.deepEqual([s.x,s.y,s.vx,s.vy,c.x,c.y,c.vx,c.vy],before);
 assert.equal(queries,2,'one broad-phase query per body is enough when neither position changes');
});

test('shore early exit preserves the exhaustive solver at corners, overlaps and rotated hulls',()=>{
 const input=profile();input.rects.push([460,280,20,20,0]);
 const w=new FishingExpedition({forcePrototype:true,coastalMap:input}),s=w.ships[0],fields=body=>['x','y','vx','vy','turnRate'].map(key=>body[key]);
 for(const heading of [0,.3,Math.PI/2,Math.PI])for(const [x,y]of [[100,100],[479,256],[479,280],[460,279],[481,299]]){
  const actual={...s,x,y,heading,vx:3,vy:2,turnRate:.2},expected={...actual};
  for(let pass=0;pass<3;pass++)for(const shore of w.coast.nearby(expected,hullGeometry(expected).radius))resolveHullCollision(expected,shore);
  w.coast.resolveBody(actual,3);assert.deepEqual(fields(actual),fields(expected),`position ${x},${y}, heading ${heading}`);
 }
});
