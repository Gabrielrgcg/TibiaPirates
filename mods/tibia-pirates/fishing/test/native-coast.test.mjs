import test from 'node:test';import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {parseDat} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,composeNativeChunk,nativeDetailGroups} from '../src/native-map.mjs';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
const type=(id,extra={})=>({id,width:1,height:1,layers:1,patternX:1,patternY:1,patternZ:1,phases:1,sprites:new Uint16Array([id]),displacement:[0,0],elevation:0,flags:0,...extra});
const tile=(x,y,z,ids)=>({x,y,z,items:ids.map(id=>({id,attrs:[],items:[]}))});
test('native commands retain sea level and all upper floors, skip underground and use RME floor offsets',()=>{
 const types=new Map([[1,type(1)]]),mapping=new Map([[100,1]]),tiles=[tile(10,20,7,[100]),tile(10,20,6,[100]),tile(10,20,0,[100]),tile(10,20,8,[100])];
 const out=nativeMapCommands(tiles,types,mapping,{x:10,y:20});assert.deepEqual(out.map(c=>[c.floor,c.x,c.y]),[[7,0,0],[6,-32,-32],[0,-224,-224]]);
});
test('multi-tile sprites, layers, coordinate patterns, displacement and cumulative elevation keep their native pixels',()=>{
 const t=type(1,{width:2,layers:2,patternX:2,sprites:new Uint16Array([1,2,3,4,5,6,7,8]),displacement:[4,5],elevation:3}),types=new Map([[1,t],[2,type(2)]]),out=nativeMapCommands([tile(11,20,7,[100,101])],types,new Map([[100,1],[101,2]]),{x:10,y:20});
 assert.deepEqual(out.slice(0,4).map(c=>c.sprite),[5,7,6,8]);assert.deepEqual(out.slice(0,4).map(c=>[c.x,c.y]),[[28,-5],[28,-5],[-4,-5],[-4,-5]]);assert.deepEqual([out[4].x,out[4].y],[29,-3]);
});
test('native compositing preserves exact RGBA, overlapping order and image seams across chunk boundaries',()=>{
 const red=new Uint8ClampedArray(4096),blue=new Uint8ClampedArray(4096);for(let i=0;i<4096;i+=4){red.set([200,30,20,255],i);if(i%8)blue.set([10,40,220,255],i);}
 const sprites=new Map([[1,red],[2,blue]]),commands=[{x:12,y:0,sprite:1},{x:20,y:0,sprite:2}],whole=composeNativeChunk(commands,sprites,0,0,64,32),left=composeNativeChunk(commands,sprites,0,0,32,32),right=composeNativeChunk(commands,sprites,32,0,32,32);
 for(let y=0;y<32;y++){assert.deepEqual(whole.subarray(y*256,y*256+128),left.subarray(y*128,(y+1)*128));assert.deepEqual(whole.subarray(y*256+128,(y+1)*256),right.subarray(y*128,(y+1)*128));}
 assert.deepEqual([...whole.subarray(20*4,20*4+4)],[200,30,20,255]);assert.deepEqual([...whole.subarray(21*4,21*4+4)],[10,40,220,255]);
 const overview=composeNativeChunk(commands,sprites,0,0,8,4,{stride:8});for(let y=0;y<4;y++)for(let x=0;x<8;x++)assert.deepEqual(overview.subarray((y*8+x)*4,(y*8+x+1)*4),whole.subarray((y*8*64+x*8)*4,(y*8*64+x*8+1)*4));
});
test('an unfilled fluid container uses its empty native sprite, while explicit subtype selects its contents',()=>{
 const bottle=type(1,{flags:1<<10,patternX:2,sprites:new Uint16Array([8,9])}),tiles=[tile(10,20,7,[100]),tile(11,20,7,[100])];tiles[1].items[0].attrs=[{id:15,value:1}];const out=nativeMapCommands(tiles,new Map([[1,bottle]]),new Map([[100,1]]),{x:10,y:20});assert.deepEqual(out.map(c=>c.sprite),[8,9]);
});
test('RGBA PNG export keeps transparent pixels without altering the existing RGB encoder default',()=>{
 const raw=new Uint8Array([1,2,3,255,4,5,6,0]),png=Buffer.from(encodePng(2,1,raw,{alpha:true}));assert.equal(png[25],6);let offset=8,compressed=[];while(offset<png.length){const n=png.readUInt32BE(offset),kind=png.toString('ascii',offset+4,offset+8);if(kind==='IDAT')compressed.push(png.subarray(offset+8,offset+8+n));offset+=12+n;}assert.deepEqual([...inflateSync(Buffer.concat(compressed))],[0,...raw]);assert.equal(Buffer.from(encodePng(1,1,new Uint8Array([1,2,3])))[25],2);
});
test('DAT map attributes are optional and preserve the legacy outfit/icon parser shape',()=>{
 const header=Buffer.alloc(12);header.writeUInt16LE(100,4);const item=Buffer.from([0,100,0,24,4,0,5,0,25,3,0,255,1,1,1,1,1,1,1,1,0]),buf=Buffer.concat([header,item]),bytes=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length);const legacy=parseDat(bytes),map=parseDat(bytes,{mapAttributes:true});assert.equal(legacy.items.get(100).flags,undefined);assert.equal(map.items.get(100).elevation,3);assert.ok(map.items.get(100).flags&1);assert.deepEqual(map.items.get(100).displacement,[4,5]);
});
test('adaptive lossless PNG filtering reduces repeated native-style rows without changing image dimensions',()=>{
 const pixels=new Uint8Array(256*64*4);for(let y=0;y<64;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4;pixels.set([(x*13+y)%256,(x*7+y)%256,(x*3+y)%256,255],i);}
 const raw=encodePng(256,64,pixels,{alpha:true}),filtered=encodePng(256,64,pixels,{alpha:true,adaptive:true});assert.ok(filtered.length<raw.length/2);assert.equal(Buffer.from(filtered).readUInt32BE(16),256);assert.equal(Buffer.from(filtered).readUInt32BE(20),64);
});


test('sea-only chunks use the repeating native water; mixed shore chunks retain complete draw order',()=>{
 const water={x:0,y:0,sprite:1,floor:7,client:100},land={x:256,y:0,sprite:2,floor:7,client:101},roof={x:258,y:0,sprite:3,floor:6,client:100},commands=[water,{...water,x:256},land,roof];
 const groups=nativeDetailGroups(commands,100);assert.equal(groups.size,1);assert.equal(groups.has('0:0'),false);assert.deepEqual(groups.get('1:0').commands,commands.slice(1));
 const crossing=nativeDetailGroups([{...land,x:250}],100);assert.equal(crossing.size,2,'shore overlap keeps both chunk sides');
});
