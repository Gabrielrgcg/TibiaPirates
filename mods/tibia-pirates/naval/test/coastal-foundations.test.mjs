import test from 'node:test';
import assert from 'node:assert/strict';
import * as hulls from '../../local/land-surface-items.mjs';
import {oceanFloorRuns} from '../src/ocean-floor.mjs';
import {CaveSeabed,caveSeabedGeometry} from '../../fishing/src/cave-seabed.mjs';
import {PackedBanks} from '../src/packed-banks.mjs';
import {Scene,Raycaster,Vector3} from '../vendor/three/three.module.min.js';
import {LandGeometry,LAND_BODY} from '../src/land-world.mjs';
import {LAND_VERTICAL_LAYOUT} from '../src/land-surfaces.mjs';
import {shoreStandard} from '../src/shore-banks.mjs';
import {WorldSceneryView} from '../../fishing/src/world-scenery-view.mjs';

test('an inland footing query avoids generating the rest of the sector’s seafloor',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[2,2,2,2,1.2,0,0,0,0,7]],waters:[[16,0,16,32,0,7]],solids:[],doors:[]});
 const dry=g.query(2.1,2.1,2.9,2.9,-16,2,7);
 assert(dry.surfaces.some(s=>s.r[4]===1.2));
 assert.equal(g.cache.get('0:0').oceanFloor,undefined);
 assert(g.query(17,2,18,3,-16,2,7).surfaces.some(s=>s.oceanBed));
});

test('repeated narrow seabed queries visit local rows and preserve their global surface IDs',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[],waters:[[0,0,32,32,0,7]],solids:[],doors:[]});
 const beds=(bottom,top)=>g.query(1,bottom,2,top,-16,2,7).surfaces.filter(s=>s.oceanBed).map(s=>s.id);
 const expected=beds(8,8.5);
 const rows=g.cache.get('0:0').oceanFloor;
 let visited=0;
 g.cache.get('0:0').oceanFloor=new Proxy(rows,{get(target,k,receiver){
  if(typeof k==='string'&&/^\d+$/.test(k))visited++;
  return Reflect.get(target,k,receiver);
 }});
 assert.deepEqual(beds(8,8.5),expected);assert.ok(expected.length>=2);
 assert.ok(visited<rows.length/2,'a footing probe should not walk the full sector');
});

test('map hull sides retain deck height above a shoal in collision and scenery',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 const rim=[4.75,4,.25,1,-.5,1.25,2,'prop:4:4:7:4884'];
 const post=[6.75,4,.25,1,-.5,1.25,2,'prop:6:4:7:1200'];
 g.install('0:0',{surfaces:[],solids:[rim,post],doors:[]});
 try{
  const solids=g.query(4,4,7,5,-3,5,7).solids;
  assert.equal(solids.find(r=>r[7]===rim[7])[4],1.205);
  assert.equal(solids.find(r=>r[7]===post[7])[4],-.5);
  const view={index:{origin:{x:0,y:5},models:[{id:4884}]},heights:new Map([['4:4:7',-1.705]])};
  assert.equal(WorldSceneryView.prototype.placementHeight.call(view,{x:4,y:0,z:7,model:0,elevation:0}),1.205);
 }finally{g.clear();}
});

test('a closed native hull carries water across a sector seam while a nearby plank building stays dry',()=>{
 const placements=[];
 for(let x=30;x<=34;x++)for(let y=1;y<=5;y++)if(x===30||x===34||y===1||y===5)placements.push({x,y,z:7,id:4883});
 placements.push({x:37,y:2,z:7,id:405},{x:38,y:2,z:8,id:4883});
 const rows=hulls.fixedHullWaters({origin:{x:0,y:32},placements},.625);
 const tiles=new Set();
 for(const [key,runs] of rows)for(const [x,y,w,h,z,f] of runs){assert.equal(z,.625);assert.equal(f,7);for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){assert.equal(key,Math.floor(i/32)+':'+Math.floor(j/32));tiles.add(i+':'+j);}}
 assert.equal(tiles.size,25);assert(tiles.has('32:28'));assert(!tiles.has('37:29'));
});

