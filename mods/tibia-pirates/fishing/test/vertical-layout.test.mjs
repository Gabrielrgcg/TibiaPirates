import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../../naval/src/land-surfaces.mjs';
import {buildWorldLayout,STOREY_HEIGHT,GROUND_HEIGHT} from '../src/coast-world.mjs';
import {coastWorldGeometry,coastChunkBytes,CoastWorldView} from '../src/coast-world-view.mjs';
import {compileLand} from '../../naval/src/land-export.mjs';
import {LandGeometry,LandWorld} from '../../naval/src/land-world.mjs';

const catalog=new Map([[1,{name:'stone wall',flags:1<<18}],[2,{name:'tiled roof',flags:1}],[3,{name:'stone floor',flags:1}]]);
const tile=(x,z,ids)=>({x,y:0,z,items:ids.map(id=>({id}))});
test('higher storeys reserve separate thin floor and pitched roof bands on every source floor',()=>{
 for(let f=1;f<=15;f++)assert(Math.abs(H.landFloorHeight(f-1)-H.landFloorHeight(f)-H.LAND_STOREY_HEIGHT)<1e-8);
 assert.equal(H.LAND_SLAB_THICKNESS,H.LAND_WALL_BODY_HEIGHT*.02);
 for(let f=0;f<=15;f++)assert(H.landFloorHeight(f,true)<=H.landFloorHeight(f)-H.LAND_SLAB_THICKNESS-H.LAND_ROOF_CLEARANCE+1e-8);
});

test('stacked walls close the new gap and roof supports inherit the lower wall material',()=>{
 const records=buildWorldLayout([tile(0,7,[1]),tile(0,6,[1,2,3]),tile(2,7,[1]),tile(2,6,[2])],catalog,{x:0,y:0});
 const stacked=records.find(r=>r.x===0&&r.z===7),roofSupport=records.find(r=>r.x===2&&r.z===7),roof=records.find(r=>r.x===2&&r.kind==='roof');
 assert.equal(stacked.wallHeight,H.LAND_STOREY_HEIGHT);assert.equal(stacked.id,1);
 assert(Math.abs(roofSupport.wallHeight-(roof.height-GROUND_HEIGHT-H.LAND_SLAB_THICKNESS))<1e-8);
 assert.equal(roofSupport.wallTopCap,false,'the roof supplies the shared cap');
});

test('wall infill repeats native-height texture bands without stretching or duplicate internal caps',()=>{
 const chunk={records:[[0,0,7,10,0,1,3.5,3,0,0]]},world={storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,origin:{x:0,y:0},atlas:{width:1020,height:34},materials:[[0,0,0]]},g=coastWorldGeometry(chunk,world);
 try{assert(Math.abs(g.boundingBox.max.y-GROUND_HEIGHT-3.5)<1e-5);
  const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv,seam=[];
  for(let i=0;i<p.count;i++)if(Math.abs(n.getY(i))<.01&&Math.abs(p.getY(i)-GROUND_HEIGHT-1.75)<1e-5)seam.push(uv.getY(i));
  assert(seam.length>0);assert(Math.max(...seam)-Math.min(...seam)>.8,'texture wraps at the native wall height');
  assert.equal(Object.values(g.attributes).reduce((sum,a)=>sum+a.array.byteLength,0),coastChunkBytes(chunk));
  const internalCaps=Array.from({length:p.count},(_,i)=>i).filter(i=>Math.abs(n.getY(i))>.9&&Math.abs(p.getY(i)-GROUND_HEIGHT-1.75)<1e-5);assert.equal(internalCaps.length,0);
 }finally{g.dispose();}
});

test('rendered wall extensions and authoritative solids have matching upper bounds',()=>{
 const result=compileLand([tile(1,7,[1]),tile(1,6,[1])],{catalog,items:{classes:()=>[],blocks:()=>true,floorChangeDir:()=>null},definitions:new Map(),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128});
 const lower=[...result.chunks.values()].flatMap(c=>c.solids).filter(r=>r[7]==='1:31:7:1');assert(lower.length);assert.equal(Math.max(...lower.map(r=>r[5])),GROUND_HEIGHT+H.LAND_STOREY_HEIGHT);
});

