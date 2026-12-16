import test from 'node:test';
import assert from 'node:assert/strict';
import {shoreHeight,shoreTriangles,SHORE_WET,shoreMask,SHORE_BANK,SHORE_FLAGS} from '../src/shore-banks.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';
import {buildWorldLayout} from '../../fishing/src/coast-world.mjs';
import {compileLand} from '../src/land-export.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {CoastWorldView,coastWorldGeometry,coastChunkBytes} from '../../fishing/src/coast-world-view.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import {mechanismGeometry} from '../src/land-mechanisms.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';

test('camera bounds use bank elevations rather than treating its neighbour mask as a height',()=>{
 const view=new CoastWorldView(new THREE.Scene()),h=landFloorHeight(7);view.world={origin:{x:0,y:0},chunks:[{x:0,y:0,records:[[0,0,7,22,0,4644,0,0,0,0,256|8]]}]};view.floorRange=[7,7];
 const boxes=view.cameraBounds(new THREE.Vector3(.5,h,0));assert.equal(boxes.length,1);assert(boxes[0].max.y<=h);assert(boxes[0].min.y>=-.535-1e-7);
});

test('walking a bank below its waterline invokes the existing authoritative water transition',()=>{
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p'),h=landFloorHeight(8),mask=shoreMask((x,y)=>x===-1&&y===0),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});
 g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[3,4,8,4797,mask]],waters:[[3,4,1,1,h-.1,8]]});w.land=new LandWorld(g);a.terrainSupport='bank';w.heroRuntime.sync(a,{x:3.02,y:4.5,z:h-.02});let calls=0;w.overboard=(actor,home,reason)=>{assert.equal(actor,a);assert.equal(reason,'shore');calls++;actor.water={};};
 w.heroRuntime.walkLand(a,{moveX:1},.1);assert.equal(calls,1);assert.equal(a.terrainSupport,null);assert(Math.abs(a.water.surfaceZ-(h-.1))<1e-8);g.clear();
});

test('bank placements cross sector boundaries without losing triangular height or footprint',()=>{
 const mask=shoreMask((x,y)=>x===-1&&y===0),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:64,height:32,chunks:[[0,0,0,1],[1,0,1,1]]});
 g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[31,4,7,4644,mask]]});g.install('1:0',{surfaces:[],solids:[],doors:[]});g.setPlacements({version:1,entries:{'tile:4644':[1,0,.1]}});
 const land=new LandWorld(g),p={x:32.5,y:4.5,z:landFloorHeight(7)-.4};assert(land.support(p));assert(Math.abs(land.floorPoint(p,7).z-p.z)<1e-8);
 assert.equal(land.support({...p,x:31.5}),null);g.clear();
});

test('mechanism holes cut bank facets without removing neighboring support',()=>{
 const mask=shoreMask((x,y)=>x===-1&&y===0),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[3,4,8,4797,mask]]});
 const land=new LandWorld(mechanismGeometry(g,()=>({revision:1,surfaces:[],voids:[[3,4,.5,1,landFloorHeight(8)]]}))),h=landFloorHeight(8);
 assert.equal(land.support({x:3.25,y:4.5,z:h-.25}),null);assert(land.support({x:3.75,y:4.5,z:h-.6}));g.clear();
});

test('bank facet bounds do not create phantom ceilings over adjacent corner faces',()=>{
 const mask=shoreMask((x,y)=>x===-1&&y===-1),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[],solids:[],doors:[],banks:[[3,4,7,4644,mask]]});const land=new LandWorld(g);
 for(const u of [.1,.3,.7,.9])for(const v of [.1,.3,.7,.9])assert(land.clearance({x:3+u,y:5-v,z:shoreHeight(mask,7,u,v)}));g.clear();
});

test('shore banks cannot block or capture a cave on the source floor below them',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[[3,4,4,1,landFloorHeight(8),0,0,0,0,8]],solids:[],doors:[],banks:[[3,4,7,4644,8],[5,4,7,4644,256|8]]});const land=new LandWorld(g),p={x:3.5,y:4.5,z:landFloorHeight(8)};
 assert(land.clearance(p));assert.equal(land.ceiling(p),null);assert.equal(land.support({...p,x:5.75}).floor,8);assert.equal(land.sweep({...p,z:-1,floor:8},{...p,z:-.6}),null);g.clear();
});