test('rock foundations seal a submerged building edge across a sector seam and leave a passage open',()=>{
 const sea={waters:[],surfaces:[],refs:[],solids:[]},shore={...sea,surfaces:[32,3,1,2,1.205,0,0,0,0,7]};
 const near=Array(9);near[4]=sea;near[5]=shore;
 const {walls}=oceanFloorRuns(sea,0,0,.625,[[31,4,1,1]],near,true);
 const side=walls.filter(r=>r[0]===32&&r[2]===32&&Math.min(r[1],r[3])===3);
 assert.equal(side.length,1);assert(side[0][4]<=-3);assert.equal(side[0][5],1.205);
 assert(!walls.some(r=>r[0]===32&&r[2]===32&&Math.min(r[1],r[3])===4));
});

test('the streamed rock mesh keeps a mapped entrance in the next sector open',()=>{
 const sea={waters:[],surfaces:[],refs:[],solids:[]};
 const shore={...sea,surfaces:[32,3,1,2,1.205,0,0,0,0,7]};
 const cache=new Map([['0:0',sea],['1:0',shore]]);
 const index={vertical:{},shoreline:{profile:{seaLevel:.625}},holes:[[32,4,7]]};
 const bed=new CaveSeabed(new Scene());
 try{
  bed.update({geometry:{index,cache}});
  const wall=bed.sectors.get('0:0').mesh.children[0];
  const g=wall.geometry;
  assert.equal(g.attributes.position.count,4,'each face stores four independent corners');
  assert.deepEqual(Array.from(g.index.array),[0,1,2,0,2,3],'one closed tile beside the entrance');
  assert.equal(new Raycaster(new Vector3(31.5,0,-3.5),new Vector3(1,0,0)).intersectObject(wall)[0].point.x,32);
  assert.equal(new Raycaster(new Vector3(31.5,0,-4.5),new Vector3(1,0,0)).intersectObject(wall).length,0);
 }finally{bed.dispose();}
});

test('a waterfront wall above a wet column gets rock under its actual footprint, leaving the bed beside it',()=>{
 const sector={waters:[],surfaces:[],refs:['3:5:7:1038','4:5:7:1038','5:5:7:1038','6:5:8:1038'],
  solids:[3.75,5,.25,1,1.205,3,0, 4.75,5,.25,1,1.205,3,0, 5.75,5,.25,1,1.205,3,0, 6.75,5,.25,1,-.65,1,0],
  hullWaterCount:1};
 sector.waters.push([4,5,1,1,.625,7]);
 const {walls,coverage}=oceanFloorRuns(sector,0,0,.625,[[5,5,1,1]],[sector],true);
 assert.equal(walls.length,4,'only the land-based structure receives rock');
 assert(walls.every(([x,y,u,v,lo,hi])=>Math.min(x,u)>=3.75&&Math.max(x,u)<=4&&Math.min(y,v)>=5&&Math.max(y,v)<=6&&lo===-3&&hi===1.205));
 assert.equal(coverage[5*32+3],1);
});

test('an overhead terrain cap leaves the wet column and the wall below it connected to the bed',()=>{
 const sector={waters:[],surfaces:[5,5,1,1,1.205,0,0,0,0,7],refs:['terrain:7:919','3:5:7:1038'],
  solids:[3,5,3,1,3.02,3.06,0, 3.75,5,.25,1,1.205,3,0]};
 const {coverage,walls}=oceanFloorRuns(sector,0,0,.625,[],[sector],true);
 assert.equal(coverage[5*32+3],1);
 assert.equal(coverage[5*32+4],0,'a native mountain remains land beside the wall');
 assert.equal(coverage[5*32+5],0,'the raised roof does not flood its supported land tile');
 assert(walls.some(([x,y,u,v,lo,hi])=>x===3.75&&u===x&&y===5&&v===6&&lo===-3&&hi===1.205));
});