test('a ladder lands on its source-floor roof below the nominal upper floor plane',()=>{
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:64,height:64,size:32,chunks:[[0,0,0,1]]});
 geometry.install('0:0',{surfaces:[[10,10,1,1,H.landFloorHeight(6,true),0,0,0,0,6]],solids:[],doors:[]});
 const landing=new LandWorld(geometry).passageLanding(['passage:10:10:7',10.5,10.5,GROUND_HEIGHT,7,10.5,10.5,H.landFloorHeight(6),6,'ladder',0]);
 assert(landing);assert.equal(landing.point.z,H.landFloorHeight(6,true));
});

test('blocking scenery collision is anchored to the roof surface rather than empty nominal-floor air',()=>{
 const c=new Map([...catalog,[4,{name:'barrel',flags:0}]]),result=compileLand([tile(1,6,[2,4])],{catalog:c,items:{classes:()=>[],blocks:id=>id===4,floorChangeDir:()=>null},definitions:new Map(),modelBounds:new Map([[4,[0,0,0,1,1,1]]]),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128});
 const boxes=[...result.chunks.values()].flatMap(c=>c.solids).filter(r=>r[7]==='prop:1:31:6:4');assert(boxes.length);assert.equal(Math.min(...boxes.map(r=>r[4])),H.landFloorHeight(6,true));
});

test('roof navigation regions retain actual support heights below their source-floor plane',()=>{
 const tiles=Array.from({length:4},(_,x)=>tile(x+4,6,[2]));
 const result=compileLand(tiles,{catalog,items:{classes:()=>[],blocks:()=>false,floorChangeDir:()=>null},definitions:new Map(),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128});
 assert(result.regions.some(r=>r[2]===6),'roof surfaces must be represented in floor navigation');
});

test('extending a stair preserves an upper floor above its low end when headroom is already clear',()=>{
 const ts=[{x:4,y:4,z:7,items:[{id:99}]},{x:5,y:4,z:6,items:[{id:3}]},{x:3,y:4,z:6,items:[{id:3}]}];
 const result=compileLand(ts,{catalog:new Map([...catalog,[99,{name:'stairs',flags:0}]]),items:{classes:()=>[],blocks:()=>false,floorChangeDir:()=>null},definitions:new Map([[99,{floorchange:'east'}]]),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128});
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[...result.chunks.keys()].map(k=>[...k.split(':').map(Number),0,1])},{readChunk:([x,y])=>result.chunks.get(x+':'+y)}),land=new LandWorld(geometry);
 assert.equal(land.support({x:3.5,y:27.5,z:H.landFloorHeight(6)})?.floor,6,'the safe landing above the low stair end must remain');
 geometry.index.stairs=result.stairs;const g=coastWorldGeometry({records:[[3,4,6,22,0,3,0,0,0,0]]},{origin:{x:0,y:32},atlas:{width:1020,height:34},materials:[[0,0,0]],land});try{assert.equal(g.attributes.position.count,36,'the matching upper floor slab remains visible');}finally{g.dispose();}
});


test('roof stair openings use the lower roof band instead of the nominal floor plane',()=>{
 const ts=[{x:4,y:4,z:7,items:[{id:99}]},{x:5,y:4,z:6,items:[{id:3}]},{x:4,y:4,z:6,items:[{id:2}]}];
 const result=compileLand(ts,{catalog:new Map([...catalog,[99,{name:'stairs',flags:0}]]),items:{classes:()=>[],blocks:()=>false,floorChangeDir:()=>null},definitions:new Map([[99,{floorchange:'east'}]]),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128});
 assert(![...result.chunks.values()].flatMap(c=>c.surfaces).some(r=>r[9]===6&&r[0]===4&&r[1]===27),'the lower roof slab must not obstruct stair headroom');
});