test('bank-anchored scenery collides on its own floor without closing a cave below',()=>{
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[[3,4,1,1,landFloorHeight(8),0,0,0,0,8]],solids:[[3,4,1,1,.7,1.5,2,'prop:3:4:7:1281']],doors:[]});const land=new LandWorld(g);
 assert(land.clearance({x:3.5,y:4.5,z:landFloorHeight(8)}));assert(!land.clearance({x:3.5,y:4.5,z:.705,floor:7}));g.clear();
});

test('compiled collision and rendered bank triangles share elevations and retain bounded accounting',()=>{
 const tiles=[{x:3,y:4,z:8,items:[{id:1}]},{x:4,y:4,z:8,items:[{id:2},{id:4797}]}],catalog=new Map([[1,{name:'grass',flags:1}],[2,{name:'water',flags:1}],[4797,{name:'dirt floor',flags:2}]]),data=compileLand(tiles,{catalog,definitions:new Map(),items:{classes:()=>[],blocks:()=>false},origin:{x:0,y:32,sourceX:0,sourceY:0},width:32,height:32});
 const g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',data.chunks.get('0:0'));const land=new LandWorld(g),h=landFloorHeight(8);
 const mask=data.chunks.get('0:0').banks.find(r=>r[0]===4)[4];
 for(const u of [.01,.25,.5,.75,.99]){const p={x:4+u,y:27.5,z:shoreHeight(mask,8,u,.5)};assert(land.support(p));assert(Math.abs(land.support(p).z-p.z)<1e-8);}
 const chunk={records:[[4,4,8,22,0,1,0,0,0,0,mask]]},world={origin:{x:0,y:32},atlas:{width:1020,height:34},materials:[[0,0,0]]},mesh=coastWorldGeometry(chunk,world,[8,8]);
 assert.equal(Object.values(mesh.attributes).reduce((n,a)=>n+a.array.byteLength,0),coastChunkBytes(chunk,[8,8]));
 const positions=mesh.attributes.position;for(let i=0;i<positions.count;i++){const u=positions.getX(i)-4,v=positions.getZ(i)+28,top=shoreHeight(mask,8,u,v);assert(Math.abs(positions.getY(i)-top)<1e-6||Math.abs(positions.getY(i)-top+.035)<1e-6);}
 mesh.dispose();g.clear();
});

test('only native water connection sprites incline; complete terrain and built floors remain flat',()=>{
 for(const name of ['dirt floor','grass','sand','muddy floor','rock soil','snow','gravel']){
  const layout=buildWorldLayout([{x:0,y:0,z:8,items:[{id:1}]},{x:1,y:0,z:8,items:[{id:2}]}],new Map([[1,{name,flags:1}],[2,{name:'water',flags:1}]]),{x:0,y:0});
  assert(!layout.some(r=>r.shore));assert.equal(layout.find(r=>r.kind==='liquid').height,landFloorHeight(8)-.1);
 }
 const catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]),layout=buildWorldLayout([{x:0,y:0,z:7,items:[{id:1}]},{x:1,y:0,z:7,items:[{id:493},{id:4644}]},{x:2,y:0,z:7,items:[{id:493}]}],catalog,{x:0,y:0});
 assert(!layout.find(r=>r.id===1).shore);assert(layout.find(r=>r.id===4644&&r.kind==='floor').shore);assert(layout.find(r=>r.x===2&&r.shoreVirtual));
 assert.equal(layout.find(r=>r.id===4644&&r.kind==='floor').height,landFloorHeight(7));
 const isolated=buildWorldLayout([{x:0,y:0,z:7,items:[{id:4644}]}],catalog,{x:0,y:0});assert.equal(isolated.find(r=>r.kind==='floor').height,landFloorHeight(7));assert(!isolated.some(r=>r.shore));
 const source=[{x:0,y:0,z:7,items:[{id:1},{id:4644}]},{x:1,y:0,z:7,items:[{id:493}]},{x:2,y:0,z:7,items:[{id:493}]}],before=structuredClone(source),overlaid=buildWorldLayout(source,catalog,{x:0,y:0}),bank=overlaid.find(r=>r.x===1&&r.shore);
 assert(bank,'shore art layered over land must slope outside the flat ground');assert.equal(bank.textureTile.x,0);assert(!overlaid.find(r=>r.id===1).shore);assert(!overlaid.some(r=>r.x===0&&r.shore));assert.deepEqual(source,before);
 const compiled=compileLand(source,{catalog,definitions:new Map(),items:{classes:()=>[],blocks:()=>false},origin:{x:0,y:32,sourceX:0,sourceY:0},width:32,height:32}),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',compiled.chunks.get('0:0'));const land=new LandWorld(g),walk=land.move({x:.5,y:31.5,z:landFloorHeight(7)},{x:1,y:0},.45,3);assert(walk.support?.shore);assert(Math.abs(walk.point.z-(landFloorHeight(7)-.85))<1e-7);assert(land.clearance(walk.point));g.clear();
 for(const name of ['wooden floor','stone floor','stone tile','drawbridge','ramp']){
  const layout=buildWorldLayout([{x:0,y:0,z:7,items:[{id:1}]},{x:1,y:0,z:7,items:[{id:2}]}],new Map([[1,{name,flags:1}],[2,{name:'water',flags:1}]]),{x:0,y:0});assert(!layout.some(r=>r.shore));
 }
});

