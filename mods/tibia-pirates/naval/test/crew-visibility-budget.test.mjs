import test from 'node:test';import assert from 'node:assert/strict';
import {PerspectiveRenderer} from '../../fishing/src/perspective-renderer.mjs';

test('a crowded stair snapshot reserves atlas tiles only for visible actors',()=>{
 const crew=Array.from({length:100},(_,i)=>({id:'a'+i,team:'ship',worldPosition:{x:i===0?0:200,y:0,z:0}})),drawn=[];let ids;
 const view={host:{selected:'a0',crewPosition:a=>a.worldPosition,outfitPainter:{raster:{size:128},perspectiveTile:a=>{drawn.push(a.id);return null;}}},crews:new Map(),crewAtlas:{begin(list){assert(list.length<=64,'hidden snapshot actors must not consume the atlas');ids=list;},flush(){}},visibility:{sphere:p=>p.x<10}};
 PerspectiveRenderer.prototype.crew.call(view,{state:{crew},ships:[{team:'ship'}],alpha:1,now:0,player:crew[0]},{mode:'third'});assert.deepEqual(ids,['a0']);assert.deepEqual(drawn,['a0']);
});

test('a genuinely crowded visible view prioritizes players and stays within its atlas budget',()=>{
 const crew=Array.from({length:100},(_,i)=>({id:'a'+i,npc:i!==99,team:'ship',worldPosition:{x:i,y:0,z:0}})),drawn=[];let ids;
 const view={host:{selected:'a99',crewPosition:a=>a.worldPosition,outfitPainter:{raster:{size:128},perspectiveTile:a=>{drawn.push(a.id);return null;}}},crews:new Map(),crewAtlas:{maxTiles:64,begin(list){ids=list;assert(list.length<=64);},flush(){}}};
 PerspectiveRenderer.prototype.crew.call(view,{state:{crew},ships:[{team:'ship'}],alpha:1,now:0,player:crew[99]},{mode:'third'});assert.equal(ids.length,64);assert.equal(ids[0],'a99');assert.equal(drawn.length,64);
});
