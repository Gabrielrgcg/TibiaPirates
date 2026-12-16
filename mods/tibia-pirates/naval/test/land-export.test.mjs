import {LAND_SLAB_THICKNESS} from '../src/land-surfaces.mjs';
import {decodeRegionCells} from '../src/land-regions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileLand} from '../src/land-export.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {appendCrossingMesh} from '../src/land-scene.mjs';

function compile(tiles){
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[2,{name:'closed door',flags:1<<19}],[3,{name:'open door',flags:1<<19}],[4,{name:'stairs',flags:0}],[5,{name:'flower',flags:0}],[6,{name:'stairs',flags:0}],[7,{name:'ramp',flags:0}]]),definitions=new Map([[4,{floorchange:'east'}],[6,{floorchange:'west'}],[7,{floorchange:'east'}]]),items={classes:()=>[],blocks:()=>false,floorChangeDir:id=>definitions.get(id)?.floorchange};
 return compileLand(tiles,{catalog,definitions,items,origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});
}
const tile=(x,y,z,ids)=>({x,y,z,items:ids.map(id=>({id,attrs:[]}))});

test('stair meshes have twelve level treads and ramps have a single inclined face in each orientation',()=>{
 for(const run of [1,2])for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const rise=1.855,heights=[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>rise*(dx>0?x:dx<0?1-x:dy>0?y:1-y));
  const vertices=[],levels=new Set();let inclined=0;
  appendCrossingMesh(vertices,[0,0,dx?run:1,dy?run:1,0,...heights,7]);
  for(let i=0;i<vertices.length;i+=9){
   const [x,a,y,u,b,v,s,c,t]=vertices.slice(i,i+9);
   if(Math.abs((u-x)*(t-y)-(s-x)*(v-y))<1e-8)continue;
   if(a===b&&b===c){if(a>.001)levels.add(a);}else inclined++;
  }
  assert.equal(levels.size,run===1?12:0);assert.equal(inclined,run===2?2:0);
 }
});

test('ordinary source ground stays flat and walkable across tile and sector seams',()=>{
 for(const name of ['grass','dirt','pavement','wooden floor']){
  const catalog=new Map([[1,{name,flags:1}]]),items={classes:()=>[],blocks:()=>false,floorChangeDir:()=>null};
  const tiles=Array.from({length:7},(_,i)=>tile(129+i,102,7,[1])),result=compileLand(tiles,{catalog,items,definitions:new Map(),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});
  const chunks=[...result.chunks],geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:chunks.map(([key],i)=>[...key.split(':').map(Number),i,1])});
  for(const [key,data]of chunks){assert.equal(data.solids.length,0);geometry.install(key,data);}
  const world=new LandWorld(geometry),start={x:30.5,y:29.5,z:1.205};
  for(const speed of [2.65,4.2]){const moved=world.move(start,{x:1,y:0},1,speed);assert.ok(Math.abs(moved.point.x-start.x-speed)<1e-6,name+' speed');assert.equal(moved.point.z,start.z);assert.equal(moved.support.floor,7);assert.equal(moved.loading,false);assert.equal(moved.moving,true);}
 }
});
for(const [item,run] of [[4,1],[7,2]])test('solid crossing spans '+run+' tiles and joins the entire upper landing',()=>{
 const result=compile([tile(100,102,7,[1]),tile(101,102,7,[1]),tile(102,102,7,[1,item]),tile(103,102,6,[1]),tile(104,102,6,[1])]);
 const [r]=result.stairs,[landing]=result.landings;
 assert.equal(r[2],run);assert.equal(r[0]+run,3);assert.deepEqual(landing.slice(0,4),[3,29,1,1]);
 assert.deepEqual(result.stairItems,[item]);
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1]],stairs:[r],landings:[landing]});
 geometry.install('0:0',result.chunks.get('0:0'));const world=new LandWorld(geometry);
 assert.equal(world.clearance({x:2.98,y:29.5,z:r[4],floor:7}),false,'the high end has a solid interior');
 for(const y of [29.02,29.5,29.98]){
  let p={x:r[0]-.15,y,z:r[4],floor:7};
  for(const sign of [1,-1]){
   for(let i=0;i<50&&(sign>0?p.x<3.6:p.x>r[0]-.1);i++){
    const m=world.move(p,{x:sign,y:0},1/20,4.2);assert(m.support&&m.moving,'continuous footing at '+JSON.stringify(p));p={...m.point,floor:m.support.floor};
   }
   assert.equal(p.floor,sign>0?6:7);assert.equal(p.z,sign>0?landing[4]:r[4]);
  }
 }
});
test('ordinary door panels are stateful, while jambs remain solid',()=>{
 const data=compile([tile(102,102,7,[1,2]),tile(103,102,7,[1])]).chunks.get('0:0');
 assert.equal(data.solids.filter(s=>s[6]===1).length,1);assert.ok(data.solids.filter(s=>s[6]===0).length>=3);
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1]]});geometry.install('0:0',data);const world=new LandWorld(geometry),door=data.doors[0];
 world.doors.set(door[0],true);assert.equal(world.clearance({x:door[1],y:door[2],z:door[3]}),true);
 world.doors.set(door[0],false);assert.equal(world.clearance({x:door[1],y:door[2],z:door[3]}),false);
});
test('decorative nonblocking plants do not gain collision',()=>{assert.equal(compile([tile(102,102,7,[1,5])]).chunks.get('0:0').solids.length,0);});
test('named trees keep trunk collision while their edited crowns can overhang neighbouring paths',()=>{
 const catalog=new Map([[1,{name:'dirt floor',flags:1}],[2,{name:'willow',flags:0}]]),items={classes:()=>[],blocks:id=>id===2,floorChangeDir:()=>null},result=compileLand([tile(102,102,7,[1,2])],{catalog,items,definitions:new Map(),modelBounds:new Map([[2,[-1,0,-1,2,3,2]]]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128}),solid=result.chunks.get('0:0').solids[0];assert.equal(solid[2],.32);assert.equal(solid[3],.32);assert.equal(solid[5],1.205+1.5);
});
test('opposing source stairs share a landing without crossing each other overhead',()=>{
 const result=compile([tile(105,102,7,[1,4]),tile(107,102,7,[1,6]),tile(106,102,6,[1])]),geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1]],stairs:result.stairs});geometry.install('0:0',result.chunks.get('0:0'));const world=new LandWorld(geometry);
 for(const r of result.stairs)for(let i=1;i<12;i++){const x=r[0]+r[2]*i/12,y=r[1]+.5,z=r[4]+r[5]+(r[6]-r[5])*i/12;assert.ok(world.clearance({x,y,z}),'clear headroom on both approaches');}
});