test('the shoreline standard is 45 degrees with a submerged half-metre toe',()=>{
 assert.equal(SHORE_BANK.angle,45);assert.equal(SHORE_BANK.depth,.5);
 const east=shoreMask((x,y)=>x===-1&&y===0),h=landFloorHeight(7);
 assert.equal(shoreHeight(east,7,0,.5),h);assert.equal(shoreHeight(east,7,1,.5),h-1);
 const wet=SHORE_WET|shoreMask((x,y)=>x===-1&&y===0);
 assert(Math.abs(shoreHeight(wet,7,0,.5)-(h-1))<1e-9);
 assert.equal(shoreHeight(wet,7,1,.5),-.5);
});

test('straight banks do not subdivide for diagonal neighbors hidden behind the same edge',()=>{
 const mask=shoreMask((x,y)=>x===-1);assert.equal(shoreTriangles(mask,7).length,2);assert.equal(shoreTriangles(mask,8).length,4);
});

test('narrow channels stay submerged and adaptive faces share their complete boundary',()=>{
 const catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]);
 for(const width of[1,2,3]){const tiles=[{x:0,y:0,z:7,items:[{id:1},{id:4644}]},...Array.from({length:width},(_,i)=>({x:i+1,y:0,z:7,items:[{id:493}]})),{x:width+1,y:0,z:7,items:[{id:1},{id:4644}]}],layout=buildWorldLayout(tiles,catalog,{x:0,y:0}),banks=layout.filter(r=>r.shore);
  assert(banks.every(r=>r.shore&SHORE_FLAGS));assert(banks.every(r=>Math.min(...shoreTriangles(r.shore,7,r.shoreNeighbours).flatMap(t=>t.map(p=>p[2])))<0));
 }
 const west=8|512,north=2,neighbours=Array(8).fill(0);neighbours[6]=north;const other=Array(8).fill(0);other[1]=west;
 const a=shoreTriangles(west,7,neighbours),b=shoreTriangles(north,7,other),edge=tri=>[...new Map(tri.flat().filter(p=>Math.abs(p[1]-1)<1e-8).map(p=>[p[0].toFixed(8),p[2]])).entries()].sort();
 const edgeA=edge(a),edgeB=edge(b.map(t=>t.map(([u,v,h])=>[u,v+1,h])));assert.deepEqual(edgeA,edgeB);
});

test('a narrow bank preserves its profile and water entry instead of becoming a walkable bridge',()=>{
 const mask=1024|8|16,mesh=shoreTriangles(mask,7,Array(8).fill(0));for(const t of mesh){const u=t.reduce((n,p)=>n+p[0],0)/3,v=t.reduce((n,p)=>n+p[1],0)/3;assert(Math.abs(t.reduce((n,p)=>n+p[2],0)/3-shoreHeight(mask,7,u,v))<1e-7);}
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p'),g=new LandGeometry({version:1,revision:'a'.repeat(64),size:32,width:32,height:32,chunks:[[0,0,0,1]]});g.install('0:0',{surfaces:[[0,0,1,1,landFloorHeight(7),0,0,0,0,7]],solids:[],doors:[],banks:[[1,0,7,4644,mask,...Array(8).fill(0)]],waters:[[1,0,4,1,0,7]]});w.land=new LandWorld(g);a.terrainSupport='land';w.heroRuntime.sync(a,{x:.9,y:.5,z:landFloorHeight(7)});w.input('p',{moveX:1});for(let i=0;i<120&&!a.dead&&!a.water;i++){w.time+=1/60;w.crewStep(a,w.ships[0],1/60);}assert(a.dead||a.water);g.clear();
});

