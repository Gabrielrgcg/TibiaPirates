import test from 'node:test';import assert from 'node:assert/strict';
import {floorVisibility,actorSourceFloor,floorIsVisible,compareFloorDraws} from '../src/floor-visibility.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';
test('from the hill a mapped shaft admits the cave floor and has a bounded surface opening',()=>{
 const actor={terrainSupport:'hill',groundSurface:{floor:6},worldPosition:{x:11,y:10,z:landFloorHeight(6)}};
 const index={holes:[[12,10,7],[13,11,9]],stairs:[[15,10,2,1,landFloorHeight(8),0,1.85,1.85,0,8]]};
 const world={geometry:{index,query:()=>({surfaces:[],solids:[]})},ceiling:()=>null};
 const view=floorVisibility(actor,undefined,world);
 assert(floorIsVisible(view,8));assert(view.openings.some(([x,y])=>x===12&&y===10));
 assert(view.openings.some(([x,y])=>x>=15&&y===10));assert(!view.openings.some(([x,y])=>x===13&&y===11));
});
test('floating bodies and ship decks belong to the sea floor independently of physical height',()=>{for(const actor of [{water:{}},{krakenMotion:{}},{}])for(const z of [-5,0,.85,3])assert.equal(actorSourceFloor(actor,{x:1,y:1,z}),7);});
test('nearby and projection-covered upper tiles cut the same floors in both cameras',()=>{
 const a={terrainSupport:'ground',groundSurface:{floor:7},worldPosition:{x:2.5,y:3.5,z:landFloorHeight(7)}},roof=(x,y)=>({r:[x,y,1,1,landFloorHeight(6),0,0,0,0,6]}),world={ceiling:()=>null,solid:()=>true,geometry:{query:()=>({surfaces:[roof(1,3)],solids:[]})}};
 assert.equal(floorVisibility(a,undefined,world).first,7,'an open cardinal neighbour reveals the interior');
 world.geometry.query=()=>({surfaces:[roof(3,2)],solids:[]});assert.equal(floorVisibility(a,undefined,world).first,7,'native projected coverage also limits the view');
 world.geometry.query=()=>({surfaces:[roof(1,3)],solids:[[1,3,1,1,landFloorHeight(7),landFloorHeight(6),0,'wall']]});assert.equal(floorVisibility(a,undefined,world).first,0,'an opaque neighbour cannot reveal the room beyond it');
 world.geometry.query=()=>({surfaces:[roof(1,3)],solids:[[1,3,1,1,landFloorHeight(7),landFloorHeight(7)+.7,0,'sill']]});assert.equal(floorVisibility(a,undefined,world).first,7,'a low window sill does not block the view into a covered neighbour');
});
test('both views share uncovered, indoor, upper-storey and underground floor ranges',()=>{
 for(const [floor,ceiling,range]of [[7,null,[0,7]],[7,landFloorHeight(6),[7,7]],[6,landFloorHeight(5)-.07,[6,7]],[8,landFloorHeight(7),[8,10]],[12,null,[10,14]],[15,null,[13,15]]]){
  const actor={terrainSupport:'ground',groundSurface:{floor},worldPosition:{x:2,y:3,z:landFloorHeight(floor)}},view=floorVisibility(actor,undefined,{ceiling:()=>ceiling});assert.deepEqual(view.range,range);assert(floorIsVisible(view,floor));assert.equal(floorIsVisible(view,range[0]-1),false);
 }
});
test('jumping and changing camera height cannot change the supported source floor',()=>{const a={terrainSupport:'stair',groundSurface:{floor:7},worldPosition:{x:1,y:1,z:landFloorHeight(5)}};assert.equal(floorVisibility(a).floor,7);a.terrainSupport=null;a.flight={};assert.equal(floorVisibility(a).floor,7);});
test('native floors paint deepest to highest with actors between their floor and the next floor',()=>{
 const draws=[{id:'upper actor',floor:6,depth:4},{id:'lower actor',floor:7,depth:1},{id:'upper map',floor:6,depth:-Infinity},{id:'lower map',floor:7,depth:-Infinity}];assert.deepEqual(draws.sort(compareFloorDraws).map(d=>d.id),['lower map','lower actor','upper map','upper actor']);
});

