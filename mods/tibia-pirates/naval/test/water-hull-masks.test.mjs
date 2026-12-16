import test from 'node:test';
import assert from 'node:assert/strict';
import {WaterHullMasks,polygonBoxOverlap} from '../src/water-hull-masks.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
const square=(x,y)=>[{x,y},{x:x+10,y},{x:x+10,y:y+10},{x,y:y+10}];
test('water masks reuse compatible selections, retain even-odd holes and invalidate each frame',()=>{
 const masks=new WaterHullMasks(),shapes=[{depth:20,hull:square(5,5),holes:[square(7,7)]},{depth:40,hull:square(60,60),holes:[]}];
 masks.begin(shapes,100,100);
 const front=masks.selection(30);assert.equal(front,masks.selection(31));assert.equal(front.length,1);
 const all=masks.selection(null);assert.equal(all.length,2);assert.notEqual(all,front);assert.equal(masks.selection(50),null);
 const commands=[],ctx=new Proxy({},{get:(_,key)=>(...args)=>commands.push([key,...args])});masks.clip(ctx,all);
 assert.deepEqual(commands[1],['rect',0,0,100,100]);assert.equal(commands.filter(c=>c[0]==='closePath').length,3);assert.deepEqual(commands.at(-1),['clip','evenodd']);
 masks.begin(shapes,100,100);assert.notEqual(masks.selection(null),all);
});
test('only adjacent compatible effects share a native clip; draw order and state survive exceptions',()=>{
 const masks=new WaterHullMasks();masks.begin([{depth:20,hull:square(5,5),holes:[]}],100,100);
 let saved=0;const order=[],ctx=new Proxy({save(){saved++;},restore(){saved--;}},{get:(t,k)=>t[k]??(()=>{})});
 const view={ctx,waterMasks:masks,waterMaskFor:e=>masks.selection(e.y),prepareSplash:()=>({bounds:{}}),worldOverlays:[]};
 const item=(name,waterEffect)=>({depth:1,waterEffect,draw:()=>order.push(name)});
 ShipWarsRenderer.prototype.drawItems.call(view,[item('a',{y:0}),item('b',{y:1}),item('opaque'),item('c',{y:2}),item('d',{y:3})]);
 assert.deepEqual(order,['a','b','opaque','c','d']);assert.equal(masks.applications,2);assert.equal(saved,0);assert.equal(view.activeWaterMask,null);
 assert.throws(()=>ShipWarsRenderer.prototype.drawItems.call(view,[{...item('e',{y:0}),draw:()=>{throw Error('draw failed');}},item('f',{y:1})]),/draw failed/);assert.equal(saved,0);assert.equal(view.activeWaterMask,null);
});

test('separating axes reject empty mask work while retaining large crossings and deck holes',()=>{
 const diamond=[{x:0,y:5},{x:5,y:0},{x:10,y:5},{x:5,y:10}];
 assert.equal(polygonBoxOverlap(diamond,{minX:0,minY:0,maxX:1,maxY:1}),false);
 for(const bounds of [{minX:-10,minY:4,maxX:20,maxY:6},{minX:4,minY:4,maxX:6,maxY:6},{minX:5,minY:10,maxX:5,maxY:10}])assert.equal(polygonBoxOverlap(diamond,bounds),true);
 const masks=new WaterHullMasks();masks.begin([{depth:10,hull:diamond,holes:[square(30,30)]}],100,100);
 assert.equal(masks.selection(0,{minX:-5,minY:-5,maxX:-1,maxY:-1}),null);
 assert.ok(masks.selection(0,{minX:35,minY:35,maxX:36,maxY:36}),'even a detached hole must participate in parity');
});

test('adjacent disjoint splashes share a conservative local clip without crossing opaque draws',()=>{
 const masks=new WaterHullMasks();masks.begin([{depth:10,hull:square(200,200),holes:[]}],100,100);
 let saves=0,restores=0,clips=0;const order=[],ctx=new Proxy({save(){saves++;},restore(){restores++;},clip(){clips++;}},{get:(t,k)=>t[k]??(()=>{})});
 const view={ctx,waterMasks:masks,waterMaskFor:(e,b)=>masks.selection(e.y,b),prepareSplash:e=>({bounds:{minX:e.x,minY:10,maxX:e.x+10,maxY:20}}),worldOverlays:[]};
 const splash=x=>({waterEffect:{x,y:0},draw:()=>{assert.ok(view.activeSplashClip);order.push(x);}});
 ShipWarsRenderer.prototype.drawItems.call(view,[splash(10),splash(20),{draw:()=>order.push('opaque')},splash(30),splash(40)]);
 assert.deepEqual(order,[10,20,'opaque',30,40]);assert.equal(saves,2);assert.equal(restores,2);assert.equal(clips,4);assert.equal(view.activeSplashClip,false);
});
test('repeated hull coverage checks reuse vertex projections until the next frame',()=>{
 let reads=0;const point=(x,y)=>({get x(){reads++;return x;},get y(){reads++;return y;}});
 const hull=[point(0,5),point(5,0),point(10,5),point(5,10)],masks=new WaterHullMasks(),shapes=[{depth:10,hull,holes:[]}],bounds={minX:0,minY:0,maxX:1,maxY:1};
 masks.begin(shapes,100,100);assert.equal(masks.selection(0,bounds),null);reads=0;
 for(let n=0;n<20;n++)assert.equal(masks.selection(0,bounds),null);
 assert.equal(reads,0);
 shapes[0].hull=square(-2,-2);masks.begin(shapes,100,100);assert.ok(masks.selection(0,bounds));
});
