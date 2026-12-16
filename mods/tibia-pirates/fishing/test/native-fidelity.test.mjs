import test from 'node:test';import assert from 'node:assert/strict';
import {fidelityOverrides,validateFidelityRows} from '../src/native-fidelity.mjs';
import {nativeRasterJob} from '../src/native-raster.mjs';
import {appendFidelityExtras,validateFidelityExtras} from '../src/native-fidelity-extra.mjs';
import {nativeMapCommands} from '../src/native-map.mjs';
import {StreamedCoastView} from '../src/streamed-coast-view.mjs';
const drain=job=>{let result;do{result=job.next();}while(!result.done);return result.value;};
test('a transparent corpse phase keeps its redraw semantics without allocating a bitmap',()=>{const orders=new Uint8Array(10);orders[4]=3;const layers=drain(nativeRasterJob({pixels:new Uint8ClampedArray(4096),width:32},new Uint8Array(6),{range:[0,1],pixelWidth:256},{orders,floors:new Uint8Array([7]),requestedFloors:[7],redraw:new Map([[0,[2,2]]])}));assert.equal(layers.length,1);assert.equal(layers[0].pixels.length,0);assert.deepEqual(layers[0].nativeOrder.redraw,[2,2]);});
test('pieces blank in phase zero keep native ownership, render across a new chunk and follow moved-item masks',()=>{
 const t={id:1,flags:0,width:2,height:1,layers:1,patternX:1,patternY:1,patternZ:1,phases:2,sprites:[1,0,1,2]},commands=nativeMapCommands([{x:0,y:0,z:7,items:[{id:1}]}],new Map([[1,t]]),new Map([[1,1]]),{x:0,y:0},{fidelity:true,drawOrder:true,tileOrder:true});assert.equal(commands.length,2);assert.equal(commands[1].emptyAnimation,true);assert.equal(commands[1].drawOrder.x,0);
 const base=new Uint8Array(6),orders=new Uint8Array(10);orders[4]=3;const extra={chunk:[-256,0],point:[224,0],floor:7,order:[0,0,3,0,1],shift:0,frames:[1,2],mask:[0,0]},packet=appendFidelityExtras({bytes:base,floors:new Uint8Array([7]),orders,fidelity:[],cost:17},[extra]);assert.deepEqual(packet.bytes.subarray(0,6),base);assert.equal(packet.extraIndices.get('-256:0')[0],1);validateFidelityExtras([extra],{sectors:[[0,6]],floors:[0,15],fidelity:{sprites:3}});
 const pixels=new Uint8ClampedArray(96*32*4);for(let y=0;y<32;y++)for(let x=64;x<96;x++)pixels.set([20,70,230,255],(y*96+x)*4);const record={x:-256,y:0,sector:0,range:[0,0],pixelWidth:256},view=new StreamedCoastView({now:()=>500});
 try{view.manifest={atlas:{width:96}};view.sectorCache.set(0,packet);let result=drain(nativeRasterJob({pixels,width:96},packet.bytes,record,view.descriptor(record,packet)));assert.equal(result[0].x,224);assert.deepEqual([...result[0].pixels.subarray(0,4)],[20,70,230,255]);view.itemMasks=new Map([[0,new Set([0])]]);result=drain(nativeRasterJob({pixels,width:96},packet.bytes,record,view.descriptor(record,packet)));assert.equal(result.length,0);assert.deepEqual(record.extraMasks,[[0,0]]);}finally{view.dispose();}
});
test('native phase selection is deterministic and invalid or oversized metadata is rejected',()=>{
 const rows=validateFidelityRows([[0,16,[0,1]]],1,2);assert.equal(fidelityOverrides(rows,499,32).sprites.get(0),32);assert.equal(fidelityOverrides(rows,500,32).sprites.get(0),33);assert.equal(fidelityOverrides(rows,1000,32).sprites.get(0),32);assert.throws(()=>validateFidelityRows([[0,0,[2]]],1,2));assert.throws(()=>validateFidelityRows([[0,0,[]],[0,0,[]]],2,2));
});
test('capped legacy offsets cross chunk seams without dropping or double-painting source pixels',()=>{
 const pixels=new Uint8ClampedArray(32*32*4);for(let i=0;i<1024;i++)pixels.set([200,100,50,255],i*4);
 const paint=x=>{const bytes=new Uint8Array(6),v=new DataView(bytes.buffer);v.setInt16(0,x,true);const orders=new Uint8Array(10);orders[4]=3;return drain(nativeRasterJob({width:32,pixels},bytes,{range:[0,1],pixelWidth:256},{floors:new Uint8Array([7]),orders,requestedFloors:[7],positionOverrides:new Map([[0,16]])}))[0];};
 const left=paint(248),right=paint(-8);assert.equal(left.x,264);assert.equal(left.width,8);assert.equal(right.x+256,left.x+left.width);assert.equal(right.width,24);assert.equal(left.pixels.length+right.pixels.length,4096);
});
