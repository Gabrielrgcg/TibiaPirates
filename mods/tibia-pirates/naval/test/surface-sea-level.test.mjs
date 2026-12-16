import test from 'node:test';import assert from 'node:assert/strict';
import {exportShoreProfile} from '../src/shore-profile.mjs';
import {shoreStandard,shoreWaterHeight,validShoreStandard} from '../src/shore-banks.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';
import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {waterHeight} from '../src/weapon-ballistics.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {buildWorldLayout} from '../../fishing/src/coast-world.mjs';
import {coastWorldGeometry} from '../../fishing/src/coast-world-view.mjs';
const profile=seaLevel=>exportShoreProfile({width:32,inclination:30,seaLevel,handles:[[.25,.85],[.75,.15]]});
const geometry=shoreline=>new LandGeometry({version:1,revision:'a'.repeat(64),shoreline,size:32,width:32,height:32,chunks:[[0,0,0,1]]});

test('the authored sea offset affects surface floor7 only',()=>{
 for(const n of [20,-20,0]){const p=profile(n);for(let floor=0;floor<=15;floor++){const base=floor===7?0:landFloorHeight(floor)-.1;assert.equal(shoreWaterHeight(floor,p),base+(floor===7?n/32:0));}}
});

test('existing all-floor exports restore sewer/cave water without changing lava or source bytes',()=>{
 for(const n of [20,-20]){const p=profile(n),legacy={...shoreStandard(p)};delete legacy.waterScope;const g=geometry(legacy),base=landFloorHeight(8)-.1,deep=landFloorHeight(9)-.1,data={surfaces:[],solids:[],doors:[],waters:[[1,1,1,1,p.seaLevel,7],[3,1,1,1,base+p.seaLevel,8],[5,1,1,1,base,8],[7,1,1,1,deep+p.seaLevel,9]]},original=structuredClone(data),land=new LandWorld(g);
 try{for(let i=0;i<2;i++){g.install('0:0',data);assert.equal(land.waterLevel({x:1.5,y:1.5,z:p.seaLevel}),p.seaLevel);assert.equal(waterHeight({land,time:0,environment:{effectsAt:()=>({waves:[],seaLevel:p.seaLevel})}},{x:3.5,y:1.5,z:base}),base);assert.equal(land.waterLevel({x:5.5,y:1.5,z:base}),base);assert.equal(land.waterLevel({x:7.5,y:1.5,z:deep}),deep);}assert.deepEqual(data,original);}finally{g.clear();}
 }
});

test('new surface-scoped exports do not normalize sewer water a second time',()=>{
 const p=profile(20),standard=shoreStandard(p);assert.equal(standard.waterScope,'surface');const g=geometry(standard),base=landFloorHeight(8)-.1;
 try{g.install('0:0',{surfaces:[],solids:[],doors:[],waters:[[1,1,1,1,base,8]]});assert.equal(new LandWorld(g).waterLevel({x:1.5,y:1.5,z:base}),base);}finally{g.clear();}
});

test('surface sea20 does not flood a dry sewer walkway through authoritative water entry',()=>{
 const p=profile(20),legacy={...shoreStandard(p)};delete legacy.waterScope;const map={version:1,id:'surface-sea-test',name:'Surface sea',width:256,height:256,cellSize:2,rects:[],props:[],ports:[{id:'port',name:'Port',x:120,y:120,radius:20,heading:0}],shoreline:shoreStandard(p)},w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},coastalMap:map}),a=w.join('p'),g=geometry(legacy),base=landFloorHeight(8);
 try{g.install('0:0',{surfaces:[[3,4,1,1,base,0,0,0,0,8]],solids:[],doors:[],waters:[[3,4,1,1,base-.1+p.seaLevel,8]]});w.land=new LandWorld(g);a.terrainSupport='sewer';a.groundSurface={floor:8};w.heroRuntime.sync(a,{x:3.5,y:4.5,z:base});let calls=0;w.overboard=actor=>{calls++;actor.water={};};w.heroRuntime.walkLand(a,{moveX:0,moveY:0},1/60);assert.equal(calls,0);assert.ok(!a.water);}finally{g.clear();}
});

test('surface sea20 does not raise a sewer swimmer through the authoritative swim sampler',()=>{
 const p=profile(20),legacy={...shoreStandard(p)};delete legacy.waterScope;const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('p'),g=geometry(legacy),base=landFloorHeight(8)-.1;
 try{g.install('0:0',{surfaces:[],solids:[],doors:[],waters:[[12,12,1,1,base+p.seaLevel,8]]});w.land=new LandWorld(g);a.water={x:12.5,y:12.5,z:base+p.seaLevel,surfaceZ:base+p.seaLevel};w.heroRuntime.swim(a,{moveX:0,moveY:0},1/60);assert.equal(a.water.z,base);}finally{g.clear();}
});

test('native water geometry and compiled liquid records raise only floor7 while lava stays fixed',()=>{
 const p=profile(20),floors=[7,8,9,6],catalog=new Map([[1,{name:'water',flags:1}],[2,{name:'lava',flags:1}]]),tiles=floors.flatMap((z,i)=>[1,2].map((id,j)=>({x:i*2+j,y:0,z,items:[{id}]}))),layout=buildWorldLayout(tiles,catalog,{x:0,y:0},p);
 assert.equal(layout.length,8);for(const r of layout){const base=r.z===7?0:landFloorHeight(r.z)-.1;assert.equal(r.height,base+(r.z===7&&r.id===1?p.seaLevel:0));}
 const chunk={records:tiles.map(t=>[t.x,t.y,t.z,25,0,t.items[0].id,0,0,0,0])},world={shoreline:shoreStandard(p),waterItems:[1],origin:{x:0,y:1},atlas:{width:1020,height:34},materials:[[0,0,0]]},mesh=coastWorldGeometry(chunk,world,[0,15]);
 try{const a=mesh.attributes.position;assert.equal(a.count,48);layout.forEach((r,i)=>assert.ok(Math.abs(a.getY(i*6)-r.height)<1e-6));}finally{mesh.dispose();}
});

test('water-scope metadata accepts older exports but rejects unknown policies',()=>{const s=shoreStandard(profile(20));assert(validShoreStandard(s));const old={...s};delete old.waterScope;assert(validShoreStandard(old));assert.equal(validShoreStandard({...s,waterScope:'all'}),false);});
