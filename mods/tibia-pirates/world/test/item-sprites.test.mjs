import test from 'node:test';import assert from 'node:assert/strict';
import {itemSpritePose} from '../web/item-sprites.mjs';
import {nativeMapCommands} from '../../fishing/src/native-map.mjs';
import {LAND_GROUND_HEIGHT,landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {WorldVisuals} from '../web/visuals.mjs';
test('P45 rendering does not queue sprite downloads for offscreen world items',()=>{const prepared=[],view=Object.create(WorldVisuals.prototype),types=new Map([[1,{width:1,height:1}],[2,{width:1,height:1}]]);Object.assign(view,{renderer:{width:100,height:100,floorVisibility:{first:7,last:7},project:(x,y)=>({x,y})},painter:{native:{sprites:{dat:{items:types}}}},images:new Map(),prepare:art=>prepared.push(art),list:()=>[{art:1,point:{x:50,y:50,z:landFloorHeight(7)}},{art:2,point:{x:1000,y:1000,z:landFloorHeight(7)}}]});view.drawP45({state:{},items:[],u:32});assert.deepEqual(prepared,[1]);});

test('P45 item footprints match native painter anchors, displacement, elevation and installed floor spacing',()=>{
 const type={id:100,width:2,height:2,layers:1,patternX:1,patternY:1,patternZ:1,phases:1,sprites:[1,2,3,4],displacement:[4,8]},support={...type,id:101,width:1,height:1,sprites:[5],displacement:[0,0],elevation:8},tile={x:3,y:2,z:6,items:[{id:1},{id:2}]},types=new Map([[100,type],[101,support]]),commands=nativeMapCommands([tile],types,new Map([[1,101],[2,100]]),{x:0,y:0},{floorScale:.875}).slice(1),pose=itemSpritePose({art:100,point:{x:3.5,y:-2.5,z:landFloorHeight(6)+.5},source:{floor:6},visualElevation:.5},{width:64,height:64},types,.875),screen={x:pose.point.x*32-pose.point.z*16,y:-pose.point.y*32-pose.point.z*16};
 assert(Math.abs(screen.x-pose.x-(Math.min(...commands.map(c=>c.x))-LAND_GROUND_HEIGHT*16))<1e-8);assert(Math.abs(screen.y-pose.y-(Math.min(...commands.map(c=>c.y))-LAND_GROUND_HEIGHT*16))<1e-8);
 const dropped={x:4,y:5,z:landFloorHeight(6)+.75};assert.deepEqual(itemSpritePose({point:dropped,art:100},{width:64,height:64},types).point,dropped,'Moved items use their selected physical surface');
});
