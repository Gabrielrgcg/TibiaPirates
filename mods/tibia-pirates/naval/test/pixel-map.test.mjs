import test from 'node:test';import assert from 'node:assert/strict';
import {pixelMapSize,pixelMapColor,validatePixelMapDescriptor,pixelMapPoint,pixelMapWindow} from '../src/pixel-map.mjs';
test('pixel maps have a fixed pixel budget and classic terrain colours without sprite data',()=>{
 assert.deepEqual(pixelMapSize(2048,1024),{width:1024,height:512});assert.deepEqual(pixelMapSize(128,128),{width:128,height:128});
 assert.equal(pixelMapColor(25,'water'),1);assert.notEqual(pixelMapColor(22,'sand'),pixelMapColor(22,'grass'));assert.notEqual(pixelMapColor(10,'stone wall'),pixelMapColor(22,'grass'));
});
test('north-up pixel coordinates stay separate from the game camera and track local movement',()=>{
 const map={width:1000,height:800},view=pixelMapWindow(map,200,100,{x:300,y:400},true);assert.deepEqual(pixelMapPoint(view,{x:300,y:400},200,100),{x:100,y:50});assert.ok(pixelMapPoint(view,{x:300,y:401},200,100).y<50);assert.equal(pixelMapWindow(map,200,100,null,false).width,1000);
});
test('pixel maps reject unbounded images, undeclared floors and path traversal',()=>{
 const d={version:1,revision:'a'.repeat(64),width:1024,height:512,worldWidth:1024,worldHeight:512,files:Array.from({length:16},(_,i)=>({filename:'pixel-map/f'+i+'.png',bytes:100}))};assert.equal(validatePixelMapDescriptor(d),d);for(const change of [v=>v.width=2048,v=>v.files[0].filename='../map.png',v=>v.files.pop(),v=>v.files[0].bytes=999999]){const v=structuredClone(d);change(v);assert.throws(()=>validatePixelMapDescriptor(v));}
});


test('cartography keeps floors separate, paints north-up and preserves wall priority',async()=>{
 const {pixelMapLayers}=await import('../../fishing/scripts/build-pixel-map.mjs');const m=pixelMapLayers(128,128);m.paint(2,3,7,6,4);m.paint(2,3,7,2,2);assert.equal(m.layers[7][124*128+2],6);assert.equal(m.layers[6][124*128+2],0);m.paint(2,3,6,4,2);assert.equal(m.layers[6][124*128+2],4);
});


test('opening the pixel map skips world rendering and leaves the game camera unchanged',async t=>{
 const {installCanvas}=await import('./helpers/canvas.mjs'),{ShipWarsRenderer}=await import('../src/renderer.mjs'),{ShipWarsMatch}=await import('../src/simulation.mjs'),b=installCanvas(t),game=new ShipWarsMatch({bots:false}),a=game.join('p'),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false});t.after(()=>r.dispose());r.update(game.snapshot(),a.id);const camera={...r.camera};r.drawWaterSurface=()=>assert.fail('Map rendered terrain/water');r.prepareViewEntities=()=>assert.fail('Map prepared world entities');r.painter.draw=()=>assert.fail('Map rasterized models');r.toggleChart();r.frame(r.received+100);assert.deepEqual(r.camera,camera);assert.ok(r.chartView);const p=r.project(20,30),back=r.unproject(p.x,p.y);assert.ok(Math.abs(back.x-20)<1e-6&&Math.abs(back.y-30)<1e-6);r.panCamera(100,100);assert.deepEqual(r.camera,camera);r.toggleChart();assert.equal(r.chartView,null);
});


test('world map does not prepare item sprites, damage labels or world picking',async()=>{
 const {WorldVisuals}=await import('../../world/web/visuals.mjs'),{WorldControls}=await import('../../world/web/game-controls.mjs');let removed=0,applied=0;const v={renderer:{overview:true},applyItems(){applied++;},hits:new Map([[1,{label:{remove(){removed++;}}}]]),lastHit:0};WorldVisuals.prototype.update.call(v,{events:[{id:3}]});assert.equal(applied,1);assert.equal(removed,1);assert.equal(v.lastHit,3);const c={renderer:{overview:true},getState:()=>({}),getActor:()=>({}),picker:{frame(){assert.fail('Map queried world picking');}}};for(const key of ['hint','useHint','stationHint','selectedRing','attackRing'])c[key]={hidden:false};WorldControls.prototype.update.call(c);assert(c.hint.hidden&&c.selectedRing.hidden);
});


test('closing the pixel map restores the actual view rather than a queued camera preference',async()=>{
 const {CameraController}=await import('../src/camera.mjs');const c=new CameraController();c.preferred='third';c.setChart(true,1);c.setChart(false,2);assert.equal(c.mode,'p45');assert.equal(c.preferred,'third');
});
