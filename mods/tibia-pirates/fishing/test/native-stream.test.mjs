import test from 'node:test';import assert from 'node:assert/strict';import {packStreamCommands,validateStreamManifest} from '../src/native-stream.mjs';
import {validateNativeDoorCommands} from '../src/native-stream.mjs';
import {sampleNativeAtlasChunk} from '../src/native-atlas.mjs';
test('streamed sectors preserve floor/leaf/item order and contain bounded local commands',()=>{
 const group={x:0,y:0,commands:[{x:1,y:2,sprite:20,floor:6,tileX:2,tileY:2,order:0},{x:0,y:0,sprite:10,floor:7,tileX:1,tileY:1,order:1}]},pack=packStreamCommands(new Map([['0:0',group]]),new Map([[10,0],[20,1]]));
 assert.deepEqual(pack.chunks,[[0,0,0,0,2]]);assert.deepEqual(pack.sectors,[[0,12]]);const v=new DataView(pack.parts[0].buffer);assert.equal(v.getUint16(4,true),0);assert.equal(v.getUint16(10,true),1);
});
test('native doors change their original pixels without changing paint order or empty sprite slots',()=>{
 const commands=[{x:0,y:0,sprite:1,floor:7,tileX:0,tileY:0,order:0,doorId:'door:1:1:7',doorOpen:false,closedSprite:1,openSprite:2},{x:16,y:0,sprite:3,floor:7,tileX:0,tileY:0,order:1}],pack=packStreamCommands(new Map([['0:0',{x:0,y:0,commands}]]),new Map([[1,0],[2,1],[3,2]])),pixels=new Uint8Array(96*32*4);
 for(let y=0;y<32;y++)for(let x=0;x<96;x++)pixels.set(x<32?[255,0,0,255]:x<64?[0,0,255,255]:[0,255,0,255],(y*96+x)*4);
 const doors=validateNativeDoorCommands(JSON.parse(new TextDecoder().decode(pack.doorParts[0])),2,3);assert.equal(doors.length,1);
 const closed=sampleNativeAtlasChunk(pixels,96,pack.parts[0],[0,2],256),opened=sampleNativeAtlasChunk(pixels,96,pack.parts[0],[0,2],256,{doorOverrides:new Map([[0,doors[0][4]]])});
 assert.deepEqual([...closed.subarray(0,4)],[255,0,0,255]);assert.deepEqual([...opened.subarray(0,4)],[0,0,255,255]);assert.deepEqual([...opened.subarray(16*4,16*4+4)],[0,255,0,255]);
 assert.throws(()=>validateNativeDoorCommands([[0,'../secret',0,0,1]],2,3));assert.throws(()=>validateNativeDoorCommands([[0,'door:1:1:7',0,0,4]],2,3));
});
test('streamed descriptor rejects hostile ranges, duplicate chunks and oversized atlases',()=>{
 const m={version:2,chunkSize:256,pixelsPerTile:32,tileSize:1,worldHeight:512,origin:{x:64,y:448},floors:[0,7],commandBytes:6,sectors:[[0,6]],chunks:[[0,0,0,0,1]],atlas:{filename:'atlas.png',width:1024,height:32,sprites:1,revision:'a'.repeat(64)},water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:256,height:256,stride:32}};
 assert.equal(validateStreamManifest(m),m);const wide=structuredClone(m);wide.chunks[0][0]=40960;assert.equal(validateStreamManifest(wide),wide);for(const mutate of [v=>v.sectors[0][0]=1,v=>v.chunks.push(v.chunks[0]),v=>v.chunks[0][4]=2,v=>v.chunks[0][0]=65792,v=>v.atlas.height=65536,v=>v.atlas.filename='../Tibia.spr',v=>v.nativeFloorScale=0,v=>v.nativeFloorScale='0.875']){const bad=structuredClone(m);mutate(bad);assert.throws(()=>validateStreamManifest(bad));}
});

test('underground stream descriptors and floor-15 doors remain bounded',()=>{
 const m={version:2,chunkSize:256,pixelsPerTile:32,tileSize:1,worldHeight:512,origin:{x:64,y:448},floors:[0,15],commandBytes:6,sectors:[[0,6]],chunks:[[0,0,0,0,1]],atlas:{filename:'atlas.png',width:1024,height:32,sprites:1,revision:'a'.repeat(64)},water:{filename:'water.png',width:32,height:32},overview:{filename:'overview.png',x:0,y:0,width:256,height:256,stride:32}};
 assert.equal(validateStreamManifest(m),m);assert.equal(validateNativeDoorCommands([[0,'door:2:3:15',0,0,0]],1,1).length,1);assert.throws(()=>validateStreamManifest({...m,floors:[0,16]}));assert.throws(()=>validateNativeDoorCommands([[0,'door:2:3:16',0,0,0]],1,1));
});
