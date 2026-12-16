import test from 'node:test';
import assert from 'node:assert/strict';
import {WaterResolution,waterTargetSize} from '../src/water-resolution.mjs';
import {PresentationSettings} from '../src/presentation-settings.mjs';

test('water targets scale independently with the existing size and manual-pixel limits',()=>{
 const view={width:1440,height:1000};
 assert.deepEqual(waterTargetSize(view),{width:1440,height:1000});
 assert.deepEqual(waterTargetSize({...view,waterResolutionScale:.75}),{width:1080,height:750});
 assert.deepEqual(waterTargetSize({...view,waterResolutionScale:.5}),{width:720,height:500});
 assert.deepEqual(waterTargetSize({...view,waterPixelSize:2}),{width:720,height:500});
 assert.deepEqual(waterTargetSize({width:3200,height:2000,waterResolutionScale:.75}),{width:1200,height:750});
 assert.deepEqual(waterTargetSize({width:1,height:1,waterResolutionScale:.5}),{width:1,height:1});
});

test('water pressure adjusts in stable small steps, recovers slowly and ignores pause gaps',()=>{
 const w=new WaterResolution();
 for(let i=0;i<15;i++)w.observe(40,.1);assert.equal(w.scale,1);
 for(let i=0;i<7;i++)w.observe(40,.1);assert.equal(w.scale,.875);
 for(let i=0;i<8;i++)w.observe(40,.1);assert.equal(w.scale,.875);
 for(let i=0;i<200;i++)w.observe(40,.1);assert.equal(w.scale,.5);
 for(let i=0;i<70;i++)w.observe(8,.1);assert.equal(w.scale,.5);
 for(let i=0;i<30;i++)w.observe(8,.1);assert.equal(w.scale,.625);
 w.observe(2000,5);w.observe(2000,0);assert.equal(w.scale,.625);
});

test('intermittent pressure adapts without mistaking a healthy 60 Hz interval for expensive work',()=>{
 const w=new WaterResolution();for(let i=0;i<300;i++)w.observe(i%2?30:10,1/60);
 assert.ok(w.scale<1);
 const reduced=w.scale;for(let i=0;i<660;i++)w.observe(1000/60,1/60,{workMilliseconds:8});
 assert.ok(w.scale>reduced);
});

test('water-only adaptation leaves scene resolution unchanged and respects manual settings',()=>{
 const p=new PresentationSettings({adaptive:false,adaptiveWater:true});
 for(let i=0;i<60;i++)p.observe(40,.1,{waterActive:true});
 assert.ok(p.water.scale<1);assert.equal(p.scale,1);assert.equal(p.pixelRatio(1),1);
 p.update({waterPixelSize:2});for(let i=0;i<60;i++)p.observe(40,.1,{waterActive:true});assert.equal(p.water.scale,1);
 p.update({waterPixelSize:1,adaptiveWater:false});for(let i=0;i<60;i++)p.observe(40,.1,{waterActive:true});assert.equal(p.water.scale,1);
 p.update({adaptiveWater:true});for(let i=0;i<60;i++)p.observe(40,.1,{waterActive:false});assert.equal(p.water.scale,1);
});