test('reuse tile coverage across sub-tile movement but measure the ceiling at the exact position',()=>{
 const actor={terrainSupport:'land',groundSurface:{floor:7}},p={x:2.1,y:3.5,z:1.205},cache={};
 let queries=0,ceilings=0;
 const world={geometry:{collisionRevision:1,query(){queries++;return {solids:[],surfaces:[]};}},ceiling(p){ceilings++;return p.x>=2.5?landFloorHeight(6):null;}};
 const read=()=>floorVisibility(actor,p,world,cache);
 const first=read();assert.strictEqual(read(),first);assert.equal(ceilings,1);
 p.x=2.6;assert.equal(read().first,7);assert.equal(queries,1);assert.equal(ceilings,2);
 p.x=3.1;read();p.z+=.2;read();actor.groundSurface.floor=6;read();assert.equal(queries,4);
});

test('streaming, doors, placements, mechanisms and same-revision item interest invalidate coverage',()=>{
 const actor={terrainSupport:'land',groundSurface:{floor:7}},p={x:2.5,y:3.5,z:1.205},cache={};
 const roof={r:[2,3,1,1,landFloorHeight(6),0,0,0,0,6]};let covered=false,missing=false,queries=0;
 const geometry={collisionRevision:1,query(){queries++;return {surfaces:covered?[roof]:[],solids:[],missing};}};
 const world={geometry,doorRevision:0,mechanismState:{revision:0},ceiling:()=>null};
 const read=()=>floorVisibility(actor,p,world,cache).first;
 assert.equal(read(),0);
 for(const change of [()=>geometry.collisionRevision++,()=>world.doorRevision++,()=>world.mechanismState.revision++,()=>geometry.itemCollisionState={revision:1},()=>geometry.itemCollisionState={revision:1},()=>world.geometry={...geometry}]){
  covered=!covered;change();assert.equal(read(),covered?7:0);const count=queries;read();assert.equal(queries,count);
 }
 world.geometry.collisionRevision++;missing=true;read();const before=queries;missing=false;covered=true;assert.equal(read(),7);assert.equal(queries,before+1);
});

test('both cameras reuse stationary creature support across snapshots and invalidate it when the world changes',()=>{
 let floor=8,reads=0;
 const geometry={collisionRevision:1},world={geometry,doors:new Map(),support:()=>{reads++;return floor===null?null:{floor};}};
 const actor={npc:true,id:'cave-rat',terrainSupport:'creature'},point={x:12,y:9,z:landFloorHeight(8)};
 assert.equal(actorSourceFloor(actor,point,world),8);assert.equal(actorSourceFloor({...actor},{...point},world),8);assert.equal(reads,1);
 floor=9;geometry.collisionRevision++;assert.equal(actorSourceFloor(actor,point,world),9);
 floor=10;world.doors=new Map();assert.equal(actorSourceFloor(actor,point,world),10);
 floor=11;geometry.itemCollisionState={};assert.equal(actorSourceFloor(actor,point,world),11);
 floor=12;world.mechanismState={revision:2};assert.equal(actorSourceFloor(actor,point,world),12);
 floor=null;point.x++;assert.equal(actorSourceFloor(actor,point,world),8);
 floor=13;assert.equal(actorSourceFloor(actor,point,world),13);
 assert.equal(actorSourceFloor({...actor,groundSurface:{floor:14}},point,world),14);
});

test('a player in a mapped sewer pool keeps its native floor in camera visibility',()=>{
 assert.equal(actorSourceFloor({water:{floor:9,surfaceZ:-2.6}}),9);
 assert.equal(actorSourceFloor({water:{}}),7);
});

test('the camera follows a body down to the cave pool surface',async()=>{
 const {ShipWarsRenderer}=await import('../src/renderer.mjs');
 const water={x:15,y:20,z:-2.605,surfaceZ:-2.605,floor:9};
 const point=ShipWarsRenderer.prototype.crewPosition.call({selected:'player',predictedPlayer:{terrainSupport:'old',worldPosition:{x:0,y:0,z:1}}},{id:'player',water},null,1);
 assert.deepEqual(point,{x:15,y:20,z:-2.605});
});
