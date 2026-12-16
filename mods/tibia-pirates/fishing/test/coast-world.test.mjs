import {LAND_SLAB_THICKNESS} from '../../naval/src/land-surfaces.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {STOREY_HEIGHT,GROUND_HEIGHT,wallPrisms,nativeWallAxis,structureKind,buildWorldLayout,roofHeights,validateCoastWorld} from '../src/coast-world.mjs';

test('a wall from a roof anchor to an upper floor retains its actual physical height',()=>{
 const record=[0,0,6,3,0,1041,1.925,0,-.07,10],world={version:1,storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,revision:'a'.repeat(64),atlas:{filename:'world-atlas.png',width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records:[record]}]};
 assert.doesNotThrow(()=>validateCoastWorld(world));record[6]=3;assert.throws(()=>validateCoastWorld(world),/Invalid 3D coast instance/);
});

test('storeys clear the standing pirate and stack all eight source floors without P45 offsets',()=>{
 assert.ok(STOREY_HEIGHT===1.855);
 const tiles=[7,6,0].map(z=>({x:11,y:21,z,items:[{id:1}]}));
 const result=buildWorldLayout(tiles,new Map([[1,{name:'stone floor',flags:1}]]),{x:10,y:20});
 assert.deepEqual(result.map(r=>[r.x,r.y,r.height]),[[1,1,GROUND_HEIGHT],[1,1,GROUND_HEIGHT+STOREY_HEIGHT],[1,1,GROUND_HEIGHT+7*STOREY_HEIGHT]]);
});
test('connected wall masks use quarter-tile thickness, real windows and clear door openings',()=>{
 assert.deepEqual(wallPrisms(10),[[0,.375,1,.625,0,1]]);
 const corner=wallPrisms(3);assert.ok(corner.length>1);assert.ok(corner.every(b=>b[2]>b[0]&&b[3]>b[1]));
 for(const kind of ['window','open-door']){const boxes=wallPrisms(10,kind);assert.ok(boxes.length>=3);assert.ok(!boxes.some(([x,y,X,Y,z,Z])=>x<.5&&X>.5&&z<.6&&Z>.6));}
 assert.equal(structureKind({name:'lit wall lamp',flags:0}),null);
 assert.equal(structureKind({name:'flat roof',flags:1}),'flat-roof');
 assert.equal(structureKind({name:'tiled roof',flags:1}),'roof');
 assert.equal(structureKind({name:'stone wall window',flags:0}),'window');
});
test('wall adjacency never connects different floors and sea remains a separate liquid plane',()=>{
 const catalog=new Map([[1,{name:'stone wall',flags:0}],[2,{name:'water',flags:1}]]);
 const r=buildWorldLayout([{x:0,y:0,z:7,items:[{id:1}]},{x:1,y:0,z:7,items:[{id:1}]},{x:0,y:1,z:6,items:[{id:1}]},{x:2,y:0,z:7,items:[{id:2}]}],catalog,{x:0,y:0});
 assert.equal(r.length,4);assert.equal(r[3].kind,'liquid');assert.equal(r[3].height,0);assert.equal(r[0].mask,2);assert.equal(r[1].mask,8);assert.equal(r[2].mask,0);
});
test('roof vertices share heights at every seam and flat roofs stay level',()=>{
 const roofs=[];for(let x=0;x<5;x++)for(let y=0;y<5;y++)roofs.push({x,y,z:6,kind:'roof'});
 roofHeights(roofs);const a=roofs.find(r=>r.x===2&&r.y===2),b=roofs.find(r=>r.x===3&&r.y===2);
 assert.equal(a.corners[1],b.corners[0]);assert.equal(a.corners[2],b.corners[3]);assert.ok(a.corners[0]>0);assert.ok(Math.max(...roofs.flatMap(r=>r.corners))<=.8);
});

