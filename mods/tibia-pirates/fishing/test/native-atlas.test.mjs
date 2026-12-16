import test from 'node:test';import assert from 'node:assert/strict';
import {buildNativeAtlas,validateNativeAtlas,validateAtlasCommands,sampleNativeAtlasChunk} from '../src/native-atlas.mjs';
import {composeNativeChunk} from '../src/native-map.mjs';

test('static atlas deduplicates sprites while retaining draw order, overlap, alpha and chunk seams',()=>{
 const red=new Uint8ClampedArray(4096),blue=new Uint8ClampedArray(4096);for(let i=0;i<4096;i+=4){red.set([200,40,30,255],i);if(i%8)blue.set([10,40,220,255],i);}
 const sprites=new Map([[100,red],[200,blue]]),commands=[{x:250,y:0,sprite:100},{x:255,y:3,sprite:200}],groups=new Map([['0:0',{x:0,y:0,commands}],['1:0',{x:256,y:0,commands}]]),pack=buildNativeAtlas(groups,sprites);
 assert.equal(pack.descriptor.sprites,2);assert.equal(pack.descriptor.commandBytes,24);assert.equal(pack.pixels.length,pack.descriptor.width*pack.descriptor.height*4);
 const descriptor={...pack.descriptor,revision:'a'.repeat(64)};validateNativeAtlas(descriptor,2);validateAtlasCommands(pack.commands,descriptor);
 for(const [index,group]of [...groups.values()].entries()){
  const reconstructed=[],view=new DataView(pack.commands.buffer),[start,count]=descriptor.ranges[index];for(let i=start;i<start+count;i++)reconstructed.push({x:view.getInt16(i*6,true)+group.x,y:view.getInt16(i*6+2,true)+group.y,sprite:100+view.getUint16(i*6+4,true)*100});
  assert.deepEqual(reconstructed,commands);assert.deepEqual(composeNativeChunk(reconstructed,sprites,group.x,group.y),composeNativeChunk(commands,sprites,group.x,group.y));
 }
});

test('atlas input rejects invalid sprite pixels, oversized atlases and out-of-chunk draw positions',()=>{
 const group=commands=>new Map([['0:0',{x:0,y:0,commands}]]),sprites=new Map([[1,new Uint8ClampedArray(4096)]]);
 assert.throws(()=>buildNativeAtlas(group([{x:0,y:0,sprite:2}]),sprites));assert.throws(()=>buildNativeAtlas(group([{x:-32,y:0,sprite:1}]),sprites));
 assert.throws(()=>buildNativeAtlas(group([{x:0,y:0,sprite:1}]),new Map([[1,new Uint8ClampedArray(3)]])));
 assert.throws(()=>buildNativeAtlas(group([]),new Map(Array.from({length:2049},(_,i)=>[i,new Uint8Array(4096)]))));
 const translucent=new Uint8ClampedArray(4096);translucent[3]=128;assert.throws(()=>buildNativeAtlas(group([{x:0,y:0,sprite:1}]),new Map([[1,translucent]])),/binary alpha/);
});

test('atlas metadata and binary commands are bounded and confined to declared local resources',()=>{
 const descriptor={filename:'atlas.png',commands:'commands.bin',width:32,height:32,sprites:1,commandBytes:6,ranges:[[0,1]],revision:'a'.repeat(64)},data=new Uint8Array(6);
 validateNativeAtlas(descriptor,1);validateAtlasCommands(data,descriptor);
 for(const change of [{filename:'../atlas.png'},{revision:'x'},{ranges:[[1,1]]},{commandBytes:12},{width:4096},{sprites:2}])assert.throws(()=>validateNativeAtlas({...descriptor,...change},1));
 assert.throws(()=>validateAtlasCommands(data.subarray(0,5),descriptor));data[4]=1;assert.throws(()=>validateAtlasCommands(data,descriptor));data[4]=0;data[0]=255;data[1]=127;assert.throws(()=>validateAtlasCommands(data,descriptor));
});

test('screen-density sampling exactly matches composing native pixels then sampling their centres',()=>{
 const sprites=new Map();for(let id=0;id<3;id++){const pixels=new Uint8ClampedArray(4096);for(let y=0;y<32;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4;pixels.set([x*7,y*5,id*70,(x+y+id)%4?255:0],i);}sprites.set(id,pixels);}
 const commands=[{x:-13,y:5,sprite:0},{x:5,y:7,sprite:1},{x:18,y:21,sprite:2},{x:240,y:249,sprite:1}],groups=new Map([['0:0',{x:0,y:0,commands}]]),pack=buildNativeAtlas(groups,sprites),native=composeNativeChunk(commands,sprites,0,0);
 for(const side of [256,160,128,112,64,32,16]){const actual=sampleNativeAtlasChunk(pack.pixels,pack.descriptor.width,pack.commands,pack.descriptor.ranges[0],side),expected=new Uint8ClampedArray(side*side*4);for(let y=0;y<side;y++)for(let x=0;x<side;x++){const from=(Math.floor((y+.5)*256/side)*256+Math.floor((x+.5)*256/side))*4;expected.set(native.subarray(from,from+4),(y*side+x)*4);}assert.deepEqual(actual,expected,`density ${side}`);}
});

test('underground composition excludes the surface and deeper floors at the same pixel',()=>{
 const a=new Uint8ClampedArray(4096),b=new Uint8ClampedArray(4096),c=new Uint8ClampedArray(4096);for(let i=0;i<4096;i+=4){a.set([255,0,0,255],i);b.set([0,255,0,255],i);c.set([0,0,255,255],i);}const pack=buildNativeAtlas(new Map([['0:0',{x:0,y:0,commands:[{x:0,y:0,sprite:1},{x:0,y:0,sprite:2},{x:0,y:0,sprite:3}]}]]),new Map([[1,a],[2,b],[3,c]])),pixels=sampleNativeAtlasChunk(pack.pixels,pack.descriptor.width,pack.commands,[0,3],256,{floors:new Uint8Array([9,8,7]),minFloor:8,maxFloor:8});assert.deepEqual([...pixels.subarray(0,4)],[0,255,0,255]);
});