test('roof collision shares the raised roof base and leaves clearance above the wall cap',()=>{
 const catalog=new Map([[1,{name:'stone wall',flags:0}],[2,{name:'flat roof',flags:1}],[3,{name:'tiled roof',flags:1}]]),items={classes:()=>[],blocks:()=>false,floorChangeDir:()=>null};for(const id of [2,3]){const result=compileLand([tile(102,102,7,[1]),tile(102,102,6,[id])],{catalog,definitions:new Map(),items,origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128}),chunk=result.chunks.get('0:0'),roof=chunk.surfaces[0],wallTop=Math.max(...chunk.solids.map(r=>r[5]));assert.ok(Math.abs(roof[4]-LAND_SLAB_THICKNESS-wallTop)<1e-8,'physics roof underside meets the wall infill');}
});

test('ordinary floor holes expose a directed floor connection while remaining physical openings',()=>{
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[2,{name:'hole',flags:0}]]),items={classes:()=>[],blocks:()=>false,floorChangeDir:id=>id===2?'down':null},result=compileLand([tile(102,102,8,[1,2]),tile(102,102,9,[1]),tile(103,102,8,[1])],{catalog,items,definitions:new Map([[2,{floorchange:'down'}]]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});assert.equal(result.passages.some(p=>p[4]===8&&p[8]===9&&!p[10]),true);assert.deepEqual(result.holes,[[2,29,8]]);
});

test('chunk gateways retain a narrow reachable crossing after blocked edge tiles',()=>{
 const tiles=[];for(let y=100;y<132;y++)for(let x=129;x<=134;x++)tiles.push(tile(x,y,7,x===131&&y<126?[1,2]:[1]));
 const result=compileLand(tiles,{catalog:new Map([[1,{name:'stone floor',flags:1}],[2,{name:'stone wall',flags:0}]]),items:{classes:()=>[],blocks:id=>id===2,floorChangeDir:()=>null},definitions:new Map(),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});assert(result.portals.some(p=>p[3]<6&&p[6]<6),'The clear crossing near the end of the chunk edge is indexed');
});

test('navigation follows compiled walkable surfaces rather than coarse source blocking flags',()=>{const result=compileLand([tile(102,102,7,[1]),tile(103,102,7,[2]),tile(104,102,7,[1])],{catalog:new Map([[1,{name:'stone floor',flags:1}],[2,{name:'wooden floor',flags:1}]]),items:{classes:()=>[],blocks:id=>id===2,floorChangeDir:()=>null},definitions:new Map(),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});const cells=decodeRegionCells(result.regions.find(r=>r[2]===7)[3]);assert(cells[29*32+3]>0);assert.equal(cells[29*32+2],cells[29*32+4]);});


test('stair gateways end on their actual landing before an upper railing',()=>{
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[4,{name:'stairs',flags:0}],[7,{name:'wooden railing',flags:0}]]),definitions=new Map([[4,{floorchange:'east'}]]),items={classes:()=>[],blocks:id=>id===7,floorChangeDir:id=>definitions.get(id)?.floorchange};
 const result=compileLand([tile(100,102,7,[1]),tile(101,102,7,[1]),tile(102,102,7,[1]),tile(103,102,7,[1]),tile(104,102,7,[1,4]),tile(105,102,6,[1]),tile(106,102,6,[1,7])],{catalog,definitions,items,modelBounds:new Map([[7,[.04,0,0,1,1.5,1]]]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});
 assert(result.portals.some(p=>p[0].includes('/7:')&&/\/6(?::|$)/.test(p[1])),'The stair is traversable in the floor graph');
});