test('thin separation keeps native wall bodies and limits roof pitch only beneath real upper structures',()=>{
 assert.equal(H.LAND_STOREY_HEIGHT,H.LAND_WALL_BODY_HEIGHT+3*H.LAND_SLAB_THICKNESS);
 const tiles=[];for(let x=0;x<5;x++)for(let y=0;y<5;y++)tiles.push({x,y,z:6,items:[{id:2},...(x===2&&y===2?[{id:3}]:[])]});
 const records=buildWorldLayout(tiles,catalog,{x:0,y:0}),roof=records.find(r=>r.x===2&&r.y===2&&r.kind==='roof');
 assert(roof.corners.every(h=>h===0),'roof stays below its actual upper floor');
 assert(records.filter(r=>r.kind==='roof'&&r.x===1&&r.y===1).some(r=>r.corners.some(h=>h>0)),'free roof edges retain their authored pitch inference');
});


test('camera floor bounds respect the same thin-profile stair openings as visible slabs',()=>{
 const r=[4,27,1,2,H.landFloorHeight(7),0,H.LAND_STOREY_HEIGHT,H.LAND_STOREY_HEIGHT,0,7],land={geometry:{index:{stairs:[r]},holes:new Set()}},view=new CoastWorldView({});
 view.world={origin:{x:0,y:32},chunks:[{x:0,y:0,records:[[4,4,6,22,0,3,0,0,0,0],[2,4,6,22,0,3,0,0,0,0]]}],land};
 const boxes=view.cameraBounds({x:4.5,y:H.landFloorHeight(6)+1,z:-27.5});assert.equal(boxes.length,1);assert.equal(boxes[0].min.x,2,'removed stair slab cannot obstruct the camera');
});

 test('upper walls rest on their actual roof support instead of floating at nominal floor height',()=>{
 const c=new Map([[1,{name:'stone wall',flags:1<<18}],[2,{name:'flat roof',flags:1}]]),records=buildWorldLayout([tile(1,6,[2,1])],c,{x:0,y:0}),wall=records.find(r=>r.kind==='wall'),roof=records.find(r=>r.kind==='flat-roof');assert.equal(wall.height,roof.height);
 const result=compileLand([tile(1,6,[2,1])],{catalog:c,items:{classes:()=>[],blocks:()=>true,floorChangeDir:()=>null},definitions:new Map(),origin:{x:0,y:32,sourceX:0,sourceY:0},width:128,height:128}),solid=[...result.chunks.values()].flatMap(c=>c.solids).find(r=>r[7]==='1:31:6:1');assert.equal(solid[4],roof.height);
});

test('rendered walls and camera bounds use the actual supporting-surface offset',()=>{
 const r=[0,0,6,10,0,1,H.LAND_WALL_HEIGHT,3,H.LAND_ROOF_OFFSET,0],world={origin:{x:0,y:0},atlas:{width:1020,height:34},materials:[[0,0,0]],chunks:[{x:0,y:0,records:[r]}]},g=coastWorldGeometry(world.chunks[0],world);try{assert(Math.abs(g.boundingBox.min.y-H.landFloorHeight(6,true))<1e-6);const view=new CoastWorldView({});view.world=world;const box=view.cameraBounds({x:.5,y:H.landFloorHeight(6,true)+.7,z:.5})[0];assert(Math.abs(box.min.y-g.boundingBox.min.y)<1e-6);}finally{g.dispose();}
});

test('stone rail footings on inferred roofs stay level so their bases do not float or cut into a slope',()=>{
 const c=new Map([...catalog,[1524,{name:'stone railing',flags:0}]]),tiles=[];for(let x=0;x<5;x++)for(let y=0;y<5;y++)tiles.push({x,y,z:6,items:[{id:2},...(x===2&&y===2?[{id:1524}]:[])]});const roof=buildWorldLayout(tiles,c,{x:0,y:0}).find(r=>r.x===2&&r.y===2&&r.kind==='roof');assert(roof.corners.every(v=>v===0),'a rail needs a level supporting roof tile');
});
