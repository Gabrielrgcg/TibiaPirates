import test from 'node:test';import assert from 'node:assert/strict';
import {nativeMapCommands} from '../src/native-map.mjs';
import {packStreamCommands} from '../src/native-stream.mjs';
import {nativeRasterJob} from '../src/native-raster.mjs';
import {compareFloorDraws} from '../../naval/src/floor-visibility.mjs';
import {nativeEntityOrder,validateNativeOrder,applyNativeRedraw} from '../../naval/src/native-draw-order.mjs';
import {StreamedCoastView} from '../src/streamed-coast-view.mjs';
const type=(id,flags)=>({id,flags,width:1,height:1,layers:1,patternX:1,patternY:1,patternZ:1,phases:1,sprites:[id],displacement:[0,0],elevation:0});
test('lying corpses defer covered creatures and top content without changing their source ownership',()=>{
 const actor={floor:7,nativeOrder:{x:0,y:0,phase:1}},top={floor:7,nativeOrder:{x:0,y:0,phase:2}},corpse={floor:7,nativeOrder:{x:1,y:1,phase:0,redraw:[2,2]}},ownActor={floor:7,nativeOrder:{x:1,y:1,phase:1}},laterWall={floor:7,nativeOrder:{x:2,y:1,phase:0}};
 assert.deepEqual(applyNativeRedraw([actor,top,corpse,ownActor,laterWall]).sort(compareFloorDraws),[corpse,actor,top,ownActor,laterWall]);assert.equal(actor.nativeOrder.x,0);assert.equal(actor.nativeOrder.y,0);
});
test('native fidelity records preserve animation phases and correct uncapped legacy stack offsets',()=>{
 const elevated={...type(1,0),elevation:20},lamp={...type(2,0),phases:2,sprites:[2,3]},commands=nativeMapCommands([{x:0,y:0,z:7,items:[{id:1},{id:1},{id:2}]}],new Map([[1,elevated],[2,lamp]]),new Map([[1,1],[2,2]]),{x:0,y:0},{tileOrder:true,fidelity:true,maxElevation:Infinity});assert.equal(commands[2].elevationShift,16);assert.deepEqual(commands[2].animation,[2,3]);
 const capped=nativeMapCommands([{x:0,y:0,z:7,items:[{id:1},{id:1},{id:2}]}],new Map([[1,elevated],[2,lamp]]),new Map([[1,1],[2,2]]),{x:0,y:0},{maxElevation:24});assert.equal(capped[2].x,-24);
});
test('new native exports quantize covered-floor offsets consistently at physical storey spacing',()=>{
 const t=type(1,1),commands=nativeMapCommands([{x:0,y:0,z:6,items:[{id:1}]}],new Map([[1,t]]),new Map([[1,1]]),{x:0,y:0},{floorScale:.9275,tileOrder:true});assert.equal(commands[0].x,-30);assert.equal(commands[0].y,-30);assert.doesNotThrow(()=>packStreamCommands(new Map([['-1:-1',{x:-256,y:-256,commands}]]),new Map([[1,0]])));
});
test('native order metadata retains owning tiles, categories and stack without changing draw bytes',()=>{
 const tiles=[{x:100,y:200,z:7,items:[{id:1},{id:2}]}],types=new Map([[1,type(1,1)],[2,type(2,8)]]),mapping=new Map([[1,1],[2,2]]),origin={x:100,y:200},indices=new Map([[1,0],[2,1]]),pack=options=>packStreamCommands(new Map([['0:0',{x:0,y:0,commands:nativeMapCommands(tiles,types,mapping,origin,{tileOrder:true,...options})}]]),indices);
 const old=pack({}),ordered=pack({drawOrder:true});assert.deepEqual(ordered.parts,old.parts);assert.deepEqual(ordered.floorParts,old.floorParts);assert.equal(ordered.orderParts[0].length,20);validateNativeOrder(ordered.orderParts[0],2);
 const corrupt=ordered.orderParts[0].slice();corrupt[4]=255;assert.throws(()=>validateNativeOrder(corrupt,2));
});
test('actors merge inside a floor between their own items and later neighboring framework walls',()=>{
 const m={origin:{x:64,y:448},drawOrder:{}},actor={floor:7,depth:1,nativeOrder:nativeEntityOrder({x:65.5,y:446.5},m)},before={floor:7,nativeOrder:{x:1,y:1,phase:0},depth:0},top={floor:7,nativeOrder:{x:1,y:1,phase:2},depth:0},frame={floor:7,nativeOrder:{x:2,y:1,phase:0},depth:0};
 assert.deepEqual([frame,actor,top,before].sort(compareFloorDraws),[before,actor,top,frame]);
 const tie={floor:7,nativeOrder:{x:0,y:2,phase:0},depth:0};assert(compareFloorDraws(tie,actor)<0,'equal diagonals use source X tie order');
});
test('ordered raster keeps exact pixels in independently interleavable layers',()=>{
 const tiles=[{x:0,y:0,z:7,items:[{id:1},{id:2}]}],types=new Map([[1,type(1,1)],[2,type(2,8)]]),commands=nativeMapCommands(tiles,types,new Map([[1,1],[2,2]]),{x:0,y:0},{tileOrder:true,drawOrder:true}),pack=packStreamCommands(new Map([['0:0',{x:0,y:0,commands}]]),new Map([[1,0],[2,1]])),pixels=new Uint8ClampedArray(64*32*4);
 for(let y=0;y<32;y++)for(let x=0;x<64;x++)pixels.set(x<32?[100,90,70,255]:[80,40,20,255],(y*64+x)*4);
 const job=nativeRasterJob({width:64,pixels},pack.parts[0],{range:[0,2],pixelWidth:256},{requestedFloors:[7],floors:pack.floorParts[0],orders:pack.orderParts[0]});let s;do{s=job.next();}while(!s.done);assert.equal(s.value.length,2);assert(s.value[0].nativeOrder.base);assert.equal(s.value[1].nativeOrder.phase,2);assert.deepEqual([...s.value[1].pixels.subarray(0,4)],[80,40,20,255]);
});
test('ordered common stacks paint in reverse stack order and top items follow creatures',()=>{
 const tile={x:0,y:0,z:7,items:[{id:1},{id:2},{id:3}]},types=new Map([[1,type(1,0)],[2,type(2,0)],[3,type(3,8)]]),commands=nativeMapCommands([tile],types,new Map([[1,1],[2,2],[3,3]]),{x:0,y:0},{tileOrder:true,drawOrder:true}),pack=packStreamCommands(new Map([['0:0',{x:0,y:0,commands}]]),new Map([[1,0],[2,1],[3,2]])),pixels=new Uint8ClampedArray(96*32*4);
 for(let x=0;x<96;x++)pixels.set([x,90,70,255],x*4);
 const job=nativeRasterJob({width:96,pixels},pack.parts[0],{range:[0,3],pixelWidth:256},{requestedFloors:[7],floors:pack.floorParts[0],orders:pack.orderParts[0]});let result;do{result=job.next();}while(!result.done);
 assert.deepEqual(result.value.map(l=>l.nativeOrder.stack),[-1,0,2]);assert.deepEqual(result.value.map(l=>l.nativeOrder.phase),[0,0,2]);
});
test('opening a native door changes its draw category as well as its pixels',()=>{
 const view=new StreamedCoastView(),orders=new Uint8Array(10);orders[4]=3;orders[5]=1+3*5+4;
 const sector={bytes:new Uint8Array(6),floors:new Uint8Array([7]),orders,doors:[[0,'door:1:1:7',0,0,1]]},record={range:[0,1],pixelWidth:256},pixels=new Uint8ClampedArray(64*32*4);pixels.set([200,80,40,255],0);pixels.set([40,80,200,255],32*4);
 const paint=open=>{view.doorStates=new Map([['door:1:1:7',open]]);const job=nativeRasterJob({width:64,pixels},sector.bytes,record,view.descriptor(record,sector));let r;do{r=job.next();}while(!r.done);return r.value[0];};
 try{view.manifest={atlas:{width:64}};const opened=paint(true);assert.equal(opened.nativeOrder.phase,2);assert.deepEqual([...opened.pixels.subarray(0,4)],[40,80,200,255]);const closed=paint(false);assert.equal(closed.nativeOrder.phase,0);assert.deepEqual([...closed.pixels.subarray(0,4)],[200,80,40,255]);}finally{view.dispose();}
});
test('door category pairs survive export without changing native door command identities',()=>{
 const closed=type(1,0),opened=type(2,8),tile={x:0,y:0,z:7,items:[{id:1}]},commands=nativeMapCommands([tile],new Map([[1,closed]]),new Map([[1,1]]),{x:0,y:0},{tileOrder:true,drawOrder:true,doorFrames:new Map([[1,{closed,opened}]]),doorPairs:new Map([[1,{closed:1,open:2,restricted:false}]]),doorCatalog:{classes:()=>[]},doorKey:()=> 'door:1:1:7'}),pack=packStreamCommands(new Map([['0:0',{x:0,y:0,commands}]]),new Map([[1,0],[2,1]]));
 assert.equal(pack.orderParts[0][5],20);assert.deepEqual(JSON.parse(new TextDecoder().decode(pack.doorParts[0])),[[0,'door:1:1:7',0,0,1]]);validateNativeOrder(pack.orderParts[0],1);const corrupt=pack.orderParts[0].slice();corrupt[5]=26;assert.throws(()=>validateNativeOrder(corrupt,1));
});
test('batched base tiles retain diagonal ownership when displaced native pixels overlap',()=>{
 const a={...type(1,1),displacement:[0,64]},b={...type(2,1),displacement:[32,0]},commands=nativeMapCommands([{x:3,y:5,z:7,items:[{id:1}]},{x:4,y:3,z:7,items:[{id:2}]}],new Map([[1,a],[2,b]]),new Map([[1,1],[2,2]]),{x:0,y:0},{tileOrder:true,drawOrder:true}),pack=packStreamCommands(new Map([['0:0',{x:0,y:0,commands}]]),new Map([[1,0],[2,1]])),pixels=new Uint8ClampedArray(64*32*4);pixels.set([255,0,0,255],0);pixels.set([0,0,255,255],32*4);
 const job=nativeRasterJob({width:64,pixels},pack.parts[0],{range:[0,2],pixelWidth:256},{requestedFloors:[7],floors:pack.floorParts[0],orders:pack.orderParts[0]});let result;do{result=job.next();}while(!result.done);assert.deepEqual([...result.value[0].pixels.subarray(0,4)],[255,0,0,255]);
});

test('removing a lying corpse resets cached entities to their original source-tile order',()=>{const actor={floor:7,nativeOrder:{x:0,y:0,phase:1}},corpse={floor:7,nativeOrder:{x:1,y:1,phase:0,redraw:[2,2]}};applyNativeRedraw([actor,corpse]);assert.equal(actor.nativeOrder.sortPhase,.5);applyNativeRedraw([actor]);assert.deepEqual(actor.nativeOrder,{x:0,y:0,phase:1});});
