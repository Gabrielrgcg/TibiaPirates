import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTerrain} from '../src/floating-terrain.mjs';
import {seaCourse} from '../src/sea-navigation.mjs';
import {terrainIndex,terrainIndexStats,invalidateTerrain,movingTerrain} from '../src/terrain-index.mjs';
import {harpoonTerrainHit} from '../src/harpoon-tether.mjs';
import {shoalModels} from '../src/shoal-models.mjs';

function fixture(){
 let reads=0;
 const terrain=Array.from({length:100},(_,i)=>({id:String(i),fixed:true,get x(){reads++;return 10000+i*40;},get y(){reads++;return 10000;},radius:2,geometry:{radius:2,polygons:[]}}));
 const ship={id:'ship',x:50,y:96,heading:0,phase:'sailing',geometry:{radius:5,polygons:[]}};
 return {terrain,ship,reads:()=>reads,reset:()=>{reads=0;}};
}

test('warm collision queries do not read distant fixed terrain again',()=>{
 const f=fixture();resolveTerrain([f.ship],f.terrain);f.reset();
 for(let i=0;i<20;i++)resolveTerrain([f.ship],f.terrain);
 assert.equal(f.reads(),0);
});

test('warm direct sea navigation skips distant fixed terrain',()=>{
 const f=fixture(),target={x:300,y:96},map={width:768,height:192};seaCourse(f.ship,target,f.terrain,map);f.reset();
 for(let i=0;i<20;i++)assert.deepEqual(seaCourse(f.ship,target,f.terrain,map),{turn:0,brake:false});
 assert.equal(f.reads(),0);
});

test('spatial queries refresh floating bodies across cells and retain large crossing obstacles',()=>{
 const large={x:400,y:96,radius:140,fixed:true},ice={x:600,y:90,radius:4,fixed:false},terrain=[large,ice];
 const first=terrainIndex(terrain);assert.ok(first.segment({x:250,y:96},{x:270,y:96},1).includes(large));
 assert.ok(!first.segment({x:40,y:90},{x:80,y:90},1).includes(ice));
 ice.x=60;assert.ok(terrainIndex(terrain).segment({x:40,y:90},{x:80,y:90},1).includes(ice));
 assert.equal(terrainIndex(terrain),first);assert.deepEqual(movingTerrain(terrain),[ice]);
});

test('terrain replacement, edits and navigation padding invalidate only their owned cache',()=>{
 const ship={x:56,y:96,heading:0,geometry:{radius:5}},target={x:300,y:96},map={width:768,height:192},terrain=[{x:130,y:96,radius:28,fixed:true}];
 seaCourse(ship,target,terrain,map);assert.equal(terrainIndexStats(terrain).gridBuilds,1);
 seaCourse({...ship},target,terrain,map);assert.equal(terrainIndexStats(terrain).gridBuilds,1);
 seaCourse({...ship,geometry:{radius:6}},target,terrain,map);assert.equal(terrainIndexStats(terrain).gridBuilds,2);
 const first=terrainIndex(terrain);terrain[0].x=500;invalidateTerrain(terrain);assert.notEqual(terrainIndex(terrain),first);
 assert.deepEqual(seaCourse(ship,target,terrain,map),{turn:0,brake:false});
 const edited=terrainIndex(terrain);terrain.push({x:80,y:80,radius:3,fixed:true});assert.notEqual(terrainIndex(terrain),edited);
 const added=terrainIndex(terrain);terrain.revision=1;assert.notEqual(terrainIndex(terrain),added);
});

test('a moving obstacle can block and clear a previously open course',()=>{
 const ship={x:56,y:96,heading:0,geometry:{radius:5}},target={x:300,y:96},map={width:768,height:192},ice={x:130,y:250,radius:28,fixed:false},terrain=[ice];
 assert.deepEqual(seaCourse(ship,target,terrain,map),{turn:0,brake:false});
 ice.y=96;assert.ok(Math.abs(seaCourse(ship,target,terrain,map).turn)>.1);
 ice.y=250;assert.deepEqual(seaCourse(ship,target,terrain,map),{turn:0,brake:false});
});

test('warm projectile sweeps skip distant authored terrain without visiting its model',()=>{
 let reads=0;const island={id:'distant',x:10000,y:10000,heading:0,scale:2,get model(){reads++;return 'rock-1';}},map={islands:[island]},a={x:40,y:96,z:1},b={x:80,y:96,z:1};
 harpoonTerrainHit(map,a,b);reads=0;
 for(let n=0;n<20;n++)assert.equal(harpoonTerrainHit(map,a,b),null);
 assert.equal(reads,0);
});

test('projectile candidates retain authored tie order and refresh revised map geometry',()=>{
 const p=shoalModels['rock-1'].scene.parts[0],island={id:'first',model:'rock-1',x:100,y:100,z:0,heading:0,scale:2},other={...island,id:'second'},islands=[island,other],map={islands};
 const center={x:100+p.x/16,y:100+p.y/16,z:p.z/16},a={...center,x:center.x-10},b={...center,x:center.x+10};
 assert.equal(harpoonTerrainHit(map,a,b)?.terrain,island);
 island.x=10000;other.x=10000;islands.revision=1;assert.equal(harpoonTerrainHit(map,a,b),null);
});

test('long sparse sweeps visit occupied cells instead of enumerating empty sea',()=>{
 const body={x:10,y:0,radius:2,fixed:true},index=terrainIndex([body]),get=index.cells.get.bind(index.cells);let lookups=0;
 index.cells.get=key=>{lookups++;return get(key);};
 assert.deepEqual(index.segment({x:-100000,y:0},{x:100000,y:0},1),[body]);assert.ok(lookups<100);
});