test('stacked wall items each receive a valid model mask',()=>{
 const catalog=new Map([[1,{name:'stone wall',flags:0}],[2,{name:'brick wall',flags:1<<18}]]);
 const records=buildWorldLayout([{x:0,y:0,z:7,items:[{id:1},{id:2}]},{x:1,y:0,z:7,items:[{id:1}]}],catalog,{x:0,y:0});
 assert.deepEqual(records.map(r=>r.mask),[2,10,8]);
});
test('world resource validation rejects hostile dimensions, revisions and instance budgets',()=>{
 const world={version:1,storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,revision:'a'.repeat(64),atlas:{filename:'world-atlas.png',width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records:[[0,0,7,22,0,0,0,0,0,0]]}]};
 assert.equal(validateCoastWorld(world),world);
 const capped=structuredClone(world);capped.chunks[0].records[0]=[0,0,7,10,0,0,STOREY_HEIGHT,3,0,0];assert.equal(validateCoastWorld(capped),capped,'wall cap bits are independent of wall height');
 for(const mutate of [w=>w.atlas.filename='../Tibia.spr',w=>w.atlas.height=100000,w=>w.chunks[0].records[0][2]=16,w=>w.materials[0][0]=50000]){const bad=structuredClone(world);mutate(bad);assert.throws(()=>validateCoastWorld(bad));}
});

test('flat and pitched roof undersides clear the wall storey below',()=>{
 const catalog=new Map([[1,{name:'stone wall',flags:0}],[2,{name:'flat roof',flags:1}],[3,{name:'tiled roof',flags:1}]]);
 for(const id of [2,3]){const records=buildWorldLayout([{x:0,y:0,z:7,items:[{id:1}]},{x:0,y:0,z:6,items:[{id}]}],catalog,{x:0,y:0}),wall=records[0],roof=records[1];assert.ok(Math.abs(roof.height+Math.min(...(roof.corners??[0]))-LAND_SLAB_THICKNESS-wall.height-wall.wallHeight)<1e-8,'roof underside meets the infill without an open wall gap');assert.equal(wall.wallTopCap,false);}
});


test('sealed terrain beneath cave pools stays below the water instead of forming an invisible bridge',()=>{
 const catalog=new Map([[1,{name:'earth',flags:1|(1<<12)}],[2,{name:'water',flags:1}]]);
 const records=buildWorldLayout([{x:0,y:0,z:8,items:[{id:2}]},{x:0,y:0,z:9,items:[{id:1}]}],catalog,{x:0,y:0}),water=records[0],earth=records[1];
 assert.ok(earth.height+earth.corners[0]<=water.height-.49);
 const dry=buildWorldLayout([{x:0,y:0,z:9,items:[{id:1}]}],catalog,{x:0,y:0})[0];
 assert.equal(dry.corners[0],STOREY_HEIGHT);
});


test('native straight-wall flags preserve perpendicular branches at all four T junctions',()=>{
 const catalog=new Map([[1,{name:'framework wall',flags:1<<18}],[2,{name:'stone wall',flags:1<<19}]]);
 for(const floor of [0,7,8,15])for(const [id,other,dx,dy,expected]of [[1,2,0,-1,11],[1,2,0,1,14],[2,1,-1,0,13],[2,1,1,0,7]]){
  const tiles=[{x:16,y:16,z:floor,items:[{id}]},{x:16+dx,y:16+dy,z:floor,items:[{id:other}]}],layout=buildWorldLayout(tiles,catalog,{x:0,y:0});assert.equal(layout[0].mask,expected,'axis flags must not erase a real branch');
  const different=buildWorldLayout([tiles[0],{...tiles[1],z:floor===15?14:floor+1}],catalog,{x:0,y:0});assert.equal(different[0].mask,id===1?10:5,'other floors cannot close this junction');
 }
});
test('wall junction repair preserves straight runs and actual door/window openings',()=>{
 const c=new Map([[1,{name:'brick wall',flags:1<<18}],[2,{name:'brick wall',flags:1<<19}],[3,{name:'open door',flags:1<<18}],[4,{name:'brick window',flags:1<<19}]]);
 for(const id of [1,3,4]){const r=buildWorldLayout([{x:0,y:0,z:7,items:[{id}]},{x:0,y:-1,z:7,items:[{id:2}]}],c,{x:0,y:0})[0];assert.equal(r.mask,id===1?11:id===3?10:5);}
});

test('native texture orientation stays separate from the completed wall junction mask',()=>{assert.equal(nativeWallAxis(1<<18),10);assert.equal(nativeWallAxis(1<<19),5);assert.equal(nativeWallAxis(0),0);assert.equal(nativeWallAxis((1<<18)|(1<<19)),10);});
