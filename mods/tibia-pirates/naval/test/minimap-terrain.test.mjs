import test from 'node:test';
import assert from 'node:assert/strict';
import {MinimapTerrain} from '../src/minimap-terrain.mjs';

test('static minimap pixels are reused while resizing reuses them and map replacement rebuilds them',()=>{
 let fills=0,images=0,allocated=0;const context={fillRect(){fills++;},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){}},make=()=>{allocated++;return {width:0,height:0,getContext:()=>context};},cache=new MinimapTerrain(make),coast={rects:[[0,0,1,1,0]],ports:[]},map={id:'world',width:128,height:128,coast},destination={drawImage(){images++;}};
 cache.draw(destination,map,200,100);const initial=fills;cache.draw(destination,{...map},200,100);assert.equal(fills,initial);assert.equal(images,2);assert.equal(allocated,1);
 cache.draw(destination,map,300,100);assert.equal(fills,initial);const resized=fills;cache.draw(destination,{...map,coast:{...coast,rects:[[1,1,2,2,0]]}},300,100);assert(fills>resized);cache.dispose();assert.equal(cache.image.width,0);
});


test('floor pixels load once, share both map sizes and release the previous floor without terrain requests',async()=>{
 const calls=[],closed=[],ctx={fillRect(){},drawImage(){},save(){},restore(){}},cache=new MinimapTerrain(()=>({getContext:()=>ctx}),{fetchImpl:async url=>{calls.push(url);return new Response(new Uint8Array([1]));},decode:async()=>({width:128,height:128,close(){closed.push(true);}})}),descriptor={version:1,revision:'a'.repeat(64),width:128,height:128,worldWidth:128,worldHeight:128,files:Array.from({length:16},(_,i)=>({filename:'pixel-map/f'+i+'.png',bytes:1}))},map={id:'world',width:128,height:128};cache.source('/map/manifest.json',descriptor);cache.draw(ctx,map,200,100,{floor:7});await cache.loading;const image=cache.bitmap;cache.draw(ctx,map,800,600,{floor:7});assert.equal(cache.bitmap,image);assert.equal(calls.length,1);assert.equal(cache.bytes,128*128*4);cache.draw(ctx,map,200,100,{floor:8});assert.equal(closed.length,1);await cache.loading;assert.equal(calls.length,2);assert.ok(calls.every(url=>/pixel-map\/f[78]\.png/.test(url)));cache.dispose();assert.equal(closed.length,2);assert.equal(cache.bytes,0);
});


test('the browser fetch receiver is preserved for pixel floor requests',async t=>{
 const saved=globalThis.fetch;t.after(()=>globalThis.fetch=saved);globalThis.fetch=function(){assert.equal(this,globalThis);return Promise.resolve(new Response(new Uint8Array([1])));};const cache=new MinimapTerrain(()=>({getContext:()=>({fillRect(){}})}),{decode:async()=>({width:128,height:128,close(){}})});t.after(()=>cache.dispose());cache.source('/map/manifest.json',{version:1,revision:'a'.repeat(64),width:128,height:128,worldWidth:128,worldHeight:128,files:Array.from({length:16},(_,i)=>({filename:'pixel-map/f'+i+'.png',bytes:1}))});cache.ensureFloor(7);await cache.loading;assert.equal(cache.error,null);assert(cache.bitmap);
});