test('rock fills the unsupported mountain beside a waterfront wall but leaves mapped passages open',()=>{
 const sector={waters:[],surfaces:[],refs:['terrain:7:919','prop:6:5:7:1200'],
  solids:[3,5,3,1,2.93,2.97,0, 6,5,1,1,3.02,3.06,0]};
 const {coverage,caps,walls}=oceanFloorRuns(sector,0,0,.625,[[5,5,1,1]],[sector],true);
 assert.equal(coverage[5*32+6],1,'suspended props are not ground');
 const spans=(c,x)=>x>c[0]&&x<c[2]&&c[1]===5&&c[3]===6;
 assert(caps.some(c=>spans(c,4.5)&&c[4]===-3),'close the underside above the caves');
 assert(caps.some(c=>spans(c,4.5)&&Math.abs(c[4]-2.93)<.01));
 assert(!caps.some(c=>spans(c,5.5)),'keep the real passage clear');
 assert(walls.some(([x,y,u,v,lo,hi])=>y===5&&v===5&&Math.min(x,u)<=4&&Math.max(x,u)>=5&&lo===-3&&hi===2.93));
});

test('a waterfront foundation is closed from above while building tiles stream, except at passages and ship decks',()=>{
 const sector={waters:[[7,5,1,1,.625,7]],surfaces:[3,5,5,1,1.205,0,0,0,0,7],
  refs:['2:5:7:1038'],solids:[2.75,5,.25,1,1.205,3,0],hullWaterCount:1};
 const bed=new CaveSeabed(new Scene());
 try{
  bed.update({geometry:{index:{vertical:{},shoreline:{profile:{seaLevel:.625}},holes:[[5,5,7]]},cache:new Map([['0:0',sector]])}});
  const rock=bed.sectors.get('0:0').mesh.children;
  const hit=x=>new Raycaster(new Vector3(x,2,-5.5),new Vector3(0,-1,0)).intersectObjects(rock,false)[0]?.point.y;
  assert(hit(2.85)>1.16,'rock closes the top of the narrow wall');
  assert(hit(3.5)>1.15,'the permanent footing sits under the native slab');
  assert.equal(hit(5.5),undefined);assert.equal(hit(7.5),undefined);
 }finally{bed.dispose();}
});

test('the sand below a streaming bank faces the water and shares the collision elevations',()=>{
 const bank=new PackedBanks([[3,5,7,4644,256|8]],'0:0',0);
 const bed=caveSeabedGeometry({waters:[[3,5,1,1,.625,7]],banks:bank},0,0,.625);
 try{
  const {position,normal}=bed.attributes;
  for(let i=0;i<position.count;i++){
   assert(normal.getY(i)>0);
   const face=Math.floor(i/3),original=face*15+6+(2-i%3)*3;
   assert(Math.abs(position.getY(i)-bank.data[original+2])<1e-6);
  }
 }finally{bed.dispose();}
});

test('submerged rock blocks the dry column while leaving clearance for a descending bank',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,
  chunks:[[0,0,0,1]],vertical:LAND_VERTICAL_LAYOUT,shoreline:shoreStandard()});
 g.install('0:0',{surfaces:[[3,4,1,2,1.205,0,0,0,0,7]],banks:[[4,4,7,4644,256|8]],
  waters:[[4,4,1,2,0,7]],solids:[],doors:[]});
 try{
  const rockAt=(y,z)=>g.query(3.99,y,4.01,y,z,z,7).solids.some(r=>r[7].includes('/foundation/'));
  assert(rockAt(4.5,-2),'the bank is sealed below its toe');
  assert(!rockAt(4.5,-LAND_BODY.step/2),'the bank supports walking at its own elevation');
  assert(rockAt(5.5,-LAND_BODY.step/2),'the building edge is solid at the same depth');
 }finally{g.clear();}
});

test('a diver sees the lower plank hold as the hull ceiling only within a fixed ship',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[[1,1,2,1,-.65,0,0,0,0,8]],surfaceTiles:[1,1,8,405,0,2,1,8,405,0],
  solids:[],doors:[],waters:[[1,1,1,1,.625,7]],hullWaterCount:1});
 try{
  const at=x=>g.query(x,1.5,x,1.5,-1,0,7).surfaces.filter(s=>s.r[9]===7&&!s.oceanBed);
  assert.equal(at(1.5).length,1);assert.equal(at(2.5).length,0);
 }finally{g.clear();}
});