test('shore corners fill the first ring without raising water continuations against dry terrain',()=>{
 const tiles=[],catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]);
 for(let x=0;x<7;x++)for(let y=0;y<7;y++)tiles.push({x,y,z:7,items:x<2&&y<3?[{id:1},...(x===1&&y===2?[{id:4644}]:[])]:[{id:493}]});
 const banks=buildWorldLayout(tiles,catalog,{x:0,y:0}).filter(r=>r.shore),byCell=new Map(banks.map(r=>[r.x+':'+r.y,r]));
 assert(banks.some(r=>r.shoreVirtual&&!(r.shore&SHORE_WET)));
 for(const r of banks){assert(!(r.shore&SHORE_FLAGS),'an open convex coast retains 45 degrees');for(const [dx,dy]of [[1,0],[0,1]]){const b=byCell.get((r.x+dx)+':'+(r.y+dy));if(!b)continue;for(let i=0;i<=20;i++){const t=i/20,u=dx?1:t,v=dy?1:t;assert(Math.abs(shoreHeight(r.shore,7,u,v)-shoreHeight(b.shore,7,u-dx,v-dy))<1e-8,'connected faces have a continuous edge');}}}
});

test('an open concave coast keeps standard banks instead of being mistaken for a narrow channel',()=>{
 const tiles=[],catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]);
 for(let x=0;x<8;x++)for(let y=0;y<8;y++)tiles.push({x,y,z:7,items:x<2||y<2?[{id:1},...(x===1&&y===1?[{id:4644}]:[])]:[{id:493}]});
 const banks=buildWorldLayout(tiles,catalog,{x:0,y:0}).filter(r=>r.shore);assert(banks.length>0);assert(banks.every(r=>!(r.shore&SHORE_FLAGS)));
});

test('diagonal narrow channels retain a submerged passage between opposing shores',()=>{
 const tiles=[],catalog=new Map([[1,{name:'grass',flags:1}],[493,{name:'water',flags:1}],[4644,{name:'shallow water',flags:2}]]);
 for(let x=0;x<8;x++)for(let y=0;y<8;y++)tiles.push({x,y,z:7,items:Math.abs(x-y)>1?[{id:1},{id:4644}]:[{id:493}]});
 const banks=buildWorldLayout(tiles,catalog,{x:0,y:0}).filter(r=>r.shore);
 for(const [x,y]of [[3,3],[3,4],[4,3]]){const r=banks.find(r=>r.x===x&&r.y===y);assert(r.shore&SHORE_FLAGS);assert(shoreHeight(r.shore,7,.5,.5)<0);}
});
test('shallow cave banks retain the same inclination before meeting their underwater toe',()=>{
 const mask=shoreMask((x,y)=>x===-1&&y===0),h=landFloorHeight(8);
 assert(Math.abs(shoreHeight(mask,8,.25,.5)-(h-.25))<1e-9);
 assert(Math.abs(shoreHeight(mask,8,.5,.5)-(h-.5))<1e-9);
 assert(Math.abs(shoreHeight(mask,8,1,.5)-(h-.6))<1e-9);
});
test('all corner and narrow-strip profiles tessellate without slopes above the standard',()=>{
 for(let mask=1;mask<512;mask++){if(!(mask&255))continue;
  for(const floor of [7,8]){let area=0;
   for(const t of shoreTriangles(mask,floor)){
    const [a,b,c]=t,ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2],nz=ux*vy-uy*vx;
    area+=Math.abs(nz)/2;const slope=Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz)/Math.abs(nz);assert(slope<=1+1e-7,'bank exceeds 45 degrees');
    const x=(a[0]+b[0]+c[0])/3,y=(a[1]+b[1]+c[1])/3;assert(Math.abs((a[2]+b[2]+c[2])/3-shoreHeight(mask,floor,x,y))<1e-7,'triangle crosses an unresolved bank crease');
   }
   assert(Math.abs(area-1)<1e-8,'bank tiles have no holes or overlapping triangles');
  }
 }
});