test('the missing north/west T-junction arm is solid through the same geometry used to draw it',()=>{
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[2,{name:'framework wall',flags:1<<18}],[3,{name:'framework wall',flags:1<<19}]]),items={classes:()=>[],blocks:id=>id!==1,floorChangeDir:()=>null};
 for(const [center,other,dx,dy,from,to]of [[2,3,0,-1,{x:2.3,y:29.7,z:1.205},{x:3.4,y:29.7,z:1.205}],[3,2,-1,0,{x:2.3,y:29.6,z:1.205},{x:2.3,y:28.4,z:1.205}]]){
  const result=compileLand([tile(102,102,7,[1,center]),tile(102+dx,102+dy,7,[1,other])],{catalog,items,definitions:new Map(),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128}),g=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,chunks:[[0,0,0,1]]});g.install('0:0',result.chunks.get('0:0'));const world=new LandWorld(g);assert(world.sweep(from,to,{radius:.12,height:1.5}),'no invisible walk-through at the former gap');assert(world.ray({...from,z:2},{...to,z:2}),'structural targeting also hits the missing arm');
 }
});


test('authored mountain collision uses saved bounds instead of filling the generated cube',()=>{
 const catalog=new Map([[918,{name:'mountain',flags:1|(1<<12)}]]),items={classes:()=>[],blocks:()=>true,floorChangeDir:()=>null},bounds=[-.1,1.8,.2,.9,1.82,1.2];
 const result=compileLand([tile(102,102,7,[918])],{catalog,items,definitions:new Map(),modelBounds:new Map([[918,bounds]]),authoredModels:new Set([918]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});
 const solids=[...result.chunks.values()].flatMap(c=>c.solids);assert.equal(solids.length,1);const s=solids[0];assert.ok(Math.abs(s[0]-1.9)<1e-6);assert.ok(Math.abs(s[1]-28.8)<1e-6);assert.ok(Math.abs(s[4]-3.005)<1e-6);assert.ok(Math.abs(s[5]-3.025)<1e-6);assert.equal(s[7],'terrain:7:918');
});


test('raised saved mountain caps remain walkable navigation and native spawn surfaces',()=>{
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[919,{name:'mountain',flags:1|(1<<12)}]]),items={classes:()=>[],blocks:()=>false,floorChangeDir:()=>null},bounds=[0,1.755,0,1,1.923,1];
 const result=compileLand([tile(102,102,7,[919]),tile(102,102,6,[1])],{catalog,items,definitions:new Map(),modelBounds:new Map([[919,bounds]]),authoredModels:new Set([919]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});
 assert.equal(result.sceneryHeights.find(r=>r[0]===2&&r[1]===29&&r[2]===6)?.[3],68);const region=result.regions.find(r=>r[0]===0&&r[1]===0&&r[2]===6);assert(region,'Raised cap must retain its upper source-floor navigation region');assert.ok(decodeRegionCells(region[3])[29*32+2]>0);
 const geometry=new LandGeometry({version:1,revision:'a'.repeat(64),width:128,height:128,size:32,authoredModels:[919],chunks:[...result.chunks.keys()].map((key,i)=>[...key.split(':').map(Number),i,1])});for(const [key,data]of result.chunks)geometry.install(key,data);const world=new LandWorld(geometry),point=world.floorPoint({x:2.5,y:29.5,z:3.06},6);assert.ok(Math.abs(point.z-3.128)<1e-6);assert(world.clearance(point));assert.equal(world.support(point).floor,6);assert.ok(Math.abs(world.recover({x:2.5,y:29.5,z:3.06}).z-point.z)<1e-6);
});


test('native props share the saved mountain cap height used by their scenery anchors',()=>{
 const catalog=new Map([[1,{name:'stone floor',flags:1}],[2,{name:'rock',flags:0}],[919,{name:'mountain',flags:1|(1<<12)}]]),items={classes:()=>[],blocks:id=>id===2,floorChangeDir:()=>null};
 const result=compileLand([tile(102,102,7,[919]),tile(102,102,6,[1,2])],{catalog,items,definitions:new Map(),modelBounds:new Map([[919,[0,1.755,0,1,1.923,1]],[2,[.02,0,.02,.15,.12,.15]]]),authoredModels:new Set([919]),origin:{x:0,y:32,sourceX:100,sourceY:100},width:128,height:128});const prop=[...result.chunks.values()].flatMap(c=>c.solids).find(r=>r[7]==='prop:2:29:6:2');assert(prop);assert.ok(Math.abs(prop[4]-3.128)<1e-6);assert.equal(result.sceneryHeights.find(r=>r[0]===2&&r[1]===29&&r[2]===6)[3],68);
});
